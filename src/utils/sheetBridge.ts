import {
  DrugClassTag,
  FormularyColumnMapping,
  FormularyReference,
  JiaDraftRule,
  KnownErrorAttribute,
  KnownErrorColumnMapping,
  KnownErrorRule,
  LoggedMedicationError,
  ReviewedException,
  ScreeningOutcomeType,
  SheetConnectionConfig,
} from '../types';
import {
  canonicalizeDoseUnit,
  detectFormGroup,
  extractUnitStrengthMg,
  normalizeDrugName,
} from './screeningEngine';

const STORAGE_KEY = 'medscreen_sheet_connection_v2';
const LEGACY_STORAGE_KEY = 'medscreen_sheet_connection_v1';

// Set VITE_SHEET_WEBAPP_URL in Vercel / .env to lock the permanent Apps Script /exec URL for all users
export const LOCKED_WEB_APP_URL: string = (
  (import.meta as any).env?.VITE_SHEET_WEBAPP_URL || ''
).trim();

export const LOCKED_SHEET_URL: string = (
  (import.meta as any).env?.VITE_GOOGLE_SHEET_URL || ''
).trim();

export const EMPTY_FORMULARY_MAPPING: FormularyColumnMapping = {
  drugName: '',
  brandName: '',
  formulation: '',
  minDose: '',
  maxDose: '',
  maxDailyDose: '',
  doseUnit: '',
  doseType: '',
  allowedFrequencies: '',
  maxDurationDays: '',
  category: '',
  indication: '',
  commonDose: '',
  notes: '',
};

export const EMPTY_ERRORS_MAPPING: KnownErrorColumnMapping = {
  flagType: '',
  drugKeyword: '',
  attribute: '',
  wrongValue: '',
  correctValue: '',
  jenisKesalahan: '',
  notes: '',
};

export const DEFAULT_SHEET_CONFIG: SheetConnectionConfig = {
  sheetUrl: LOCKED_SHEET_URL,
  webAppUrl: LOCKED_WEB_APP_URL,
  databaseTabName: 'hctm formulary',
  errorsTabName: 'common errors',
  screeningRulesTabName: 'screening rules',
  loggedErrorsTabName: 'medication errors',
  exceptionsTabName: 'Reviewed Exceptions',
  autoSyncOnLoad: true,
  formularyMapping: { ...EMPTY_FORMULARY_MAPPING },
  errorsMapping: { ...EMPTY_ERRORS_MAPPING },
};

export function loadSheetConfig(): SheetConnectionConfig {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return DEFAULT_SHEET_CONFIG;
    const parsed = JSON.parse(raw);

    const migratedDbTab =
      !parsed.databaseTabName || parsed.databaseTabName === 'database'
        ? 'hctm formulary'
        : parsed.databaseTabName;
    const migratedErrTab =
      !parsed.errorsTabName || parsed.errorsTabName === 'medication error'
        ? 'common errors'
        : parsed.errorsTabName;
    const rawRulesTab = parsed.screeningRulesTabName || parsed.jiaDraftTabName || '';
    const migratedRulesTab =
      !rawRulesTab || rawRulesTab.trim().toLowerCase() === 'jia draft'
        ? 'screening rules'
        : rawRulesTab;

    return {
      ...DEFAULT_SHEET_CONFIG,
      ...parsed,
      sheetUrl: LOCKED_SHEET_URL || parsed.sheetUrl || '',
      webAppUrl: LOCKED_WEB_APP_URL || parsed.webAppUrl || '',
      databaseTabName: migratedDbTab,
      errorsTabName: migratedErrTab,
      screeningRulesTabName: migratedRulesTab,
      loggedErrorsTabName: parsed.loggedErrorsTabName || 'medication errors',
      autoSyncOnLoad: true,
      formularyMapping: {
        ...EMPTY_FORMULARY_MAPPING,
        ...(parsed.formularyMapping || {}),
        category: '',
        indication: '',
      },
      errorsMapping: {
        ...EMPTY_ERRORS_MAPPING,
        ...(parsed.errorsMapping || {}),
      },
    };
  } catch {
    return DEFAULT_SHEET_CONFIG;
  }
}

