import { parseRef, type Catalog, type CatalogLine } from '@railprint/catalog';
import { placeKey } from '@railprint/matching';
import {
  haversine,
  type RailNetwork,
  type RailPlace,
  type TrackNodeIndex,
} from '@railprint/railnet';
import { projectOnSegment } from './geometry.ts';
import type { ReleaseLine, StationKind } from './build.ts';

/**
 * Station rules. A rule decides which stations lie on which lines: it reads
 * the context and adds stations to lines (or removes them). `buildRelease`
 * runs the rules in order, so a later rule sees and may undo an earlier one,
 * and the author's curation comes last. To change how stations are found,
 * add a rule or replace the list passed to `buildRelease`; do not edit
 * `release/` by hand.
 */
export type StationRule = (context: StationContext) => void;

export interface StationContext {
  network: RailNetwork;
  catalog: Catalog;
  /** The drawn lines, parallel to `catalog.lines`. */
  lines: ReleaseLine[];
  /** Lines (indices) through each track node of their paths. */
  nodeLines: Map<number, Set<number>>;
  placeByRef: Map<string, RailPlace>;
  trackIndex: TrackNodeIndex;
  /** Stations found so far, by OSM ref, with the lines they are on. */
  found: Map<string, { place: RailPlace; lines: Set<number> }>;
  /** Stations each line's relations list along its path; set by `relationMembers`. */
  listed: number[];
}

/** Place kinds shown on the map. */
export const PLACE_KIND: Record<string, StationKind | undefined> = {
  station: 'station',
  halt: 'station',
  junction: 'junction',
  service_station: 'junction',
  crossover: 'junction',
};

/** A relation's member station belongs to a line within this distance of its path. */
export const MEMBER_RADIUS_M = 2000;
/** A station or halt this close to a line's drawn track may be on that line. */
export const ON_LINE_M = 60;
/** Grid cell size (degrees) of the segment index; far above ON_LINE_M. */
const CELL_DEG = 0.005;
/** Names of objects that are not a railway station in service: bus stations, former sites, yards named after a station, depots. */
export const NOT_A_STATION = /汽车站$|（旧址）$|.站.+$|机辆段）?$/;

/** Same-name places closer than this are one station. */
const SAME_STATION_M = 2000;

const refOf = (place: RailPlace) => `${place.osm.type}/${place.osm.id}`;

/** Put a place on a line, unless it is not a railway station in service. */
export function addStation(
  context: StationContext,
  place: RailPlace,
  line: number,
  force = false,
): void {
  if (
    !force &&
    (!PLACE_KIND[place.railway] || NOT_A_STATION.test(place.names[0] ?? ''))
  )
    return;
  const ref = refOf(place);
  const entry = context.found.get(ref) ?? {
    place,
    lines: new Set<number>(),
  };
  entry.lines.add(line);
  context.found.set(ref, entry);
}

/** Lines whose path passes within `radius` of a point. */
function linesNear(
  context: StationContext,
  lon: number,
  lat: number,
  radius: number,
): Set<number> {
  const near = new Set<number>();
  for (const { node } of context.trackIndex.within(lon, lat, radius)) {
    for (const l of context.nodeLines.get(node) ?? []) near.add(l);
  }
  return near;
}

/**
 * OSM route relations list their stations as members, the most reliable
 * signal: geometry alone cannot tell a hub whose platforms serve a line from
 * a station the line merely passes. Members within MEMBER_RADIUS_M of the
 * line's path count.
 */
export const relationMembers: StationRule = (context) => {
  const { network, catalog } = context;
  const relationById = new Map(network.relations.map((r) => [r.id, r]));
  catalog.lines.forEach((line, index) => {
    const members = (line.osm!.relations ?? []).flatMap((pin) => [
      ...(relationById.get(pin.id)?.places ?? []),
    ]);
    const stations = new Set<number>();
    for (const p of members) {
      const place = network.places[p]!;
      if (
        linesNear(context, place.lon, place.lat, MEMBER_RADIUS_M).has(index)
      ) {
        addStation(context, place, index);
        if (place.railway === 'station' || place.railway === 'halt')
          stations.add(p);
      }
    }
    context.listed[index] = stations.size;
  });
};

/** Place nodes lying on a line's path itself. */
export const onTrack: StationRule = (context) => {
  for (const place of context.network.places) {
    if (place.trackNode === undefined) continue;
    for (const l of context.nodeLines.get(place.trackNode) ?? [])
      addStation(context, place, l);
  }
};

