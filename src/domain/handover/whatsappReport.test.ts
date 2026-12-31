import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandoverReport } from '../../shared/types/handover';
import {
  buildDashboardWhatsAppReport,
  buildWhatsAppShareUrl,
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

test('buildDashboardWhatsAppReport menggabungkan Case Perbaikan Part & Trial/CO serta menampilkan Varian & Lokasi Palet (default -)', () => {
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
  ];

  const text = buildDashboardWhatsAppReport({
    reports,
    now,
    note: 'Pantau terus line bocor AST 50-16L',
  });

  // Header & tanggal
  assert.ok(text.includes('*MILITARY & STABILITY*'));
  assert.ok(text.includes('Kamis, 31 Desember 2026'));

  // Overhaul
  assert.ok(text.includes('📌 *OVERHAUL*'));
  assert.ok(text.includes('*1. AST 55-16L*'));
  assert.ok(text.includes('Varian: SCJ 450ML LEMON | Lokasi Palet: Zona B-04'));
  // Pure OH tetap menampilkan Varian & Lokasi Palet sebagai - bila kosong
  assert.ok(text.includes('*2. AST 39-12L* — OH'));
  assert.ok(text.includes('Varian: - | Lokasi Palet: -'));

  // Stability Tinggi menampilkan % dan field kosong sebagai -
  assert.ok(text.includes('📈 *STABILITY TINGGI*'));
  assert.ok(text.includes('*1. AST 50-16L (8,42%)*'));
  assert.ok(text.includes('Varian: WIPES 50S | Lokasi Palet: -'));
  assert.ok(text.includes('❌ Military #1 bocor 4 box'));
  assert.ok(text.includes('Line: L8N16, L8N15'));
  assert.ok(text.includes('→ Lanjut uji ulang'));

  // Gabungan Case Perbaikan Part + Commissioning / Trial / Change Over
  assert.ok(text.includes('🛠️ *CASE PERBAIKAN PART / TRIAL / CHANGE OVER*'));
  assert.ok(!text.includes('COMMISSIONING / TRIAL / CHANGE OVER'));
  assert.ok(text.includes('*1. AST 51-16L*'));
  assert.ok(text.includes('Varian: - | Lokasi Palet: Rak C-12'));
  assert.ok(text.includes('*2. AST 22-16L*'));
  assert.ok(text.includes('Varian: POUCH 800ML | Lokasi Palet: Palet 9'));

  // Note
  assert.ok(text.includes('📝 *Note:* Pantau terus line bocor AST 50-16L'));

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
