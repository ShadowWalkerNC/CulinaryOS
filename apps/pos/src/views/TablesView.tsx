import { useState, useEffect, useMemo, type SetStateAction } from 'react';
import { useOrderStore } from '../lib/useOrderStore';
import { activeFloorOrders } from '../lib/orderStatus';
import {
  useCreateOrder,
  useMergeTables,
  useSplitOrder,
  useTransferTable,
  useActiveAssistance,
  useDismissAssistance,
  useVenueSetup,
} from '../lib/queries';
import { usePOSStore } from '../lib/store';
import { buildDefaultFloorTables } from '../lib/floorLayout';
import { acquireTableSeatLock } from '@culinaryos/shared';
import {
  Button,
  FloorMap3D,
  type FloorTable3DData,
  type FloorMaterialTheme,
  Card,
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Input,
  Label,
  LayoutGrid,
  Box,
  Users,
  Plus,
  Minus,
  UtensilsCrossed,
  CheckCircle2,
  Bookmark,
  AlertCircle,
  Wrench,
  Lightbulb,
  RotateCcw,
  Trash2,
  SlidersHorizontal,
  Check,
  X,
  Armchair,
  Layers,
  Split,
  UserCheck,
  Bell,
  Lock,
} from '@culinaryos/ui';


import { FloorMap2D } from '../components/FloorMap2D';

export type TableStatus = 'available' | 'occupied' | 'reserved' | 'dirty' | 'paying';
export type SectionId = 'all' | 'main' | 'patio' | 'bar' | 'vip' | 'rooftop';

export { TERMINAL_ORDER_STATUSES } from '../lib/orderStatus';

export interface FloorTable {
  id: string;
  number: string;
  label: string;
  sectionId: Exclude<SectionId, 'all'>;
  sectionName: string;
  capacity: number;
  shape: 'square' | 'round' | 'rectangle' | 'booth' | 'bar' | 'oval';
  defaultStatus: TableStatus;
  x?: number;
  y?: number;
}

const DEFAULT_FLOOR_TABLES: FloorTable[] = [
  // Bar & Lounge (Top Left Rail)
  { id: 'tbl-bar1', number: 'BAR1', label: 'Bar 1', sectionId: 'bar', sectionName: 'Bar & Lounge', capacity: 1, shape: 'bar', defaultStatus: 'available', x: 18, y: 13 },
  { id: 'tbl-bar2', number: 'BAR2', label: 'Bar 2', sectionId: 'bar', sectionName: 'Bar & Lounge', capacity: 1, shape: 'bar', defaultStatus: 'available', x: 30, y: 13 },
  { id: 'tbl-bar3', number: 'BAR3', label: 'Bar 3', sectionId: 'bar', sectionName: 'Bar & Lounge', capacity: 4, shape: 'square', defaultStatus: 'available', x: 45, y: 13 },

  // Main Dining (Center & Left Booths)
  { id: 'tbl-b1', number: 'B1', label: 'Booth 1', sectionId: 'main', sectionName: 'Main Dining', capacity: 4, shape: 'booth', defaultStatus: 'available', x: 10, y: 40 },
  { id: 'tbl-b2', number: 'B2', label: 'Booth 2', sectionId: 'main', sectionName: 'Main Dining', capacity: 4, shape: 'booth', defaultStatus: 'available', x: 10, y: 68 },
  { id: 'tbl-1', number: '1', label: 'T1', sectionId: 'main', sectionName: 'Main Dining', capacity: 2, shape: 'square', defaultStatus: 'available', x: 26, y: 42 },
  { id: 'tbl-2', number: '2', label: 'T2', sectionId: 'main', sectionName: 'Main Dining', capacity: 4, shape: 'square', defaultStatus: 'available', x: 42, y: 42 },
  { id: 'tbl-3', number: '3', label: 'T3', sectionId: 'main', sectionName: 'Main Dining', capacity: 4, shape: 'square', defaultStatus: 'reserved', x: 26, y: 68 },
  { id: 'tbl-4', number: '4', label: 'T4', sectionId: 'main', sectionName: 'Main Dining', capacity: 6, shape: 'rectangle', defaultStatus: 'available', x: 44, y: 68 },
  { id: 'tbl-5', number: '5', label: 'T5', sectionId: 'main', sectionName: 'Main Dining', capacity: 8, shape: 'rectangle', defaultStatus: 'dirty', x: 38, y: 88 },
  { id: 'tbl-12', number: '12', label: 'T12', sectionId: 'main', sectionName: 'Main Dining', capacity: 4, shape: 'square', defaultStatus: 'available', x: 18, y: 88 },

  // Patio & Garden (Right Terrace)
  { id: 'tbl-p1', number: 'P1', label: 'Patio 1', sectionId: 'patio', sectionName: 'Patio & Garden', capacity: 2, shape: 'round', defaultStatus: 'available', x: 72, y: 22 },
  { id: 'tbl-p2', number: 'P2', label: 'Patio 2', sectionId: 'patio', sectionName: 'Patio & Garden', capacity: 4, shape: 'round', defaultStatus: 'available', x: 88, y: 22 },
  { id: 'tbl-p3', number: 'P3', label: 'Patio 3', sectionId: 'patio', sectionName: 'Patio & Garden', capacity: 4, shape: 'round', defaultStatus: 'reserved', x: 72, y: 48 },
  { id: 'tbl-p4', number: 'P4', label: 'Patio 4', sectionId: 'patio', sectionName: 'Patio & Garden', capacity: 6, shape: 'round', defaultStatus: 'available', x: 88, y: 48 },

  // VIP Suite (Bottom Right)
  { id: 'tbl-vip1', number: 'VIP1', label: 'VIP Suite', sectionId: 'vip', sectionName: 'Private VIP', capacity: 10, shape: 'oval', defaultStatus: 'reserved', x: 80, y: 82 },
];

const STATUS_THEME: Record<TableStatus, { bg: string; border: string; text: string; badge: string; ring: string; dot: string }> = {
  available: {
    bg: 'bg-emerald-50/80 hover:bg-emerald-100/90 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25',
    border: 'border-emerald-500 ring-2 ring-emerald-400/40',
    text: 'text-emerald-950 dark:text-emerald-200',
    badge: 'bg-emerald-600 text-white',
    ring: 'ring-emerald-400/50',
    dot: 'bg-emerald-500',
  },
  occupied: {
    bg: 'bg-amber-50/90 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25',
    border: 'border-amber-500 ring-2 ring-amber-400/40',
    text: 'text-amber-950 dark:text-amber-200',
    badge: 'bg-amber-500 text-slate-950',
    ring: 'ring-amber-500/50',
    dot: 'bg-amber-500',
  },
  paying: {
    bg: 'bg-blue-50/90 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25',
    border: 'border-blue-500 ring-2 ring-blue-400/40',
    text: 'text-blue-950 dark:text-blue-200',
    badge: 'bg-blue-600 text-white',
    ring: 'ring-blue-400/50',
    dot: 'bg-blue-500',
  },
  reserved: {
    bg: 'bg-indigo-50/80 hover:bg-indigo-100/90 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25',
    border: 'border-indigo-500 ring-2 ring-indigo-400/40',
    text: 'text-indigo-950 dark:text-indigo-200',
    badge: 'bg-indigo-600 text-white',
    ring: 'ring-indigo-400/50',
    dot: 'bg-indigo-500',
  },
  dirty: {
    bg: 'bg-slate-100 hover:bg-slate-200/90 dark:bg-slate-500/20 dark:hover:bg-slate-500/30',
    border: 'border-slate-400 ring-2 ring-slate-300 dark:ring-slate-500/50',
    text: 'text-slate-800 dark:text-slate-200',
    badge: 'bg-slate-500 text-white',
    ring: 'ring-slate-400/40',
    dot: 'bg-slate-400',
  },
};

