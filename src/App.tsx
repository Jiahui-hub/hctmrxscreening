import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { ScreeningDashboard } from './components/ScreeningDashboard';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { AnalyticsView } from './components/AnalyticsView';
import { SheetSettingsView } from './components/SheetSettingsView';
import {
  AppTab,
  FormularyReference,
  KnownErrorRule,
  ScreenedPrescriptionResult,
  ReviewedException,
  SheetConnectionConfig,
  SheetSyncState,
} from './types';
import {
  INITIAL_FORMULARY_DATA,
  INITIAL_KNOWN_ERRORS_DATA,
  INITIAL_REVIEWED_EXCEPTIONS,
  SAMPLE_PRESCRIPTION_TEXTS,
} from './data/initialData';
import { screenFullPrescription } from './utils/screeningEngine';
import {
  autoDetectErrorsMapping,
  autoDetectFormularyMapping,
  fetchGoogleSheetBridge,
  loadSheetConfig,
  mapRowsToExceptions,
  mapRowsToFormulary,
  mapRowsToKnownErrors,
  saveSheetConfig,
} from './utils/sheetBridge';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('screen');

  // Core Databases (populated by built-in sample data or live Google Sheet)
  const [formulary, setFormulary] = useState<FormularyReference[]>(INITIAL_FORMULARY_DATA);
  const [knownErrors, setKnownErrors] = useState<KnownErrorRule[]>(INITIAL_KNOWN_ERRORS_DATA);
  const [exceptions, setExceptions] = useState<ReviewedException[]>(INITIAL_REVIEWED_EXCEPTIONS);

  // Google Sheet Connection State
  const [sheetConfig, setSheetConfig] = useState<SheetConnectionConfig>(() => loadSheetConfig());
  const [syncState, setSyncState] = useState<SheetSyncState>({
    status: 'idle',
    sourceMode: 'local_sample',
    sheetTitle: null,
    lastSyncedAt: null,
    errorMessage: null,
    availableTabs: [],
    databaseHeaders: [],
    errorsHeaders: [],
    rawDatabaseRows: [],
    rawErrorRows: [],
  });

  // Screened Results History & Toast Feedback
  const [results, setResults] = useState<ScreenedPrescriptionResult[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  // Persist Sheet Settings whenever updated
  useEffect(() => {
    saveSheetConfig(sheetConfig);
  }, [sheetConfig]);

  // Re-map raw Google Sheet rows live whenever column mapping changes
  useEffect(() => {
    if (syncState.sourceMode !== 'google_sheet') return;

    if (syncState.rawDatabaseRows.length > 0 && sheetConfig.formularyMapping.drugName) {
      const mappedDb = mapRowsToFormulary(
        syncState.rawDatabaseRows,
        sheetConfig.formularyMapping
      );
      setFormulary(mappedDb);
    }

    if (syncState.rawErrorRows.length > 0 && sheetConfig.errorsMapping.drugKeyword) {
      const mappedErr = mapRowsToKnownErrors(
        syncState.rawErrorRows,
        sheetConfig.errorsMapping
      );
      setKnownErrors(mappedErr);
    }
  }, [
    syncState.sourceMode,
    syncState.rawDatabaseRows,
    syncState.rawErrorRows,
    sheetConfig.formularyMapping,
    sheetConfig.errorsMapping,
  ]);

  const handleSyncSheet = useCallback(
    async (overrideConfig?: SheetConnectionConfig) => {
      const activeCfg = overrideConfig || sheetConfig;
      setSyncState((prev) => ({
        ...prev,
        status: 'syncing',
        errorMessage: null,
      }));

      try {
        const payload = await fetchGoogleSheetBridge(activeCfg);

        const dbHeaders = payload.database?.headers || [];
        const dbRows = payload.database?.rows || [];
        const errHeaders = payload.medicationErrors?.headers || [];
        const errRows = payload.medicationErrors?.rows || [];

        const nextFormularyMap = autoDetectFormularyMapping(
          dbHeaders,
          activeCfg.formularyMapping
        );
        const nextErrorsMap = autoDetectErrorsMapping(
          errHeaders,
          activeCfg.errorsMapping
        );

        const nextConfig: SheetConnectionConfig = {
          ...activeCfg,
          formularyMapping: nextFormularyMap,
          errorsMapping: nextErrorsMap,
        };
        setSheetConfig(nextConfig);

        const mappedDb = mapRowsToFormulary(dbRows, nextFormularyMap);
        const mappedErrors = mapRowsToKnownErrors(errRows, nextErrorsMap);
        const mappedExceptions =
          payload.exceptions?.found && payload.exceptions.rows.length > 0
            ? mapRowsToExceptions(payload.exceptions.rows)
            : null;

        setFormulary(mappedDb);
        setKnownErrors(mappedErrors);
        if (mappedExceptions) {
          setExceptions(mappedExceptions);
        }

        setSyncState({
          status: 'connected',
          sourceMode: 'google_sheet',
          sheetTitle: payload.sheetTitle || 'Google Sheet',
          lastSyncedAt: payload.syncedAt || new Date().toISOString(),
          errorMessage: null,
          availableTabs: payload.availableTabs || [],
          databaseHeaders: dbHeaders,
          errorsHeaders: errHeaders,
          rawDatabaseRows: dbRows,
          rawErrorRows: errRows,
        });

        showToast(
          `Synced ${mappedDb.length} drugs and ${mappedErrors.length} error rules from Google Sheet.`
        );
      } catch (err: any) {
        setSyncState((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: err?.message || 'Failed to connect to Google Sheet Web App.',
        }));
      }
    },
    [sheetConfig]
  );

  const handleResetToSample = () => {
    setFormulary(INITIAL_FORMULARY_DATA);
    setKnownErrors(INITIAL_KNOWN_ERRORS_DATA);
    setExceptions(INITIAL_REVIEWED_EXCEPTIONS);
    setSyncState({
      status: 'idle',
      sourceMode: 'local_sample',
      sheetTitle: null,
      lastSyncedAt: null,
      errorMessage: null,
      availableTabs: [],
      databaseHeaders: [],
      errorsHeaders: [],
      rawDatabaseRows: [],
      rawErrorRows: [],
    });
    showToast('Switched back to built-in sample formulary and error rules.');
  };

  // Initial load: run auto-sync if configured, and populate initial demo screening
  useEffect(() => {
    const initialResult = screenFullPrescription(
      SAMPLE_PRESCRIPTION_TEXTS[0].text,
      INITIAL_FORMULARY_DATA,
      INITIAL_KNOWN_ERRORS_DATA,
      INITIAL_REVIEWED_EXCEPTIONS
    );
    setResults([initialResult]);

    const saved = loadSheetConfig();
    if (saved.autoSyncOnLoad && saved.webAppUrl.trim()) {
      void handleSyncSheet(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddException = (
    exceptionData: Omit<ReviewedException, 'id' | 'dateAdded'>
  ) => {
    const newEx: ReviewedException = {
      id: 'ex-' + Date.now(),
      ...exceptionData,
      dateAdded: new Date().toISOString().slice(0, 10),
    };
    setExceptions((prev) => [newEx, ...prev]);
    showToast(
      `Exception added for ${newEx.rn || newEx.drugKeyword}. Future screenings will suppress this warning.`
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        syncState={syncState}
      />

      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-lg shadow-lg border border-slate-800 flex items-center gap-3 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        {activeTab === 'screen' && (
          <ScreeningDashboard
            formulary={formulary}
            knownErrors={knownErrors}
            exceptions={exceptions}
            results={results}
            setResults={setResults}
            onAddException={handleAddException}
            onNavigateToTab={setActiveTab}
            syncState={syncState}
            onSyncNow={() => handleSyncSheet()}
            hasWebAppUrl={Boolean(sheetConfig.webAppUrl.trim())}
          />
        )}

        {activeTab === 'knowledge' && (
          <KnowledgeBaseView
            formulary={formulary}
            setFormulary={setFormulary}
            knownErrors={knownErrors}
            setKnownErrors={setKnownErrors}
            exceptions={exceptions}
            setExceptions={setExceptions}
            syncState={syncState}
            config={sheetConfig}
            onSyncNow={() => handleSyncSheet()}
            onNavigateToTab={setActiveTab}
          />
        )}

        {activeTab === 'analytics' && <AnalyticsView results={results} />}

        {activeTab === 'settings' && (
          <SheetSettingsView
            config={sheetConfig}
            setConfig={setSheetConfig}
            syncState={syncState}
            onSyncNow={handleSyncSheet}
            onResetToSample={handleResetToSample}
            formularyPreview={formulary}
            errorsPreview={knownErrors}
          />
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 text-slate-500 text-xs py-5 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-medium text-slate-700">
            MedScreen · Clinical Prescription Verification
          </span>
          <span>Read-only Google Sheets bridge · Vercel compatible</span>
        </div>
      </footer>
    </div>
  );
}
