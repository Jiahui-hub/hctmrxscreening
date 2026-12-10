import { 
  FormularyReference, 
  KnownErrorRule, 
  PrescribedItem, 
  PrescriptionPatient, 
  ScreenedItemResult, 
  ScreenedPrescriptionResult, 
  ScreeningFinding, 
  ScreeningOutcomeType, 
  ReviewedException,
  FindingDetail
} from '../types';

// Helper for frequency code conversion
export function freqTimesToCode(n: number): string {
  const map: Record<number, string> = { 1: 'OD', 2: 'BD', 3: 'TDS', 4: 'QID' };
  return map[n] || `${n}x/day`;
}

const UNIT_TO_MG: Record<string, number> = {
  MG: 1,
  G: 1000,
  MCG: 0.001,
  GRAM: 1000,
  GRAMS: 1000,
  KG: 1000000,
};

const COUNTABLE_UNITS = new Set([
  'BIJI', 'TAB', 'TABLET', 'TABLETS', 'KAPSUL', 'CAPSULE',
  'CAPSULES', 'PATCH', 'PUFF', 'DROP', 'DROPS', 'AMPOULE', 'AMP', 'VIAL'
]);

const FORM_WORDS = /\b(TAB(LET)?|CAP(SULE)?|INJ(ECTION)?|SYRUP|SOLUTION|SUSPENSION|CREAM|OINTMENT|DROPS?|PATCH|SPRAY|SEMBURAN|BIJI|SACHET|PACK|AMPOULE|AMP|VIAL)\b/gi;

/**
 * Normalizes drug name by stripping brand names in parens, strengths, dosage form terms
 */