export function TablesView() {
  const { orders, loading, error } = useOrderStore();
  const activeOrders = useMemo(() => activeFloorOrders(orders), [orders]);
  const { mutate: createOrder } = useCreateOrder();
  const { mutate: mergeTables, isPending: isMerging } = useMergeTables();
  const { mutate: splitOrder, isPending: isSplitting } = useSplitOrder();
  const { mutate: transferTable, isPending: isTransferring } = useTransferTable();
  const { data: activeAssistance = [] } = useActiveAssistance();
  const { mutate: dismissAssistance } = useDismissAssistance();

  const setActiveOrder = usePOSStore((s) => s.setActiveOrder);
  const setView = usePOSStore((s) => s.setView);
  const employee = usePOSStore((s) => s.employee);

  // View Mode: 2D Visual Map (Toast-style Default) vs 2D Grid vs 3D Spatial Floor Plan
  const [viewMode, setViewMode] = useState<'map' | 'grid' | '3d'>('map');

  const handleUpdateTable2DPosition = (tableId: string, x: number, y: number) => {
    // 1. Update 2D floorTables
    setFloorTables((prev) => {
      const updated = prev.map((t) => (t.id === tableId ? { ...t, x, y } : t));
      localStorage.setItem('culinaryos_pos_tables', JSON.stringify(updated));
      return updated;
    });

    // 2. Bidirectional sync into 3D customPositions
    const x3d = Math.round((((x / 100) * floorDimensions.width) - (floorDimensions.width / 2)) * 10) / 10;
    const z3d = Math.round((((y / 100) * floorDimensions.depth) - (floorDimensions.depth / 2)) * 10) / 10;

    setCustomPositions((prev) => {
      const updated = {
        ...prev,
        [tableId]: {
          ...(prev[tableId] || {}),
          x: x3d,
          z: z3d,
        },
      };
      localStorage.setItem('culinaryos_3d_table_positions', JSON.stringify(updated));
      return updated;
    });
  };

  // Edit Layout Mode State
  const [editMode, setEditMode] = useState<boolean>(false);
  const [showRoomSettings, setShowRoomSettings] = useState<boolean>(false);
  const [showAddTableModal, setShowAddTableModal] = useState<boolean>(false);
  const [editingTable, setEditingTable] = useState<FloorTable | null>(null);

  // Floor navigation & filter state
  const [activeSection, setActiveSection] = useState<SectionId>('all');
  const [statusFilter, setStatusFilter] = useState<TableStatus | 'all'>('all');

  // Persistent Custom Tables List
  const { data: setup } = useVenueSetup();
  const configuredCount = setup?.tablesCount;
  const defaultTables = useMemo<FloorTable[]>(() => {
    if (configuredCount == null || configuredCount === DEFAULT_FLOOR_TABLES.length) return DEFAULT_FLOOR_TABLES;
    return buildDefaultFloorTables(configuredCount);
  }, [configuredCount]);
  const [customTables, setCustomTables] = useState<FloorTable[] | null>(() => {
    const saved = localStorage.getItem('culinaryos_pos_tables');
    return saved && saved !== JSON.stringify(DEFAULT_FLOOR_TABLES) ? JSON.parse(saved) : null;
  });
  const floorTables = customTables ?? defaultTables;
  const setFloorTables = (update: SetStateAction<FloorTable[]>) => {
    setCustomTables(previous => typeof update === 'function' ? update(previous ?? defaultTables) : update);
  };

  // Persistent Custom 3D Table Coordinates & Rotations
  const [customPositions, setCustomPositions] = useState<Record<string, { x: number; z: number; rotation?: number }>>(() => {
    const saved = localStorage.getItem('culinaryos_3d_table_positions');
    return saved ? JSON.parse(saved) : {};
  });

  // Persistent Room & Floor Dimensions / Theme
  const [floorTheme, setFloorTheme] = useState<FloorMaterialTheme>(() => {
    return (localStorage.getItem('culinaryos_floor_theme') as FloorMaterialTheme) || 'hardwood';
  });
  const [floorDimensions, setFloorDimensions] = useState<{ width: number; depth: number }>(() => {
    const saved = localStorage.getItem('culinaryos_floor_dimensions');
    return saved ? JSON.parse(saved) : { width: 50, depth: 40 };
  });

  // Manual status overrides for tables (e.g. Dirty, Reserved, Clean)
  const [statusOverrides, setStatusOverrides] = useState<Record<string, TableStatus>>(() => {
    const saved = localStorage.getItem('culinaryos_table_status_overrides');
    return saved ? JSON.parse(saved) : {};
  });

  // Modal State for Opening Order on Available / Dirty / Reserved Table
  const [selectedTable, setSelectedTable] = useState<FloorTable | null>(null);
  const [coverCount, setCoverCount] = useState<number>(2);
  const [serverName, setServerName] = useState<string>(employee?.name || 'Server');

  // Table Operation Modals State
  const [showMergeModal, setShowMergeModal] = useState<boolean>(false);
  const [mergeTargetTableId, setMergeTargetTableId] = useState<string>('');
  const [mergeSourceTableIds, setMergeSourceTableIds] = useState<string[]>([]);
  const [mergeManagerPin, setMergeManagerPin] = useState<string>('');

  const [showSplitModal, setShowSplitModal] = useState<boolean>(false);
  const [splitTargetOrder, setSplitTargetOrder] = useState<any | null>(null);
  const [splitMethod, setSplitMethod] = useState<'seat' | 'custom'>('seat');
  const [splitCustomCheckCount, setSplitCustomCheckCount] = useState<number>(2);
  const [customItemAssignments, setCustomItemAssignments] = useState<Record<string, number>>({});

  const [showTransferModal, setShowTransferModal] = useState<boolean>(false);
  const [transferTargetTable, setTransferTargetTable] = useState<FloorTable | null>(null);
  const [transferToServerName, setTransferToServerName] = useState<string>('Jane Smith');
  const [transferManagerPin, setTransferManagerPin] = useState<string>('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);

  // New Table Form State
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newTableSection, setNewTableSection] = useState<Exclude<SectionId, 'all'>>('main');
  const [newTableShape, setNewTableShape] = useState<FloorTable['shape']>('square');
  const [newTableCapacity, setNewTableCapacity] = useState<number>(4);

  // Persistence Effects
  useEffect(() => {
    if (customTables) localStorage.setItem('culinaryos_pos_tables', JSON.stringify(customTables));
  }, [customTables]);

  useEffect(() => {
    localStorage.setItem('culinaryos_3d_table_positions', JSON.stringify(customPositions));
  }, [customPositions]);

  useEffect(() => {
    localStorage.setItem('culinaryos_floor_theme', floorTheme);
  }, [floorTheme]);

  useEffect(() => {
    localStorage.setItem('culinaryos_floor_dimensions', JSON.stringify(floorDimensions));
  }, [floorDimensions]);

  useEffect(() => {
    localStorage.setItem('culinaryos_table_status_overrides', JSON.stringify(statusOverrides));
  }, [statusOverrides]);

  function getEffectiveStatus(table: FloorTable, activeOrder: any): TableStatus {
    if (activeOrder) {
      if (activeOrder.status === 'paying' || activeOrder.status === 'tender') return 'paying';
      return 'occupied';
    }
    return statusOverrides[table.id] ?? table.defaultStatus;
  }

  function handleTableClick(table: FloorTable, activeOrder: any) {
    if (editMode) {
      setEditingTable(table);
      return;
    }

    const effStatus = getEffectiveStatus(table, activeOrder);
    if (effStatus === 'occupied' && activeOrder) {
      setSelectedTable(table);
      setCoverCount(activeOrder.cover_count || 2);
      setServerName(activeOrder.server_name || employee?.name || 'Server');
    } else {
      setSelectedTable(table);
      setCoverCount(Math.min(2, table.capacity));
      setServerName(employee?.name || 'Server');
    }
  }

  function handleStartOrder() {
    if (!selectedTable) return;

    // Optimistic Table Seat Lock
    const deviceId = localStorage.getItem('culinaryos_device_id') ?? 'terminal-pos-01';
    const lockResult = acquireTableSeatLock(
      selectedTable.id,
      deviceId,
      serverName,
      120000 // 2 minute operational lease
    );

    if (!lockResult.success) {
      setNotice({ text: lockResult.error ?? 'Table is locked by another server', kind: 'error' });
      return;
    }

    createOrder(
      { table_number: selectedTable.number, cover_count: coverCount, server_name: serverName },
      {
        onSuccess: (o: any) => {
          setActiveOrder(o.id);
          setView('menu');
          setSelectedTable(null);
        },
      }
    );
  }

  function handleUpdateStatus(newStatus: TableStatus) {
    if (!selectedTable) return;
    setStatusOverrides((prev) => ({
      ...prev,
      [selectedTable.id]: newStatus,
    }));
    setSelectedTable(null);
  }

  // 3D Table Drag Position Callback
  const handleUpdateTablePosition = (tableId: string, x: number, z: number, rotation?: number) => {
    setCustomPositions((prev) => ({
      ...prev,
      [tableId]: {
        x,
        z,
        rotation: rotation ?? prev[tableId]?.rotation ?? 0,
      },
    }));

    // Bidirectional sync into 2D floorTables
    const x2d = Math.round(((x + floorDimensions.width / 2) / floorDimensions.width) * 100);
    const y2d = Math.round(((z + floorDimensions.depth / 2) / floorDimensions.depth) * 100);
    setFloorTables((prev) => {
      const updated = prev.map((t) => (t.id === tableId ? { ...t, x: x2d, y: y2d } : t));
      localStorage.setItem('culinaryos_pos_tables', JSON.stringify(updated));
      return updated;
    });
  };

  // Add New Table
  const handleAddTable = () => {
    if (!newTableLabel.trim()) return;
    const sectionNames: Record<string, string> = {
      main: 'Main Dining',
      patio: 'Patio & Garden',
      bar: 'Bar & Lounge',
      vip: 'Private VIP',
      rooftop: 'Rooftop Lounge',
    };

    const newId = `tbl-custom-${Date.now()}`;
    const newTbl: FloorTable = {
      id: newId,
      number: newTableNumber.trim() || String(floorTables.length + 1),
      label: newTableLabel.trim(),
      sectionId: newTableSection,
      sectionName: sectionNames[newTableSection] || 'Main Dining',
      capacity: newTableCapacity,
      shape: newTableShape,
      defaultStatus: 'available',
    };

    const posX = (Math.random() - 0.5) * 10;
    const posZ = (Math.random() - 0.5) * 10;

    setFloorTables((prev) => [...prev, newTbl]);
    setCustomPositions((prev) => ({ ...prev, [newId]: { x: posX, z: posZ, rotation: 0 } }));
    setShowAddTableModal(false);
    setNewTableLabel('');
    setNewTableNumber('');
  };

  // Delete Table
  const handleDeleteTable = (id: string) => {
    setFloorTables((prev) => prev.filter((t) => t.id !== id));
    setCustomPositions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setEditingTable(null);
  };

  // Reset Layout to Factory Defaults
  const handleResetLayout = () => {
    setShowResetConfirm(true);
  };

  const confirmResetLayout = () => {
    setShowResetConfirm(false);
      setCustomTables(null);
      setCustomPositions({});
      setFloorTheme('hardwood');
      setFloorDimensions({ width: 50, depth: 40 });
      localStorage.removeItem('culinaryos_pos_tables');
      localStorage.removeItem('culinaryos_3d_table_positions');
      localStorage.removeItem('culinaryos_floor_dimensions');
      localStorage.removeItem('culinaryos_floor_theme');
  };

  // Execute Merge Operation
  const handleExecuteMerge = () => {
    if (!mergeTargetTableId || mergeSourceTableIds.length === 0) return;
    mergeTables(
      {
        targetTableId: mergeTargetTableId,
        sourceTableIds: mergeSourceTableIds,
        managerPin: mergeManagerPin.trim() || undefined,
      },
      {
        onSuccess: (res: any) => {
          setNotice({ text: `Successfully merged tables into Table ${res.targetTableId}!`, kind: 'success' });
          setShowMergeModal(false);
          setMergeSourceTableIds([]);
          setMergeTargetTableId('');
          setMergeManagerPin('');
        },
        onError: (err: any) => {
          setNotice({ text: err.message || 'Table merge failed', kind: 'error' });
        },
      }
    );
  };

  // Execute Split Operation
  const handleExecuteSplit = () => {
    if (!splitTargetOrder) return;
    const items = splitTargetOrder.items || [];

    let partitions: { seatNumber?: number; itemIds: string[]; guestLabel?: string }[] = [];

    if (splitMethod === 'seat') {
      const seatsMap: Record<number, string[]> = {};
      items.forEach((it: any) => {
        const s = it.seat_number ?? 1;
        seatsMap[s] = seatsMap[s] || [];
        seatsMap[s].push(it.id);
      });

      partitions = Object.entries(seatsMap).map(([sNum, ids]) => ({
        seatNumber: Number(sNum),
        itemIds: ids,
        guestLabel: `Seat ${sNum}`,
      }));

      if (partitions.length < 2) {
        // Fallback to even 2-way split
        const mid = Math.ceil(items.length / 2);
        partitions = [
          { guestLabel: 'Check 1', itemIds: items.slice(0, mid).map((i: any) => i.id) },
          { guestLabel: 'Check 2', itemIds: items.slice(mid).map((i: any) => i.id) },
        ];
      }
    } else {
      // Custom assignments
      const checkGroups: Record<number, string[]> = {};
      for (let c = 1; c <= splitCustomCheckCount; c++) {
        checkGroups[c] = [];
      }
      items.forEach((it: any) => {
        const assignedCheck = customItemAssignments[it.id] || 1;
        checkGroups[assignedCheck] = checkGroups[assignedCheck] || [];
        checkGroups[assignedCheck].push(it.id);
      });

      partitions = Object.entries(checkGroups)
        .filter(([_, ids]) => ids.length > 0)
        .map(([cNum, ids]) => ({
          guestLabel: `Guest Check ${cNum}`,
          itemIds: ids,
        }));
    }

    splitOrder(
      {
        orderId: splitTargetOrder.id,
        splitType: splitMethod === 'seat' ? 'seat' : 'items',
        partitions,
      },
      {
        onSuccess: (res: any) => {
          setNotice({ text: `Check successfully split into ${res.newOrderIds.length} separate checks!`, kind: 'success' });
          setShowSplitModal(false);
          setSplitTargetOrder(null);
          setSelectedTable(null);
        },
        onError: (err: any) => {
          setNotice({ text: err.message || 'Order split failed', kind: 'error' });
        },
      }
    );
  };

  // Execute Server Transfer
  const handleExecuteTransfer = () => {
    if (!transferTargetTable || !transferManagerPin.trim()) return;
    setTransferError(null);

    transferTable(
      {
        tableId: transferTargetTable.number,
        fromServerId: employee?.name || 'Server',
        toServerId: transferToServerName,
        toServerName: transferToServerName,
        managerPin: transferManagerPin.trim(),
      },
      {
        onSuccess: () => {
          setNotice({ text: `Table ${transferTargetTable.label} reassigned to server ${transferToServerName}.`, kind: 'success' });
          setShowTransferModal(false);
          setTransferTargetTable(null);
          setTransferManagerPin('');
          setSelectedTable(null);
        },
        onError: (err: any) => {
          setTransferError(err.message || 'Manager PIN authorization failed');
        },
      }
    );
  };

  // Filtered table list for 2D Grid
  const filteredTables = floorTables.filter((t) => {
    if (activeSection !== 'all' && t.sectionId !== activeSection) return false;
    const activeOrder = activeOrders.find(
      (o: any) => String(o.table_number) === String(t.number) || String(o.table_number) === String(t.label)
    );
    const effStatus = getEffectiveStatus(t, activeOrder);
    if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
    return true;
  });

  // Convert tables to 3D Data format for Three.js
  const tables3DData: FloorTable3DData[] = useMemo(() => {
    return floorTables.map((t) => {
      const activeOrder = activeOrders.find(
        (o: any) => String(o.table_number) === String(t.number) || String(o.table_number) === String(t.label)
      );
      const effStatus = getEffectiveStatus(t, activeOrder);
      const custom = customPositions[t.id];
      return {
        id: t.id,
        number: t.number,
        label: t.label,
        sectionId: t.sectionId,
        sectionName: t.sectionName,
        capacity: t.capacity,
        shape: t.shape,
        status: effStatus,
        orderTotal: activeOrder?.total,
        covers: activeOrder?.cover_count ?? t.capacity,
        serverName: activeOrder?.server_name,
        position: custom ? [custom.x, custom.z] : undefined,
        rotation: custom?.rotation ?? 0,
      };
    });
  }, [floorTables, activeOrders, statusOverrides, customPositions]);

  // Calculate Floor Statistics
  const tableStats = floorTables.map((t) => {
    const activeOrder = activeOrders.find(
      (o: any) => String(o.table_number) === String(t.number) || String(o.table_number) === String(t.label)
    );
    return { table: t, status: getEffectiveStatus(t, activeOrder), order: activeOrder };
  });

  const occupiedCount = tableStats.filter((x) => x.status === 'occupied').length;
  const payingCount = tableStats.filter((x) => x.status === 'paying').length;
  const availableCount = tableStats.filter((x) => x.status === 'available').length;
  const reservedCount = tableStats.filter((x) => x.status === 'reserved').length;
  const dirtyCount = tableStats.filter((x) => x.status === 'dirty').length;
  const totalActiveRevenue = activeOrders.reduce((sum: number, o: any) => sum + (o.total ?? 0), 0);

  // Server Load Balancing: count open tables and covers per server
  const serverLoadMap = useMemo(() => {
    const map: Record<string, { tables: number; covers: number }> = {};
    activeOrders.forEach((o: any) => {
      const sName = o.server_name || 'Staff';
      if (!map[sName]) map[sName] = { tables: 0, covers: 0 };
      map[sName].tables += 1;
      map[sName].covers += o.cover_count || 1;
    });
    return map;
  }, [activeOrders]);

  const selectedTableActiveOrder = selectedTable
    ? activeOrders.find(
        (o: any) => String(o.table_number) === String(selectedTable.number) || String(o.table_number) === String(selectedTable.label)
      )
    : null;

  function getShapeCardStyle(shape: FloorTable['shape']) {
    switch (shape) {
      case 'round':
        return 'rounded-full aspect-square flex items-center justify-center p-6 text-center';
      case 'booth':
        return 'rounded-3xl border-l-[8px] border-l-primary p-5';
      case 'bar':
        return 'rounded-xl border-t-[6px] border-t-amber-500 p-4';
      case 'oval':
        return 'rounded-[2.5rem] p-5';
      case 'rectangle':
        return 'rounded-2xl p-5';
      case 'square':
      default:
        return 'rounded-2xl p-5';
    }
  }

  return (
    <div className="p-6 bg-cos-bg h-full overflow-y-auto flex flex-col gap-5 animate-fadeIn">
      <Dialog open={showResetConfirm} onOpenChange={setShowResetConfirm}>
        <DialogContent onClose={() => setShowResetConfirm(false)}>
          <DialogHeader>
            <DialogTitle>Reset Floor Layout?</DialogTitle>
            <DialogDescription>
              This restores all table positions and the floor layout to factory defaults. Custom tables and positions will be removed.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={() => setShowResetConfirm(false)} className="flex-1 h-12 rounded-xl border border-border font-black text-xs uppercase tracking-wider hover:bg-muted transition-all">Cancel</button>
            <button type="button" onClick={confirmResetLayout} className="flex-1 h-12 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs uppercase tracking-wider shadow-xs transition-all">Reset Layout</button>
          </div>
        </DialogContent>
      </Dialog>
      {notice && (
        <div role={notice.kind === 'error' ? 'alert' : 'status'} className={`p-3.5 rounded-2xl shadow-lg border flex items-center justify-between gap-3 animate-fadeIn shrink-0 ${notice.kind === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/40 dark:text-rose-200' : 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-200'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            {notice.kind === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span className="text-xs font-bold truncate">{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notification" className="min-w-[44px] min-h-[44px] -my-2 -mr-1 rounded-xl hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current font-black shrink-0">×</button>
        </div>
      )}
      {/* Tableside Assistance Buzzer Alert Banner */}
      {activeAssistance && activeAssistance.length > 0 && (
        <div className="bg-amber-500 text-slate-950 p-3.5 rounded-2xl shadow-lg border border-amber-400 flex flex-wrap items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-950 text-amber-400 flex items-center justify-center font-black">
              <Bell className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <span className="text-xs font-black uppercase tracking-wider block">
                {activeAssistance.length} Active Tableside Request{activeAssistance.length > 1 ? 's' : ''}
              </span>
              <p className="text-xs font-bold text-slate-900">
                Table {activeAssistance[0].tableNumber}: {activeAssistance[0].type.toUpperCase()} requested
                {activeAssistance[0].note ? ` ("${activeAssistance[0].note}")` : ''}
              </p>
            </div>
          </div>
          <Button
            variant="brand"
            onClick={() => dismissAssistance(activeAssistance[0].id)}
            className="px-4 py-2 h-auto uppercase tracking-wider"
          >
            Acknowledge & Clear
          </Button>
        </div>
      )}

      {/* Top Header & Floor Stats Summary */}
      <Card className="p-5 shadow-xs border-border bg-card">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Badge variant="brand" className="px-2.5 py-0.5 font-black text-xs">
                FOH 2D FLOOR MAP
              </Badge>
              <h1 className="text-xl font-black text-foreground uppercase tracking-wider">
                Floor Plan & Table Management
              </h1>
            </div>
            <p className="text-xs text-muted-foreground mt-1 font-semibold">
              Live geometric status rings, server rotation balance, and Toast-grade table actions.
            </p>
          </div>

          {/* Live Metrics Cards */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <div className="bg-secondary/70 border border-border px-3.5 py-2 rounded-xl text-center flex-1 lg:flex-none min-w-[85px]">
              <span className="text-[9px] font-black text-muted-foreground uppercase tracking-wider block">Occupied</span>
              <span className="text-base font-black text-amber-600 dark:text-amber-400">
                {occupiedCount} <span className="text-[10px] text-muted-foreground font-normal">/ {floorTables.length}</span>
              </span>
            </div>

            <div className="bg-secondary/70 border border-border px-3.5 py-2 rounded-xl text-center flex-1 lg:flex-none min-w-[85px]">
              <span className="text-[9px] font-black text-muted-foreground uppercase tracking-wider block">Paying</span>
              <span className="text-base font-black text-blue-600 dark:text-blue-400">{payingCount}</span>
            </div>

            <div className="bg-secondary/70 border border-border px-3.5 py-2 rounded-xl text-center flex-1 lg:flex-none min-w-[85px]">
              <span className="text-[9px] font-black text-muted-foreground uppercase tracking-wider block">Available</span>
              <span className="text-base font-black text-emerald-600 dark:text-emerald-400">{availableCount}</span>
            </div>

            <div className="bg-secondary/70 border border-border px-3.5 py-2 rounded-xl text-center flex-1 lg:flex-none min-w-[85px]">
              <span className="text-[9px] font-black text-muted-foreground uppercase tracking-wider block">Reserved</span>
              <span className="text-base font-black text-indigo-600 dark:text-indigo-400">{reservedCount}</span>
            </div>

            <div className="bg-secondary/70 border border-border px-3.5 py-2 rounded-xl text-center flex-1 lg:flex-none min-w-[85px]">
              <span className="text-[9px] font-black text-muted-foreground uppercase tracking-wider block">Dirty</span>
              <span className="text-base font-black text-slate-600 dark:text-slate-400">{dirtyCount}</span>
            </div>

            <div className="bg-primary/5 border border-primary/20 px-4 py-2 rounded-xl text-center flex-1 lg:flex-none min-w-[120px]">
              <span className="text-[9px] font-black text-primary uppercase tracking-wider block">Open Revenue</span>
              <span className="text-base font-black font-mono text-primary">
                ${(totalActiveRevenue / 100).toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      </Card>

      {/* View Switcher, Operations & Layout Editor Controls */}
      <Card className="p-3.5 shadow-xs border-border bg-card">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Floor View Mode Toggle */}
            <div className="flex bg-muted rounded-xl p-1 border border-border">
              <Button
                variant="ghost"
                onClick={() => setViewMode('map')}
                className={`gap-1.5 px-3 py-1.5 h-auto rounded-lg text-xs font-black uppercase tracking-wider ${
                  viewMode === 'map'
                    ? 'bg-amber-500 text-slate-950 shadow-xs hover:bg-amber-500 hover:text-slate-950'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
                Floor Map
              </Button>
              <Button
                variant="ghost"
                onClick={() => setViewMode('grid')}
                className={`gap-1.5 px-3 py-1.5 h-auto rounded-lg text-xs font-black uppercase tracking-wider ${
                  viewMode === 'grid'
                    ? 'bg-background text-foreground shadow-xs hover:bg-background hover:text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Layers className="w-4 h-4 text-muted-foreground" />
                Table Grid
              </Button>
              <Button
                variant="ghost"
                onClick={() => setViewMode('3d')}
                className={`gap-1.5 px-3 py-1.5 h-auto rounded-lg text-xs font-black uppercase tracking-wider ${
                  viewMode === '3d'
                    ? 'bg-background text-foreground shadow-xs hover:bg-background hover:text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Box className="w-4 h-4 text-sky-600" />
                3D Spatial
              </Button>
            </div>

            {/* Quick Table Merge Action Button */}
            <Button
              variant="secondary"
              onClick={() => setShowMergeModal(true)}
              className="gap-1.5 px-3.5 py-2 h-auto uppercase tracking-wider"
            >
              <Layers className="w-3.5 h-3.5 text-primary" />
              <span>Merge Tables</span>
            </Button>

            {/* Layout Editor Button */}
            <Button
              variant="outline"
              onClick={() => setEditMode((v) => !v)}
              className={`gap-2 px-3.5 py-2 h-auto uppercase tracking-wider ${
                editMode
                  ? 'bg-sky-600 text-white border-sky-500 ring-2 ring-sky-400/40 animate-pulse hover:bg-sky-600 hover:text-white'
                  : 'bg-background text-foreground border-border hover:bg-muted'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>{editMode ? 'Finish Editing' : 'Edit Floor Layout'}</span>
            </Button>

            {/* Editor Action Buttons when active */}
            {editMode && (
              <div className="flex items-center gap-1.5 animate-fadeIn">
                <Button
                  variant="success"
                  onClick={() => setShowAddTableModal(true)}
                  className="gap-1.5 px-3 py-2 h-auto uppercase tracking-wider"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Table</span>
                </Button>

                <Button
                  variant="secondary"
                  onClick={() => setShowRoomSettings(true)}
                  className="gap-1.5 px-3 py-2 h-auto uppercase tracking-wider"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Room & Theme</span>
                </Button>

                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleResetLayout}
                  title="Reset to Factory Layout"
                  className="h-9 w-9 rounded-xl text-rose-600 bg-rose-50 hover:bg-rose-100 hover:text-rose-600 border-rose-200"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </Button>
              </div>
            )}

            {/* Section Tabs (Map & Grid Mode) */}
            {viewMode !== '3d' && (
              <div className="flex bg-muted/80 rounded-xl p-1 gap-1 border border-border shrink-0">
                {[
                  { id: 'all', label: 'All Floor' },
                  { id: 'main', label: 'Main' },
                  { id: 'patio', label: 'Patio' },
                  { id: 'bar', label: 'Bar' },
                  { id: 'vip', label: 'VIP' },
                ].map((sec) => (
                  <Button
                    key={sec.id}
                    variant="ghost"
                    onClick={() => setActiveSection(sec.id as SectionId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider whitespace-nowrap ${
                      activeSection === sec.id
                        ? 'bg-background text-foreground shadow-xs hover:bg-background hover:text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {sec.label}
                  </Button>
                ))}
              </div>
            )}
          </div>

          {/* Status Filter Options */}
          {viewMode !== '3d' && (
            <div className="flex items-center gap-1.5 shrink-0 bg-muted/60 p-1 rounded-xl border border-border">
              <span className="text-[10px] font-black text-muted-foreground uppercase tracking-wider px-1">Status:</span>
              {(['all', 'available', 'occupied', 'paying', 'reserved', 'dirty'] as const).map((st) => (
                <Button
                  key={st}
                  variant="outline"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border ${
                    statusFilter === st
                      ? 'border-foreground bg-foreground text-background shadow-xs hover:bg-foreground hover:text-background'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {st}
                </Button>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Main Floor Layout Surface */}
      {loading ? (
        <div className="flex justify-center mt-20">
          <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="text-center text-destructive mt-20 text-xs font-bold">Connection error: {error}</div>
      ) : viewMode === 'map' ? (
        /* Toast-Style 2D Architectural Floor Map Canvas */
        <div className="animate-fadeIn space-y-2">
          <FloorMap2D
            tables={floorTables}
            orders={activeOrders}
            editMode={editMode}
            selectedTableId={editingTable?.id || selectedTable?.id}
            activeSection={activeSection}
            onSelectSection={(sec) => setActiveSection(sec)}
            onUpdateTablePosition={handleUpdateTable2DPosition}
            onUpdateTableRotation={(tableId, rot) => {
              setCustomPositions((prev) => {
                const updated = {
                  ...prev,
                  [tableId]: { ...(prev[tableId] || { x: 0, z: 0 }), rotation: rot },
                };
                localStorage.setItem('culinaryos_3d_table_positions', JSON.stringify(updated));
                return updated;
              });
            }}
            onAddTable={(shape, secId) => {
              const newNum = String(floorTables.length + 1);
              const sectionNames: Record<string, string> = {
                main: 'Main Dining',
                patio: 'Patio & Garden',
                bar: 'Bar & Lounge',
                vip: 'Private VIP',
                rooftop: 'Skyline Rooftop',
              };
              const newTable: FloorTable = {
                id: `tbl-${Date.now()}`,
                number: newNum,
                label: `T${newNum}`,
                sectionId: secId,
                sectionName: sectionNames[secId] || 'Main Dining',
                capacity: shape === 'bar' ? 1 : shape === 'rectangle' ? 6 : 4,
                shape,
                defaultStatus: 'available',
                x: 50,
                y: 50,
              };
              const updated = [...floorTables, newTable];
              setFloorTables(updated);
              localStorage.setItem('culinaryos_pos_tables', JSON.stringify(updated));
              setEditingTable(newTable);
            }}
            onDeleteTable={(tableId) => {
              const updated = floorTables.filter((t) => t.id !== tableId);
              setFloorTables(updated);
              localStorage.setItem('culinaryos_pos_tables', JSON.stringify(updated));
              setEditingTable(null);
            }}
            onUpdateTableCapacity={(tableId, delta) => {
              const updated = floorTables.map((t) =>
                t.id === tableId ? { ...t, capacity: Math.max(1, Math.min(20, t.capacity + delta)) } : t
              );
              setFloorTables(updated);
              localStorage.setItem('culinaryos_pos_tables', JSON.stringify(updated));
            }}
            customPositions={customPositions}
            onSelectTable={(table, activeOrder) => handleTableClick(table, activeOrder)}
          />
        </div>
      ) : viewMode === '3d' ? (
        /* Three.js 3D Interactive Spatial Floor Plan & Layout Editor */
        <div className="animate-fadeIn space-y-2">
          <FloorMap3D
            tables={tables3DData}
            selectedTableId={editingTable?.id || selectedTable?.id}
            editMode={editMode}
            floorTheme={floorTheme}
            floorDimensions={floorDimensions}
            customPositions={customPositions}
            onUpdateTablePosition={handleUpdateTablePosition}
            onSelectTable={(table3D) => {
              const matched = floorTables.find((t) => t.id === table3D.id);
              if (matched) {
                const activeOrder = activeOrders.find(
                  (o: any) => String(o.table_number) === String(matched.number) || String(o.table_number) === String(matched.label)
                );
                handleTableClick(matched, activeOrder);
              }
            }}
            height="620px"
          />

          <div className="flex flex-wrap items-center justify-between text-[11px] text-muted-foreground font-bold px-2">
            <span className="inline-flex items-center gap-1.5">
              {editMode ? (
                <>
                  <Wrench className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>Edit Mode Active: Drag tables in 3D to reposition • Click to edit properties • Grid snaps to 0.5m</span>
                </>
              ) : (
                <>
                  <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>Orbit with mouse drag • Scroll to zoom • Click any table for check operations (Seat, Merge, Split, Transfer)</span>
                </>
              )}
            </span>
            <span className="font-mono text-[10px]">
              Theme: <span className="uppercase text-foreground font-black">{floorTheme}</span> • Room: {floorDimensions.width}' × {floorDimensions.depth}' ft
            </span>
          </div>
        </div>
      ) : filteredTables.length === 0 ? (
        <Card className="text-center text-muted-foreground mt-16 p-8 max-w-sm mx-auto shadow-sm">
          <p className="text-sm font-bold uppercase tracking-wider">No matching tables</p>
          <p className="text-xs mt-1 text-muted-foreground">Adjust section or status filter criteria.</p>
        </Card>
      ) : (
        /* 2D Grid View */
        <div className="bg-secondary/40 border-2 border-dashed border-border rounded-3xl p-6 shadow-inner relative min-h-[420px]">
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {filteredTables.map((table) => {
              const activeOrder = activeOrders.find(
                (o: any) => String(o.table_number) === String(table.number) || String(o.table_number) === String(table.label)
              );
              const effStatus = getEffectiveStatus(table, activeOrder);
              const theme = STATUS_THEME[effStatus];
              const shapeStyle = getShapeCardStyle(table.shape);
              const itemCount = activeOrder?.items?.length ?? 0;
              const orderTotal = activeOrder?.total ?? 0;
              const serverInfo = activeOrder?.server_name ? serverLoadMap[activeOrder.server_name] : null;

              return (
                <div
                  key={table.id}
                  onClick={() => handleTableClick(table, activeOrder)}
                  className={`border-2 ${theme.border} ${theme.bg} ${shapeStyle} transition-all duration-200 cursor-pointer shadow-md hover:shadow-xl hover:scale-[1.02] active:scale-[0.98] relative flex flex-col justify-between min-h-[160px] group`}
                >
                  <div className="flex justify-between items-start gap-2 w-full">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={`font-black text-lg ${theme.text}`}>{table.label}</span>
                        <span className="text-[10px] text-muted-foreground font-bold">({table.sectionName})</span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-bold text-muted-foreground">
                        <Users className="w-3 h-3 text-muted-foreground" />
                        <span>{activeOrder?.cover_count ?? table.capacity}/{table.capacity} seats</span>
                        <span className="capitalize font-mono text-[9px] px-1.5 py-0.2 bg-black/5 rounded">
                          {table.shape}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className={`w-2.5 h-2.5 rounded-full ${theme.dot} animate-pulse`} />
                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${theme.badge} shadow-xs tracking-wider`}>
                        {effStatus}
                      </span>
                    </div>
                  </div>

                  {activeOrder ? (
                    <div className={`my-2 p-2.5 bg-card/95 backdrop-blur-xs rounded-xl border ${effStatus === 'paying' ? 'border-blue-300 dark:border-blue-500/50' : 'border-amber-200 dark:border-amber-500/50'} space-y-1.5 shadow-2xs`}>
                      <div className="flex justify-between items-center text-[11px] font-bold">
                        <div className="flex items-center gap-1 truncate">
                          <span className="text-foreground truncate font-black">
                            {activeOrder.server_name || 'Assigned Staff'}
                          </span>
                          {serverInfo && (
                            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-muted text-muted-foreground font-bold" title="Server Open Tables & Total Covers">
                              {serverInfo.tables} tbls • {serverInfo.covers} cvrs
                            </span>
                          )}
                        </div>
                        <Badge variant={effStatus === 'paying' ? 'brand' : 'secondary'} className="text-[9px] font-black uppercase px-1.5 py-0.2">
                          {activeOrder.status}
                        </Badge>
                      </div>

                      <div className="flex justify-between items-center text-[10px] text-muted-foreground font-semibold">
                        <span>{itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
                        <span className="font-mono text-foreground font-black text-xs">
                          ${(orderTotal / 100).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="my-2 py-2 text-[11px] font-semibold text-muted-foreground italic">
                      {effStatus === 'available' && 'Tap to seat guests & open order'}
                      {effStatus === 'reserved' && 'Reserved for upcoming party'}
                      {effStatus === 'dirty' && 'Table needs busing & sanitizing'}
                    </div>
                  )}

                  <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-wider pt-1 border-t border-black/5 text-muted-foreground group-hover:text-foreground">
                    <span>{editMode ? 'Edit Table Settings' : effStatus === 'occupied' || effStatus === 'paying' ? 'Table Check & Actions →' : 'Seat Party →'}</span>
                    <span className="font-mono text-[9px] text-muted-foreground">ID #{table.number}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Table Check & Order Operations Modal */}
      <Dialog open={!editMode && !!selectedTable} onOpenChange={(open) => !open && setSelectedTable(null)}>
        {selectedTable && (
          <DialogContent onClose={() => setSelectedTable(null)}>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Badge variant="brand" className="text-[9px]">Table Check</Badge>
                {selectedTableActiveOrder && (
                  <Badge variant="secondary" className="text-[9px] uppercase font-black">
                    {selectedTableActiveOrder.status}
                  </Badge>
                )}
              </div>
              <DialogTitle>{selectedTable.label} — {selectedTable.sectionName}</DialogTitle>
              <DialogDescription>
                Seating capacity: {selectedTable.capacity} Guests • Layout: {selectedTable.shape}
              </DialogDescription>
            </DialogHeader>

            {/* Occupied Table Operations */}
            {selectedTableActiveOrder ? (
              <div className="space-y-4 py-2">
                <div className="bg-amber-50/80 dark:bg-amber-500/15 p-4 rounded-2xl border border-amber-200/80 dark:border-amber-500/40 space-y-2.5">
                  <div className="flex justify-between items-center text-xs font-bold text-amber-950 dark:text-amber-200">
                    <span>Assigned Server: {selectedTableActiveOrder.server_name || 'Server'}</span>
                    <span className="font-mono text-base font-black">
                      ${((selectedTableActiveOrder.total || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {selectedTableActiveOrder.items?.length || 0} items ordered • Covers: {selectedTableActiveOrder.cover_count || selectedTable.capacity}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    variant="brand"
                    onClick={() => {
                      setActiveOrder(selectedTableActiveOrder.id);
                      setView('menu');
                      setSelectedTable(null);
                    }}
                    className="w-full h-12 uppercase tracking-wider gap-2"
                  >
                    <UtensilsCrossed className="w-4 h-4" />
                    <span>View & Add Dishes</span>
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSplitTargetOrder(selectedTableActiveOrder);
                      setShowSplitModal(true);
                    }}
                    className="w-full h-12 uppercase tracking-wider gap-2"
                  >
                    <Split className="w-4 h-4 text-sky-600" />
                    <span>Split Check</span>
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setTransferTargetTable(selectedTable);
                      setShowTransferModal(true);
                    }}
                    className="w-full h-12 uppercase tracking-wider gap-2"
                  >
                    <UserCheck className="w-4 h-4 text-emerald-600" />
                    <span>Transfer Server</span>
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setMergeTargetTableId(selectedTable.number);
                      setShowMergeModal(true);
                    }}
                    className="w-full h-12 uppercase tracking-wider gap-2"
                  >
                    <Layers className="w-4 h-4 text-amber-600" />
                    <span>Merge into Table</span>
                  </Button>
                </div>
              </div>
            ) : (
              /* Available Table - Seat Party Flow */
              <div className="space-y-4 py-2">
                <div className="space-y-3 bg-muted/40 p-4 rounded-2xl border-2 border-border">
                  <div className="flex justify-between items-center text-xs">
                    <Label htmlFor="covers" className="text-foreground font-black uppercase tracking-wider">Party Size / Covers</Label>
                    <div className="flex items-center gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Decrease party size"
                        className="w-11 h-11 rounded-xl"
                        onClick={() => setCoverCount((c) => Math.max(1, c - 1))}
                      >
                        <Minus className="w-4 h-4" />
                      </Button>
                      <span className="font-mono text-base font-black w-8 text-center">{coverCount}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Increase party size"
                        className="w-11 h-11 rounded-xl"
                        onClick={() => setCoverCount((c) => Math.min(selectedTable.capacity + 4, c + 1))}
                      >
                        <Plus className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="server" className="text-foreground font-black uppercase tracking-wider text-xs">Assigned Server</Label>
                    <Input
                      id="server"
                      type="text"
                      value={serverName}
                      onChange={(e) => setServerName(e.target.value)}
                      className="font-bold h-11 rounded-xl"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  variant="brand"
                  size="touch"
                  onClick={handleStartOrder}
                  className="w-full h-14 rounded-2xl text-sm uppercase tracking-wider gap-2"
                >
                  <UtensilsCrossed className="w-5 h-5" />
                  <span>Start Order & Seat Guests</span>
                </Button>
              </div>
            )}

            {/* Quick Status Override Options */}
            <div className="border-t border-border pt-4 space-y-2.5">
              <Label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
                Quick Table Status Override
              </Label>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleUpdateStatus('available')}
                  className="bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 hover:text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40 dark:hover:bg-emerald-500/25 dark:hover:text-emerald-300 h-11 gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Available</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleUpdateStatus('reserved')}
                  className="bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100 hover:text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/40 dark:hover:bg-indigo-500/25 dark:hover:text-indigo-300 h-11 gap-1.5"
                >
                  <Bookmark className="w-4 h-4" />
                  <span>Reserved</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleUpdateStatus('dirty')}
                  className="bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100 hover:text-rose-800 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/40 dark:hover:bg-rose-500/25 dark:hover:text-rose-300 h-11 gap-1.5"
                >
                  <AlertCircle className="w-4 h-4" />
                  <span>Dirty</span>
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>

      {/* Table Merge Modal */}
      <Dialog open={showMergeModal} onOpenChange={setShowMergeModal}>
        <DialogContent onClose={() => setShowMergeModal(false)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge variant="brand" className="text-[9px] bg-amber-600 text-white">Table Merging</Badge>
            </div>
            <DialogTitle>Merge Table Checks & Seating</DialogTitle>
            <DialogDescription>
              Combine checks and tickets from multiple tables into a single master check.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Select Target Master Table */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase">Target Master Table *</Label>
              <select
                value={mergeTargetTableId}
                onChange={(e) => setMergeTargetTableId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-border bg-background font-bold text-xs"
              >
                <option value="">Select Destination Table...</option>
                {floorTables.map((t) => (
                  <option key={t.id} value={t.number}>
                    {t.label} (Table #{t.number} - {t.sectionName})
                  </option>
                ))}
              </select>
            </div>

            {/* Select Source Tables to Merge into Target */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase">Source Tables to Merge In *</Label>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2 bg-muted/40 rounded-xl border border-border">
                {floorTables
                  .filter((t) => t.number !== mergeTargetTableId)
                  .map((t) => {
                    const isSelected = mergeSourceTableIds.includes(t.number);
                    return (
                      <Button
                        key={t.id}
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          if (isSelected) {
                            setMergeSourceTableIds((prev) => prev.filter((id) => id !== t.number));
                          } else {
                            setMergeSourceTableIds((prev) => [...prev, t.number]);
                          }
                        }}
                        className={`p-2.5 h-auto rounded-xl border text-xs font-bold text-left [&>span]:w-full [&>span]:justify-between [&>span]:items-center ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs hover:bg-amber-500 hover:text-slate-950'
                            : 'bg-card text-foreground border-border hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <span className="truncate">{t.label} (#{t.number})</span>
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </Button>
                    );
                  })}
              </div>
            </div>

            {/* Optional Manager PIN */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase">Manager PIN (Optional)</Label>
              <Input
                type="password"
                maxLength={8}
                placeholder="Enter 4-8 digit manager PIN"
                value={mergeManagerPin}
                onChange={(e) => setMergeManagerPin(e.target.value)}
                className="font-mono font-bold rounded-xl"
              />
            </div>

            <Button
              type="button"
              variant="brand"
              disabled={!mergeTargetTableId || mergeSourceTableIds.length === 0 || isMerging}
              isLoading={isMerging}
              onClick={handleExecuteMerge}
              className="w-full h-13 uppercase tracking-wider gap-2"
            >
              <Layers className="w-4 h-4" />
              <span>Confirm Table Merge</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Order Split Modal */}
      <Dialog open={showSplitModal} onOpenChange={setShowSplitModal}>
        <DialogContent onClose={() => setShowSplitModal(false)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge variant="brand" className="text-[9px] bg-sky-600 text-white">Bill Splitting</Badge>
            </div>
            <DialogTitle>Split Order Check</DialogTitle>
            <DialogDescription>
              Divide items and charges by seat numbers or into custom guest checks.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Split Method Toggle */}
            <div className="flex bg-muted rounded-xl p-1 border border-border">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSplitMethod('seat')}
                className={`flex-1 py-2 h-auto rounded-lg text-xs font-black uppercase tracking-wider ${
                  splitMethod === 'seat'
                    ? 'bg-background text-foreground shadow-xs hover:bg-background hover:text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Split By Seat
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSplitMethod('custom')}
                className={`flex-1 py-2 h-auto rounded-lg text-xs font-black uppercase tracking-wider ${
                  splitMethod === 'custom'
                    ? 'bg-background text-foreground shadow-xs hover:bg-background hover:text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Custom Partitions
              </Button>
            </div>

            {/* Split Details Preview */}
            {splitTargetOrder && (
              <div className="space-y-3">
                <div className="text-xs font-bold text-muted-foreground">
                  Total Items in Order: {splitTargetOrder.items?.length || 0} • Order Total: ${((splitTargetOrder.total || 0) / 100).toFixed(2)}
                </div>

                {splitMethod === 'custom' && (
                  <div className="flex items-center justify-between bg-muted/40 p-3 rounded-xl border border-border">
                    <span className="text-xs font-black uppercase">Number of Split Checks:</span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Fewer split checks"
                        onClick={() => setSplitCustomCheckCount((c) => Math.max(2, c - 1))}
                        className="w-8 h-8 rounded-lg"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </Button>
                      <span className="font-mono font-black text-sm w-6 text-center">{splitCustomCheckCount}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="More split checks"
                        onClick={() => setSplitCustomCheckCount((c) => Math.min(6, c + 1))}
                        className="w-8 h-8 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                )}

                <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                  {splitTargetOrder.items?.map((item: any) => (
                    <div
                      key={item.id}
                      className="p-3 bg-muted/30 border border-border rounded-xl flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold text-foreground block">{item.name}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          ${((item.line_total || item.unit_price) / 100).toFixed(2)} • Assigned Seat {item.seat_number ?? 1}
                        </span>
                      </div>

                      {splitMethod === 'custom' && (
                        <select
                          value={customItemAssignments[item.id] || 1}
                          onChange={(e) =>
                            setCustomItemAssignments((prev) => ({
                              ...prev,
                              [item.id]: Number(e.target.value),
                            }))
                          }
                          className="h-8 px-2 rounded-lg border border-border bg-background font-bold text-[11px]"
                        >
                          {Array.from({ length: splitCustomCheckCount }, (_, i) => i + 1).map((cNum) => (
                            <option key={cNum} value={cNum}>
                              Check {cNum}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Button
              type="button"
              variant="brand"
              disabled={isSplitting}
              isLoading={isSplitting}
              onClick={handleExecuteSplit}
              className="w-full h-13 uppercase tracking-wider gap-2"
            >
              <Split className="w-4 h-4" />
              <span>Confirm Order Split</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Server Shift Transfer Modal */}
      <Dialog open={showTransferModal} onOpenChange={setShowTransferModal}>
        <DialogContent onClose={() => setShowTransferModal(false)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge variant="brand" className="text-[9px] bg-emerald-600 text-white">Shift Transfer</Badge>
            </div>
            <DialogTitle>Transfer Table & Server Shift</DialogTitle>
            <DialogDescription>
              Reassign table ownership to another server with Manager PIN authorization.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {transferTargetTable && (
              <div className="bg-muted/40 p-3 rounded-xl border border-border text-xs font-bold">
                Table: {transferTargetTable.label} (#{transferTargetTable.number}) • Section: {transferTargetTable.sectionName}
              </div>
            )}

            {/* Destination Server Selection */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase">Transfer to Server *</Label>
              <select
                value={transferToServerName}
                onChange={(e) => setTransferToServerName(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-border bg-background font-bold text-xs"
              >
                <option value="Jane Smith">Jane Smith (Floor Lead)</option>
                <option value="John Doe">John Doe (Server)</option>
                <option value="Alex Johnson">Alex Johnson (Server)</option>
                <option value="Emily Davis">Emily Davis (Bar Server)</option>
              </select>
            </div>

            {/* Manager PIN Authorization Gate */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>Manager Authorization PIN *</span>
              </Label>
              <Input
                type="password"
                maxLength={8}
                placeholder="Enter Manager PIN (Demo: 5678)"
                value={transferManagerPin}
                onChange={(e) => setTransferManagerPin(e.target.value)}
                className="font-mono font-bold rounded-xl h-11"
              />
            </div>

            {transferError && (
              <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{transferError}</span>
              </div>
            )}

            <Button
              type="button"
              variant="success"
              disabled={!transferManagerPin.trim() || isTransferring}
              isLoading={isTransferring}
              onClick={handleExecuteTransfer}
              className="w-full h-13 uppercase tracking-wider gap-2"
            >
              <UserCheck className="w-4 h-4" />
              <span>Authorize Server Reassignment</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Table Property Inspector Modal (Edit Mode) */}
      <Dialog open={editMode && !!editingTable} onOpenChange={(open) => !open && setEditingTable(null)}>
        {editingTable && (
          <DialogContent onClose={() => setEditingTable(null)}>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Badge variant="brand" className="text-[9px] bg-sky-600 text-white">Table Inspector</Badge>
              </div>
              <DialogTitle>Configure {editingTable.label}</DialogTitle>
              <DialogDescription>
                Customize spatial geometry, section assignment, and guest capacity.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-black uppercase">Table Label</Label>
                  <Input
                    value={editingTable.label}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditingTable((t) => (t ? { ...t, label: val } : null));
                      setFloorTables((prev) =>
                        prev.map((t) => (t.id === editingTable.id ? { ...t, label: val } : t))
                      );
                    }}
                    className="font-bold rounded-xl"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-black uppercase">Table Number</Label>
                  <Input
                    value={editingTable.number}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditingTable((t) => (t ? { ...t, number: val } : null));
                      setFloorTables((prev) =>
                        prev.map((t) => (t.id === editingTable.id ? { ...t, number: val } : t))
                      );
                    }}
                    className="font-bold rounded-xl"
                  />
                </div>
              </div>

              {/* Table Shape Selector */}
              <div className="space-y-1.5">
                <Label className="text-xs font-black uppercase">3D Table Shape</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(['square', 'round', 'rectangle', 'booth', 'bar', 'oval'] as const).map((sh) => (
                    <Button
                      key={sh}
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditingTable((t) => (t ? { ...t, shape: sh } : null));
                        setFloorTables((prev) =>
                          prev.map((t) => (t.id === editingTable.id ? { ...t, shape: sh } : t))
                        );
                      }}
                      className={`py-2 px-3 h-auto rounded-xl text-xs font-black capitalize ${
                        editingTable.shape === sh
                          ? 'bg-sky-600 text-white border-sky-500 shadow-xs hover:bg-sky-600 hover:text-white'
                          : 'bg-muted border-border text-muted-foreground hover:bg-background'
                      }`}
                    >
                      {sh}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Capacity & Section */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-black uppercase">Capacity (Seats)</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Decrease capacity"
                      className="w-10 h-10 rounded-xl"
                      onClick={() => {
                        const newCap = Math.max(1, editingTable.capacity - 1);
                        setEditingTable((t) => (t ? { ...t, capacity: newCap } : null));
                        setFloorTables((prev) =>
                          prev.map((t) => (t.id === editingTable.id ? { ...t, capacity: newCap } : t))
                        );
                      }}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </Button>
                    <span className="font-mono text-base font-black w-8 text-center">{editingTable.capacity}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Increase capacity"
                      className="w-10 h-10 rounded-xl"
                      onClick={() => {
                        const newCap = editingTable.capacity + 1;
                        setEditingTable((t) => (t ? { ...t, capacity: newCap } : null));
                        setFloorTables((prev) =>
                          prev.map((t) => (t.id === editingTable.id ? { ...t, capacity: newCap } : t))
                        );
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-black uppercase">Floor Section</Label>
                  <select
                    value={editingTable.sectionId}
                    onChange={(e) => {
                      const secId = e.target.value as Exclude<SectionId, 'all'>;
                      const names: Record<string, string> = {
                        main: 'Main Dining',
                        patio: 'Patio & Garden',
                        bar: 'Bar & Lounge',
                        vip: 'Private VIP',
                        rooftop: 'Rooftop Lounge',
                      };
                      setEditingTable((t) => (t ? { ...t, sectionId: secId, sectionName: names[secId] } : null));
                      setFloorTables((prev) =>
                        prev.map((t) => (t.id === editingTable.id ? { ...t, sectionId: secId, sectionName: names[secId] } : t))
                      );
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold text-xs"
                  >
                    <option value="main">Main Dining</option>
                    <option value="patio">Patio & Garden</option>
                    <option value="bar">Bar & Lounge</option>
                    <option value="vip">Private VIP</option>
                    <option value="rooftop">Rooftop Lounge</option>
                  </select>
                </div>
              </div>

              {/* Delete Table Action */}
              <div className="pt-3 border-t border-border flex justify-between items-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleDeleteTable(editingTable.id)}
                  className="gap-1.5 px-3 py-2 h-auto text-xs font-black text-rose-600 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 hover:text-rose-600 dark:hover:text-rose-300 border-rose-200 dark:border-rose-500/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Table</span>
                </Button>

                <Button
                  type="button"
                  variant="default"
                  onClick={() => setEditingTable(null)}
                  className="px-5 py-2 h-auto text-xs font-black"
                >
                  Done
                </Button>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>

      {/* Add New Table Modal */}
      <Dialog open={showAddTableModal} onOpenChange={setShowAddTableModal}>
        <DialogContent onClose={() => setShowAddTableModal(false)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge variant="brand" className="text-[9px] bg-emerald-600 text-white">New Spatial Element</Badge>
            </div>
            <DialogTitle>Add Table to Floor Map</DialogTitle>
            <DialogDescription>
              Create and position a new table on the 3D canvas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-black uppercase">Table Label *</Label>
                <Input
                  placeholder="e.g. T6, Booth 3, Patio 5"
                  value={newTableLabel}
                  onChange={(e) => setNewTableLabel(e.target.value)}
                  className="font-bold rounded-xl"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-black uppercase">Table Number</Label>
                <Input
                  placeholder="e.g. 6"
                  value={newTableNumber}
                  onChange={(e) => setNewTableNumber(e.target.value)}
                  className="font-bold rounded-xl"
                />
              </div>
            </div>

            {/* Shape */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase">3D Table Shape</Label>
              <div className="grid grid-cols-3 gap-2">
                {(['square', 'round', 'rectangle', 'booth', 'bar', 'oval'] as const).map((sh) => (
                  <Button
                    key={sh}
                    type="button"
                    variant="outline"
                    onClick={() => setNewTableShape(sh)}
                    className={`py-2 px-3 h-auto rounded-xl text-xs font-black capitalize ${
                      newTableShape === sh
                        ? 'bg-sky-600 text-white border-sky-500 shadow-xs hover:bg-sky-600 hover:text-white'
                        : 'bg-muted border-border text-muted-foreground hover:bg-background'
                    }`}
                  >
                    {sh}
                  </Button>
                ))}
              </div>
            </div>

            {/* Capacity & Section */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-black uppercase">Capacity</Label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Decrease capacity"
                    className="w-10 h-10 rounded-xl"
                    onClick={() => setNewTableCapacity((c) => Math.max(1, c - 1))}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </Button>
                  <span className="font-mono text-base font-black w-8 text-center">{newTableCapacity}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Increase capacity"
                    className="w-10 h-10 rounded-xl"
                    onClick={() => setNewTableCapacity((c) => c + 1)}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-black uppercase">Section</Label>
                <select
                  value={newTableSection}
                  onChange={(e) => setNewTableSection(e.target.value as any)}
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background font-bold text-xs"
                >
                  <option value="main">Main Dining</option>
                  <option value="patio">Patio & Garden</option>
                  <option value="bar">Bar & Lounge</option>
                  <option value="vip">Private VIP</option>
                  <option value="rooftop">Rooftop Lounge</option>
                </select>
              </div>
            </div>

            <Button
              type="button"
              variant="success"
              onClick={handleAddTable}
              disabled={!newTableLabel.trim()}
              className="w-full h-13 uppercase tracking-wider gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Spawn Table on Floor</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Room Dimensions & Material Theme Modal */}
      <Dialog open={showRoomSettings} onOpenChange={setShowRoomSettings}>
        <DialogContent onClose={() => setShowRoomSettings(false)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge variant="brand" className="text-[9px] bg-slate-800 text-white">Spatial Environment</Badge>
            </div>
            <DialogTitle>Room Dimensions & Floor Material</DialogTitle>
            <DialogDescription>
              Customize architectural room footprint and 3D floor materials.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Floor Theme Materials */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase">Floor Texture / Material</Label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'hardwood', label: 'Oak Hardwood' },
                  { id: 'marble', label: 'Carrara Marble' },
                  { id: 'slate', label: 'Charcoal Slate' },
                  { id: 'deck', label: 'Patio Wood Deck' },
                  { id: 'minimal', label: 'Clean Studio White' },
                ].map((th) => (
                  <Button
                    key={th.id}
                    type="button"
                    variant="ghost"
                    onClick={() => setFloorTheme(th.id as FloorMaterialTheme)}
                    className={`p-3 h-auto rounded-xl border text-xs font-black text-left [&>span]:w-full [&>span]:justify-between [&>span]:items-center ${
                      floorTheme === th.id
                        ? 'bg-sky-600 text-white border-sky-500 shadow-xs hover:bg-sky-600 hover:text-white'
                        : 'bg-muted border-border text-foreground hover:bg-background hover:text-foreground'
                    }`}
                  >
                    <span>{th.label}</span>
                    {floorTheme === th.id && <Check className="w-4 h-4" />}
                  </Button>
                ))}
              </div>
            </div>

            {/* Room Dimensions */}
            <div className="space-y-3 pt-2">
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-black">
                  <span>Room Width (Feet)</span>
                  <span className="font-mono text-sky-600 dark:text-sky-400">{floorDimensions.width} ft ({floorDimensions.width}' × {floorDimensions.depth}')</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max="120"
                  step="2"
                  value={floorDimensions.width}
                  onChange={(e) => setFloorDimensions((prev) => ({ ...prev, width: Number(e.target.value) }))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs font-black">
                  <span>Room Depth (Feet)</span>
                  <span className="font-mono text-sky-600 dark:text-sky-400">{floorDimensions.depth} ft</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max="100"
                  step="2"
                  value={floorDimensions.depth}
                  onChange={(e) => setFloorDimensions((prev) => ({ ...prev, depth: Number(e.target.value) }))}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>
            </div>

            <Button
              type="button"
              variant="default"
              onClick={() => setShowRoomSettings(false)}
              className="w-full h-12 uppercase tracking-wider"
            >
              Apply Environment Settings
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default TablesView;
