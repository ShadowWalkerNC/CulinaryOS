import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

const API = () => (import.meta as any).env?.VITE_API_URL || 'http://localhost:3000';
const TENANT = () => (import.meta as any).env?.VITE_TENANT_ID || '00000000-0000-0000-0000-000000000001';
const headers = () => ({ 'Content-Type': 'application/json', 'X-Tenant-Id': TENANT() });

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API()}${path}`, { ...init, headers: { ...headers(), ...(init?.headers ?? {}) } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  }
  const json = await res.json().catch(() => ({}));
  return (json?.data ?? json) as T;
}

export interface Vendor {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  active: boolean;
}

export interface PurchaseOrder {
  id: string;
  vendor_id: string;
  status: 'draft' | 'sent' | 'received' | 'invoiced';
  order_date: string;
  vendors?: { name: string };
}

export interface POLineItem {
  id?: string;
  name: string;
  quantity: number;
  unit: string;
  unit_cost: number | null;
}

interface NativeVendor {
  id: string;
  name: string;
  code: string;
  contactEmail: string;
  contactName: string;
  phone: string;
  active: boolean;
}

interface NativePO {
  id: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  status: PurchaseOrder['status'];
  totalCents: number;
  createdAt: string;
}

const adaptVendor = (v: NativeVendor): Vendor => ({
  id: v.id,
  name: v.name,
  contact_name: v.contactName || null,
  email: v.contactEmail || null,
  phone: v.phone || null,
  active: v.active !== false,
});

const adaptPO = (p: NativePO): PurchaseOrder => ({
  id: p.id,
  vendor_id: p.vendorId,
  status: p.status,
  order_date: (p.createdAt || '').slice(0, 10),
  vendors: { name: p.vendorName },
});

export function useVendors() {
  return useQuery({
    queryKey: ['vendors'],
    queryFn: async () => {
      const vendors = await api<NativeVendor[]>('/v1/purchasing/vendors');
      return vendors.filter((v) => v.active !== false).map(adaptVendor);
    },
  });
}

export function useAddVendor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: Omit<Vendor, 'id' | 'active'>) => {
      return adaptVendor(await api<NativeVendor>('/v1/purchasing/vendors', {
        method: 'POST',
        body: JSON.stringify({
          name: v.name,
          contactEmail: v.email ?? '',
          contactName: v.contact_name ?? '',
          phone: v.phone ?? '',
        }),
      }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['vendors'] }),
  });
}

export function usePurchaseOrders() {
  return useQuery({
    queryKey: ['purchase_orders'],
    queryFn: async () => {
      const pos = await api<NativePO[]>('/v1/purchasing/orders');
      return pos.map(adaptPO);
    },
  });
}

export function useCreatePO() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      po,
      lines,
    }: {
      po: { vendor_id: string; order_date: string };
      lines: POLineItem[];
    }) => {
      return api<NativePO>('/v1/purchasing/orders', {
        method: 'POST',
        body: JSON.stringify({
          vendorId: po.vendor_id,
          createdAt: po.order_date ? new Date(`${po.order_date}T00:00:00`).toISOString() : '',
          status: 'draft',
          lines: lines.map((l) => ({
            name: l.name,
            quantity: Number(l.quantity) || 0,
            unit: l.unit || 'each',
            unitCostCents: Math.round((Number(l.unit_cost) || 0) * 100),
            totalCents: 0,
          })),
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase_orders'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useUpdatePOStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: PurchaseOrder['status'] }) => {
      return api<NativePO>(`/v1/purchasing/purchase-orders/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase_orders'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
