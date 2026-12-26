import { 
  DrugClassTag,
  FormularyReference, 
  JiaDraftRule,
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

export const INPATIENT_DEFAULT_SUPPLY_DAYS = 5;

export function shortenDrugDisplayName(name: string): string {
  if (!name) return '';
  return name
    .replace(/\bTABLETS?\b/gi, 'TAB')
    .replace(/\bCAPSULES?\b/gi, 'CAP')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Helper for frequency code conversion
export function freqTimesToCode(n: number): string {
  const map: Record<number, string> = { 1: 'OD', 2: 'BD', 3: 'TDS', 4: 'QID' };
  return map[n] || `${n}x/day`;
}

const UNIT_TO_MG: Record<string, number> = {
  MG: 1,
  MILLIGRAM: 1,
  MILLIGRAMS: 1,
  G: 1000,
  GM: 1000,
  GR: 1000,
  GRAM: 1000,
  GRAMS: 1000,
  MCG: 0.001,
  UG: 0.001,
  MICROGRAM: 0.001,
  MICROGRAMS: 0.001,
  KG: 1000000,
};

export function canonicalizeDoseUnit(rawUnit: string): string {
  const u = (rawUnit || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!u) return '';
  if (u === 'G' || u === 'GM' || u === 'GR' || u === 'GRAM' || u === 'GRAMS') return 'G';
  if (u === 'KG' || u === 'KILOGRAM' || u === 'KILOGRAMS') return 'KG';
  if (u === 'MG' || u === 'MILLIGRAM' || u === 'MILLIGRAMS') return 'MG';
  if (u === 'MCG' || u === 'UG' || u === 'MICROGRAM' || u === 'MICROGRAMS') return 'MCG';
  if (u === 'ML' || u === 'MLS' || u === 'MILLILITRE' || u === 'MILLILITER') return 'ML';
  if (u === 'SPRAY' || u === 'SPRAYS' || u === 'SEMBURAN') return 'SPRAY';
  if (u === 'PUFF' || u === 'PUFFS') return 'PUFF';
  if (u === 'DROP' || u === 'DROPS' || u === 'TITIK') return 'DROP';
  if (u === 'TAB' || u === 'TABS' || u === 'TABLET' || u === 'TABLETS' || u === 'BIJI') return 'TAB';
  if (u === 'CAP' || u === 'CAPS' || u === 'CAPSULE' || u === 'CAPSULES' || u === 'KAPSUL') return 'CAP';
  if (u === 'SACHET' || u === 'SACHETS') return 'SACHET';
  if (u === 'AMP' || u === 'AMPS' || u === 'AMPOULE' || u === 'AMPOULES') return 'AMP';
  if (u === 'VIAL' || u === 'VIALS') return 'VIAL';
  if (u === 'PATCH' || u === 'PATCHES') return 'PATCH';
  if (u === 'UNIT' || u === 'UNITS') return 'UNIT';
  return u;
}

const COUNTABLE_UNITS = new Set([
  'BIJI', 'TAB', 'TABLET', 'TABLETS', 'KAPSUL', 'CAP', 'CAPS', 'CAPSULE',
  'CAPSULES', 'PATCH', 'PUFF', 'SPRAY', 'DROP', 'DROPS', 'AMPOULE', 'AMP', 'VIAL'
]);

const FORM_WORDS = /\b(TAB(LET)?S?|CAP(SULE)?S?|INJ(ECTION)?|SYRUP|ELIXIR|LIQUID|MIXTURE|SOLUTION|SUSPENSION|CREAM|OINT(MENT)?|GEL|PASTE|LOTION|SHAMPOO|DROPS?|PATCH|THROAT\s*SPRAY|NASAL\s*SPRAY|SPRAYS?|SEMBURAN|MIST|AEROSOL|GARGLE|MOUTHWASH|MOUTH\s*WASH|LOZENGE|PASTILLE|SUPP(OSITORY)?|PESSARY|ENEMA|BIJI|KAPSUL|SACHET|PACK|AMPOULE|AMP|VIAL|EXTEMP|ORAL|TOPICAL|BP)\b/gi;

/**
 * Normalizes drug name by stripping brand names in parens, strengths, dosage form terms
 */
export function normalizeDrugName(name: string): string {
  if (!name) return '';
  return name
    .replace(/\([^)]*\)/g, ' ')                                  // Drop brand names in parens
    .replace(/\d+([.,]\d+)?\s*(MG|G|GM|GRAMS?|ML|MCG|UG|%|MMOL|IU|UNIT)\b/gi, ' ') // Drop strength
    .replace(FORM_WORDS, ' ')                                     // Drop dosage forms
    .replace(/[^A-Za-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Extracts single-unit strength in mg from drug name or formulation text
 * e.g. "DEXLANSOPRAZOLE 60MG CAP" -> 60, "Capsule 30 mg" -> 30, "0.5 g" -> 500
 * Ignores concentration ratios like "15mg/5ml".
 */
export function extractUnitStrengthMg(text: string): number | null {
  if (!text) return null;
  const cleaned = text.replace(/\([^)]*\)/g, ' ');
  const m = cleaned.match(/(\d[\d.,]*)\s*(MG|MCG|UG|GRAMS|GRAM|GM|G)\b(?!\s*\/\s*\d)/i);
  if (!m) return null;
  const value = parseFloat(m[1].replace(/,/g, ''));
  const unit = m[2].toUpperCase();
  return UNIT_TO_MG[unit] !== undefined ? Number((value * UNIT_TO_MG[unit]).toFixed(4)) : null;
}

/**
 * Computes total prescribed dose in mg
 */
export function computeDoseMg(doseValue: number, doseUnit: string, drugName: string): number | null {
  const unit = canonicalizeDoseUnit(doseUnit);
  if (COUNTABLE_UNITS.has(unit)) {
    const perUnitMg = extractUnitStrengthMg(drugName);
    return perUnitMg !== null ? Number((doseValue * perUnitMg).toFixed(4)) : null;
  }
  if (UNIT_TO_MG[unit] !== undefined) {
    return Number((doseValue * UNIT_TO_MG[unit]).toFixed(4));
  }
  return null;
}

const COUNTABLE_DISPENSE_UNITS = new Set([
  'BIJI', 'TAB', 'TABLET', 'TABLETS', 'KAPSUL', 'CAP', 'CAPS', 'CAPSULE', 'CAPSULES',
  'SACHET', 'SACHETS', 'PATCH', 'PATCHES',
]);

const CONTAINER_OR_TOPICAL_KEYWORDS = /\b(GEL|CREAM|OINTMENT|PASTE|SYRUP|ELIXIR|SOLUTION|SUSPENSION|INJ|INJECTION|VIAL|AMP|AMPOULE|KIT|SPRAY|DROPS|INHALER|PUFF|PEN|TUBE|BOTTLE|GARGLE|MOUTHWASH)\b/i;

const DOSAGE_FORM_GROUPS: { group: string; pattern: RegExp }[] = [
  { group: 'GARGLE', pattern: /\b(GARGLE|MOUTHWASH|MOUTH\s*WASH|ORAL\s*RINSE)\b/i },
  { group: 'SPRAY', pattern: /\b(THROAT\s*SPRAY|NASAL\s*SPRAY|SPRAYS?|SEMBURAN|MIST|AEROSOL)\b/i },
  { group: 'LOZENGE', pattern: /\b(LOZENGE|PASTILLE|TROCHE)\b/i },
  { group: 'DROPS', pattern: /\b(EYE\s*DROPS?|EAR\s*DROPS?|NASAL\s*DROPS?|DROPS?)\b/i },
  { group: 'SUPP', pattern: /\b(SUPP|SUPPOSITORY|PESSARY|ENEMA)\b/i },
  { group: 'INJ', pattern: /\b(INJ|INJECTION|VIAL|AMP|AMPOULE|IV|IM|SC|INFUSION)\b/i },
  { group: 'TOPICAL', pattern: /\b(GEL|CREAM|OINT|OINTMENT|PASTE|LOTION|SHAMPOO)\b/i },
  { group: 'INHALER', pattern: /\b(INHALER|PUFF|TURBUHALER|ACCUHALER|MDI|EVOHALER|NEB|NEBULISER|RESPULES?)\b/i },
  { group: 'LIQUID', pattern: /\b(SYRUP|ELIXIR|SOLUTION|SUSPENSION|LIQUID|KIT|RINSE|MIXTURE|EMULSION|EXTEMP)\b/i },
  { group: 'CAP', pattern: /\b(CAPS?|CAPSULES?|KAPSUL)\b/i },
  { group: 'TAB', pattern: /\b(TABS?|TABLETS?)\b/i },
  { group: 'ORAL_SOLID', pattern: /\b(BIJI|SACHET|GRANULE|POWDER)\b/i },
];

export function detectFormGroup(text: string): string | null {
  if (!text) return null;
  for (const entry of DOSAGE_FORM_GROUPS) {
    if (entry.pattern.test(text)) return entry.group;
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

  const m2 = line.match(/\b(OD|BD|TDS|QID|STAT|PRN|ON|OM|EOD|Q24H|Q12H|Q8H|Q6H|Q4H)\b\s*(?:x\s*)?(?:(\d+)\s*(Hari|Stat|Days?))?/i);
  if (m2 && m2.index !== undefined) {
    const rawCode = m2[1].toUpperCase();
    const hourlyMap: Record<string, { code: string; times: number }> = {
      Q24H: { code: 'OD', times: 1 },
      Q12H: { code: 'BD', times: 2 },
      Q8H: { code: 'TDS', times: 3 },
      Q6H: { code: 'QID', times: 4 },
      Q4H: { code: '6x/day', times: 6 },
    };
    const code = hourlyMap[rawCode]?.code || rawCode;
    const codeToTimes: Record<string, number> = {
      OD: 1, OM: 1, ON: 1, STAT: 1, PRN: 1, EOD: 0.5, BD: 2, TDS: 3, QID: 4,
    };
    const freqTimes = hourlyMap[rawCode]?.times ?? codeToTimes[code] ?? 1;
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

function isMassUnit(canonicalUnit: string): boolean {
  return canonicalUnit === 'KG' || canonicalUnit === 'G' || canonicalUnit === 'MG' || canonicalUnit === 'MCG';
}

function areUnitsCompatible(
  medCanonicalUnit: string,
  refCanonicalUnit: string,
  hasUnitStrength: boolean,
  formGroup: string | null
): boolean {
  if (!medCanonicalUnit || !refCanonicalUnit) return true;
  if (medCanonicalUnit === refCanonicalUnit) return true;
  if (isMassUnit(medCanonicalUnit) && isMassUnit(refCanonicalUnit)) return true;
  // Allow SPRAY/PUFF equivalence only for spray formulations
  if (
    formGroup === 'SPRAY' &&
    (medCanonicalUnit === 'SPRAY' || medCanonicalUnit === 'PUFF') &&
    (refCanonicalUnit === 'SPRAY' || refCanonicalUnit === 'PUFF')
  ) {
    return true;
  }
  // Allow oral solid count (TAB/CAP/BIJI) vs mass unit (MG/G/MCG) when unit strength is known
  if (
    (medCanonicalUnit === 'TAB' || medCanonicalUnit === 'CAP') &&
    isMassUnit(refCanonicalUnit) &&
    hasUnitStrength
  ) {
    return true;
  }
  if (
    (refCanonicalUnit === 'TAB' || refCanonicalUnit === 'CAP') &&
    isMassUnit(medCanonicalUnit) &&
    hasUnitStrength
  ) {
    return true;
  }
  return false;
}

function nameOverlapScore(targetRaw: string, candidateRaw: string): number {
  const norm = normalizeDrugName(targetRaw);
  const refNorm = normalizeDrugName(candidateRaw);
  if (!norm || !refNorm) {
    const a = targetRaw.trim().toUpperCase();
    const b = candidateRaw.trim().toUpperCase();
    return a && b && a === b ? 1.0 : 0;
  }
  if (norm === refNorm) return 1.0;

  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  const refTokens = refNorm.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0 || refTokens.length === 0) return 0;

  const overlap = tokens.filter((t) => refTokens.includes(t)).length;
  return overlap / Math.max(tokens.length, refTokens.length);
}

export interface StrictMatchResolution {
  match: FormularyReference | null;
  candidates: FormularyReference[];
  mismatchReason: string | null;
}

function describeCandidateOption(ref: FormularyReference): string {
  const parts: string[] = [];
  if (ref.formulation) parts.push(ref.formulation);
  const unit = canonicalizeDoseUnit(ref.doseUnit);
  if (unit) parts.push(`(${unit})`);
  return parts.join(' ') || ref.drugName;
}

/**
 * Strictly matches a prescribed item against FormularyReference by:
 * 1. Generic Name OR Brand Name
 * 2. Formulation group (e.g. GARGLE vs SPRAY, CAP vs TAB)
 * 3. Dose unit compatibility (e.g. ML vs SPRAY, G vs GRAM)
 * 4. Strength (e.g. Capsule 30 mg vs Capsule 60 mg)
 */
export function resolveFormularyMatch(
  drugName: string,
  medDoseUnit: string,
  formulary: FormularyReference[]
): StrictMatchResolution {
  const rawUpperUnit = (medDoseUnit || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const medCanonicalUnit = canonicalizeDoseUnit(medDoseUnit);
  const explicitFormFromName = detectFormGroup(drugName);
  const formFromUnit =
    rawUpperUnit === 'BIJI'
      ? 'ORAL_SOLID'
      : medCanonicalUnit === 'SPRAY'
      ? 'SPRAY'
      : medCanonicalUnit === 'CAP'
      ? 'CAP'
      : medCanonicalUnit === 'TAB'
      ? 'TAB'
      : null;
  const targetForm = explicitFormFromName || formFromUnit;
  const targetStrength = extractUnitStrengthMg(drugName);

  // Step 1: Collect candidate rows matching either Generic Name or Brand Name
  const scoredCandidates: { ref: FormularyReference; score: number }[] = [];
  for (const ref of formulary) {
    const genericScore = nameOverlapScore(drugName, ref.drugName);
    const brandScore = ref.brandName ? nameOverlapScore(drugName, ref.brandName) : 0;
    // Also check if prescription text contains the full brand name verbatim (e.g. "BONJELA")
    const brandVerbatim =
      ref.brandName &&
      ref.brandName.trim().length >= 3 &&
      new RegExp(`\\b${ref.brandName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(
        drugName
      )
        ? 0.95
        : 0;
    const baseScore = Math.max(genericScore, brandScore, brandVerbatim);
    if (baseScore >= 0.65) {
      scoredCandidates.push({ ref, score: baseScore });
    }
  }

  if (scoredCandidates.length === 0) {
    return { match: null, candidates: [], mismatchReason: null };
  }

  scoredCandidates.sort((a, b) => b.score - a.score);
  const candidates = scoredCandidates.map((c) => c.ref);

  // Step 2: Strict filter by formulation group, unit compatibility, and strength
  let pool = scoredCandidates.map((c) => c.ref);

  // 2a) Formulation filter (if prescription specifies a formulation group)
  if (targetForm) {
    const hasExplicitFormCandidates = pool.some(
      (ref) => Boolean(ref.formGroup || detectFormGroup(`${ref.formulation || ''} ${ref.drugName}`))
    );
    if (hasExplicitFormCandidates) {
      const formMatched = pool.filter((ref) => {
        const refForm = ref.formGroup || detectFormGroup(`${ref.formulation || ''} ${ref.drugName}`);
        if (!refForm) return false;
        if (targetForm === 'ORAL_SOLID') {
          return refForm === 'TAB' || refForm === 'CAP' || refForm === 'ORAL_SOLID';
        }
        return refForm === targetForm;
      });
      if (formMatched.length === 0) {
        // Fallback check: if prescription didn't name form explicitly (only inferred from generic BIJI/TAB),
        // don't drop compatible single-unit oral forms with exact strength
        const avail = Array.from(new Set(candidates.map(describeCandidateOption))).join(', ');
        return {
          match: null,
          candidates,
          mismatchReason: `Formulation mismatch: prescribed '${shortenDrugDisplayName(drugName)}' (${targetForm}${medCanonicalUnit ? `, ${medCanonicalUnit}` : ''}) does not match formulary options (${avail}).`,
        };
      }
      pool = formMatched;
    }
  }

  // 2b) Unit compatibility filter (separates ML vs SPRAY, G vs ML, etc.)
  if (medCanonicalUnit) {
    const unitMatched = pool.filter((ref) => {
      const refUnit = canonicalizeDoseUnit(ref.doseUnit);
      const refForm = ref.formGroup || detectFormGroup(`${ref.formulation || ''} ${ref.drugName}`);
      const refStr = ref.strengthMg ?? extractUnitStrengthMg(`${ref.formulation || ''} ${ref.drugName}`);
      const hasStrength = targetStrength !== null || (refStr !== null && refStr !== undefined);
      if (rawUpperUnit === 'BIJI' && (refUnit === 'TAB' || refUnit === 'CAP')) {
        return true;
      }
      return areUnitsCompatible(medCanonicalUnit, refUnit, hasStrength, refForm || targetForm);
    });

    if (unitMatched.length === 0) {
      const avail = Array.from(new Set(candidates.map(describeCandidateOption))).join(', ');
      return {
        match: null,
        candidates,
        mismatchReason: `Unit mismatch: prescribed in ${medCanonicalUnit} does not match formulary unit (${avail}).`,
      };
    }
    pool = unitMatched;
  }

  // 2c) Strength filter (separates Dexlansoprazole Cap 30 mg vs Cap 60 mg)
  if (targetStrength !== null) {
    const hasStrengthCandidates = pool.some((ref) => {
      const s = ref.strengthMg ?? extractUnitStrengthMg(`${ref.formulation || ''} ${ref.drugName}`);
      return s !== null && s !== undefined;
    });
    if (hasStrengthCandidates) {
      const strengthMatched = pool.filter((ref) => {
        const refStr = ref.strengthMg ?? extractUnitStrengthMg(`${ref.formulation || ''} ${ref.drugName}`);
        if (refStr === null || refStr === undefined) return false;
        return Math.abs(refStr - targetStrength) <= Math.max(0.1, targetStrength * 0.02);
      });

      if (strengthMatched.length === 0) {
        const avail = Array.from(new Set(candidates.map(describeCandidateOption))).join(', ');
        return {
          match: null,
          candidates,
          mismatchReason: `Strength mismatch: prescribed ${formatDoseNumber(targetStrength)} mg does not match formulary strength (${avail}).`,
        };
      }
      pool = strengthMatched;
    }
  }

  return { match: pool[0] || null, candidates, mismatchReason: null };
}

/**
 * Convenience wrapper returning only the strict match (or null)
 */
export function findFormularyMatch(drugName: string, formulary: FormularyReference[], doseUnit = ''): FormularyReference | null {
  return resolveFormularyMatch(drugName, doseUnit, formulary).match;
}

const ORAL_SOLID_DOSE_UNITS = new Set([
  'BIJI', 'TAB', 'TABLET', 'TABLETS', 'CAP', 'CAPSULE', 'CAPSULES', 'KAPSUL',
]);

const DRUG_CLASS_GUIDANCE: Record<DrugClassTag, string> = {
  Extemp: 'Extemp (Blue) — Extemporaneous item (syrup available); verify formulation, stability & expiry.',
  Floorstock: 'Floorstock (Red) — Ward floorstock item; confirm if separate pharmacy supply is needed.',
};

function formatDoseNumber(n: number): string {
  return Number.isFinite(n) ? String(Number(n.toFixed(4))) : '0';
}

function formatFormularyCommonDose(ref: FormularyReference | null): string | null {
  if (!ref) return null;
  if (ref.commonDose && ref.commonDose.trim()) return ref.commonDose.trim();

  const parts: string[] = [];
  if (ref.minDose > 0 && ref.maxDose > 0) {
    const rng =
      ref.minDose === ref.maxDose
        ? `${formatDoseNumber(ref.minDose)} ${ref.doseUnit}`
        : `${formatDoseNumber(ref.minDose)}–${formatDoseNumber(ref.maxDose)} ${ref.doseUnit}`;
    parts.push(`${rng}${ref.doseType === 'daily_total' ? '/day' : ''}`);
  } else if (ref.maxDose > 0) {
    parts.push(`Max ${formatDoseNumber(ref.maxDose)} ${ref.doseUnit}${ref.doseType === 'daily_total' ? '/day' : ''}`);
  } else if (ref.minDose > 0) {
    parts.push(`Min ${formatDoseNumber(ref.minDose)} ${ref.doseUnit}`);
  }
  if (
    ref.maxDailyDose &&
    ref.maxDailyDose > 0 &&
    !(ref.doseType === 'daily_total' && ref.maxDailyDose === ref.maxDose)
  ) {
    parts.push(`Max ${formatDoseNumber(ref.maxDailyDose)} ${ref.doseUnit}/day`);
  }
  if (ref.allowedFrequencies && ref.allowedFrequencies.length > 0) {
    parts.push(ref.allowedFrequencies.join(', '));
  }
  if (ref.maxDurationDays > 0) {
    parts.push(`Max ${ref.maxDurationDays}d`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Screen individual medication item against Formulary, Common Errors & Jia Draft Definite Rules
 */
export function screenMedicationItem(
  med: PrescribedItem,
  patient: PrescriptionPatient,
  formulary: FormularyReference[],
  knownErrors: KnownErrorRule[],
  exceptions: ReviewedException[],
  jiaDraftRules: JiaDraftRule[] = []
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

  const matchResolution = resolveFormularyMatch(med.drugName, med.doseUnit, formulary);
  const matchedRef = matchResolution.match;
  const rawClass = matchedRef?.drugClass;
  const drugClass: DrugClassTag | null =
    rawClass === 'Extemp' || rawClass === 'Floorstock' ? rawClass : null;
  const commonDoseSummary = formatFormularyCommonDose(matchedRef);

  if (!matchedRef && matchResolution.mismatchReason) {
    const jenis = 'Unmatched Formulation / Strength';
    if (!isExcepted(med.drugName, jenis)) {
      const availOptions = Array.from(
        new Set(matchResolution.candidates.map(describeCandidateOption))
      ).join(', ');
      findings.push({
        outcome: 'UNABLE_TO_INTERPRET',
        jenisKesalahan: jenis,
        keterangan: matchResolution.mismatchReason,
        details: [{
          field: 'uninterpretable',
          prescribedValue: `${shortenDrugDisplayName(med.drugName)} (${med.doseValue} ${med.doseUnit})`,
          referenceValue: availOptions || 'Check hctm formulary',
          rationale: `Strict matching refused to compare against an incompatible formulation, unit, or strength. Available formulary entries: ${availOptions}.`,
        }],
      });
    }
  }

  if (matchedRef) {
    // --- Special Highlight Check (Blue Extemp [syrup] & Red Floorstock only; ignores CDR & DDA) ---
    if (drugClass) {
      const classJenis = drugClass === 'Extemp' ? 'Extemp (Syrup)' : 'Floorstock';
      if (!isExcepted(matchedRef.drugName, classJenis)) {
        findings.push({
          outcome: 'UNUSUAL',
          jenisKesalahan: classJenis,
          keterangan: DRUG_CLASS_GUIDANCE[drugClass],
          details: [{
            field: 'drug_class',
            prescribedValue: `${classJenis} (${matchedRef.drugName})`,
            referenceValue: commonDoseSummary || `${classJenis} check`,
            rationale: matchedRef.notes
              ? `${DRUG_CLASS_GUIDANCE[drugClass]} Note: ${matchedRef.notes}`
              : DRUG_CLASS_GUIDANCE[drugClass],
          }]
        });
      }
    }

    // Matched Formulary entry exists! Check Single Dose, Daily Total (dose × frequency), Allowed Freqs, Max Duration
    const refUnit = canonicalizeDoseUnit(matchedRef.doseUnit || 'MG') || 'MG';
    const medUnit = canonicalizeDoseUnit(med.doseUnit);
    const effectiveFreqTimes = med.freqTimes > 0 ? med.freqTimes : 1;

    // Convert prescribed single dose into the formulary's unit when compatible
    let singleDoseComparable: number | null = null;
    const comparableUnitLabel = refUnit.toLowerCase();

    if (UNIT_TO_MG[refUnit] !== undefined) {
      if (med.doseMg !== null) {
        singleDoseComparable = med.doseMg / UNIT_TO_MG[refUnit];
      } else if (
        (medUnit === 'TAB' || medUnit === 'CAP') &&
        matchedRef.strengthMg &&
        matchedRef.strengthMg > 0
      ) {
        singleDoseComparable = (med.doseValue * matchedRef.strengthMg) / UNIT_TO_MG[refUnit];
      }
    } else if (
      areUnitsCompatible(
        medUnit,
        refUnit,
        Boolean(matchedRef.strengthMg),
        matchedRef.formGroup || detectFormGroup(`${matchedRef.formulation || ''} ${matchedRef.drugName}`)
      )
    ) {
      singleDoseComparable = med.doseValue;
    }

    // --- Dose Bounds & Max Daily Dose (dose × frequency) Cross-Check ---
    if (singleDoseComparable !== null) {
      const TOLERANCE = 0.02; // 2% rounding tolerance
      const minBound = matchedRef.minDose;
      const maxBound = matchedRef.maxDose;
      const maxDailyBound =
        matchedRef.maxDailyDose && matchedRef.maxDailyDose > 0
          ? matchedRef.maxDailyDose
          : matchedRef.doseType === 'daily_total' && maxBound > 0
          ? maxBound
          : 0;
      const dailyDoseComparable = singleDoseComparable * effectiveFreqTimes;
      const freqLabel =
        med.freqCode.toLowerCase().includes('x/day')
          ? med.freqCode
          : `${med.freqCode} (${formatDoseNumber(effectiveFreqTimes)}x/day)`;
      const isDailyBasis = matchedRef.doseType === 'daily_total';
      const activeDoseValue = isDailyBasis ? dailyDoseComparable : singleDoseComparable;
      const basisSuffix = isDailyBasis ? '/day' : '';

      let flaggedDailyOverdose = false;

      // 1) Cross-check Total Daily Dose (dose × frequency) against maxDailyDose / daily max cap
      if (maxDailyBound > 0 && dailyDoseComparable > maxDailyBound * (1 + TOLERANCE)) {
        const jenis = 'Wrong Dose';
        flaggedDailyOverdose = true;
        if (!isExcepted(matchedRef.drugName, jenis)) {
          findings.push({
            outcome: 'UNUSUAL',
            jenisKesalahan: jenis,
            keterangan: `Max daily dose exceeded: ${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel} × ${freqLabel} = ${formatDoseNumber(dailyDoseComparable)} ${comparableUnitLabel}/day INSTEAD OF max ${formatDoseNumber(maxDailyBound)} ${comparableUnitLabel}/day`,
            details: [{
              field: 'dose',
              prescribedValue: `${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel} × ${formatDoseNumber(effectiveFreqTimes)} = ${formatDoseNumber(dailyDoseComparable)} ${comparableUnitLabel}/day`,
              referenceValue: `Max ${formatDoseNumber(maxDailyBound)} ${comparableUnitLabel}/day`,
              rationale: `Total daily dose (${formatDoseNumber(dailyDoseComparable)} ${comparableUnitLabel}/day) calculated from dose × frequency exceeds the formulary maximum daily dose of ${formatDoseNumber(maxDailyBound)} ${comparableUnitLabel}/day.`
            }]
          });
        }
      }

      // 2) Check Min / Max Bounds (single-dose basis, or daily-total basis if doseType === 'daily_total')
      if (minBound > 0 && activeDoseValue < minBound * (1 - TOLERANCE)) {
        const jenis = 'Wrong Dose';
        if (!isExcepted(matchedRef.drugName, jenis)) {
          const calcText = isDailyBasis
            ? `${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel} × ${freqLabel} = ${formatDoseNumber(dailyDoseComparable)} ${comparableUnitLabel}/day`
            : `${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel}`;
          findings.push({
            outcome: 'UNUSUAL',
            jenisKesalahan: jenis,
            keterangan: `Sub-therapeutic dose: Prescribed ${calcText} INSTEAD OF min required ${formatDoseNumber(minBound)} ${comparableUnitLabel}${basisSuffix} (Range: ${formatDoseNumber(minBound)}–${formatDoseNumber(maxBound)} ${comparableUnitLabel}${basisSuffix})`,
            details: [{
              field: 'dose',
              prescribedValue: `${calcText} (${med.doseValue} ${med.doseUnit})`,
              referenceValue: `${formatDoseNumber(minBound)} ${comparableUnitLabel}${basisSuffix}${maxBound > 0 ? ` - ${formatDoseNumber(maxBound)} ${comparableUnitLabel}${basisSuffix}` : '+'}`,
              rationale: `Prescribed dose falls below the minimum therapeutic threshold of ${formatDoseNumber(minBound)} ${comparableUnitLabel}${basisSuffix}.`
            }]
          });
        }
      } else if (
        maxBound > 0 &&
        !(isDailyBasis && flaggedDailyOverdose) &&
        activeDoseValue > maxBound * (1 + TOLERANCE)
      ) {
        const jenis = 'Wrong Dose';
        if (!isExcepted(matchedRef.drugName, jenis)) {
          const calcText = isDailyBasis
            ? `${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel} × ${freqLabel} = ${formatDoseNumber(dailyDoseComparable)} ${comparableUnitLabel}/day`
            : `${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel}`;
          findings.push({
            outcome: 'UNUSUAL',
            jenisKesalahan: jenis,
            keterangan: `Overdose alert: Prescribed ${calcText} INSTEAD OF max allowed ${formatDoseNumber(maxBound)} ${comparableUnitLabel}${basisSuffix} (Range: ${formatDoseNumber(minBound)}–${formatDoseNumber(maxBound)} ${comparableUnitLabel}${basisSuffix})`,
            details: [{
              field: 'dose',
              prescribedValue: `${calcText} (${med.doseValue} ${med.doseUnit})`,
              referenceValue: `${minBound > 0 ? `${formatDoseNumber(minBound)}-` : ''}${formatDoseNumber(maxBound)} ${comparableUnitLabel}${basisSuffix}`,
              rationale: `Prescribed dose exceeds the maximum safe limit of ${formatDoseNumber(maxBound)} ${comparableUnitLabel}${basisSuffix}.`
            }]
          });
        }
      } else if (!flaggedDailyOverdose && (minBound > 0 || maxBound > 0 || maxDailyBound > 0)) {
        details.push({
          field: 'dose',
          prescribedValue: `${formatDoseNumber(singleDoseComparable)} ${comparableUnitLabel} (${formatDoseNumber(dailyDoseComparable)} ${comparableUnitLabel}/day)`,
          referenceValue: `${minBound > 0 ? `${formatDoseNumber(minBound)}-` : ''}${maxBound > 0 ? formatDoseNumber(maxBound) : ''}${comparableUnitLabel}${maxDailyBound > 0 ? ` · Max ${formatDoseNumber(maxDailyBound)} ${comparableUnitLabel}/day` : ''}`,
          rationale: `Prescribed dose and calculated daily total are within safe formulary bounds.`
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

  // --- Step 2B: Screening Rules (Tablet/Capsule Increments & Custom Rules) ---
  const doseUnitUpper = (med.doseUnit || '').toUpperCase();
  if (ORAL_SOLID_DOSE_UNITS.has(doseUnitUpper) && med.doseValue > 0 && !Number.isNaN(med.doseValue)) {
    const matchingIncRule = jiaDraftRules.find(
      (r) =>
        r.ruleType === 'increment' &&
        (r.drugKeyword === 'ALL' || drugUpper.includes(r.drugKeyword))
    );

    const explicitIncrements = matchingIncRule?.allowedIncrements;
    let isValidFraction = true;
    if (explicitIncrements && explicitIncrements.length > 0) {
      const fractionalPart = Number((med.doseValue % 1).toFixed(4));
      isValidFraction =
        explicitIncrements.some((inc) => Math.abs(inc - med.doseValue) <= 0.001) ||
        (fractionalPart === 0) ||
        explicitIncrements.some((inc) => Math.abs(inc - fractionalPart) <= 0.001);
    } else {
      // Standard tablet/capsule rule: multiples of 0.25 (e.g. 0.25, 0.5, 1, 1.25, 1.5, 2; reject 1.99)
      isValidFraction = Math.abs(med.doseValue * 4 - Math.round(med.doseValue * 4)) <= 0.001;
    }

    if (
      !isValidFraction &&
      !isExcepted(med.drugName, 'Screening Rule') &&
      !isExcepted(med.drugName, 'Definite Rule (jia draft)')
    ) {
      findings.push({
        outcome: 'KNOWN_ERROR_PATTERN',
        jenisKesalahan: 'Screening Rule',
        keterangan: `Invalid tablet/capsule fraction: Prescribed ${med.doseValue} ${med.doseUnit} — use standard increments (e.g. 0.5, 1, 1.25, 1.5, 2).`,
        details: [{
          field: 'definite_rule',
          prescribedValue: `${med.doseValue} ${med.doseUnit}`,
          referenceValue: matchingIncRule?.correctGuidance || 'Acceptable increments: 0.25, 0.5, 1, 1.25, 1.5, 2...',
          rationale: matchingIncRule?.notes || `Non-standard decimal (${med.doseValue} ${med.doseUnit}) violates screening rules tablet increment check.`
        }]
      });
    }
  }

  for (const jRule of jiaDraftRules) {
    if (jRule.ruleType !== 'forbidden_pattern' || !jRule.wrongPattern) continue;
    if (jRule.drugKeyword !== 'ALL' && !drugUpper.includes(jRule.drugKeyword)) continue;
    const regex = new RegExp(jRule.wrongPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (
      regex.test(med.rawLine) &&
      !isExcepted(med.drugName, 'Screening Rule') &&
      !isExcepted(med.drugName, 'Definite Rule (jia draft)')
    ) {
      findings.push({
        outcome: 'KNOWN_ERROR_PATTERN',
        jenisKesalahan: 'Screening Rule',
        keterangan: `Screening rule matched: '${jRule.wrongPattern}' — ${jRule.correctGuidance || jRule.notes || 'Verify order'}.`,
        details: [{
          field: 'definite_rule',
          prescribedValue: med.rawLine,
          referenceValue: jRule.correctGuidance || 'screening rules',
          rationale: jRule.notes || 'Matched custom rule in screening rules tab.'
        }]
      });
    }
  }

  // --- Step 3: Quantity Calculation Check (with 5-day inpatient supply default) ---
  const isSelfFunded =
    (med.kategori || '').toUpperCase() === 'SF' ||
    /\(SF\)/i.test(med.drugName);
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

    // Inpatient orders normally supply 5 days by default even when total prescription duration differs
    const inpatient5DayQty = med.doseValue * med.freqTimes * INPATIENT_DEFAULT_SUPPLY_DAYS;
    const matchesInpatient5Day =
      Math.abs(inpatient5DayQty - med.dispensedQty) <= Math.max(1, inpatient5DayQty * 0.05) ||
      Math.abs(Math.ceil(inpatient5DayQty) - med.dispensedQty) <= 0.01;

    const matchesExactOrRounded =
      Math.abs(expectedQty - med.dispensedQty) <= Math.max(1, expectedQty * 0.05) ||
      Math.abs(roundedExpected - med.dispensedQty) <= 0.01 ||
      matchesInpatient5Day;

    if (!matchesExactOrRounded) {
      const jenis = 'Transcription Errors';
      if (!isExcepted(med.drugName, jenis)) {
        findings.push({
          outcome: 'UNUSUAL',
          jenisKesalahan: jenis,
          keterangan: `Quantity discrepancy: Expected ${expectedQty} ${med.doseUnit} (Dose ${med.doseValue} x Freq ${med.freqTimes} x ${effectiveDays} Days, or ${inpatient5DayQty} for 5-day inpatient supply), but dispensed ${med.dispensedQty}`,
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
    drugClass,
    commonDoseSummary,
  };
}

/**
 * Screen complete patient block or full prescription text
 */
export function screenFullPrescription(
  text: string,
  formulary: FormularyReference[],
  knownErrors: KnownErrorRule[],
  exceptions: ReviewedException[],
  jiaDraftRules: JiaDraftRule[] = []
): ScreenedPrescriptionResult {
  const patient = parsePatientHeader(text);
  const medItems = parseMedicationLines(text);

  const itemResults: ScreenedItemResult[] = medItems.map(med => 
    screenMedicationItem(med, patient, formulary, knownErrors, exceptions, jiaDraftRules)
  );

  // Check duplicate medications across the same prescription (by normalized drug name + formulation group)
  const drugGroups = new Map<string, number[]>();
  itemResults.forEach((res, idx) => {
    const baseKey = normalizeDrugName(res.item.drugName) || res.item.drugName.trim().toUpperCase();
    if (!baseKey) return;
    const formGrp = detectFormGroup(res.item.drugName) || 'GENERAL';
    const key = `${baseKey}::${formGrp}`;
    const list = drugGroups.get(key) || [];
    list.push(idx);
    drugGroups.set(key, list);
  });

  drugGroups.forEach((indices, compositeKey) => {
    if (indices.length < 2) return;
    const normKey = compositeKey.split('::')[0];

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
  exceptions: ReviewedException[],
  jiaDraftRules: JiaDraftRule[] = []
): ScreenedPrescriptionResult[] {
  const blocks = splitPrescriptionBlocks(text);
  const results = blocks
    .map((block) => screenFullPrescription(block, formulary, knownErrors, exceptions, jiaDraftRules))
    .filter((res) => res.items.length > 0);

  if (results.length === 0) {
    return [screenFullPrescription(text, formulary, knownErrors, exceptions, jiaDraftRules)];
  }
  return results;
}
