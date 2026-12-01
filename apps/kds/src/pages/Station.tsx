import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  CompactNavigation,
  CulinaryAppLauncher,
  CulinaryOSMark,
  AlertTriangle,
  Flame,
  type CompactNavigationItem,
} from '@culinaryos/ui';
import {
  apiHeaders,
  getApiBase,
  getTenantId,
  loadLocalSettings,
  saveLocalSettings,
  applyDisplaySettingsToDOM,
  type SupportedLanguage,
} from '@culinaryos/shared';
import { useRealtimeTickets, bumpDemoTicket, fireDemoTicket } from '../hooks/useRealtimeTickets';
import { requestKdsTicketAction } from '../lib/ticket-actions';
/* Course-fire notices were Supabase-realtime only; without a native
   course-fire-log endpoint there is no push source, so the banner stays
   dormant (null) exactly as in native mode today. */
import { CourseHoldBanner }       from '../components/CourseHoldBanner';
import { TicketCard }             from '../components/TicketCard';
import { AnalyticsBar }           from '../components/AnalyticsBar';
import { AnalyticsSummary }       from '../types';
import type { KitchenTicket }     from '../types';

const API = getApiBase();
const TENANT_ID = getTenantId();

// How long a bumped ticket stays recallable from the "Recently bumped" tray
const RECALL_WINDOW_MS = 60_000;

interface BumpedRecord {
  ticket: KitchenTicket;
  bumpedAt: number;
}

const STATIONS = [
  { id: 'expo', label: 'Expo Pass', icon: 'room_service', color: 'text-amber-400' },
  { id: '1', label: 'Hot Grill', icon: 'outdoor_grill', color: 'text-orange-400' },
  { id: '2', label: 'Cold Prep', icon: 'eco', color: 'text-emerald-400' },
  { id: '3', label: 'Fryer', icon: 'lunch_dining', color: 'text-yellow-400' },
  { id: '4', label: 'Bar', icon: 'local_bar', color: 'text-purple-400' },
  { id: 'all', label: 'All Stations', icon: 'grid_view', color: 'text-slate-400' },
];

