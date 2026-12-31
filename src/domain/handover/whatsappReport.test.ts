import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandoverReport } from '../../shared/types/handover';
import {
  buildDashboardWhatsAppReport,
  buildWhatsAppShareUrl,
  canForwardToWhatsApp,
  formatIndonesianFullDateFromIso,
} from './whatsappReport';

function makeReport(overrides: Partial<HandoverReport> = {}): HandoverReport {
  return {
    id: 'rep-1',
    reportDate: '2026-12-31',
    shift: 'Shift 1',
    category: 'OVERHAUL',
    machine: 'AST 55-16L',
    information: 'Perbaikan seal jaw',
    followUp: '',
    palletLocation: '',
    isCompleted: false,
    createdBy: 'u1',
    createdByName: 'Pengawas A',
    updatedBy: 'u1',
    updatedByName: 'Pengawas A',
    createdAt: '2026-12-31T01:00:00.000Z',
    updatedAt: '2026-12-31T01:00:00.000Z',
    ...overrides,
  };
}

test('canForwardToWhatsApp menolak role tamu dan akun belum disetujui', () => {
  assert.equal(canForwardToWhatsApp(null), false);
  assert.equal(canForwardToWhatsApp({ role: 'tamu', approvalStatus: 'approved' }), false);
  assert.equal(canForwardToWhatsApp({ role: 'pengawas', approvalStatus: 'pending' }), false);
  assert.equal(canForwardToWhatsApp({ role: 'pengawas', approvalStatus: 'approved' }), true);
  assert.equal(canForwardToWhatsApp({ role: 'supervisor', approvalStatus: 'approved' }), true);
  assert.equal(canForwardToWhatsApp({ role: 'admin', approvalStatus: 'approved' }), true);
});

test('formatIndonesianFullDateFromIso memformat tanggal operasional ke format Hari, DD Bulan YYYY', () => {
  assert.equal(
    formatIndonesianFullDateFromIso('2026-12-31'),
    'Kamis, 31 Desember 2026'
  );
  assert.equal(
    formatIndonesianFullDateFromIso('2026-12-30'),
    'Rabu, 30 Desember 2026'
  );
});

