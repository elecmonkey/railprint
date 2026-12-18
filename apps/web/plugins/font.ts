import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildAllFonts, type FontFiles } from '@railprint/font';
import type { DataLayout } from '@railprint/layout';
import type { RsbuildPlugin } from 'rstack/app';

/**
 * Cuts each site's fonts down to the characters they draw before each build
 * and dev start (see packages/font); their licences ship next to the site.
 */
export function pluginFont(layout: DataLayout): RsbuildPlugin {
  return {
    name: 'railprint-font',
    setup(api) {
      let fonts: FontFiles[] = [];
      const build = async () => {
        const all = await buildAllFonts(layout);
        fonts = [...all.values()].flat();
      };
      // Rstest compiles the tests through a dev server too; they draw no text.
      if (api.context.callerName !== 'rstest')
        api.onBeforeStartDevServer(build);
      api.onBeforeBuild(build);
      api.onAfterBuild(async () => {
        const copied = new Set<string>();
        for (const { license, licenseName } of fonts) {
          if (copied.has(licenseName)) continue;
          copied.add(licenseName);
          await copyFile(license, join(api.context.distPath, licenseName));
        }
      });
    },
  };
}
