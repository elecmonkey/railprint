/**
 * The line catalog: every railway section the map draws, divided the way the
 * author divides the network, and how each one corresponds to OSM. Two files
 * in data/catalog/: lines.json (this model) and paths.json (the confirmed
 * track paths, see paths.ts).
 */

import type { StationLang } from './stations.ts';

/** How a line is drawn and routed. */
export const LINE_CATEGORIES = ['emu', 'conventional', 'link'] as const;
/** emu: lines with 动车 (red); conventional: 普速 (black); link: 联络线 (grey). */
export type LineCategory = (typeof LINE_CATEGORIES)[number];

/** An OSM object written as `node/123` or `way/456`. */
export type OsmRef = `${'node' | 'way'}/${number}`;

export interface RelationRef {
  id: number;
  /** OSM name at confirmation time, for readability only. */
  name: string;
}

/**
 * Correspondence with OSM. Written by `pnpm match confirm`; endpoints may also
 * be set by hand where OSM has no named object (e.g. an unnamed junction).
 */
export interface LineOsm {
  /** Object the line starts at: a station, junction or bare track node. */
  from?: OsmRef;
  to?: OsmRef;
  /** Infrastructure relations the path follows. */
  relations?: RelationRef[];
  /**
   * The author chose `relations` (e.g. a branch through a station instead of
   * the main line): confirming and auditing route along them rather than by
   * the general rules.
   */
  fixedRelations?: boolean;
  /** Date (YYYY-MM-DD) the author confirmed the line; its path is then in paths.json. */
  confirmed?: string;
}

/**
 * The author's curation of the stations on a line, applied after the rules
 * that find them: OSM stations to add and to remove. Written by hand, after
 * checking the line's real station list.
 */
export interface LineStations {
  add?: OsmRef[];
  remove?: OsmRef[];
}

export interface CatalogLine {
  /**
   * Stable identifier, `<name>/<from>-<to>` when created. Never changed
   * afterwards, even if the name or endpoints are corrected; paths.json refers
   * to lines by id.
   */
  id: string;
  /** Display name, e.g. 西延高铁. */
  name: string;
  /** Language of `name` when it is not Simplified Chinese, e.g. `ja`. */
  lang?: StationLang;
  /** Endpoint in catalog notation, see endpoint.ts. */
  from: string;
  to: string;
  category: LineCategory;
  osm?: LineOsm;
  stations?: LineStations;
  /** Free-form remarks, including open questions for review. */
  notes?: string[];
}

export interface Catalog {
  version: 2;
  lines: CatalogLine[];
}
