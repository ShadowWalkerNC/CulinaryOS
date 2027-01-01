import React, { useEffect, useState } from 'react';
import { getApiBase } from '@culinaryos/shared';
import { useKitchen } from '../KitchenGate';
import type { AnalyticsSummary } from '../types';

const messages = {
  loading: 'Loading station analytics…',
  unavailable: 'Station analytics unavailable on this server.',
  denied: 'Station analytics access denied.',
  empty: 'No station analytics for this period.',
  error: 'Could not load station analytics.',
};
type AnalyticsState = AnalyticsSummary | keyof typeof messages;

function isSummary(data: unknown, station: string): data is AnalyticsSummary {
  if (!data || typeof data !== 'object') return false;
  const row = data as Partial<AnalyticsSummary>;
  const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  return row.stationId === station && count(row.periodMinutes) && row.periodMinutes > 0
    && count(row.queueDepth) && count(row.heldCount) && count(row.avgTicketSeconds)
    && typeof row.bumpRate === 'number' && Number.isFinite(row.bumpRate) && row.bumpRate >= 0;
}

async function readAnalytics(station: string, signal: AbortSignal, headers: HeadersInit): Promise<AnalyticsState> {
  const url = `${getApiBase()}/v1/kds/stations/${encodeURIComponent(station)}/analytics`;
  const res = await fetch(url, { headers, cache: 'no-store', signal });
  if (res.status === 401 || res.status === 403) return 'denied';
  if (res.status === 501 || res.status === 404) return 'unavailable';
  if (!res.ok) return 'error';
  if (res.status === 204) return 'empty';
  const body = await res.json();
  if (body?.ok === false) return 'error';
  if (body?.data === null) return 'empty';
  return isSummary(body?.data, station) ? body.data : 'error';
}

function fmt(secs: number): string {
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

/**
 * Modern bottom analytics bar for the KDS station matching the CulinaryOS Design System.
 * Shows avg ticket time, bump rate, queue depth, and held count.
 */
export function AnalyticsBar({ stationId }: { stationId: string }) {
  const { headers } = useKitchen();
  const [analytics, setAnalytics] = useState<AnalyticsState>('loading');
  useEffect(() => {
    const controller = new AbortController();
    let retry: number | undefined;
    async function poll() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const result = await readAnalytics(stationId, signal, headers()).catch(() => 'error' as const);
      if (controller.signal.aborted) return;
      setAnalytics(result);
      if (result !== 'unavailable' && result !== 'denied') {
        retry = window.setTimeout(poll, 30_000);
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(retry); };
  }, [stationId, headers]);

  if (typeof analytics === 'string') {
    return (
      <footer role="status" className="fixed bottom-0 inset-x-0 bg-[#0B0E14] border-t border-[#263248] px-4 py-2 text-center text-sm font-semibold text-slate-200">
        {messages[analytics]}
      </footer>
    );
  }

  const stats: { label: string; value: string; alert?: boolean }[] = [
    { label: 'Avg Ticket',   value: fmt(analytics.avgTicketSeconds) },
    { label: 'Bumps/hr',     value: analytics.bumpRate.toFixed(1) },
    { label: 'Queue',        value: String(analytics.queueDepth),  alert: analytics.queueDepth > 8 },
    { label: 'Held',         value: String(analytics.heldCount),   alert: analytics.heldCount > 0 },
    { label: 'Period',       value: `${analytics.periodMinutes}m` },
  ];

  return (
    <footer className="fixed bottom-0 left-0 right-0 bg-[#0B0E14]/95 backdrop-blur-md border-t border-[#263248] px-6 py-2.5 flex justify-center items-center gap-8 shadow-xs z-50 select-none">
      {stats.map((s) => (
        <div key={s.label} className="flex flex-col items-center gap-0.5">
          <span
            className={`font-mono text-base font-black tracking-tight ${
              s.alert ? 'text-amber-400' : 'text-white'
            }`}
          >
            {s.value}
          </span>
          <span className="text-[9px] font-bold text-slate-300 uppercase tracking-wider">
            {s.label}
          </span>
        </div>
      ))}
    </footer>
  );
}

