import { FormularyReference, KnownErrorRule, ScreenedPrescriptionResult, ReviewedException } from '../types';

export const INITIAL_FORMULARY_DATA: FormularyReference[] = [
  {
    id: 'ref-1',
    drugName: 'AZITHROMYCIN 250MG TAB',
    normalizedName: 'AZITHROMYCIN',
    minDose: 250,
    maxDose: 500,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD'],
    maxDurationDays: 5,
    category: 'A*',
    indication: 'Respiratory tract & community acquired infections',
    notes: 'Standard adult dose: 500mg OD for 3 days or 500mg day 1 then 250mg OD for days 2-5.',
  },
  {
    id: 'ref-2',
    drugName: 'AMLODIPINE 10MG TAB',
    normalizedName: 'AMLODIPINE',
    minDose: 2.5,
    maxDose: 10,
    maxDailyDose: 10,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD'],
    maxDurationDays: 90,
    category: 'B',
    indication: 'Hypertension, Angina pectoris',
    notes: 'Max 10mg once daily. Higher doses cause severe peripheral edema.',
  },
  {
    id: 'ref-3',
    drugName: 'PARACETAMOL 500MG TAB',
    normalizedName: 'PARACETAMOL',
    minDose: 500,
    maxDose: 1000,
    maxDailyDose: 4000,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['QID', 'TDS', 'BD', 'PRN'],
    maxDurationDays: 30,
    category: 'C',
    indication: 'Mild to moderate pain, Pyrexia',
    notes: 'Max single dose: 1000mg. Max daily total dose: 4000mg (4g/day).',
  },
  {
    id: 'ref-4',
    drugName: 'AUGMENTIN 625MG TAB (AMOXICILLIN/CLAVULANATE)',
    normalizedName: 'AMOXICILLIN CLAVULANATE',
    minDose: 375,
    maxDose: 1000,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['BD', 'TDS'],
    maxDurationDays: 14,
    category: 'A/KK',
    indication: 'Bacterial infections',
    notes: 'Usually given BD (625mg/1g) or TDS (375mg/625mg). Max 14 days without review.',
  },
  {
    id: 'ref-5',
    drugName: 'METFORMIN 500MG TAB',
    normalizedName: 'METFORMIN',
    minDose: 500,
    maxDose: 1000,
    maxDailyDose: 2500,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD', 'BD', 'TDS'],
    maxDurationDays: 90,
    category: 'B',
    indication: 'Type 2 Diabetes Mellitus',
    notes: 'Max daily dose: 2500mg. Take with or after meals to reduce GI adverse effects.',
  },
  {
    id: 'ref-6',
    drugName: 'ATORVASTATIN 20MG TAB',
    normalizedName: 'ATORVASTATIN',
    minDose: 10,
    maxDose: 80,
    maxDailyDose: 80,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD', 'ON'],
    maxDurationDays: 90,
    category: 'B',
    indication: 'Hypercholesterolemia, Primary prevention of CVD',
    notes: 'Single daily dose in evening or bedtime. Max 80mg daily.',
  },
  {
    id: 'ref-7',
    drugName: 'PANTOPRAZOLE 40MG TAB',
    normalizedName: 'PANTOPRAZOLE',
    minDose: 20,
    maxDose: 40,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD', 'BD'],
    maxDurationDays: 56,
    category: 'B',
    indication: 'Gastro-esophageal reflux disease, Peptic ulcer',
    notes: 'Standard dose 40mg OD before breakfast. BD for severe erosive esophagitis.',
  },
  {
    id: 'ref-8',
    drugName: 'VANCOMYCIN 500MG INJ',
    normalizedName: 'VANCOMYCIN',
    minDose: 500,
    maxDose: 1500,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['BD', 'TDS', 'QID'],
    maxDurationDays: 14,
    category: 'A*',
    indication: 'MRSA infections, Severe Gram-positive sepsis',
    notes: 'Therapeutic drug monitoring (TDM) mandatory. Weight and renal function dependent.',
  },
  {
    id: 'ref-9',
    drugName: 'GENTAMICIN 80MG/2ML INJ',
    normalizedName: 'GENTAMICIN',
    minDose: 80,
    maxDose: 240,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD', 'BD', 'TDS'],
    maxDurationDays: 7,
    category: 'A*',
    indication: 'Severe Gram-negative infection',
    notes: 'Once-daily dosing preferred. Monitor trough serum levels and renal function.',
  },
  {
    id: 'ref-10',
    drugName: 'INSULIN ACTRAPID 100IU/ML 10ML VIAL',
    normalizedName: 'INSULIN ACTRAPID',
    minDose: 2,
    maxDose: 30,
    doseUnit: 'UNIT',
    doseType: 'single',
    allowedFrequencies: ['TDS', 'BD', 'PRN'],
    maxDurationDays: 30,
    category: 'B',
    indication: 'Diabetes Mellitus (Soluble Short-Acting Insulin)',
    notes: 'Administer 30 mins before meal. Dose tailored to blood glucose profile.',
  },
  {
    id: 'ref-11',
    drugName: 'PERINDOPRIL 4MG TAB',
    normalizedName: 'PERINDOPRIL',
    minDose: 2,
    maxDose: 8,
    maxDailyDose: 8,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD'],
    maxDurationDays: 90,
    category: 'B',
    indication: 'Hypertension, Heart Failure',
    notes: 'Max 8mg once daily in morning before food.',
  },
  {
    id: 'ref-12',
    drugName: 'FUROSEMIDE 40MG TAB',
    normalizedName: 'FUROSEMIDE',
    minDose: 20,
    maxDose: 80,
    doseUnit: 'MG',
    doseType: 'single',
    allowedFrequencies: ['OD', 'BD'],
    maxDurationDays: 60,
    category: 'B',
    indication: 'Edema associated with heart failure, renal disease',
    notes: 'Morning dose preferred to avoid nocturia.',
  }
];