export function Station() {
  const { stationId = 'expo' } = useParams<{ stationId: string }>();
  const navigate = useNavigate();

  const { tickets, loading, setTickets } = useRealtimeTickets(stationId);
  const courseEvent: null                          = null;
  const [analytics, setAnalytics]               = useState<AnalyticsSummary | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [displaySettings, setDisplaySettings]     = useState(loadLocalSettings().display);
  const [language, setLanguage]                   = useState<SupportedLanguage>('en');
  const [show86Modal, setShow86Modal]             = useState(false);
  const [showAllDay, setShowAllDay]               = useState(false);
  const [items86, setItems86]                     = useState<any[]>([]);
  // Full menu for fast-86 name→id matching: the 86 board lists only
  // already-86'd rows, so matching against it alone can never 86 a
  // fresh item.
  const [menuItems, setMenuItems]                 = useState<any[]>([]);
  const [pacingData, setPacingData]               = useState<any[]>([]);
  // Bumped-but-recallable tickets: bumped within RECALL_WINDOW_MS
  const [recentlyBumped, setRecentlyBumped]       = useState<BumpedRecord[]>([]);
  // In-flight bump ticket IDs, shared by touch and keyboard paths
  const [bumpPending, setBumpPending]             = useState<Set<string>>(new Set());
  // Recalled tickets that must survive the 2s demo/offline poll, which
  // rebuilds `tickets` wholesale from the mock store
  const [recallKeepAlive, setRecallKeepAlive]     = useState<BumpedRecord[]>([]);
  const [kdsError, setKdsError]                 = useState<string | null>(null);

  function showKdsError(msg: string) {
    setKdsError(msg);
    window.setTimeout(() => setKdsError(null), 4000);
  }

  useEffect(() => {
    applyDisplaySettingsToDOM(displaySettings);
  }, [displaySettings]);

  // Poll analytics every 30s
  useEffect(() => {
    let mounted = true;
    async function fetchAnalytics() {
      try {
        const res  = await fetch(`${API}/v1/kds/stations/${stationId}/analytics`, {
          headers: apiHeaders(TENANT_ID),
        });
        if (!res.ok) return;
        const json = await res.json();
        if (mounted && json.data) setAnalytics(json.data);
      } catch {
        // non-fatal — analytics bar stays blank
      }
    }
    fetchAnalytics();
    const interval = setInterval(fetchAnalytics, 30_000);
    return () => { mounted = false; clearInterval(interval); };
  }, [stationId]);

  // Fetch 86 items and pacing data
  const fetch86Items = useCallback(async () => {
    try {
      const res = await fetch(`${API}/v1/kds/86-items`, { headers: apiHeaders(TENANT_ID) });
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setItems86(json.data);
    } catch {}
  }, []);

  const fetchMenuItems = useCallback(async () => {
    try {
      const res = await fetch(`${API}/v1/menu/items`, { headers: apiHeaders(TENANT_ID) });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json.data)) setMenuItems(json.data);
    } catch {}
  }, []);

  const fetchPacingData = useCallback(async () => {
    try {
      const res = await fetch(`${API}/v1/kds/pacing`, { headers: apiHeaders(TENANT_ID) });
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json.data)) setPacingData(json.data);
    } catch {}
  }, []);

  useEffect(() => {
    fetch86Items();
    fetchMenuItems();
    fetchPacingData();
    const interval = setInterval(() => {
      fetch86Items();
      fetchMenuItems();
      fetchPacingData();
    }, 15_000);
    return () => clearInterval(interval);
  }, [fetch86Items, fetchMenuItems, fetchPacingData]);

  const handleToggle86 = async (id: string) => {
    try {
      await fetch(`${API}/v1/kds/86-items/${id}/toggle-86`, {
        method: 'POST',
        headers: apiHeaders(TENANT_ID),
      });
      fetch86Items();
    } catch {}
  };

  const handleSet86Count = async (id: string, count: number) => {
    try {
      await fetch(`${API}/v1/kds/86-items/${id}/set-count`, {
        method: 'POST',
        headers: { ...apiHeaders(TENANT_ID), 'Content-Type': 'application/json' },
        body: JSON.stringify({ count }),
      });
      fetch86Items();
    } catch {}
  };

  // Fast 86 by menu name (ticket rows + all-day cards), matched against
  // the full menu: the 86 board holds only already-86'd rows. Unmatched
  // names surface an honest error, never a silent no-op.
  const handle86ItemByName = (itemName: string) => {
    const match = menuItems.find((i) => i.name === itemName);
    if (!match) {
      fetchMenuItems();
      showKdsError(`"${itemName}" is not on the menu`);
      return;
    }
    void handleToggle86(match.id);
  };

  // Kitchen-side line void (expo judgment call). Native tickets embed the
  // order's own line items, so the POS void endpoint applies directly.
  const handleVoidTicketItem = useCallback(async (orderId: string, itemId: string, itemName: string) => {
    try {
      const res = await fetch(`${API}/v1/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/void`, {
        method: 'POST',
        headers: apiHeaders(TENANT_ID),
      });
      if (!res.ok) throw new Error(`Void failed: ${res.status}`);
      setTickets((prev) =>
        prev
          .map((t) => (t.orderId === orderId
            ? { ...t, items: (t.items ?? []).filter((i: any) => i.id !== itemId) }
            : t))
          .filter((t) => (t.items ?? []).length > 0 || t.orderId !== orderId)
      );
    } catch {
      showKdsError(`Could not void "${itemName}" — ticket kept on screen`);
    }
  }, [setTickets]);

  // Bump a ticket via REST — only mutate local state on success.
  // The bumped ticket is kept in the recall tray for RECALL_WINDOW_MS so an
  // accidental bump can be undone.
  const handleBump = useCallback(async (ticketId: string) => {
    if (bumpPending.has(ticketId)) return;
    setBumpPending(prev => new Set(prev).add(ticketId));
    try {
      const doomed = tickets.find(t => t.id === ticketId);
      const recordBump = () => {
        if (doomed) {
          setRecentlyBumped(prev => [
            ...prev.filter(r => r.ticket.id !== ticketId),
            { ticket: doomed, bumpedAt: Date.now() },
          ].slice(-5));
        }
      };
      try {
        const res = await requestKdsTicketAction(API, ticketId, 'bump', apiHeaders(TENANT_ID));
        if (!res.ok) throw new Error(`Bump failed: ${res.status}`);
        recordBump();
        setTickets(prev => prev.filter(t => t.id !== ticketId));
      } catch (err) {
        // Network-unreachable → demo/offline fallback. HTTP errors mean the
        // server refused: surface them instead of faking a local bump.
        if (err instanceof TypeError) {
          bumpDemoTicket(ticketId);
          recordBump();
          setTickets(prev => prev.filter(t => t.id !== ticketId));
        } else {
          showKdsError('Bump failed — ticket kept on screen');
        }
      }
    } finally {
      setBumpPending(prev => {
        const next = new Set(prev);
        next.delete(ticketId);
        return next;
      });
    }
  }, [setTickets, tickets, bumpPending]);

  // Restore a recently bumped ticket to the board
  const handleRecall = useCallback((ticketId: string) => {
    const rec = recentlyBumped.find(r => r.ticket.id === ticketId);
    if (!rec) return;
    if (Date.now() - rec.bumpedAt >= RECALL_WINDOW_MS) {
      setRecentlyBumped(prev => prev.filter(r => r.ticket.id !== ticketId));
      return;
    }
    setRecentlyBumped(prev => prev.filter(r => r.ticket.id !== ticketId));
    setTickets(prev => {
      if (prev.some(t => t.id === ticketId)) return prev;
      return [...prev, rec.ticket].sort(
        (a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)
      );
    });
    // Keep-alive: the demo/offline poll rebuilds `tickets` every 2s, which
    // would erase the recall — re-merge until the recall window expires
    setRecallKeepAlive(prev => [
      ...prev.filter(r => r.ticket.id !== ticketId),
      { ...rec, bumpedAt: Date.now() },
    ]);
  }, [setTickets, recentlyBumped]);

  // Prune expired recall entries every second; re-merge recalled tickets
  // that the demo/offline poll dropped, and tick the tray countdown
  const [, setRecallTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setRecentlyBumped(prev => {
        const next = prev.filter(r => now - r.bumpedAt < RECALL_WINDOW_MS);
        return next.length === prev.length ? prev : next;
      });
      setRecallKeepAlive(prev => {
        const next = prev.filter(r => now - r.bumpedAt < RECALL_WINDOW_MS);
        return next.length === prev.length ? prev : next;
      });
      setRecallTick(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (recallKeepAlive.length === 0) return;
    setTickets(prev => {
      const ids = new Set(prev.map(t => t.id));
      const missing = recallKeepAlive
        .filter(r => !ids.has(r.ticket.id))
        .map(r => r.ticket);
      return missing.length
        ? [...prev, ...missing].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
        : prev;
    });
  }, [recallKeepAlive, setTickets]);

  // Bump-bar selection tracks a ticket ID so realtime inserts never move the
  // ring; the ring follows the selection, defaulting to the oldest bumpable.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedId((id) => (id && tickets.some((t) => t.id === id) ? id : null));
  }, [tickets]);
  const oldestBumpableId = React.useMemo(() => {
    const eligible = tickets.filter((t) => t.courseHoldStatus !== 'held' && t.status !== 'voided');
    let oldest: KitchenTicket | undefined;
    for (const t of eligible) {
      if (!oldest || (t.elapsedSeconds ?? 0) > (oldest.elapsedSeconds ?? 0)) oldest = t;
    }
    return oldest?.id ?? null;
  }, [tickets]);
  const ringId = selectedId ?? oldestBumpableId;
  useEffect(() => {
    if (!ringId) return;
    document
      .querySelector(`[data-ticket-id="${ringId}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [ringId]);

  // Unified HID bump-bar / D-pad keymap (spec 08 section 2.1): Space bumps
  // the ring-selected ticket (oldest bumpable by default), 1-8 bump by board
  // position, R/Backspace recall the latest bump, S/Up/Down cycle stations,
  // Left/Right move the ring, Menu opens settings. Native Space/Enter
  // activation on focused controls is preserved; Escape dismisses overlays
  // and never recalls; repeats never mutate; foreign dialogs own their keys.
  useEffect(() => {
    function moveSelection(dir: 1 | -1) {
      if (tickets.length === 0) return;
      const idx = selectedId ? tickets.findIndex((t) => t.id === selectedId) : (dir === 1 ? -1 : tickets.length);
      const next = tickets[Math.max(0, Math.min(tickets.length - 1, idx + dir))];
      if (next) setSelectedId(next.id);
    }
    function cycleStation() {
      const order = STATIONS.map((s) => s.id);
      const next = order[(order.indexOf(stationId) + 1) % order.length] ?? 'expo';
      navigate(`/station/${next}`);
    }
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      const inForeignDialog = !!el?.closest?.('[role="dialog"]');
      if (e.key === 'Escape') {
        if (inForeignDialog) return;
        if (show86Modal) setShow86Modal(false);
        else if (showSettingsModal) setShowSettingsModal(false);
        return;
      }
      if (inForeignDialog) return;
      if (showSettingsModal || show86Modal) return;
      if (!el) return;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return;
      const k = e.key;
      if (k === 'ArrowLeft') {
        e.preventDefault();
        moveSelection(-1);
        return;
      }
      if (k === 'ArrowRight') {
        e.preventDefault();
        moveSelection(1);
        return;
      }
      if (k === 'ArrowUp' || k === 'ArrowDown' || k === 's' || k === 'S') {
        e.preventDefault();
        cycleStation();
        return;
      }
      if (k === 'ContextMenu') {
        e.preventDefault();
        setShowSettingsModal(true);
        return;
      }
      if (e.repeat) return;
      if (tag === 'BUTTON' || tag === 'A') return;
      if (k === ' ') {
        e.preventDefault();
        const current = selectedId ? tickets.find((t) => t.id === selectedId) : undefined;
        const t = current ?? tickets.find((x) => x.id === oldestBumpableId);
        if (t) {
          setSelectedId(t.id);
          void handleBump(t.id);
        }
        return;
      }
      if (k >= '1' && k <= '8') {
        const t = tickets[Number(k) - 1];
        if (t) {
          setSelectedId(t.id);
          if (t.courseHoldStatus !== 'held' && t.status !== 'voided') void handleBump(t.id);
        }
        return;
      }
      if (k === 'r' || k === 'R' || k === 'Backspace') {
        if (k === 'Backspace') e.preventDefault();
        const last = recentlyBumped[recentlyBumped.length - 1];
        if (last) handleRecall(last.ticket.id);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tickets, selectedId, oldestBumpableId, recentlyBumped, showSettingsModal, show86Modal, handleBump, handleRecall, stationId, navigate]);

  // Quick scrap logging with tenant-aware headers (TicketCard falls back to a
  // hardcoded direct API call when this is not provided)
  const handleQuickScrap = useCallback(async (payload: {
    ingredient: string;
    itemName: string;
    quantity: number;
    reason: 'dropped' | 'burned' | 'spoiled' | 'overportion' | 'void_cooked';
  }) => {
    try {
      await fetch(`${API}/v1/ops/waste/quick`, {
        method: 'POST',
        headers: { ...apiHeaders(TENANT_ID), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      // non-fatal — waste entry stays local-only until the next sync
    }
  }, []);

  // Hold a course via REST
  const handleHoldCourse = useCallback(async (ticketId: string) => {
    try {
      const res = await requestKdsTicketAction(API, ticketId, 'hold', apiHeaders(TENANT_ID));
      if (!res.ok) { showKdsError(`Hold failed (${res.status}) — ticket kept on screen`); throw new Error(`Hold failed: ${res.status}`); }
      setTickets(prev => prev.map(t => t.id === ticketId ? {
        ...t,
        courseHoldStatus: 'held',
        status: 'queued',
        heldAt: new Date().toISOString(),
      } : t));
    } catch (err) {
      if (err instanceof TypeError) {
        setTickets(prev => prev.map(t => t.id === ticketId ? {
          ...t,
          courseHoldStatus: 'held',
          status: 'queued',
          heldAt: new Date().toISOString(),
        } : t));
      } else if (err instanceof Error && !err.message.startsWith('Hold failed')) {
        showKdsError('Hold failed — ticket kept on screen');
      }
    }
  }, [setTickets]);

  // Fire a held course via REST
  const handleFireCourse = useCallback(async (ticketId: string) => {
    try {
      const res = await requestKdsTicketAction(API, ticketId, 'fire', apiHeaders(TENANT_ID));
      if (!res.ok) { showKdsError(`Fire failed (${res.status}) — ticket kept on screen`); throw new Error(`Fire failed: ${res.status}`); }
      fireDemoTicket(ticketId);
      setTickets(prev => prev.map(t => t.id === ticketId ? {
        ...t,
        courseHoldStatus: 'fired',
        status: 'cooking',
        firedAt: new Date().toISOString(),
      } : t));
    } catch (err) {
      if (err instanceof TypeError) {
        fireDemoTicket(ticketId);
        setTickets(prev => prev.map(t => t.id === ticketId ? {
          ...t,
          courseHoldStatus: 'fired',
          status: 'cooking',
          firedAt: new Date().toISOString(),
        } : t));
      } else if (err instanceof Error && !err.message.startsWith('Fire failed')) {
        showKdsError('Fire failed — ticket kept on screen');
      }
    }
  }, [setTickets]);

  const activeStationLabel = STATIONS.find(s => s.id === stationId)?.label ?? `Station ${stationId}`;
  const isExpoPass = stationId === 'expo';
  const stationNavigation: CompactNavigationItem[] = STATIONS.map((station, index) => ({
    id: station.id,
    label: station.label,
    primary: index < 3,
    icon: <span className={`material-symbols-outlined text-[18px] ${station.color}`}>{station.icon}</span>,
  }));

  // Compute station status counters for Expo Pass view
  const stationCounts = {
    hotGrill: tickets.filter(t => t.stationId === '1' && t.courseHoldStatus === 'fired').length,
    coldPrep: tickets.filter(t => t.stationId === '2' && t.courseHoldStatus === 'fired').length,
    fryer:    tickets.filter(t => t.stationId === '3' && t.courseHoldStatus === 'fired').length,
    bar:      tickets.filter(t => t.stationId === '4' && t.courseHoldStatus === 'fired').length,
    held:     tickets.filter(t => t.courseHoldStatus === 'held').length,
    total:    tickets.length,
  };

  // Compute All-Day live item aggregates (e.g. 6 Burgers on Fire, 4 Pizzas)
  const allDayCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    tickets.forEach((t) => {
      if (t.courseHoldStatus === 'held' || t.status === 'bumped') return;
      (t.items || []).forEach((item) => {
        const name = item.name;
        counts[name] = (counts[name] || 0) + (item.quantity || 1);
      });
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [tickets]);

  return (
    <div className="h-screen w-screen bg-[#000000] text-white font-sans flex flex-col overflow-hidden antialiased select-none">
      {kdsError && (
        <div role="alert" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] bg-[#141923] text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-2xl border border-[#475569] flex items-center gap-3 max-w-[90%] animate-fadeIn">
          <span className="truncate">{kdsError}</span>
          <button type="button" onClick={() => setKdsError(null)} aria-label="Dismiss kitchen error" className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 font-black">×</button>
        </div>
      )}
      {/* Single Unified Amber OS KDS Kitchen Navigation Header (kds_high_contrast) */}
      <header className="bg-[#0B0E14] border-b border-[#263248] px-3 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between shrink-0 shadow-xs gap-2 text-white">
        {/* Left: Brand & Station Title */}
        <div className="flex items-center gap-3 shrink-0">
          <CulinaryOSMark variant="app" size={32} />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-black text-xs sm:text-sm tracking-tight text-white uppercase">
                CulinaryOS KDS
              </span>
              <span className="text-[10px] font-bold bg-[#141923] text-amber-300 px-2 py-0.5 rounded-full border border-[#263248]">
                {activeStationLabel} {isExpoPass ? '(Expo Pass)' : ''}
              </span>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1 flex justify-center">
          <CompactNavigation
            items={stationNavigation}
            activeId={stationId}
            onSelect={(station) => navigate(`/station/${station}`)}
            label="KDS stations"
            tone="dark"
          />
        </div>

        {/* Right: Quick Controls & Modals */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <div className="flex items-center bg-[#141923] border border-[#263248] rounded-xl p-1" role="tablist" aria-label="Kitchen board view">
            <button
              role="tab"
              aria-selected={!showAllDay}
              onClick={() => setShowAllDay(false)}
              className={`min-h-[48px] px-3 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${
                !showAllDay ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Tickets
            </button>
            <button
              role="tab"
              aria-selected={showAllDay}
              onClick={() => setShowAllDay(true)}
              className={`min-h-[48px] px-3 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${
                showAllDay ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              All-Day
            </button>
          </div>
          <button
            onClick={() => {
              fetch86Items();
              setShow86Modal(true);
            }}
            type="button" className="min-h-[48px] flex items-center gap-1.5 bg-rose-950/80 border border-rose-700/70 hover:bg-rose-900 px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-200 shadow-xs cursor-pointer transition-colors transition-transform duration-75 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 active:scale-[0.97]"
            title="86 Item Manager"
          >
            <span className="material-symbols-outlined text-[15px]">block</span>
            <span className="hidden md:inline">86 List</span>
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            type="button" className="min-h-[48px] flex items-center gap-1.5 bg-[#141923] border border-[#263248] hover:bg-[#1C2331] px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-100 shadow-xs cursor-pointer transition-colors transition-transform duration-75 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:scale-[0.97]"
            title="Display & Audio Scale"
          >
            <span className="material-symbols-outlined text-[15px]">tune</span>
            <span className="hidden md:inline">{displaySettings.textScalePercent}%</span>
          </button>

          <CulinaryAppLauncher activeApp="kds" tone="dark" />

          <div className="hidden lg:flex items-center gap-1.5 text-[10px] font-mono font-bold text-slate-400" aria-label="Keyboard shortcuts">
            <kbd className="px-1.5 py-0.5 rounded bg-[#141923] border border-[#263248]">Space Bump</kbd>
            <kbd className="px-1.5 py-0.5 rounded bg-[#141923] border border-[#263248]">1-8</kbd>
            <kbd className="px-1.5 py-0.5 rounded bg-[#141923] border border-[#263248]">←→ Select</kbd>
            <kbd className="px-1.5 py-0.5 rounded bg-[#141923] border border-[#263248]">R Recall</kbd>
            <kbd className="px-1.5 py-0.5 rounded bg-[#141923] border border-[#263248]">S Station</kbd>
          </div>
        </div>
      </header>

      {/* All-Day is a board view behind the header toggle, not a permanent bar. */}

      {/* Course fired flash banner */}
      <CourseHoldBanner event={courseEvent} />

      {/* Multi-Course Pacing Alert Bar */}
      {pacingData.some((p) => p.pacingAlert !== 'normal' && p.c2Status === 'held') && (
        <section className="bg-red-600 text-white px-6 py-2.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider animate-pulse shrink-0 shadow-md">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Multi-Course Pacing Alert: {pacingData.filter((p) => p.pacingAlert !== 'normal' && p.c2Status === 'held').length} course(s) exceed 12m threshold!
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {pacingData
              .filter((p) => p.pacingAlert !== 'normal' && p.c2Status === 'held' && p.c2TicketId)
              .map((p) => (
                <button
                  key={p.orderId}
                  onClick={() => handleFireCourse(p.c2TicketId)}
                  className="min-h-[44px] sm:min-h-[48px] px-4 py-2 bg-white text-red-700 hover:bg-red-50 rounded-xl text-xs sm:text-sm font-black shadow-xs cursor-pointer transition flex items-center gap-2 active:scale-[0.97] transition-transform duration-75 ease-out"
                >
                  <Flame className="w-4 h-4 text-orange-600" />
                  <span>Fire Course 2 (Table {p.tableNumber || p.orderId.slice(-4)})</span>
                </button>
              ))}
          </div>
        </section>
      )}

      {/* Expo Pass Real-Time Station Status Bar */}
      {isExpoPass && (
        <section className="bg-[#0B0E14] border-b border-[#263248] px-6 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs shrink-0">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[10px] font-black text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[14px] text-amber-400">dashboard</span>
              <span>Station Overview:</span>
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { icon: 'outdoor_grill', label: 'Hot Grill', value: stationCounts.hotGrill },
                { icon: 'eco',           label: 'Cold Prep', value: stationCounts.coldPrep },
                { icon: 'lunch_dining',  label: 'Fryer',     value: stationCounts.fryer },
                { icon: 'local_bar',     label: 'Bar',       value: stationCounts.bar },
              ].map((st) => (
                <span
                  key={st.label}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#141923] border border-[#263248] text-[10px] font-bold text-slate-200"
                >
                  <span className="material-symbols-outlined text-[13px] text-slate-400">{st.icon}</span>
                  <span>{st.label}:</span>
                  <strong className="text-white font-mono">{st.value}</strong>
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/40 text-[10px] font-black text-amber-300">
                <span className="material-symbols-outlined text-[13px]">pause_circle</span>
                <span>Held Courses:</span>
                <strong className="font-mono">{stationCounts.held}</strong>
              </span>
            </div>
          </div>
          <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
            Total Active Tickets: <strong className="text-white font-mono">{stationCounts.total}</strong>
          </div>
        </section>
      )}

      {/* Ticket board */}
      <main className="flex-1 overflow-x-auto overflow-y-auto flex items-start gap-4 p-6 pb-24 bg-[#000000]">
        {loading && (
          <div className="m-auto flex flex-col items-center gap-2 text-slate-300">
            <span className="material-symbols-outlined text-3xl animate-spin text-amber-400">progress_activity</span>
            <span className="font-bold text-xs uppercase tracking-wider">Loading kitchen tickets…</span>
          </div>
        )}
        {!loading && tickets.length === 0 && (
          <div className="m-auto text-center p-8 bg-[#0B0E14] border-2 border-[#263248] rounded-2xl shadow-xs max-w-md">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto mb-3">
              <span className="material-symbols-outlined text-2xl">check_circle</span>
            </div>
            <h3 className="font-black text-sm text-white uppercase tracking-wide">
              All Clear — No Active Tickets
            </h3>
            <p className="text-xs text-slate-300 mt-1">
              Station {activeStationLabel} is currently clear. New orders will appear here automatically in real time.
            </p>
          </div>
        )}
        {showAllDay ? (
          <div className="w-full grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 content-start">
            {allDayCounts.length === 0 && (
              <div className="col-span-full m-auto text-center p-8 bg-[#0B0E14] border-2 border-[#263248] rounded-2xl max-w-md">
                <h3 className="font-black text-sm text-white uppercase tracking-wide">
                  Nothing On Fire
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  Fire a course and live item counts land here. Tap a card to 86 it.
                </p>
              </div>
            )}
            {allDayCounts.map(([name, count]) => {
              const menu = menuItems.find((i) => i.name === name);
              const is86 = menu ? items86.some((i) => i.id === menu.id || i.name === name) : false;
              return (
                <button
                  key={name}
                  onClick={() => menu && handleToggle86(menu.id)}
                  disabled={!menu}
                  aria-label={menu ? `Fast 86 toggle for ${name}` : `${name}, not on menu`}
                  className={`min-h-[96px] rounded-2xl border-2 p-4 text-left transition-all active:scale-[0.98] flex flex-col justify-between gap-2 ${
                    is86
                      ? 'bg-red-950/60 border-red-600 text-white'
                      : 'bg-[#0B0E14] border-[#475569] hover:border-amber-400 text-white'
                  } ${!menu ? 'opacity-50' : ''}`}
                >
                  <span className="font-black text-sm leading-snug">{name}</span>
                  <span className="flex items-center justify-between">
                    <span className="bg-amber-400 text-slate-950 font-mono font-black text-sm px-2 py-0.5 rounded-lg">
                      ×{count}
                    </span>
                    <span className={`text-[10px] font-black uppercase tracking-wider ${is86 ? 'text-red-300' : 'text-slate-400'}`}>
                      {is86 ? "86'D" : menu ? 'Tap to 86' : 'Not on menu'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          tickets.map((t) => (
            <TicketCard
              key={t.id}
              ticket={t}
              language={language}
              selected={t.id === ringId}
              bumpPending={bumpPending.has(t.id)}
              onBump={handleBump}
              onFire={handleFireCourse}
              on86Item={handle86ItemByName}
              onVoidItem={handleVoidTicketItem}
              onQuickScrap={handleQuickScrap}
            />
          ))
        )}
      </main>

      {/* Recently bumped recall tray — thumb-zone, touch-sized */}
      {recentlyBumped.length > 0 && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 px-4 py-3 flex items-center gap-3 max-w-[94vw] overflow-x-auto no-scrollbar"
          role="status"
          aria-label="Recently bumped tickets — recall available"
        >
          <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 whitespace-nowrap flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">undo</span>
            <span>Recently bumped</span>
          </span>
          {recentlyBumped.map((r) => {
            const secsLeft = Math.max(0, Math.ceil((RECALL_WINDOW_MS - (Date.now() - r.bumpedAt)) / 1000));
            return (
              <div
                key={r.ticket.id}
                className="flex items-center gap-2 bg-slate-800 rounded-xl pl-3 pr-1.5 py-1.5 border border-slate-700 shrink-0"
              >
                <span className="text-xs font-bold whitespace-nowrap">
                  {r.ticket.tableLabel} · {secsLeft}s
                </span>
                <button
                  type="button"
                  onClick={() => handleRecall(r.ticket.id)}
                  className="min-h-[48px] min-w-[48px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 active:bg-amber-500 text-slate-950 text-xs font-black uppercase tracking-wider transition-colors flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">undo</span>
                  <span>Recall</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Analytics footer */}
      <AnalyticsBar analytics={analytics} />

      {/* KDS Kitchen Display & Audio Quick Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-[#121824] border border-[#263248] text-white rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#263248] pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-amber-400">tune</span>
                <h3 className="text-sm font-black text-white uppercase tracking-wider">
                  KDS Display &amp; Sound Settings
                </h3>
              </div>
              <button
                onClick={() => setShowSettingsModal(false)}
                aria-label="Close settings"
                className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-[#1E283D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:scale-[0.97] transition-all"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Text Scale / Big Screen Mode */}
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-200 uppercase tracking-wider block">
                Screen Scale ({displaySettings.textScalePercent}%)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'standard', label: 'Standard (100%)', scale: 100, desc: 'Touchscreen / Tablet' },
                  { id: 'large', label: 'Large (125%)', scale: 125, desc: 'Mount 24"' },
                  { id: 'xlarge', label: 'TV Wall (140%)', scale: 140, desc: '32"+ Kitchen TV' },
                ].map((s) => {
                  const isSelected = displaySettings.textSize === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        const updated = {
                          ...displaySettings,
                          textSize: s.id as any,
                          textScalePercent: s.scale,
                        };
                        setDisplaySettings(updated);
                        saveLocalSettings({ display: updated });
                      }}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? 'border-amber-400 bg-amber-400 text-black shadow-xs'
                          : 'border-[#263248] bg-[#1A2233] text-slate-100 hover:border-slate-500'
                      }`}
                    >
                      <span className="text-xs font-black block">{s.label}</span>
                      <span className={`text-[10px] block mt-0.5 ${isSelected ? 'text-black/80' : 'text-slate-400'}`}>
                        {s.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Audio Alerts & Contrast Toggles */}
            <div className="space-y-2 border-t border-[#263248] pt-3">
              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#263248] bg-[#1A2233] cursor-pointer hover:bg-[#1E283D]">
                <input
                  type="checkbox"
                  checked={displaySettings.kdsAlertSounds}
                  onChange={(e) => {
                    const updated = { ...displaySettings, kdsAlertSounds: e.target.checked };
                    setDisplaySettings(updated);
                    saveLocalSettings({ display: updated });
                  }}
                  className="w-4 h-4 rounded accent-amber-500"
                />
                <div>
                  <span className="text-xs font-bold text-white block">Audio Chime on Order Arrival</span>
                  <span className="text-[10px] text-slate-400">Play sound whenever POS sends tickets</span>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#263248] bg-[#1A2233] cursor-pointer hover:bg-[#1E283D]">
                <input
                  type="checkbox"
                  checked={displaySettings.contrastMode === 'high-contrast-oled'}
                  onChange={(e) => {
                    const updated = {
                      ...displaySettings,
                      contrastMode: (e.target.checked ? 'high-contrast-oled' : 'standard') as any,
                    };
                    setDisplaySettings(updated);
                    saveLocalSettings({ display: updated });
                  }}
                  className="w-4 h-4 rounded accent-amber-500"
                />
                <div>
                  <span className="text-xs font-bold text-white block">High Contrast Kitchen Mode</span>
                  <span className="text-[10px] text-slate-400">Enhanced black borders and bold badges</span>
                </div>
              </label>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShowSettingsModal(false)}
                className="min-h-[48px] px-4 py-2 bg-amber-500 hover:bg-amber-400 text-[#090D16] font-black text-xs uppercase tracking-wider rounded-xl shadow-xs cursor-pointer"
              >
                Close Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 86 Inventory Countdown Management Modal */}
      {show86Modal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-[#121824] border border-[#263248] rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 text-white animate-slideIn max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#263248] pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[22px] text-rose-400">inventory_2</span>
                <div>
                  <h3 className="text-sm font-black text-white uppercase tracking-wider">
                    Kitchen 86 &amp; Countdown Board
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Live portion decrementing &amp; automatic 86 status lock.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShow86Modal(false)}
                aria-label="Close 86 board"
                className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-[#1E283D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:scale-[0.97] transition-all"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="space-y-2">
              {items86.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3 rounded-xl border border-[#263248] bg-[#1A2233] hover:bg-[#1E283D] transition"
                >
                  <div>
                    <span className="font-bold text-xs text-white block">{item.name}</span>
                    <span className="text-[10px] text-slate-400 uppercase tracking-wide">
                      Station: {item.station || 'Hot Line'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 bg-[#090D16] border border-[#263248] rounded-lg p-1">
                      <button
                        onClick={() => handleSet86Count(item.id, Math.max(0, (item.countRemaining ?? 0) - 1))}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-base font-bold text-slate-200 hover:bg-[#1E283D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:scale-[0.97] transition-all"
                      >
                        -
                      </button>
                      <span className="w-8 text-center font-mono font-bold text-xs text-white">
                        {item.countRemaining != null ? item.countRemaining : '∞'}
                      </span>
                      <button
                        onClick={() => handleSet86Count(item.id, (item.countRemaining ?? 0) + 1)}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-base font-bold text-slate-200 hover:bg-[#1E283D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:scale-[0.97] transition-all"
                      >
                        +
                      </button>
                    </div>

                    <button
                      onClick={() => handleToggle86(item.id)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black uppercase transition ${
                        item.is86
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30'
                      }`}
                    >
                      {item.is86 ? "86'D" : 'AVAILABLE'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShow86Modal(false)}
                className="min-h-[48px] px-4 py-2 bg-amber-500 hover:bg-amber-400 text-[#090D16] font-black text-xs uppercase tracking-wider rounded-xl shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

