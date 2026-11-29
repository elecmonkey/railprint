---
name: update-map
description: Check for or apply a newer China OSM snapshot to the Railprint map. Verify and repair existing ridden routes, and bring actual route choices to the author. Use record-trip to add or redefine ridden sections.
---

# Updating the Railprint map

A refresh follows OSM while preserving the route the author rode. A request to check for updates calls for a report or an isolated preview. A request to apply an update authorizes routine, evidence-backed repairs and a local data commit. Reply in the author's language.

## Preview the snapshot

1. Read the current sequence and replication URL from the China PBF header or extract metadata. Compare it with the provider's replication state. Keep the current railway extract available for comparison.
2. Apply the update in a temporary workspace with its own catalog, lock and data outputs. Run `pnpm osm update osm-china`, `pnpm sources verify osm-china`, `pnpm osm extract` and `pnpm match`. A full refresh uses `pnpm sources fetch osm-china --force` and still needs the old railway extract for comparison.
3. Read the matching report. Also inspect release differences where paths still resolve. OSM can move geometry or change station membership while the stored path remains valid.

## Preserve the ridden route

Stored paths are ordered `[way, fromNode, toNode]` triples in `data/catalog/paths.json`. Use `loadRailNetwork`, `nodeIndexOf`, `wayIndexOf` and `walkWay` from `@railprint/railnet` to expand the old and new paths. Use the catalog package's `loadPaths` and `savePaths` to keep the file in catalog order.

- Keep valid references where they still follow the same route. For a split, merge or replaced way ID, look up each original directed node pair in the new adjacency graph. Group consecutive edges by way, then expand the replacement and verify the ordered node sequence. Apply an equivalent reference repair directly to `paths.json`.
- When OSM inserts, removes or moves nodes, try rebuilding only the affected span between nearby surviving anchors. Expand the span around the break as needed to find unambiguous anchors. Favor the original geometry, continuity, direction and railway or connector. A short turnout or crossover can be routine when it reconnects the original corridor and leaves the service path intact. Keep the rest of the stored path and retain pinned endpoints and author-chosen relations.
- Compare the complete old and proposed tracks in both directions using point-to-segment distance. Examine where the paths diverge, the affected stations and junctions, the railway or connector used, and any reversals. Use the matcher result as a candidate when it helps. Similar total length and a small view of the break can hide a change elsewhere on the line.

Apply these routine repairs without asking individually, even when the initial result was `review` or `failed`. Those statuses indicate that the old record could not be replayed. Verify the repaired path with the matcher. An audit finding is a lead to investigate, with the confirmed ridden route as the baseline.

Ask the author only when the evidence leaves a material decision about the ridden route. Examples are competing link lines or corridors, a changed endpoint or direction, and a local break that cannot be resolved without choosing between materially different paths. Show the old route, the proposed routes, the actual diverging segment, and the evidence for the choice. In the 4984 update, Luoyang's 13.4 km candidate kept the old loop while the 9.4 km route turned onto a different connector. That needed a decision. Split ways and small, verified adjustments along the existing corridor went through automatically.

## Validate and publish

- Finish all independent routine repairs while awaiting any route decision. Keep the unresolved refresh staged and keep the current coherent snapshot in use until the decision is made.
- Run `pnpm run catalog check` and a full `pnpm match`. Require every line to be `confirmed`. Run `pnpm match audit`, investigate its findings and report only material choices that still need the author. Run `pnpm release` and review route, station and character-list differences.
- For an authorized refresh, promote the verified source, extract, generated lock, catalog and release together. Commit the tracked data together. Push only when asked. Summarize the snapshot and repairs, including any meaningful local changes that were accepted.
