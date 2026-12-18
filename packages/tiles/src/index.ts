import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readShapefile, unzip, type Ring } from '@railprint/basemap';
import type { DataLayout } from '@railprint/layout';
import {
  TILE_BORDER,
  TILE_IMAGE_SIZE,
  TILE_LEVELS,
  TILE_SIZE,
  tileBounds,
  tileCount,
  type TileIndex,
} from '@railprint/render';
import {
  loadManifest,
  readLock,
  sourceStatus,
  type SourceDefinition,
} from '@railprint/sources';
import sharp from 'sharp';
import { rasterizeCoverage, type Grid } from './raster.ts';
import { hillshade, packTerrain, readElevation } from './terrain.ts';

export const SOURCES = {
  land: 'ne-10m-land',
  lakes: 'ne-10m-lakes',
  coarse: 'etopo-2022-60s',
  fine: 'etopo-2022-30s',
} as const;

/** Hillshade height exaggeration at 30″; coarser cells need more. */
const EXAGGERATION_30S = 3;

/** Shade of flat ground: sea pixels get it, so the sea draws as one colour. */
const FLAT_SHADE = Math.cos(Math.PI / 4);

async function sourcePath(layout: DataLayout, id: string): Promise<string> {
  const manifest = await loadManifest(layout.sourcesManifest);
  const source = manifest.sources.find((s) => s.id === id) as SourceDefinition;
  const status = await sourceStatus(
    source,
    layout.sources,
    await readLock(layout.sourcesLock),
  );
  if (status.state !== 'ok')
    throw new Error(
      `${id} is ${status.state}; run \`pnpm sources fetch ${id}\``,
    );
  return join(layout.sources, source.path);
}

interface Shapes {
  rings: Ring[];
  /** [west, south, east, north] of each ring. */
  boxes: [number, number, number, number][];
}

async function loadRings(zip: string, dir: string, base: string) {
  await unzip(zip, dir, [`${base}.shp`, `${base}.dbf`]);
  const shapes = readShapefile(
    await readFile(join(dir, `${base}.shp`)),
    await readFile(join(dir, `${base}.dbf`)),
  );
  const rings = shapes.records.flatMap((r) => r.parts);
  const boxes = rings.map((ring) => {
    const box: [number, number, number, number] = [180, 90, -180, -90];
    for (const [lon, lat] of ring) {
      box[0] = Math.min(box[0], lon);
      box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lon);
      box[3] = Math.max(box[3], lat);
    }
    return box;
  });
  return { rings, boxes } satisfies Shapes;
}

/** Rings whose box meets [west, south, east, north]. */
function ringsIn(shapes: Shapes, [w, s, e, n]: number[]): Ring[] {
  return shapes.rings.filter((_, i) => {
    const b = shapes.boxes[i]!;
    return b[0] < e! && b[2] > w! && b[1] < n! && b[3] > s!;
  });
}

/**
 * One tile as packed RGB (see packTerrain), or undefined when it holds no
 * land. Both coverage and elevation include a one-texel border from
 * neighbouring tiles so WebGL bilinear filtering is seamless across edges;
 * elevation adds one extra cell beyond that so hillshade matches on the
 * border itself.
 */
async function renderTile(
  etopo: string,
  land: Shapes,
  lakes: Shapes,
  level: number,
  x: number,
  y: number,
): Promise<Uint8Array | undefined> {
  const [west, south, east, north] = tileBounds(level, x, y);
  const cell = TILE_LEVELS[level]! / 3600;
  const border = TILE_BORDER * cell;
  const padded: Grid = {
    west: Math.max(-180, west - border),
    south: Math.max(-90, south - border),
    east: Math.min(180, east + border),
    north: Math.min(90, north + border),
    width: 0,
    height: 0,
  };
  padded.width = Math.round((padded.east - padded.west) / cell);
  padded.height = Math.round((padded.north - padded.south) / cell);
  const landRings = ringsIn(land, [
    padded.west,
    padded.south,
    padded.east,
    padded.north,
  ]);
  if (!landRings.length) return undefined;
  const coverPadded = rasterizeCoverage(landRings, padded);
  const lakeRings = ringsIn(lakes, [
    padded.west,
    padded.south,
    padded.east,
    padded.north,
  ]);
  if (lakeRings.length) {
    const lake = rasterizeCoverage(lakeRings, padded);
    for (let i = 0; i < coverPadded.length; i++)
      coverPadded[i] = Math.max(0, coverPadded[i]! - lake[i]!);
  }
  if (!coverPadded.some((v) => v > 0)) return undefined;

  const elevMargin = (TILE_BORDER + 1) * cell;
  const outer: Grid = {
    west: Math.max(-180, west - elevMargin),
    south: Math.max(-90, south - elevMargin),
    east: Math.min(180, east + elevMargin),
    north: Math.min(90, north + elevMargin),
    width: 0,
    height: 0,
  };
  outer.width = Math.round((outer.east - outer.west) / cell);
  outer.height = Math.round((outer.north - outer.south) / cell);
  const elevationOuter = await readElevation(etopo, outer);
  const exaggeration =
    EXAGGERATION_30S * Math.sqrt(TILE_LEVELS[level]! / TILE_LEVELS.at(-1)!);
  const shadeOuter = hillshade(elevationOuter, outer, exaggeration);
  const px0 = Math.round((west - padded.west) / cell);
  const py0 = Math.round((padded.north - north) / cell);
  const ox = Math.round((west - outer.west) / cell);
  const oy = Math.round((outer.north - north) / cell);
  const size = TILE_IMAGE_SIZE;
  const cover = new Float32Array(size * size);
  const shade = new Float32Array(size * size);
  const elevation = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    const pr = Math.min(
      padded.height - 1,
      Math.max(0, row - TILE_BORDER + py0),
    );
    const er = Math.min(outer.height - 1, Math.max(0, row - TILE_BORDER + oy));
    for (let col = 0; col < size; col++) {
      const pc = Math.min(
        padded.width - 1,
        Math.max(0, col - TILE_BORDER + px0),
      );
      const ec = Math.min(outer.width - 1, Math.max(0, col - TILE_BORDER + ox));
      const i = row * size + col;
      const c = coverPadded[pr * padded.width + pc]!;
      const o = er * outer.width + ec;
      const sea = c === 0;
      cover[i] = c;
      shade[i] = sea ? FLAT_SHADE : shadeOuter[o]!;
      elevation[i] = sea ? 0 : elevationOuter[o]!;
    }
  }
  return packTerrain(shade, elevation, cover);
}