export function saveSheetConfig(config: SheetConnectionConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findBestHeader(
  headers: string[],
  candidates: string[],
  current: string,
  excludePattern?: RegExp
): string {
  const usable = excludePattern
    ? headers.filter((h) => !excludePattern.test(h))
    : headers;

  if (current && usable.includes(current)) return current;

  const normalizedMap = new Map<string, string>();
  usable.forEach((h) => {
    normalizedMap.set(normHeader(h), h);
  });

  // 1. Exact normalized match
  for (const cand of candidates) {
    const exact = normalizedMap.get(normHeader(cand));
    if (exact) return exact;
  }

  // 2. Partial substring match (only for candidates with length >= 4 to avoid "min"/"max" false hits)
  for (const cand of candidates) {
    const candNorm = normHeader(cand);
    if (candNorm.length < 4) continue;
    const partial = usable.find((h) => normHeader(h).includes(candNorm));
    if (partial) return partial;
  }

  return '';
}

function isDailyDoseHeader(header: string): boolean {
  if (!header) return false;
  return (
    /^max[\s_]*dose$/i.test(header.trim()) ||
    /(\/\s*day|per\s*day|daily|sehari|\/\s*24\s*h|24\s*hr|\bmdd\b|total\s*daily)/i.test(
      header
    )
  );
}

export function autoDetectFormularyMapping(
  headers: string[],
  existing: FormularyColumnMapping
): FormularyColumnMapping {
  const exactFind = (candidates: string[]): string => {
    const map = new Map<string, string>();
    headers.forEach((h) => map.set(normHeader(h), h));
    for (const c of candidates) {
      const hit = map.get(normHeader(c));
      if (hit) return hit;
    }
    return '';
  };

  // Explicit exact matches for the user's HCTM Formulary schema override stale saved mappings
  const exactDoseMin = exactFind(['Dose_min', 'dose min', 'min_dose', 'min dose']);
  const exactDoseMax = exactFind(['Dose_max', 'dose max', 'max_single_dose', 'max single dose']);
  const exactMaxDaily = exactFind([
    'Max_Dose',
    'max dose',
    'max_daily_dose',
    'max daily dose',
    'max dose/day',
    'max dose per day',
    'max/day',
    'daily max',
    'mdd',
  ]);
  const exactDoseUnit = exactFind(['Dose_unit', 'dose unit', 'unit', 'units']);
  const exactFreq = exactFind(['Frequency', 'allowed_freqs', 'allowed frequencies', 'freq', 'frekuensi', 'kekerapan']);
  const exactNotes = exactFind(['notes (for screening)', 'notes for screening', 'notes', 'note', 'remarks', 'catatan']);

  const maxDailyDose =
    exactMaxDaily ||
    findBestHeader(
      headers,
      [
        'max_dose',
        'max dose',
        'max_daily_dose',
        'max daily dose',
        'maxdailydose',
        'max dose per day',
        'max dose/day',
        'max dose / day',
        'max_dose_per_day',
        'max_dose_day',
        'max/day',
        'max per day',
        'daily max',
        'daily_max',
        'daily max dose',
        'maximum daily dose',
        'max total daily dose',
        'total daily dose',
        'max daily',
        'dos max sehari',
        'dos maks sehari',
        'max sehari',
        'mdd',
      ],
      existing.maxDailyDose,
      /(duration|days?|tempoh|supply|dose[\s_]*max)/i
    );

  // Prevent maxDose (single upper dose) from stealing Max_Dose / maxDailyDose
  const maxSingleExclude = /(duration|tempoh|supply|max\s*days?|days?\s*max|max_days?|unit|daily|per\s*day|\/\s*day)/i;
  const maxSingleCandidates = headers.filter((h) => h !== maxDailyDose);

  let maxDose =
    (exactDoseMax && exactDoseMax !== maxDailyDose ? exactDoseMax : '') ||
    findBestHeader(
      maxSingleCandidates,
      [
        'dose_max',
        'dose max',
        'dosemax',
        'max_single_dose',
        'max single dose',
        'maximum single dose',
        'dos max',
        'dos maks',
        'max_dos',
        'upper dose',
      ],
      existing.maxDose === maxDailyDose ? '' : existing.maxDose,
      maxSingleExclude
    );

  if (maxDose && /(duration|tempoh|supply|days?\b)/i.test(maxDose) && !/\/\s*day|per\s*day|daily/i.test(maxDose)) {
    maxDose = '';
  }

  const minDose =
    exactDoseMin ||
    findBestHeader(
      headers,
      [
        'dose_min',
        'dose min',
        'dosemin',
        'min_dose',
        'min dose',
        'mindose',
        'min_single_dose',
        'min single dose',
        'minimum dose',
        'dos min',
        'starting dose',
        'lower dose',
      ],
      existing.minDose,
      /(admin|amin|minute|duration|days?|tempoh|supply|age|weight|unit)/i
    );

  const exactBrandName = exactFind([
    'Brand_Name',
    'brand name',
    'brand',
    'nama jenama',
    'jenama',
    'trade name',
    'product name',
  ]);

  const exactFormulation = exactFind([
    'Formulation',
    'formulations',
    'dosage form',
    'dosage_form',
    'drug form',
    'form',
    'forms',
    'sediaan',
    'bentuk',
  ]);

  return {
    drugName: findBestHeader(
      headers,
      ['generic name', 'generic_name', 'generic', 'drug_name', 'drug name', 'drug', 'medication', 'nama ubat', 'item', 'ubat'],
      existing.drugName
    ),
    brandName:
      exactBrandName ||
      findBestHeader(
        headers,
        ['brand_name', 'brand name', 'brand', 'nama jenama', 'jenama', 'trade name', 'product name'],
        existing.brandName,
        /(error|wrong|note|remark)/i
      ),
    formulation:
      exactFormulation ||
      findBestHeader(
        headers,
        ['formulation', 'formulations', 'dosage form', 'dosage_form', 'drug form', 'form', 'forms', 'sediaan', 'bentuk'],
        existing.formulation,
        /(error|wrong|note|remark)/i
      ),
    minDose,
    maxDose,
    maxDailyDose,
    doseUnit:
      exactDoseUnit ||
      findBestHeader(
        headers,
        ['dose_unit', 'dose unit', 'doseunit', 'unit', 'units', 'unit dos'],
        existing.doseUnit,
        /(max\s*daily|duration|days?|freq)/i
      ),
    doseType: '',
    allowedFrequencies:
      exactFreq ||
      findBestHeader(
        headers,
        [
          'frequency',
          'frequencies',
          'allowed_freqs',
          'allowed_freq',
          'allowed freq',
          'allowed frequencies',
          'allowed_frequencies',
          'normal frequency',
          'common frequency',
          'usual frequency',
          'dosing frequency',
          'freqs',
          'freq',
          'frekuensi',
          'kekerapan',
          'times per day',
          'times/day',
          'x/day',
        ],
        existing.allowedFrequencies,
        /(error|wrong|max\s*dose|min\s*dose|duration|days?)/i
      ),
    maxDurationDays: '',
    category: '',
    indication: '',
    commonDose: '',
    notes:
      exactNotes ||
      findBestHeader(
        headers,
        ['notes (for screening)', 'notes for screening', 'notes', 'note', 'remarks', 'catatan', 'clinical notes', 'remark', 'comment'],
        existing.notes
      ),
  };
}

export function autoDetectErrorsMapping(
  headers: string[],
  existing: KnownErrorColumnMapping
): KnownErrorColumnMapping {
  return {
    flagType: findBestHeader(
      headers,
      ['flag_type', 'flag type', 'scope', 'match type'],
      existing.flagType
    ),
    drugKeyword: findBestHeader(
      headers,
      ['drug_keyword', 'drug keyword', 'drug', 'drug name', 'medication', 'ubat', 'keyword'],
      existing.drugKeyword
    ),
    attribute: findBestHeader(
      headers,
      ['attribute', 'field', 'parameter', 'target'],
      existing.attribute
    ),
    wrongValue: findBestHeader(
      headers,
      ['wrong_value', 'wrong value', 'wrong', 'error', 'detected error', 'kesalahan', 'issue', 'prescribed'],
      existing.wrongValue
    ),
    correctValue: findBestHeader(
      headers,
      ['correct_value', 'correct value', 'correct', 'betul', 'recommendation', 'expected', 'intervention'],
      existing.correctValue
    ),
    jenisKesalahan: findBestHeader(
      headers,
      ['jenis_kesalahan', 'jenis kesalahan', 'error type', 'error category', 'type', 'category'],
      existing.jenisKesalahan
    ),
    notes: findBestHeader(
      headers,
      ['notes', 'note', 'remarks', 'description', 'catatan', 'keterangan'],
      existing.notes
    ),
  };
}

function getCell(row: Record<string, unknown>, colName: string): string {
  if (!colName) return '';
  const val = row[colName];
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function parseNumeric(val: string, fallback: number): number {
  if (!val) return fallback;
  const m = val.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  if (!m) return fallback;
  const num = parseFloat(m[0]);
  return Number.isFinite(num) ? num : fallback;
}

const TIMES_TO_FREQ_CODE: Record<number, string> = {
  1: 'OD',
  2: 'BD',
  3: 'TDS',
  4: 'QID',
  5: '5x/day',
  6: '6x/day',
};

const FREQ_ORDER = ['OD', 'BD', 'TDS', 'QID'];

const MONTH_TO_NUM: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
};

const NOISE_FREQ_TOKENS = new Set([
  'X', 'DAY', 'DAILY', 'DAYS', 'TIME', 'TIMES', 'PER', 'A', 'OR', 'TO',
  'SEHARI', 'HOURLY', 'HR', 'HRS', 'HOUR', 'HOURS', 'EVERY', 'Q', 'OF',
  'MAX', 'MIN', 'UP', 'AND', 'ALLOWED', 'FREQ', 'FREQUENCY', 'X/DAY', 'TIMES/DAY',
]);

/**
 * Expands numeric times/day, ranges ("2-3" -> BD, TDS), compact pairs ("34" -> TDS, QID),
 * named ranges ("BD-QID" -> BD, TDS, QID), hourly codes ("q8h" -> TDS, "q12h" -> BD, "q24h" -> OD),
 * and recovers ranges that Google Sheets accidentally auto-formatted as dates (e.g. "3-Apr" -> TDS, QID).
 */
export function parseAllowedFrequencies(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const results = new Set<string>();

  const addRange = (start: number, end: number) => {
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    for (let n = lo; n <= hi; n++) {
      if (TIMES_TO_FREQ_CODE[n]) results.add(TIMES_TO_FREQ_CODE[n]);
    }
  };

  let text = raw.trim();

  // Recover Google Sheets accidental date conversion (e.g. "3-Apr", "Apr-03", "2-Mar", "Mar 2", "03/04")
  const dateMonthMatch =
    text.match(/^(\d{1,2})[-\s/](Jan|Feb|Mar|Apr|May|Jun)\b/i) ||
    text.match(/^(Jan|Feb|Mar|Apr|May|Jun)[-\s/](\d{1,2})\b/i);
  if (dateMonthMatch) {
    const isNumFirst = /^\d/.test(dateMonthMatch[1]);
    const a = isNumFirst ? parseInt(dateMonthMatch[1], 10) : MONTH_TO_NUM[dateMonthMatch[1].toUpperCase()];
    const b = isNumFirst ? MONTH_TO_NUM[dateMonthMatch[2].toUpperCase()] : parseInt(dateMonthMatch[2], 10);
    if (a >= 1 && a <= 6 && b >= 1 && b <= 6) {
      addRange(a, b);
      return Array.from(results);
    }
  }

  // ISO date fallback (e.g. "2026-03-04")
  const isoDateMatch = text.match(/^(?:19|20)\d{2}-0?([1-6])-0?([1-6])$/);
  if (isoDateMatch) {
    addRange(parseInt(isoDateMatch[1], 10), parseInt(isoDateMatch[2], 10));
    return Array.from(results);
  }

  // Normalize text phrases before splitting
  text = text
    .replace(/\bonce\s+(?:a\s+)?daily\b|\b1\s*x\s*(?:sehari|daily|\/\s*day)\b/gi, ' OD ')
    .replace(/\btwice\s+(?:a\s+)?daily\b|\b2\s*x\s*(?:sehari|daily|\/\s*day)\b/gi, ' BD ')
    .replace(/\bthree\s+times\s+(?:a\s+)?daily\b|\bthrice\s+daily\b|\b3\s*x\s*(?:sehari|daily|\/\s*day)\b/gi, ' TDS ')
    .replace(/\bfour\s+times\s+(?:a\s+)?daily\b|\b4\s*x\s*(?:sehari|daily|\/\s*day)\b/gi, ' QID ')
    .replace(/\b(?:q|every\s*)?24\s*(?:h|hr|hrs|hour|hours|hourly)\b/gi, ' OD ')
    .replace(/\b(?:q|every\s*)?12\s*(?:h|hr|hrs|hour|hours|hourly)\b/gi, ' BD ')
    .replace(/\b(?:q|every\s*)?8\s*(?:h|hr|hrs|hour|hours|hourly)\b/gi, ' TDS ')
    .replace(/\b(?:q|every\s*)?6\s*(?:h|hr|hrs|hour|hours|hourly)\b/gi, ' QID ')
    .replace(/\b(?:q|every\s*)?4\s*(?:h|hr|hrs|hour|hours|hourly)\b/gi, ' 6x/day ')
    .replace(/(\d)\s*(?:-|–|—|to)\s*(\d)/gi, '$1-$2')
    .replace(/(\d-\d)\s*x\s*(?:\/\s*day|daily|sehari|a\s*day)?/gi, '$1 ')
    .replace(/\b(OD|BD|TDS|QID)\s*(?:-|–|—|to)\s*(OD|BD|TDS|QID)\b/gi, (_m, a: string, b: string) => {
      const iA = FREQ_ORDER.indexOf(a.toUpperCase());
      const iB = FREQ_ORDER.indexOf(b.toUpperCase());
      if (iA !== -1 && iB !== -1) {
        const lo = Math.min(iA, iB);
        const hi = Math.max(iA, iB);
        return ` ${FREQ_ORDER.slice(lo, hi + 1).join(',')} `;
      }
      return ` ${a},${b} `;
    })
    .replace(/\b(\d+)\s*times?\s*(?:per|a|\/)?\s*day\b/gi, ' $1 ')
    .replace(/\b(\d+)\s*(?:\/\s*day|sehari|daily)\b/gi, ' $1 ');

  const addCode = (token: string) => {
    const clean = token.trim().toUpperCase().replace(/[^A-Z0-9/-]/g, '');
    if (!clean || NOISE_FREQ_TOKENS.has(clean)) return;

    // Preserve 5x/day, 6x/day
    if (/^[56]X\/DAY$/.test(clean)) {
      results.add(clean.toLowerCase());
      return;
    }

    // Range like "2-3", "3-4", "1-3", "2/3"
    const rangeMatch = clean.match(/^([1-6])[-–/]([1-6])$/);
    if (rangeMatch) {
      addRange(parseInt(rangeMatch[1], 10), parseInt(rangeMatch[2], 10));
      return;
    }

    // Compact two-digit range like "34" -> TDS, QID or "23" -> BD, TDS
    if (/^[1-5][2-6]$/.test(clean)) {
      const a = parseInt(clean[0], 10);
      const b = parseInt(clean[1], 10);
      if (a < b) {
        addRange(a, b);
        return;
      }
    }

    // Single numeric times per day ("1", "2", "3", "4")
    if (/^[1-6]$/.test(clean)) {
      const n = parseInt(clean, 10);
      if (TIMES_TO_FREQ_CODE[n]) results.add(TIMES_TO_FREQ_CODE[n]);
      return;
    }

    if (clean === '1X' || clean === '1XDAILY' || clean === 'ONCEDAILY' || clean === 'DAILY' || clean === 'Q24H' || clean === 'NOCTE') {
      results.add(clean === 'NOCTE' ? 'ON' : 'OD');
      return;
    }
    if (clean === '2X' || clean === '2XDAILY' || clean === 'TWICEDAILY' || clean === 'BID' || clean === 'Q12H') {
      results.add('BD');
      return;
    }
    if (clean === '3X' || clean === '3XDAILY' || clean === 'TID' || clean === 'Q8H') {
      results.add('TDS');
      return;
    }
    if (clean === '4X' || clean === '4XDAILY' || clean === 'Q6H') {
      results.add('QID');
      return;
    }
    if (clean === '5X' || clean === '5XDAILY') {
      results.add('5x/day');
      return;
    }
    if (clean === '6X' || clean === '6XDAILY' || clean === 'Q4H') {
      results.add('6x/day');
      return;
    }
    if (clean === 'PRN' || clean === 'SOS') {
      results.add('PRN');
      return;
    }
    if (clean === 'STAT' || clean === 'OD' || clean === 'BD' || clean === 'TDS' || clean === 'QID' || clean === 'OM' || clean === 'ON' || clean === 'EOD') {
      results.add(clean);
      return;
    }
    // Accept concise clinical frequency codes like Q48H, WEEKLY, ALT, etc. Ignore long prose words.
    if (/^(Q\d+H|WEEKLY|2X\/WEEK|3X\/WEEK|EOD|ALT|MANE|BD\/TDS)$/.test(clean)) {
      results.add(clean);
    }
  };

  text.split(/[|,;\s]+/).forEach((part) => {
    if (!part) return;
    if (/^[A-Z]+\/[A-Z]+$/i.test(part) && !/^X\/DAY$/i.test(part)) {
      part.split('/').forEach(addCode);
    } else {
      addCode(part);
    }
  });

  return Array.from(results);
}

/**
 * Detects ONLY highlighted classes:
 * Blue -> Extemp (extemporaneous / syrup available)
 * Red  -> Floorstock
 * Ignores Grey (CDR / cytotoxic) and Yellow (DDA).
 */
export function detectDrugClassFromRow(
  row: Record<string, unknown>,
  notes = ''
): DrugClassTag | null {
  const explicit = String(row['__drugClass'] || row['Class'] || row['drug_class'] || '').trim();
  if (explicit === 'Extemp' || explicit === 'Floorstock') {
    return explicit;
  }
  if (explicit === 'CDR' || explicit === 'DDA') {
    return null;
  }

  // Check explicit notes cues for extemporaneous or floorstock
  if (notes) {
    if (/\b(extemp|extemporaneous)\b/i.test(notes)) return 'Extemp';
    if (/\b(floor\s*stock|ward\s*stock)\b/i.test(notes)) return 'Floorstock';
  }

  const hex = String(row['__rowBg'] || '').trim().toLowerCase();
  if (!hex || !hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) {
    return null;
  }

  const fullHex =
    hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
  const r = parseInt(fullHex.slice(1, 3), 16);
  const g = parseInt(fullHex.slice(3, 5), 16);
  const b = parseInt(fullHex.slice(5, 7), 16);

  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  // Ignore near-white backgrounds
  if (r >= 246 && g >= 246 && b >= 246) return null;
  // Ignore Yellow (DDA)
  if (r >= 185 && g >= 155 && b <= Math.min(r, g) - 25) return null;
  // Ignore Grey (CDR / cytotoxic)
  if (Math.max(r, g, b) - Math.min(r, g, b) <= 18 && r < 245 && r >= 55) return null;

  // Red / Pink (Floorstock)
  if (r > g + 22 && r > b + 20) {
    return 'Floorstock';
  }
  // Blue (Extemp)
  if (b > r + 18 && b >= g - 5) {
    return 'Extemp';
  }

  return null;
}

const MASS_TO_MG: Record<string, number> = {
  KG: 1000000,
  G: 1000,
  GM: 1000,
  GRAM: 1000,
  GRAMS: 1000,
  MG: 1,
  MCG: 0.001,
  UG: 0.001,
};

function convertMassValue(value: number, fromUnit: string, toUnit: string): number {
  const from = fromUnit.toUpperCase();
  const to = toUnit.toUpperCase();
  if (MASS_TO_MG[from] !== undefined && MASS_TO_MG[to] !== undefined) {
    return Number(((value * MASS_TO_MG[from]) / MASS_TO_MG[to]).toFixed(4));
  }
  return value;
}

interface ParsedDoseToken {
  value: number;
  unit: string;
  isDaily: boolean;
  isSingle: boolean;
}

/**
 * Parses dose cells such as "4 g/day", "4000mg", "1.5 g", "2-4 g/day", "1,000 mg daily", "2 tab/dose".
 * Returns numeric value converted into targetUnit when mass units are compatible.
 */
function parseDoseToken(
  raw: string,
  targetUnit: string,
  preferUpperBound: boolean
): ParsedDoseToken {
  if (!raw || !raw.trim()) {
    return { value: 0, unit: targetUnit, isDaily: false, isSingle: false };
  }
  const cleaned = raw.replace(/,/g, '').trim();
  const isDaily = /(\/\s*day|per\s*day|daily|sehari|\/\s*24\s*h|24\s*hr|\/\s*d\b)/i.test(cleaned);
  const isSingle = /(\/\s*dose|per\s*dose|single\s*dose|each\s*dose)/i.test(cleaned);

  // Extract inline unit if present (e.g. "4 g/day", "4000mg", "500 mcg")
  const unitMatch = cleaned.match(/\d+(?:\.\d+)?\s*(KG|GRAMS|GRAM|GM|G|MG|MCG|UG|ML|IU|UNITS?|TAB|TABS|TABLET|CAP|CAPS|BIJI)\b/i);
  let inlineUnit = unitMatch ? unitMatch[1].toUpperCase() : '';
  if (inlineUnit === 'GM' || inlineUnit === 'GRAM' || inlineUnit === 'GRAMS') inlineUnit = 'G';
  if (inlineUnit === 'UG') inlineUnit = 'MCG';
  if (inlineUnit === 'TABS' || inlineUnit === 'TABLET') inlineUnit = 'TAB';
  if (inlineUnit === 'CAPS') inlineUnit = 'CAP';
  if (inlineUnit === 'UNITS') inlineUnit = 'UNIT';

  // Range like "2-4 g/day" or "500 - 1000 mg"
  const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/i);
  let rawNum = 0;
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1]);
    const b = parseFloat(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      rawNum = preferUpperBound ? Math.max(a, b) : Math.min(a, b);
    }
  } else {
    rawNum = parseNumeric(cleaned, 0);
  }

  if (rawNum <= 0 || !Number.isFinite(rawNum)) {
    return { value: 0, unit: inlineUnit || targetUnit, isDaily, isSingle };
  }

  const effectiveTarget = targetUnit || inlineUnit || 'MG';
  if (inlineUnit && MASS_TO_MG[inlineUnit] !== undefined && MASS_TO_MG[effectiveTarget] !== undefined) {
    return {
      value: convertMassValue(rawNum, inlineUnit, effectiveTarget),
      unit: effectiveTarget,
      isDaily,
      isSingle,
    };
  }

  return {
    value: rawNum,
    unit: inlineUnit || effectiveTarget,
    isDaily,
    isSingle,
  };
}

