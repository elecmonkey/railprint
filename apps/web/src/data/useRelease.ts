import { useEffect, useState } from 'react';
import type { SiteConfig } from '@railprint/layout';
import {
  prepareData,
  type LinesCollection,
  type RenderData,
  type StationsCollection,
} from '@railprint/render';
import { loadSite, SITES } from '@railprint/sites';

export interface ReleaseMeta {
  osm: { timestamp?: string };
  attribution: string;
  counts: { lines: number; stations: number; lengthKm: number };
  /** Size of each data file in bytes; older releases lack it. */
  bytes?: { lines: number; stations: number };
}

export type ReleaseState =
  /** `progress` is 0–1, or undefined while the total is unknown. */
  | { status: 'loading'; progress?: number }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      data: RenderData;
      meta: ReleaseMeta;
      site: SiteConfig;
    };

/** Match `pathname` against registered site paths (longest prefix wins). */
export function resolveSiteId(pathname: string): string {
  const normalized = pathname.endsWith('/') ? pathname : `${pathname}/`;
  let best: { id: string; path: string } | undefined;
  for (const site of SITES) {
    if (
      normalized.startsWith(site.path) &&
      (!best || site.path.length > best.path.length)
    ) {
      best = site;
    }
  }
  return best?.id ?? SITES[0]!.id;
}

/**
 * Fetch JSON, calling `onBytes` with each chunk's size as it arrives. The
 * sizes are of the file as stored: Content-Length would be the compressed
 * size when the server compresses, so the caller supplies the total.
 */
async function streamJson<T>(
  url: string,
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  if (!response.body) {
    const text = await response.text();
    onBytes(new TextEncoder().encode(text).length);
    return JSON.parse(text) as T;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onBytes(value.byteLength);
  }
  text += decoder.decode();
  return JSON.parse(text) as T;
}

/** Load the current site's release data and prepare it for drawing. */
export function useRelease(): ReleaseState {
  const [state, setState] = useState<ReleaseState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      const siteId = resolveSiteId(window.location.pathname);
      const loaded = await loadSite(siteId);
      if (signal.aborted) return;
      document.title = loaded.config.title;
      document.documentElement.lang = loaded.config.lang;
      const meta = loaded.meta;
      const total = meta.bytes
        ? meta.bytes.lines + meta.bytes.stations
        : undefined;
      let loadedBytes = 0;
      let shown = -1;
      const onBytes = (bytes: number) => {
        if (!total) return;
        loadedBytes += bytes;
        // Whole percents are enough; skip renders in between.
        const percent = Math.min(100, Math.floor((loadedBytes / total) * 100));
        if (percent === shown || signal.aborted) return;
        shown = percent;
        setState({ status: 'loading', progress: percent / 100 });
      };
      if (total) setState({ status: 'loading', progress: 0 });
      const [lines, stations] = await Promise.all([
        streamJson<LinesCollection>(loaded.linesUrl, signal, onBytes),
        streamJson<StationsCollection>(loaded.stationsUrl, signal, onBytes),
      ]);
      if (!signal.aborted)
        setState({
          status: 'ready',
          data: prepareData(lines, stations),
          meta,
          site: loaded.config,
        });
    })().catch((error: unknown) => {
      if (!signal.aborted)
        setState({ status: 'error', message: String(error) });
    });
    return () => controller.abort();
  }, []);
  return state;
}