export interface TilesOptions {
  /** Directory the tiles and tiles.json are written to. */
  out: string;
  /** Levels to build, default all. */
  levels?: number[];
  log: (line: string) => void;
}

/** Builds every tile with land, and tiles.json listing them. */
export async function buildTiles(
  layout: DataLayout,
  options: TilesOptions,
): Promise<TileIndex> {
  const cache = join(layout.cache, 'basemap');
  const land = await loadRings(
    await sourcePath(layout, SOURCES.land),
    join(cache, 'land'),
    'ne_10m_land',
  );
  const lakes = await loadRings(
    await sourcePath(layout, SOURCES.lakes),
    join(cache, 'lakes'),
    'ne_10m_lakes',
  );
  const levels = options.levels ?? TILE_LEVELS.map((_, i) => i);
  const indexFile = join(options.out, 'tiles.json');
  // Per-tile hashes, to merge a partial build; not part of the site.
  const hashesFile = join(layout.cache, 'tiles-hashes.json');
  // Building some levels keeps the others of an earlier build.
  const readJson = <T>(file: string) =>
    options.levels
      ? readFile(file, 'utf8')
          .then((text) => JSON.parse(text) as T)
          .catch(() => undefined)
      : Promise.resolve(undefined);
  const previous = await readJson<TileIndex>(indexFile);
  /** sha256 of each tile's pixels, by `level/x/y`. */
  const hashes: Record<string, string> = Object.fromEntries(
    Object.entries(
      (await readJson<Record<string, string>>(hashesFile)) ?? {},
    ).filter(([key]) => !levels.includes(Number(key.split('/')[0]))),
  );
  const index: TileIndex = {
    hash: '',
    tileSize: TILE_SIZE,
    tileBorder: TILE_BORDER,
    levels: TILE_LEVELS.map((cellArcsec, level) => ({
      cellArcsec,
      tiles: levels.includes(level)
        ? []
        : (previous?.levels[level]?.tiles ?? []),
    })),
  };
  // Encoding runs in libvips threads while the next tiles are computed.
  const limit = availableParallelism();
  const pending = new Set<Promise<void>>();
  for (const level of levels) {
    const started = Date.now();
    const etopo = await sourcePath(
      layout,
      TILE_LEVELS[level] === 30 ? SOURCES.fine : SOURCES.coarse,
    );
    const [columns, rows] = tileCount(level);
    let bytes = 0;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const rgb = await renderTile(etopo, land, lakes, level, x, y);
        if (!rgb) continue;
        index.levels[level]!.tiles.push(`${x},${y}`);
        hashes[`${level}/${x}/${y}`] = createHash('sha256')
          .update(rgb)
          .digest('hex');
        const file = join(options.out, String(level), String(x), `${y}.webp`);
        const job = (async () => {
          // Lossless: the channels are data, not colours.
          const webp = await sharp(Buffer.from(rgb), {
            raw: {
              width: TILE_IMAGE_SIZE,
              height: TILE_IMAGE_SIZE,
              channels: 3,
            },
          })
            .webp({ lossless: true, effort: 6 })
            .toBuffer();
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, webp);
          bytes += webp.length;
        })();
        pending.add(job);
        void job.finally(() => pending.delete(job));
        if (pending.size >= limit) await Promise.race(pending);
      }
    await Promise.all(pending);
    options.log(
      `level ${level} (${TILE_LEVELS[level]}″): ${index.levels[level]!.tiles.length} tiles, ${(bytes / 1048576).toFixed(0)} MiB, ${((Date.now() - started) / 1000).toFixed(0)} s`,
    );
  }
  // The hash covers the pixels, not the encoded files, so builds on other
  // machines that compute the same terrain agree on it.
  const all = createHash('sha256').update(`${TILE_SIZE}+${TILE_BORDER}\n`);
  for (const key of Object.keys(hashes).sort())
    all.update(`${key} ${hashes[key]}\n`);
  index.hash = all.digest('hex');
  await mkdir(options.out, { recursive: true });
  await mkdir(dirname(hashesFile), { recursive: true });
  await writeFile(hashesFile, `${JSON.stringify(hashes)}\n`);
  await writeFile(`${indexFile}.tmp`, `${JSON.stringify(index)}\n`);
  await rename(`${indexFile}.tmp`, indexFile);
  // Headers for the tiles site: cross-origin reads, long caching of tiles.
  await copyFile(
    fileURLToPath(new URL('../edgeone.json', import.meta.url)),
    join(options.out, 'edgeone.json'),
  );
  return index;
}
