import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DEFAULT_SITE,
  listSites,
  readSiteConfig,
  type DataLayout,
  type SiteConfig,
  type SiteLayout,
} from '@railprint/layout';
import type { RsbuildPlugin } from 'rstack/app';

interface SiteEntry {
  site: SiteLayout;
  config: SiteConfig;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderSiteHtml(template: string, config: SiteConfig): string {
  let html = template.replace(
    /<title>[^<]*<\/title>/,
    `<title>${escapeHtml(config.title)}</title>`,
  );
  if (/<html\b[^>]*\blang=/.test(html)) {
    html = html.replace(
      /(<html\b[^>]*\blang=")[^"]*(")/,
      `$1${escapeHtml(config.lang)}$2`,
    );
  } else {
    html = html.replace(/<html\b/, `<html lang="${escapeHtml(config.lang)}"`);
  }
  return html;
}

/**
 * Generates per-site dynamic import modules and font stylesheets under
 * `data/cache/web/` from `data/sites/*`, aliases `virtual:railprint-sites`
 * to the registry, serves subpath sites in dev, and emits `<path>/index.html`
 * for each non-root site after build.
 */
export function pluginSites(layout: DataLayout): RsbuildPlugin {
  return {
    name: 'railprint-sites',
    setup(api) {
      const test = api.context.callerName === 'rstest';
      const cacheDir = join(layout.cache, 'web');
      const sitesDir = join(cacheDir, 'sites');
      const registryFile = join(cacheDir, 'registry.ts');

      const entries: SiteEntry[] = listSites(layout).map((site) => ({
        site,
        config: readSiteConfig(site),
      }));

      const generateModules = async () => {
        await mkdir(sitesDir, { recursive: true });
        for (const { site, config } of entries) {
          const cssBlocks: string[] = [];
          if (!test) {
            for (const font of config.fonts) {
              const chars = (
                await readFile(join(site.release, font.characters), 'utf8')
              ).trim();
              if (!chars) continue;
              cssBlocks.push(
                `@font-face {\n` +
                  `  font-family: '${font.family}';\n` +
                  `  src: url('../../font/${site.id}/${font.file}') format('woff2');\n` +
                  `  font-weight: 400 700;\n` +
                  `  font-display: swap;\n` +
                  `}`,
              );
            }
          }
          await writeFile(
            join(sitesDir, `${site.id}.css`),
            cssBlocks.length ? `${cssBlocks.join('\n\n')}\n` : '',
          );
          const moduleCode = [
            `import './${site.id}.css';`,
            `import linesUrl from '../../../sites/${site.id}/release/lines.geojson?url';`,
            `import meta from '../../../sites/${site.id}/release/meta.json';`,
            `import stationsUrl from '../../../sites/${site.id}/release/stations.geojson?url';`,
            `export default {`,
            `  id: ${JSON.stringify(site.id)},`,
            `  config: ${JSON.stringify(config)},`,
            `  meta,`,
            `  linesUrl,`,
            `  stationsUrl,`,
            `};`,
            '',
          ].join('\n');
          await writeFile(join(sitesDir, `${site.id}.ts`), moduleCode);
        }

        const siteList = entries.map(({ site, config }) => ({
          id: site.id,
          path: config.path,
        }));
        const cases = entries
          .filter(({ site }) => site.id !== DEFAULT_SITE)
          .map(
            ({ site }) =>
              `    case ${JSON.stringify(site.id)}:\n` +
              `      return import(/* webpackChunkName: "site-${site.id}" */ './sites/${site.id}.ts').then((m) => m.default);`,
          )
          .join('\n');
        const registryCode = [
          `export const SITES = ${JSON.stringify(siteList)} as const;`,
          ``,
          `export function loadSite(id: string) {`,
          `  switch (id) {`,
          cases,
          `    case ${JSON.stringify(DEFAULT_SITE)}:`,
          `    default:`,
          `      return import(/* webpackChunkName: "site-${DEFAULT_SITE}" */ './sites/${DEFAULT_SITE}.ts').then((m) => m.default);`,
          `  }`,
          `}`,
          '',
        ].join('\n');
        await writeFile(registryFile, registryCode);
      };

      const subpaths = entries
        .map(({ config }) => config.path)
        .filter((p) => p !== '/');

      api.modifyRsbuildConfig(async (config, { mergeRsbuildConfig }) => {
        await generateModules();
        return mergeRsbuildConfig(config, {
          resolve: {
            alias: {
              '@railprint/sites': registryFile,
            },
          },
          server: {
            setup: ({ action, server }) => {
              if (action !== 'dev') return;
              server.middlewares.use((req, _res, next) => {
                const rawUrl = req.url ?? '/';
                const q = rawUrl.indexOf('?');
                const pathname = q === -1 ? rawUrl : rawUrl.slice(0, q);
                const matchesSite = subpaths.some(
                  (p) =>
                    pathname === p.slice(0, -1) ||
                    pathname === p ||
                    pathname === `${p}index.html`,
                );
                if (matchesSite) req.url = '/';
                next();
              });
            },
          },
        });
      });

      api.onAfterBuild(async () => {
        const indexHtml = await readFile(
          join(api.context.distPath, 'index.html'),
          'utf8',
        );
        for (const { config } of entries) {
          if (config.path === '/') {
            await writeFile(
              join(api.context.distPath, 'index.html'),
              renderSiteHtml(indexHtml, config),
            );
            continue;
          }
          const sub = config.path.replace(/^\/|\/$/g, '');
          const dir = join(api.context.distPath, sub);
          await mkdir(dir, { recursive: true });
          await writeFile(
            join(dir, 'index.html'),
            renderSiteHtml(indexHtml, config),
          );
        }
      });
    },
  };
}