export const INITIAL_KNOWN_ERRORS_DATA: KnownErrorRule[] = [
  {
    id: 'err-1',
    flagType: 'Item',
    drugKeyword: 'UNASYN',
    attribute: 'Frequency',
    wrongValue: 'TDS',
    correctValue: 'BD',
    jenisKesalahan: 'Wrong dosing schedule-Frequency',
    notes: 'Unasyn (Ampicillin/Sulbactam) oral formulation is prescribed BD, not TDS.',
  },
  {
    id: 'err-2',
    flagType: 'Item',
    drugKeyword: 'BROMHEXINE',
    attribute: 'Form',
    wrongValue: 'INJECTION',
    correctValue: 'ELIXIR / TABLET',
    jenisKesalahan: 'Wrong Route',
    notes: 'Bromhexine is for oral administration (elixir/tab). Injectable route is incorrect.',
  },
  {
    id: 'err-3',
    flagType: 'Sentence',
    drugKeyword: 'ISMN',
    attribute: 'Text',
    wrongValue: 'ISMN 60MG',
    correctValue: 'ISDN 60MG / ISMN 20MG',
    jenisKesalahan: 'Wrong Drug',
    notes: 'Look-alike sound-alike (LASA) mixup between ISMN and ISDN.',
  },
  {
    id: 'err-4',
    flagType: 'Item',
    drugKeyword: 'PARACETAMOL',
    attribute: 'Dose',
    wrongValue: '2000MG',
    correctValue: '1000MG MAX PER DOSE',
    jenisKesalahan: 'Wrong Dose',
    notes: 'Prescribing 4 tablets (2000mg) Paracetamol at once exceeds safe single dose capacity.',
  },
  {
    id: 'err-5',
    flagType: 'Item',
    drugKeyword: 'GENTAMICIN',
    attribute: 'Frequency',
    wrongValue: 'QID',
    correctValue: 'OD OR BD',
    jenisKesalahan: 'Wrong dosing schedule-Frequency',
    notes: 'Gentamicin given QID risks severe nephrotoxicity and ototoxicity.',
  }
];

export const INITIAL_REVIEWED_EXCEPTIONS: ReviewedException[] = [
  {
    id: 'ex-1',
    scope: 'This Patient Only',
    rn: 'N882310',
    drugKeyword: 'VANCOMYCIN',
    jenisKesalahan: 'Wrong Dose',
    reason: 'Confirmed TDM high trough level requirement by Nephrology team on 05/08/2026.',
    dateAdded: '2026-08-05',
  }
];

export const SAMPLE_PRESCRIPTION_TEXTS = [
  {
    name: 'Sample 1: Mixed Prescription (Normal, Overdose, Wrong Freq & LASA)',
    text: `Nama : AHMAD ADAM SHAHAIMAN
MRN : N994112
Wad : Wad 5B
Tarikh : 10/08/2026

1. AMLODIPINE 10MG TAB B 2 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 60 BIJI

2. PARACETAMOL 500MG TAB C 4 BIJI 4 x Sehari 7 Hari
Disediakan : 7 Hari 112 BIJI

3. BROMHEXINE 8MG TAB C 1 BIJI 3 x Sehari 5 Hari
Disediakan : 5 Hari 15 BIJI

4. UNASYN 375MG TAB A* 1 BIJI 3 x Sehari 7 Hari
Disediakan : 7 Hari 21 BIJI

5. RAREMEDICINE UNKNOWN 100MG TAB B 1 BIJI 1 x Sehari 10 Hari
Disediakan : 10 Hari 10 BIJI
`
  },
  {
    name: 'Sample 2: Normal Clean Prescription (All 3 Normal)',
    text: `Nama : SITI NURHALIZA BINTI ROSLI
MRN : N773219
Wad : Klinik Pakar Perubatan
Tarikh : 10/08/2026

1. AZITHROMYCIN 250MG TAB A* 2 BIJI 1 x Sehari 3 Hari
Disediakan : 3 Hari 6 BIJI

2. METFORMIN 500MG TAB B 1 BIJI 2 x Sehari 30 Hari
Disediakan : 30 Hari 60 BIJI

3. ATORVASTATIN 20MG TAB B 1 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 30 BIJI
`
  },
  {
    name: 'Sample 3: Quantity Discrepancy & Overdose (Unusual Outcome)',
    text: `Nama : CHENG WEI LUN
MRN : N445102
Wad : Wad 8A
Tarikh : 10/08/2026

1. AMLODIPINE 10MG TAB B 3 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 30 BIJI

2. PANTOPRAZOLE 40MG TAB B 2 BIJI 3 x Sehari 14 Hari
Disediakan : 14 Hari 84 BIJI
`
  },
  {
    name: 'Sample 4: Duplicate Medication (Shows Both) + 3 Passed Items',
    text: `Nama : NURUL HIDAYAH BINTI ZAINAL
MRN : N552819
Wad : Wad 3C
Tarikh : 10/08/2026

1. METFORMIN 500MG TAB B 1 BIJI 2 x Sehari 30 Hari
Disediakan : 30 Hari 60 BIJI

2. AMLODIPINE 5MG TAB B 1 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 30 BIJI

3. ATORVASTATIN 20MG TAB B 1 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 30 BIJI

4. AMLODIPINE 10MG TAB B 1 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 30 BIJI

5. VITAMIN C 100MG TAB C 1 BIJI 1 x Sehari 30 Hari
Disediakan : 30 Hari 30 BIJI
`
  }
];
