import React, { useState } from 'react';
import {
  Upload,
  FileText,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Info,
  Download,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AppTab,
  DrugClassTag,
  FormularyReference,
  JiaDraftRule,
  KnownErrorRule,
  ScreenedPrescriptionResult,
  ScreeningOutcomeType,
  ReviewedException,
  SheetSyncState,
} from '../types';
import {
  screenBatchPrescriptions,
  splitPrescriptionBlocks,
  parseMedicationLines,
  shortenDrugDisplayName,
} from '../utils/screeningEngine';
import {
  extractDocumentInBrowser,
  ExtractionProgress,
} from '../utils/browserPdfExtractor';
import { SAMPLE_PRESCRIPTION_TEXTS } from '../data/initialData';
import { exportScreeningResultsToExcel } from '../utils/excelExporter';

const CLASS_BADGE_STYLES: Record<DrugClassTag, { label: string; classes: string; dot: string }> = {
  Extemp: {
    label: 'Blue · Extemp (Syrup)',
    classes: 'text-blue-800 bg-blue-50 border-blue-200',
    dot: 'bg-blue-600',
  },
  Floorstock: {
    label: 'Red · Floorstock',
    classes: 'text-rose-800 bg-rose-50 border-rose-200',
    dot: 'bg-rose-600',
  },
};

interface ScreeningDashboardProps {
  formulary: FormularyReference[];
  knownErrors: KnownErrorRule[];
  jiaDraftRules: JiaDraftRule[];
  exceptions: ReviewedException[];
  results: ScreenedPrescriptionResult[];
  setResults: React.Dispatch<React.SetStateAction<ScreenedPrescriptionResult[]>>;
  onResultsScreened?: (newResults: ScreenedPrescriptionResult[]) => void;
  onAddException: (exception: Omit<ReviewedException, 'id' | 'dateAdded'>) => void;
  onNavigateToTab: (tab: AppTab) => void;
  syncState: SheetSyncState;
  onSyncNow: () => Promise<void>;
  hasWebAppUrl: boolean;
}

