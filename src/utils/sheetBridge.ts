import {
  FormularyColumnMapping,
  FormularyReference,
  KnownErrorAttribute,
  KnownErrorColumnMapping,
  KnownErrorRule,
  ReviewedException,
  SheetConnectionConfig,
} from '../types';
import { normalizeDrugName } from './screeningEngine';

const STORAGE_KEY = 'medscreen_sheet_connection_v1';

export const EMPTY_FORMULARY_MAPPING: FormularyColumnMapping = {
  drugName: '',
  minDose: '',
  maxDose: '',
  doseUnit: '',
  doseType: '',
  allowedFrequencies: '',
  maxDurationDays: '',
  category: '',
  indication: '',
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
  sheetUrl: '',
  webAppUrl: '',
  databaseTabName: 'database',
  errorsTabName: 'medication error',
  exceptionsTabName: 'Reviewed Exceptions',
  autoSyncOnLoad: true,
  formularyMapping: { ...EMPTY_FORMULARY_MAPPING },
  errorsMapping: { ...EMPTY_ERRORS_MAPPING },
};

export function loadSheetConfig(): SheetConnectionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SHEET_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SHEET_CONFIG,
      ...parsed,
      formularyMapping: {
        ...EMPTY_FORMULARY_MAPPING,
        ...(parsed.formularyMapping || {}),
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

function findBestHeader(headers: string[], candidates: string[], current: string): string {
  if (current && headers.includes(current)) return current;
  const normalizedMap = new Map<string, string>();
  headers.forEach((h) => {
    normalizedMap.set(normHeader(h), h);
  });

  for (const cand of candidates) {
    const exact = normalizedMap.get(normHeader(cand));
    if (exact) return exact;
  }

  for (const cand of candidates) {
    const candNorm = normHeader(cand);
    const partial = headers.find((h) => normHeader(h).includes(candNorm));
    if (partial) return partial;
  }

  return '';
}

export function autoDetectFormularyMapping(
  headers: string[],
  existing: FormularyColumnMapping
): FormularyColumnMapping {
  return {
    drugName: findBestHeader(
      headers,
      ['drug_name', 'drug name', 'drug', 'medication', 'nama ubat', 'generic name', 'item'],
      existing.drugName
    ),
    minDose: findBestHeader(
      headers,
      ['min_dose', 'min dose', 'mindose', 'min', 'dos min', 'minimum dose'],
      existing.minDose
    ),
    maxDose: findBestHeader(
      headers,
      ['max_dose', 'max dose', 'maxdose', 'max', 'dos max', 'maximum dose'],
      existing.maxDose
    ),
    doseUnit: findBestHeader(
      headers,
      ['dose_unit', 'dose unit', 'unit', 'units'],
      existing.doseUnit
    ),
    doseType: findBestHeader(
      headers,
      ['dose_type', 'dose type', 'type', 'basis'],
      existing.doseType
    ),
    allowedFrequencies: findBestHeader(
      headers,
      ['allowed_freqs', 'allowed frequencies', 'allowed_frequencies', 'frequency', 'freqs', 'freq', 'kekerapan'],
      existing.allowedFrequencies
    ),
    maxDurationDays: findBestHeader(
      headers,
      ['max_duration_days', 'max duration (days)', 'max duration', 'max_duration', 'duration', 'max days', 'tempoh'],
      existing.maxDurationDays
    ),
    category: findBestHeader(
      headers,
      ['category', 'kategori', 'cat', 'formulary category'],
      existing.category
    ),
    indication: findBestHeader(
      headers,
      ['indication', 'indikasi', 'clinical indication', 'use'],
      existing.indication
    ),
    notes: findBestHeader(
      headers,
      ['notes', 'note', 'remarks', 'catatan', 'clinical notes'],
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

function normalizeAllowedFreqToken(token: string): string {
  const clean = token.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
  if (!clean) return '';
  if (clean === '1X' || clean === '1XDAILY' || clean === 'ONCEDAILY' || clean === 'DAILY') return 'OD';
  if (clean === '2X' || clean === '2XDAILY' || clean === 'TWICEDAILY' || clean === 'BID') return 'BD';
  if (clean === '3X' || clean === '3XDAILY' || clean === 'TID') return 'TDS';
  if (clean === '4X' || clean === '4XDAILY') return 'QID';
  return clean;
}

function parseDoseBounds(minRaw: string, maxRaw: string): { minDose: number; maxDose: number } {
  const rangeMatch = !maxRaw && minRaw.match(/(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const minVal = parseFloat(rangeMatch[1]);
    const maxVal = parseFloat(rangeMatch[2]);
    return {
      minDose: Number.isFinite(minVal) ? minVal : 0,
      maxDose: Number.isFinite(maxVal) ? maxVal : 0,
    };
  }
  const minDose = parseNumeric(minRaw, 0);
  const maxDose = parseNumeric(maxRaw, 0);
  return {
    minDose: minDose > 0 ? minDose : 0,
    maxDose: maxDose > 0 ? Math.max(maxDose, minDose > 0 ? minDose : 0) : 0,
  };
}

export function mapRowsToFormulary(
  rows: Record<string, unknown>[],
  mapping: FormularyColumnMapping
): FormularyReference[] {
  const results: FormularyReference[] = [];

  rows.forEach((row, index) => {
    const drugName = getCell(row, mapping.drugName);
    if (!drugName) return;

    const { minDose, maxDose } = parseDoseBounds(
      getCell(row, mapping.minDose),
      getCell(row, mapping.maxDose)
    );
    const doseUnit = (getCell(row, mapping.doseUnit) || 'MG').toUpperCase();
    const doseTypeRaw = getCell(row, mapping.doseType).toLowerCase();
    const doseType = doseTypeRaw.includes('daily') ? 'daily_total' : 'single';

    const freqsRaw = getCell(row, mapping.allowedFrequencies);
    const allowedFrequencies = freqsRaw
      ? freqsRaw
          .split(/[|;,/\s]+/)
          .map(normalizeAllowedFreqToken)
          .filter(Boolean)
      : [];

    const rawDuration = parseNumeric(getCell(row, mapping.maxDurationDays), 0);
    const maxDurationDays = rawDuration > 0 ? Math.round(rawDuration) : 0;
    const category = getCell(row, mapping.category) || 'B';
    const indication = getCell(row, mapping.indication) || 'General clinical indication';
    const notes = getCell(row, mapping.notes);

    results.push({
      id: `gs-ref-${index + 1}`,
      drugName,
      normalizedName: normalizeDrugName(drugName) || drugName.toUpperCase(),
      minDose,
      maxDose,
      doseUnit,
      doseType,
      allowedFrequencies,
      maxDurationDays,
      category,
      indication,
      notes,
      updatedAt: new Date().toISOString(),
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

export interface SheetBridgePayload {
  ok: boolean;
  sheetTitle?: string;
  availableTabs?: string[];
  database?: {
    found: boolean;
    tabName: string;
    headers: string[];
    rows: Record<string, unknown>[];
  };
  medicationErrors?: {
    found: boolean;
    tabName: string;
    headers: string[];
    rows: Record<string, unknown>[];
  };
  exceptions?: {
    found: boolean;
    tabName: string;
    headers: string[];
    rows: Record<string, unknown>[];
  };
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

  const endpoint = new URL(config.webAppUrl.trim());
  endpoint.searchParams.set('action', 'sync');
  endpoint.searchParams.set('databaseTab', config.databaseTabName.trim() || 'database');
  endpoint.searchParams.set('errorsTab', config.errorsTabName.trim() || 'medication error');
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