export function buildCommonDoseSummary(ref: {
  minDose: number;
  maxDose: number;
  maxDailyDose?: number;
  doseUnit: string;
  doseType: string;
  allowedFrequencies: string[];
  maxDurationDays: number;
  commonDose?: string;
}): string {
  if (ref.commonDose && ref.commonDose.trim()) {
    return ref.commonDose.trim();
  }
  const parts: string[] = [];
  if (ref.minDose > 0 && ref.maxDose > 0) {
    const range =
      ref.minDose === ref.maxDose
        ? `${ref.minDose} ${ref.doseUnit}`
        : `${ref.minDose}–${ref.maxDose} ${ref.doseUnit}`;
    parts.push(`${range}${ref.doseType === 'daily_total' ? '/day' : ''}`);
  } else if (ref.maxDose > 0) {
    parts.push(`Max ${ref.maxDose} ${ref.doseUnit}${ref.doseType === 'daily_total' ? '/day' : ''}`);
  } else if (ref.minDose > 0) {
    parts.push(`Min ${ref.minDose} ${ref.doseUnit}`);
  }
  if (ref.maxDailyDose && ref.maxDailyDose > 0 && !(ref.doseType === 'daily_total' && ref.maxDailyDose === ref.maxDose)) {
    parts.push(`Max ${ref.maxDailyDose} ${ref.doseUnit}/day`);
  }
  if (ref.allowedFrequencies.length > 0) {
    parts.push(ref.allowedFrequencies.join(', '));
  }
  if (ref.maxDurationDays > 0) {
    parts.push(`Max ${ref.maxDurationDays}d`);
  }
  return parts.join(' · ');
}

