import React, { useState } from 'react';
import {
  Search,
  Plus,
  Download,
  RefreshCw,
  Trash2,
  Edit3,
  X,
  Info,
} from 'lucide-react';
import {
  AppTab,
  DrugClassTag,
  FormularyReference,
  JiaDraftRule,
  KnownErrorAttribute,
  KnownErrorFlagType,
  KnownErrorRule,
  ReviewedException,
  SheetConnectionConfig,
  SheetSyncState,
} from '../types';
import {
  exportFormularyToExcel,
  exportKnownErrorsToExcel,
} from '../utils/excelExporter';
import { normalizeDrugName, shortenDrugDisplayName } from '../utils/screeningEngine';

const CLASS_STYLES: Record<DrugClassTag, { label: string; dot: string; text: string; bg: string }> = {
  Extemp: { label: 'Extemp · Syrup', dot: 'bg-blue-600', text: 'text-blue-800', bg: 'bg-blue-50 border-blue-200' },
  Floorstock: { label: 'Floorstock', dot: 'bg-rose-600', text: 'text-rose-800', bg: 'bg-rose-50 border-rose-200' },
};

interface KnowledgeBaseViewProps {
  formulary: FormularyReference[];
  setFormulary: React.Dispatch<React.SetStateAction<FormularyReference[]>>;
  knownErrors: KnownErrorRule[];
  setKnownErrors: React.Dispatch<React.SetStateAction<KnownErrorRule[]>>;
  jiaDraftRules: JiaDraftRule[];
  exceptions: ReviewedException[];
  setExceptions: React.Dispatch<React.SetStateAction<ReviewedException[]>>;
  syncState: SheetSyncState;
  config: SheetConnectionConfig;
  onSyncNow: () => Promise<void>;
  onNavigateToTab: (tab: AppTab) => void;
}

