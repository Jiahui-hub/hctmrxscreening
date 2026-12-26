export const APPS_SCRIPT_SOURCE_CODE = `// ==============================================================================
// PRESCRIPTION SCREENING ASSISTANT v2.0 — Google Apps Script
// ------------------------------------------------------------------------------
// Automated Prescription Screening Engine with Min/Max Dose Reference,
// 4-Outcome Classification (NORMAL, UNUSUAL, KNOWN ERROR PATTERN, UNABLE TO INTERPRET),
// and Google Drive PDF OCR Integration.
// 
// OUTCOMES:
// 1. NORMAL: Within min-max dose range, allowed frequency, correct duration.
// 2. UNUSUAL: Sub-therapeutic dose (< min_dose), Overdose (> max_dose),
//    unusual frequency, duration exceeded, or dispensed quantity mismatch.
// 3. KNOWN ERROR PATTERN: Matches historical mistake pattern (LASA, wrong route, etc.).
// 4. UNABLE TO INTERPRET: Drug not found in Formulary or dose expression unparseable.
// ==============================================================================

const CONFIG = {
  PRESCRIPTION_SOURCE_FOLDER_ID: '1_UW_D-mqvC_0ZaXw5Vrxs239Ek-reUYg',
  PROCESSED_FOLDER_NAME: 'Processed_PDFs',
  OUTPUT_SHEET_NAME: 'Screening Statistics',
  FORMULARY_SHEET_NAME: 'hctm formulary',
  COMMON_ERRORS_SHEET_NAME: 'common errors',
  SCREENING_RULES_SHEET_NAME: 'screening rules',
  LOGGED_ERRORS_SHEET_NAME: 'medication errors',
  EXCEPTIONS_SHEET_NAME: 'Reviewed Exceptions',
};

const TRIGGER_HOUR = 21; // Run daily at 9 PM

const JENIS_KESALAHAN_OPTIONS = [
  'Transcription Errors',
  'Wrong Patient',
  'Wrong Drug',
  'Wrong Dose',
  'Wrong dosing schedule-Frequency',
  'Wrong dosing schedule-Duration',
  'Wrong Route',
  'Medication Omission',
  'Double/Duplicate Med',
  'Unlisted Medication Reference',
  'Others',
];

// ----------------------------------------------------------------------------
// WEB APP BRIDGE (FOR WEB INTERFACE & VERCEL DEPLOYMENT)
// Deploy via: Deploy > New deployment > Web app > Execute as: Me > Anyone
// ----------------------------------------------------------------------------

function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const params = (e && e.parameter) ? e.parameter : {};

    const dbTabReq = (params.databaseTab || CONFIG.FORMULARY_SHEET_NAME || 'hctm formulary').trim();
    const errTabReq = (params.errorsTab || CONFIG.COMMON_ERRORS_SHEET_NAME || 'common errors').trim();
    const rulesTabReq = (params.screeningRulesTab || params.jiaDraftTab || CONFIG.SCREENING_RULES_SHEET_NAME || 'screening rules').trim();
    const logTabReq = (params.loggedErrorsTab || CONFIG.LOGGED_ERRORS_SHEET_NAME || 'medication errors').trim();
    const exTabReq = (params.exceptionsTab || CONFIG.EXCEPTIONS_SHEET_NAME || 'Reviewed Exceptions').trim();

    const availableTabs = ss.getSheets().map(function(s) { return s.getName(); });
    let rulesTabData = readTabAsObjects_(ss, rulesTabReq, false);
    if (!rulesTabData.found && rulesTabReq.toLowerCase() === 'screening rules') {
      const legacyRules = readTabAsObjects_(ss, 'jia draft', false);
      if (legacyRules.found) rulesTabData = legacyRules;
    }

    const payload = {
      ok: true,
      sheetTitle: ss.getName(),
      availableTabs: availableTabs,
      database: readTabAsObjects_(ss, dbTabReq, true),
      medicationErrors: readTabAsObjects_(ss, errTabReq, false),
      screeningRules: rulesTabData,
      jiaDraft: rulesTabData,
      loggedErrors: readTabAsObjects_(ss, logTabReq, false),
      exceptions: readTabAsObjects_(ss, exTabReq, false),
      syncedAt: new Date().toISOString()
    };

    return ContentService
      .createTextOutput(JSON.stringify(payload))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : String(err)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody);

    if (body.action === 'logErrors') {
      const targetName = (body.tabName || CONFIG.LOGGED_ERRORS_SHEET_NAME || 'medication errors').trim();
      let sheet = findSheetFlexible_(ss, targetName);
      if (!sheet) {
        sheet = ss.insertSheet(targetName);
      }

      const headers = [
        'Date', 'RN', 'Patient_Name', 'Ward', 'Drug_Name', 'Regimen',
        'Outcome', 'Error_Type', 'Details', 'Common_Dose', 'Class', 'Decision', 'Logged_At'
      ];
      if (sheet.getLastRow() === 0) {
        sheet.appendRow(headers);
        sheet.setFrozenRows(1);
      }

      const existingValues = sheet.getDataRange().getDisplayValues();
      const existingKeys = new Set();
      for (var i = 1; i < existingValues.length; i++) {
        var er = existingValues[i];
        var key = [
          String(er[0] || '').trim(),
          String(er[1] || '').trim(),
          String(er[4] || '').trim().toUpperCase(),
          String(er[7] || '').trim().toUpperCase()
        ].join('|');
        existingKeys.add(key);
      }

      const incoming = Array.isArray(body.rows) ? body.rows : [];
      const toAppend = [];
      const nowIso = new Date().toISOString();

      for (var j = 0; j < incoming.length; j++) {
        var item = incoming[j] || {};
        var dateStr = String(item.date || '').trim();
        var rnStr = String(item.rn || '').trim();
        var drugStr = String(item.drugName || '').trim();
        var errTypeStr = String(item.errorType || '').trim();
        if (!drugStr) continue;

        var rowKey = [dateStr, rnStr, drugStr.toUpperCase(), errTypeStr.toUpperCase()].join('|');
        if (existingKeys.has(rowKey)) continue;
        existingKeys.add(rowKey);

        toAppend.push([
          dateStr,
          rnStr,
          String(item.patientName || '').trim(),
          String(item.ward || '').trim(),
          drugStr,
          String(item.prescribedRegimen || '').trim(),
          String(item.outcome || '').trim(),
          errTypeStr,
          String(item.details || '').trim(),
          String(item.commonDose || '').trim(),
          String(item.drugClass || '').trim(),
          String(item.pharmacistDecision || 'Pending').trim(),
          nowIso
        ]);
      }

      if (toAppend.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, headers.length).setValues(toAppend);
      }

      return ContentService
        .createTextOutput(JSON.stringify({
          ok: true,
          appended: toAppend.length,
          totalRows: Math.max(0, sheet.getLastRow() - 1)
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: 'Unsupported action' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : String(err)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function findSheetFlexible_(ss, requestedName) {
  if (!requestedName) return null;
  const exact = ss.getSheetByName(requestedName);
  if (exact) return exact;

  const target = requestedName.toString().trim().toLowerCase();
  const sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === target) {
      return sheets[i];
    }
  }
  return null;
}

function pickRowBackground_(bgRow) {
  if (!bgRow || !bgRow.length) return '';
  var counts = {};
  var bestHex = '';
  var bestCount = 0;
  for (var i = 0; i < bgRow.length; i++) {
    var hex = String(bgRow[i] || '').trim().toLowerCase();
    if (!hex || hex === '#ffffff' || hex === '#fff' || hex === 'white') continue;
    counts[hex] = (counts[hex] || 0) + 1;
    if (counts[hex] > bestCount) {
      bestCount = counts[hex];
      bestHex = hex;
    }
  }
  return bestHex;
}

function readTabAsObjects_(ss, requestedName, includeRowColors) {
  const sheet = findSheetFlexible_(ss, requestedName);
  if (!sheet) {
    return { found: false, tabName: requestedName, headers: [], rows: [] };
  }

  const range = sheet.getDataRange();
  const displayValues = range.getDisplayValues();
  const rawValues = range.getValues();
  if (!displayValues || displayValues.length === 0) {
    return { found: true, tabName: sheet.getName(), headers: [], rows: [] };
  }

  const backgrounds = includeRowColors ? range.getBackgrounds() : null;

  // Expand native Google Sheets merged cell ranges so vertically/horizontally merged
  // Generic Name, Brand Name, and shared values appear on every row inside the merge
  const startRow = range.getRow();
  const startCol = range.getColumn();
  if (typeof range.getMergedRanges === 'function') {
    const mergedRanges = range.getMergedRanges();
    for (var mr = 0; mr < mergedRanges.length; mr++) {
      var mRange = mergedRanges[mr];
      var mTopRow = mRange.getRow() - startRow;
      var mLeftCol = mRange.getColumn() - startCol;
      var mRows = mRange.getNumRows();
      var mCols = mRange.getNumColumns();
      if (mTopRow < 0 || mLeftCol < 0 || mTopRow >= displayValues.length) continue;
      var topDisplayVal = displayValues[mTopRow][mLeftCol];
      var topRawVal = rawValues[mTopRow][mLeftCol];
      for (var dr = 0; dr < mRows; dr++) {
        var tr = mTopRow + dr;
        if (tr >= displayValues.length) break;
        for (var dc = 0; dc < mCols; dc++) {
          var tc = mLeftCol + dc;
          if (tc >= displayValues[tr].length) break;
          if (dr === 0 && dc === 0) continue;
          displayValues[tr][tc] = topDisplayVal;
          rawValues[tr][tc] = topRawVal;
        }
      }
    }
  }

  const rawHeaders = displayValues[0];
  const headers = [];
  for (var c = 0; c < rawHeaders.length; c++) {
    var h = String(rawHeaders[c] === null || rawHeaders[c] === undefined ? '' : rawHeaders[c]).trim();
    headers.push(h || ('Column_' + (c + 1)));
  }

  const rows = [];
  for (var r = 1; r < displayValues.length; r++) {
    var rowArr = displayValues[r];
    var rawRow = rawValues[r] || [];
    var hasValue = false;
    var obj = {};
    for (var col = 0; col < headers.length; col++) {
      var headerName = headers[col];
      var cell = rowArr[col];
      var rawCell = rawRow[col];
      if (cell !== '' && cell !== null && cell !== undefined) {
        hasValue = true;
      }
      // Recover numeric ranges (e.g. "2-3", "3-4") that Google Sheets auto-converts into Dates in frequency columns
      if (rawCell instanceof Date && /freq|kekerapan|frekuensi/i.test(headerName)) {
        var m = rawCell.getMonth() + 1;
        var d = rawCell.getDate();
        if (m >= 1 && m <= 6 && d >= 1 && d <= 6) {
          obj[headerName] = Math.min(m, d) + '-' + Math.max(m, d);
          continue;
        }
      }
      obj[headerName] = cell === undefined || cell === null ? '' : String(cell);
    }
    if (hasValue) {
      if (backgrounds && backgrounds[r]) {
        var rowBg = pickRowBackground_(backgrounds[r]);
        if (rowBg) {
          obj.__rowBg = rowBg;
        }
      }
      rows.push(obj);
    }
  }

  return {
    found: true,
    tabName: sheet.getName(),
    headers: headers,
    rows: rows
  };
}

// ----------------------------------------------------------------------------
// MENU & INITIALIZATION
// ----------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🏥 Medication Screening')
    .addItem('▶️ Run Screening Now', 'dailyProcess')
    .addItem('⚙️ Setup Daily Automated Trigger', 'setupTrigger')
    .addSeparator()
    .addItem('➕ Add Selected Row to Reviewed Exceptions', 'addSelectedRowToExceptions')
    .addItem('📊 Generate Statistics Summary Tab', 'generateStatisticsTab')
    .addToUi();
}

function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'dailyProcess') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('dailyProcess')
    .timeBased()
    .everyDays(1)
    .atHour(TRIGGER_HOUR)
    .create();
  SpreadsheetApp.getUi().alert('Success: Daily automated screening trigger installed for ' + TRIGGER_HOUR + ':00!');
}

// ----------------------------------------------------------------------------
// MAIN SCREENING PIPELINE
// ----------------------------------------------------------------------------

function dailyProcess() {
  ensureOutputSheetSetUp();
  ensureFormularySheetSetUp();
  ensureCommonErrorsSheetSetUp();
  ensureExceptionsSheetSetUp();

  const formulary = loadFormulary();
  const commonErrors = loadCommonErrors();
  const exceptions = loadExceptions();

  Logger.log(\`Loaded \${formulary.length} formulary reference items, \${commonErrors.length} known error rules, \${exceptions.length} reviewed exceptions.\`);

  const seenFindings = new Set();
  const sourceFolder = DriveApp.getFolderById(CONFIG.PRESCRIPTION_SOURCE_FOLDER_ID);
  const processedFolder = getOrCreateProcessedFolder(sourceFolder, CONFIG.PROCESSED_FOLDER_NAME);
  const files = sourceFolder.getFilesByType(MimeType.PDF);

  let processedFiles = 0;
  let processedBlocks = 0;
  let flaggedRows = 0;
  let suppressedRows = 0;

  function tryWriteFinding(patient, finding) {
    const key = \`\${patient.rn}|\${patient.tarikh}|\${finding.drugName}|\${finding.outcome}|\${finding.jenisKesalahan}\`;
    if (seenFindings.has(key)) return;
    seenFindings.add(key);

    if (isExcepted(patient, finding, exceptions)) {
      suppressedRows++;
      return;
    }
    writeFindingRow(patient, finding);
    flaggedRows++;
  }

  while (files.hasNext()) {
    const file = files.next();
    try {
      const text = extractTextFromPdf(file);
      const blocks = splitIntoPatientBlocks(text);

      blocks.forEach(block => {
        const patient = parsePatientHeader(block);
        if (!patient.rn || !patient.nama) return;

        const meds = parseMedicationLines(block);

        // Detect duplicate medications across the same prescription block
        const nameGroups = {};
        meds.forEach((med, idx) => {
          const norm = med.drugName.toUpperCase().replace(/\\([^)]*\\)/g, '').replace(/\\d+\\s*(MG|G|MCG)/g, '').replace(/\\b(TAB|TABLET|CAP|CAPSULE|INJ|SYRUP)\\b/gi, '').replace(/\\s+/g, ' ').trim();
          if (!norm) return;
          if (!nameGroups[norm]) nameGroups[norm] = [];
          nameGroups[norm].push({ med, idx });
        });

        meds.forEach((med, idx) => {
          const findings = evaluateMedication(med, patient, formulary, commonErrors);

          const norm = med.drugName.toUpperCase().replace(/\\([^)]*\\)/g, '').replace(/\\d+\\s*(MG|G|MCG)/g, '').replace(/\\b(TAB|TABLET|CAP|CAPSULE|INJ|SYRUP)\\b/gi, '').replace(/\\s+/g, ' ').trim();
          const group = norm ? nameGroups[norm] : null;
          if (group && group.length > 1) {
            findings.push({
              drugName: med.drugName,
              outcome: 'KNOWN ERROR PATTERN',
              jenisKesalahan: 'Double/Duplicate Med',
              keterangan: \`Duplicate medication: '\${norm}' prescribed \${group.length} times in the same prescription.\`,
            });
          }

          findings.forEach(finding => tryWriteFinding(patient, finding));
        });
        processedBlocks++;
      });

      file.moveTo(processedFolder);
      processedFiles++;
    } catch (err) {
      Logger.log('Error processing ' + file.getName() + ': ' + err);
    }
  }

  Logger.log(\`Screening complete! Processed \${processedFiles} file(s), \${processedBlocks} prescription block(s). Flagged: \${flaggedRows}, Suppressed: \${suppressedRows}.\`);
}

// ----------------------------------------------------------------------------
// EVALUATION ENGINE WITH 4 OUTCOMES & MIN/MAX DOSE
// ----------------------------------------------------------------------------

function evaluateMedication(med, patient, formulary, commonErrors) {
  const findings = [];

  // 1. Check Dose Readability
  if (!med.doseValue || med.doseValue <= 0 || isNaN(med.doseValue)) {
    findings.push({
      drugName: med.drugName,
      outcome: 'UNABLE TO INTERPRET',
      jenisKesalahan: 'Unparseable Dose',
      keterangan: \`Unable to interpret dose value for '\${med.drugName}'.\`,
    });
  }

  // 2. Check Known Error Rules
  const drugUpper = med.drugName.toUpperCase();
  for (let rule of commonErrors) {
    if (rule.flagType === 'Item' && drugUpper.includes(rule.drugKeyword)) {
      let isMatch = false;
      if (rule.attribute === 'frequency') {
        isMatch = med.freqCode.toUpperCase() === rule.wrongValue.toUpperCase();
      } else {
        isMatch = med.rawLine.toUpperCase().includes(rule.wrongValue.toUpperCase());
      }
      if (isMatch) {
        findings.push({
          drugName: med.drugName,
          outcome: 'KNOWN ERROR PATTERN',
          jenisKesalahan: rule.jenisKesalahan,
          keterangan: \`Prescribed \${med.drugName} \${rule.wrongValue} (Known error pattern) INSTEAD OF \${rule.correctValue}\`,
        });
      }
    }
  }

  // 3. Check Formulary Min/Max Dose Reference (if listed in database tab)
  const match = findFormularyMatch(med.drugName, formulary);
  if (match) {
    const refUnit = (match.doseUnit || 'MG').toUpperCase();
    const unitToMg = { MG: 1, G: 1000, GRAM: 1000, MCG: 0.001 };
    let comparableDose = null;
    if (unitToMg[refUnit] && med.doseMg !== null) {
      comparableDose = med.doseMg / unitToMg[refUnit];
    } else if (refUnit === med.doseUnit.toUpperCase()) {
      comparableDose = med.doseValue;
    }

    if (comparableDose !== null) {
      if (match.minDose > 0 && comparableDose < match.minDose * 0.98) {
        findings.push({
          drugName: med.drugName,
          outcome: 'UNUSUAL',
          jenisKesalahan: 'Wrong Dose',
          keterangan: \`Sub-therapeutic dose: Prescribed \${comparableDose}\${refUnit} INSTEAD OF min required \${match.minDose}\${refUnit}\`,
        });
      } else if (match.maxDose > 0 && comparableDose > match.maxDose * 1.02) {
        findings.push({
          drugName: med.drugName,
          outcome: 'UNUSUAL',
          jenisKesalahan: 'Wrong Dose',
          keterangan: \`Overdose alert: Prescribed \${comparableDose}\${refUnit} INSTEAD OF max allowed \${match.maxDose}\${refUnit}\`,
        });
      }
    }

    // Check Allowed Frequencies
    if (match.allowedFreqs.length > 0 && !match.allowedFreqs.includes(med.freqCode)) {
      findings.push({
        drugName: med.drugName,
        outcome: 'UNUSUAL',
        jenisKesalahan: 'Wrong dosing schedule-Frequency',
        keterangan: \`Unusual frequency: Prescribed \${med.freqCode} INSTEAD OF allowed (\${match.allowedFreqs.join(' or ')})\`,
      });
    }

    // Check Duration
    if (match.maxDurationDays > 0 && med.durationValue > match.maxDurationDays) {
      findings.push({
        drugName: med.drugName,
        outcome: 'UNUSUAL',
        jenisKesalahan: 'Wrong dosing schedule-Duration',
        keterangan: \`Exceeded duration: Prescribed for \${med.durationValue} days INSTEAD OF max \${match.maxDurationDays} days\`,
      });
    }
  }

  // 4. Check Quantity Math (skip 0/SF and non-tablet containers)
  const countableUnits = { BIJI: 1, TAB: 1, TABLET: 1, KAPSUL: 1, CAPSULE: 1, SACHET: 1 };
  const isSf = /\\(SF\\)/i.test(med.drugName);
  if (
    !isSf &&
    countableUnits[med.doseUnit.toUpperCase()] &&
    med.dispensedQty !== null &&
    med.dispensedQty > 0 &&
    med.doseValue > 0 &&
    med.freqTimes > 0 &&
    med.durationValue > 0
  ) {
    const effDays = med.dispensedDays > 0 ? med.dispensedDays : med.durationValue;
    const expected = med.doseValue * med.freqTimes * effDays;
    const rounded = Math.ceil(expected);
    if (Math.abs(expected - med.dispensedQty) > Math.max(1, expected * 0.05) && Math.abs(rounded - med.dispensedQty) > 0.01) {
      findings.push({
        drugName: med.drugName,
        outcome: 'UNUSUAL',
        jenisKesalahan: 'Transcription Errors',
        keterangan: \`Quantity mismatch: Expected \${expected} \${med.doseUnit} (dose x freq x \${effDays} days), dispensed \${med.dispensedQty}\`,
      });
    }
  }

  return findings;
}

// ----------------------------------------------------------------------------
// HELPER PARSERS & OCR
// ----------------------------------------------------------------------------

function extractTextFromPdf(file) {
  const blob = file.getBlob();
  const resource = { name: 'temp_ocr_' + file.getId(), mimeType: MimeType.GOOGLE_DOCS };
  const ocrFile = Drive.Files.create(resource, blob, { ocr: true });
  const doc = DocumentApp.openById(ocrFile.id);
  const text = doc.getBody().getText();
  Drive.Files.remove(ocrFile.id);
  return text;
}

function splitIntoPatientBlocks(text) {
  const chunks = text.split(/(?=Nama\\s*:)/).filter(b => /Nama\\s*:/.test(b));
  const out = [];
  chunks.forEach(chunk => {
    const lines = chunk.split('\\n');
    const header = [];
    let slip = [];
    let prev = -1;
    let seenMed = false;
    lines.forEach(line => {
      const mm = line.match(/^\\s{0,6}(\\d{1,2})\\.\\s+(.+)$/);
      if (mm) {
        const num = parseInt(mm[1], 10);
        if (seenMed && num <= prev && slip.length > 0) {
          out.push(slip.join('\\n'));
          slip = header.slice();
        }
        seenMed = true;
        prev = num;
        slip.push(line);
      } else {
        if (!seenMed) header.push(line);
        slip.push(line);
      }
    });
    if (slip.length > 0) out.push(slip.join('\\n'));
  });
  return out;
}

function parsePatientHeader(block) {
  const namaM = block.match(/Nama\\s*:\\s*([\\s\\S]+?)(?=\\n\\s*MRN|\\n\\s*Wad|\\n\\s*Tarikh|$)/i);
  const rnM = block.match(/(?:MRN|RN(?:\\s+PESAKIT)?)\\s*[:\\s]\\s*([A-Za-z0-9\\-/]+)/i);
  const wardM = block.match(/Wad\\s*:\\s*(.+?)(?=\\s{2,}|$)/i);
  const dateM = block.match(/Tarikh\\s*:\\s*(\\d{1,2}\\/\\d{1,2}\\/\\d{2,4})/i);

  return {
    nama: namaM ? namaM[1].replace(/\\n/g, ' ').trim() : 'Unknown',
    rn: rnM ? rnM[1].trim() : '',
    ward: wardM ? wardM[1].trim() : 'Ward',
    tarikh: dateM ? dateM[1].trim() : new Date().toLocaleDateString(),
  };
}

function parseMedicationLines(block) {
  const meds = [];
  const lineRegex = /^\\s{0,6}(\\d{1,2})\\.\\s+(.+)$/gm;
  let m;
  while ((m = lineRegex.exec(block)) !== null) {
    const itemNo = m[1];
    const rest = m[2];

    const freqMatch = rest.match(/(\\d+)\\s*x\\s*Sehari\\s+(\\d+)\\s*(Hari|Stat)/i);
    if (!freqMatch) continue;

    const freqTimes = parseInt(freqMatch[1], 10);
    const durationValue = parseInt(freqMatch[2], 10);
    const head = rest.slice(0, freqMatch.index);

    const doseMatch = head.match(/(\\d[\\d.,]*)\\s+([A-Za-z%]+)\\s*$/);
    if (!doseMatch) continue;
    const doseValue = parseFloat(doseMatch[1].replace(/,/g, ''));
    const doseUnit = doseMatch[2];
    const drugName = head.slice(0, doseMatch.index).replace(/\\s+(A\\*|A\\/KK|A|B|C\\+|C|SF|-)\\s*$/, '').trim();

    // Compute mg
    let doseMg = null;
    const strengthMatch = drugName.match(/(\\d[\\d.,]*)\\s*(MG|G|MCG)\\b/i);
    if (doseUnit.toUpperCase() === 'G') {
      doseMg = doseValue * 1000;
    } else if (doseUnit.toUpperCase() === 'MG') {
      doseMg = doseValue;
    } else if (doseUnit.toUpperCase() === 'MCG') {
      doseMg = doseValue * 0.001;
    } else if (strengthMatch) {
      let val = parseFloat(strengthMatch[1].replace(/,/g, ''));
      let unit = strengthMatch[2].toUpperCase();
      let perUnitMg = unit === 'G' ? val * 1000 : (unit === 'MCG' ? val * 0.001 : val);
      doseMg = doseValue * perUnitMg;
    }

    const mapFreq = { 1: 'OD', 2: 'BD', 3: 'TDS', 4: 'QID' };
    const freqCode = mapFreq[freqTimes] || (freqTimes + 'x/day');

    const afterLine = block.slice(m.index + m[0].length);
    const dispMatch = afterLine.match(/Disediakan\\s*:\\s*(\\d+)\\s*Hari\\s+(\\d+)\\s*[A-Za-z]+/i);
    const dispensedDays = dispMatch ? parseInt(dispMatch[1], 10) : 0;
    const dispensedQty = dispMatch ? parseInt(dispMatch[2], 10) : null;

    meds.push({
      itemNo, drugName, doseValue, doseUnit, doseMg,
      freqTimes, freqCode, durationValue, dispensedDays, dispensedQty, rawLine: m[0]
    });
  }
  return meds;
}

function loadFormulary() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.FORMULARY_SHEET_NAME);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  return values.slice(1).map(r => ({
    drugName: r[0],
    minDose: parseFloat(r[1] || 0) || 0,
    maxDose: parseFloat(r[2] || 0) || 0,
    doseUnit: (r[3] || 'MG').toString().toUpperCase(),
    allowedFreqs: (r[4] || '').toString().split(/[|;,\\s]+/).filter(Boolean),
    maxDurationDays: parseInt(r[5] || 0, 10) || 0,
  }));
}

function findFormularyMatch(drugName, formulary) {
  const clean = drugName.toUpperCase().replace(/\\([^)]*\\)/g, '').replace(/\\d+\\s*(MG|G|MCG)/g, '').trim();
  for (let ref of formulary) {
    const refClean = ref.drugName.toUpperCase().replace(/\\([^)]*\\)/g, '').replace(/\\d+\\s*(MG|G|MCG)/g, '').trim();
    if (clean.includes(refClean) || refClean.includes(clean)) return ref;
  }
  return null;
}

function loadCommonErrors() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.COMMON_ERRORS_SHEET_NAME);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  return values.slice(1).map(r => ({
    flagType: r[0] || 'Item',
    drugKeyword: (r[1] || '').toString().toUpperCase(),
    attribute: (r[2] || 'frequency').toString().toLowerCase(),
    wrongValue: (r[3] || '').toString(),
    correctValue: (r[4] || '').toString(),
    jenisKesalahan: r[5] || 'Others',
  }));
}

function loadExceptions() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.EXCEPTIONS_SHEET_NAME);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  return values.slice(1).map(r => ({ scope: r[0], rn: r[1], drugKeyword: (r[2]||'').toUpperCase(), jenisKesalahan: r[3] }));
}

function isExcepted(patient, finding, exceptions) {
  return exceptions.some(ex => {
    if (ex.scope === 'This Patient Only' && ex.rn !== patient.rn) return false;
    if (ex.drugKeyword && !finding.drugName.toUpperCase().includes(ex.drugKeyword)) return false;
    if (ex.jenisKesalahan !== 'Any' && ex.jenisKesalahan !== finding.jenisKesalahan) return false;
    return true;
  });
}

function writeFindingRow(patient, finding, screeningIndex) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG.OUTPUT_SHEET_NAME);
  
  let flagSymbol = '🟢';
  if (finding.outcome === 'UNUSUAL') flagSymbol = '🟡';
  if (finding.outcome === 'KNOWN ERROR PATTERN') flagSymbol = '🔴';
  if (finding.outcome === 'UNABLE TO INTERPRET') flagSymbol = '⚪';

  const screeningId = String(screeningIndex || (sheet.getLastRow())).padStart(3, '0');
  const rxId = patient.rn || ('RX' + screeningId);

  sheet.appendRow([
    screeningId,
    patient.tarikh || new Date().toLocaleDateString(),
    rxId,
    finding.drugName,
    finding.doseDisplay || 'Standard Dose',
    finding.freqCode || 'OD',
    flagSymbol,
    finding.jenisKesalahan || '—',
    finding.pharmacistDecision || (finding.outcome === 'NORMAL' ? '—' : 'Pending'),
    finding.keterangan,
    new Date()
  ]);
}

function ensureOutputSheetSetUp() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.OUTPUT_SHEET_NAME) || ss.insertSheet(CONFIG.OUTPUT_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Screening_ID', 'Date', 'Rx_ID', 'Drug', 'Dose', 'Frequency', 'Flag', 'Error Type', 'Pharmacist Decision', 'Rationale', 'Timestamp']);
    sheet.setFrozenRows(1);
  }
}

function ensureFormularySheetSetUp() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.FORMULARY_SHEET_NAME) || ss.insertSheet(CONFIG.FORMULARY_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Drug_Name', 'Dose_min', 'Dose_max', 'Dose_unit', 'Frequency', 'Max_Dose', 'notes (for screening)']);
    sheet.appendRow(['AZITHROMYCIN 250MG TAB', 250, 500, 'MG', 'OD', 500, 'Standard adult dose']);
    sheet.appendRow(['AMLODIPINE 10MG TAB', 2.5, 10, 'MG', 'OD', 10, 'Max 10mg daily']);
    sheet.appendRow(['PARACETAMOL 500MG TAB', 500, 1000, 'MG', 'BD-QID', 4000, 'Max 4g daily']);
    sheet.setFrozenRows(1);
  }
}

function ensureCommonErrorsSheetSetUp() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.COMMON_ERRORS_SHEET_NAME) || ss.insertSheet(CONFIG.COMMON_ERRORS_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Flag_Type', 'Drug_Keyword', 'Attribute', 'Wrong_Value', 'Correct_Value', 'Jenis_Kesalahan', 'Notes']);
    sheet.appendRow(['Item', 'UNASYN', 'Frequency', 'TDS', 'BD', 'Wrong dosing schedule-Frequency', 'Oral Unasyn is BD']);
    sheet.appendRow(['Item', 'BROMHEXINE', 'Form', 'INJECTION', 'ELIXIR', 'Wrong Route', 'Bromhexine oral only']);
    sheet.setFrozenRows(1);
  }
}

function ensureExceptionsSheetSetUp() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.EXCEPTIONS_SHEET_NAME) || ss.insertSheet(CONFIG.EXCEPTIONS_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Scope', 'RN_Pesakit', 'Drug_Keyword', 'Jenis_Kesalahan', 'Reason', 'Date_Added']);
    sheet.setFrozenRows(1);
  }
}

function getOrCreateProcessedFolder(sourceFolder, name) {
  const folders = sourceFolder.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : sourceFolder.createFolder(name);
}

function generateStatisticsTab() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(CONFIG.OUTPUT_SHEET_NAME);
  if (!logSheet || logSheet.getLastRow() < 2) {
    SpreadsheetApp.getUi().alert('No screening log data available yet to generate statistics.');
    return;
  }

  let statsSheet = ss.getSheetByName('Statistics Dashboard') || ss.insertSheet('Statistics Dashboard');
  statsSheet.clear();

  const values = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 9).getValues();
  let outcomeCounts = { 'NORMAL': 0, 'UNUSUAL': 0, 'KNOWN ERROR PATTERN': 0, 'UNABLE TO INTERPRET': 0 };
  let jenisCounts = {};

  values.forEach(r => {
    let outcome = r[5];
    let jenis = r[6];
    if (outcomeCounts[outcome] !== undefined) outcomeCounts[outcome]++;
    if (jenis) jenisCounts[jenis] = (jenisCounts[jenis] || 0) + 1;
  });

  statsSheet.appendRow(['📊 PRESCRIPTION SCREENING STATISTICS SUMMARY']);
  statsSheet.appendRow(['Metric', 'Count', 'Percentage']);
  const total = values.length;
  Object.keys(outcomeCounts).forEach(k => {
    let count = outcomeCounts[k];
    statsSheet.appendRow([k, count, (count / (total || 1) * 100).toFixed(1) + '%']);
  });

  statsSheet.appendRow([]);
  statsSheet.appendRow(['⚠️ ERROR TYPES BREAKDOWN']);
  Object.keys(jenisCounts).forEach(j => {
    statsSheet.appendRow([j, jenisCounts[j]]);
  });

  SpreadsheetApp.getUi().alert('Statistics Dashboard generated successfully!');
}
`;
