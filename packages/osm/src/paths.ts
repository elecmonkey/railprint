import { join } from 'node:path';
import type { DataLayout } from '@railprint/layout';
import { readLock } from '@railprint/sources';
import { readExtractMeta } from './extract.ts';

/** Default OSM source id for the railway extract. */
export const RAIL_EXTRACT = {
  sourceId: 'osm-china',
  file: 'osm/china-rail.osm.pbf',
} as const;

export const railExtractPath = (
  layout: DataLayout,
  sourceId: string = RAIL_EXTRACT.sourceId,
) => join(layout.cache, 'osm', `${sourceId.replace(/^osm-/, '')}-rail.osm.pbf`);

/**
 * Return the extract path, failing when it is missing or was built from a
 * different snapshot than the one in the sources lock.
 */
export async function requireFreshRailExtract(
  layout: DataLayout,
  sourceId: string = RAIL_EXTRACT.sourceId,
): Promise<string> {
  const path = railExtractPath(layout, sourceId);
  const lock = await readLock(layout.sourcesLock);
  const entry = lock.entries[sourceId];
  if (!entry)
    throw new Error(
      `${sourceId} is not downloaded; run \`pnpm sources fetch ${sourceId}\``,
    );
  const meta = await readExtractMeta(path);
  const cmd =
    sourceId === RAIL_EXTRACT.sourceId
      ? 'pnpm osm extract'
      : `pnpm osm extract ${sourceId}`;
  if (!meta) throw new Error(`Railway extract missing; run \`${cmd}\``);
  if (meta.source.sha256 !== entry.sha256) {
    throw new Error(
      `Railway extract is from an older snapshot; run \`${cmd}\``,
    );
  }
  return path;
}
