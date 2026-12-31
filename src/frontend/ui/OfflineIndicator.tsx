import { useEffect, useState } from 'react';
import { CloudUpload, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  subscribeOfflineSync,
  type OfflineSyncSnapshot,
} from '../../backend/services';

interface OfflineIndicatorProps {
  userId?: string | null;
  onRetrySync?: () => void;
}

export function OfflineIndicator({ userId, onRetrySync }: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();
  const [syncState, setSyncState] = useState<OfflineSyncSnapshot>({
    pendingCount: 0,
    syncing: false,
    lastError: null,
  });

  useEffect(() => {
    return subscribeOfflineSync(setSyncState, userId);
  }, [userId]);

  if (isOnline && syncState.pendingCount === 0 && !syncState.syncing) {
    return null;
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-4 bottom-20 md:bottom-5 z-50 flex justify-center pointer-events-none"
      >
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-[#9A5B13] dark:bg-[#7A480E] px-3.5 py-2 text-xs font-semibold text-white shadow-lg border border-[#D49746]/30 max-w-full">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {syncState.pendingCount > 0
              ? `Mode Offline · ${syncState.pendingCount} belum terupload`
              : 'Mode Offline — Laporan disimpan lokal.'}
          </span>
        </div>
      </div>
    );
  }

  if (syncState.syncing) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-4 bottom-20 md:bottom-5 z-50 flex justify-center pointer-events-none"
      >
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white shadow-lg max-w-full">
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
          <span className="truncate">
            Mengunggah {syncState.pendingCount} laporan...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-x-4 bottom-20 md:bottom-5 z-50 flex justify-center pointer-events-none">
      <button
        type="button"
        onClick={onRetrySync}
        className="pointer-events-auto flex items-center gap-2 rounded-xl bg-[#9A5B13] hover:bg-[#824B0F] px-3.5 py-2 text-xs font-semibold text-white shadow-lg border border-[#D49746]/30 transition-colors max-w-full"
      >
        <CloudUpload className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">
          {syncState.pendingCount} belum terupload · Ketuk untuk upload
        </span>
      </button>
    </div>
  );
}
