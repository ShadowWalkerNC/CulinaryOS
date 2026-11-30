// ============================================================
// CulinaryOS — Digital Menu Board Android TV View
// High-Contrast Category Layouts, Prices, Descriptions & Realtime Sold-Out Sync
// ============================================================

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DisplayClient } from '@culinaryos/display';
import type { DisplayRemoteCommand } from '@culinaryos/shared';
import { MenuBoard } from '../components/MenuBoard';

export const DigitalMenuView: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<any>({
    categories: [],
    specialItem: null,
    updatedAt: null,
  });

  const [online, setOnline] = useState<boolean>(true);
  const client = useMemo(() => new DisplayClient(), []);

  const loadData = useCallback(async () => {
    try {
      const res = await client.fetchProjection('guest', 'menu', 'culinaryos');
      setData(res);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, [client]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 15000);
    return () => clearInterval(interval);
  }, [loadData]);

  // Handle remote view switching
  const handleRemoteCommand = useCallback(
    (cmd: DisplayRemoteCommand) => {
      if (cmd.type === 'navigate' && cmd.mode) {
        if (cmd.mode === 'kitchen') navigate('/kitchen');
        else if (cmd.mode === 'manager') navigate('/manager');
        else if (cmd.mode === 'staff') navigate('/staff');
        else if (cmd.mode === 'pickup') navigate('/pickup');
        else if (cmd.mode === 'marketing') navigate('/promo');
      } else if (cmd.type === 'refresh') {
        window.location.reload();
      }
    },
    [navigate]
  );

  useEffect(() => {
    client.startHeartbeatLoop(15000, handleRemoteCommand);
    return () => client.stopHeartbeatLoop();
  }, [client, handleRemoteCommand]);

  return (
    <MenuBoard
      categories={data.categories || []}
      specialItem={data.specialItem || null}
      updatedAt={data.updatedAt || null}
      online={online}
    />
  );
};
