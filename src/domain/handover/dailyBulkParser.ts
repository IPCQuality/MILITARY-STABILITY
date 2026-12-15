import {
  AST_MACHINES,
  APK_MACHINES,
  APLS_MACHINES,
  CATEGORIES,
  MACHINE_OPTIONS,
  OTHER_MACHINES,
  SHIFTS,
  type ActivityStage,
  type CategoryType,
  type HandoverFormInput,
  type HandoverReport,
  type MilitaryStatus,
  type ShiftType,
  type StabilityPhase,
  type StabilityStatus,
} from '../../shared/types/handover';
import {
  buildMilitaryAutoInfo,
  buildStabilityAutoInfo,
  dedupeInfoAndFollowUp,
  getCaseWorkflowContext,
  getOperationalDateString,
  validateHandoverInput,
} from './handoverLogic';

export type BulkAmbiguityCode =
  | 'UNKNOWN_MACHINE'
  | 'STAGE_UNCERTAIN'
  | 'MISSING_PALLET'
  | 'MISSING_LEAK_BOXES'
  | 'DUPLICATE_SLOT'
  | 'SOP_COMPLETION_CONFLICT';

export type BulkConflictMode = 'replace_slots' | 'replace_date' | 'append';

export interface BulkAmbiguity {
  code: BulkAmbiguityCode;
  severity: 'hard' | 'confirm';
  message: string;
}

export interface ParsedBulkItem {
  localId: string;
  included: boolean;
  input: HandoverFormInput;
  sourceSnippet: string;
  machineKnown: boolean;
  ambiguities: BulkAmbiguity[];
  resolvedConfirmCodes: BulkAmbiguityCode[];
}

export interface MachineShiftCoverage {
  category: CategoryType;
  machine: string;
  presentShifts: ShiftType[];
  missingShifts: ShiftType[];
  confirmedIncomplete: boolean;
}

export interface ParsedBulkResult {
  detectedDate: string | null;
  items: ParsedBulkItem[];
  unrecognizedLines: string[];
  machineCoverages: MachineShiftCoverage[];
}

export interface BulkBatchUpdateOp {
  reportId: string;
  existingReport: HandoverReport;
  input: HandoverFormInput;
}

export interface BulkBatchPlan {
  conflictMode: BulkConflictMode;
  updates: BulkBatchUpdateOp[];
  creates: HandoverFormInput[];
  deletes: HandoverReport[];
  matchingExistingCount: number;
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  januari: 1,
  january: 1,
  jan: 1,
  februari: 2,
  february: 2,
  feb: 2,
  pebruari: 2,
  maret: 3,
  march: 3,
  mar: 3,
  mrt: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  june: 6,
  jun: 6,
  juli: 7,
  july: 7,
  jul: 7,
  agustus: 8,
  august: 8,
  agu: 8,
  agt: 8,
  agst: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  october: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nov: 11,
  nopember: 11,
  nop: 11,
  desember: 12,
  december: 12,
  des: 12,
  dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return (
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  );
}

