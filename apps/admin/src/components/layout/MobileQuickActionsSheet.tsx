import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Flame,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Package,
  Users,
  Tv,
  Search,
} from '@culinaryos/ui';
import { apiHeaders, getApiBase, getTenantId } from '@culinaryos/shared';

const API = getApiBase();
const TENANT_ID = getTenantId();

interface EightySixItem {
  id: string;
  name?: string;
  label?: string;
  title?: string;
  available?: boolean;
  is86?: boolean;
  status?: string;
}

interface MobileQuickActionsSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

function itemName(item: EightySixItem): string {
  return item.name ?? item.label ?? item.title ?? item.id;
}

function isEightySixed(item: EightySixItem): boolean {
  if (item.is86 === true) return true;
  if (item.available === false) return false ? true : true;
  if (item.status === '86') return true;
  return false;
}

export function MobileQuickActionsSheet({ isOpen, onClose }: MobileQuickActionsSheetProps) {
  const navigate = useNavigate();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'success' | 'error'>('success');
  const [activeAction, setActiveAction] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [items, setItems] = useState<EightySixItem[]>([]);
  const [loading86, setLoading86] = useState(false);
  const [error86, setError86] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    async function load() {
      setLoading86(true);
      setError86(null);
      try {
        const res = await fetch(`${API}/v1/kds/86-items`, { headers: apiHeaders(TENANT_ID) });
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const body = await res.json();
        if (!cancelled) setItems(Array.isArray(body?.data) ? body.data : []);
      } catch (err: any) {
        if (!cancelled) {
          setError86(err?.message ?? 'Could not reach the workstation.');
          setItems([]);
        }
      } finally {
        if (!cancelled) setLoading86(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  function flash(message: string, kind: 'success' | 'error' = 'success') {
    setStatusMessage(message);
    setStatusKind(kind);
    setTimeout(() => setStatusMessage(null), 3500);
  }

  async function toggle86(item: EightySixItem) {
    setTogglingId(item.id);
    try {
      const res = await fetch(`${API}/v1/kds/86-items/${encodeURIComponent(item.id)}/toggle-86`, {
        method: 'POST',
        headers: apiHeaders(TENANT_ID),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.ok === false) throw new Error(body?.error?.message ?? `Server returned ${res.status}`);
      const updated = body?.data;
      setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, ...updated } : it)));
      flash(`Updated 86 status for "${itemName(item)}"`);
    } catch (err: any) {
      flash(err?.message ?? 'Toggle failed. Nothing was changed.', 'error');
    } finally {
      setTogglingId(null);
    }
  }

  function go(to: string) {
    onClose();
    navigate(to);
  }

  const filteredItems = items.filter((item) =>
    itemName(item).toLowerCase().includes(itemSearch.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-xs transition-opacity animate-fadeIn">
      {/* Backdrop tap to close */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* Touch Bottom Sheet (Thumb Zone) */}
      <div className="relative w-full max-w-lg bg-[#121824] rounded-t-3xl shadow-2xl border-t border-slate-700/60 overflow-hidden max-h-[85vh] flex flex-col z-10 animate-scaleUp">
        {/* Drag Handle Indicator */}
        <div className="w-12 h-1.5 bg-slate-700 rounded-full mx-auto mt-3 shrink-0" />

        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h3 className="font-bold text-slate-100 text-base">Quick Operational Actions</h3>
            <p className="text-xs text-slate-400">Live workstation actions and shortcuts</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick actions"
            className="min-h-[48px] min-w-[48px] rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Toast inside sheet */}
        {statusMessage && (
          <div
            className={`mx-4 my-2 px-3 py-2 border text-xs rounded-xl flex items-center gap-2 animate-fadeIn font-medium ${
              statusKind === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {statusKind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Action Content */}
        <div className="p-4 overflow-y-auto space-y-4">
          {/* Quick Trigger Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setActiveAction(activeAction === '86' ? null : '86')}
              className={`min-h-[48px] p-3 rounded-2xl border text-left flex flex-col justify-between transition-all active:scale-[0.97] ${
                activeAction === '86'
                  ? 'border-red-500 bg-red-500/15 text-red-100 ring-2 ring-red-500/40'
                  : 'border-slate-700/60 bg-slate-800/50 hover:bg-slate-800 text-slate-100'
              }`}
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="w-8 h-8 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center">
                  <Flame className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-300">
                  Live KDS
                </span>
              </div>
              <span className="font-bold text-xs">86 / Un-86 Item</span>
              <span className="text-[10px] text-slate-400">Real-time availability toggle</span>
            </button>

            <button
              type="button"
              onClick={() => go('/pantry')}
              className="min-h-[48px] p-3 rounded-2xl border border-slate-700/60 bg-slate-800/50 hover:bg-slate-800 text-slate-100 text-left flex flex-col justify-between transition-all active:scale-[0.97]"
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                  Stock
                </span>
              </div>
              <span className="font-bold text-xs">Pantry & Waste</span>
              <span className="text-[10px] text-slate-400">Par levels and variance</span>
            </button>

            <button
              type="button"
              onClick={() => go('/staff')}
              className="min-h-[48px] p-3 rounded-2xl border border-slate-700/60 bg-slate-800/50 hover:bg-slate-800 text-slate-100 text-left flex flex-col justify-between transition-all active:scale-[0.97]"
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300">
                  Team
                </span>
              </div>
              <span className="font-bold text-xs">Staff Roster</span>
              <span className="text-[10px] text-slate-400">Find the manager on duty</span>
            </button>

            <button
              type="button"
              onClick={() => go('/displays')}
              className="min-h-[48px] p-3 rounded-2xl border border-slate-700/60 bg-slate-800/50 hover:bg-slate-800 text-slate-100 text-left flex flex-col justify-between transition-all active:scale-[0.97]"
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center">
                  <Tv className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300">
                  Screens
                </span>
              </div>
              <span className="font-bold text-xs">Displays</span>
              <span className="text-[10px] text-slate-400">Signage and wallboards</span>
            </button>
          </div>

          {/* 86ing Search and Toggles (live workstation data) */}
          {activeAction === '86' && (
            <div className="bg-slate-800/50 p-3 rounded-2xl border border-slate-700/60 space-y-2 animate-fadeIn">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-100">Search Menu Items to 86</span>
                <span className="text-[10px] text-slate-400">Tap to toggle availability</span>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Type item name..."
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  className="w-full min-h-[48px] pl-9 pr-3 py-2 bg-[#0a0e16] border border-slate-700/60 rounded-xl text-xs font-semibold text-slate-100 placeholder:text-slate-500 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
              </div>
              {loading86 && (
                <p className="text-xs text-slate-400 font-semibold text-center py-3">Loading live items…</p>
              )}
              {error86 && !loading86 && (
                <p role="alert" className="text-xs text-red-300 font-semibold text-center py-3">
                  {error86} Nothing was changed.
                </p>
              )}
              {!loading86 && !error86 && (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
                  {filteredItems.length === 0 && (
                    <p className="text-xs text-slate-500 font-semibold text-center py-3">
                      No items match. The list shows live workstation data only.
                    </p>
                  )}
                  {filteredItems.map((item) => {
                    const eightySixed = isEightySixed(item);
                    const busy = togglingId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-2 rounded-xl bg-[#0a0e16] border border-slate-800 text-xs gap-2"
                      >
                        <span className="font-medium text-slate-100 truncate">{itemName(item)}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggle86(item)}
                          className={`min-h-[48px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-[0.97] flex items-center gap-1.5 shrink-0 disabled:opacity-50 ${
                            eightySixed
                              ? 'bg-red-600 text-white shadow-xs'
                              : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30'
                          }`}
                        >
                          {eightySixed ? (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>86'd</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Available</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Safety padding for iPhone home indicator */}
        <div className="p-4 bg-[#0f131c] border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" />
            Changes apply instantly
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl font-bold min-h-[48px] active:scale-[0.97]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
