#!/usr/bin/env node
import { parseArgs } from 'node:util';
import {
  checkEndpointNames,
  loadCatalog,
  loadPaths,
  loadStations,
} from '@railprint/catalog';
import {
  dataLayout,
  DEFAULT_SITE,
  readSiteConfig,
  siteLayout,
} from '@railprint/layout';
import { readExtractMeta, requireFreshRailExtract } from '@railprint/osm';
import { loadRailNetwork } from '@railprint/railnet';
import { buildRelease, ReleaseError } from './build.ts';
import { writeCharacters } from './font.ts';
import { releaseMeta, writeRelease } from './write.ts';

const USAGE = `Usage: railprint-release [--site <id>]

Build data/sites/<site>/release/ (lines.geojson, stations.geojson, meta.json)
from the confirmed catalog, characters.txt with every CJK character the site
shows, and characters.<lang>.txt with those of local station names that have
a font of their own. Every catalog line must be confirmed.
`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      site: { type: 'string', default: DEFAULT_SITE },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const layout = dataLayout();
  const site = siteLayout(layout, values.site);
  const config = readSiteConfig(site);
  const catalog = await loadCatalog(site.catalog);
  const ids = new Set(catalog.lines.map((l) => l.id));
  const paths = await loadPaths(site.catalog, ids);
  const names = await loadStations(site.catalog);
  checkEndpointNames(catalog, names);
  const extract = await requireFreshRailExtract(layout, config.osmSource);
  const meta = (await readExtractMeta(extract))!;
  try {
    const release = buildRelease(
      await loadRailNetwork(extract),
      catalog,
      paths,
      names,
    );
    const info = releaseMeta(release, {
      source: meta.source.id,
      sha256: meta.source.sha256,
      ...(meta.header.replicationTimestamp
        ? { timestamp: meta.header.replicationTimestamp }
        : {}),
      ...(meta.header.replicationSequenceNumber !== undefined
        ? { sequence: meta.header.replicationSequenceNumber }
        : {}),
    });
    await writeRelease(site.release, release, info);
    const { lines, stations, endpoints, lengthKm } = info.counts;
    console.log(
      `${lines} lines (${lengthKm} km), ${stations} stations (${endpoints} endpoints) → ${site.release}`,
    );
    const langs = config.fonts.flatMap((f) => (f.lang ? [f.lang] : []));
    const characters = await writeCharacters(
      layout.root,
      site.release,
      release,
      langs,
    );
    for (const [file, count] of Object.entries(characters))
      console.log(`${file}: ${count} characters`);
    return 0;
  } catch (error) {
    if (error instanceof ReleaseError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

process.exitCode = await main();
