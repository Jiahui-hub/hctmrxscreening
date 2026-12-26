import * as XLSX from 'xlsx';
import { FormularyReference, KnownErrorRule, ScreenedPrescriptionResult, OutcomeStats } from '../types';

/**
 * Export Formulary Reference Database to Excel
 */
export function exportFormularyToExcel(formulary: FormularyReference[]) {
  const data = formulary.map(item => ({
    'ID': item.id,
    'Drug Name': item.drugName,
    'Brand Name': item.brandName || '',
    'Formulation': item.formulation || '',
    'Strength (mg)': item.strengthMg ?? '',
    'Normalized Name': item.normalizedName,
    'Min Dose': item.minDose,
    'Max Dose': item.maxDose,
    'Max Daily Dose': item.maxDailyDose || '',
    'Dose Unit': item.doseUnit,
    'Allowed Frequencies': (item.allowedFrequencies || []).join('|'),
    'Notes (for screening)': item.notes || '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Formulary Reference');
  XLSX.writeFile(workbook, 'Formulary_Screening_Reference.xlsx');
}

/**
 * Import Formulary Reference Database from uploaded file
 */
export function parseFormularyExcel(file: File): Promise<FormularyReference[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target?.result;
        const workbook = XLSX.read(buffer, { type: 'binary' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rawRows: any[] = XLSX.utils.sheet_to_json(sheet);

        const items: FormularyReference[] = rawRows.map((row, i) => {
          const drugName = row['Drug Name'] || row['drug_name'] || row['Drug'] || `Drug #${i + 1}`;
          const minDose = parseFloat(row['Min Dose'] || row['min_dose'] || row['MinDose'] || '0');
          const maxDose = parseFloat(row['Max Dose'] || row['max_dose'] || row['MaxDose'] || '0');
          const freqs = (row['Allowed Frequencies'] || row['allowed_freqs'] || row['extracted_freqs'] || 'OD|BD')
            .toString()
            .split(/[|,;\s]+/)
            .filter(Boolean);

          return {
            id: row['ID'] || `imported-${Date.now()}-${i}`,
            drugName,
            normalizedName: row['Normalized Name'] || drugName.toUpperCase(),
            minDose: isNaN(minDose) ? 0 : minDose,
            maxDose: isNaN(maxDose) ? 0 : maxDose,
            doseUnit: (row['Dose Unit'] || row['dose_unit'] || 'MG').toUpperCase(),
            doseType: row['Dose Type'] === 'daily_total' ? 'daily_total' : 'single',
            allowedFrequencies: freqs,
            maxDurationDays: parseInt(row['Max Duration (Days)'] || row['max_duration'] || '30', 10),
            category: row['Category'] || row['kategori'] || 'B',
            indication: row['Indication'] || row['indikasi'] || 'General Indications',
            notes: row['Notes'] || row['notes'] || '',
          };
        });

        resolve(items);
      } catch (err) {
        reject(err);
      }
    };
    reader.readAsBinaryString(file);
  });
}

/**
 * Export Known Error Rules to Excel
 */
export function exportKnownErrorsToExcel(rules: KnownErrorRule[]) {
  const data = rules.map(rule => ({
    'ID': rule.id,
    'Flag Type': rule.flagType,
    'Drug Keyword': rule.drugKeyword,
    'Attribute': rule.attribute,
    'Wrong Value': rule.wrongValue,
    'Correct Value': rule.correctValue,
    'Jenis Kesalahan': rule.jenisKesalahan,
    'Notes': rule.notes || '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Common Errors');
  XLSX.writeFile(workbook, 'Known_Medication_Errors_DB.xlsx');
}

/**
 * Import Known Error Rules from Excel
 */
export function parseKnownErrorsExcel(file: File): Promise<KnownErrorRule[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target?.result;
        const workbook = XLSX.read(buffer, { type: 'binary' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rawRows: any[] = XLSX.utils.sheet_to_json(sheet);

        const rules: KnownErrorRule[] = rawRows.map((row, i) => ({
          id: row['ID'] || `err-imp-${Date.now()}-${i}`,
          flagType: row['Flag Type'] === 'Sentence' ? 'Sentence' : 'Item',
          drugKeyword: (row['Drug Keyword'] || row['Drug_Keyword'] || '').toString().toUpperCase(),
          attribute: row['Attribute'] || 'Frequency',
          wrongValue: (row['Wrong Value'] || row['Wrong_Value'] || '').toString(),
          correctValue: (row['Correct Value'] || row['Correct_Value'] || '').toString(),
          jenisKesalahan: row['Jenis Kesalahan'] || row['Jenis_Kesalahan'] || 'Others',
          notes: row['Notes'] || row['notes'] || '',
        }));

        resolve(rules);
      } catch (err) {
        reject(err);
      }
    };
    reader.readAsBinaryString(file);
  });
}

