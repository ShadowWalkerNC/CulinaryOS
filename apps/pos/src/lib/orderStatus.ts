// Floor occupancy treats terminal checks as released: a paid or voided
// check frees its table and carries no open revenue. Matching is by
// exclusion so any live or future status (open/sent/paying/tender,
// in-progress/ready/served/...) keeps the table occupied.
export const TERMINAL_ORDER_STATUSES = ['paid', 'voided', 'completed', 'cancelled'] as const;

export function isTerminalOrderStatus(status: unknown): boolean {
  return (TERMINAL_ORDER_STATUSES as readonly unknown[]).includes(status);
}

export function activeFloorOrders<T extends { status?: unknown }>(orders: T[]): T[] {
  return orders.filter((o) => !isTerminalOrderStatus(o.status));
}
