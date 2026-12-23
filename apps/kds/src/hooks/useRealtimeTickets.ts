import { useEffect, useRef, useState, useCallback } from 'react';
import type { KitchenTicket } from '../types';
import {
  resolveDbStations,
  stationLabel,
  uiStationFromDb,
  apiHeaders,
  getApiBase,
} from '@culinaryos/shared';

const TENANT_ID = import.meta.env.VITE_TENANT_ID as string | undefined;

/** Derives elapsed seconds from a ticket's firedAt or createdAt */
function elapsed(ticket: { firedAt?: string; createdAt: string }): number {
  const base = ticket.firedAt ?? ticket.createdAt;
  return Math.floor((Date.now() - new Date(base).getTime()) / 1000);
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
    firedAt: new Date(Date.now() - 650 * 1000).toISOString(),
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
 * Kitchen tickets for the given station, polled from the native API.
 * Falls back to local demo state when the API is unreachable.
 */
export function useRealtimeTickets(stationId: string) {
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
      try {
        const qs = new URLSearchParams();
        if (stationId !== 'all' && stationId !== 'expo' && !/^\d+$/.test(stationId)) {
          qs.set('station', stationId);
        }
        const res = await fetch(`${API}/v1/kds/tickets?${qs}`, {
          headers: apiHeaders(TENANT_ID),
        });
        if (!res.ok) {
          applyDemoFallback();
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
        applyDemoFallback();
        if (mounted) setError(null);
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
  }, [stationId, tick]);

  return { tickets, loading, error, setTickets };
}