function parseDoseBounds(
  minRaw: string,
  maxRaw: string,
  maxDailyRaw: string,
  explicitUnit: string
): {
  minDose: number;
  maxDose: number;
  maxDailyDose: number;
  unit: string;
  hasDailyHint: boolean;
  hasSingleHint: boolean;
} {
  // Choose base unit: explicit column first (canonicalized: Gram/gm->G, ml->ML, sprays/semburan->SPRAY), else infer from cells, else MG
  let baseUnit = canonicalizeDoseUnit(explicitUnit || '');
  if (!baseUnit) {
    const probe = [maxRaw, minRaw, maxDailyRaw].join(' ');
    const m = probe.match(/\d+(?:\.\d+)?\s*(KG|GRAMS|GRAM|GM|G|MG|MCG|UG|MLS?|SPRAYS?|SEMBURAN|PUFFS?|IU|UNITS?|TABS?|CAPS?|BIJI|KAPSUL)\b/i);
    if (m) {
      baseUnit = canonicalizeDoseUnit(m[1]);
    } else {
      baseUnit = 'MG';
    }
  }

  let minDose = 0;
  let maxDose = 0;
  let hasDailyHint = false;
  let hasSingleHint = false;

  // Handle combined range inside minRaw when maxRaw is blank (e.g. "500-1000 mg")
  const combinedRangeMatch = !maxRaw.trim() && minRaw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/i);
  if (combinedRangeMatch) {
    const lowTok = parseDoseToken(minRaw, baseUnit, false);
    const highTok = parseDoseToken(minRaw, baseUnit, true);
    minDose = lowTok.value;
    maxDose = highTok.value;
    hasDailyHint = highTok.isDaily;
    hasSingleHint = highTok.isSingle;
  } else {
    const minTok = parseDoseToken(minRaw, baseUnit, false);
    const maxTok = parseDoseToken(maxRaw, baseUnit, true);
    minDose = minTok.value;
    maxDose = maxTok.value;
    hasDailyHint = minTok.isDaily || maxTok.isDaily;
    hasSingleHint = minTok.isSingle || maxTok.isSingle;
  }

  const maxDailyTok = parseDoseToken(maxDailyRaw, baseUnit, true);
  let maxDailyDose = maxDailyTok.value;

  if (maxDose > 0 && minDose > 0 && maxDose < minDose) {
    maxDose = minDose;
  }

  return {
    minDose: minDose > 0 ? minDose : 0,
    maxDose: maxDose > 0 ? maxDose : 0,
    maxDailyDose: maxDailyDose > 0 ? maxDailyDose : 0,
    unit: baseUnit,
    hasDailyHint: hasDailyHint || maxDailyTok.isDaily,
    hasSingleHint,
  };
}

