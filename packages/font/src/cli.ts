#!/usr/bin/env node
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { dataLayout, listSites, siteLayout } from '@railprint/layout';
import { buildFonts, fetchFontSources } from './index.ts';

const USAGE = `Usage: railprint-font [fetch] [--site <id>]

  (none)   Cut the fonts down to the characters in data/sites/<site>/release/
           (all sites by default)
  fetch    Download the fonts and their licences that are missing
`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    site: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const layout = dataLayout();
const [command] = positionals;

if (values.help) {
  console.log(USAGE);
} else if (command === 'fetch') {
  const failures = await fetchFontSources(layout, console.log);
  process.exitCode = failures ? 1 : 0;
} else if (command === undefined) {
  const sites = values.site
    ? [siteLayout(layout, values.site)]
    : listSites(layout);
  for (const site of sites) {
    for (const files of await buildFonts(layout, site)) {
      const { size } = await stat(files.font);
      console.log(`${files.font}: ${Math.round(size / 1024)} KB`);
    }
  }
} else {
  console.log(USAGE);
  process.exitCode = 1;
}
