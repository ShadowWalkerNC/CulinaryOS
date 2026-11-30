import React, { useState } from 'react';
import type { KitchenTicket } from '../types';
import { BumpButton } from './BumpButton';
import {
  CulinaryBadge,
  AlertTriangle,
  PauseCircle,
  Flame,
  Check,
  Trash2,
  Flag,
  CheckCircle2,
} from '@culinaryos/ui';
import {
  translateTicketItem,
  abbreviateItemName,
  abbreviateModifier,
  apiHeaders,
  getApiBase,
  type SupportedLanguage,
} from '@culinaryos/shared';
import {
  HOLD_ALERT_SECS,
  HOLD_URGENT_SECS,
  agingBand,
  formatElapsed,
  type AgingBand,
} from '../lib/aging';

interface Props {
  ticket: KitchenTicket;
  language?: SupportedLanguage;
  selected?: boolean;
  onBump: (ticketId: string) => Promise<void>;
  onFire?: (ticketId: string) => Promise<void>;
  onQuickScrap?: (payload: {
    ingredient: string;
    itemName: string;
    quantity: number;
    reason: 'dropped' | 'burned' | 'spoiled' | 'overportion' | 'void_cooked';
  }) => Promise<void>;
}

/** Canonical aging bands: <8m fresh, 8–14m late, >=15m critical (see lib/aging.ts). */
function getTimerMeta(secs: number): {
  badgeVariant: 'success' | 'warning' | 'danger';
  textColor: string;
  label: string;
  alertName: string;
  band: AgingBand;
} {
  const band = agingBand(secs);
  const label = formatElapsed(secs);
  if (band === 'fresh') {
    return {
      badgeVariant: 'success',
      textColor: 'text-[#34D399] font-bold',
      label,
      alertName: 'NORMAL',
      band,
    };
  }
  if (band === 'late') {
    return {
      badgeVariant: 'warning',
      textColor: 'text-[#FBBF24] font-bold',
      label,
      alertName: 'RUNNING LATE',
      band,
    };
  }
  return {
    badgeVariant: 'danger',
    textColor: 'text-[#FCA5A5] font-black animate-pulse',
    label,
    alertName: 'CRITICAL',
    band,
  };
}

const BAND_STRIP: Record<AgingBand, string> = {
  fresh: 'bg-[#34D399]',
  late: 'bg-[#FBBF24]',
  critical: 'bg-[#FCA5A5]',
};

const STATUS_LABEL: Record<string, string> = {
  queued: 'QUEUED',
  cooking: 'COOKING',
  ready: 'READY',
  bumped: 'BUMPED',
};

/**
 * Single kitchen ticket card matching the CulinaryOS Design System.
 * Supports dual-language translation, 86 inventory countdowns, multi-course pacing, and quick scrap logging.
 */