export function splitFormulations(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  // Only split on explicit list separators (newlines, semicolons, pipes) so single
  // formulation labels like "Capsule 30 mg", "Throat Spray", or "Eye/Ear Drops" stay intact.
  const parts = raw
    .trim()
    .split(/\s*(?:\r?\n|;|\|)\s*/)
    .map((p) => p.replace(/^[-•*]\s+/, '').trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique;
}

export function mapRowsToFormulary(
  rows: Record<string, unknown>[],
  mapping: FormularyColumnMapping
): FormularyReference[] {
  const results: FormularyReference[] = [];
  const maxHeaderIsDaily = isDailyDoseHeader(mapping.maxDose);
  const minHeaderIsDaily = isDailyDoseHeader(mapping.minDose);
  let lastDrugName = '';
  let lastBrandName = '';

  rows.forEach((row, index) => {
    const rawDrugName = getCell(row, mapping.drugName);
    const rawBrandName = getCell(row, mapping.brandName);
    const formulationRaw = getCell(row, mapping.formulation);
    const minRaw = getCell(row, mapping.minDose);
    const maxRaw = getCell(row, mapping.maxDose);
    const maxDailyRaw = getCell(row, mapping.maxDailyDose);
    const freqsRaw = getCell(row, mapping.allowedFrequencies);

    // Handle vertically merged Generic Name and Brand Name cells even before Code.gs is redeployed:
    // carry forward lastDrugName & lastBrandName when blank but formulation or dosing fields exist
    let drugName = rawDrugName;
    let brandName = rawBrandName;
    const hasSubRowData = Boolean(formulationRaw || minRaw || maxRaw || maxDailyRaw || freqsRaw);

    if (!drugName) {
      if (hasSubRowData && lastDrugName) {
        drugName = lastDrugName;
        if (!brandName && lastBrandName) {
          brandName = lastBrandName;
        }
      } else {
        return;
      }
    } else {
      const isNewGeneric = drugName.trim().toLowerCase() !== lastDrugName.trim().toLowerCase();
      lastDrugName = drugName;
      if (brandName) {
        lastBrandName = brandName;
      } else if (isNewGeneric) {
        lastBrandName = '';
      } else if (hasSubRowData && lastBrandName) {
        brandName = lastBrandName;
      }
    }

    const explicitUnit = getCell(row, mapping.doseUnit);

    const parsedBounds = parseDoseBounds(minRaw, maxRaw, maxDailyRaw, explicitUnit);
    const doseTypeRaw = getCell(row, mapping.doseType).toLowerCase();
    const explicitSingle =
      doseTypeRaw.includes('single') ||
      doseTypeRaw.includes('per dose') ||
      parsedBounds.hasSingleHint;
    const explicitDaily =
      doseTypeRaw.includes('daily') ||
      doseTypeRaw.includes('/day') ||
      doseTypeRaw.includes('per day') ||
      doseTypeRaw.includes('sehari') ||
      doseTypeRaw.includes('24h') ||
      maxHeaderIsDaily ||
      minHeaderIsDaily ||
      parsedBounds.hasDailyHint;

    // If the column/cell denotes a daily total (and isn't explicitly single), treat doseType as daily_total
    const doseType = !explicitSingle && explicitDaily ? 'daily_total' : 'single';

    let finalMaxDailyDose = parsedBounds.maxDailyDose;
    if (finalMaxDailyDose <= 0 && doseType === 'daily_total' && parsedBounds.maxDose > 0) {
      finalMaxDailyDose = parsedBounds.maxDose;
    }

    // Also inspect notes/commonDose for explicit "Max X mg/day" or "Max X g/day" ONLY when no maxDailyDose column provided
    const notes = getCell(row, mapping.notes);
    const commonDoseRaw = getCell(row, mapping.commonDose);
    if (finalMaxDailyDose <= 0 && !maxDailyRaw && notes) {
      const noteCapMatch = notes.match(
        /\bmax(?:imum)?\s+(?:daily\s+)?(?:total\s+)?dose[:\s]*(\d+(?:[.,]\d+)?)\s*(g|gm|gram|mg|mcg)\s*(?:\/\s*day|per\s*day|daily|sehari|\/\s*24\s*h)\b/i
      );
      if (noteCapMatch) {
        const capTok = parseDoseToken(
          `${noteCapMatch[1]} ${noteCapMatch[2]}/day`,
          parsedBounds.unit,
          true
        );
        if (capTok.value > 0) finalMaxDailyDose = capTok.value;
      }
    }

    const allowedFrequencies = parseAllowedFrequencies(freqsRaw);

    const rawDuration = parseNumeric(getCell(row, mapping.maxDurationDays), 0);
    const maxDurationDays = rawDuration > 0 ? Math.round(rawDuration) : 0;
    const drugClass = detectDrugClassFromRow(row, notes);

    const commonDose = buildCommonDoseSummary({
      minDose: parsedBounds.minDose,
      maxDose: parsedBounds.maxDose,
      maxDailyDose: finalMaxDailyDose > 0 ? finalMaxDailyDose : undefined,
      doseUnit: parsedBounds.unit,
      doseType,
      allowedFrequencies,
      maxDurationDays,
      commonDose: commonDoseRaw,
    });

    const splitForms = splitFormulations(formulationRaw);
    const formEntries = splitForms.length > 0 ? splitForms : [''];
    const normalizedName = normalizeDrugName(drugName) || drugName.toUpperCase();

    formEntries.forEach((formLabel, fIdx) => {
      const formGroup = detectFormGroup(`${formLabel} ${drugName}`);
      const strengthMg =
        extractUnitStrengthMg(formLabel) ?? extractUnitStrengthMg(drugName);

      results.push({
        id: formEntries.length > 1 ? `gs-ref-${index + 1}-${fIdx + 1}` : `gs-ref-${index + 1}`,
        drugName,
        brandName: brandName || undefined,
        formulation: formLabel || undefined,
        formGroup,
        strengthMg,
        normalizedName,
        minDose: parsedBounds.minDose,
        maxDose: parsedBounds.maxDose,
        maxDailyDose: finalMaxDailyDose > 0 ? finalMaxDailyDose : undefined,
        doseUnit: parsedBounds.unit,
        doseType,
        allowedFrequencies,
        maxDurationDays,
        category: '',
        indication: '',
        commonDose,
        drugClass,
        notes,
        updatedAt: new Date().toISOString(),
      });
    });
  });

  return results;
}

function normalizeAttribute(raw: string): KnownErrorAttribute {
  const lower = raw.toLowerCase();
  if (lower.includes('freq')) return 'Frequency';
  if (lower.includes('dos')) return 'Dose';
  if (lower.includes('form') || lower.includes('route')) return 'Form';
  return 'Text';
}

export function mapRowsToKnownErrors(
  rows: Record<string, unknown>[],
  mapping: KnownErrorColumnMapping
): KnownErrorRule[] {
  const results: KnownErrorRule[] = [];

  rows.forEach((row, index) => {
    const drugKeyword = getCell(row, mapping.drugKeyword).toUpperCase();
    const wrongValue = getCell(row, mapping.wrongValue);
    if (!drugKeyword && !wrongValue) return;

    const flagRaw = getCell(row, mapping.flagType).toLowerCase();
    const flagType = flagRaw.includes('sentence') ? 'Sentence' : 'Item';
    const attribute = normalizeAttribute(getCell(row, mapping.attribute));
    const correctValue = getCell(row, mapping.correctValue) || 'Verify with prescriber';
    const jenisKesalahan = getCell(row, mapping.jenisKesalahan) || 'Medication Error';
    const notes = getCell(row, mapping.notes);

    results.push({
      id: `gs-err-${index + 1}`,
      flagType,
      drugKeyword: drugKeyword || wrongValue.toUpperCase(),
      attribute,
      wrongValue: wrongValue || drugKeyword,
      correctValue,
      jenisKesalahan,
      notes,
      updatedAt: new Date().toISOString(),
    });
  });

  return results;
}

function getRowFieldFlexible(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const target = normHeader(cand);
    const exactKey = keys.find((k) => normHeader(k) === target);
    if (exactKey !== undefined) {
      const val = String(row[exactKey] ?? '').trim();
      if (val) return val;
    }
  }
  return '';
}

