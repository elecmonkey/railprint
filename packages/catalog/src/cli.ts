#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { dataLayout, DEFAULT_SITE, siteLayout } from '@railprint/layout';
import { loadCatalog } from './io.ts';
import { checkEndpointNames, loadStations } from './stations.ts';
import { summarizeCatalog } from './summary.ts';
import { CatalogError } from './validate.ts';

const USAGE = `Usage: railprint-catalog <command> [--site <id>]

Commands:
  check     Validate data/sites/<site>/catalog/lines.json and stations.json
  notes     List every line that carries notes (open questions)
`;

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      site: { type: 'string', default: DEFAULT_SITE },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return command || values.help ? 0 : 1;
  }
  const site = siteLayout(dataLayout(), values.site);
  try {
    const catalog = await loadCatalog(site.catalog);
    if (command === 'check') {
      const stations = await loadStations(site.catalog);
      checkEndpointNames(catalog, stations);
      const summary = summarizeCatalog(catalog);
      console.log(
        `${summary.lines} lines, ${summary.confirmed} confirmed, ${summary.withNotes} with notes`,
      );
      console.log(`categories: ${JSON.stringify(summary.byCategory)}`);
      console.log(`endpoints: ${JSON.stringify(summary.endpointKinds)}`);
      console.log(
        `stations with approved names: ${Object.keys(stations.stations).length}`,
      );
      return 0;
    }
    if (command === 'notes') {
      for (const line of catalog.lines.filter((l) => l.notes?.length)) {
        console.log(`${line.id}`);
        for (const note of line.notes ?? []) console.log(`  - ${note}`);
      }
      return 0;
    }
    console.error(`Unknown command "${command}"\n\n${USAGE}`);
    return 1;
  } catch (error) {
    if (error instanceof CatalogError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
}

process.exitCode = await main();