/**
 * Export Screened Prescriptions & Medication Error Log to Excel (1 row per medication)
 * Schema: Screening_ID | Date | Rx_ID | Drug | Dose | Frequency | Flag | Error Type | Pharmacist Decision
 */
export function exportScreeningResultsToExcel(results: ScreenedPrescriptionResult[]) {
  const rows: any[] = [];

  results.forEach((res, resIndex) => {
    const screeningId = String(resIndex + 1).padStart(3, '0');
    const dateStr = res.patient.tarikh || new Date(res.screenedAt).toLocaleDateString();
    const rxId = res.patient.rn || `RX${screeningId}`;

    res.items.forEach(itemRes => {
      const item = itemRes.item;
      const findingsStr = itemRes.findings.map(f => f.keterangan).join(' | ') || 'Normal prescription line';

      // Determine flag emoji symbol
      let flagEmoji = '🟢';
      if (itemRes.outcome === 'UNUSUAL') flagEmoji = '🟡';
      if (itemRes.outcome === 'KNOWN_ERROR_PATTERN') flagEmoji = '🔴';
      if (itemRes.outcome === 'UNABLE_TO_INTERPRET') flagEmoji = '⚪';

      // Error Type
      const errorTypes = itemRes.findings.map(f => f.jenisKesalahan).filter(Boolean).join(', ');
      const errorTypeDisplay = errorTypes || (itemRes.outcome === 'NORMAL' ? '—' : 'Unspecified');

      // Pharmacist Decision fallback
      const decision = itemRes.pharmacistDecision || (itemRes.outcome === 'NORMAL' ? '—' : 'Pending');

      rows.push({
        'Screening_ID': screeningId,
        'Date': dateStr,
        'Rx_ID': rxId,
        'Patient_Name': res.patient.nama,
        'Ward': res.patient.ward,
        'Drug': item.drugName,
        'Dose': `${item.doseValue} ${item.doseUnit}` + (item.doseMg ? ` (${item.doseMg}mg)` : ''),
        'Frequency': item.freqCode,
        'Flag': flagEmoji,
        'Outcome': itemRes.outcome,
        'Error Type': errorTypeDisplay,
        'Pharmacist Decision': decision,
        'Rationale': findingsStr,
        'Matched Reference': itemRes.matchedReference ? itemRes.matchedReference.drugName : 'Unlisted',
      });
    });
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Screening Statistics');
  XLSX.writeFile(workbook, `Medication_Screening_Statistics_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Export Analytics Stats to Excel
 */
export function exportStatsToExcel(stats: OutcomeStats) {
  const summarySheet = XLSX.utils.json_to_sheet([
    { Metric: 'Total Prescriptions Screened', Value: stats.totalPrescriptions },
    { Metric: 'Total Medication Lines Evaluated', Value: stats.totalMedicationLines },
    { Metric: 'NORMAL Count', Value: stats.outcomesCount.NORMAL },
    { Metric: 'UNUSUAL Count', Value: stats.outcomesCount.UNUSUAL },
    { Metric: 'KNOWN ERROR PATTERN Count', Value: stats.outcomesCount.KNOWN_ERROR_PATTERN },
    { Metric: 'UNABLE TO INTERPRET Count', Value: stats.outcomesCount.UNABLE_TO_INTERPRET },
    { Metric: 'NORMAL %', Value: `${stats.outcomesPercentage.NORMAL}%` },
    { Metric: 'UNUSUAL %', Value: `${stats.outcomesPercentage.UNUSUAL}%` },
    { Metric: 'KNOWN ERROR PATTERN %', Value: `${stats.outcomesPercentage.KNOWN_ERROR_PATTERN}%` },
    { Metric: 'UNABLE TO INTERPRET %', Value: `${stats.outcomesPercentage.UNABLE_TO_INTERPRET}%` },
  ]);

  const errorTypeSheet = XLSX.utils.json_to_sheet(
    Object.entries(stats.jenisKesalahanBreakdown).map(([jenis, count]) => ({
      'Error Category (Jenis Kesalahan)': jenis,
      'Count': count,
    }))
  );

  const topDrugsSheet = XLSX.utils.json_to_sheet(
    stats.topFlaggedDrugs.map(d => ({
      'Drug Name': d.drugName,
      'Flagged Count': d.count,
      'Primary Outcome': d.primaryOutcome,
    }))
  );

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Executive Summary');
  XLSX.utils.book_append_sheet(workbook, errorTypeSheet, 'Error Breakdown');
  XLSX.utils.book_append_sheet(workbook, topDrugsSheet, 'Top Flagged Drugs');

  XLSX.writeFile(workbook, `Screening_Statistics_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
