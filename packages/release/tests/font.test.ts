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

test('shownCharacters excludes lang-tagged local names and line names', async () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const release = {
    lines: [
      {
        name: '道南いさりび鉄道線',
        lang: 'ja',
        from: '旭川',
        to: 'ニセコ',
        toLang: 'ja',
        relations: [{ name: '道南いさりび鉄道線' }],
      },
    ],
    stations: [{ name: 'ニセコ', zh: '二世古', lang: 'ja' }],
  };
  const shown = await shownCharacters(root, release);
  for (const c of 'いさりびニセコ鉄線') expect(shown).not.toContain(c);
  for (const c of '二世古') expect(shown).toContain(c);
  const ja = localCharacters(release, 'ja');
  for (const c of '道南いさりび鉄道線ニセコ') expect(ja).toContain(c);
});
