import {
  formatEndpoint,
  parseEndpoint,
  parseRef,
  type Catalog,
  type LineCategory,
  type OsmRef,
  type PathsFile,
  type StationLang,
  type StationsFile,
} from '@railprint/catalog';
import { placeKey } from '@railprint/matching';
import { projectOnSegment } from './geometry.ts';
import {
  PLACE_KIND,
  STATION_RULES,
  type StationContext,
  type StationRule,
} from './rules.ts';
import {
  haversine,
  nodeIndexOf,
  TrackNodeIndex,
  walkWay,
  wayIndexOf,
  type RailNetwork,
  type RailPlace,
} from '@railprint/railnet';

/** Place kinds shown on the map; yards and depots are not included. */
export type StationKind = 'station' | 'junction' | 'marker';

export interface ReleaseLine {
  id: string;
  name: string;
  /** Language of `name` when it is not Simplified Chinese. */
  lang?: StationLang;
  category: LineCategory;
  /** Endpoints as written in the catalog: a junction is `<name>`, a marker `[name]`. */
  from: string;
  to: string;
  /** Language of an endpoint's local name, as for its station. */
  fromLang?: StationLang;
  toLang?: StationLang;
  lengthKm: number;
  relations: { id: number; name: string }[];
  /** [lon, lat] from `from` to `to`. */
  coordinates: [number, number][];
}

export interface ReleaseStation {
  /** OSM object, e.g. `node/123`. */
  osm: string;
  /** The name as written locally. */
  name: string;
  /** The approved Simplified Chinese name, where the local name differs. */
  zh?: string;
  /** Language of `name` when it is not Simplified Chinese. */
  lang?: StationLang;
  kind: StationKind;
  /** True when some line starts or ends here. */
  endpoint: boolean;
  /** Ids of the lines passing through or ending here, in catalog order. */
  lines: string[];
  coordinates: [number, number];
}

export interface Release {
  lines: ReleaseLine[];
  stations: ReleaseStation[];
}

/** A junction's name as shown: 横山线路所 and 横山 are both `<横山>`. */
export function junctionName(name: string): string {
  return `<${name.replace(/线路所$/, '')}>`;
}

/** An endpoint's name as shown: `<横山>` for a junction, `[鸦雀岭西]` for a marker. */
function shownName(endpoint: { name: string; kind: StationKind }): string {
  return endpoint.kind === 'junction'
    ? junctionName(endpoint.name)
    : formatEndpoint(endpoint);
}

/** Same-name places closer than this are one station. */
const SAME_STATION_M = 2000;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export { projectOnSegment };
export class ReleaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReleaseError';
  }
}

/**
 * Where a line drawn to an off-track station should end. Paths end at a
 * track node, but in a station crossed by one long edge the nearest node can
 * lie hundreds of metres away, and two lines ending there stop short on
 * either side. When an edge leaving the end node passes closer to the station,
 * the line continues along it to the point nearest the station.
 */
function stationEnd(
  network: RailNetwork,
  end: number,
  previous: number,
  place: RailPlace,
): [number, number] | undefined {
  const { lon, lat } = network;
  const p: [number, number] = [place.lon, place.lat];
  let best = haversine(place.lon, place.lat, lon[end]!, lat[end]!);
  let point: [number, number] | undefined;
  for (let s = network.adjOffset[end]!; s < network.adjOffset[end + 1]!; s++) {
    const next = network.adjNode[s]!;
    if (next === previous) continue;
    const hit = projectOnSegment(
      p,
      [lon[end]!, lat[end]!],
      [lon[next]!, lat[next]!],
    );
    if (hit && hit.distance < best) {
      best = hit.distance;
      point = hit.point;
    }
  }
  return point;
}

/** Node indices of a stored path; throws when it no longer resolves. */
function walkPath(
  network: RailNetwork,
  id: string,
  segments: PathsFile['lines'][string],
): number[] {
  const nodes: number[] = [];
  for (const [wayId, fromId, toId] of segments) {
    const way = wayIndexOf(network, wayId);
    const a = nodeIndexOf(network, fromId);
    const b = nodeIndexOf(network, toId);
    const walked =
      way >= 0 && a >= 0 && b >= 0 ? walkWay(network, way, a, b) : undefined;
    if (!walked || (nodes.length && nodes.at(-1) !== a)) {
      throw new ReleaseError(
        `${id}: confirmed path is broken at way ${wayId}; run \`pnpm match\``,
      );
    }
    nodes.push(...(nodes.length ? walked.slice(1) : walked));
  }
  return nodes;
}

