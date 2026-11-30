// Canonical Amber OS KDS aging contract (Track 2 PR 2C, D12 Defect 4,
// spec 08 section 2.2). Single source of truth for the TicketCard/Station
// surfaces: timer bands, accent strips, hold banners, and the KDS keymap.
// (TV KDS in packages/display keeps its own scale as a follow-up.)

export const AGING_WARNING_FROM_SECS = 480; // 8m — late band starts
export const AGING_CRITICAL_FROM_SECS = 900; // 15m — critical band starts
export const HOLD_ALERT_SECS = 720; // held course >=12m — fire soon
export const HOLD_URGENT_SECS = 900; // held course >=15m — fire now

export type AgingBand = 'fresh' | 'late' | 'critical';

export function agingBand(elapsedSeconds: number): AgingBand {
  if (elapsedSeconds >= AGING_CRITICAL_FROM_SECS) return 'critical';
  if (elapsedSeconds >= AGING_WARNING_FROM_SECS) return 'late';
  return 'fresh';
}

export interface BandMeta {
  badgeVariant: 'success' | 'warning' | 'danger';
  alertName: string;
  isFlashing: boolean;
}

export function bandMeta(band: AgingBand): BandMeta {
  if (band === 'critical') {
    return { badgeVariant: 'danger', alertName: 'CRITICAL', isFlashing: true };
  }
  if (band === 'late') {
    return { badgeVariant: 'warning', alertName: 'RUNNING LATE', isFlashing: false };
  }
  return { badgeVariant: 'success', alertName: 'NORMAL', isFlashing: false };
}

export const AGING_COLORS: Record<AgingBand, string> = {
  fresh: '#34D399',
  late: '#FBBF24',
  critical: '#FCA5A5',
};

// Literal Tailwind classes (JIT-scanned) for the canonical band treatments.
export const BAND_TEXT: Record<AgingBand, string> = {
  fresh: 'text-[#34D399] font-bold',
  late: 'text-[#FBBF24] font-bold',
  critical: 'text-[#FCA5A5] font-black animate-pulse',
};

export const BAND_STRIP: Record<AgingBand, string> = {
  fresh: 'bg-[#34D399]',
  late: 'bg-[#FBBF24]',
  critical: 'bg-[#FCA5A5]',
};

export function formatElapsed(secs: number): string {
  const m = Math.floor(secs / 60)
    .toString()
    .padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}
