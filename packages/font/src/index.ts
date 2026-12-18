import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  listSites,
  readSiteConfig,
  siteLayout,
  type DataLayout,
  type SiteLayout,
} from '@railprint/layout';
import {
  fetchSources,
  loadManifest,
  readLock,
  selectSources,
  sourceStatus,
  type SourceDefinition,
} from '@railprint/sources';
import subsetFont from 'subset-font';

/** Weights the web app uses (400–650), as a variable range. */
export const WEIGHTS = { min: 400, max: 700 };

/** Copyright, licence description and licence URL, as the OFL asks. */
const NAME_IDS = [0, 13, 14];

export interface FontFiles {
  /** Site id this font was cut down for, e.g. `main` or `jr`. */
  siteId: string;
  /** The family name the theme's font lists use, e.g. `Railprint SC`. */
  family: string;
  /** Filename under `data/cache/font/<site>/`, e.g. `railprint-sc.woff2`. */
  file: string;
  /** The cut-down font, in `data/cache/font/<site>/`. */
  font: string;
  /** Its licence text, to ship next to it. */
  license: string;
  /** The licence's name next to the site, e.g. `OFL-noto-sans-sc.txt`. */
  licenseName: string;
  /** Set when this font only draws local station names in that language. */
  lang?: string;
}

/** Every source id the sites' fonts need: each font and its licence text. */
export function fontSources(layout: DataLayout): string[] {
  const seen = new Set<string>();
  for (const site of listSites(layout)) {
    for (const { source } of readSiteConfig(site).fonts) {
      seen.add(source);
      seen.add(`${source}-license`);
    }
  }
  return [...seen];
}

/** Downloads the fonts' sources that are missing. Returns how many failed. */
export async function fetchFontSources(
  layout: DataLayout,
  log?: (line: string) => void,
): Promise<number> {
  const manifest = await loadManifest(layout.sourcesManifest);
  return fetchSources(layout, selectSources(manifest, fontSources(layout)), {
    log,
  });
}

async function sourcePath(layout: DataLayout, id: string): Promise<string> {
  const manifest = await loadManifest(layout.sourcesManifest);
  const source = manifest.sources.find((s) => s.id === id) as SourceDefinition;
  const status = await sourceStatus(
    source,
    layout.sources,
    await readLock(layout.sourcesLock),
  );
  if (status.state !== 'ok')
    throw new Error(`${id} is ${status.state}; run \`pnpm font fetch\``);
  return join(layout.sources, source.path);
}

/**
 * Cuts each of `site`'s declared fonts down to its characters and writes it,
 * with its licence, to `data/cache/font/<site>/`. Fonts whose character list
 * is empty are skipped.
 */
export async function buildFonts(
  layout: DataLayout,
  site: SiteLayout = siteLayout(layout),
): Promise<FontFiles[]> {
  const config = readSiteConfig(site);
  await mkdir(site.fontCache, { recursive: true });
  const built: FontFiles[] = [];
  for (const { source, family, characters, file, lang } of config.fonts) {
    const text = (
      await readFile(join(site.release, characters), 'utf8')
    ).trim();
    if (!text) continue;
    const font = await subsetFont(
      await readFile(await sourcePath(layout, source)),
      text,
      {
        targetFormat: 'woff2',
        variationAxes: { wght: WEIGHTS },
        preserveNameIds: NAME_IDS,
      },
    );
    const files: FontFiles = {
      siteId: site.id,
      family,
      file,
      font: join(site.fontCache, file),
      license: join(site.fontCache, `OFL-${source}.txt`),
      licenseName: `OFL-${source}.txt`,
      ...(lang ? { lang } : {}),
    };
    await writeFile(files.font, font);
    await copyFile(
      await sourcePath(layout, `${source}-license`),
      files.license,
    );
    built.push(files);
  }
  return built;
}

/** Cuts fonts for every site under `data/sites/`. */
export async function buildAllFonts(
  layout: DataLayout,
): Promise<Map<string, FontFiles[]>> {
  const out = new Map<string, FontFiles[]>();
  for (const site of listSites(layout)) {
    out.set(site.id, await buildFonts(layout, site));
  }
  return out;
}