/**
 * Build the release from the confirmed catalog. Every catalog line must be
 * confirmed with a stored path; the output is deterministic for a given
 * extract, catalog and paths.
 */
export function buildRelease(
  network: RailNetwork,
  catalog: Catalog,
  paths: PathsFile,
  names: StationsFile = { version: 1, stations: {} },
  rules: StationRule[] = STATION_RULES,
): Release {
  const unconfirmed = catalog.lines.filter(
    (l) => !l.osm?.confirmed || !paths.lines[l.id]?.length,
  );
  if (unconfirmed.length) {
    throw new ReleaseError(
      `${unconfirmed.length} line(s) not confirmed, e.g. ${unconfirmed[0]!.id}; run \`pnpm match\``,
    );
  }

  const { lon, lat } = network;
  const langOf = (key: 'fromLang' | 'toLang', ref: OsmRef) => {
    const lang = names.stations[ref]?.lang;
    return lang ? { [key]: lang } : {};
  };
  const placeByRef = new Map(
    network.places.map((p) => [`${p.osm.type}/${p.osm.id}`, p]),
  );
  const lines: ReleaseLine[] = [];
  /** Lines through each path node. */
  const nodeLines = new Map<number, Set<number>>();

  /** A path's coordinates, reaching its off-track end stations. */
  const drawn = (nodes: number[], from: string, to: string) => {
    const coordinates: [number, number][] = nodes.map((n) => [
      lon[n]!,
      lat[n]!,
    ]);
    const start = placeByRef.get(from);
    const end = placeByRef.get(to);
    if (start && start.trackNode === undefined) {
      const point = stationEnd(network, nodes[0]!, nodes[1]!, start);
      if (point) coordinates.unshift(point);
    }
    if (end && end.trackNode === undefined) {
      const point = stationEnd(network, nodes.at(-1)!, nodes.at(-2)!, end);
      if (point) coordinates.push(point);
    }
    return coordinates.map(([x, y]): [number, number] => [
      round6(x),
      round6(y),
    ]);
  };

  catalog.lines.forEach((line, index) => {
    const osm = line.osm!;
    const nodes = walkPath(network, line.id, paths.lines[line.id]!);
    let lengthM = 0;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1]!;
      const b = nodes[i]!;
      lengthM += haversine(lon[a]!, lat[a]!, lon[b]!, lat[b]!);
    }
    for (const n of nodes) {
      let set = nodeLines.get(n);
      if (!set) nodeLines.set(n, (set = new Set()));
      set.add(index);
    }
    lines.push({
      id: line.id,
      name: line.name,
      ...(line.lang ? { lang: line.lang } : {}),
      category: line.category,
      from: formatEndpoint(parseEndpoint(line.from)),
      to: formatEndpoint(parseEndpoint(line.to)),
      ...langOf('fromLang', osm.from!),
      ...langOf('toLang', osm.to!),
      lengthKm: Math.round(lengthM / 100) / 10,
      relations: osm.relations ?? [],
      coordinates: drawn(nodes, osm.from!, osm.to!),
    });
  });

  // Stations along the lines are found by the station rules, in order; see
  // rules.ts. Each adds (or removes) stations on lines.
  const found = new Map<string, { place: RailPlace; lines: Set<number> }>();
  const context: StationContext = {
    network,
    catalog,
    lines,
    nodeLines,
    placeByRef,
    found,
    trackIndex: new TrackNodeIndex(network),
    listed: [],
  };
  for (const rule of rules) rule(context);

  /** The author's names for a station, which replace its OSM name. */
  function approved(
    ref: string,
  ): Partial<Pick<ReleaseStation, 'name' | 'zh' | 'lang'>> {
    const entry = names.stations[ref as OsmRef];
    return entry ? { name: entry.name, zh: entry.zh, lang: entry.lang } : {};
  }

  // Endpoints come from the catalog's osm block and may be unnamed track nodes.
  const endpoints = new Map<
    string,
    { name: string; kind: StationKind; lines: Set<number> }
  >();
  catalog.lines.forEach((line, index) => {
    for (const [pin, text] of [
      [line.osm!.from, line.from],
      [line.osm!.to, line.to],
    ] as const) {
      if (!pin)
        throw new ReleaseError(
          `${line.id}: confirmed line lacks an OSM endpoint`,
        );
      const endpoint = parseEndpoint(text);
      const kind: StationKind = endpoint.kind;
      const current = endpoints.get(pin) ?? {
        name: endpoint.name,
        kind,
        lines: new Set(),
      };
      current.lines.add(index);
      endpoints.set(pin, current);
    }
  });

  const stations: ReleaseStation[] = [];
  const consumed = new Set<string>();
  const pinned: { station: ReleaseStation; rank: number }[] = [];
  /** Each station's name in OSM, to recognise its duplicates there. */
  const osmNames = new Map<ReleaseStation, string>();
  for (const [ref, ep] of endpoints) {
    const hit = found.get(ref);
    const place = hit?.place ?? placeByRef.get(ref);
    const lines = new Set([...ep.lines, ...(hit?.lines ?? [])]);
    let coordinates: [number, number];
    let osmName: string | undefined;
    if (place) {
      coordinates = [round6(place.lon), round6(place.lat)];
      osmName = place.names[0];
    } else {
      const { type, id } = parseRef(ref);
      const n = type === 'node' ? nodeIndexOf(network, id) : -1;
      if (n < 0)
        throw new ReleaseError(
          `Endpoint ${ref} is not in the extract; run \`pnpm match\``,
        );
      coordinates = [round6(lon[n]!), round6(lat[n]!)];
      // A bare track node is on every line whose path runs through it.
      for (const l of nodeLines.get(n) ?? []) lines.add(l);
    }
    consumed.add(ref);
    const station: ReleaseStation = {
      osm: ref,
      name: shownName(ep),
      ...approved(ref),
      kind: ep.kind,
      endpoint: true,
      lines: [...lines].map((i) => catalog.lines[i]!.id),
      coordinates,
    };
    osmNames.set(station, osmName ?? ep.name);
    pinned.push({
      station,
      // A bare track node stands in for a station OSM lacks, or for a marker.
      rank: place ? rank(place) : 3,
    });
  }

  // Lines may pin the same station through different OSM objects, such as
  // its node and its area; keep the better one.
  pinned.sort((a, b) => a.rank - b.rank);
  for (const { station } of pinned) {
    const twin = stations.find(
      (s) =>
        s.kind === station.kind &&
        placeKey(s.name) === placeKey(station.name) &&
        haversine(
          s.coordinates[0],
          s.coordinates[1],
          station.coordinates[0],
          station.coordinates[1],
        ) < SAME_STATION_M,
    );
    if (twin) mergeLines(twin, station.lines);
    else stations.push(station);
  }
  for (const s of stations) mergeLines(s, []);

  /** Adds lines to a station, keeping them in catalog order. */
  function mergeLines(station: ReleaseStation, more: string[]) {
    const merged = new Set([...station.lines, ...more]);
    station.lines = catalog.lines
      .map((l) => l.id)
      .filter((id) => merged.has(id));
  }

  // Remaining places, merging OSM duplicates (a station tagged both as a
  // node and as an area) that share a name and lie close together.
  const rest = [...found]
    .filter(([ref]) => !consumed.has(ref))
    .sort(([, a], [, b]) => rank(a.place) - rank(b.place));
  const kept: ReleaseStation[] = [];
  for (const [ref, { place, lines: served }] of rest) {
    const name = place.names[0]!;
    const key = placeKey(name);
    const twin = [...stations, ...kept].find(
      (s) =>
        placeKey(osmNames.get(s)!) === key &&
        haversine(s.coordinates[0], s.coordinates[1], place.lon, place.lat) <
          SAME_STATION_M,
    );
    if (twin) {
      mergeLines(
        twin,
        [...served].map((i) => catalog.lines[i]!.id),
      );
      continue;
    }
    const kind = PLACE_KIND[place.railway]!;
    // OSM sometimes names a halt `一碗泉站`; the station is called 一碗泉.
    const shown = shownName({ name: name.replace(/(?<=.{2})站$/, ''), kind });
    const station: ReleaseStation = {
      osm: ref,
      name: shown,
      ...approved(ref),
      kind,
      endpoint: false,
      lines: [...served].sort((a, b) => a - b).map((i) => catalog.lines[i]!.id),
      coordinates: [round6(place.lon), round6(place.lat)],
    };
    osmNames.set(station, name);
    kept.push(station);
  }
  stations.push(...kept);
  stations.sort((a, b) => compareRef(a.osm, b.osm));
  return { lines, stations };
}

/** Prefer on-track nodes, then other nodes, then areas, when merging twins. */
function rank(place: RailPlace): number {
  if (place.trackNode !== undefined) return 0;
  return place.osm.type === 'node' ? 1 : 2;
}

function compareRef(a: string, b: string): number {
  const ra = parseRef(a);
  const rb = parseRef(b);
  return ra.type === rb.type ? ra.id - rb.id : ra.type < rb.type ? -1 : 1;
}
