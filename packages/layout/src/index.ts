import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** File whose presence marks the repository root. */
const ROOT_MARKER = 'pnpm-workspace.yaml';

/** Default site id, served at the web app's root `/`. */
export const DEFAULT_SITE = 'main';

/**
 * Walk up from `start` until a directory containing the workspace marker is
 * found. Every CLI resolves paths against this root, so commands behave the
 * same no matter which package directory they are launched from.
 */
export function findRepoRoot(start: string = process.cwd()): string {
  let current = resolve(start);
  for (;;) {
    if (existsSync(join(current, ROOT_MARKER))) return current;
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(
        `Cannot find the railprint repository root (${ROOT_MARKER}) above ${start}`,
      );
    }
    current = parent;
  }
}

/** One font subset built for a site from `release/characters*.txt`. */
export interface SiteFontConfig {
  /** Source id in `data/sources.json`, e.g. `noto-sans-sc` or `noto-sans-jp`. */
  source: string;
  /** CSS font-family name, e.g. `Railprint SC` or `Railprint JP`. */
  family: string;
  /** Character list filename under `release/`, e.g. `characters.txt`. */
  characters: string;
  /** Output woff2 filename under `data/cache/font/<site>/`. */
  file: string;
  /** Set when this font only draws local station names in that language. */
  lang?: string;
}

/** Metadata for one site, in `data/sites/<id>/site.json`. */
export interface SiteConfig {
  /** URL path prefix, starting and ending with `/`, e.g. `/` or `/jr/`. */
  path: string;
  /** HTML `<title>`. */
  title: string;
  /** Title card heading. */
  heading: {
    owner?: string;
    name: string;
  };
  /** Default HTML `lang` attribute. */
  lang: string;
  /** OSM source id in `data/sources.json`, e.g. `osm-china` or `osm-japan`. */
  osmSource: string;
  /** Fallback `[west, south, east, north]` when the site has no lines yet. */
  bounds?: [number, number, number, number];
  /** Fonts built for this site. */
  fonts: SiteFontConfig[];
}

/**
 * Absolute paths of every global data location. Committed and ignored
 * locations are documented in data/README.md; keep the two in sync.
 */
export interface DataLayout {
  /** Repository root. */
  root: string;
  /** `data/` */
  data: string;
  /** Raw downloads, never edited (ignored by git). */
  sources: string;
  /** Rebuildable intermediates derived from sources (ignored by git). */
  cache: string;
  /** Per-site catalogs, releases and configs (committed). */
  sites: string;
  /** Declared external sources (committed). */
  sourcesManifest: string;
  /** What was actually downloaded, with checksums (committed, generated). */
  sourcesLock: string;
}

/** Absolute paths of one site's committed and cached directories. */
export interface SiteLayout {
  id: string;
  /** `data/sites/<id>/` */
  dir: string;
  /** `data/sites/<id>/site.json` */
  config: string;
  /** Line catalog and confirmed paths (committed). */
  catalog: string;
  /** Final geometry consumed by the web app and exporters (committed). */
  release: string;
  /** Matching reports for this site (ignored). */
  matchingCache: string;
  /** Cut-down fonts for this site (ignored). */
  fontCache: string;
  /** Exported flat images for this site (ignored). */
  exportCache: string;
}

export function dataLayout(root: string = findRepoRoot()): DataLayout {
  const data = join(root, 'data');
  return {
    root,
    data,
    sources: join(data, 'sources'),
    cache: join(data, 'cache'),
    sites: join(data, 'sites'),
    sourcesManifest: join(data, 'sources.json'),
    sourcesLock: join(data, 'sources.lock.json'),
  };
}

export function siteLayout(
  layout: DataLayout,
  id: string = DEFAULT_SITE,
): SiteLayout {
  const dir = join(layout.sites, id);
  return {
    id,
    dir,
    config: join(dir, 'site.json'),
    catalog: join(dir, 'catalog'),
    release: join(dir, 'release'),
    matchingCache: join(layout.cache, 'matching', id),
    fontCache: join(layout.cache, 'font', id),
    exportCache: join(layout.cache, 'export', id),
  };
}

export function readSiteConfig(site: SiteLayout): SiteConfig {
  return JSON.parse(readFileSync(site.config, 'utf8')) as SiteConfig;
}

/** Every site under `data/sites/` that has a `site.json`, default site first. */
export function listSites(layout: DataLayout): SiteLayout[] {
  if (!existsSync(layout.sites)) return [];
  const ids = readdirSync(layout.sites, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(join(layout.sites, entry.name, 'site.json')),
    )
    .map((entry) => entry.name)
    .sort((a, b) => {
      if (a === DEFAULT_SITE) return -1;
      if (b === DEFAULT_SITE) return 1;
      return a.localeCompare(b);
    });
  return ids.map((id) => siteLayout(layout, id));
}
