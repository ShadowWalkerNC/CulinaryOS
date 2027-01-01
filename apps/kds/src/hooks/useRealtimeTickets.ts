import { useEffect, useRef, useState, useCallback } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { KitchenTicket, TicketStatus } from '../types';
import {
  KDS_ACTIVE_STATUSES,
  resolveDbStations,
  stationLabel,
  uiStationFromDb,
  getApiBase,
} from '@culinaryos/shared';
import { useKitchen } from '../KitchenGate';

let supabase: SupabaseClient | null = null;
try {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (url && key && !url.includes('your-project')) {
    supabase = createClient(url, key);
  }
} catch {
  // Supabase not available — app will render in demo/offline mode
}

const TENANT_ID = import.meta.env.VITE_TENANT_ID as string | undefined;

/** Derives elapsed seconds from a ticket's firedAt or createdAt */
function elapsed(ticket: { firedAt?: string; createdAt: string | null }): number | undefined {
  const base = ticket.firedAt ?? ticket.createdAt;
  if (!base) return undefined;
  const seconds = Math.floor((Date.now() - Date.parse(base)) / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

const INITIAL_DEMO_TICKETS: KitchenTicket[] = [
  {
    id: 't-101',
    orderId: 'o-201',
    tableLabel: 'Table 4',
    seatNumber: 1,
    courseNumber: 1,
    courseHoldStatus: 'fired',
    status: 'cooking',
    station: 'grill',
    stationId: '1',
    stationName: 'Hot Grill',
    items: [
      { id: 'i-1', name: 'Smash Burger Double', quantity: 2, modifiers: ['No Onions', 'Extra Cheese'], notes: 'Gluten Allergy' },
      { id: 'i-2', name: 'Truffle Fries', quantity: 1, modifiers: ['Aioli Dip'] }
    ],
    createdAt: new Date(Date.now() - 320 * 1000).toISOString(),
    firedAt: new Date(Date.now() - 320 * 1000).toISOString(),
    elapsedSeconds: 320
  },
  {
    id: 't-102',
    orderId: 'o-202',
    tableLabel: 'Table 12',
    seatNumber: 2,
    courseNumber: 2,
    courseHoldStatus: 'held',
    status: 'queued',
    station: 'grill',
    stationId: '1',
    stationName: 'Hot Grill',
    items: [
      { id: 'i-3', name: 'Ribeye Steak 12oz', quantity: 1, modifiers: ['Medium Rare', 'Herb Butter'], notes: 'Sauce on side' }
    ],
    createdAt: new Date(Date.now() - 650 * 1000).toISOString(),
    elapsedSeconds: 650
  },
  {
    id: 't-103',
    orderId: 'o-203',
    tableLabel: 'Table 8',
    seatNumber: 1,
    courseNumber: 1,
    courseHoldStatus: 'fired',
    status: 'cooking',
    station: 'cold',
    stationId: '2',
    stationName: 'Cold Prep',
    items: [
      { id: 'i-4', name: 'Caesar Salad', quantity: 1, modifiers: ['Add Grilled Chicken', 'Dressing Side'] },
      { id: 'i-5', name: 'Truffle Hummus', quantity: 1 }
    ],
    createdAt: new Date(Date.now() - 140 * 1000).toISOString(),
    firedAt: new Date(Date.now() - 140 * 1000).toISOString(),
    elapsedSeconds: 140
  },
  {
    id: 't-104',
    orderId: 'o-204',
    tableLabel: 'Bar-John',
    courseNumber: 1,
    courseHoldStatus: 'fired',
    status: 'cooking',
    station: 'fry',
    stationId: '3',
    stationName: 'Fryer',
    items: [
      { id: 'i-6', name: 'Crispy Calamari', quantity: 2, modifiers: ['Spicy Mayo'] },
      { id: 'i-7', name: 'Buffalo Wings', quantity: 1, notes: 'Extra Crispy' }
    ],
    createdAt: new Date(Date.now() - 210 * 1000).toISOString(),
    firedAt: new Date(Date.now() - 210 * 1000).toISOString(),
    elapsedSeconds: 210
  },
  {
    id: 't-105',
    orderId: 'o-205',
    tableLabel: 'Bar-Sarah',
    courseNumber: 1,
    courseHoldStatus: 'fired',
    status: 'cooking',
    station: 'bar',
    stationId: '4',
    stationName: 'Bar',
    items: [
      { id: 'i-8', name: 'Cosmopolitan Cocktail', quantity: 1 },
      { id: 'i-9', name: 'IPA Draft Beer', quantity: 2 }
    ],
    createdAt: new Date(Date.now() - 90 * 1000).toISOString(),
    firedAt: new Date(Date.now() - 90 * 1000).toISOString(),
    elapsedSeconds: 90
  },
  {
    id: 't-106',
    orderId: 'o-201',
    tableLabel: 'Table 4',
    seatNumber: 1,
    courseNumber: 2,
    courseHoldStatus: 'held',
    status: 'queued',
    station: 'grill',
    stationId: '1',
    stationName: 'Hot Grill',
    items: [
      { id: 'i-10', name: 'Grilled Salmon', quantity: 1, modifiers: ['Lemon Butter', 'Asparagus'] }
    ],
    createdAt: new Date(Date.now() - 280 * 1000).toISOString(),
    elapsedSeconds: 280
  }
];

let globalDemoTickets: KitchenTicket[] = [...INITIAL_DEMO_TICKETS];

export function bumpDemoTicket(ticketId: string) {
  const target = globalDemoTickets.find(t => t.id === ticketId);
  globalDemoTickets = globalDemoTickets.filter(t => t.id !== ticketId);

  // Synchronize with POS mock order database if orderId is present
  if (target?.orderId) {
    try {
      const raw = localStorage.getItem('culinaryos_mock_orders');
      if (raw) {
        const orders = JSON.parse(raw);
        const idx = orders.findIndex((o: any) => o.id === target.orderId);
        if (idx !== -1) {
          orders[idx].status = 'served';
          orders[idx].served_at = new Date().toISOString();
          localStorage.setItem('culinaryos_mock_orders', JSON.stringify(orders));
          window.dispatchEvent(new Event('mock-db-update'));
          window.dispatchEvent(new CustomEvent('culinaryos:order-status-changed', {
            detail: { orderId: target.orderId, status: 'served', order: orders[idx] },
          }));
        }
      }
    } catch {
      // safe fallback
    }
  }
}

export function fireDemoTicket(ticketId: string) {
  globalDemoTickets = globalDemoTickets.map(t => {
    if (t.id === ticketId) {
      return {
        ...t,
        courseHoldStatus: 'fired',
        status: 'cooking',
        firedAt: new Date().toISOString(),
      };
    }
    return t;
  });
}

function matchesStation(ticketStation: string | undefined, stationId: string): boolean {
  if (stationId === 'all' || stationId === 'expo') return true;
  const allowed = resolveDbStations(stationId);
  if (!ticketStation) return false;
  if (allowed.includes(ticketStation)) return true;
  // Also allow UI id comparison for demo tickets
  return uiStationFromDb(ticketStation) === stationId || ticketStation === stationId;
}

/** Snake_case DB row → camelCase KitchenTicket */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToTicket(row: any): KitchenTicket {
  const dbStation = row.station as string | undefined;
  const stationIdStr = row.station_id
    ? String(row.station_id)
    : uiStationFromDb(dbStation);
  const itemsSource = Array.isArray(row.ticket_items)
    ? row.ticket_items
    : Array.isArray(row.items)
      ? row.items
      : [];

  return {
    id:               row.id,
    tenantId:         row.tenant_id,
    orderId:          row.order_id,
    tableLabel:       row.table_label ?? row.table_number ?? row.order_id?.slice?.(0, 6)?.toUpperCase(),
    tableNumber:      row.table_number,
    seatNumber:       row.seat_number ?? undefined,
    courseNumber:     row.course_number,
    courseHoldStatus: row.course_hold_status,
    status:           row.status,
    station:          dbStation,
    stationId:        stationIdStr,
    stationName:      row.station_name ?? stationLabel(stationIdStr ?? dbStation),
    items:            itemsSource.map((i: any) => ({
                            id:        i.id,
                            name:      i.menu_item_name ?? i.name ?? '?',
                            quantity:  i.quantity,
                            modifiers: i.modifiers ?? [],
                            notes:     i.notes ?? undefined,
                          })),
    createdAt:        row.created_at,
    firedAt:          row.fired_at ?? undefined,
    bumpedAt:         row.bumped_at ?? undefined,
    elapsedSeconds:   elapsed({ firedAt: row.fired_at, createdAt: row.created_at }),
  };
}

/**
 * Subscribes to kitchen_tickets for the given station via Supabase Realtime or local demo state.
 */
export function useRealtimeTickets(stationId: string) {
  const { headers: apiHeaders, lock, native } = useKitchen();
  const [tickets, setTickets]   = useState<KitchenTicket[]>([]);
  const [loading, setLoading]   = useState(true);
  const [error,   setError]     = useState<string | null>(null);
  const timerRef                = useRef<ReturnType<typeof setInterval> | null>(null);

  const tick = useCallback(() => {
    setTickets((prev) =>
      prev.map((t) => ({ ...t, elapsedSeconds: elapsed(t) }))
    );
  }, []);

  useEffect(() => {
    let mounted = true;
    const ACTIVE: TicketStatus[] = [...KDS_ACTIVE_STATUSES];

    if (native || !supabase) {
      // Native tickets and authorization are authoritative on the site server.
      const API = getApiBase();

      const applyDemoFallback = () => {
        let filtered: KitchenTicket[] = [];
        if (stationId === 'expo') {
          filtered = globalDemoTickets;
        } else if (stationId === 'all') {
          filtered = globalDemoTickets.filter(t => t.courseHoldStatus === 'fired');
        } else {
          filtered = globalDemoTickets.filter(
            t => matchesStation(t.station ?? t.stationId, stationId) && t.courseHoldStatus === 'fired'
          );
        }
        if (mounted) {
          setTickets(filtered.map(t => ({ ...t, elapsedSeconds: elapsed(t) })));
        }
      };

      const pollApi = async () => {
        const headers = apiHeaders();
        try {
          const qs = new URLSearchParams();
          if (stationId !== 'all' && stationId !== 'expo' && !/^\d+$/.test(stationId)) {
            qs.set('station', stationId);
          }
          const res = await fetch(`${API}/v1/kds/tickets?${qs}`, {
            headers,
          });
          if (!res.ok) {
            if (mounted) {
              setTickets([]);
              if (res.status === 401 || res.status === 403) lock?.(true);
              setError(res.status === 401 || res.status === 403
                ? 'Kitchen access denied. Sign in at this site.'
                : 'Kitchen tickets unavailable.');
            }
            return;
          }
          const json = await res.json();
          let rows: any[] = json.data ?? [];
          if (stationId === 'all') {
            rows = rows.filter((r) => r.course_hold_status === 'fired');
          } else if (stationId !== 'expo') {
            rows = rows.filter(
              (r) =>
                matchesStation(r.station, stationId) && r.course_hold_status === 'fired'
            );
          }
          if (!mounted) return;
          setTickets(rows.map(rowToTicket));
          setError(null);
        } catch {
          if (!mounted) return;
          if (headers.Authorization) {
            setError('Kitchen tickets unavailable.');
          } else {
            applyDemoFallback();
            setError(null);
          }
        } finally {
          if (mounted) setLoading(false);
        }
      };

      setLoading(true);
      pollApi();
      const pollRef = setInterval(pollApi, 2000);
      timerRef.current = setInterval(tick, 1000);
      return () => {
        mounted = false;
        clearInterval(pollRef);
        if (timerRef.current) clearInterval(timerRef.current);
      };
    }

    const API = getApiBase();

    async function fetchInitial() {
      try {
        const qs = new URLSearchParams();
        if (stationId !== 'all' && stationId !== 'expo' && !/^\d+$/.test(stationId)) {
          qs.set('station', stationId);
        }
        const res = await fetch(`${API}/v1/kds/tickets?${qs}`, {
          headers: apiHeaders(TENANT_ID),
        });
        if (res.ok) {
          const json = await res.json();
          let rows: any[] = json.data ?? [];
          if (stationId === 'all') {
            rows = rows.filter((r) => r.course_hold_status === 'fired');
          } else if (stationId !== 'expo') {
            rows = rows.filter(
              (r) =>
                matchesStation(r.station, stationId) && r.course_hold_status === 'fired'
            );
          }
          if (!mounted) return;
          setTickets(rows.map(rowToTicket));
          setError(null);
          setLoading(false);
          return;
        }
      } catch {
        // Fallback below
      }

      let query = supabase!
        .from('kitchen_tickets')
        .select('*, ticket_items(*)')
        .in('status', ACTIVE)
        .order('created_at', { ascending: true });

      if (TENANT_ID) {
        query = query.eq('tenant_id', TENANT_ID);
      }

      if (stationId === 'expo') {
        // Expo pass: all stations
      } else if (stationId === 'all') {
        query = query.eq('course_hold_status', 'fired');
      } else {
        const stations = resolveDbStations(stationId);
        query = query.eq('course_hold_status', 'fired').in('station', stations);
      }

      const { data, error: fetchErr } = await query;

      if (!mounted) return;
      if (fetchErr) { setError(fetchErr.message); setLoading(false); return; }
      setTickets((data ?? []).map(rowToTicket));
      setLoading(false);
    }

    let lastAckId: string | null = null;

    async function catchUpPendingPush() {
      if (!TENANT_ID) return;
      try {
        const qs = new URLSearchParams();
        if (lastAckId) qs.set('since', lastAckId);
        if (stationId !== 'all' && stationId !== 'expo') qs.set('station', stationId);
        const res = await fetch(`${API}/v1/kds/pending-push?${qs}`, {
          headers: apiHeaders(TENANT_ID),
        });
        if (!res.ok) return;
        const json = await res.json();
        const rows = json.data ?? [];
        if (!rows.length) return;
        const ids: string[] = [];
        for (const row of rows) {
          ids.push(row.id);
          lastAckId = row.id;
          const ticket = row.payload?.ticketId
            ? {
                id: row.payload.ticketId,
                order_id: row.payload.orderId,
                station: row.payload.station ?? row.station_id,
                status: row.payload.status ?? 'fired',
                course_number: row.payload.courseNumber ?? 1,
                course_hold_status: row.event_type?.includes('held') ? 'held' : 'fired',
                created_at: row.created_at,
                tenant_id: row.tenant_id,
                ticket_items: [],
              }
            : null;
          if (ticket && matchesStation(ticket.station, stationId)) {
            setTickets((prev) => {
              if (prev.some((t) => t.id === ticket.id)) return prev;
              return [...prev, rowToTicket(ticket)];
            });
          }
        }
        if (ids.length) {
          await fetch(`${API}/v1/kds/pending-push/ack`, {
            method: 'POST',
            headers: apiHeaders(TENANT_ID),
            body: JSON.stringify({ ids }),
          });
        }
      } catch {
        // non-fatal
      }
    }

    fetchInitial();
    catchUpPendingPush();

    const channelName = TENANT_ID
      ? `kds:tickets:${TENANT_ID}:${stationId}`
      : `kds-station-${stationId}`;

    const filter = TENANT_ID ? `tenant_id=eq.${TENANT_ID}` : undefined;

    const channel = supabase!
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'kitchen_tickets',
          ...(filter ? { filter } : {}),
        },
        (payload) => {
          if (!mounted) return;
          const row = payload.new as any;
          if (!row?.id) {
            if (payload.eventType === 'DELETE' && (payload.old as any)?.id) {
              setTickets((prev) => prev.filter((t) => t.id !== (payload.old as any).id));
            }
            return;
          }
          if (TENANT_ID && row.tenant_id && row.tenant_id !== TENANT_ID) return;
          if (!matchesStation(row.station, stationId) && stationId !== 'all' && stationId !== 'expo') return;

          setTickets((prev) => {
            if (['voided', 'bumped'].includes(row.status)) {
              return prev.filter((t) => t.id !== row.id);
            }
            if (stationId !== 'expo' && row.course_hold_status === 'held') {
              return prev.filter((t) => t.id !== row.id);
            }
            // Realtime payloads lack joined ticket_items — preserve existing items
            const updated = rowToTicket(row);
            const exists  = prev.find((t) => t.id === row.id);
            if (exists) {
              if (!updated.items.length && exists.items.length) {
                updated.items = exists.items;
              }
              return prev.map((t) => (t.id === row.id ? updated : t));
            }
            return [...prev, updated].sort((a, b) => (a.elapsedSeconds ?? 0) - (b.elapsedSeconds ?? 0));
          });
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          fetchInitial();
          catchUpPendingPush();
        }
      });

    timerRef.current = setInterval(tick, 1000);
    const pollInterval = setInterval(fetchInitial, 4000);

    return () => {
      mounted = false;
      clearInterval(pollInterval);
      supabase!.removeChannel(channel);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [stationId, tick, native, apiHeaders, lock]);

  return { tickets, loading, error, setTickets };
}
