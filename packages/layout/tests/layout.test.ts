import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'rstack/test';
import {
  dataLayout,
  DEFAULT_SITE,
  findRepoRoot,
  listSites,
  siteLayout,
} from '../src/index.ts';

test('findRepoRoot walks up to the workspace marker', () => {
  const root = mkdtempSync(join(tmpdir(), 'railprint-layout-'));
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  const nested = join(root, 'packages', 'x', 'src');
  mkdirSync(nested, { recursive: true });
  expect(findRepoRoot(nested)).toBe(root);
});

test('findRepoRoot fails outside a workspace', () => {
  const lonely = mkdtempSync(join(tmpdir(), 'railprint-none-'));
  expect(() => findRepoRoot(lonely)).toThrow(/repository root/);
});

test('dataLayout and siteLayout place everything under data/', () => {
  const layout = dataLayout('/repo');
  expect(layout.sources).toBe('/repo/data/sources');
  expect(layout.sourcesLock).toBe('/repo/data/sources.lock.json');
  expect(layout.sites).toBe('/repo/data/sites');
  const main = siteLayout(layout);
  expect(main.id).toBe(DEFAULT_SITE);
  expect(main.catalog).toBe('/repo/data/sites/main/catalog');
  expect(main.release).toBe('/repo/data/sites/main/release');
  expect(main.fontCache).toBe('/repo/data/cache/font/main');
  const jr = siteLayout(layout, 'jr');
  expect(jr.catalog).toBe('/repo/data/sites/jr/catalog');
  expect(jr.matchingCache).toBe('/repo/data/cache/matching/jr');
});

test('listSites returns sites with site.json, default site first', () => {
  const root = mkdtempSync(join(tmpdir(), 'railprint-sites-'));
  for (const id of ['jr', 'main', 'alpha']) {
    const dir = join(root, 'data', 'sites', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'site.json'), '{}');
  }
  mkdirSync(join(root, 'data', 'sites', 'ignored'), { recursive: true });
  const sites = listSites(dataLayout(root));
  expect(sites.map((s) => s.id)).toEqual(['main', 'alpha', 'jr']);
});