type KnowledgeSection = 'database' | 'errors' | 'jiaDraft' | 'exceptions';

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  formulary,
  setFormulary,
  knownErrors,
  setKnownErrors,
  jiaDraftRules,
  exceptions,
  setExceptions,
  syncState,
  config,
  onSyncNow,
}) => {
  const [section, setSection] = useState<KnowledgeSection>('database');
  const [searchQuery, setSearchQuery] = useState('');

  // Local edit modal state (used when in local sample mode or for local exceptions)
  const [showRefModal, setShowRefModal] = useState(false);
  const [editingRef, setEditingRef] = useState<FormularyReference | null>(null);
  const [refForm, setRefForm] = useState({
    drugName: '',
    brandName: '',
    formulation: '',
    minDose: 0,
    maxDose: 0,
    maxDailyDose: 0,
    doseUnit: 'MG',
    allowedFrequencies: 'OD, BD',
    maxDurationDays: 30,
    category: 'B',
    indication: '',
    notes: '',
  });

  const [showErrModal, setShowErrModal] = useState(false);
  const [errForm, setErrForm] = useState({
    flagType: 'Item' as KnownErrorFlagType,
    drugKeyword: '',
    attribute: 'Frequency' as KnownErrorAttribute,
    wrongValue: '',
    correctValue: '',
    jenisKesalahan: 'Wrong dosing schedule-Frequency',
    notes: '',
  });

  const [showExModal, setShowExModal] = useState(false);
  const [exForm, setExForm] = useState({
    scope: 'This Patient Only' as 'This Patient Only' | 'All Patients',
    rn: '',
    drugKeyword: '',
    jenisKesalahan: 'Any',
    reason: '',
  });

  const isSheetReadOnly = syncState.sourceMode === 'google_sheet';

  const filteredFormulary = formulary.filter((item) => {
    const q = searchQuery.toLowerCase();
    return (
      item.drugName.toLowerCase().includes(q) ||
      (item.brandName || '').toLowerCase().includes(q) ||
      (item.formulation || '').toLowerCase().includes(q) ||
      (item.doseUnit || '').toLowerCase().includes(q) ||
      (item.notes || '').toLowerCase().includes(q)
    );
  });

  const filteredErrors = knownErrors.filter(
    (rule) =>
      rule.drugKeyword.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rule.wrongValue.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rule.jenisKesalahan.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredExceptions = exceptions.filter(
    (ex) =>
      ex.drugKeyword.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ex.rn.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ex.reason.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredJiaRules = jiaDraftRules.filter(
    (r) =>
      (r.item || r.drugKeyword).toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.rules || r.correctGuidance || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.justification || r.notes || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const openAddRef = () => {
    setEditingRef(null);
    setRefForm({
      drugName: '',
      brandName: '',
      formulation: '',
      minDose: 0,
      maxDose: 0,
      maxDailyDose: 0,
      doseUnit: 'MG',
      allowedFrequencies: 'OD, BD',
      maxDurationDays: 30,
      category: 'B',
      indication: '',
      notes: '',
    });
    setShowRefModal(true);
  };

  const openEditRef = (ref: FormularyReference) => {
    setEditingRef(ref);
    setRefForm({
      drugName: ref.drugName,
      brandName: ref.brandName || '',
      formulation: ref.formulation || '',
      minDose: ref.minDose,
      maxDose: ref.maxDose,
      maxDailyDose: ref.maxDailyDose || 0,
      doseUnit: ref.doseUnit,
      allowedFrequencies: (ref.allowedFrequencies || []).join(', '),
      maxDurationDays: ref.maxDurationDays,
      category: ref.category,
      indication: ref.indication,
      notes: ref.notes || '',
    });
    setShowRefModal(true);
  };

  const handleSaveRef = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refForm.drugName.trim()) return;
    const freqs = refForm.allowedFrequencies
      .split(/[,|\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    if (editingRef) {
      setFormulary((prev) =>
        prev.map((item) =>
          item.id === editingRef.id
            ? {
                ...item,
                drugName: refForm.drugName.trim(),
                brandName: refForm.brandName.trim() || undefined,
                formulation: refForm.formulation.trim() || undefined,
                normalizedName: normalizeDrugName(refForm.drugName),
                minDose: Number(refForm.minDose) || 0,
                maxDose: Number(refForm.maxDose) || 0,
                maxDailyDose: Number(refForm.maxDailyDose) > 0 ? Number(refForm.maxDailyDose) : undefined,
                doseUnit: refForm.doseUnit.toUpperCase(),
                allowedFrequencies: freqs,
                maxDurationDays: Number(refForm.maxDurationDays) || 30,
                category: refForm.category,
                indication: refForm.indication,
                notes: refForm.notes,
              }
            : item
        )
      );
    } else {
      setFormulary((prev) => [
        {
          id: `ref-${Date.now()}`,
          drugName: refForm.drugName.trim(),
          brandName: refForm.brandName.trim() || undefined,
          formulation: refForm.formulation.trim() || undefined,
          normalizedName: normalizeDrugName(refForm.drugName),
          minDose: Number(refForm.minDose) || 0,
          maxDose: Number(refForm.maxDose) || 0,
          maxDailyDose: Number(refForm.maxDailyDose) > 0 ? Number(refForm.maxDailyDose) : undefined,
          doseUnit: refForm.doseUnit.toUpperCase(),
          doseType: 'single',
          allowedFrequencies: freqs,
          maxDurationDays: Number(refForm.maxDurationDays) || 30,
          category: refForm.category,
          indication: refForm.indication,
          notes: refForm.notes,
        },
        ...prev,
      ]);
    }
    setShowRefModal(false);
  };

  const handleSaveError = (e: React.FormEvent) => {
    e.preventDefault();
    if (!errForm.drugKeyword.trim() || !errForm.wrongValue.trim()) return;
    setKnownErrors((prev) => [
      {
        id: `err-${Date.now()}`,
        ...errForm,
        drugKeyword: errForm.drugKeyword.trim().toUpperCase(),
      },
      ...prev,
    ]);
    setErrForm({
      flagType: 'Item',
      drugKeyword: '',
      attribute: 'Frequency',
      wrongValue: '',
      correctValue: '',
      jenisKesalahan: 'Wrong dosing schedule-Frequency',
      notes: '',
    });
    setShowErrModal(false);
  };

  const handleSaveException = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exForm.drugKeyword.trim() && !exForm.rn.trim()) return;
    setExceptions((prev) => [
      {
        id: `ex-${Date.now()}`,
        ...exForm,
        drugKeyword: exForm.drugKeyword.trim().toUpperCase(),
        dateAdded: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
    setExForm({
      scope: 'This Patient Only',
      rn: '',
      drugKeyword: '',
      jenisKesalahan: 'Any',
      reason: '',
    });
    setShowExModal(false);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Reference &amp; Error Knowledge Base
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            View the drug dosage bounds, detected medication error patterns, and reviewed exceptions used during screening.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {section === 'database' && (
            <button
              type="button"
              onClick={() => exportFormularyToExcel(formulary)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Database</span>
            </button>
          )}
          {section === 'errors' && (
            <button
              type="button"
              onClick={() => exportKnownErrorsToExcel(knownErrors)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Errors</span>
            </button>
          )}

          {isSheetReadOnly && section !== 'exceptions' ? (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncState.status === 'syncing'}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncState.status === 'syncing' ? 'animate-spin' : ''}`}
              />
              <span>Refresh from Sheet</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (section === 'database') openAddRef();
                else if (section === 'errors') setShowErrModal(true);
                else setShowExModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {section === 'database'
                  ? 'Add Drug'
                  : section === 'errors'
                  ? 'Add Error Rule'
                  : 'Add Exception'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Live Google Sheet Read-Only Notice */}
      {isSheetReadOnly && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <Info className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              Synced live from Google Sheet tabs{' '}
              <code className="font-mono font-semibold text-slate-900">
                {config.databaseTabName}
              </code>
              ,{' '}
              <code className="font-mono font-semibold text-slate-900">
                {config.errorsTabName}
              </code>
              , and{' '}
              <code className="font-mono font-semibold text-slate-900">
                {config.screeningRulesTabName}
              </code>
              . Update rows in Google Sheets and click Refresh.
            </span>
          </div>
        </div>
      )}

      {/* Segmented Section Switcher & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => {
              setSection('database');
              setSearchQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              section === 'database'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            HCTM Formulary ({formulary.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('errors');
              setSearchQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              section === 'errors'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Common Errors ({knownErrors.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('jiaDraft');
              setSearchQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              section === 'jiaDraft'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Screening Rules ({jiaDraftRules.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('exceptions');
              setSearchQuery('');
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              section === 'exceptions'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Exceptions ({exceptions.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 w-56"
            />
          </div>

        </div>
      </div>

      {/* Section Content */}
      {section === 'database' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 whitespace-nowrap">
                  <th className="py-2.5 px-4">Drug Name</th>
                  <th className="py-2.5 px-3">Brand Name</th>
                  <th className="py-2.5 px-3">Formulation</th>
                  <th className="py-2.5 px-3 text-right">Dose Min</th>
                  <th className="py-2.5 px-3 text-right">Dose Max</th>
                  <th className="py-2.5 px-3">Unit</th>
                  <th className="py-2.5 px-3">Frequency</th>
                  <th className="py-2.5 px-3 text-right">Max Dose (/day)</th>
                  <th className="py-2.5 px-4">Notes (for screening)</th>
                  {!isSheetReadOnly && <th className="py-2.5 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {syncState.status === 'syncing' ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={isSheetReadOnly ? 9 : 10} className="py-3 px-4">
                        <div className="h-4 bg-slate-100 rounded animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : filteredFormulary.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isSheetReadOnly ? 9 : 10}
                      className="py-10 text-center text-slate-500"
                    >
                      No formulary entries match your search.
                    </td>
                  </tr>
                ) : (
                  filteredFormulary.map((item) => {
                    const cls =
                      item.drugClass === 'Extemp' || item.drugClass === 'Floorstock'
                        ? CLASS_STYLES[item.drugClass]
                        : null;
                    const maxDailyDisplay =
                      item.maxDailyDose && item.maxDailyDose > 0
                        ? `${item.maxDailyDose} ${item.doseUnit}`
                        : item.doseType === 'daily_total' && item.maxDose > 0
                        ? `${item.maxDose} ${item.doseUnit}`
                        : '—';
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td
                          className="py-2 px-4 font-semibold text-slate-900 whitespace-nowrap max-w-[340px]"
                          title={item.drugName}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="truncate">{shortenDrugDisplayName(item.drugName)}</span>
                            {cls && (
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border shrink-0 whitespace-nowrap ${cls.bg} ${cls.text}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${cls.dot}`} />
                                <span>{cls.label}</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className="py-2 px-3 text-slate-600 whitespace-nowrap max-w-[180px] truncate"
                          title={item.brandName || ''}
                        >
                          {item.brandName || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                          {item.formulation || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {item.minDose > 0 ? item.minDose : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {item.maxDose > 0 ? item.maxDose : '—'}
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-600">
                          {item.doseUnit || '—'}
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap">
                          {(item.allowedFrequencies || []).join(', ') || 'Any'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 font-semibold">
                          {maxDailyDisplay}
                        </td>
                        <td
                          className="py-2 px-4 text-slate-600 max-w-[280px] truncate whitespace-nowrap"
                          title={item.notes || ''}
                        >
                          {item.notes || '—'}
                        </td>
                        {!isSheetReadOnly && (
                          <td className="py-2 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditRef(item)}
                              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              aria-label={`Edit ${item.drugName}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormulary((prev) => prev.filter((f) => f.id !== item.id))
                              }
                              className="p-1 text-slate-500 hover:text-rose-600 ml-1 cursor-pointer"
                              aria-label={`Delete ${item.drugName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'errors' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <th className="py-2.5 px-4">Drug Keyword</th>
                  <th className="py-2.5 px-4">Attribute</th>
                  <th className="py-2.5 px-4">Wrong Value</th>
                  <th className="py-2.5 px-4">Correct Value</th>
                  <th className="py-2.5 px-4">Error Type</th>
                  <th className="py-2.5 px-4">Notes</th>
                  {!isSheetReadOnly && <th className="py-2.5 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {syncState.status === 'syncing' ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={isSheetReadOnly ? 6 : 7} className="py-3 px-4">
                        <div className="h-4 bg-slate-100 rounded animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : filteredErrors.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isSheetReadOnly ? 6 : 7}
                      className="py-10 text-center text-slate-500"
                    >
                      No medication error rules match your search.
                    </td>
                  </tr>
                ) : (
                  filteredErrors.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        {rule.drugKeyword}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {rule.flagType} · {rule.attribute}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-rose-700 font-medium">
                        {rule.wrongValue}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-emerald-700 font-medium">
                        {rule.correctValue}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{rule.jenisKesalahan}</td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">
                        {rule.notes || '—'}
                      </td>
                      {!isSheetReadOnly && (
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setKnownErrors((prev) => prev.filter((r) => r.id !== rule.id))
                            }
                            className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                            aria-label={`Delete rule for ${rule.drugKeyword}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'jiaDraft' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 whitespace-nowrap">
                  <th className="py-2.5 px-4">Item</th>
                  <th className="py-2.5 px-4">Rules</th>
                  <th className="py-2.5 px-4">Justification</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {filteredJiaRules.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-slate-500">
                      No rules loaded from <code className="font-mono">{config.screeningRulesTabName}</code> yet. Standard 0.25 tablet/capsule increment rules remain active automatically.
                    </td>
                  </tr>
                ) : (
                  filteredJiaRules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {rule.item || rule.drugKeyword}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">
                        {rule.rules ||
                          rule.correctGuidance ||
                          (rule.allowedIncrements ? rule.allowedIncrements.join(', ') : rule.wrongPattern) ||
                          '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {rule.justification || rule.notes || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'exceptions' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <th className="py-2.5 px-4">Scope</th>
                  <th className="py-2.5 px-4 font-mono">Patient RN</th>
                  <th className="py-2.5 px-4">Drug Keyword</th>
                  <th className="py-2.5 px-4">Suppressed Error Type</th>
                  <th className="py-2.5 px-4">Reason</th>
                  <th className="py-2.5 px-4 font-mono">Added</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {filteredExceptions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No reviewed exceptions configured yet.
                    </td>
                  </tr>
                ) : (
                  filteredExceptions.map((ex) => (
                    <tr key={ex.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-medium">{ex.scope}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{ex.rn || 'All'}</td>
                      <td className="py-2.5 px-4 font-semibold">{ex.drugKeyword || 'Any'}</td>
                      <td className="py-2.5 px-4">{ex.jenisKesalahan}</td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">{ex.reason}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                        {ex.dateAdded}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setExceptions((prev) => prev.filter((item) => item.id !== ex.id))
                          }
                          className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                          aria-label="Delete exception"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Add/Edit Local Drug Reference */}
      {showRefModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveRef}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingRef ? 'Edit Drug Reference' : 'Add Drug Reference'}
              </h3>
              <button
                type="button"
                onClick={() => setShowRefModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Drug Name</label>
                <input
                  required
                  value={refForm.drugName}
                  onChange={(e) => setRefForm((p) => ({ ...p, drugName: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Brand Name</label>
                <input
                  value={refForm.brandName}
                  onChange={(e) => setRefForm((p) => ({ ...p, brandName: e.target.value }))}
                  placeholder="e.g. Bonjela, Difflam, Dexilant"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Formulation</label>
                <input
                  value={refForm.formulation}
                  onChange={(e) => setRefForm((p) => ({ ...p, formulation: e.target.value }))}
                  placeholder="e.g. Gargle, Throat Spray, Cap 30mg"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Dose_min</label>
                <input
                  type="number"
                  step="any"
                  value={refForm.minDose}
                  onChange={(e) => setRefForm((p) => ({ ...p, minDose: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Dose_max</label>
                <input
                  type="number"
                  step="any"
                  value={refForm.maxDose}
                  onChange={(e) => setRefForm((p) => ({ ...p, maxDose: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Dose_unit</label>
                <input
                  value={refForm.doseUnit}
                  onChange={(e) => setRefForm((p) => ({ ...p, doseUnit: e.target.value }))}
                  placeholder="MG / G / MCG / ML"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Max_Dose (/day)</label>
                <input
                  type="number"
                  step="any"
                  value={refForm.maxDailyDose}
                  onChange={(e) =>
                    setRefForm((p) => ({ ...p, maxDailyDose: Number(e.target.value) }))
                  }
                  placeholder="Max daily dose (dose × freq)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Frequency</label>
                <input
                  value={refForm.allowedFrequencies}
                  onChange={(e) =>
                    setRefForm((p) => ({ ...p, allowedFrequencies: e.target.value }))
                  }
                  placeholder="OD, BD, TDS, QID"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">notes (for screening)</label>
                <input
                  value={refForm.notes}
                  onChange={(e) => setRefForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="e.g. Extemp (syrup available), Floorstock"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRefModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Local Error Rule */}
      {showErrModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveError}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Add Error Rule</h3>
              <button
                type="button"
                onClick={() => setShowErrModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Drug Keyword</label>
                <input
                  required
                  value={errForm.drugKeyword}
                  onChange={(e) => setErrForm((p) => ({ ...p, drugKeyword: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Attribute</label>
                <select
                  value={errForm.attribute}
                  onChange={(e) =>
                    setErrForm((p) => ({ ...p, attribute: e.target.value as KnownErrorAttribute }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="Frequency">Frequency</option>
                  <option value="Dose">Dose</option>
                  <option value="Form">Form</option>
                  <option value="Text">Text</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Wrong Value</label>
                <input
                  required
                  value={errForm.wrongValue}
                  onChange={(e) => setErrForm((p) => ({ ...p, wrongValue: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Correct Value</label>
                <input
                  value={errForm.correctValue}
                  onChange={(e) => setErrForm((p) => ({ ...p, correctValue: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Error Type</label>
                <input
                  value={errForm.jenisKesalahan}
                  onChange={(e) => setErrForm((p) => ({ ...p, jenisKesalahan: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowErrModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
              >
                Save Rule
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Exception */}
      {showExModal && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveException}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Add Reviewed Exception</h3>
              <button
                type="button"
                onClick={() => setShowExModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Scope</label>
                <select
                  value={exForm.scope}
                  onChange={(e) =>
                    setExForm((p) => ({
                      ...p,
                      scope: e.target.value as 'This Patient Only' | 'All Patients',
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="This Patient Only">This Patient Only</option>
                  <option value="All Patients">All Patients</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Patient RN</label>
                <input
                  value={exForm.rn}
                  onChange={(e) => setExForm((p) => ({ ...p, rn: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Drug Keyword</label>
                <input
                  value={exForm.drugKeyword}
                  onChange={(e) => setExForm((p) => ({ ...p, drugKeyword: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Error Type</label>
                <input
                  value={exForm.jenisKesalahan}
                  onChange={(e) => setExForm((p) => ({ ...p, jenisKesalahan: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Clinical Reason</label>
                <input
                  value={exForm.reason}
                  onChange={(e) => setExForm((p) => ({ ...p, reason: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
              >
                Save Exception
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
