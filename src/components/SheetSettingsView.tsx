import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Table2,
} from 'lucide-react';
import {
  FormularyColumnMapping,
  FormularyReference,
  KnownErrorColumnMapping,
  KnownErrorRule,
  SheetConnectionConfig,
  SheetSyncState,
} from '../types';
import { APPS_SCRIPT_SOURCE_CODE } from '../data/appsScriptTemplate';
import { LOCKED_WEB_APP_URL, validateWebAppUrl } from '../utils/sheetBridge';

interface SheetSettingsViewProps {
  config: SheetConnectionConfig;
  setConfig: React.Dispatch<React.SetStateAction<SheetConnectionConfig>>;
  syncState: SheetSyncState;
  onSyncNow: (overrideConfig?: SheetConnectionConfig) => Promise<void>;
  onResetToSample: () => void;
  formularyPreview: FormularyReference[];
  errorsPreview: KnownErrorRule[];
}

const FORMULARY_FIELDS: { key: keyof FormularyColumnMapping; label: string; required?: boolean }[] = [
  { key: 'drugName', label: 'Drug Name', required: true },
  { key: 'minDose', label: 'Min Dose' },
  { key: 'maxDose', label: 'Max Dose (Single / Range)' },
  { key: 'maxDailyDose', label: 'Max Daily Dose (per day)' },
  { key: 'doseUnit', label: 'Dose Unit' },
  { key: 'doseType', label: 'Dose Type (single / daily)' },
  { key: 'allowedFrequencies', label: 'Allowed Frequencies' },
  { key: 'maxDurationDays', label: 'Max Duration (Days)' },
  { key: 'commonDose', label: 'Common Dose' },
  { key: 'category', label: 'Category' },
  { key: 'indication', label: 'Indication' },
  { key: 'notes', label: 'Clinical Notes' },
];

const ERROR_FIELDS: { key: keyof KnownErrorColumnMapping; label: string; required?: boolean }[] = [
  { key: 'drugKeyword', label: 'Drug Keyword / Name', required: true },
  { key: 'wrongValue', label: 'Wrong / Detected Value', required: true },
  { key: 'correctValue', label: 'Correct Value / Action' },
  { key: 'jenisKesalahan', label: 'Error Type' },
  { key: 'attribute', label: 'Attribute (Dose / Freq / Form)' },
  { key: 'flagType', label: 'Flag Scope (Item / Sentence)' },
  { key: 'notes', label: 'Notes' },
];