export function parseIndonesianDateFromText(text: string): string | null {
  const lines = text.split(/\r?\n/).slice(0, 12);
  const sample = lines.join('\n');

  const monthRegex = new RegExp(
    `(?:(?:senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu)\\s*,?\\s*)?(\\d{1,2})\\s+([a-zA-Z]+)\\s+(\\d{4})`,
    'i'
  );
  const mMatch = sample.match(monthRegex);
  if (mMatch) {
    const day = parseInt(mMatch[1], 10);
    const monthKey = mMatch[2].toLowerCase();
    const year = parseInt(mMatch[3], 10);
    const month = MONTH_NAME_TO_NUM[monthKey];
    if (month && isValidYmd(year, month, day)) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  const isoMatch = sample.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (isValidYmd(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const slashMatch = sample.match(/\b(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})\b/);
  if (slashMatch) {
    const d = parseInt(slashMatch[1], 10);
    const m = parseInt(slashMatch[2], 10);
    const y = parseInt(slashMatch[3], 10);
    if (isValidYmd(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const compactDdmmyyyy = sample.match(/\b(\d{2})(\d{2})(20\d{2})\b/);
  if (compactDdmmyyyy) {
    const d = parseInt(compactDdmmyyyy[1], 10);
    const m = parseInt(compactDdmmyyyy[2], 10);
    const y = parseInt(compactDdmmyyyy[3], 10);
    if (isValidYmd(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return null;
}

type DetectedSection = CategoryType | '__NOTE__' | null;

function detectSectionHeader(line: string): DetectedSection {
  const cleaned = line
    .replace(/[*_`~✅❌✔️☑️]/g, '')
    .trim()
    .replace(/[:\-]+$/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');

  if (!cleaned) return null;
  if (/^(?:NOTE|NOTES|CATATAN|NB|KETERANGAN\s+TAMBAHAN)(?:\s*[:\-].*)?$/i.test(cleaned)) {
    return '__NOTE__';
  }
  if (/^(?:OVER\s*HAUL|OVERHOUL|MESIN\s+OVER\s*HAUL|OH)$/i.test(cleaned)) {
    return 'OVERHAUL';
  }
  if (
    /^(?:STABILL?IT[YI]|STABILITAS|HIGH\s+STABILL?ITY|STAB)\s+TINGGI$/i.test(cleaned) ||
    /^HIGH\s+STABILL?ITY$/i.test(cleaned)
  ) {
    return 'STABILITY TINGGI';
  }
  if (
    /^(?:CASE\s+)?(?:PERBAIKAN\s+PART|PART|TROUBLESHOOT(?:ING)?|PERBAIKAN)$/i.test(cleaned)
  ) {
    return 'CASE PERBAIKAN PART';
  }
  if (
    /^(?:COM+IS+IONING|TRIAL|CHANGE\s*OVER|C\/O)(?:\s*[/,&-]\s*(?:COM+IS+IONING|TRIAL|CHANGE\s*OVER|C\/O|CO))*$/i.test(
      cleaned
    )
  ) {
    return 'COMMISSIONING / TRIAL / CHANGE OVER';
  }
  return null;
}

function stripListPrefix(line: string): string {
  return line
    .trim()
    .replace(/^(?:[-•*]|\u2022)\s+/, '')
    .replace(/^\d+\s*[,.)]+\s*/, '')
    .replace(/^(?:[-•*]|\u2022)\s+/, '')
    .trim();
}

export interface NormalizedMachineResult {
  machine: string;
  matchedStandard: boolean;
  contextNote: string;
  trailingText: string;
}

export function normalizeMachineName(rawText: string): NormalizedMachineResult | null {
  let stripped = stripListPrefix(rawText);
  if (!stripped) return null;

  stripped = stripped.replace(/^(?:mesin|mc|machine)\s+/i, '').trim();

  // AST / AST4S: contoh "AST4S 50 16L", "AST 4S 50 16L", "AST 37 12L", "AST4S 23-12L (28,33%)", "ast 45 16L ..."
  const astMatch = stripped.match(
    /^(AST(?:\s*4S)?)\s*[-]?\s*(\d+)\s*[-,\s]\s*(\d+\s*L)\b(.*)$/i
  );
  if (astMatch) {
    const num = astMatch[2];
    const lane = astMatch[3].replace(/\s+/g, '').toUpperCase();
    const candidateStandard = `AST ${num}-${lane}`;
    const foundStandard = AST_MACHINES.find(
      (m) => m.toUpperCase() === candidateStandard.toUpperCase()
    );
    const machine = foundStandard ?? candidateStandard;
    let rest = astMatch[4].trim();
    let contextNote = '';
    const parenMatch = rest.match(/^\(([^)]+)\)\s*(.*)$/);
    if (parenMatch) {
      contextNote = parenMatch[1].trim();
      rest = parenMatch[2].trim();
    }
    return {
      machine,
      matchedStandard: Boolean(foundStandard),
      contextNote,
      trailingText: rest,
    };
  }

  // AST tanpa awalan: contoh "54-16l" / "54 16l" jika cocok dengan daftar standar AST_MACHINES
  const bareAstMatch = stripped.match(/^(\d{1,3})\s*[-,\s]\s*(12|16)\s*L\b(.*)$/i);
  if (bareAstMatch) {
    const num = bareAstMatch[1];
    const lane = `${bareAstMatch[2]}L`;
    const candidateStandard = `AST ${num}-${lane}`;
    const foundStandard = AST_MACHINES.find(
      (m) => m.toUpperCase() === candidateStandard.toUpperCase()
    );
    if (foundStandard) {
      let rest = bareAstMatch[3].trim();
      let contextNote = '';
      const parenMatch = rest.match(/^\(([^)]+)\)\s*(.*)$/);
      if (parenMatch) {
        contextNote = parenMatch[1].trim();
        rest = parenMatch[2].trim();
      }
      return {
        machine: foundStandard,
        matchedStandard: true,
        contextNote,
        trailingText: rest,
      };
    }
  }

  // APK: contoh "APK 19", "APK-19", "APK19"
  const apkMatch = stripped.match(/^(APK)\s*[-\s]?\s*(\d+)\b(.*)$/i);
  if (apkMatch) {
    const candidate = `APK ${apkMatch[2]}`;
    const found = APK_MACHINES.find((m) => m.toUpperCase() === candidate.toUpperCase());
    let rest = apkMatch[3].trim();
    let contextNote = '';
    const parenMatch = rest.match(/^\(([^)]+)\)\s*(.*)$/);
    if (parenMatch) {
      contextNote = parenMatch[1].trim();
      rest = parenMatch[2].trim();
    }
    return {
      machine: found ?? candidate,
      matchedStandard: Boolean(found),
      contextNote,
      trailingText: rest,
    };
  }

  // APLS: contoh "APLS 45-8L", "APLS 45 8L", "APLS-45-8L"
  const aplsMatch = stripped.match(
    /^(APLS)\s*[-]?\s*(\d+)\s*[-,\s]\s*(\d+\s*L)\b(.*)$/i
  );
  if (aplsMatch) {
    const num = aplsMatch[2];
    const lane = aplsMatch[3].replace(/\s+/g, '').toUpperCase();
    const candidateStandard = `APLS ${num}-${lane}`;
    const foundStandard = APLS_MACHINES.find(
      (m) => m.toUpperCase() === candidateStandard.toUpperCase()
    );
    const machine = foundStandard ?? candidateStandard;
    let rest = aplsMatch[4].trim();
    let contextNote = '';
    const parenMatch = rest.match(/^\(([^)]+)\)\s*(.*)$/);
    if (parenMatch) {
      contextNote = parenMatch[1].trim();
      rest = parenMatch[2].trim();
    }
    return {
      machine,
      matchedStandard: Boolean(foundStandard),
      contextNote,
      trailingText: rest,
    };
  }

  // OTHER_MACHINES: C1, C2, K1..K9, M2, M3, X2, X3
  const otherPattern = new RegExp(
    `^(${OTHER_MACHINES.join('|')})\\b(.*)$`,
    'i'
  );
  const otherMatch = stripped.match(otherPattern);
  if (otherMatch) {
    const upper = otherMatch[1].toUpperCase();
    const found = OTHER_MACHINES.find((m) => m === upper);
    let rest = otherMatch[2].trim();
    let contextNote = '';
    const parenMatch = rest.match(/^\(([^)]+)\)\s*(.*)$/);
    if (parenMatch) {
      contextNote = parenMatch[1].trim();
      rest = parenMatch[2].trim();
    }
    return {
      machine: found ?? upper,
      matchedStandard: Boolean(found),
      contextNote,
      trailingText: rest,
    };
  }

  return null;
}

function parseShiftLine(
  line: string
): { shift: ShiftType; inlineContent: string } | null {
  const cleaned = line.trim();
  const wordMatch = cleaned.match(
    /^\*{0,2}\s*(?:shift|shif|shft)\s*(1|2|3|III|II|I)\s*:?\s*\*{0,2}\s*:?\s*(.*)$/i
  );
  if (wordMatch) {
    const token = wordMatch[1].toUpperCase();
    const shift: ShiftType =
      token === '1' || token === 'I'
        ? 'Shift 1'
        : token === '2' || token === 'II'
          ? 'Shift 2'
          : 'Shift 3';
    const inlineContent = wordMatch[2].replace(/^[:\-]\s*/, '').trim();
    return { shift, inlineContent };
  }

  // Singkatan S1 / S2 / S3 di awal baris (mis: "S1: Mesin off", "*S2* hasil mil ok")
  const shortMatch = cleaned.match(
    /^\*{0,2}\s*s\s*([123])(?:\s*:\s*\*{0,2}|\*{1,2}\s*:?|\s+[:\-]|\s*$)(.*)$/i
  );
  if (shortMatch) {
    const shiftNum = shortMatch[1];
    const shift: ShiftType =
      shiftNum === '1' ? 'Shift 1' : shiftNum === '2' ? 'Shift 2' : 'Shift 3';
    const inlineContent = shortMatch[2].replace(/^[:\-]\s*/, '').trim();
    return { shift, inlineContent };
  }

  return null;
}

function cleanBulletPrefix(text: string): string {
  return text
    .trim()
    .replace(/^[-•*\u2022]+\s*/, '')
    .trim();
}

function extractTimeString(text: string): string | null {
  const jamMatch = text.match(
    /(?:jam|pukul|pkl|start|mulai)?\s*\b([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)\b/i
  );
  if (jamMatch) {
    return `${jamMatch[1].padStart(2, '0')}:${jamMatch[2]}`;
  }
  const spaceTimeMatch = text.match(/\b([01]?\d|2[0-3])\s+([0-5]\d)\b/);
  if (spaceTimeMatch && /\b(jam|stability|stabil|stab|mulai|start|pukul|pkl)\b/i.test(text)) {
    return `${spaceTimeMatch[1].padStart(2, '0')}:${spaceTimeMatch[2]}`;
  }
  const hourOnlyMatch = text.match(/\b(?:jam|pukul|pkl|start|mulai)\s*([01]?\d|2[0-3])\b(?:\s*wib)?/i);
  if (hourOnlyMatch) {
    const h = parseInt(hourOnlyMatch[1], 10);
    if (h >= 0 && h <= 23) {
      return `${String(h).padStart(2, '0')}:00`;
    }
  }
  return null;
}

function normalizeLeakSideToken(token: string): string {
  const compact = token.replace(/\./g, '').toUpperCase();
  if (compact === 'PH' || compact === 'PV' || compact === 'EC') {
    return compact;
  }
  return '';
}

export function extractLeakLines(text: string): string {
  const clean = text
    .replace(/[✅❌✔️☑️✖️❎]/g, ' ')
    .replace(/\bP\.H\b/gi, 'PH')
    .replace(/\bP\.V\b/gi, 'PV')
    .replace(/\bE\.C\b/gi, 'EC')
    .trim();
  const upper = clean.toUpperCase();

  const sideGlobalMatch = upper.match(/\b(PH|PV|EC)\b/);
  const sideLabel = sideGlobalMatch ? normalizeLeakSideToken(sideGlobalMatch[1]) : '';

  // Pola multipasangan seperti "PH L3N6 ... & PH L4N8 ..." atau "L3 N6" / "L3 nozel 6"
  const explicitPairs: string[] = [];
  const pairRegex = /\b(?:(PH|PV|EC)\s*)?(?:(?:L(?:INE)?\s*)?(\d+)\s*(?:N(?:OZ+L?E?|OZEL|OSEL)?)\s*(\d+))\b/gi;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(clean)) !== null) {
    const localSide = m[1] ? normalizeLeakSideToken(m[1]) : sideLabel;
    const ln = `L${m[2]}N${m[3]}`;
    explicitPairs.push(localSide ? `${localSide} ${ln}` : ln);
  }
  if (explicitPairs.length > 0) {
    return Array.from(new Set(explicitPairs)).join(' & ');
  }

  // Pola multipasangan sisi berbeda seperti "PH L4 & EC L6" / "line 4 (PH) dan line 6 (EC)"
  const multiSideLinePairs: string[] = [];
  const sideBeforeLineRegex = /\b(PH|PV|EC)\s*(?:LINES?|L)\s*(\d+)\b/gi;
  let msMatch: RegExpExecArray | null;
  while ((msMatch = sideBeforeLineRegex.exec(clean)) !== null) {
    multiSideLinePairs.push(`${msMatch[1].toUpperCase()} L${msMatch[2]}`);
  }
  const lineBeforeSideRegex = /\b(?:LINES?|L)\s*(\d+)\s*\(?(PH|PV|EC)\)?\b/gi;
  while ((msMatch = lineBeforeSideRegex.exec(clean)) !== null) {
    multiSideLinePairs.push(`${msMatch[2].toUpperCase()} L${msMatch[1]}`);
  }
  if (multiSideLinePairs.length > 1) {
    return Array.from(new Set(multiSideLinePairs)).join(' & ');
  }

  // Pola "semua line" / "all line"
  if (/\b(?:semua|all)\s+lines?\b/i.test(clean)) {
    return sideLabel ? `${sideLabel} Semua Line` : 'Semua Line';
  }

  // Pola "line 1 dan 5 (ph)" / "line 6 (PH)" / "l3,4,5,6,11,12 pH" / "line 1-3"
  const lineRangeMatch = clean.match(/\b(?:lines?|l)\s*(\d+)\s*[-–]\s*(\d+)\b/i);
  if (lineRangeMatch) {
    const rangeLabel = `L${lineRangeMatch[1]}-L${lineRangeMatch[2]}`;
    return sideLabel ? `${sideLabel} ${rangeLabel}` : rangeLabel;
  }

  const lineListMatch = clean.match(
    /\b(?:lines?|l)\s*([0-9]+(?:\s*(?:,|&|dan)\s*[0-9]+)*)/i
  );
  if (lineListMatch) {
    const rawNums = lineListMatch[1]
      .split(/\s*(?:,|&|dan)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawNums.length > 0) {
      const formattedNums =
        rawNums.length === 1
          ? `L${rawNums[0]}`
          : rawNums.map((n) => `L${n}`).join(', ');
      return sideLabel ? `${sideLabel} ${formattedNums}` : formattedNums;
    }
  }

  return '';
}

function extractLeakBoxCount(text: string): number | undefined {
  const regex = /\b(\d+)\s*(?:\([^)]*\)\s*)?(?:box|boks|bx|dus|krt|karton|pack)\b/gi;
  let total = 0;
  let found = false;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const val = parseInt(m[1], 10);
    if (Number.isInteger(val) && val >= 0 && val <= 500) {
      total += val;
      found = true;
    }
  }
  if (!found || total > 500) return undefined;
  return total;
}

const FOLLOWUP_SPLIT_REGEX =
  /^(.*?)(?:[,;.\-–]*\s*)?\b(lanjut(?:kan)?|dilanjut(?:kan)?|next|rencana|plan|follow\s*up|fu|tinggal|besok|shift\s+berikutnya|akan)\b(.*)$/i;

function extractFollowUpParts(text: string): {
  mainText: string;
  followUpText: string;
} {
  const match = text.match(FOLLOWUP_SPLIT_REGEX);
  if (!match) {
    return { mainText: text.trim(), followUpText: '' };
  }

  const before = match[1].trim().replace(/[,;.\-–]+$/, '').trim();
  const keywordRaw = match[2].trim();
  const after = match[3].replace(/^[:\-–\s]+/, '').replace(/[.,;]+$/, '').trim();

  if (!after) {
    return { mainText: text.trim(), followUpText: '' };
  }

  const normalizedKeyword = /^(lanjut(?:kan)?|dilanjut(?:kan)?)$/i.test(keywordRaw)
    ? 'Lanjut'
    : /^(follow\s*up|fu)$/i.test(keywordRaw)
      ? 'Follow up'
      : capitalizeSentence(keywordRaw);

  return {
    mainText: before,
    followUpText: `${normalizedKeyword} ${after}`.trim(),
  };
}

function extractFollowUpText(text: string): string {
  return extractFollowUpParts(text).followUpText;
}

function extractPalletLocationFromText(text: string): string {
  const match = text.match(
    /(?:\bpal+et\s*(?:di|lokasi|area|rak|line|:|=)?|\b(?:rak|staging|lokasi\s+pal+et)\s*(?:di|:|=)?)\s*([a-z0-9][a-z0-9\-_/]*)\b/i
  );
  if (match) {
    const candidate = match[1].trim();
    if (
      candidate &&
      !/^(?:mill?itary|mil|militari|stabill?ity|ok|oke|nihil|aman|bocor|lanjut|std|siap|ready|di|mesin)$/i.test(
        candidate
      )
    ) {
      return candidate.toUpperCase();
    }
  }
  return '-';
}

function capitalizeSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function splitCombinedShiftClauses(line: string): string[] {
  const cleaned = cleanBulletPrefix(line);
  if (!cleaned) return [];

  // Contoh: "Hasil military oke, lanjut stability jam 00:30" / "millitary OK, Stability 4 jam Gagal."
  const milAndStabMatch = cleaned.match(
    /^(.*?\b(?:mill?itar(?:y|i)?|mil)\b[^,.\n]*?)[,;]\s*((?:(?:lanjut|next|dilanjut)\s+)?(?:(?:uji|tes|test)\s+)?(?:stabill?ity|stabilitas|stabilty|stab|stb)\b.+)$/i
  );
  if (milAndStabMatch) {
    return [milAndStabMatch[1].trim(), milAndStabMatch[2].trim()];
  }

  // Contoh: "press 10T OK, ambil millitary" / "press 10T ok, millitary OK."
  const repairAndMilMatch = cleaned.match(
    /^(.+?)[,;]\s*((?:(?:sudah|sdh|lanjut|next)\s+)?(?:(?:ambil|siap|bongkar|tampung|sampling)\s+(?:pal+et\s+)?|(?:hasil|uji|tes|test|cek)\s+)?\b(?:mill?itar(?:y|i)?|mil)\b.*)$/i
  );
  if (repairAndMilMatch && REPAIR_ACTION_OR_PART_REGEX.test(repairAndMilMatch[1])) {
    return [repairAndMilMatch[1].trim(), repairAndMilMatch[2].trim()];
  }

  return [cleaned];
}

const REPAIR_ACTION_OR_PART_REGEX =
  /\b(perbaikan|perbaiki|repair|fix|press|pres|setting|seting|set|adjust|stel|kalibrasi|ganti|replace|tukar|cleaning|clean|cuci|bersihkan|bersihin|flushing|bongkar|pasang|inspeksi|commissioning|commisioning|comisioning|change\s*over|c\/o|reduce\s*pitch|kencangkan|kencengin|ratakan|poles|grinding|luruskan|las|welding|sambung|potong|maintenance|servis|service|nozzle|nozle|nozel|nosel|naple|niple|nipple|heater|thermocouple|tc|sealing|seal|jaw|pisau|cutter|knife|folding|forming|valve|selang|hose|sensor|photocell|bearing|belt|conveyor|chain|gear|motor|pneumatic|cylinder|silinder|solenoid|pump|pompa|pipa|o-?ring|packing|gasket|cam|spring|baut|roller|guide|hopper|auger|filling|chute|coder|cutting)\b/i;

const LEAK_SYNONYM_REGEX =
  /\b(bocor|bocoran|rembes|leaking|leak|gagal|reject|ng|fail|not\s*ok|nok|trouble|problem)\b|❌|✖️|❎/i;

const OK_SYNONYM_REGEX =
  /\b(ok|oke|okay|nihil|lolos|lulus|pass|good|bagus|aman|clear|nol|no\s*leak|tdk\s*bocor|tidak\s*bocor|tak\s*bocor|normal|std\s*ok|stabil)\b|✅|✔️|☑️/i;

function classifySingleLineToDraft(params: {
  rawLine: string;
  category: CategoryType;
  machine: string;
  machineKnown: boolean;
  reportDate: string;
  shift: ShiftType;
  runningMilitaryRound: number;
  hasRepairStartedInMachine: boolean;
  machineContextNote: string;
}): {
  input: HandoverFormInput;
  ambiguities: BulkAmbiguity[];
  nextMilitaryRound: number;
  startedRepairNow: boolean;
} {
  const {
    rawLine,
    category,
    machine,
    machineKnown,
    reportDate,
    shift,
    runningMilitaryRound,
    hasRepairStartedInMachine,
    machineContextNote,
  } = params;

  const trimmed = cleanBulletPrefix(rawLine);
  const lower = trimmed.toLowerCase();
  const isOverhaul = category === 'OVERHAUL';
  const ambiguities: BulkAmbiguity[] = [];

  if (!machineKnown) {
    ambiguities.push({
      code: 'UNKNOWN_MACHINE',
      severity: 'confirm',
      message: `Kode mesin "${machine}" tidak ada di daftar standar — periksa atau pilih ulang mesin.`,
    });
  }

  // 1. Deteksi status OFF / OH / Belum ada perbaikan / Menunggu part / Idle
  const isOffOrOh =
    /^(?:mesin\s+)?(?:off|mati|stop|idle|stand\s*by|istirahat|libur|kosong|no\s*run)\b/i.test(
      lower
    ) ||
    /^oh\b/i.test(lower) ||
    /\b(?:belum|blm)\s+(?:ada\s+)?(?:perbaikan|diperbaiki|jalan|operasi|running|start|disentuh)\b/i.test(
      lower
    ) ||
    /\b(?:tidak|tdk|gak|nggak)\s+(?:jalan|operasi|running|beroperasi)\b/i.test(lower) ||
    /^(?:me)?nunggu\s+(?:perbaikan|part|spare\s*part|material|teknisi|mekanik)\b/i.test(
      lower
    );

  if (isOffOrOh) {
    const infoBase = /^(?:mesin\s+)?off$/i.test(lower)
      ? 'Mesin off'
      : capitalizeSentence(trimmed);
    const infoWithCtx =
      machineContextNote && !infoBase.includes(machineContextNote)
        ? `${infoBase} (${machineContextNote})`
        : infoBase;
    const rawFollowUp = /\b(?:belum|blm)\s+(?:ada\s+)?(?:perbaikan|diperbaiki|disentuh)\b/i.test(
      lower
    ) || /^(?:me)?nunggu\s+perbaikan\b/i.test(lower)
      ? 'Menunggu perbaikan'
      : /^(?:me)?nunggu\s+(?:part|spare\s*part|material)\b/i.test(lower)
        ? 'Menunggu kedatangan part'
        : extractFollowUpText(trimmed);

    const { information, followUp } = dedupeInfoAndFollowUp(infoWithCtx, rawFollowUp);

    return {
      input: {
        reportDate,
        shift,
        category,
        machine,
        information,
        followUp,
        palletLocation: '',
        isCompleted: false,
        isRepairStart: false,
        activityStage: 'OH',
      },
      ambiguities,
      nextMilitaryRound: runningMilitaryRound,
      startedRepairNow: false,
    };
  }

  // 2. Deteksi "ambil pallet military" / "sampling military" / "tunggu hasil military" (PENDING)
  const isTakePalletMilitary =
    /\b(?:ambil|siap|bongkar|tampung|sampling)\s+(?:pal+et|sample|sampel)?\s*(?:mill?(?:itary|itari)?)\b/i.test(
      lower
    ) ||
    /\b(?:sudah|sdh)\s+ambil\s+pal+et\b/i.test(lower) ||
    /\b(?:pal+et|sample|sampel)\s+mill?(?:itary|itari)?\s+(?:siap|ready)\b/i.test(lower) ||
    /\b(?:tunggu|menunggu|antri)\s+(?:hasil\s+|uji\s+)?mill?(?:itary|itari)?\b/i.test(
      lower
    );

  if (
    isTakePalletMilitary &&
    !/hasil\s+mill?(?:itary|itari)?/i.test(lower) &&
    !(/\bmill?(?:itary|itari)?\b/i.test(lower) &&
      (LEAK_SYNONYM_REGEX.test(trimmed) || OK_SYNONYM_REGEX.test(trimmed)))
  ) {
    const round = runningMilitaryRound;
    const rawFollowUp = extractFollowUpText(trimmed) || 'Lanjut uji Military';
    const rawInfo = `${buildMilitaryAutoInfo(round, 'PENDING', '')} (${trimmed})`;
    const { information, followUp } = dedupeInfoAndFollowUp(rawInfo, rawFollowUp);

    return {
      input: {
        reportDate,
        shift,
        category,
        machine,
        information,
        followUp,
        palletLocation: extractPalletLocationFromText(trimmed),
        isCompleted: false,
        isRepairStart: !hasRepairStartedInMachine,
        activityStage: 'MILITARY',
        militaryRound: round,
        militaryStatus: 'PENDING',
      },
      ambiguities,
      nextMilitaryRound: round, // Uji round ini dilanjutkan di shift berikutnya
      startedRepairNow: true,
    };
  }

  // Pisahkan bagian sebelum "lanjut ..." / "next ..." agar kalimat seperti
  // "perbaikan press 10T ok lanjut bongkar military" tidak salah dianggap Military OK.
  const followUpParts = extractFollowUpParts(trimmed);
  const mainActionLower = (followUpParts.mainText || trimmed).toLowerCase();
  const isPrimaryRepairAction =
    REPAIR_ACTION_OR_PART_REGEX.test(mainActionLower) &&
    !/\b(hasil\s+mill?(?:itary|itari)?|mil\s+std|uji\s+mill?(?:itary|itari)?|tes\s+mill?(?:itary|itari)?|test\s+mill?(?:itary|itari)?|cek\s+mill?(?:itary|itari)?|uji\s+stabill?ity|uji\s+stabilitas)\b/i.test(
      mainActionLower
    );

  // 3. Deteksi Uji Military (OK atau Bocor)
  const mentionsMilitaryInMain = /\b(mill?itar(?:y|i)|mil)\b/i.test(mainActionLower);
  const mentionsMilitary =
    !isPrimaryRepairAction &&
    (mentionsMilitaryInMain || /\b(mill?itar(?:y|i)|mil)\b/i.test(lower));
  const mentionsStability =
    !isPrimaryRepairAction &&
    /\b(stabill?ity|stabilitas|stabilty|stab|stb|inkubasi)\b/i.test(lower);

  if (mentionsMilitary && !mentionsStability) {
    let round = runningMilitaryRound;
    const explicitRoundMatch = lower.match(/\bke[-\s]*(\d+)\b|#(\d+)\b/i);
    if (/\bpertama\b|\b1st\b|\bawal\b/i.test(lower)) {
      round = 1;
    } else if (/\bkedua\b|\b2nd\b/i.test(lower)) {
      round = Math.max(2, runningMilitaryRound);
    } else if (/\bketiga\b|\b3rd\b/i.test(lower)) {
      round = Math.max(3, runningMilitaryRound);
    } else if (/\bkeempat\b|\b4th\b/i.test(lower)) {
      round = Math.max(4, runningMilitaryRound);
    } else if (explicitRoundMatch) {
      const parsedRound = parseInt(explicitRoundMatch[1] || explicitRoundMatch[2], 10);
      if (parsedRound >= 1 && parsedRound <= 50) {
        round = parsedRound;
      }
    }

    const isPendingExplicit =
      /\b(?:belum|blm)\s+(?:uji|diuji|test|tes|keluar|ada\s+hasil)\b/i.test(lower);
    const isLeak = !isPendingExplicit && LEAK_SYNONYM_REGEX.test(trimmed);
    const isOk = !isPendingExplicit && !isLeak && OK_SYNONYM_REGEX.test(trimmed);

    const status: MilitaryStatus = isLeak ? 'LEAK' : isOk ? 'OK' : 'PENDING';
    const leakBoxes = isLeak ? extractLeakBoxCount(trimmed) : undefined;
    const leakLine = isLeak ? extractLeakLines(trimmed) : '';
    const rawFollowUp =
      followUpParts.followUpText ||
      (status === 'OK'
        ? 'Lanjut uji Stability'
        : status === 'LEAK'
          ? 'Perbaikan ulang'
          : 'Lanjut uji Military');

    if (status === 'LEAK' && (!leakBoxes || leakBoxes < 1)) {
      ambiguities.push({
        code: 'MISSING_LEAK_BOXES',
        severity: 'hard',
        message: 'Military bocor membutuhkan jumlah box bocor (1–500).',
      });
    }

    const rawInfo =
      status === 'LEAK'
        ? `${buildMilitaryAutoInfo(round, 'LEAK', leakLine || trimmed)}${
            leakBoxes ? ` (${leakBoxes} box)` : ''
          }`
        : buildMilitaryAutoInfo(round, status, leakLine);
    const { information, followUp } = dedupeInfoAndFollowUp(rawInfo, rawFollowUp);

    return {
      input: {
        reportDate,
        shift,
        category,
        machine,
        information,
        followUp,
        palletLocation: extractPalletLocationFromText(trimmed),
        isCompleted: false,
        isRepairStart: !hasRepairStartedInMachine,
        activityStage: 'MILITARY',
        militaryRound: round,
        militaryStatus: status,
        militaryLeakBoxes: status === 'LEAK' ? leakBoxes : undefined,
        leakLine: status === 'LEAK' && leakLine ? leakLine : undefined,
      },
      ambiguities,
      nextMilitaryRound: status === 'PENDING' ? round : round + 1,
      startedRepairNow: true,
    };
  }

  // 4. Deteksi Uji Stability
  if (mentionsStability) {
    const hasCombined4And8 =
      /\b4\s*(?:&|dan|,|\+|\/)\s*8\s*(?:jam|j|h|hr)\b/i.test(lower);
    const has4h =
      hasCombined4And8 || /\b4\s*(?:jam|j|h|hr)\b|\b4(?:jam|j|h)\b/i.test(lower);
    const has8h =
      hasCombined4And8 || /\b8\s*(?:jam|j|h|hr)\b|\b8(?:jam|j|h)\b/i.test(lower);
    const phase: StabilityPhase = !isOverhaul
      ? '8_HOURS'
      : has4h && has8h
        ? '4_AND_8_HOURS'
        : has4h
          ? '4_HOURS'
          : '8_HOURS';

    const isPendingExplicit =
      /\b(?:belum|blm)\s+(?:uji|diuji|test|tes|keluar|selesai)\b/i.test(lower);
    const isLeak = !isPendingExplicit && LEAK_SYNONYM_REGEX.test(trimmed);
    const isOk =
      !isPendingExplicit &&
      !isLeak &&
      (OK_SYNONYM_REGEX.test(trimmed) || /\b(closed|selesai|siap\s+produksi)\b/i.test(trimmed));
    const timeStr = extractTimeString(trimmed);

    const status: StabilityStatus = isLeak ? 'LEAK' : isOk ? 'OK' : 'PENDING';

    const leakLine = isLeak ? extractLeakLines(trimmed) : '';
    const leakBoxes = isLeak ? extractLeakBoxCount(trimmed) : undefined;
    const canComplete = status === 'OK' && (!isOverhaul || phase !== '4_HOURS');

    let rawInfo = buildStabilityAutoInfo(
      phase,
      status,
      leakBoxes && leakLine
        ? `${leakLine} (${leakBoxes} box)`
        : leakLine || trimmed
    );
    if (status === 'PENDING' && timeStr) {
      rawInfo = `Uji Stability ${phase === '4_HOURS' ? '4 Jam' : phase === '4_AND_8_HOURS' ? '4 & 8 Jam' : '8 Jam'}: Mulai jam ${timeStr} (belum diuji).`;
    }

    const rawFollowUp =
      followUpParts.followUpText ||
      (status === 'OK'
        ? canComplete
          ? 'Mesin siap produksi'
          : 'Lanjut uji Stability 8 Jam'
        : status === 'LEAK'
          ? 'Perbaikan ulang'
          : timeStr
            ? `Pantau hasil Stability jam ${timeStr}`
            : 'Pantau hasil Stability');
    const { information, followUp } = dedupeInfoAndFollowUp(rawInfo, rawFollowUp);

    return {
      input: {
        reportDate,
        shift,
        category,
        machine,
        information,
        followUp,
        palletLocation: extractPalletLocationFromText(trimmed),
        isCompleted: canComplete,
        isRepairStart: !hasRepairStartedInMachine,
        activityStage: 'STABILITY',
        stabilityPhase: phase,
        stabilityStatus: status,
        militaryLeakBoxes: status === 'LEAK' ? leakBoxes : undefined,
        leakLine:
          status === 'LEAK'
            ? leakBoxes && leakLine
              ? `${leakLine} (${leakBoxes} box)`
              : leakLine || undefined
            : undefined,
      },
      ambiguities,
      nextMilitaryRound: runningMilitaryRound,
      startedRepairNow: true,
    };
  }

  // 5. Perbaikan / Trial / Setting / Case Part
  const mentionsClosed = /\b(closed|selesai|clear|siap\s+produksi|ready\s+produksi)\b/i.test(
    trimmed
  );
  const canFinishAsRepair = category !== 'OVERHAUL';
  const isCompleted = mentionsClosed && canFinishAsRepair;

  const cleanMainInfo =
    followUpParts.mainText && followUpParts.followUpText
      ? followUpParts.mainText
      : trimmed;
  const rawInfoText =
    machineContextNote && !cleanMainInfo.includes(machineContextNote)
      ? `(${machineContextNote}) ${capitalizeSentence(cleanMainInfo)}`
      : capitalizeSentence(cleanMainInfo);

  const rawFollowUp =
    followUpParts.followUpText ||
    (isCompleted ? 'Selesai / Closed' : 'Lanjut pantau / uji berikutnya');

  const { information, followUp } = dedupeInfoAndFollowUp(rawInfoText, rawFollowUp);

  // Deteksi kasus REPAIR yang perlu diperiksa / dikonfirmasi Admin di kolom "Perlu Konfirmasi":
  const hasExplicitRepairAction = REPAIR_ACTION_OR_PART_REGEX.test(lower);
  const hasLeakWord = LEAK_SYNONYM_REGEX.test(lower);

  if (hasLeakWord && !hasExplicitRepairAction) {
    ambiguities.push({
      code: 'STAGE_UNCERTAIN',
      severity: 'confirm',
      message:
        'Catatan menyebut kebocoran/kendala tanpa aksi perbaikan atau kata "Military/Stability" — pastikan tahap (Perbaikan vs Military/Stability) sudah sesuai.',
    });
  } else if (isOverhaul && mentionsClosed) {
    ambiguities.push({
      code: 'STAGE_UNCERTAIN',
      severity: 'confirm',
      message:
        'Kategori Overhaul menyebut "selesai/closed" tanpa uji Military/Stability 8 Jam — periksa tahap kerja sebelum rilis.',
    });
  } else if (
    !hasExplicitRepairAction &&
    (trimmed.split(/\s+/).length <= 2 ||
      /^(?:cek|check|periksa|trial|coba|run|running|ok|oke|aman|clear|hold|pending|masih\s+sama|belum\s+normal|lanjut(?:\s+\w+)?|selesai|closed)$/i.test(
        lower
      ))
  ) {
    ambiguities.push({
      code: 'STAGE_UNCERTAIN',
      severity: 'confirm',
      message:
        'Keterangan perbaikan masih singkat atau umum — konfirmasi detail perbaikan dan tahap pekerjaannya.',
    });
  } else if (
    /\b(mill?itar(?:y|i)|mil|stabill?ity|stabilitas|stab|stb)\b/i.test(mainActionLower)
  ) {
    ambiguities.push({
      code: 'STAGE_UNCERTAIN',
      severity: 'confirm',
      message:
        'Kalimat menyebut "Military/Stability" bersama perbaikan — konfirmasi apakah tahap pekerjaan sudah tepat.',
    });
  }

  return {
    input: {
      reportDate,
      shift,
      category,
      machine,
      information,
      followUp,
      palletLocation: '',
      isCompleted,
      isRepairStart: !hasRepairStartedInMachine,
      activityStage: 'REPAIR',
    },
    ambiguities,
    nextMilitaryRound: runningMilitaryRound,
    startedRepairNow: true,
  };
}

export function buildBulkSlotKey(
  item: Pick<HandoverFormInput, 'reportDate' | 'shift' | 'category' | 'machine'>
): string {
  return `${item.reportDate}::${item.shift}::${item.category}::${(item.machine ?? '').trim().toUpperCase()}`;
}

export function planBulkBatchOperations(params: {
  inputs: HandoverFormInput[];
  existingReports: HandoverReport[];
  conflictMode?: BulkConflictMode;
  targetDate?: string;
}): BulkBatchPlan {
  const {
    inputs,
    existingReports,
    conflictMode = 'replace_slots',
    targetDate,
  } = params;

  if (conflictMode === 'append') {
    const slotKeys = new Set(inputs.map(buildBulkSlotKey));
    const matchingExistingCount = existingReports.filter((r) =>
      slotKeys.has(buildBulkSlotKey(r))
    ).length;
    return {
      conflictMode,
      updates: [],
      creates: [...inputs],
      deletes: [],
      matchingExistingCount,
    };
  }

  const existingBySlot = new Map<string, HandoverReport[]>();
  const sortedExisting = [...existingReports].sort((a, b) => {
    const timeDiff =
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  for (const rep of sortedExisting) {
    const key = buildBulkSlotKey(rep);
    const arr = existingBySlot.get(key) ?? [];
    arr.push(rep);
    existingBySlot.set(key, arr);
  }

  const inputsBySlot = new Map<string, { idx: number; input: HandoverFormInput }[]>();
  inputs.forEach((input, idx) => {
    const key = buildBulkSlotKey(input);
    const arr = inputsBySlot.get(key) ?? [];
    arr.push({ idx, input });
    inputsBySlot.set(key, arr);
  });

  const updates: BulkBatchUpdateOp[] = [];
  const creates: HandoverFormInput[] = [];
  const matchedExistingIds = new Set<string>();
  const deletes: HandoverReport[] = [];

  for (const [slotKey, slotInputs] of inputsBySlot.entries()) {
    const existingList = existingBySlot.get(slotKey) ?? [];
    slotInputs.forEach(({ input }, pos) => {
      const targetExisting = existingList[pos];
      if (targetExisting) {
        matchedExistingIds.add(targetExisting.id);
        updates.push({
          reportId: targetExisting.id,
          existingReport: targetExisting,
          input,
        });
      } else {
        creates.push(input);
      }
    });

    if (conflictMode === 'replace_slots' && existingList.length > slotInputs.length) {
      for (let i = slotInputs.length; i < existingList.length; i += 1) {
        deletes.push(existingList[i]);
      }
    }
  }

  if (conflictMode === 'replace_date') {
    const targetDates = new Set(
      inputs.map((i) => i.reportDate).filter(Boolean)
    );
    if (targetDate) {
      targetDates.add(targetDate);
    }
    for (const rep of sortedExisting) {
      if (targetDates.has(rep.reportDate) && !matchedExistingIds.has(rep.id)) {
        deletes.push(rep);
      }
    }
  }

  return {
    conflictMode,
    updates,
    creates,
    deletes,
    matchingExistingCount: updates.length + deletes.length,
  };
}

export function getItemUnresolvedAmbiguities(
  item: ParsedBulkItem,
  existingReports: HandoverReport[] = [],
  conflictMode: BulkConflictMode = 'replace_slots'
): BulkAmbiguity[] {
  const result: BulkAmbiguity[] = [];
  const validation = validateHandoverInput(item.input, { requireVariant: false });

  // Hard checks sinkron dengan SOP & Firestore rules
  if (validation.errors.palletLocation) {
    result.push({
      code: 'MISSING_PALLET',
      severity: 'hard',
      message: validation.errors.palletLocation,
    });
  }
  if (validation.errors.militaryLeakBoxes) {
    result.push({
      code: 'MISSING_LEAK_BOXES',
      severity: 'hard',
      message: validation.errors.militaryLeakBoxes,
    });
  }
  if (validation.errors.isCompleted) {
    result.push({
      code: 'SOP_COMPLETION_CONFLICT',
      severity: 'hard',
      message: validation.errors.isCompleted,
    });
  }

  // Soft confirmation ambiguities (bisa dikonfirmasi atau diperbaiki)
  for (const amb of item.ambiguities) {
    if (
      amb.code === 'MISSING_PALLET' ||
      amb.code === 'MISSING_LEAK_BOXES' ||
      amb.code === 'SOP_COMPLETION_CONFLICT'
    ) {
      continue;
    }
    if (amb.code === 'UNKNOWN_MACHINE') {
      const upper = (item.input.machine ?? '').trim().toUpperCase();
      const nowKnown = MACHINE_OPTIONS.some((m) => m.toUpperCase() === upper);
      if (nowKnown) continue;
    }
    if (!item.resolvedConfirmCodes.includes(amb.code)) {
      result.push(amb);
    }
  }

  // Pada mode append ("Tambah Baru Saja"), tandai jika ada duplikat slot di database
  const normMachine = (item.input.machine ?? '').trim().toUpperCase();
  if (conflictMode === 'append' && normMachine && item.input.reportDate) {
    const duplicateExists = existingReports.some(
      (r) =>
        r.reportDate === item.input.reportDate &&
        r.shift === item.input.shift &&
        r.category === item.input.category &&
        (r.machine ?? '').trim().toUpperCase() === normMachine
    );
    if (duplicateExists && !item.resolvedConfirmCodes.includes('DUPLICATE_SLOT')) {
      result.push({
        code: 'DUPLICATE_SLOT',
        severity: 'confirm',
        message: `Sudah ada laporan untuk ${item.input.machine} (${item.input.shift}, ${item.input.reportDate}) di sistem. Konfirmasi jika tetap ingin menambah.`,
      });
    }
  }

  return result;
}

export function computeMachineCoverages(
  items: ParsedBulkItem[],
  previousConfirmedKeys: Set<string> = new Set()
): MachineShiftCoverage[] {
  const byMachine = new Map<
    string,
    {
      category: CategoryType;
      machine: string;
      shifts: Set<ShiftType>;
    }
  >();

  for (const item of items) {
    if (!item.included) continue;
    const machine = (item.input.machine ?? '').trim();
    if (!machine) continue;
    const key = `${item.input.category}::${machine.toUpperCase()}`;
    let entry = byMachine.get(key);
    if (!entry) {
      entry = {
        category: item.input.category,
        machine,
        shifts: new Set<ShiftType>(),
      };
      byMachine.set(key, entry);
    }
    entry.shifts.add(item.input.shift);
  }

  const list: MachineShiftCoverage[] = [];
  for (const [key, entry] of byMachine.entries()) {
    const presentShifts = SHIFTS.filter((s) => entry.shifts.has(s));
    const missingShifts = SHIFTS.filter((s) => !entry.shifts.has(s));
    list.push({
      category: entry.category,
      machine: entry.machine,
      presentShifts,
      missingShifts,
      confirmedIncomplete:
        missingShifts.length === 0 || previousConfirmedKeys.has(key),
    });
  }
  return list;
}

export interface BulkReleaseReadiness {
  ready: boolean;
  includedCount: number;
  unresolvedItemCount: number;
  validationErrorCount: number;
  unconfirmedIncompleteMachines: MachineShiftCoverage[];
  reasons: string[];
}

export function evaluateBulkReleaseReadiness(params: {
  items: ParsedBulkItem[];
  coverages: MachineShiftCoverage[];
  existingReports?: HandoverReport[];
  conflictMode?: BulkConflictMode;
  unrecognizedLines?: string[];
  unrecognizedConfirmed?: boolean;
}): BulkReleaseReadiness {
  const {
    items,
    coverages,
    existingReports = [],
    conflictMode = 'replace_slots',
    unrecognizedLines = [],
    unrecognizedConfirmed = false,
  } = params;

  const includedItems = items.filter((i) => i.included);
  const reasons: string[] = [];

  if (includedItems.length === 0) {
    reasons.push('Minimal harus ada 1 laporan yang dicentang untuk dirilis.');
  }

  let unresolvedItemCount = 0;
  let validationErrorCount = 0;

  for (const item of includedItems) {
    const val = validateHandoverInput(item.input, { requireVariant: false });
    if (!val.valid) {
      validationErrorCount += 1;
    }
    const unresolved = getItemUnresolvedAmbiguities(
      item,
      existingReports,
      conflictMode
    );
    if (unresolved.length > 0) {
      unresolvedItemCount += 1;
    }
  }

  if (validationErrorCount > 0) {
    reasons.push(
      `${validationErrorCount} baris laporan masih memiliki data wajib yang belum lengkap/valid.`
    );
  }
  if (unresolvedItemCount > 0) {
    reasons.push(
      `${unresolvedItemCount} baris masih ditandai perlu diperiksa atau dikonfirmasi.`
    );
  }

  const unconfirmedIncompleteMachines = coverages.filter(
    (c) => c.missingShifts.length > 0 && !c.confirmedIncomplete
  );
  if (unconfirmedIncompleteMachines.length > 0) {
    reasons.push(
      `${unconfirmedIncompleteMachines.length} mesin belum lengkap Shift 1, Shift 2, dan Shift 3 (lengkapi atau konfirmasi).`
    );
  }

  if (unrecognizedLines.length > 0 && !unrecognizedConfirmed) {
    reasons.push(
      `Ada ${unrecognizedLines.length} baris teks yang belum dikenali sistem — cek atau konfirmasi di bawah.`
    );
  }

  return {
    ready:
      includedItems.length > 0 &&
      validationErrorCount === 0 &&
      unresolvedItemCount === 0 &&
      unconfirmedIncompleteMachines.length === 0 &&
      (unrecognizedLines.length === 0 || unrecognizedConfirmed),
    includedCount: includedItems.length,
    unresolvedItemCount,
    validationErrorCount,
    unconfirmedIncompleteMachines,
    reasons,
  };
}

export function parseDailyBulkReport(
  rawText: string,
  existingReports: HandoverReport[] = [],
  fallbackDate: string = getOperationalDateString()
): ParsedBulkResult {
  const detectedDate = parseIndonesianDateFromText(rawText);
  const reportDate = detectedDate ?? fallbackDate;

  const lines = rawText.split(/\r?\n/);
  const items: ParsedBulkItem[] = [];
  const unrecognizedLines: string[] = [];

  interface MachineParserState {
    machine: string;
    matchedStandard: boolean;
    contextNote: string;
    runningMilitaryRound: number;
    hasRepairStarted: boolean;
  }

  let currentSection: DetectedSection = null;
  let currentMachine: MachineParserState | null = null;
  let currentShift: ShiftType | null = null;
  let pendingShiftLines: string[] = [];
  let itemSeq = 0;

  const nextId = () => {
    itemSeq += 1;
    return `bulk-${itemSeq}`;
  };

  function flushShiftBuffer() {
    if (!currentMachine || !currentShift || currentSection === null || currentSection === '__NOTE__') {
      pendingShiftLines = [];
      return;
    }

    const category = currentSection;
    const nonEmptyLines = pendingShiftLines
      .map((l) => l.trim())
      .filter((l) => l && l !== '-');

    if (nonEmptyLines.length === 0) {
      pendingShiftLines = [];
      return;
    }

    // Gabungkan sub-klausa jika ada pola "Hasil military oke, lanjut stability jam 00:30"
    const expandedLines: string[] = [];
    for (const line of nonEmptyLines) {
      for (const clause of splitCombinedShiftClauses(line)) {
        expandedLines.push(clause);
      }
    }

    // Jika beberapa baris dalam satu shift semuanya merupakan detail REPAIR (bukan military/stability/off),
    // gabungkan jadi satu laporan shift agar tidak memecah satu catatan perbaikan biasa!
    const allPlainRepair =
      expandedLines.length > 1 &&
      expandedLines.every(
        (l) =>
          !/\b(mill?itar(?:y|i)|mil|stabill?ity|stabilitas|stabilty|stab|stb|inkubasi|ambil\s+pal+et)\b/i.test(
            l
          ) &&
          !/^(?:mesin\s+)?(?:off|mati|stop|idle|stand\s*by)\b|^oh\b|(?:belum|blm)\s+(?:ada\s+)?(?:perbaikan|diperbaiki)/i.test(
            cleanBulletPrefix(l).toLowerCase()
          )
      );

    const linesToProcess = allPlainRepair
      ? [expandedLines.map(cleanBulletPrefix).join('; ')]
      : expandedLines;

    for (const clause of linesToProcess) {
      const classified = classifySingleLineToDraft({
        rawLine: clause,
        category,
        machine: currentMachine.machine,
        machineKnown: currentMachine.matchedStandard,
        reportDate,
        shift: currentShift,
        runningMilitaryRound: currentMachine.runningMilitaryRound,
        hasRepairStartedInMachine: currentMachine.hasRepairStarted,
        machineContextNote: currentMachine.contextNote,
      });

      currentMachine.runningMilitaryRound = classified.nextMilitaryRound;
      if (classified.startedRepairNow) {
        currentMachine.hasRepairStarted = true;
      }

      items.push({
        localId: nextId(),
        included: true,
        input: classified.input,
        sourceSnippet: `${currentShift}: ${clause}`,
        machineKnown: currentMachine.matchedStandard,
        ambiguities: classified.ambiguities,
        resolvedConfirmCodes: [],
      });
    }

    pendingShiftLines = [];
  }

  function startNewMachine(
    category: CategoryType,
    parsed: NormalizedMachineResult
  ): MachineParserState {
    const existingCtx = getCaseWorkflowContext(
      existingReports,
      category,
      parsed.machine
    );
    const nextMachine: MachineParserState = {
      machine: parsed.machine,
      matchedStandard: parsed.matchedStandard,
      contextNote: parsed.contextNote,
      runningMilitaryRound: existingCtx.suggestedMilitaryRound || 1,
      hasRepairStarted: existingCtx.hasStartedRepair,
    };
    currentMachine = nextMachine;
    currentShift = null;
    pendingShiftLines = [];
    return nextMachine;
  }

  let dateSkipped = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Abaikan judul global di paling atas
    if (
      /^(?:LAPORAN\s+|REKAP\s+)?MILITARY\s*(?:&|DAN|AND)?\s*STABILL?ITY$/i.test(trimmed) ||
      /^(?:SHIFT\s+HANDOVER|HANDOVER\s+SHIFT)$/i.test(trimmed)
    ) {
      continue;
    }

    // Abaikan baris tanggal di bagian atas
    if (
      !dateSkipped &&
      currentSection === null &&
      parseIndonesianDateFromText(trimmed) !== null
    ) {
      dateSkipped = true;
      continue;
    }

    // 1. Cek apakah baris ini header kategori / Note
    const detectedSection = detectSectionHeader(trimmed);
    if (detectedSection) {
      flushShiftBuffer();
      currentSection = detectedSection;
      currentMachine = null;
      currentShift = null;
      continue;
    }

    // Abaikan tanda kosong '-' tepat di bawah kategori
    if (trimmed === '-' || /^nihil$/i.test(trimmed)) {
      continue;
    }

    // 2. Abaikan seluruh baris di bawah bagian Note: (tidak perlu diinputkan ke laporan)
    if (currentSection === '__NOTE__') {
      continue;
    }

    // Cek format "Shift 1 : 54-16l" (Shift terlebih dahulu lalu nama mesin di baris yang sama)
    const shiftHeaderMatch = parseShiftLine(trimmed);
    const shiftInlineMachine = shiftHeaderMatch?.inlineContent
      ? normalizeMachineName(shiftHeaderMatch.inlineContent)
      : null;

    if (
      shiftHeaderMatch &&
      shiftInlineMachine &&
      shiftInlineMachine.matchedStandard
    ) {
      flushShiftBuffer();
      if (currentSection === null) {
        currentSection = 'OVERHAUL';
      }
      if (
        currentMachine === null ||
        currentMachine.machine.toUpperCase() !== shiftInlineMachine.machine.toUpperCase()
      ) {
        currentMachine = startNewMachine(currentSection, shiftInlineMachine);
      }
      currentShift = shiftHeaderMatch.shift;
      if (shiftInlineMachine.trailingText && !/^\(/.test(shiftInlineMachine.trailingText)) {
        pendingShiftLines.push(shiftInlineMachine.trailingText);
      }
      continue;
    }

    // 3. Jika berada di salah satu 4 kategori utama
    if (currentSection !== null) {
      // Cek baris Shift
      if (shiftHeaderMatch && currentMachine) {
        flushShiftBuffer();
        currentShift = shiftHeaderMatch.shift;
        if (shiftHeaderMatch.inlineContent) {
          pendingShiftLines.push(shiftHeaderMatch.inlineContent);
        }
        continue;
      }

      // Cek baris Mesin baru (hanya jika bukan di dalam isi shift atau memang diawali kode mesin / nomor urut)
      const looksLikeShiftDetailBullet =
        currentShift !== null &&
        /^[-•*]\s*(?!\d+[.,)]*\s*(?:AST|APK|APLS|C\d|K\d|M\d|X\d))/i.test(trimmed) &&
        !/^(?:[-•*]\s*)?\d+\s*[,.)]*\s*(?:AST|APK|APLS)\b/i.test(trimmed);

      if (!looksLikeShiftDetailBullet) {
        const machineMatch = normalizeMachineName(trimmed);
        if (machineMatch) {
          flushShiftBuffer();
          startNewMachine(currentSection, machineMatch);
          if (machineMatch.trailingText && !/^\(/.test(machineMatch.trailingText)) {
            const inlineShift = parseShiftLine(machineMatch.trailingText);
            if (inlineShift) {
              currentShift = inlineShift.shift;
              if (inlineShift.inlineContent) {
                pendingShiftLines.push(inlineShift.inlineContent);
              }
            }
          }
          continue;
        }
      }

      // Baris isi di bawah Shift aktif
      if (currentMachine && currentShift) {
        pendingShiftLines.push(trimmed);
        continue;
      }
    }

    unrecognizedLines.push(trimmed);
  }

  flushShiftBuffer();

  const machineCoverages = computeMachineCoverages(items);

  return {
    detectedDate,
    items,
    unrecognizedLines,
    machineCoverages,
  };
}

export function buildMissingShiftBulkItem(params: {
  localId: string;
  reportDate: string;
  category: CategoryType;
  machine: string;
  shift: ShiftType;
  presetType: 'OFF' | 'NO_REPAIR' | 'CONTINUE';
}): ParsedBulkItem {
  const { localId, reportDate, category, machine, shift, presetType } = params;
  const rawInfo =
    presetType === 'OFF'
      ? 'Mesin off'
      : presetType === 'NO_REPAIR'
        ? 'Belum ada perbaikan'
        : 'Melanjutkan progress shift sebelumnya';
  const rawFollowUp =
    presetType === 'OFF'
      ? ''
      : presetType === 'NO_REPAIR'
        ? 'Menunggu perbaikan'
        : 'Lanjut pantau shift berikutnya';
  const { information, followUp } = dedupeInfoAndFollowUp(rawInfo, rawFollowUp);
  const activityStage: ActivityStage = presetType === 'CONTINUE' ? 'REPAIR' : 'OH';

  return {
    localId,
    included: true,
    input: {
      reportDate,
      shift,
      category,
      machine,
      information,
      followUp,
      palletLocation: '',
      isCompleted: false,
      isRepairStart: presetType === 'CONTINUE',
      activityStage,
    },
    sourceSnippet: `Ditambahkan manual untuk melengkapi ${shift}`,
    machineKnown: MACHINE_OPTIONS.some(
      (m) => m.toUpperCase() === machine.trim().toUpperCase()
    ),
    ambiguities: [],
    resolvedConfirmCodes: [],
  };
}

export function sanitizeBulkInputsBeforeSubmit(
  inputs: HandoverFormInput[]
): HandoverFormInput[] {
  return inputs.map((input) => {
    const { information, followUp } = dedupeInfoAndFollowUp(
      input.information,
      input.followUp
    );
    return {
      ...input,
      information,
      followUp,
    };
  });
}
