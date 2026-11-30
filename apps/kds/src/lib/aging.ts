// Canonical Amber OS KDS aging contract (Track 2 PR 2C, D12 Defect 4).
// Single source of truth for every ticket-aging surface: timer bands,
// accent strips, hold banners, and the recall tray. Thresholds and colors
// MUST NOT be redefined per component.

export const AGING_FRESH_SECS = 480; // <8m — on pace
export const AGING_LATE_SECS = 840; // 8–14m — running late
export const AGING_CRITICAL_SECS = 900; // >=15m — critical
export const HOLD_ALERT_SECS = 720; // held course >=12m — fire soon
export const HOLD_URGENT_SECS = AGING_CRITICAL_SECS; // held course >=15m — fire now

export type AgingBand = 'fresh' | 'late' | 'critical';

export function agingBand(elapsedSeconds: number): AgingBand {
  if (elapsedSeconds >= AGING_CRITICAL_SECS) return 'critical';
  if (elapsedSeconds >= AGING_LATE_SECS) return 'late';
  return 'fresh';
}

export const AGING_COLORS: Record<AgingBand, string> = {
  fresh: '#34D399',
  late: '#FBBF24',
  critical: '#FCA5A5',
};

export function formatElapsed(secs: number): string {
  const m = Math.floor(secs / 60)
    .toString()
    .padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}