test('buildDashboardWhatsAppReport menggabungkan Case Perbaikan Part & Trial/CO serta hanya menampilkan Varian/Lokasi Palet yang terisi', () => {
  const now = new Date(2026, 11, 31, 10, 0, 0); // 31 Des 2026, 10:00 lokal

  const reports: HandoverReport[] = [
    makeReport({
      id: 'oh-1',
      category: 'OVERHAUL',
      machine: 'AST 55-16L',
      shift: 'Shift 1',
      activityStage: 'REPAIR',
      information: 'Press 10 turunan ok, belum ambil military',
      variant: 'SCJ 450ML LEMON',
      palletLocation: 'Zona B-04',
    }),
    makeReport({
      id: 'oh-2',
      category: 'OVERHAUL',
      machine: 'AST 39-12L',
      shift: 'Shift 1',
      activityStage: 'OH',
      information: 'OH',
    }),
    makeReport({
      id: 'st-1',
      category: 'STABILITY TINGGI',
      machine: 'AST 50-16L',
      shift: 'Shift 3',
      activityStage: 'MILITARY',
      militaryRound: 1,
      militaryStatus: 'LEAK',
      militaryLeakBoxes: 4,
      leakLine: 'L8N16, L8N15',
      routineStabilityPercent: 8.42,
      information: 'Akhir shift press 10T OK',
      followUp: 'Lanjut uji ulang',
      variant: 'WIPES 50S',
    }),
    makeReport({
      id: 'case-1',
      category: 'CASE PERBAIKAN PART',
      machine: 'AST 51-16L',
      shift: 'Shift 1',
      activityStage: 'STABILITY',
      stabilityPhase: '8_HOURS',
      stabilityStatus: 'OK',
      isCompleted: true,
      information: 'Stability 8 jam aman',
      palletLocation: 'Rak C-12',
    }),
    makeReport({
      id: 'trial-1',
      category: 'COMMISSIONING / TRIAL / CHANGE OVER',
      machine: 'AST 22-16L',
      shift: 'Shift 2',
      activityStage: 'MILITARY',
      militaryRound: 1,
      militaryStatus: 'OK',
      information: 'Trial Reduce Pitch OK',
      variant: 'POUCH 800ML',
      palletLocation: 'Palet 9',
    }),
    makeReport({
      id: 'trial-2',
      category: 'COMMISSIONING / TRIAL / CHANGE OVER',
      machine: 'AST 22-16L',
      shift: 'Shift 2',
      activityStage: 'STABILITY',
      stabilityPhase: '8_HOURS',
      stabilityStatus: 'PENDING',
      information: 'Lanjut stability 8 jam (04:30)',
    }),
  ];

  const text = buildDashboardWhatsAppReport({
    reports,
    now,
    note: 'Pantau terus line bocor AST 50-16L',
  });

  // Header & tanggal
  assert.ok(text.includes('*MILITARY & STABILITY*'));
  assert.ok(text.includes('Kamis, 31 Desember 2026'));

  // Overhaul: keduanya terisi pakai baris baru (bukan |); yang kosong sama sekali tidak ditampilkan
  assert.ok(text.includes('📌 *OVERHAUL*'));
  assert.ok(text.includes('*1. AST 55-16L*'));
  assert.ok(
    text.includes(
      '*1. AST 55-16L*\nVarian: SCJ 450ML LEMON\nLokasi Palet: Zona B-04\n• *Shift 1:*\n  🔧 Perbaikan / Setting\n  Press 10 turunan ok, belum ambil military'
    )
  );
  assert.equal(text.includes(' | '), false);
  assert.equal(text.includes(' · '), false);
  assert.equal(text.includes('Line: '), false);
  assert.equal(text.includes('Ket: '), false);
  assert.ok(text.includes('*2. AST 39-12L* — OH'));
  assert.equal(text.includes('Varian: -'), false);
  assert.equal(text.includes('Lokasi Palet: -'), false);

  // Stability Tinggi hanya tampilkan Varian saat Lokasi Palet kosong, dan detail turun ke bawah
  assert.ok(text.includes('📈 *STABILITY TINGGI*'));
  assert.ok(
    text.includes(
      '*1. AST 50-16L (8,42%)*\nVarian: WIPES 50S\n• *Shift 3:*\n  ❌ Military #1 bocor 4 box\n  L8N16, L8N15\n  Akhir shift press 10T OK\n  Tindak lanjut: Lanjut uji ulang'
    )
  );

  // Gabungan Case Perbaikan Part + Commissioning / Trial / Change Over
  assert.ok(text.includes('🛠️ *CASE PERBAIKAN PART / TRIAL / CHANGE OVER*'));
  assert.ok(!text.includes('COMMISSIONING / TRIAL / CHANGE OVER'));
  assert.ok(text.includes('*1. AST 51-16L*\nLokasi Palet: Rak C-12\n• *Shift 1:*\n  ✅ Stability 8 Jam OK\n  Stability 8 jam aman'));
  assert.ok(text.includes('*2. AST 22-16L*\nVarian: POUCH 800ML\nLokasi Palet: Palet 9'));
  // Shift dengan >1 laporan memakai strip (-) dan detail vertikal agar rapi
  assert.ok(
    text.includes(
      '• *Shift 2:*\n  - ✅ Military #1 OK\n    Trial Reduce Pitch OK\n  - ⏳ Stability 8 Jam proses\n    Lanjut stability 8 jam (04:30)'
    )
  );

  // Note
  assert.ok(text.includes('📝 *Note:*\nPantau terus line bocor AST 50-16L'));

  // Share URL valid
  const url = buildWhatsAppShareUrl(text);
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.ok(decodeURIComponent(url.split('?text=')[1]).includes('*MILITARY & STABILITY*'));
});

test('buildDashboardWhatsAppReport menerima groupedCases yang sudah dihitung ulang tanpa perubahan hasil', async () => {
  const { groupActiveDashboardCases } = await import('./handoverLogic');
  const now = new Date(2026, 11, 31, 10, 0, 0);
  const reports: HandoverReport[] = [
    makeReport({
      id: 'rep-pregrouped',
      category: 'OVERHAUL',
      machine: 'AST 55-16L',
      shift: 'Shift 1',
      information: 'Press 10T OK',
    }),
  ];
  const groupedCases = groupActiveDashboardCases(reports, now, null);
  assert.equal(
    buildDashboardWhatsAppReport({ groupedCases, now, note: 'Cek ulang' }),
    buildDashboardWhatsAppReport({ reports, now, note: 'Cek ulang' })
  );
});
