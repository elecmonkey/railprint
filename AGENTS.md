# AGENTS.md

## Layout

| Path                | Contents                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/web`          | Web map viewer (React, CSS Modules)                                                              |
| `packages/layout`   | Canonical repository and data paths                                                              |
| `packages/sources`  | External data sources: download, resume, checksum, lock file                                     |
| `packages/catalog`  | Line catalog types, validation and CLI                                                           |
| `packages/osm`      | OSM PBF reader, osmium-based extracts and incremental updates                                    |
| `packages/railnet`  | Railway network model: track graph, places, relations, shortest paths                            |
| `packages/matching` | Catalog line ↔ OSM matching, confirmation, audit and the review report                           |
| `packages/release`  | Final line and station GeoJSON in `data/sites/<site>/release/`                                   |
| `packages/style`    | Design tokens: line, station and background styles, light and dark                               |
| `packages/render`   | Canvas renderer for the release data, shared by the web app and export                           |
| `packages/export`   | Flat image of the whole network with terrain, rivers and lakes                                   |
| `packages/font`     | Per-site Noto Sans SC, HK and JP subsets cut from `data/sites/<site>/release/`, built before web |
| `packages/basemap`  | Rivers and lakes in `packages/basemap/assets/` (committed; rarely rebuilt)                       |
| `packages/tiles`    | Global terrain tiles, built by hand and uploaded to their own site; see its README               |
| `data/`             | Committed data and ignored downloads, see [data/README.md](data/README.md)                       |

## Requirements

Node.js 24 or newer (TypeScript runs directly through Node's type stripping), pnpm, and osmium-tool (`brew install osmium-tool`).

```sh
pnpm install
```

## Commands

Run from the repository root:

| Command                                                       | Purpose                                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm sources status`                                         | Which external sources are present locally                                         |
| `pnpm sources fetch [id...]`                                  | Download missing sources and update the lock                                       |
| `pnpm sources verify [id...]`                                 | Re-hash downloaded files against the lock                                          |
| `pnpm run catalog check [--site <id>]`                        | Validate a site's line catalog and print a summary (default `main`)                |
| `pnpm run catalog notes [--site <id>]`                        | List catalog lines with open questions                                             |
| `pnpm osm update [id]`                                        | Apply OSM change files to a downloaded extract                                     |
| `pnpm osm extract [id]`                                       | Build the railway extract in `data/cache/osm/` (default `osm-china`)               |
| `pnpm match [--site <id>] [line-id...]`                       | Match catalog lines to OSM, write `data/cache/matching/<site>/report.{json,md}`    |
| `pnpm match confirm [--site <id>] <line-id...\|--all>`        | Record the current result of lines in `data/sites/<site>/catalog/`                 |
| `pnpm match audit [--site <id>]`                              | Re-route confirmed lines under the current rules and list differences              |
| `pnpm match overlaps [--site <id>] [line-id...]`              | List track lines share with other lines, so it counts twice                        |
| `pnpm release [--site <id>]`                                  | Build `data/sites/<site>/release/` from the confirmed catalog                      |
| `pnpm basemap`                                                | Rebuild rivers and lakes (see packages/basemap/README.md)                          |
| `pnpm tiles`                                                  | Build the terrain tiles in `packages/tiles/dist/` and their hash in `version.json` |
| `pnpm export [--site <id> --width --scale --theme --out ...]` | Render a site's network as an image in `data/cache/export/<site>/`                 |
| `pnpm font fetch`                                             | Download the fonts and their licences                                              |
| `pnpm font [--site <id>]`                                     | Build per-site cut-down fonts in `data/cache/font/<site>/` (all sites by default)  |

## JavaScript toolchain

The JavaScript toolchain is [Rstack](https://rstack.rs), run as `pnpm exec rs`.

| Command      | Purpose                                                                           |
| ------------ | --------------------------------------------------------------------------------- |
| `pnpm dev`   | Start the web app at http://localhost:3000                                        |
| `pnpm build` | Fetch the fonts (`pnpm font fetch`), then build the web app into `apps/web/dist/` |
| `pnpm test`  | Run all package tests                                                             |
| `pnpm check` | Lint, type check and format check (`rs check --type-check`)                       |

## Package conventions

- Internal packages export TypeScript sources directly (`"exports": { ".": "./src/index.ts" }`); there is no build step for them. Relative imports use the `.ts` extension and only erasable TypeScript syntax (`erasableSyntaxOnly`), so Node can run them as is.
- Node-side packages extend `tsconfig.node.json`; browser code extends `tsconfig.base.json`.
- Each package has its own `rstack.config.ts` with `define.test()`; tests live in `tests/` and import from `rstack/test`.
- CLIs resolve every path from the repository root (found through `pnpm-workspace.yaml`), so they work from any working directory.

## Updating data and the lock

Requires osmium-tool (`brew install osmium-tool`).

Sources are declared in `data/sources.json`, downloaded to `data/sources/` (ignored) and recorded in `data/sources.lock.json` (committed).

```sh
pnpm sources status
pnpm sources fetch [id...] [--force]
pnpm sources verify [id...]
```

- Only `pnpm sources fetch` and `pnpm osm update` write the lock; never edit it by hand.
- Run `verify` after `fetch` or `update`.
- Commit the lock together with data derived from those sources.
- Add a source: add it to `sources.json`, fetch, verify, commit both files.
- Refresh a source: `fetch <id> --force`, verify, rebuild derived data, commit.
- Proxy: run with `NODE_USE_ENV_PROXY=1` and `HTTPS_PROXY`; no proxy code.
- For China OSM map updates, follow [`update-map`](.agents/skills/update-map/SKILL.md). An authorized refresh includes verified repairs that preserve the ridden route. Ask the author when the evidence leaves a meaningful route choice.
- Before publishing, `pnpm match` must report every line as `confirmed`. Run `pnpm match audit` after an OSM refresh or a change to matching rules. A new route suggested by the audit needs evidence before adoption and author approval if it changes the ridden route.
- After `pnpm match confirm`, run `pnpm release` (with `--site <id>` for non-default sites) and commit `data/sites/<site>/catalog/` and `data/sites/<site>/release/` together.
- `pnpm release` resolves stations through the ordered `StationRule` pipeline in `packages/release/src/rules.ts` (`relationMembers` → `onTrack` → `nearTrack` → `curation`). For line-specific OSM station errors, curate the line in `lines.json` with `stations: { add, remove }` instead of editing `release/` or weakening general rules.
- `pnpm release` also lists every CJK character shown in `data/sites/<site>/release/characters.txt`; the web build cuts each site's fonts independently from its own character lists (configured in `data/sites/<site>/site.json`). After adding CJK text to the web app, run `pnpm release` for each site and commit the lists; a test fails while a character is missing. Local station names in `catalog/stations.json` also get a list per language (`characters.zh-HK.txt` for Noto Sans HK, `characters.ja.txt` for Noto Sans JP).

## Unrelated bugs

If you find a bug unrelated to the changes you’re making, mention it briefly and open a new issue to track it. Don’t stop to fix it.