export const SheetSettingsView: React.FC<SheetSettingsViewProps> = ({
  config,
  setConfig,
  syncState,
  onSyncNow,
  onResetToSample,
  formularyPreview,
  errorsPreview,
}) => {
  const [copied, setCopied] = useState(false);
  const [showCode, setShowCode] = useState(false);

  const webAppValidationError = config.webAppUrl.trim()
    ? validateWebAppUrl(config.webAppUrl)
    : null;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(APPS_SCRIPT_SOURCE_CODE);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleDownloadCode = () => {
    const blob = new Blob([APPS_SCRIPT_SOURCE_CODE], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Code.gs';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const updateFormularyMap = (field: keyof FormularyColumnMapping, value: string) => {
    setConfig((prev) => ({
      ...prev,
      formularyMapping: {
        ...prev.formularyMapping,
        [field]: value,
      },
    }));
  };

  const updateErrorsMap = (field: keyof KnownErrorColumnMapping, value: string) => {
    setConfig((prev) => ({
      ...prev,
      errorsMapping: {
        ...prev.errorsMapping,
        [field]: value,
      },
    }));
  };

  const hasSheetHeaders =
    syncState.databaseHeaders.length > 0 || syncState.errorsHeaders.length > 0;

  return (
    <div className="space-y-8 pb-16">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Google Sheet Settings
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Connect your Google Sheet in read-only mode via an Apps Script Web App URL. Works both here and when deployed to Vercel.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {config.sheetUrl.trim().startsWith('https://') && (
            <a
              href={config.sheetUrl.trim()}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Google Sheet</span>
            </a>
          )}
          <button
            type="button"
            onClick={onResetToSample}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Use Sample Data</span>
          </button>
        </div>
      </div>

      {/* Section 1: Connection Configuration */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Spreadsheet & Web App Bridge
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter your Apps Script Web App URL and the exact tab names for your drug database and medication errors.
            </p>
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {syncState.sourceMode === 'google_sheet' ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Connected{syncState.sheetTitle ? ` · ${syncState.sheetTitle}` : ''}
                </span>
              </span>
            ) : (
              <span>Using built-in sample data</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Apps Script Web App URL (Fixed / Permanent Sync)
              </label>
              {Boolean(LOCKED_WEB_APP_URL) && (
                <span className="text-[11px] font-mono text-emerald-700 font-semibold">
                  Locked via VITE_SHEET_WEBAPP_URL
                </span>
              )}
            </div>
            <input
              type="url"
              value={config.webAppUrl}
              readOnly={Boolean(LOCKED_WEB_APP_URL)}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, webAppUrl: e.target.value }))
              }
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="w-full px-3.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 read-only:bg-slate-50 read-only:text-slate-600"
            />
            {webAppValidationError ? (
              <p className="text-xs text-rose-600 mt-1.5">{webAppValidationError}</p>
            ) : (
              <p className="text-xs text-slate-500 mt-1.5">
                {LOCKED_WEB_APP_URL
                  ? 'Permanently locked for all users via Vercel environment variable VITE_SHEET_WEBAPP_URL.'
                  : 'Paste your /exec Web App URL once here (or set VITE_SHEET_WEBAPP_URL in Vercel so staff never need to enter it).'}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Google Sheet URL (Optional Quick Link)
            </label>
            <input
              type="url"
              value={config.sheetUrl}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, sheetUrl: e.target.value }))
              }
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="w-full px-3.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <p className="text-xs text-slate-500 mt-1.5">
              Saved locally so admins can jump straight to the spreadsheet.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Formulary Tab
            </label>
            <input
              type="text"
              value={config.databaseTabName}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, databaseTabName: e.target.value }))
              }
              placeholder="hctm formulary"
              className="w-full px-3.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Common Errors Tab
            </label>
            <input
              type="text"
              value={config.errorsTabName}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, errorsTabName: e.target.value }))
              }
              placeholder="common errors"
              className="w-full px-3.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Screening Rules Tab
            </label>
            <input
              type="text"
              value={config.screeningRulesTabName}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, screeningRulesTabName: e.target.value }))
              }
              placeholder="screening rules"
              className="w-full px-3.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Medication Errors Log Tab
            </label>
            <input
              type="text"
              value={config.loggedErrorsTabName}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, loggedErrorsTabName: e.target.value }))
              }
              placeholder="medication errors"
              className="w-full px-3.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={config.autoSyncOnLoad}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, autoSyncOnLoad: e.target.checked }))
              }
              className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>Automatically sync from Google Sheet when the app opens</span>
          </label>

          <button
            type="button"
            onClick={() => onSyncNow()}
            disabled={syncState.status === 'syncing' || !config.webAppUrl.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                syncState.status === 'syncing' ? 'animate-spin' : ''
              }`}
            />
            <span>
              {syncState.status === 'syncing'
                ? 'Syncing Sheet...'
                : 'Test Connection & Sync Now'}
            </span>
          </button>
        </div>

        {/* Sync Feedback Banner */}
        {syncState.status === 'error' && syncState.errorMessage && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3 text-xs text-rose-900">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Connection Error</p>
              <p>{syncState.errorMessage}</p>
            </div>
          </div>
        )}

        {syncState.status === 'connected' && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2 text-xs text-emerald-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>
                  Synced successfully from {syncState.sheetTitle || 'Google Sheet'}
                </span>
              </div>
              {syncState.lastSyncedAt && (
                <span className="font-mono text-emerald-800 tabular-nums">
                  {new Date(syncState.lastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <div className="text-emerald-900 flex flex-wrap gap-x-4 gap-y-1">
              <span className="tabular-nums">
                Formulary: <strong>{formularyPreview.length}</strong>
              </span>
              <span>·</span>
              <span className="tabular-nums">
                Common Errors: <strong>{errorsPreview.length}</strong>
              </span>
              <span>·</span>
              <span className="tabular-nums">
                Screening Rules: <strong>{syncState.screeningRulesCount ?? 0}</strong>
              </span>
              <span>·</span>
              <span className="tabular-nums">
                Logged Errors History: <strong>{syncState.loggedErrorsCount ?? 0}</strong>
              </span>
            </div>
            {syncState.availableTabs.length > 0 && (
              <p className="text-emerald-800">
                Tabs found in your sheet:{' '}
                <span className="font-mono">
                  {syncState.availableTabs.join(', ')}
                </span>
              </p>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Column Mapping */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2. Column Mapping
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Headers are auto-detected on sync. Adjust any dropdown below if your Google Sheet uses different column names.
            </p>
          </div>
          {!hasSheetHeaders && (
            <span className="text-xs text-slate-500">
              Sync a sheet above to load its column headers
            </span>
          )}
        </div>

        {!hasSheetHeaders ? (
          <div className="p-6 bg-slate-50 border border-slate-200 rounded-lg text-center space-y-2">
            <Table2 className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-xs font-medium text-slate-700">
              No live Google Sheet headers loaded yet
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Once you test your Web App URL above, every column header from your <code className="font-mono">{config.databaseTabName}</code> and <code className="font-mono">{config.errorsTabName}</code> tabs will appear here for mapping.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Database Tab Mapping */}
            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Database Tab ({config.databaseTabName})
                </h3>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {syncState.databaseHeaders.length} columns
                </span>
              </div>

              {syncState.databaseHeaders.length === 0 ? (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Tab &ldquo;{config.databaseTabName}&rdquo; was not found or has no header row. Available tabs: {syncState.availableTabs.join(', ') || 'none'}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {FORMULARY_FIELDS.map((field) => (
                    <div
                      key={field.key}
                      className="grid grid-cols-2 items-center gap-3 text-xs"
                    >
                      <label className="text-slate-700 font-medium">
                        {field.label}
                        {field.required && <span className="text-rose-600 ml-0.5">*</span>}
                      </label>
                      <select
                        value={config.formularyMapping[field.key]}
                        onChange={(e) => updateFormularyMap(field.key, e.target.value)}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                      >
                        <option value="">— Not mapped —</option>
                        {syncState.databaseHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Medication Error Tab Mapping */}
            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Medication Error Tab ({config.errorsTabName})
                </h3>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {syncState.errorsHeaders.length} columns
                </span>
              </div>

              {syncState.errorsHeaders.length === 0 ? (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Tab &ldquo;{config.errorsTabName}&rdquo; was not found or has no header row. Available tabs: {syncState.availableTabs.join(', ') || 'none'}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {ERROR_FIELDS.map((field) => (
                    <div
                      key={field.key}
                      className="grid grid-cols-2 items-center gap-3 text-xs"
                    >
                      <label className="text-slate-700 font-medium">
                        {field.label}
                        {field.required && <span className="text-rose-600 ml-0.5">*</span>}
                      </label>
                      <select
                        value={config.errorsMapping[field.key]}
                        onChange={(e) => updateErrorsMap(field.key, e.target.value)}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                      >
                        <option value="">— Not mapped —</option>
                        {syncState.errorsHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Section 3: Apps Script Bridge Setup & Vercel Guide */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              3. Apps Script Bridge Setup & Vercel Guide
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Deploy this read-only bridge inside your Google Sheet once. Any deployment on AI Studio or Vercel can then read your sheet live.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied Code.gs' : 'Copy Code.gs'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
            <p className="text-xs font-semibold text-slate-900">
              01. Paste into Code.gs
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Open your Google Sheet, click <strong>Extensions &gt; Apps Script</strong>, select all existing code (<code className="font-mono">Ctrl+A</code>), delete it, and paste the copied <code className="font-mono">Code.gs</code>.
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
            <p className="text-xs font-semibold text-slate-900">
              02. Deploy as Web App
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Click <strong>Deploy &gt; New deployment &gt; Web app</strong>. Set <em>Execute as</em> to <strong>Me</strong> and <em>Who has access</em> to <strong>Anyone</strong>, then copy the <code className="font-mono">/exec</code> URL.
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
            <p className="text-xs font-semibold text-slate-900">
              03. Works on Vercel
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Because this bridge serves read-only JSON over HTTPS <code className="font-mono">GET</code>, your deployed Vercel app reads your Google Sheet directly from the browser with zero server secrets.
            </p>
          </div>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowCode((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            {showCode ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>{showCode ? 'Hide Code.gs Source' : 'Preview Code.gs Source'}</span>
            <span className="text-slate-400 font-mono tabular-nums">
              ({APPS_SCRIPT_SOURCE_CODE.split('\n').length} lines)
            </span>
          </button>

          {showCode && (
            <div className="mt-3 bg-slate-900 rounded-lg border border-slate-800 p-4 overflow-x-auto max-h-96 overflow-y-auto">
              <pre className="font-mono text-xs text-slate-200 leading-relaxed">
                {APPS_SCRIPT_SOURCE_CODE}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
