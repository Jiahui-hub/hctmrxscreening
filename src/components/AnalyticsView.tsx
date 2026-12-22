import React from 'react';
import {
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
} from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  LoggedMedicationError,
  ScreenedPrescriptionResult,
  OutcomeStats,
  ScreeningOutcomeType,
} from '../types';
import { exportStatsToExcel } from '../utils/excelExporter';
import { shortenDrugDisplayName } from '../utils/screeningEngine';

interface AnalyticsViewProps {
  results: ScreenedPrescriptionResult[];
  loggedErrors: LoggedMedicationError[];
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ results, loggedErrors }) => {
  const totalPrescriptions = results.length;

  const outcomesCount: Record<ScreeningOutcomeType, number> = {
    NORMAL: 0,
    UNUSUAL: 0,
    KNOWN_ERROR_PATTERN: 0,
    UNABLE_TO_INTERPRET: 0,
  };

  const jenisKesalahanBreakdown: Record<string, number> = {};
  const topFlaggedMap: Record<
    string,
    { count: number; primaryOutcome: ScreeningOutcomeType }
  > = {};
  const wardMap: Record<
    string,
    { normal: number; unusual: number; knownError: number; uninterpretable: number }
  > = {};

  const sessionKeys = new Set<string>();
  let sessionLineCount = 0;

  results.forEach((res) => {
    const ward = res.patient.ward || 'General Ward';
    if (!wardMap[ward]) {
      wardMap[ward] = { normal: 0, unusual: 0, knownError: 0, uninterpretable: 0 };
    }

    res.items.forEach((itemRes) => {
      sessionLineCount++;
      outcomesCount[itemRes.outcome]++;

      if (itemRes.outcome === 'NORMAL') wardMap[ward].normal++;
      if (itemRes.outcome === 'UNUSUAL') wardMap[ward].unusual++;
      if (itemRes.outcome === 'KNOWN_ERROR_PATTERN') wardMap[ward].knownError++;
      if (itemRes.outcome === 'UNABLE_TO_INTERPRET') wardMap[ward].uninterpretable++;

      itemRes.findings.forEach((f) => {
        const jenis = f.jenisKesalahan || 'Others';
        jenisKesalahanBreakdown[jenis] = (jenisKesalahanBreakdown[jenis] || 0) + 1;
        sessionKeys.add(
          `${res.patient.tarikh}|${res.patient.rn}|${shortenDrugDisplayName(itemRes.item.drugName).toUpperCase()}|${jenis.toUpperCase()}`
        );
      });

      if (itemRes.outcome !== 'NORMAL') {
        const dName = shortenDrugDisplayName(itemRes.item.drugName);
        if (!topFlaggedMap[dName]) {
          topFlaggedMap[dName] = { count: 0, primaryOutcome: itemRes.outcome };
        }
        topFlaggedMap[dName].count++;
      }
    });
  });

  // Merge historical rows from Google Sheet 'medication errors' tab (excluding items already counted in this session)
  let historicalMergedCount = 0;
  loggedErrors.forEach((log) => {
    const key = `${log.date}|${log.rn}|${shortenDrugDisplayName(log.drugName).toUpperCase()}|${log.errorType.toUpperCase()}`;
    if (sessionKeys.has(key)) return;
    sessionKeys.add(key);
    historicalMergedCount++;

    const outcome = log.outcome || 'KNOWN_ERROR_PATTERN';
    outcomesCount[outcome] = (outcomesCount[outcome] || 0) + 1;

    const ward = log.ward || 'General Ward';
    if (!wardMap[ward]) {
      wardMap[ward] = { normal: 0, unusual: 0, knownError: 0, uninterpretable: 0 };
    }
    if (outcome === 'NORMAL') wardMap[ward].normal++;
    if (outcome === 'UNUSUAL') wardMap[ward].unusual++;
    if (outcome === 'KNOWN_ERROR_PATTERN') wardMap[ward].knownError++;
    if (outcome === 'UNABLE_TO_INTERPRET') wardMap[ward].uninterpretable++;

    const jenis = log.errorType || 'Others';
    jenisKesalahanBreakdown[jenis] = (jenisKesalahanBreakdown[jenis] || 0) + 1;

    if (outcome !== 'NORMAL') {
      const dName = shortenDrugDisplayName(log.drugName);
      if (!topFlaggedMap[dName]) {
        topFlaggedMap[dName] = { count: 0, primaryOutcome: outcome };
      }
      topFlaggedMap[dName].count++;
    }
  });

  const totalMedicationLines = sessionLineCount + historicalMergedCount;

  const outcomesPercentage: Record<ScreeningOutcomeType, number> = {
    NORMAL:
      totalMedicationLines > 0
        ? Number(((outcomesCount.NORMAL / totalMedicationLines) * 100).toFixed(1))
        : 0,
    UNUSUAL:
      totalMedicationLines > 0
        ? Number(((outcomesCount.UNUSUAL / totalMedicationLines) * 100).toFixed(1))
        : 0,
    KNOWN_ERROR_PATTERN:
      totalMedicationLines > 0
        ? Number(
            ((outcomesCount.KNOWN_ERROR_PATTERN / totalMedicationLines) * 100).toFixed(1)
          )
        : 0,
    UNABLE_TO_INTERPRET:
      totalMedicationLines > 0
        ? Number(
            ((outcomesCount.UNABLE_TO_INTERPRET / totalMedicationLines) * 100).toFixed(1)
          )
        : 0,
  };

  const topFlaggedDrugs = Object.entries(topFlaggedMap)
    .map(([drugName, val]) => ({
      drugName,
      count: val.count,
      primaryOutcome: val.primaryOutcome,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const wardBreakdown = Object.entries(wardMap).map(([ward, counts]) => ({
    ward,
    ...counts,
  }));

  const statsObj: OutcomeStats = {
    totalPrescriptions,
    totalMedicationLines,
    outcomesCount,
    outcomesPercentage,
    jenisKesalahanBreakdown,
    topFlaggedDrugs,
    wardBreakdown,
  };

  const pieData = [
    { name: 'Normal', value: outcomesCount.NORMAL, color: '#16A34A' },
    { name: 'Unusual', value: outcomesCount.UNUSUAL, color: '#D97706' },
    { name: 'Known Error', value: outcomesCount.KNOWN_ERROR_PATTERN, color: '#DC2626' },
    { name: 'Uninterpretable', value: outcomesCount.UNABLE_TO_INTERPRET, color: '#64748B' },
  ].filter((d) => d.value > 0);

  const errorBarData = Object.entries(jenisKesalahanBreakdown)
    .map(([name, count]) => ({
      name: name.length > 22 ? `${name.slice(0, 20)}...` : name,
      fullName: name,
      Count: count,
    }))
    .sort((a, b) => b.Count - a.Count);

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Screening Analytics
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Summary metrics across {sessionLineCount} live session line
            {sessionLineCount === 1 ? '' : 's'}
            {historicalMergedCount > 0
              ? ` plus ${historicalMergedCount} historical error record${historicalMergedCount === 1 ? '' : 's'} from Google Sheet (medication errors)`
              : ` (${totalPrescriptions} prescription${totalPrescriptions === 1 ? '' : 's'})`}
            .
          </p>
        </div>

        <button
          type="button"
          onClick={() => exportStatsToExcel(statsObj)}
          disabled={totalMedicationLines === 0}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Report (Excel)</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Normal</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {outcomesCount.NORMAL}
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {outcomesPercentage.NORMAL}% of lines
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Unusual</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {outcomesCount.UNUSUAL}
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {outcomesPercentage.UNUSUAL}% of lines
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Known Error</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {outcomesCount.KNOWN_ERROR_PATTERN}
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {outcomesPercentage.KNOWN_ERROR_PATTERN}% of lines
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Uninterpretable</span>
            <HelpCircle className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {outcomesCount.UNABLE_TO_INTERPRET}
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {outcomesPercentage.UNABLE_TO_INTERPRET}% of lines
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Outcome Distribution
          </h2>
          {pieData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Screen a prescription to populate outcome distribution.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={88}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {pieData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Findings by Category
          </h2>
          {errorBarData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No findings recorded yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={errorBarData} layout="vertical" margin={{ left: 12, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Count" fill="#0F172A" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Top Flagged Drugs & Ward Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Top Flagged Medications</h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <th className="py-2.5 px-4">Drug Name</th>
                <th className="py-2.5 px-4">Primary Outcome</th>
                <th className="py-2.5 px-4 text-right">Count</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-800">
              {topFlaggedDrugs.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-slate-500">
                    No flagged medications yet.
                  </td>
                </tr>
              ) : (
                topFlaggedDrugs.map((d) => (
                  <tr key={d.drugName} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{d.drugName}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {d.primaryOutcome.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {d.count}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Ward Breakdown</h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <th className="py-2.5 px-4">Ward</th>
                <th className="py-2.5 px-4 text-right">Normal</th>
                <th className="py-2.5 px-4 text-right">Unusual</th>
                <th className="py-2.5 px-4 text-right">Known Error</th>
                <th className="py-2.5 px-4 text-right">Uninterp.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-800">
              {wardBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No ward data yet.
                  </td>
                </tr>
              ) : (
                wardBreakdown.map((w) => (
                  <tr key={w.ward} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{w.ward}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {w.normal}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                      {w.unusual}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                      {w.knownError}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {w.uninterpretable}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {/* Persistent Medication Errors History Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Medication Errors History (<code className="font-mono">medication errors</code>)
            </h2>
            <p className="text-xs text-slate-500">
              Accumulated errors logged from screenings and synced from Google Sheets
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {loggedErrors.length} record{loggedErrors.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 whitespace-nowrap">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-3 font-mono">RN</th>
                <th className="py-2.5 px-3">Ward</th>
                <th className="py-2.5 px-4">Drug</th>
                <th className="py-2.5 px-3">Error Type</th>
                <th className="py-2.5 px-4">HCTM Common Dose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-800">
              {loggedErrors.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No medication errors logged yet. Flagged items will appear here and save to your <code className="font-mono">medication errors</code> tab automatically.
                  </td>
                </tr>
              ) : (
                loggedErrors.slice(0, 50).map((err) => (
                  <tr key={err.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600">
                      {err.date || '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                      {err.rn}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                      {err.ward}
                    </td>
                    <td className="py-2 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {shortenDrugDisplayName(err.drugName)}
                      {(err.drugClass === 'Extemp' || err.drugClass === 'Floorstock') && (
                        <span className="ml-1.5 text-[11px] font-medium text-slate-500">
                          [{err.drugClass === 'Extemp' ? 'Extemp · Syrup' : 'Floorstock'}]
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-rose-700 font-medium whitespace-nowrap">
                      {err.errorType}
                    </td>
                    <td className="py-2 px-4 font-mono text-emerald-800 whitespace-nowrap">
                      {err.commonDose || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

