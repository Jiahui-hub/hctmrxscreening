/**
 * Medication Screening Assistant - Type Definitions
 */

export type AppTab = 'screen' | 'knowledge' | 'analytics' | 'settings';

export type ScreeningOutcomeType =
  | 'NORMAL'
  | 'UNUSUAL'
  | 'KNOWN_ERROR_PATTERN'
  | 'UNABLE_TO_INTERPRET';

export type DoseType = 'single' | 'daily_total';

export type DrugClassTag = 'Extemp' | 'Floorstock';

export interface FormularyReference {
  id: string;
  drugName: string;
  brandName?: string;
  formulation?: string;
  formGroup?: string | null;
  strengthMg?: number | null;
  normalizedName: string;
  minDose: number;
  maxDose: number;
  maxDailyDose?: number;
  doseUnit: string;
  doseType: DoseType;
  allowedFrequencies: string[];
  maxDurationDays: number;
  category: string;
  indication: string;
  commonDose?: string;
  drugClass?: DrugClassTag | null;
  notes?: string;
  updatedAt?: string;
}

export interface JiaDraftRule {
  id: string;
  drugKeyword: string;
  formScope: string;
  ruleType: 'increment' | 'forbidden_pattern' | 'note';
  allowedIncrements?: number[];
  stepIncrement?: number;
  wrongPattern?: string;
  correctGuidance?: string;
  notes?: string;
  item?: string;
  rules?: string;
  justification?: string;
}

export interface LoggedMedicationError {
  id: string;
  date: string;
  rn: string;
  patientName: string;
  ward: string;
  drugName: string;
  prescribedRegimen: string;
  outcome: ScreeningOutcomeType;
  errorType: string;
  details: string;
  commonDose?: string;
  drugClass?: DrugClassTag | null;
  pharmacistDecision?: string;
}

export type KnownErrorFlagType = 'Item' | 'Sentence';
export type KnownErrorAttribute = 'Frequency' | 'Dose' | 'Form' | 'Text';

export interface KnownErrorRule {
  id: string;
  flagType: KnownErrorFlagType;
  drugKeyword: string;
  attribute: KnownErrorAttribute;
  wrongValue: string;
  correctValue: string;
  jenisKesalahan: string;
  notes?: string;
  updatedAt?: string;
}

export interface PrescribedItem {
  itemNo: string;
  drugName: string;
  kategori?: string | null;
  doseValue: number;
  doseUnit: string;
  doseMg: number | null;
  freqTimes: number;
  freqCode: string;
  durationValue: number;
  durationUnit: string;
  dispensedQty: number | null;
  dispensedDays?: number | null;
  dispensedUnit?: string | null;
  rawLine: string;
}

export interface PrescriptionPatient {
  nama: string;
  rn: string;
  ward: string;
  tarikh: string;
}

export interface FindingDetail {
  field: 'dose' | 'frequency' | 'duration' | 'quantity' | 'known_error' | 'uninterpretable' | 'match' | 'definite_rule' | 'drug_class';
  prescribedValue: string;
  referenceValue?: string;
  rationale: string;
}

export interface ScreeningFinding {
  outcome: ScreeningOutcomeType;
  jenisKesalahan: string;
  keterangan: string;
  details: FindingDetail[];
}

export interface ScreenedItemResult {
  item: PrescribedItem;
  outcome: ScreeningOutcomeType;
  findings: ScreeningFinding[];
  matchedReference?: FormularyReference | null;
  matchedRule?: KnownErrorRule | null;
  drugClass?: DrugClassTag | null;
  commonDoseSummary?: string | null;
  pharmacistDecision?: 'Confirmed' | 'Accepted' | 'Rejected' | 'Modified' | 'Pending' | string;
  pharmacistNotes?: string;
}

export interface ScreenedPrescriptionResult {
  id: string;
  patient: PrescriptionPatient;
  items: ScreenedItemResult[];
  overallOutcome: ScreeningOutcomeType;
  screenedAt: string;
  sourceFile?: string;
}

export interface ReviewedException {
  id: string;
  scope: 'This Patient Only' | 'All Patients';
  rn: string;
  drugKeyword: string;
  jenisKesalahan: string;
  reason: string;
  dateAdded: string;
}

export interface OutcomeStats {
  totalPrescriptions: number;
  totalMedicationLines: number;
  outcomesCount: Record<ScreeningOutcomeType, number>;
  outcomesPercentage: Record<ScreeningOutcomeType, number>;
  jenisKesalahanBreakdown: Record<string, number>;
  topFlaggedDrugs: { drugName: string; count: number; primaryOutcome: ScreeningOutcomeType }[];
  wardBreakdown: { ward: string; normal: number; unusual: number; knownError: number; uninterpretable: number }[];
}

export interface FormularyColumnMapping {
  drugName: string;
  brandName: string;
  formulation: string;
  minDose: string;
  maxDose: string;
  maxDailyDose: string;
  doseUnit: string;
  doseType: string;
  allowedFrequencies: string;
  maxDurationDays: string;
  category: string;
  indication: string;
  commonDose: string;
  notes: string;
}

export interface KnownErrorColumnMapping {
  flagType: string;
  drugKeyword: string;
  attribute: string;
  wrongValue: string;
  correctValue: string;
  jenisKesalahan: string;
  notes: string;
}

export interface SheetConnectionConfig {
  sheetUrl: string;
  webAppUrl: string;
  databaseTabName: string;
  errorsTabName: string;
  screeningRulesTabName: string;
  loggedErrorsTabName: string;
  exceptionsTabName: string;
  autoSyncOnLoad: boolean;
  formularyMapping: FormularyColumnMapping;
  errorsMapping: KnownErrorColumnMapping;
}

export interface SheetSyncState {
  status: 'idle' | 'syncing' | 'connected' | 'error';
  sourceMode: 'local_sample' | 'google_sheet';
  sheetTitle: string | null;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  availableTabs: string[];
  databaseHeaders: string[];
  errorsHeaders: string[];
  rawDatabaseRows: Record<string, unknown>[];
  rawErrorRows: Record<string, unknown>[];
  screeningRulesCount?: number;
  loggedErrorsCount?: number;
  isLockedUrl?: boolean;
}