export const ScreeningDashboard: React.FC<ScreeningDashboardProps> = ({
  formulary,
  knownErrors,
  jiaDraftRules,
  exceptions,
  results,
  setResults,
  onResultsScreened,
  onAddException,
  onNavigateToTab,
  syncState,
  onSyncNow,
  hasWebAppUrl,
}) => {
  const [inputMode, setInputMode] = useState<'text' | 'pdf'>('text');
  const [rawText, setRawText] = useState<string>(SAMPLE_PRESCRIPTION_TEXTS[0].text);
  const [selectedPresetIndex, setSelectedPresetIndex] = useState<number>(0);
  const [isOcrLoading, setIsOcrLoading] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [extractionMode, setExtractionMode] = useState<'free' | 'gemini'>('free');
  const [ocrProgress, setOcrProgress] = useState<ExtractionProgress | null>(null);
  const [pendingManualReview, setPendingManualReview] = useState<{
    filename: string;
    text: string;
    note: string;
    file?: File;
  } | null>(null);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [filterOutcome, setFilterOutcome] = useState<string>('ISSUES');
  const [expandedPassedRxIds, setExpandedPassedRxIds] = useState<Record<string, boolean>>({});
  const [cleanPrescriptionNotice, setCleanPrescriptionNotice] = useState<{
    patientName: string;
    itemCount: number;
  } | null>(null);

  const handleSelectPreset = (index: number) => {
    setSelectedPresetIndex(index);
    setRawText(SAMPLE_PRESCRIPTION_TEXTS[index].text);
  };

  const recordScreenedResults = (newResults: ScreenedPrescriptionResult[]) => {
    if (newResults.length === 0) return;
    setResults((prev) => [...newResults, ...prev]);
    onResultsScreened?.(newResults);

    const totalItems = newResults.reduce((acc, r) => acc + r.items.length, 0);
    const totalIssues = newResults.reduce(
      (acc, r) => acc + r.items.filter((i) => i.outcome !== 'NORMAL').length,
      0
    );

    if (totalIssues === 0 && totalItems > 0) {
      const label =
        newResults.length === 1
          ? newResults[0].patient.nama
          : `${newResults.length} prescriptions`;
      setCleanPrescriptionNotice({
        patientName: label,
        itemCount: totalItems,
      });
    } else {
      setCleanPrescriptionNotice(null);
    }
  };

  const handleRunScreening = () => {
    if (!rawText.trim()) return;
    const batch = screenBatchPrescriptions(
      rawText,
      formulary,
      knownErrors,
      exceptions,
      jiaDraftRules
    );
    recordScreenedResults(batch);
  };

  const inferMimeType = (file: File): string => {
    if (file.type) return file.type;
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) return 'application/pdf';
    if (name.endsWith('.png')) return 'image/png';
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
    if (name.endsWith('.webp')) return 'image/webp';
    if (name.endsWith('.txt')) return 'text/plain';
    return 'application/pdf';
  };

  const runGeminiServerOcr = async (file: File) => {
    const maxBytes = 4.2 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new Error(
        `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB, which exceeds Vercel's ~4.5 MB server upload limit. Switch to Free Browser Extract to process large PDFs directly in your browser.`
      );
    }

    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const resultStr = String(e.target?.result || '');
        const commaIdx = resultStr.indexOf(',');
        if (commaIdx === -1) {
          reject(new Error('Failed to encode file data.'));
          return;
        }
        resolve(resultStr.slice(commaIdx + 1));
      };
      reader.onerror = () => reject(new Error('Failed to read the selected file.'));
      reader.readAsDataURL(file);
    });

    const response = await fetch('/api/ocr-extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64Data,
        mimeType: inferMimeType(file),
        filename: file.name,
      }),
    });

    const rawResponseText = await response.text();
    let resData: any = null;
    try {
      resData = JSON.parse(rawResponseText);
    } catch {
      if (response.status === 413) {
        throw new Error(
          'PDF or image exceeds the serverless upload size limit (~4.5 MB on Vercel). Use Free Browser Extract instead.'
        );
      }
      throw new Error(
        `OCR endpoint returned HTTP ${response.status}. Use Free Browser Extract to read PDFs with zero server or API key setup.`
      );
    }

    if (!response.ok || !resData?.success) {
      const detail =
        resData?.details && resData.details !== resData?.error ? ` (${resData.details})` : '';
      throw new Error(`${resData?.error || 'Failed to extract text from document.'}${detail}`);
    }

    const ocrData = resData.data;
    const meds = Array.isArray(ocrData?.medications) ? ocrData.medications : [];
    if (meds.length === 0) {
      setPendingManualReview({
        filename: file.name,
        text: rawText,
        note: 'No numbered medication lines were returned by Gemini OCR. Edit or paste prescription lines below and click Screen Edited Text.',
        file,
      });
      return;
    }

    const formattedText = `Nama : ${ocrData.patient?.nama || 'Extracted Patient'}
MRN : ${ocrData.patient?.rn || 'N/A'}
Wad : ${ocrData.patient?.ward || 'General Ward'}
Tarikh : ${ocrData.patient?.tarikh || new Date().toLocaleDateString('en-GB')}

${meds
  .map((m: any, idx: number) => {
    const doseVal = Number(m.doseValue) || 1;
    const freqTimes = Number(m.freqTimes) || 1;
    const durationVal = Number(m.durationValue) || 1;
    const dispensed =
      m.dispensedQty && Number(m.dispensedQty) > 0
        ? Number(m.dispensedQty)
        : Math.round(doseVal * freqTimes * durationVal);
    return `${idx + 1}. ${m.drugName} ${doseVal} ${m.doseUnit || 'BIJI'} ${freqTimes} x Sehari ${durationVal} ${m.durationUnit || 'Hari'}
