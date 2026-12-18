import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  TILE_BORDER,
  TILE_IMAGE_SIZE,
  TILE_LEVELS,
  TILE_SIZE,
  type TileIndex,
} from '@railprint/render';
import { expect, test } from 'rstack/test';
import sharp from 'sharp';
import { TileSampler } from '../src/terrain.ts';

test('TileSampler reads inner texels past the border', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'railprint-export-tiles-'));
  try {
    const level = 0;
    const size = TILE_IMAGE_SIZE;
    const raw = Buffer.alloc(size * size * 3);
    // Mark border pixels with 250 and inner pixels with (col, row) dependent values.
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 3;
        const isBorder =
          x < TILE_BORDER ||
          y < TILE_BORDER ||
          x >= TILE_BORDER + TILE_SIZE ||
          y >= TILE_BORDER + TILE_SIZE;
        if (isBorder) {
          raw[i] = 250;
          raw[i + 1] = 250;
          raw[i + 2] = 250;
        } else {
          const lx = x - TILE_BORDER;
          const ly = y - TILE_BORDER;
          raw[i] = lx === 0 && ly === 0 ? 100 : 40;
          raw[i + 1] = lx === TILE_SIZE - 1 && ly === TILE_SIZE - 1 ? 200 : 60;
          raw[i + 2] = 120;
        }
      }
    }
    const tileDir = join(dir, String(level), '0');
    await mkdir(tileDir, { recursive: true });
    await sharp(raw, { raw: { width: size, height: size, channels: 3 } })
      .webp({ lossless: true })
      .toFile(join(tileDir, '0.webp'));

    const index: TileIndex = {
      hash: 'test',
      tileSize: TILE_SIZE,
      tileBorder: TILE_BORDER,
      levels: TILE_LEVELS.map((cellArcsec, i) => ({
        cellArcsec,
        tiles: i === level ? ['0,0'] : [],
      })),
    };
    await writeFile(join(dir, 'tiles.json'), JSON.stringify(index));

    const sampler = await TileSampler.load(dir, level, [-180, 30, -120, 90]);
    const cell = TILE_LEVELS[level] / 3600;
    const out = new Float64Array(3);

    // Centre of top-left inner cell (0, 0): must read 100, not border 250.
    sampler.sample(-180 + 0.5 * cell, 90 - 0.5 * cell, out);
    expect(out[0]).toBeCloseTo(100 / 255, 6);
    expect(out[1]).toBeCloseTo(60 / 255, 6);
    expect(out[2]).toBeCloseTo(120 / 255, 6);

    // Centre of bottom-right inner cell (TILE_SIZE - 1, TILE_SIZE - 1).
    sampler.sample(
      -180 + (TILE_SIZE - 0.5) * cell,
      90 - (TILE_SIZE - 0.5) * cell,
      out,
    );
    expect(out[0]).toBeCloseTo(40 / 255, 6);
    expect(out[1]).toBeCloseTo(200 / 255, 6);
    expect(out[2]).toBeCloseTo(120 / 255, 6);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
