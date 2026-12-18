#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { dataLayout, DEFAULT_SITE, siteLayout } from '@railprint/layout';
import { themes } from '@railprint/style';
import { renderExport, type ImageFormat } from './index.ts';

const USAGE = `Usage: railprint-export [options]

Render every line of data/sites/<site>/release/ on a flat map (Lambert
conformal conic) with terrain, rivers and lakes, as an image fitted to the
network.

  --site <id>      Site id under data/sites/ (${DEFAULT_SITE})
  --width <px>     Width in CSS pixels; styles are sized as on screen (3000)
  --scale <n>      Device pixels per CSS pixel (3)
  --theme <name>   light or dark (light)
  --out <file>     Output file; .webp, .jpg or .png sets the format
                   (data/cache/export/<site>/railprint-<theme>.webp)
  --labels         Draw stations and their names in the web app's fonts
                   (needs \`pnpm font fetch\`)
  --label-scale <n>  Size of the names relative to the web app's (3)
  --symbols        Draw station symbols, with the names beside them
`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      site: { type: 'string', default: DEFAULT_SITE },
      width: { type: 'string', default: '3000' },
      scale: { type: 'string', default: '3' },
      theme: { type: 'string', default: 'light' },
      out: { type: 'string' },
      labels: { type: 'boolean', default: false },
      'label-scale': { type: 'string', default: '3' },
      symbols: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const width = Number(values.width);
  const scale = Number(values.scale);
  const labelScale = Number(values['label-scale']);
  const theme = themes[values.theme as keyof typeof themes];
  if (!(width > 0) || !(scale > 0) || !(labelScale > 0) || !theme) {
    console.error(USAGE);
    return 1;
  }
  const layout = dataLayout();
  const site = siteLayout(layout, values.site);
  const out = values.out
    ? resolve(values.out)
    : join(site.exportCache, `railprint-${theme.name}.webp`);
  const ext = extname(out).slice(1).toLowerCase();
  const format = (ext === 'jpeg' ? 'jpg' : ext) as ImageFormat;
  if (!['webp', 'jpg', 'png'].includes(format)) {
    console.error(`Unknown image type ".${ext}"; use .webp, .jpg or .png`);
    return 1;
  }
  const started = Date.now();
  const result = await renderExport({
    layout,
    site,
    theme,
    width,
    scale,
    padding: 48,
    format,
    labels: values.labels,
    labelScale,
    symbols: values.symbols,
  });
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, result.image);
  console.log(
    `${result.width}×${result.height} px in ${((Date.now() - started) / 1000).toFixed(0)} s → ${out}`,
  );
  return 0;
}

process.exitCode = await main();