export function mapRowsToJiaDraftRules(rows: Record<string, unknown>[]): JiaDraftRule[] {
  const rules: JiaDraftRule[] = [];

  rows.forEach((row, idx) => {
    const vals = Object.values(row).map((v) => String(v ?? '').trim()).filter(Boolean);
    if (vals.length === 0) return;

    const itemRaw =
      getRowFieldFlexible(row, ['item', 'drug', 'drug_keyword', 'drug name', 'medication']) ||
      vals[0] ||
      'ALL';
    const rulesRaw =
      getRowFieldFlexible(row, ['rules', 'rule', 'allowed_increments', 'increments', 'acceptable', 'wrong_pattern']) ||
      (vals.length >= 2 ? vals[1] : '');
    const justificationRaw =
      getRowFieldFlexible(row, ['justification', 'reason', 'notes', 'remarks', 'description', 'correct']) ||
      (vals.length >= 3 ? vals.slice(2).join(' · ') : '');

    const drugKeyword = itemRaw.trim().toUpperCase() || 'ALL';
    const isGlobalScope = /^(ALL|GENERAL|ANY|TAB|TABS|TABLET|TABLETS|CAP|CAPS|CAPSULE|CAPSULES|ORAL SOLID)$/i.test(
      drugKeyword
    );

    if (/0\.25|0\.5|1\.25|1\.5|increment|fraction|acceptable|tab/i.test(rulesRaw) && /\d+(?:\.\d+)?/.test(rulesRaw)) {
      // Strip forbidden examples like "no 1.99 tab" / "not 0.33" / "avoid 1.75" before extracting allowed numbers
      const positivePart = rulesRaw.replace(
        /\b(?:no|not|avoid|reject|disallow|never|cannot|can't|exclude|except)\s+\d+(?:\.\d+)?(?:\s*(?:tab|tabs|tablet|cap|capsule|biji))?/gi,
        ' '
      );
      const nums = (positivePart.match(/\d+(?:\.\d+)?/g) || [])
        .map((n) => parseFloat(n))
        .filter((n) => Number.isFinite(n) && n > 0 && n <= 10);

      rules.push({
        id: `rule-inc-${idx + 1}`,
        drugKeyword: isGlobalScope ? 'ALL' : drugKeyword,
        formScope: 'TAB',
        ruleType: 'increment',
        allowedIncrements: nums.length > 0 ? nums : undefined,
        correctGuidance: rulesRaw,
        notes: justificationRaw || rulesRaw,
        item: itemRaw,
        rules: rulesRaw,
        justification: justificationRaw,
      });
    } else if (rulesRaw) {
      rules.push({
        id: `rule-pat-${idx + 1}`,
        drugKeyword: isGlobalScope ? 'ALL' : drugKeyword,
        formScope: 'ALL',
        ruleType: 'forbidden_pattern',
        wrongPattern: rulesRaw,
        correctGuidance: rulesRaw,
        notes: justificationRaw || rulesRaw,
        item: itemRaw,
        rules: rulesRaw,
        justification: justificationRaw,
      });
    } else if (justificationRaw) {
      rules.push({
        id: `rule-note-${idx + 1}`,
        drugKeyword: isGlobalScope ? 'ALL' : drugKeyword,
        formScope: 'ALL',
        ruleType: 'note',
        notes: justificationRaw,
        correctGuidance: rulesRaw,
        item: itemRaw,
        rules: rulesRaw,
        justification: justificationRaw,
      });
    }
  });

  return rules;
}

export function mapRowsToLoggedErrors(rows: Record<string, unknown>[]): LoggedMedicationError[] {
  return rows
    .map((row, idx): LoggedMedicationError | null => {
      const vals = Object.values(row).map((v) => String(v ?? '').trim());
      const drugName = String(
        row['Drug_Name'] ?? row['Drug Name'] ?? row['Drug'] ?? vals[4] ?? ''
      ).trim();
      if (!drugName) return null;

      const outcomeRaw = String(row['Outcome'] ?? vals[6] ?? 'KNOWN_ERROR_PATTERN')
        .toUpperCase()
        .replace(/\s+/g, '_');
      const outcome: ScreeningOutcomeType =
        outcomeRaw.includes('UNUSUAL')
          ? 'UNUSUAL'
          : outcomeRaw.includes('UNABLE')
          ? 'UNABLE_TO_INTERPRET'
          : outcomeRaw.includes('NORMAL')
          ? 'NORMAL'
          : 'KNOWN_ERROR_PATTERN';

      const classRaw = String(row['Class'] ?? row['Drug_Class'] ?? '').trim();
      const drugClass: DrugClassTag | null =
        classRaw === 'Extemp' || classRaw === 'Floorstock' ? classRaw : null;

      return {
        id: `log-${idx + 1}`,
        date: String(row['Date'] ?? row['Tarikh'] ?? vals[0] ?? '').trim(),
        rn: String(row['RN'] ?? row['MRN'] ?? row['RN_Pesakit'] ?? vals[1] ?? 'N/A').trim(),
        patientName: String(row['Patient_Name'] ?? row['Nama'] ?? vals[2] ?? 'Patient').trim(),
        ward: String(row['Ward'] ?? row['Wad'] ?? vals[3] ?? 'General Ward').trim(),
        drugName,
        prescribedRegimen: String(row['Regimen'] ?? row['Prescribed'] ?? vals[5] ?? '').trim(),
        outcome,
        errorType: String(row['Error_Type'] ?? row['Jenis_Kesalahan'] ?? vals[7] ?? 'Medication Error').trim(),
        details: String(row['Details'] ?? row['Keterangan'] ?? vals[8] ?? '').trim(),
        commonDose: String(row['Common_Dose'] ?? row['HCTM_Common_Dose'] ?? '').trim(),
        drugClass,
        pharmacistDecision: String(row['Decision'] ?? row['Status'] ?? 'Logged').trim(),
      };
    })
    .filter((x): x is LoggedMedicationError => x !== null);
}

export function mapRowsToExceptions(rows: Record<string, unknown>[]): ReviewedException[] {
  return rows
    .map((row, idx): ReviewedException | null => {
      const vals = Object.values(row).map((v) => String(v ?? '').trim());
      const drugKeyword = String(
        row['Drug_Keyword'] ?? row['Drug Keyword'] ?? row['drug_keyword'] ?? vals[2] ?? ''
      )
        .trim()
        .toUpperCase();
      const rn = String(row['RN_Pesakit'] ?? row['RN'] ?? row['MRN'] ?? vals[1] ?? '').trim();
      if (!drugKeyword && !rn) return null;

      const scopeRaw = String(row['Scope'] ?? vals[0] ?? '').toLowerCase();
      return {
        id: `gs-ex-${idx + 1}`,
        scope: scopeRaw.includes('all') ? 'All Patients' : 'This Patient Only',
        rn,
        drugKeyword,
        jenisKesalahan: String(row['Jenis_Kesalahan'] ?? row['Error Type'] ?? vals[3] ?? 'Any').trim() || 'Any',
        reason: String(row['Reason'] ?? vals[4] ?? 'Synced from Google Sheet').trim(),
        dateAdded: String(row['Date_Added'] ?? vals[5] ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
      };
    })
    .filter((x): x is ReviewedException => x !== null);
}

export interface SheetTabPayload {
  found: boolean;
  tabName: string;
  headers: string[];
  rows: Record<string, unknown>[];
}

export interface SheetBridgePayload {
  ok: boolean;
  sheetTitle?: string;
  availableTabs?: string[];
  database?: SheetTabPayload;
  medicationErrors?: SheetTabPayload;
  screeningRules?: SheetTabPayload;
  jiaDraft?: SheetTabPayload;
  loggedErrors?: SheetTabPayload;
  exceptions?: SheetTabPayload;
  syncedAt?: string;
  error?: string;
}

export function validateWebAppUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return 'Please enter your Google Apps Script Web App URL.';
  if (!trimmed.startsWith('https://')) {
    return 'Web App URL must start with https://.';
  }
  if (trimmed.includes('docs.google.com/spreadsheets')) {
    return 'That is your Google Sheet link, not the Apps Script Web App URL. Paste the https://script.google.com/macros/s/.../exec URL from Deploy > New deployment.';
  }
  if (trimmed.includes('script.google.com') && trimmed.endsWith('/edit')) {
    return 'That is the Apps Script editor link (/edit). Deploy as a Web App and paste the /exec URL.';
  }
  return null;
}

export async function fetchGoogleSheetBridge(
  config: SheetConnectionConfig
): Promise<SheetBridgePayload> {
  const validationError = validateWebAppUrl(config.webAppUrl);
  if (validationError) {
    throw new Error(validationError);
  }

  const rulesTab = config.screeningRulesTabName.trim() || 'screening rules';
  const endpoint = new URL(config.webAppUrl.trim());
  endpoint.searchParams.set('action', 'sync');
  endpoint.searchParams.set('databaseTab', config.databaseTabName.trim() || 'hctm formulary');
  endpoint.searchParams.set('errorsTab', config.errorsTabName.trim() || 'common errors');
  endpoint.searchParams.set('screeningRulesTab', rulesTab);
  // Keep legacy query param for compatibility with existing Apps Script deployments
  endpoint.searchParams.set('jiaDraftTab', rulesTab);
  endpoint.searchParams.set('loggedErrorsTab', config.loggedErrorsTabName.trim() || 'medication errors');
  if (config.exceptionsTabName.trim()) {
    endpoint.searchParams.set('exceptionsTab', config.exceptionsTabName.trim());
  }

  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'GET',
      redirect: 'follow',
    });
  } catch {
    throw new Error(
      'Unable to reach the Apps Script Web App URL. Make sure the Web App is deployed with "Who has access: Anyone" and your internet connection is active.'
    );
  }

  const rawText = await response.text();
  if (!response.ok) {
    throw new Error(`Apps Script returned HTTP ${response.status}. Verify the Web App deployment is active.`);
  }

  if (rawText.trim().startsWith('<')) {
    throw new Error(
      'Apps Script returned an HTML login/error page instead of JSON. In Apps Script Deploy settings, set "Who has access" to "Anyone" and re-deploy.'
    );
  }

  let data: SheetBridgePayload;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('Response from Apps Script was not valid JSON. Make sure you pasted the updated Code.gs with doGet(e).');
  }

  if (!data.ok) {
    throw new Error(data.error || 'Apps Script reported an error reading your Google Sheet.');
  }

  return data;
}

export async function appendErrorsToGoogleSheet(
  config: SheetConnectionConfig,
  entries: LoggedMedicationError[]
): Promise<{ ok: boolean; appended?: number; error?: string }> {
  if (!config.webAppUrl.trim() || entries.length === 0) {
    return { ok: false, appended: 0 };
  }

  try {
    const response = await fetch(config.webAppUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'logErrors',
        tabName: config.loggedErrorsTabName.trim() || 'medication errors',
        rows: entries,
      }),
      redirect: 'follow',
    });
    const text = await response.text();
    const parsed = JSON.parse(text);
    return parsed;
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to log errors to Google Sheet.' };
  }
}
