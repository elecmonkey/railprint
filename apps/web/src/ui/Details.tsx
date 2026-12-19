import { useRef } from 'react';
import {
  lineStops,
  type RenderData,
  type RenderLine,
  type RenderStation,
} from '@railprint/render';
import type { Selection } from '../map/selection';
import { LineIcon, StationIcon } from './Icons';
import { formatKm, fullName } from './labels';
import { glassStyles, LiquidGlassLayer } from './LiquidGlassLayer';
import { Route } from './Route';
import styles from './Details.module.css';

interface Props {
  data: RenderData;
  selection: Selection;
  lines: Map<string, RenderLine>;
  stations: Map<string, RenderStation>;
  onSelect: (selection: Selection) => void;
  onFocusLine: (line: RenderLine) => void;
  onFocusStation: (station: RenderStation) => void;
  onClose: () => void;
}

/** Side panel for the selected line or station. */
export function Details(props: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const { selection, lines, stations, onClose, onFocusLine, onFocusStation } =
    props;
  const station = selection.station
    ? stations.get(selection.station)
    : undefined;
  const line = selection.line ? lines.get(selection.line) : undefined;
  if (!station && !line) return null;
  const focusLabel = station ? '定位到车站' : '缩放至线路';
  return (
    <aside
      ref={panelRef}
      className={`${styles.panel} ${glassStyles.glass} ${glassStyles.panel}`}
      aria-label="详情"
      data-covers-map
    >
      <LiquidGlassLayer targetRef={panelRef} radius={20} />
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.control}
          onClick={() =>
            station ? onFocusStation(station) : onFocusLine(line!)
          }
          aria-label={focusLabel}
          title={focusLabel}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="4" />
            <path d="M8 1.5v2.5M8 12v2.5M1.5 8H4M12 8h2.5" />
          </svg>
        </button>
        <button
          type="button"
          className={`${styles.control} ${styles.close}`}
          onClick={onClose}
          aria-label="关闭"
          title="关闭"
        >
          ×
        </button>
      </div>
      <div className={styles.scroll}>
        {station ? (
          <StationDetails {...props} station={station} from={line} />
        ) : (
          <LineDetails {...props} line={line!} />
        )}
      </div>
    </aside>
  );
}

function LineDetails({ data, line, onSelect }: Props & { line: RenderLine }) {
  const p = line.properties;
  const stops = lineStops(data, line);
  return (
    <>
      <header className={styles.header}>
        <span className={styles.icon}>
          <LineIcon line={line} />
        </span>
        <h2 lang={p.lang}>{p.name}</h2>
        <p className={styles.route}>
          <Route line={line} />
        </p>
      </header>
      <dl className={styles.facts}>
        <div>
          <dt>里程</dt>
          <dd>{formatKm(p.lengthKm)} km</dd>
        </div>
        <div>
          <dt>车站</dt>
          <dd>
            {
              stops.filter((s) => s.station.properties.kind === 'station')
                .length
            }
          </dd>
        </div>
      </dl>
      <section>
        <h3>沿线车站</h3>
        <ol className={styles.stops}>
          {stops.map(({ station, km }) => (
            <li key={station.properties.osm}>
              <button
                type="button"
                onClick={() =>
                  onSelect({ line: p.id, station: station.properties.osm })
                }
              >
                <span className={styles.km}>{formatKm(km)}</span>
                <span
                  className={
                    station.properties.kind === 'station'
                      ? undefined
                      : styles.muted
                  }
                  lang={station.properties.lang}
                >
                  {station.properties.name}
                </span>
                {station.properties.zh && (
                  <span className={styles.muted}>{station.properties.zh}</span>
                )}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function StationDetails({
  station,
  from,
  lines,
  onSelect,
}: Props & { station: RenderStation; from: RenderLine | undefined }) {
  const p = station.properties;
  return (
    <>
      {from && (
        <button
          type="button"
          className={styles.back}
          onClick={() => onSelect({ line: from.properties.id })}
        >
          ‹ <span lang={from.properties.lang}>{from.properties.name}</span>{' '}
          <Route line={from} dash="—" />
        </button>
      )}
      <header className={styles.header}>
        <span className={styles.icon}>
          <StationIcon station={station} />
        </span>
        <h2 lang={p.lang}>{fullName(station)}</h2>
        {p.zh && <p className={styles.route}>{p.zh}</p>}
      </header>
      <section>
        <h3>经过的线路</h3>
        <ul className={styles.links}>
          {p.lines
            .filter((id) => lines.has(id))
            .map((id) => (
              <LineRow
                key={id}
                line={lines.get(id)!}
                onClick={() => onSelect({ line: id })}
              />
            ))}
        </ul>
      </section>
    </>
  );
}

function LineRow({ line, onClick }: { line: RenderLine; onClick: () => void }) {
  const p = line.properties;
  return (
    <li>
      <button type="button" onClick={onClick}>
        <span
          className={styles.swatch}
          style={{ background: `var(--rp-line-${p.category})` }}
        />
        <span className={styles.lineText}>
          <span lang={p.lang}>{p.name}</span>
          <span className={`${styles.muted} ${styles.lineRoute}`}>
            <Route line={line} dash="—" />
          </span>
        </span>
      </button>
    </li>
  );
}
