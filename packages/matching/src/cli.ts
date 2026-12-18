#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  loadCatalog,
  loadPaths,
  saveCatalog,
  savePaths,
  type Catalog,
  type CatalogLine,
} from '@railprint/catalog';
import {
  dataLayout,
  DEFAULT_SITE,
  readSiteConfig,
  siteLayout,
} from '@railprint/layout';
import { readExtractMeta, requireFreshRailExtract } from '@railprint/osm';
import { loadRailNetwork } from '@railprint/railnet';
import { readFile } from 'node:fs/promises';
import { audit } from './audit.ts';
import { confirmMatch, Matcher } from './match.ts';
import { overlaps } from './overlaps.ts';
import { buildReport, renderMarkdown } from './report.ts';

const USAGE = `Usage:
  railprint-match [line-id...]          Match lines (all by default) and write the report
  railprint-match confirm <line-id...>  Fix the current result of these lines in the mapping
  railprint-match confirm --all         Fix every line that is not failed
  railprint-match audit                 Re-route confirmed lines under the current
                                        rules and list those that differ
  railprint-match overlaps [line-id...]  List track these lines (all by default)
                                        share with other lines, so it counts twice

The report goes to data/cache/matching/<site>/report.{json,md}. Confirming
writes each line's OSM endpoints and relations into
data/sites/<site>/catalog/lines.json and the exact track path into
paths.json; confirmed lines keep that path while it stays intact.
Use --site <id> to target a site other than "${DEFAULT_SITE}".
`;

function select(catalog: Catalog, ids: string[]): CatalogLine[] {
  if (!ids.length) return catalog.lines;
  return ids.map((id) => {
    const line = catalog.lines.find((l) => l.id === id);
    if (!line) throw new Error(`Unknown line id "${id}"`);
    return line;
  });
}

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      all: { type: 'boolean', default: false },
      site: { type: 'string', default: DEFAULT_SITE },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const auditing = positionals[0] === 'audit';
  const confirming = positionals[0] === 'confirm';
  const listing = positionals[0] === 'overlaps';
  const ids =
    confirming || auditing || listing ? positionals.slice(1) : positionals;
  if (confirming && !ids.length && !values.all) {
    console.error(USAGE);
    return 1;
  }

  const layout = dataLayout();
  const site = siteLayout(layout, values.site);
  const config = readSiteConfig(site);
  const catalog = await loadCatalog(site.catalog);
  const order = catalog.lines.map((l) => l.id);
  const paths = await loadPaths(site.catalog, new Set(order));
  const lines = select(catalog, ids);

  const extract = await requireFreshRailExtract(layout, config.osmSource);
  const meta = (await readExtractMeta(extract))!;
  const started = Date.now();
  const network = await loadRailNetwork(extract);
  if (listing) {
    // Lines matched but not yet confirmed take their path from the report.
    const all = { ...paths.lines };
    try {
      const report = JSON.parse(
        await readFile(join(site.matchingCache, 'report.json'), 'utf8'),
      ) as { lines: ReturnType<Matcher['match']>[] };
      for (const result of report.lines)
        if (result.path && lines.some((l) => l.id === result.id))
          all[result.id] = result.path.segments.map((g) => [
            g.way,
            g.from,
            g.to,
          ]);
    } catch {
      // No report yet: confirmed paths only.
    }
    const found = overlaps(
      network,
      all,
      ids.length ? lines.map((l) => l.id) : undefined,
    );
    for (const o of found) console.log(`${o.km} km\t${o.line}\t${o.other}`);
    const total = found.reduce((sum, o) => sum + o.km, 0);
    console.log(
      `${found.length} overlap(s), ${Math.round(total * 10) / 10} km counted twice`,
    );
    return 0;
  }
  const matcher = new Matcher(network);
  if (auditing) {
    const findings = audit(matcher, { version: 2, lines }, paths);
    for (const f of findings) {
      const rel = (m: typeof f.fresh) =>
        m.path?.onRelations
          .slice(0, 3)
          .map((r) => `${r.name} ${r.km}`)
          .join('、') ?? '';
      console.log(`\n${f.id}`);
      for (const reason of f.reasons) console.log(`  - ${reason}`);
      console.log(`  固定：${rel(f.confirmed)}`);
      console.log(`  重算：${rel(f.fresh)}`);
    }
    console.log(
      `\n${findings.length} of ${lines.length} confirmed line(s) need a look`,
    );
    return 0;
  }

  const results = lines.map((line) =>
    matcher.match(line, line.osm, paths.lines[line.id]),
  );

  if (confirming) {
    const date = new Date().toISOString().slice(0, 10);
    let count = 0;
    for (const result of results) {
      if (result.status === 'failed') {
        console.log(
          `skip ${result.id}: ${result.issues.map((i) => i.message).join('; ')}`,
        );
        continue;
      }
      paths.lines[result.id] = result.path!.segments.map((g) => [
        g.way,
        g.from,
        g.to,
      ]);
      const line = catalog.lines.find((l) => l.id === result.id)!;
      const fixed = line.osm?.fixedRelations ? line.osm.relations : undefined;
      line.osm = {
        ...confirmMatch(result, date),
        // Relations the author chose are kept as they are.
        ...(fixed ? { relations: fixed, fixedRelations: true } : {}),
      };
      count++;
    }
    await saveCatalog(site.catalog, catalog);
    await savePaths(site.catalog, paths, order);
    console.log(`confirmed ${count} line(s) → ${site.catalog}`);
    return 0;
  }

  const report = buildReport(results, {
    source: meta.source.id,
    sha256: meta.source.sha256,
    header: meta.header,
  });
  const dir = site.matchingCache;
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  await writeFile(join(dir, 'report.md'), renderMarkdown(report, catalog));
  const { confirmed, ok, review, failed } = report.counts;
  console.log(
    `${results.length} lines in ${((Date.now() - started) / 1000).toFixed(1)} s: ` +
      `${confirmed} confirmed, ${ok} ok, ${review} review, ${failed} failed → ${join(dir, 'report.md')}`,
  );
  return failed ? 1 : 0;
}

process.exitCode = await main();