Disediakan : ${durationVal} Hari ${dispensed} ${m.doseUnit || 'BIJI'}`;
  })
  .join('\n\n')}
`;

    setRawText(formattedText);
    const batch = screenBatchPrescriptions(
      formattedText,
      formulary,
      knownErrors,
      exceptions,
      jiaDraftRules
    ).map((res) => ({ ...res, sourceFile: file.name }));
    recordScreenedResults(batch);
  };

  const processUploadedFile = async (file: File, forcedMode?: 'free' | 'gemini') => {
    if (!file) return;
    setOcrError(null);
    setOcrProgress(null);
    setPendingManualReview(null);

    const activeMode = forcedMode || extractionMode;
    const isTextFile =
      file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt');

    if (isTextFile) {
      setIsOcrLoading(true);
      try {
        const text = await file.text();
        setRawText(text);
        const blocks = splitPrescriptionBlocks(text);
        const totalMeds = blocks.reduce((acc, b) => acc + parseMedicationLines(b).length, 0);
        if (totalMeds === 0) {
          setPendingManualReview({
            filename: file.name,
            text,
            note: 'No numbered medication lines matched automatically. Review or adjust the text below and click Screen Edited Text.',
            file,
          });
          return;
        }
        const batch = screenBatchPrescriptions(
          text,
          formulary,
          knownErrors,
          exceptions,
          jiaDraftRules
        ).map((res) => ({ ...res, sourceFile: file.name }));
        recordScreenedResults(batch);
      } catch (err: any) {
        setOcrError(err?.message || 'Unable to read text prescription file.');
      } finally {
        setIsOcrLoading(false);
        setOcrProgress(null);
      }
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setOcrError(
        `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Please upload a PDF or image under 50 MB.`
      );
      return;
    }

    setIsOcrLoading(true);

    try {
      if (activeMode === 'gemini') {
        await runGeminiServerOcr(file);
        return;
      }

      const extracted = await extractDocumentInBrowser(file, (prog) => {
        setOcrProgress(prog);
      });

      const extractedText = extracted.text;
      if (!extractedText) {
        setPendingManualReview({
          filename: file.name,
          text: '',
          note: 'No readable text was detected in this file. Paste or type the prescription lines below, or switch to Gemini AI (Optional) if configured.',
          file,
        });
        return;
      }

      setRawText(extractedText);
      const blocks = splitPrescriptionBlocks(extractedText);
      const totalMeds = blocks.reduce((acc, b) => acc + parseMedicationLines(b).length, 0);

      if (totalMeds === 0) {
        setPendingManualReview({
          filename: file.name,
          text: extractedText,
          note: 'Text was extracted from your file, but some medication lines need formatting cleanup before screening. Edit below and click Screen Edited Text.',
          file,
        });
        return;
      }

      const batch = screenBatchPrescriptions(
        extractedText,
        formulary,
        knownErrors,
        exceptions,
        jiaDraftRules
      ).map((res) => ({ ...res, sourceFile: file.name }));
      recordScreenedResults(batch);
    } catch (err: any) {
      setOcrError(err?.message || 'Error processing document.');
    } finally {
      setIsOcrLoading(false);
      setOcrProgress(null);
    }
  };

  const handleScreenManualPreview = () => {
    if (!pendingManualReview || !pendingManualReview.text.trim()) return;
    const edited = pendingManualReview.text;
    setRawText(edited);
    const batch = screenBatchPrescriptions(
      edited,
      formulary,
      knownErrors,
      exceptions,
      jiaDraftRules
    ).map((res) => ({ ...res, sourceFile: pendingManualReview.filename }));
    const totalMeds = batch.reduce((acc, r) => acc + r.items.length, 0);
    if (totalMeds === 0) {
      setPendingManualReview({
        ...pendingManualReview,
        note: 'Still could not detect numbered lines (e.g. "1. AMLODIPINE 10MG TAB 1 BIJI 1 x Sehari 30 Hari"). Check line format and try again.',
      });
      return;
    }
    recordScreenedResults(batch);
    setPendingManualReview(null);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void processUploadedFile(file);
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processUploadedFile(file);
  };

  const handleDownloadSamplePdf = () => {
    const samplePrescription = `HOSPITAL CANSELOR TUANKU MUKHRIZ (HCTM)
Prescription Form - Clinical Pharmacy Unit

Nama : Pn. Siti Aminah binti Razak
MRN : 880214-10-5432 / RN99841
Wad : Kenanga 4B
Tarikh : 10/08/2026

1. ACYCLOVIR 800MG TAB
Dose: 1 BIJI 5 x Sehari (5 Times Daily) 5 Hari
Disediakan : 5 Hari 25 BIJI

2. METFORMIN 500MG TAB
Dose: 1 BIJI 2 x Sehari (BD) 30 Hari
Disediakan : 30 Hari 60 BIJI

3. FORXIGA 10MG TAB
Dose: 0.5 BIJI 2 x Sehari (BD) 30 Hari
Disediakan : 30 Hari 30 BIJI`;

    const blob = new Blob([samplePrescription], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Sample_Prescription_HCTM.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleUpdatePharmacistDecision = (
    resultId: string,
    itemIdx: number,
    decision: string
  ) => {
    setResults((prevResults) =>
      prevResults.map((res) => {
        if (res.id !== resultId) return res;
        const updatedItems = [...res.items];
        updatedItems[itemIdx] = {
          ...updatedItems[itemIdx],
          pharmacistDecision: decision,
        };
        return { ...res, items: updatedItems };
      })
    );
  };

  const renderOutcomeStatus = (outcome: ScreeningOutcomeType) => {
    switch (outcome) {
      case 'NORMAL':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Normal</span>
          </span>
        );
      case 'UNUSUAL':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Unusual</span>
          </span>
        );
      case 'KNOWN_ERROR_PATTERN':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Known Error</span>
          </span>
        );
      case 'UNABLE_TO_INTERPRET':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <HelpCircle className="w-4 h-4 text-slate-500 shrink-0" />
            <span>Uninterpretable</span>
          </span>
        );
    }
  };

  const totalScreenedItems = results.reduce((acc, r) => acc + r.items.length, 0);
  const outcomeCounts: Record<ScreeningOutcomeType, number> = {
    NORMAL: results.reduce((acc, r) => acc + r.items.filter((i) => i.outcome === 'NORMAL').length, 0),
    UNUSUAL: results.reduce((acc, r) => acc + r.items.filter((i) => i.outcome === 'UNUSUAL').length, 0),
    KNOWN_ERROR_PATTERN: results.reduce(
      (acc, r) => acc + r.items.filter((i) => i.outcome === 'KNOWN_ERROR_PATTERN').length,
      0
    ),
    UNABLE_TO_INTERPRET: results.reduce(
      (acc, r) => acc + r.items.filter((i) => i.outcome === 'UNABLE_TO_INTERPRET').length,
      0
    ),
  };

  const matchesActiveFilter = (outcome: ScreeningOutcomeType) => {
    if (filterOutcome === 'ALL') return true;
    if (filterOutcome === 'ISSUES') return outcome !== 'NORMAL';
    return outcome === filterOutcome;
  };

  const totalIssuesCount =
    outcomeCounts.UNUSUAL +
    outcomeCounts.KNOWN_ERROR_PATTERN +
    outcomeCounts.UNABLE_TO_INTERPRET;

  const filteredResults = results
    .map((res) => {
      const showPassedInCard =
        filterOutcome === 'ALL' ||
        filterOutcome === 'NORMAL' ||
        Boolean(expandedPassedRxIds[res.id]);

      const indexedItems = res.items.map((itemResult, originalIdx) => ({
        itemResult,
        originalIdx,
      }));

      const visibleItems = indexedItems.filter(({ itemResult }) => {
        if (filterOutcome === 'ISSUES' && showPassedInCard) {
          return true;
        }
        return matchesActiveFilter(itemResult.outcome);
      });

      const hiddenPassedCount = res.items.length - visibleItems.length;
      const issueCount = res.items.filter((i) => i.outcome !== 'NORMAL').length;

      return {
        result: res,
        visibleItems,
        hiddenPassedCount,
        issueCount,
        showPassedInCard,
      };
    })
    .filter((entry) => entry.visibleItems.length > 0);

  const summaryTiles: {
    key: ScreeningOutcomeType;
    label: string;
    count: number;
    icon: React.ReactNode;
    accentBar: string;
    activeRing: string;
  }[] = [
    {
      key: 'NORMAL',
      label: 'Normal',
      count: outcomeCounts.NORMAL,
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />,
      accentBar: 'bg-emerald-600',
      activeRing: 'border-emerald-500 bg-emerald-50/40',
    },
    {
      key: 'UNUSUAL',
      label: 'Unusual',
      count: outcomeCounts.UNUSUAL,
      icon: <AlertTriangle className="w-4 h-4 text-amber-600" />,
      accentBar: 'bg-amber-500',
      activeRing: 'border-amber-500 bg-amber-50/40',
    },
    {
      key: 'KNOWN_ERROR_PATTERN',
      label: 'Known Error',
      count: outcomeCounts.KNOWN_ERROR_PATTERN,
      icon: <XCircle className="w-4 h-4 text-rose-600" />,
      accentBar: 'bg-rose-600',
      activeRing: 'border-rose-500 bg-rose-50/40',
    },
    {
      key: 'UNABLE_TO_INTERPRET',
      label: 'Uninterpretable',
      count: outcomeCounts.UNABLE_TO_INTERPRET,
      icon: <HelpCircle className="w-4 h-4 text-slate-500" />,
      accentBar: 'bg-slate-400',
      activeRing: 'border-slate-500 bg-slate-100/70',
    },
  ];

  return (
    <div className="space-y-6 pb-16">
      {/* Workspace Header & Live Sheet Source Strip */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Prescription Screening
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1.5">
            <span>
              Reference source:{' '}
              <strong className="text-slate-800 font-medium">
                {syncState.sourceMode === 'google_sheet'
                  ? syncState.sheetTitle || 'Google Sheet'
                  : 'Built-in sample data'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formulary.length} formulary drugs</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{knownErrors.length} common errors</span>
            {jiaDraftRules.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{jiaDraftRules.length} screening rules</span>
              </>
            )}
            {syncState.lastSyncedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Synced {new Date(syncState.lastSyncedAt).toLocaleTimeString()}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasWebAppUrl && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncState.status === 'syncing'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncState.status === 'syncing' ? 'animate-spin' : ''}`}
              />
              <span>{syncState.status === 'syncing' ? 'Syncing...' : 'Sync Sheet'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => exportScreeningResultsToExcel(results)}
            disabled={results.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Log</span>
          </button>
        </div>
      </div>

      {/* 4-Column Outcome Filter Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {summaryTiles.map((tile) => {
          const isSelected = filterOutcome === tile.key;
          const pct =
            totalScreenedItems > 0 ? ((tile.count / totalScreenedItems) * 100).toFixed(1) : '0.0';
          return (
            <button
              key={tile.key}
              type="button"
              onClick={() => setFilterOutcome(isSelected ? 'ISSUES' : tile.key)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                isSelected
                  ? tile.activeRing
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-600">{tile.label}</span>
                {tile.icon}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {tile.count}
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">{pct}%</span>
              </div>
              <div className="w-full h-1 bg-slate-100 rounded-full mt-3 overflow-hidden">
                <div
                  className={`h-full ${tile.accentBar} rounded-full transition-all duration-200`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Input Workspace */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setInputMode('text')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                inputMode === 'text'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Paste Text</span>
            </button>
            <button
              type="button"
              onClick={() => setInputMode('pdf')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                inputMode === 'pdf'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload PDF / Image</span>
            </button>
          </div>

          {inputMode === 'text' ? (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="preset-select" className="text-slate-500 font-medium hidden sm:inline">
                Sample preset:
              </label>
              <select
                id="preset-select"
                value={selectedPresetIndex}
                onChange={(e) => handleSelectPreset(Number(e.target.value))}
                className="bg-white border border-slate-300 text-slate-800 rounded-lg px-3 py-1.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-slate-900"
              >
                {SAMPLE_PRESCRIPTION_TEXTS.map((preset, idx) => (
                  <option key={idx} value={idx}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setExtractionMode('free')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  extractionMode === 'free'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Free Browser Extract
              </button>
              <button
                type="button"
                onClick={() => setExtractionMode('gemini')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  extractionMode === 'gemini'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Gemini AI (Optional)
              </button>
            </div>
          )}
        </div>

        <div className="p-5">
          {inputMode === 'text' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  Include patient header (<code className="font-mono">Nama</code>,{' '}
                  <code className="font-mono">MRN</code>, <code className="font-mono">Wad</code>) and numbered medication lines
                </span>
                <span className="font-mono tabular-nums">{rawText.split('\n').length} lines</span>
              </div>
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                rows={7}
                placeholder="Paste prescription text here..."
                className="w-full font-mono text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded-lg p-3.5 focus:bg-white focus:ring-2 focus:ring-slate-900 focus:border-slate-900 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleRunScreening}
                  className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-5 py-2.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Screen Prescription</span>
                </button>
              </div>
            </div>
          ) : pendingManualReview ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-950 rounded-lg text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">
                    Editable Preview · {pendingManualReview.filename}
                  </div>
                  <p>{pendingManualReview.note}</p>
                  <p className="text-amber-800 font-mono">
                    Format example: 1. AMLODIPINE 10MG TAB 1 BIJI 1 x Sehari 30 Hari
                  </p>
                </div>
              </div>

              <textarea
                value={pendingManualReview.text}
                onChange={(e) =>
                  setPendingManualReview({ ...pendingManualReview, text: e.target.value })
                }
                rows={9}
                placeholder="Review or adjust the extracted prescription text here..."
                className="w-full font-mono text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded-lg p-3.5 focus:bg-white focus:ring-2 focus:ring-slate-900 focus:border-slate-900 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingManualReview(null)}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    Upload Another File
                  </button>
                  {pendingManualReview.file && (
                    <button
                      type="button"
                      disabled={isOcrLoading}
                      onClick={() => {
                        if (pendingManualReview.file) {
                          void processUploadedFile(pendingManualReview.file, 'gemini');
                        }
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Retry with Gemini AI (Optional)
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleScreenManualPreview}
                  className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-5 py-2.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Screen Edited Text</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={handleDropFile}
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                isDraggingOver
                  ? 'border-slate-900 bg-slate-100/70'
                  : 'border-slate-300 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <div className="max-w-md mx-auto space-y-3">
                <Upload className="w-7 h-7 text-slate-500 mx-auto" />
                <div>
                  <h3 className="font-semibold text-slate-900 text-sm">
                    Drop a prescription PDF or scanned image
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {extractionMode === 'free'
                      ? 'Reads digital PDFs and scanned pages directly in your browser — 100% free, no API key required.'
                      : 'Uses server-side Gemini OCR (requires GEMINI_API_KEY configured on your server).'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <label className="cursor-pointer inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose File</span>
                    <input
                      type="file"
                      accept="application/pdf,image/*,.txt"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleDownloadSamplePdf}
                    className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Sample File</span>
                  </button>
                </div>

                {isOcrLoading && (
                  <div className="flex flex-col items-center gap-1.5 text-xs text-slate-700 font-medium pt-2">
                    <div className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {ocrProgress?.message || 'Extracting prescription lines...'}
                        {typeof ocrProgress?.progressPct === 'number' && (
                          <span className="font-mono tabular-nums ml-1.5">
                            {ocrProgress.progressPct}%
                          </span>
                        )}
                      </span>
                    </div>
                    {typeof ocrProgress?.progressPct === 'number' && (
                      <div className="w-48 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full transition-all duration-150"
                          style={{ width: `${ocrProgress.progressPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {ocrError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs text-left space-y-2">
                    <div>
                      <strong>Extraction error:</strong> {ocrError}
                    </div>
                    {extractionMode === 'gemini' && (
                      <button
                        type="button"
                        onClick={() => {
                          setExtractionMode('free');
                          setOcrError(null);
                        }}
                        className="font-semibold text-rose-900 underline hover:no-underline cursor-pointer"
                      >
                        Switch to Free Browser Extract (no API key needed)
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Clean Prescription Notice (when screened prescription has 0 errors in Issues Only mode) */}
      {cleanPrescriptionNotice && filterOutcome === 'ISSUES' && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              All <strong className="tabular-nums">{cleanPrescriptionNotice.itemCount}</strong> medications for{' '}
              <strong>{cleanPrescriptionNotice.patientName}</strong> passed with no errors — hidden from the default Errors view.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFilterOutcome('ALL');
              setCleanPrescriptionNotice(null);
            }}
            className="font-semibold text-emerald-900 underline hover:no-underline cursor-pointer"
          >
            Show All
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'ISSUES', label: `Errors & Warnings (${totalIssuesCount})` },
            { id: 'ALL', label: `Show All (${totalScreenedItems})` },
            { id: 'NORMAL', label: `Passed (${outcomeCounts.NORMAL})` },
            { id: 'UNUSUAL', label: 'Unusual' },
            { id: 'KNOWN_ERROR_PATTERN', label: 'Known Error' },
            { id: 'UNABLE_TO_INTERPRET', label: 'Uninterpretable' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilterOutcome(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filterOutcome === opt.id
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500 font-mono tabular-nums">
          {filteredResults.length} prescription{filteredResults.length === 1 ? '' : 's'} shown
        </span>
      </div>

      {/* Screened Prescriptions */}
      {filteredResults.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-3">
          {filterOutcome === 'ISSUES' && results.length > 0 ? (
            <>
              <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                No medication errors detected in screened prescriptions.
              </p>
              <p className="text-xs text-slate-500">
                All {totalScreenedItems} medication lines passed. Passed prescriptions stay hidden in Errors &amp; Warnings view.
              </p>
              <button
                type="button"
                onClick={() => setFilterOutcome('ALL')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Show All ({totalScreenedItems})
              </button>
            </>
          ) : (
            <>
              <Info className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                No screened items match the active filter.
              </p>
              <p className="text-xs text-slate-500">
                Switch the filter to &ldquo;Show All&rdquo; or screen a prescription above.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {filteredResults.map(({ result, visibleItems, hiddenPassedCount, issueCount, showPassedInCard }) => {
            const passedCountInRx = result.items.length - issueCount;
            return (
              <div
                key={result.id}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden"
              >
                {/* Patient Header */}
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <h3 className="font-semibold text-sm text-slate-900">
                      {result.patient.nama}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">RN {result.patient.rn}</span>
                      <span aria-hidden="true">·</span>
                      <span>{result.patient.ward}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{result.patient.tarikh}</span>
                      {result.sourceFile && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{result.sourceFile}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {filterOutcome === 'ISSUES' && passedCountInRx > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPassedRxIds((prev) => ({
                            ...prev,
                            [result.id]: !prev[result.id],
                          }))
                        }
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer tabular-nums"
                      >
                        {showPassedInCard
                          ? `Hide ${passedCountInRx} passed`
                          : `Show all ${result.items.length} (${hiddenPassedCount} passed hidden)`}
                      </button>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">Overall:</span>
                      {renderOutcomeStatus(result.overallOutcome)}
                    </div>
                  </div>
                </div>

                {/* Medication Lines */}
                <div className="divide-y divide-slate-200">
                  {visibleItems.map(({ itemResult, originalIdx }) => {
                    const isExpanded = expandedItemId === `${result.id}-${originalIdx}`;
                    const isNormalDimmed =
                      filterOutcome === 'ISSUES' && itemResult.outcome === 'NORMAL';
                    const classMeta =
                      itemResult.drugClass === 'Extemp' || itemResult.drugClass === 'Floorstock'
                        ? CLASS_BADGE_STYLES[itemResult.drugClass]
                        : null;
                    const activeDecision =
                      itemResult.pharmacistDecision ||
                      (itemResult.outcome === 'NORMAL' ? '—' : 'Pending');

                    return (
                      <div
                        key={originalIdx}
                        className={`px-5 py-3.5 transition-colors ${
                          isNormalDimmed
                            ? 'bg-slate-50/40 opacity-75 hover:opacity-100'
                            : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs text-slate-400 tabular-nums">
                                {String(itemResult.item.itemNo || originalIdx + 1).padStart(2, '0')}.
                              </span>
                              <h4 className="font-semibold text-sm text-slate-900">
                                {shortenDrugDisplayName(itemResult.item.drugName)}
                              </h4>
                              {classMeta && (
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap ${classMeta.classes}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${classMeta.dot}`} />
                                  <span>{classMeta.label}</span>
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-mono text-slate-600 pl-6 flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                              <span>
                                Dose:{' '}
                                <strong className="text-slate-900">
                                  {itemResult.item.doseValue} {itemResult.item.doseUnit}
                                </strong>
                                {itemResult.item.doseMg !== null ? ` (${itemResult.item.doseMg} mg)` : ''}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Freq: <strong className="text-slate-900">{itemResult.item.freqCode}</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Duration:{' '}
                                <strong className="text-slate-900">
                                  {itemResult.item.durationValue} {itemResult.item.durationUnit}
                                </strong>
                              </span>
                              {itemResult.item.dispensedQty !== null && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    Dispensed:{' '}
                                    <strong className="text-slate-900">
                                      {itemResult.item.dispensedQty}
                                    </strong>
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Inline Error + HCTM Common Dose Callout (Always visible for flagged items) */}
                            {itemResult.outcome !== 'NORMAL' && (
                              <div className="ml-6 mt-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 space-y-1.5 text-xs">
                                {itemResult.findings.map((finding, fIdx) => (
                                  <div key={fIdx} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="font-semibold text-rose-700 whitespace-nowrap">
                                      {finding.jenisKesalahan}:
                                    </span>
                                    <span className="text-slate-800">{finding.keterangan}</span>
                                  </div>
                                ))}

                                {itemResult.commonDoseSummary ? (
                                  <div className="pt-1.5 border-t border-slate-200/80 flex flex-wrap items-center gap-2 text-slate-700">
                                    <span className="font-semibold text-slate-900">
                                      HCTM Common Dose:
                                    </span>
                                    <span className="font-mono tabular-nums text-emerald-800 font-medium">
                                      {itemResult.commonDoseSummary}
                                    </span>
                                    {itemResult.matchedReference?.drugName && (
                                      <span className="text-slate-400">
                                        ({shortenDrugDisplayName(itemResult.matchedReference.drugName)}
                                        {itemResult.matchedReference.brandName
                                          ? ` / ${itemResult.matchedReference.brandName}`
                                          : ''}
                                        {itemResult.matchedReference.formulation
                                          ? ` · ${itemResult.matchedReference.formulation}`
                                          : ''})
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div className="pt-1 border-t border-slate-200/80 text-slate-500">
                                    HCTM Common Dose: Not specified in <code className="font-mono">hctm formulary</code>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0 pl-6 lg:pl-0">
                            {renderOutcomeStatus(itemResult.outcome)}

                            {itemResult.outcome !== 'NORMAL' && (
                              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdatePharmacistDecision(result.id, originalIdx, 'Confirmed')
                                  }
                                  className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                    activeDecision === 'Confirmed'
                                      ? 'bg-rose-600 text-white'
                                      : 'text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdatePharmacistDecision(result.id, originalIdx, 'Accepted')
                                  }
                                  className={`px-2.5 py-1 text-xs font-medium border-l border-slate-200 transition-colors whitespace-nowrap cursor-pointer ${
                                    activeDecision === 'Accepted'
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const firstJenis =
                                      itemResult.findings[0]?.jenisKesalahan || 'Any';
                                    onAddException({
                                      scope: 'This Patient Only',
                                      rn: result.patient.rn,
                                      drugKeyword: itemResult.item.drugName.split(' ')[0],
                                      jenisKesalahan: firstJenis,
                                      reason: `Marked intentional on ${new Date().toLocaleDateString()}`,
                                    });
                                    handleUpdatePharmacistDecision(result.id, originalIdx, 'Accepted');
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium border-l border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                                  title="Add to Reviewed Exceptions for this patient"
                                >
                                  Exception
                                </button>
                              </div>
                            )}

                            {(itemResult.matchedReference || itemResult.findings.length > 0) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedItemId(isExpanded ? null : `${result.id}-${originalIdx}`)
                                }
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <span>Details</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-3 pt-3 border-t border-slate-100 pl-6 space-y-2 text-xs">
                            {itemResult.matchedReference ? (
                              <div className="text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                                <span className="font-semibold text-slate-900">
                                  HCTM Formulary Match: {shortenDrugDisplayName(itemResult.matchedReference.drugName)}
                                  {itemResult.matchedReference.brandName
                                    ? ` / ${itemResult.matchedReference.brandName}`
                                    : ''}
                                  {itemResult.matchedReference.formulation
                                    ? ` (${itemResult.matchedReference.formulation})`
                                    : ''}
                                </span>
                                <p className="text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {itemResult.matchedReference.minDose > 0 || itemResult.matchedReference.maxDose > 0
                                    ? `Allowed ${itemResult.matchedReference.minDose}–${itemResult.matchedReference.maxDose} ${itemResult.matchedReference.doseUnit}${itemResult.matchedReference.doseType === 'daily_total' ? '/day' : ''}`
                                    : 'No dose bounds specified'}
                                  {itemResult.matchedReference.maxDailyDose && itemResult.matchedReference.maxDailyDose > 0
                                    ? ` · Max/day: ${itemResult.matchedReference.maxDailyDose} ${itemResult.matchedReference.doseUnit}/day`
                                    : ''}
                                  {itemResult.matchedReference.allowedFrequencies.length > 0
                                    ? ` · Freq: ${itemResult.matchedReference.allowedFrequencies.join(', ')}`
                                    : ''}
                                </p>
                                {itemResult.matchedReference.notes && (
                                  <p className="text-slate-600 mt-1">
                                    Notes: {itemResult.matchedReference.notes}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                                Not listed in <code className="font-mono">hctm formulary</code> — screened against <code className="font-mono">common errors</code>, <code className="font-mono">screening rules</code>, duplicate check, and 5-day inpatient supply math.
                              </div>
                            )}

                            {itemResult.findings.map((finding, fIdx) =>
                              finding.details.map((d, dIdx) => (
                                <p key={`${fIdx}-${dIdx}`} className="text-slate-600 pl-1">
                                  · {d.rationale}
                                </p>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Screening Log Table */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Screening Log
            </h2>
            <p className="text-xs text-slate-500">
              {filterOutcome === 'ISSUES'
                ? 'Showing flagged medication lines only (switch to Show All to include passed rows)'
                : 'One row per evaluated medication line'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {filterOutcome === 'ISSUES' && outcomeCounts.NORMAL > 0 && (
              <button
                type="button"
                onClick={() => setFilterOutcome('ALL')}
                className="text-xs font-medium text-slate-700 hover:text-slate-900 px-3 py-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Show All ({totalScreenedItems})
              </button>
            )}
            <button
              type="button"
              onClick={() => exportScreeningResultsToExcel(results)}
              disabled={results.length === 0}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 px-3 py-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <th className="py-2.5 px-4 font-mono">ID</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4 font-mono">Rx ID</th>
                <th className="py-2.5 px-4">Drug</th>
                <th className="py-2.5 px-4">Dose</th>
                <th className="py-2.5 px-4">Freq</th>
                <th className="py-2.5 px-4">Outcome</th>
                <th className="py-2.5 px-4">Finding</th>
                <th className="py-2.5 px-4">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-800">
              {results.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No medication lines screened yet.
                  </td>
                </tr>
              ) : (
                results.flatMap((res, resIndex) => {
                  const screeningId = String(resIndex + 1).padStart(3, '0');
                  const dateStr = res.patient.tarikh || new Date(res.screenedAt).toLocaleDateString();
                  const rxId = res.patient.rn || `RX${screeningId}`;

                  return res.items
                    .filter((itemRes) => matchesActiveFilter(itemRes.outcome))
                    .map((itemRes, itemIndex) => {
                      const errorTypes = itemRes.findings
                        .map((f) => f.jenisKesalahan)
                        .filter(Boolean)
                        .join(', ');
                      const errorTypeDisplay =
                        errorTypes || (itemRes.outcome === 'NORMAL' ? '—' : 'Unspecified');
                      const decision =
                        itemRes.pharmacistDecision ||
                        (itemRes.outcome === 'NORMAL' ? '—' : 'Pending');

                      return (
                        <tr key={`${res.id}-${itemIndex}`} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-mono text-slate-500 tabular-nums">
                            {screeningId}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums">
                            {dateStr}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-900 tabular-nums">
                            {rxId}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                            {shortenDrugDisplayName(itemRes.item.drugName)}
                            {(itemRes.drugClass === 'Extemp' || itemRes.drugClass === 'Floorstock') && (
                              <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                                [{itemRes.drugClass === 'Extemp' ? 'Extemp · Syrup' : 'Floorstock'}]
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">
                            {itemRes.item.doseValue} {itemRes.item.doseUnit}
                            {itemRes.item.doseMg ? ` (${itemRes.item.doseMg}mg)` : ''}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums">
                            {itemRes.item.freqCode}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {renderOutcomeStatus(itemRes.outcome)}
                          </td>
                          <td className="py-2.5 px-4">
                            {errorTypeDisplay === '—' ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <span className="font-medium text-rose-700">{errorTypeDisplay}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-700">{decision}</td>
                        </tr>
                      );
                    });
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
