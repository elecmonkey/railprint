declare module '@railprint/sites' {
  import type { SiteConfig } from '@railprint/layout';

  export interface SiteMeta {
    osm: { timestamp?: string };
    attribution: string;
    counts: { lines: number; stations: number; lengthKm: number };
    bytes?: { lines: number; stations: number };
  }

  export interface LoadedSite {
    id: string;
    config: SiteConfig;
    meta: SiteMeta;
    linesUrl: string;
    stationsUrl: string;
  }

  export const SITES: readonly { readonly id: string; readonly path: string }[];
  export function loadSite(id: string): Promise<LoadedSite>;
}