export function normalizeDrugName(name: string): string {
  if (!name) return '';
  return name
    .replace(/\([^)]*\)/g, ' ')                                  // Drop brand names in parens
    .replace(/\d+([.,]\d+)?\s*(MG|G|ML|MCG|%|MMOL|IU|UNIT)\b/gi, ' ') // Drop strength
    .replace(FORM_WORDS, ' ')                                     // Drop dosage forms
    .replace(/[^A-Za-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Extracts strength from drug name e.g. "AZITHROMYCIN 250MG TAB" -> 250 mg
 */
export function extractUnitStrengthMg(drugName: string): number | null {
  const nameOutsideParens = drugName.replace(/\([^)]*\)/g, ' ');
  const m = nameOutsideParens.match(/(\d[\d.,]*)\s*(MG|MCG|G|GRAM)\b/i);
  if (!m) return null;
  const value = parseFloat(m[1].replace(/,/g, ''));
  const unit = m[2].toUpperCase();
  return UNIT_TO_MG[unit] !== undefined ? value * UNIT_TO_MG[unit] : null;
}

/**
 * Computes total prescribed dose in mg
 */
export function computeDoseMg(doseValue: number, doseUnit: string, drugName: string): number | null {
  const unit = (doseUnit || '').toUpperCase();
  if (COUNTABLE_UNITS.has(unit)) {
    const perUnitMg = extractUnitStrengthMg(drugName);
    return perUnitMg !== null ? doseValue * perUnitMg : null;
  }
  if (UNIT_TO_MG[unit] !== undefined) {
    return doseValue * UNIT_TO_MG[unit];
  }
  return null;
}

const COUNTABLE_DISPENSE_UNITS = new Set([
  'BIJI', 'TAB', 'TABLET', 'TABLETS', 'KAPSUL', 'CAPSULE', 'CAPSULES',
  'SACHET', 'SACHETS', 'PATCH', 'PATCHES',
]);

const CONTAINER_OR_TOPICAL_KEYWORDS = /\b(GEL|CREAM|OINTMENT|PASTE|SYRUP|ELIXIR|SOLUTION|SUSPENSION|INJ|INJECTION|VIAL|AMP|AMPOULE|KIT|SPRAY|DROPS|INHALER|PUFF|PEN|TUBE|BOTTLE)\b/i;

const DOSAGE_FORM_GROUPS: { group: string; pattern: RegExp }[] = [
  { group: 'INJ', pattern: /\b(INJ|INJECTION|VIAL|AMP|AMPOULE|IV|IM|SC)\b/i },
  { group: 'TOPICAL', pattern: /\b(GEL|CREAM|OINTMENT|PASTE|LOTION)\b/i },
  { group: 'LIQUID', pattern: /\b(SYRUP|ELIXIR|SOLUTION|SUSPENSION|LIQUID|DROPS|SPRAY|KIT|RINSE)\b/i },
  { group: 'INHALER', pattern: /\b(INHALER|PUFF|TURBUHALER|ACCUHALER|MDI|EVOHALER)\b/i },
  { group: 'ORAL_SOLID', pattern: /\b(TAB|TABLET|CAP|CAPSULE|BIJI|KAPSUL|SACHET)\b/i },
];

function detectFormGroup(drugName: string): string | null {
  for (const entry of DOSAGE_FORM_GROUPS) {
    if (entry.pattern.test(drugName)) return entry.group;
  }
  return null;
}

/**
 * Parses raw text into Patient details
 */
export function parsePatientHeader(text: string): PrescriptionPatient {
  const namaMatch = text.match(/\bNama\s*:\s*([\s\S]+?)(?=\n\s*No\.?\s*K\/P\s*:|\n\s*MRN\s*:|\n\s*RN(?:\s+PESAKIT)?\s*:|\n\s*Visit\s*ID\s*:|\n\s*Umur\s*:|\n\s*Wad\s*:|$)/i);
  const rnMatch = text.match(/\b(?:MRN|RN(?:\s+PESAKIT)?)\s*[:\s]\s*([A-Za-z0-9\-/]+)/i);
  const wardMatch = text.match(/\bWad\s*:\s*(.+?)(?=\s{2,}Katil\b|\bKatil\s*:|\n|$)/i);
  const dateMatch = text.match(/\bTarikh\s*:\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);

  const nama = namaMatch ? namaMatch[1].replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim() : 'Unknown Patient';
  const rn = rnMatch ? rnMatch[1].trim() : 'N/A';
  const ward = wardMatch ? wardMatch[1].trim() : 'General Ward';

  let tarikh = new Date().toLocaleDateString('en-GB');
  if (dateMatch) {
    const [, dd, mm, yyyy] = dateMatch;
    const yyyyFull = yyyy.length === 2 ? '20' + yyyy : yyyy;
    tarikh = `${dd.padStart(2, '0')}/${mm.padStart(2, '0')}/${yyyyFull}`;
  }

  return { nama, rn, ward, tarikh };
}

const KATEGORI_TOKENS = ['A\\*', 'A/KK', 'A', 'B', 'C\\+', 'C', 'SF', '-'];
const KATEGORI_REGEX = new RegExp('\\s+(' + KATEGORI_TOKENS.join('|') + ')\\s*$');

function parseFrequencyExpression(line: string): {
  index: number;
  freqTimes: number;
  freqCode: string;
  durationValue: number;
  durationUnit: string;
} | null {
  const m1 = line.match(/(\d+)\s*x\s*Sehari\s+(\d+)\s*(Hari|Stat|Days?)/i);
  if (m1 && m1.index !== undefined) {
    const freqTimes = parseInt(m1[1], 10);
    return {
      index: m1.index,
      freqTimes,
      freqCode: freqTimesToCode(freqTimes),
      durationValue: parseInt(m1[2], 10),
      durationUnit: m1[3],
    };
  }

  const m2 = line.match(/\b(OD|BD|TDS|QID|STAT|PRN|ON|OM|EOD)\b\s*(?:x\s*)?(?:(\d+)\s*(Hari|Stat|Days?))?/i);
  if (m2 && m2.index !== undefined) {
    const code = m2[1].toUpperCase();
    const codeToTimes: Record<string, number> = {
      OD: 1, OM: 1, ON: 1, STAT: 1, PRN: 1, EOD: 0.5, BD: 2, TDS: 3, QID: 4,
    };
    const freqTimes = codeToTimes[code] ?? 1;
    const durationValue = m2[2] ? parseInt(m2[2], 10) : 1;
    const durationUnit = m2[3] || (code === 'STAT' ? 'Stat' : 'Hari');
    if (m2[2] || code === 'STAT') {
      return {
        index: m2.index,
        freqTimes,
        freqCode: code,
        durationValue,
        durationUnit,
      };
    }
  }

  return null;
}

/**
 * Parses medication lines from block text
 */
export function parseMedicationLines(blockText: string): PrescribedItem[] {
  const meds: PrescribedItem[] = [];
  const lineRegex = /^\s{0,6}(\d{1,2})\.\s+(.+)$/gm;
  let m;

  while ((m = lineRegex.exec(blockText)) !== null) {
    const itemNo = m[1];
    const firstLineRest = m[2];

    const afterLine = blockText.slice(m.index + m[0].length);
    const nextItemIdx = afterLine.search(/^\s{0,6}\d{1,2}\.\s+/m);
    const nextHeaderIdx = afterLine.search(/^\s*(?:Nama|MRN|RN\s+PESAKIT)\s*:/im);
    let endOffset = afterLine.length;
    if (nextItemIdx !== -1) endOffset = Math.min(endOffset, nextItemIdx);
    if (nextHeaderIdx !== -1) endOffset = Math.min(endOffset, nextHeaderIdx);
    const itemTail = afterLine.slice(0, endOffset);

    let rest = firstLineRest;
    let freqParsed = parseFrequencyExpression(rest);

    // Handle multi-line PDF wrapping where Dose/Frequency sits on the following line (before Disediakan)
    if (!freqParsed) {
      const tailBeforeDispensed = itemTail.split(/Disediakan\s*:/i)[0].trim();
      if (tailBeforeDispensed) {
        const combined = `${firstLineRest} ${tailBeforeDispensed.replace(/\s*\n\s*/g, ' ')}`;
        const combinedFreq = parseFrequencyExpression(combined);
        if (combinedFreq) {
          rest = combined;
          freqParsed = combinedFreq;
        }
      }
    }

    if (!freqParsed) continue;

    const { freqTimes, freqCode, durationValue, durationUnit } = freqParsed;
    const head = rest.slice(0, freqParsed.index).replace(/\bDose\s*:\s*/i, ' ');

    const doseMatch = head.match(/(\d[\d.,]*)\s+([A-Za-z%]+)\s*$/);
    if (!doseMatch) continue;
    const doseValueNum = parseFloat(doseMatch[1].replace(/,/g, ''));
    const doseUnit = doseMatch[2];
    const beforeDose = head.slice(0, doseMatch.index);

    const katMatch = beforeDose.match(KATEGORI_REGEX);
    const kategori = katMatch ? katMatch[1] : null;
    const drugName = (katMatch ? beforeDose.slice(0, katMatch.index) : beforeDose).trim();

    // Look for dispensed quantity (Disediakan : X Hari Y UNIT)
    const dispensedMatch = itemTail.match(/Disediakan\s*:\s*(\d+)\s*Hari\s+(\d+)\s*([A-Za-z]+)/i);
    const dispensedDays = dispensedMatch ? parseInt(dispensedMatch[1], 10) : null;
    const dispensedQty = dispensedMatch ? parseInt(dispensedMatch[2], 10) : null;
    const dispensedUnit = dispensedMatch ? dispensedMatch[3].toUpperCase() : null;

    meds.push({
      itemNo,
      drugName,
      kategori,
      doseValue: doseValueNum,
      doseUnit,
      doseMg: computeDoseMg(doseValueNum, doseUnit, drugName),
      freqTimes,
      freqCode,
      durationValue,
      durationUnit,
      dispensedQty,
      dispensedDays,
      dispensedUnit,
      rawLine: m[0].trim(),
    });
  }

  return meds;
}

/**
 * Splits multi-prescription / multi-page text into independent prescription blocks
 * by patient headers (Nama / MRN) AND by numbered item resets (e.g. 04. -> 01.)
 */
export function splitPrescriptionBlocks(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Step 1: Split on explicit patient headers (Nama :)
  const headerChunks = normalized
    .split(/(?=^\s*Nama\s*:)/im)
    .map((c) => c.trim())
    .filter(Boolean);

  const finalBlocks: string[] = [];

  for (const chunk of headerChunks) {
    const lines = chunk.split('\n');
    const headerLines: string[] = [];
    const slips: string[][] = [];
    let currentSlip: string[] = [];
    let prevItemNo = -1;
    let seenAnyMed = false;

    for (const line of lines) {
      const medLineMatch = line.match(/^\s{0,6}(\d{1,2})\.\s+(.+)$/);
      if (medLineMatch) {
        const num = parseInt(medLineMatch[1], 10);
        if (seenAnyMed && num <= prevItemNo && currentSlip.length > 0) {
          slips.push(currentSlip);
          currentSlip = [...headerLines];
        }
        seenAnyMed = true;
        prevItemNo = num;
        currentSlip.push(line);
      } else {
        if (!seenAnyMed) {
          headerLines.push(line);
        }
        currentSlip.push(line);
      }
    }

    if (currentSlip.length > 0) {
      slips.push(currentSlip);
    }

    for (const slipLines of slips) {
      const blockText = slipLines.join('\n').trim();
      if (blockText) finalBlocks.push(blockText);
    }
  }

  return finalBlocks.length > 0 ? finalBlocks : [normalized];
}

/**
 * Fuzzy matches prescribed drug name against FormularyReference database
 */
export function findFormularyMatch(drugName: string, formulary: FormularyReference[]): FormularyReference | null {
  const norm = normalizeDrugName(drugName);
  if (!norm) return null;

  const tokens = norm.split(' ').filter(t => t.length > 2);
  if (tokens.length === 0) return null;

  const targetForm = detectFormGroup(drugName);
  const targetStrength = extractUnitStrengthMg(drugName);

  let best: FormularyReference | null = null;
  let bestScore = 0;

  for (const ref of formulary) {
    const refNorm = ref.normalizedName || normalizeDrugName(ref.drugName);
    const refForm = detectFormGroup(ref.drugName);
    const refStrength = extractUnitStrengthMg(ref.drugName);

    let score = 0;
    if (refNorm === norm) {
      score = 1.0;
    } else {
      const refTokens = refNorm.split(' ').filter(t => t.length > 2);
      const overlap = tokens.filter(t => refTokens.includes(t)).length;
      score = overlap / Math.max(tokens.length, refTokens.length);
    }

    if (score < 0.65) continue;

    // Tie-breaker bonus for matching dosage form (e.g. INJ vs TAB) and strength
    if (targetForm && refForm) {
      score += targetForm === refForm ? 0.15 : -0.1;
    }
    if (targetStrength !== null && refStrength !== null && Math.abs(targetStrength - refStrength) < 0.01) {
      score += 0.05;
    }

    if (score > bestScore) {
      bestScore = score;
      best = ref;
    }
  }

  return best;
}

/**
 * Screen individual medication item against Formulary & Known Error Rules
 */
export function screenMedicationItem(
  med: PrescribedItem,
  patient: PrescriptionPatient,
  formulary: FormularyReference[],
  knownErrors: KnownErrorRule[],
  exceptions: ReviewedException[]
): ScreenedItemResult {
  const findings: ScreeningFinding[] = [];
  const details: FindingDetail[] = [];

  // Check if suppressed by Reviewed Exceptions first
  const isExcepted = (drugKeyword: string, jenisKesalahan: string) => {
    return exceptions.some(ex => {
      if (ex.scope === 'This Patient Only' && ex.rn !== patient.rn) return false;
      if (ex.drugKeyword && !med.drugName.toUpperCase().includes(ex.drugKeyword.toUpperCase())) return false;
      if (ex.jenisKesalahan !== 'Any' && ex.jenisKesalahan !== jenisKesalahan) return false;
      return true;
    });
  };

  // --- Step 1: Check Known Error Patterns (Highest Priority for Historical Mistake DB) ---
  let matchedRule: KnownErrorRule | null = null;
  const drugUpper = med.drugName.toUpperCase();

  for (const rule of knownErrors) {
    if (rule.flagType !== 'Item') continue;
    if (!drugUpper.includes(rule.drugKeyword.toUpperCase())) continue;

    let isMatch = false;
    const attr = rule.attribute.toLowerCase();

    if (attr === 'frequency') {
      isMatch = med.freqCode.toUpperCase() === rule.wrongValue.toUpperCase();
    } else if (attr === 'dose') {
      const wrongDoseVal = parseFloat(rule.wrongValue);
      if (!isNaN(wrongDoseVal) && med.doseMg !== null) {
        isMatch = Math.abs(med.doseMg - wrongDoseVal) <= 2;
      }
    } else {
      // Form, Text, or literal pattern match
      isMatch = new RegExp('\\b' + rule.wrongValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(med.rawLine);
    }

    if (isMatch && !isExcepted(rule.drugKeyword, rule.jenisKesalahan)) {
      matchedRule = rule;
      findings.push({
        outcome: 'KNOWN_ERROR_PATTERN',
        jenisKesalahan: rule.jenisKesalahan,
        keterangan: `Known error pattern matched: Prescribed ${med.drugName} with ${rule.wrongValue} INSTEAD OF ${rule.correctValue} (${rule.notes || 'Known mistake record'})`,
        details: [{
          field: 'known_error',
          prescribedValue: `${med.drugName} (${med.freqCode}, ${med.doseValue}${med.doseUnit})`,
          referenceValue: rule.correctValue,
          rationale: `Matched Known Error Rule #${rule.id} [${rule.jenisKesalahan}]: ${rule.notes || 'Flagged as historical error pattern'}`
        }]
      });
    }
  }

  // --- Step 2: Dose Readability & Formulary Bounds Screening ---
  if (med.doseValue <= 0 || Number.isNaN(med.doseValue) || !med.doseUnit) {
    findings.push({
      outcome: 'UNABLE_TO_INTERPRET',
      jenisKesalahan: 'Unparseable Dose',
      keterangan: `Unable to interpret dose value '${med.doseValue} ${med.doseUnit || ''}' for ${med.drugName}.`,
      details: [{
        field: 'uninterpretable',
        prescribedValue: `${med.doseValue} ${med.doseUnit || ''}`.trim(),
        rationale: 'Could not read a valid numeric dosage in the prescription line.'
      }]
    });
  }

  const matchedRef = findFormularyMatch(med.drugName, formulary);

  if (matchedRef) {
    // Matched Formulary entry exists! Check Min Dose, Max Dose, Allowed Freqs, Max Duration
    const refUnit = (matchedRef.doseUnit || 'MG').toUpperCase();
    const freqMultiplier = matchedRef.doseType === 'daily_total' && med.freqTimes > 0 ? med.freqTimes : 1;

    // Convert prescribed dose into the formulary's unit when compatible
    let comparableDose: number | null = null;
    let comparableUnitLabel = refUnit.toLowerCase();

    if (UNIT_TO_MG[refUnit] !== undefined) {
      if (med.doseMg !== null) {
        comparableDose = (med.doseMg * freqMultiplier) / UNIT_TO_MG[refUnit];
      }
    } else if (
      COUNTABLE_UNITS.has(refUnit) &&
      COUNTABLE_UNITS.has(med.doseUnit.toUpperCase())
    ) {
      comparableDose = med.doseValue * freqMultiplier;
    } else if (refUnit === med.doseUnit.toUpperCase()) {
      comparableDose = med.doseValue * freqMultiplier;
    }

    // --- Dose Bounds Check (only enforce positive bounds configured in sheet) ---
    if (comparableDose !== null) {
      const TOLERANCE = 0.02; // 2% rounding tolerance
      const minBound = matchedRef.minDose;
      const maxBound = matchedRef.maxDose;

      if (minBound > 0 && comparableDose < minBound * (1 - TOLERANCE)) {
        const jenis = 'Wrong Dose';
        if (!isExcepted(matchedRef.drugName, jenis)) {
          findings.push({
            outcome: 'UNUSUAL',
            jenisKesalahan: jenis,
            keterangan: `Sub-therapeutic dose: Prescribed ${comparableDose}${comparableUnitLabel} INSTEAD OF min required ${minBound}${comparableUnitLabel} (Reference Range: ${minBound}-${maxBound}${comparableUnitLabel})`,
            details: [{
              field: 'dose',
              prescribedValue: `${comparableDose}${comparableUnitLabel} (${med.doseValue} ${med.doseUnit})`,
              referenceValue: `${minBound}${comparableUnitLabel}${maxBound > 0 ? ` - ${maxBound}${comparableUnitLabel}` : '+'}`,
              rationale: `Dose of ${comparableDose}${comparableUnitLabel} falls below the minimum therapeutic threshold of ${minBound}${comparableUnitLabel}.`
            }]
          });
        }
      } else if (maxBound > 0 && comparableDose > maxBound * (1 + TOLERANCE)) {
        const jenis = 'Wrong Dose';
        if (!isExcepted(matchedRef.drugName, jenis)) {
          findings.push({
            outcome: 'UNUSUAL',
            jenisKesalahan: jenis,
            keterangan: `Overdose alert: Prescribed ${comparableDose}${comparableUnitLabel} INSTEAD OF max allowed ${maxBound}${comparableUnitLabel} (Reference Range: ${minBound}-${maxBound}${comparableUnitLabel})`,
            details: [{
              field: 'dose',
              prescribedValue: `${comparableDose}${comparableUnitLabel} (${med.doseValue} ${med.doseUnit})`,
              referenceValue: `${minBound > 0 ? `${minBound}-` : ''}${maxBound}${comparableUnitLabel}`,
              rationale: `Dose of ${comparableDose}${comparableUnitLabel} exceeds the maximum safe dose limit of ${maxBound}${comparableUnitLabel}.`
            }]
          });
        }
      } else if (minBound > 0 || maxBound > 0) {
        details.push({
          field: 'dose',
          prescribedValue: `${comparableDose}${comparableUnitLabel}`,
          referenceValue: `${minBound}-${maxBound}${comparableUnitLabel}`,
          rationale: `Prescribed dose ${comparableDose}${comparableUnitLabel} is within safe therapeutic bounds.`
        });
      }
    }

    // --- Frequency Check (only when allowedFrequencies are explicitly configured) ---
    if (matchedRef.allowedFrequencies && matchedRef.allowedFrequencies.length > 0) {
      const freqUpper = med.freqCode.toUpperCase();
      const isFreqAllowed = matchedRef.allowedFrequencies.some(f => f.toUpperCase() === freqUpper);

      if (!isFreqAllowed) {
        const jenis = 'Wrong dosing schedule-Frequency';
        if (!isExcepted(matchedRef.drugName, jenis)) {
          findings.push({
            outcome: 'UNUSUAL',
            jenisKesalahan: jenis,
            keterangan: `Unusual dosing frequency: Prescribed ${med.freqCode} INSTEAD OF allowed frequency (${matchedRef.allowedFrequencies.join(' or ')})`,
            details: [{
              field: 'frequency',
              prescribedValue: med.freqCode,
              referenceValue: matchedRef.allowedFrequencies.join(', '),
              rationale: `Frequency ${med.freqCode} is not listed in standard formulary schedules for ${matchedRef.drugName}.`
            }]
          });
        }
      } else {
        details.push({
          field: 'frequency',
          prescribedValue: med.freqCode,
          referenceValue: matchedRef.allowedFrequencies.join(', '),
          rationale: `Prescribed frequency ${med.freqCode} matches approved reference schedule.`
        });
      }
    }

    // --- Duration Check (only when positive maxDurationDays is configured) ---
    if (matchedRef.maxDurationDays > 0 && med.durationValue > matchedRef.maxDurationDays) {
      const jenis = 'Wrong dosing schedule-Duration';
      if (!isExcepted(matchedRef.drugName, jenis)) {
        findings.push({
          outcome: 'UNUSUAL',
          jenisKesalahan: jenis,
          keterangan: `Exceeded max duration: Prescribed for ${med.durationValue} days INSTEAD OF max ${matchedRef.maxDurationDays} days`,
          details: [{
            field: 'duration',
            prescribedValue: `${med.durationValue} days`,
            referenceValue: `Max ${matchedRef.maxDurationDays} days`,
            rationale: `Prescription duration exceeds recommended maximum limit without medical review.`
          }]
        });
      }
    }
  }

  // --- Step 3: Quantity Calculation Check (Dos x Freq x DispensedDays vs DispensedQty) ---
  const isSelfFunded =
    (med.kategori || '').toUpperCase() === 'SF' ||
    /\(SF\)/i.test(med.drugName);
  const doseUnitUpper = (med.doseUnit || '').toUpperCase();
  const isCountableOrder = COUNTABLE_DISPENSE_UNITS.has(doseUnitUpper);
  const isContainerOrTopical =
    CONTAINER_OR_TOPICAL_KEYWORDS.test(med.drugName) ||
    (med.dispensedUnit ? !COUNTABLE_DISPENSE_UNITS.has(med.dispensedUnit) : false);

  if (
    !isSelfFunded &&
    isCountableOrder &&
    !isContainerOrTopical &&
    med.dispensedQty !== null &&
    med.dispensedQty > 0 &&
    !isNaN(med.doseValue) &&
    med.freqTimes > 0 &&
    med.durationValue > 0
  ) {
    const effectiveDays =
      med.dispensedDays && med.dispensedDays > 0 ? med.dispensedDays : med.durationValue;
    const expectedQty = med.doseValue * med.freqTimes * effectiveDays;
    const roundedExpected = Math.ceil(expectedQty);
    const matchesExactOrRounded =
      Math.abs(expectedQty - med.dispensedQty) <= Math.max(1, expectedQty * 0.05) ||
      Math.abs(roundedExpected - med.dispensedQty) <= 0.01;

    if (!matchesExactOrRounded) {
      const jenis = 'Transcription Errors';
      if (!isExcepted(med.drugName, jenis)) {
        findings.push({
          outcome: 'UNUSUAL',
          jenisKesalahan: jenis,
          keterangan: `Quantity discrepancy: Expected ${expectedQty} ${med.doseUnit} (Dose ${med.doseValue} x Freq ${med.freqTimes} x ${effectiveDays} Days), but dispensed ${med.dispensedQty}`,
          details: [{
            field: 'quantity',
            prescribedValue: `Dispensed: ${med.dispensedQty} ${med.doseUnit}`,
            referenceValue: `Calculated Total: ${expectedQty} ${med.doseUnit}`,
            rationale: `Internal math mismatch between prescribed regimen and dispensed quantity.`
          }]
        });
      }
    }
  }

  // --- Resolve Overall Item Outcome ---
  let finalOutcome: ScreeningOutcomeType = 'NORMAL';

  if (findings.some(f => f.outcome === 'KNOWN_ERROR_PATTERN')) {
    finalOutcome = 'KNOWN_ERROR_PATTERN';
  } else if (findings.some(f => f.outcome === 'UNUSUAL')) {
    finalOutcome = 'UNUSUAL';
  } else if (findings.some(f => f.outcome === 'UNABLE_TO_INTERPRET')) {
    finalOutcome = 'UNABLE_TO_INTERPRET';
  }

  return {
    item: med,
    outcome: finalOutcome,
    findings,
    matchedReference: matchedRef,
    matchedRule,
  };
}

/**
 * Screen complete patient block or full prescription text
 */
export function screenFullPrescription(
  text: string,
  formulary: FormularyReference[],
  knownErrors: KnownErrorRule[],
  exceptions: ReviewedException[]
): ScreenedPrescriptionResult {
  const patient = parsePatientHeader(text);
  const medItems = parseMedicationLines(text);

  const itemResults: ScreenedItemResult[] = medItems.map(med => 
    screenMedicationItem(med, patient, formulary, knownErrors, exceptions)
  );

  // Check duplicate medications across the same prescription (by normalized drug name)
  const drugGroups = new Map<string, number[]>();
  itemResults.forEach((res, idx) => {
    const key = normalizeDrugName(res.item.drugName) || res.item.drugName.trim().toUpperCase();
    if (!key) return;
    const list = drugGroups.get(key) || [];
    list.push(idx);
    drugGroups.set(key, list);
  });

  drugGroups.forEach((indices, normKey) => {
    if (indices.length < 2) return;

    indices.forEach((idx) => {
      const res = itemResults[idx];
      const suppressed = exceptions.some(ex => {
        if (ex.scope === 'This Patient Only' && ex.rn !== patient.rn) return false;
        if (ex.drugKeyword && !res.item.drugName.toUpperCase().includes(ex.drugKeyword.toUpperCase())) return false;
        if (ex.jenisKesalahan !== 'Any' && ex.jenisKesalahan !== 'Double/Duplicate Med') return false;
        return true;
      });
      if (suppressed) return;

      const otherLabels = indices
        .filter(otherIdx => otherIdx !== idx)
        .map(otherIdx => {
          const other = itemResults[otherIdx].item;
          return `#${other.itemNo || otherIdx + 1} (${other.drugName})`;
        });

      res.outcome = 'KNOWN_ERROR_PATTERN';
      res.findings.push({
        outcome: 'KNOWN_ERROR_PATTERN',
        jenisKesalahan: 'Double/Duplicate Med',
        keterangan: `Duplicate medication detected: '${normKey}' appears ${indices.length} times in this prescription (conflicts with ${otherLabels.join(', ')}).`,
        details: [{
          field: 'known_error',
          prescribedValue: res.item.drugName,
          referenceValue: 'Single active entry per drug',
          rationale: `Same active drug '${normKey}' is prescribed across multiple lines (${otherLabels.join(', ')}).`
        }]
      });
    });
  });

  // Check sentence-level known errors across patient block
  for (const rule of knownErrors) {
    if (rule.flagType !== 'Sentence') continue;
    
    const textUpper = text.toUpperCase();
    if (textUpper.includes(rule.drugKeyword.toUpperCase()) && textUpper.includes(rule.wrongValue.toUpperCase())) {
      // Attach to matching item
      itemResults.forEach(res => {
        if (res.item.drugName.toUpperCase().includes(rule.drugKeyword.toUpperCase())) {
          res.outcome = 'KNOWN_ERROR_PATTERN';
          res.findings.push({
            outcome: 'KNOWN_ERROR_PATTERN',
            jenisKesalahan: rule.jenisKesalahan,
            keterangan: `Sentence error match: Found '${rule.wrongValue}' INSTEAD OF '${rule.correctValue}' (${rule.notes || 'Look-alike sound-alike rule'})`,
            details: [{
              field: 'known_error',
              prescribedValue: rule.wrongValue,
              referenceValue: rule.correctValue,
              rationale: rule.notes || 'Matched sentence-level historical error rule'
            }]
          });
        }
      });
    }
  }

  // Determine overall prescription outcome
  let overallOutcome: ScreeningOutcomeType = 'NORMAL';
  if (itemResults.some(i => i.outcome === 'KNOWN_ERROR_PATTERN')) {
    overallOutcome = 'KNOWN_ERROR_PATTERN';
  } else if (itemResults.some(i => i.outcome === 'UNUSUAL')) {
    overallOutcome = 'UNUSUAL';
  } else if (itemResults.some(i => i.outcome === 'UNABLE_TO_INTERPRET')) {
    overallOutcome = 'UNABLE_TO_INTERPRET';
  }

  return {
    id: 'rx-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    patient,
    items: itemResults,
    overallOutcome,
    screenedAt: new Date().toISOString(),
  };
}

/**
 * Screens a full document or batch paste, automatically splitting into
 * independent prescriptions when multiple patients or item-number resets exist.
 */
export function screenBatchPrescriptions(
  text: string,
  formulary: FormularyReference[],
  knownErrors: KnownErrorRule[],
  exceptions: ReviewedException[]
): ScreenedPrescriptionResult[] {
  const blocks = splitPrescriptionBlocks(text);
  const results = blocks
    .map((block) => screenFullPrescription(block, formulary, knownErrors, exceptions))
    .filter((res) => res.items.length > 0);

  if (results.length === 0) {
    return [screenFullPrescription(text, formulary, knownErrors, exceptions)];
  }
  return results;
}
