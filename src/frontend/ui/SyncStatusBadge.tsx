import { CloudCheck, CloudOff } from 'lucide-react';

interface SyncStatusBadgeProps {
  status?: 'pending' | 'synced';
  compact?: boolean;
}

export function SyncStatusBadge({ status = 'synced', compact = false }: SyncStatusBadgeProps) {
  if (status === 'pending') {
    return (
      <span
        data-sync-status="pending"
        title="Laporan tersimpan di perangkat dan akan diunggah otomatis saat sinyal kembali normal"
        className={`inline-flex items-center gap-1 rounded-md border font-semibold whitespace-nowrap shrink-0 bg-[#FDF5E6] text-[#8A5311] border-[#EED29F] dark:bg-[#271F12] dark:text-[#F0C67F] dark:border-[#4A3A20] ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
      >
        <CloudOff className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        <span>Belum Terupload</span>
      </span>
    );
  }

  return (
    <span
      data-sync-status="synced"
      title="Laporan sudah terunggah ke database"
      className={`inline-flex items-center gap-1 rounded-md border font-semibold whitespace-nowrap shrink-0 bg-[#E9F6F0] text-[#115E46] border-[#B6DFCD] dark:bg-[#122921] dark:text-[#8CD9BC] dark:border-[#224A3B] ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <CloudCheck className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>Terupload</span>
    </span>
  );
}
