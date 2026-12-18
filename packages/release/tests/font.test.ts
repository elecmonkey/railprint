import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dataLayout, listSites, readSiteConfig } from '@railprint/layout';
import { expect, test } from 'rstack/test';
import {
  CHARACTERS_FILE,
  localCharacters,
  localCharactersFile,
  shownCharacters,
} from '../src/font.ts';

test('the committed character list covers every character each site shows', async () => {
  const layout = dataLayout(
    fileURLToPath(new URL('../../..', import.meta.url)),
  );
  for (const site of listSites(layout)) {
    const config = readSiteConfig(site);
    const read = (file: string) =>
      readFileSync(`${site.release}/${file}`, 'utf8');
    const properties = (file: string) =>
      (
        JSON.parse(read(file)) as { features: { properties: never }[] }
      ).features.map((f) => f.properties);
    const shown = await shownCharacters(layout.root, {
      lines: properties('lines.geojson'),
      stations: properties('stations.geojson'),
    });
    const covered = new Set(read(CHARACTERS_FILE).trim());
    const missing = [...shown].filter((c) => !covered.has(c));
    // Run `pnpm release --site <id>` after adding CJK text to the web app.
    expect(missing.join(''), `${site.id}: ${CHARACTERS_FILE}`).toBe('');
    for (const font of config.fonts) {
      if (!font.lang) continue;
      const local = localCharacters(
        {
          lines: properties('lines.geojson'),
          stations: properties('stations.geojson'),
        },
        font.lang,
      );
      expect(
        read(localCharactersFile(font.lang)).trim(),
        `${site.id}: ${font.characters}`,
      ).toBe(local);
    }
  }
});

test('lists the characters of local names by language', () => {
  const release = {
    lines: [
      {
        name: '广深港高铁',
        from: '广州南',
        to: '香港西九龍',
        toLang: 'zh-HK',
        relations: [],
      },
    ],
    stations: [
      { name: '旺角東', zh: '旺角东', lang: 'zh-HK' },
      { name: '深圳北' },
    ],
  };
  expect(localCharacters(release, 'zh-HK')).toBe(
    [...new Set('旺角東香港西九龍')].sort().join(''),
  );
  expect(localCharacters(release, 'ja')).toBe('');
});

test('shownCharacters excludes lang-tagged local station names and endpoints', async () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const shown = await shownCharacters(root, {
    lines: [
      {
        name: '宗谷',
        from: '旭川',
        to: 'ニセコ',
        toLang: 'ja',
        relations: [],
      },
    ],
    stations: [{ name: 'ニセコ', zh: '二世古', lang: 'ja' }],
  });
  expect(shown).not.toContain('ニ');
  expect(shown).not.toContain('セ');
  expect(shown).not.toContain('コ');
  expect(shown).toContain('二');
  expect(shown).toContain('世');
  expect(shown).toContain('古');
});