export function TicketCard({
  ticket,
  language = 'en',
  selected = false,
  onBump,
  onFire,
  onQuickScrap,
}: Props) {
  const elapsed = ticket.elapsedSeconds ?? 0;
  const timer = getTimerMeta(elapsed);
  const isHeld = ticket.courseHoldStatus === 'held';
  const canBump = !isHeld && ticket.status !== 'voided';
  const [scrapItemName, setScrapItemName] = useState<string | null>(null);
  const [scrapSuccess, setScrapSuccess] = useState(false);
  const [completedItemIds, setCompletedItemIds] = useState<Set<string>>(new Set());

  const toggleItemComplete = (itemId: string) => {
    setCompletedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  // Multi-course pacing tiers: held >= 12m warns, held >= 15m is urgent.
  const isPacingAlert = isHeld && elapsed >= HOLD_ALERT_SECS;
  const isPacingUrgent = isHeld && elapsed >= HOLD_URGENT_SECS;

  // Accent bar color at top of card: hold tiers win, else the canonical band.
  const topAccentColor = isPacingUrgent
    ? 'bg-red-600 animate-pulse'
    : isHeld
      ? 'bg-amber-500'
      : BAND_STRIP[timer.band];

  async function handleQuickScrapSubmit(
    itemName: string,
    reason: 'dropped' | 'burned' | 'spoiled' | 'overportion' | 'void_cooked'
  ) {
    if (onQuickScrap) {
      await onQuickScrap({
        ingredient: itemName,
        itemName,
        quantity: 1,
        reason,
      });
    } else {
      // Direct API fallback
      const tenantId = (import.meta as any).env?.VITE_TENANT_ID || '00000000-0000-0000-0000-000000000001';
      await fetch(`${getApiBase()}/v1/ops/waste/quick`, {
        method: 'POST',
        headers: apiHeaders(tenantId),
        body: JSON.stringify({ ingredient: itemName, itemName, quantity: 1, reason }),
      }).catch(() => {});
    }

    setScrapItemName(null);
    setScrapSuccess(true);
    setTimeout(() => setScrapSuccess(false), 2000);
  }

  return (
    <article
      data-selected={selected || undefined}
      className={`bg-[#0B0E14] border-2 text-white rounded-2xl shadow-md p-5 flex flex-col gap-3 min-w-[320px] max-w-[380px] shrink-0 relative overflow-hidden transition-all hover:shadow-lg ${
        selected
          ? 'border-amber-400 ring-2 ring-amber-400/60'
          : 'border-[#475569] hover:border-[#98A6BA]'
      }`}
    >
      {/* Top accent indicator strip */}
      <div className={`absolute top-0 left-0 right-0 h-1.5 ${topAccentColor}`} />

      {/* Pacing Alert Warning Banner: amber at >=12m, red pulse at >=15m */}
      {isPacingAlert && (
        <div
          className={`mt-1 px-2.5 py-1.5 font-black text-[11px] rounded-lg uppercase tracking-wider flex items-center justify-between ${
            isPacingUrgent
              ? 'bg-red-600 text-white animate-pulse'
              : 'bg-amber-500 text-slate-950'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>PACING ALERT: FIRE COURSE {ticket.courseNumber} NOW!</span>
          </div>
          <span className="font-mono">+{Math.floor(elapsed / 60)}m</span>
        </div>
      )}

      {/* Header row */}
      <div className="flex justify-between items-start pt-1">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-black text-base text-white uppercase tracking-tight">
              {ticket.tableLabel}
            </span>
            {ticket.stationName && (
              <span className="text-[10px] font-bold px-2 py-0.5 bg-[#141923] text-slate-200 border border-[#263248] rounded uppercase tracking-wider">
                {ticket.stationName}
              </span>
            )}
          </div>
          {ticket.seatNumber != null && (
            <div className="text-[11px] font-medium text-slate-300 mt-0.5">
              Seat #{ticket.seatNumber}
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-1.5">
          {/* Course badge */}
          <CulinaryBadge variant="brand">
            Course {ticket.courseNumber}
          </CulinaryBadge>

          {/* Hold / Fired Status Badge */}
          {isHeld ? (
            <CulinaryBadge variant="warning" className="flex items-center gap-1 font-bold">
              <PauseCircle className="w-3.5 h-3.5" />
              <span>HELD</span>
            </CulinaryBadge>
          ) : (
            <CulinaryBadge variant="success" className="flex items-center gap-1 font-bold">
              <Flame className="w-3.5 h-3.5 text-amber-300" />
              <span>FIRED</span>
            </CulinaryBadge>
          )}
        </div>
      </div>

      {/* Status indicator bar */}
      <div className="flex items-center justify-between pb-2 border-b border-[#263248] text-[10px]">
        <span className="text-slate-300 font-mono uppercase">
          ID: {(ticket.id ?? '').slice(-6).toUpperCase()}
        </span>
        <span className="font-bold uppercase tracking-wider text-slate-200">
          {STATUS_LABEL[ticket.status] ?? (ticket.status ?? 'PENDING').toUpperCase()}
        </span>
      </div>

      {/* Ticket Items with Dual-Language & 86 Countdowns */}
      <ul className="flex flex-col gap-2.5 my-1">
        {ticket.items.map((item: any) => {
          const isCompleted = completedItemIds.has(item.id);
          const trans = translateTicketItem(
            { name: item.name, quantity: item.quantity || 1, modifiers: item.modifiers || [] },
            language
          );
          const hasTranslation = language !== 'en' && trans.translatedName !== item.name;
          const translatedMods = (trans.translatedModifiers ?? []).map((m: string) => abbreviateModifier(m));
          const displayName = language === 'en' ? abbreviateItemName(item.name) : trans.translatedName;

          return (
            <li
              key={item.id}
              className={`text-xs group relative rounded-xl p-2 transition-all cursor-pointer border ${
                isCompleted
                  ? 'bg-[#0B0E14] border-[#263248] opacity-60'
                  : 'bg-[#141923] hover:bg-[#1C2331] border-[#475569] shadow-2xs'
              }`}
              onClick={() => toggleItemComplete(item.id)}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 flex-1">
                  {/* Progressive Item Checkoff Box */}
                  <div
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors mt-0.5 ${
                      isCompleted
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'border-[#64748B] bg-[#0B0E14] hover:border-amber-400'
                    }`}
                  >
                    {isCompleted && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
                  </div>

                  <span className="font-mono font-black text-xs bg-amber-400/15 text-amber-300 px-1.5 py-0.5 rounded border border-amber-400/30 shrink-0">
                    ×{item.quantity}
                  </span>

                  <div className="flex flex-col">
                    {/* Primary Name (Abbreviated or Translated) */}
                    <span
                      className={`font-black text-sm text-white leading-snug tracking-tight ${
                        isCompleted ? 'line-through text-slate-400' : ''
                      }`}
                    >
                      {displayName}
                    </span>

                    {/* Dual-Language / Full Name Subtitle */}
                    {hasTranslation ? (
                      <span className="text-[10px] text-zinc-500 font-medium italic">
                        ({abbreviateItemName(item.name)})
                      </span>
                    ) : (
                      item.name !== displayName && (
                        <span className="text-[10px] text-zinc-400 font-medium">
                          {item.name}
                        </span>
                      )
                    )}
                  </div>
                </div>

                {/* 86 Countdown Indicator & Quick Waste Action */}
                <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  {item.countRemaining != null && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight ${
                        item.countRemaining <= 0
                          ? 'bg-red-600 text-white animate-pulse'
                          : item.countRemaining <= 5
                            ? 'bg-amber-500 text-zinc-950 font-bold'
                            : 'bg-zinc-200 text-zinc-700'
                      }`}
                    >
                      {item.countRemaining <= 0 ? "86'D" : `${item.countRemaining} LEFT`}
                    </span>
                  )}

                  <button
                    onClick={() => setScrapItemName(scrapItemName === item.name ? null : item.name)}
                    aria-label={`Log scrap for ${item.name}`}
                    aria-expanded={scrapItemName === item.name}
                    title="Log kitchen scrap / waste"
                    className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-red-600 hover:bg-red-50 active:bg-red-100 active:scale-[0.96] transition shrink-0"
                  >
                    <Trash2 className="w-4 h-4 text-zinc-400 group-hover:text-red-500" />
                  </button>
                </div>
              </div>

              {/* Quick Scrap Reason Dropdown */}
              {scrapItemName === item.name && (
                <div className="mt-1.5 p-2 bg-zinc-900 text-white rounded-xl border border-zinc-700 space-y-1 z-10 shadow-lg" onClick={(e) => e.stopPropagation()}>
                  <div className="text-[10px] font-bold text-zinc-400 uppercase">
                    Log Quick Scrap: {item.name}
                  </div>
                  <div className="grid grid-cols-3 gap-1 pt-1">
                    {(['dropped', 'burned', 'spoiled', 'overportion', 'void_cooked'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => handleQuickScrapSubmit(item.name, r)}
                        className="min-h-[48px] px-2 py-2 text-[11px] font-bold bg-zinc-800 hover:bg-red-600 active:bg-red-700 text-zinc-200 hover:text-white rounded-lg transition text-center leading-tight"
                      >
                        {r.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Modifiers (Dual-Language & Abbreviated) */}
              {item.modifiers && item.modifiers.length > 0 && (
                <div className={`pl-8 text-[11px] text-slate-300 mt-1 font-bold ${isCompleted ? 'line-through text-slate-500' : ''}`}>
                  {translatedMods.join(' · ')}
                  {hasTranslation && (
                    <span className="block text-[10px] text-slate-400 italic">
                      ({item.modifiers.map((m: string) => abbreviateModifier(m)).join(' · ')})
                    </span>
                  )}
                </div>
              )}

              {item.notes && (
                <div className="ml-8 mt-1 px-2 py-1 bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[10px] font-bold rounded flex items-center gap-1">
                  <Flag className="w-3 h-3 text-amber-300" />
                  <span>{item.notes}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Scrap confirmation alert */}
      {scrapSuccess && (
        <div className="px-2.5 py-1.5 bg-emerald-600 text-white font-bold text-[11px] rounded-lg text-center flex items-center justify-center gap-1.5 shadow-xs">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Scrap logged to Kitchen Waste Ledger!</span>
        </div>
      )}

      {/* Timer & Aging alert */}
      <div className="flex justify-between items-center mt-auto pt-3 border-t border-[#263248]">
        <CulinaryBadge variant={timer.badgeVariant}>
          {timer.alertName}
        </CulinaryBadge>

        <div className={`font-mono text-2xl font-black tracking-tight ${timer.textColor}`}>
          {timer.label}
        </div>
      </div>

      {/* Actions: Fire Course (if held) or Bump Button */}
      {isHeld && onFire ? (
        <button
          onClick={() => onFire(ticket.id)}
          className={`w-full min-h-[64px] sm:min-h-[72px] h-16 sm:h-20 py-3 px-5 rounded-2xl font-black text-sm sm:text-base uppercase tracking-wider transition-all flex items-center justify-center gap-2.5 border-2 active:scale-[0.97] transition-transform duration-75 ease-out shadow-md mt-2 cursor-pointer ${
            isPacingAlert
              ? 'bg-red-600 hover:bg-red-500 text-white border-red-400 animate-pulse'
              : 'bg-amber-400 hover:bg-amber-300 text-black border-amber-300'
          }`}
        >
          <Flame className={`w-5 h-5 ${isPacingAlert ? 'text-white' : 'text-black'}`} />
          <span>Fire Course {ticket.courseNumber}</span>
        </button>
      ) : (
        <BumpButton ticketId={ticket.id} disabled={!canBump} onBump={onBump} />
      )}
    </article>
  );
}