/**
 * Stations and halts beside a line's drawn track: OSM relations are often
 * incomplete, and a station node lies off the track, sometimes beside a long
 * edge far from any track node. A station that other relations list but this
 * line's do not belongs to a parallel line (京沪线 beside 沪宁城际, a 动车
 * line beside conventional stations), and a 动车 line with listed stations is
 * complete. Needs `relationMembers` before it.
 */
export const nearTrack: StationRule = (context) => {
  const { network, catalog, lines } = context;
  // The line relations (route=railway) that list each place. Service routes
  // (route=train) list stops of any line they run over.
  const listedBy = new Map<number, Set<number>>();
  for (const relation of network.relations) {
    if (relation.route !== 'railway') continue;
    for (const p of relation.places) {
      let set = listedBy.get(p);
      if (!set) listedBy.set(p, (set = new Set()));
      set.add(relation.id);
    }
  }
  const cells = new Map<string, { line: number; i: number }[]>();
  lines.forEach((l, line) => {
    if (l.category === 'emu' && context.listed[line]) return;
    for (let i = 1; i < l.coordinates.length; i++) {
      const [x0, y0] = l.coordinates[i - 1]!;
      const [x1, y1] = l.coordinates[i]!;
      const cx0 = Math.floor(Math.min(x0, x1) / CELL_DEG);
      const cx1 = Math.floor(Math.max(x0, x1) / CELL_DEG);
      const cy0 = Math.floor(Math.min(y0, y1) / CELL_DEG);
      const cy1 = Math.floor(Math.max(y0, y1) / CELL_DEG);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const key = `${cx},${cy}`;
          const list = cells.get(key);
          if (list) list.push({ line, i });
          else cells.set(key, [{ line, i }]);
        }
      }
    }
  });
  /** Places where a catalog line starts or ends: junctions shared by lines. */
  const meeting = new Set<string | undefined>(
    catalog.lines.flatMap((l) => [l.osm!.from, l.osm!.to]),
  );
  const pinnedRelations = catalog.lines.map(
    (l) => new Set((l.osm!.relations ?? []).map((r) => r.id)),
  );
  network.places.forEach((place, placeIndex) => {
    if (place.railway !== 'station' && place.railway !== 'halt') return;
    const others = meeting.has(refOf(place))
      ? []
      : [...(listedBy.get(placeIndex) ?? [])];
    const p: [number, number] = [place.lon, place.lat];
    const cx = Math.floor(place.lon / CELL_DEG);
    const cy = Math.floor(place.lat / CELL_DEG);
    const done = new Set<number>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const { line, i } of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (done.has(line)) continue;
          if (
            others.length &&
            !others.some((id) => pinnedRelations[line]!.has(id))
          )
            continue;
          const a = lines[line]!.coordinates[i - 1]!;
          const b = lines[line]!.coordinates[i]!;
          const d = Math.min(
            haversine(p[0], p[1], a[0], a[1]),
            haversine(p[0], p[1], b[0], b[1]),
            projectOnSegment(p, a, b)?.distance ?? Infinity,
          );
          if (d <= ON_LINE_M) {
            done.add(line);
            addStation(context, place, line);
          }
        }
      }
    }
  });
};

/**
 * The author's curation, from a line's `stations` in the catalog: `add`
 * puts the listed OSM stations on the line even where no other rule would,
 * `remove` takes them off. Runs last, so it has the final say.
 */
export const curation: StationRule = (context) => {
  context.catalog.lines.forEach((line: CatalogLine, index) => {
    for (const ref of line.stations?.add ?? []) {
      const place = context.placeByRef.get(ref);
      if (!place) {
        throw new Error(
          `${line.id}: stations.add ${ref} is not in the extract`,
        );
      }
      addStation(context, place, index, true);
    }
    for (const ref of line.stations?.remove ?? []) {
      parseRef(ref);
      const target = context.placeByRef.get(ref);
      // OSM often maps a station twice (a node and an area); both go.
      for (const [other, entry] of context.found) {
        const place = entry.place;
        const same =
          other === ref ||
          (target !== undefined &&
            placeKey(place.names[0] ?? '') ===
              placeKey(target.names[0] ?? '') &&
            haversine(place.lon, place.lat, target.lon, target.lat) <
              SAME_STATION_M);
        if (!same) continue;
        entry.lines.delete(index);
        if (!entry.lines.size) context.found.delete(other);
      }
    }
  });
};

/** The rules `buildRelease` runs by default, in order. */
export const STATION_RULES: StationRule[] = [
  relationMembers,
  onTrack,
  nearTrack,
  curation,
];
