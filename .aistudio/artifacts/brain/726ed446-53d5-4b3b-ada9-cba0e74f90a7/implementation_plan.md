# Free Browser PDF Extraction & Precision Screening Fixes

This update eliminates mandatory Gemini API costs by extracting digital PDFs and scanned documents directly in the browser, fixes the multi-patient merging and false-positive `Unusual` / `Known Error` flags observed on real hospital prescriptions, and resolves the Vercel serverless crash.

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Preferences & Screening Fixes**
> - **Zero-Cost PDF & Scan Reading**: Free browser extraction by default (digital PDF text + local browser OCR), with Gemini AI OCR kept optional.
> - **Editable Scan Fallback**: If a messy scan yields 0 auto-parsed medication lines, open an editable text preview to fix and re-screen immediately.
> - **Eliminating False-Positive Flags**: Split multi-prescription batches by patient/prescription boundary so drugs from different patients are never flagged as duplicates, skip `0` / container-unit quantity mismatches (like `(SF)` items, gels, or 3-day ward vial supplies), and align formulary unit, blank-limit, and frequency checks with real Google Sheet rows.

## 1. Overview & Core Concept

- **What It Does**:
  1. Reads computer-generated hospital PDFs and scanned forms directly inside the browser with zero API cost, falling back to an inline editable text preview if any scan fails auto-parsing.
  2. Fixes why valid formulary medications (`Telmisartan`, `Pantoprazole`, `Potassium Chloride`, `Ketoprofen Gel`, `Colchicine`, `Allopurinol`, `Ezetimibe`, `Esomeprazole`, `Levetiracetam`, etc.) were falsely flagged as `Known Error` or `Unusual` during real batch runs.
- **Root Causes Identified From Your Real Prescription Output**:
  - **Multi-Patient Merging -> False Duplicates**: A multi-prescription batch of 24 items (where item numbers reset `01.`, `02.` across multiple slips) was combined under one patient (`WAN SILMY, WAN SULAIMAN`), causing `Pantoprazole`, `Rosuvastatin`, and `Potassium Chloride` across *different* prescriptions to falsely trigger `Double/Duplicate Med (Known Error)`.
  - **Blank/Mismatched Formulary Limits -> False `Unusual` Overdose**: Blank `max_dose` cells in the Sheet defaulted to `0`, flagging normal doses as exceeding `0mg`; blank `allowed_freqs` cells defaulted to `OD/BD/TDS` only, falsely flagging valid `QID`/`STAT` orders; and doses in `G`, `MCG`, `BIJI`, or `SACHET` were compared directly against `MG` numbers without unit conversion.
  - **`Dispensed: 0`, `(SF)`, and Tube/Vial Units -> False `Unusual` Quantity**: Self-funded `(SF)` items with `Disediakan : 5 Hari 0 BIJI`, topical gels dispensed as `1` tube (`1 G BD 5 Hari`), and ward supplies dispensed for `3 Hari` (`6` vials instead of `5 Hari`) triggered false quantity discrepancies.

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Free Browser Upload (Default)**: Upload tab defaults to **Free Browser Extract** (digital PDF text first, automatic local browser OCR with tabular progress `Reading page 1 of 2 · 64%` for scanned pages/images).
  2. **Multi-Prescription Batch Cards**: Uploading a multi-patient PDF or pasting multiple prescriptions automatically splits them into separate patient prescription cards—each with its own patient header, error-only default view, and **Show All** toggle.
  3. **Clean Error-Only Signal**: Only genuine dose errors, formulary rule violations, matching known error rules, or true intra-prescription duplicates appear in the default Errors view; clean formulary items stay hidden until **Show All** is toggled.
  4. **Editable Scan Fallback**: If a noisy scan parses 0 medication lines, an inline **Editable Extracted Text** panel opens pre-filled with the raw OCR text so you can adjust formatting and click **Screen Edited Text** (or optionally click **Retry with Gemini AI**).
  5. **Optional Server AI Mode**: Switching to **Gemini AI (Optional)** uses the fixed `/api/ocr-extract` endpoint; without `GEMINI_API_KEY`, it returns a clear message instead of crashing with `FUNCTION_INVOCATION_FAILED`.
- **Visual Identity & Design Discipline**:
  - Crisp neutral white and cool slate surfaces (`border border-slate-200`, single-elevation depth), segmented mode toggles, monospace tabular figures (`font-mono tabular-nums`) for doses, percentages, and editable lines, and explicit icon + label semantic states without pill clutter.

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Split Multi-Prescription Batches Automatically**
  - *Chosen Approach*: Split raw or extracted text at each patient header (`Nama :` / `MRN :` / `RN PESAKIT :`) and whenever numbered medication lines reset (e.g., item `01.` appearing after `04.`) when no new header is present, inheriting or clearly labeling continuation slips.
  - *Why*: Prevents separate prescriptions in one PDF/paste from colliding under the first patient's name and creating false duplicate alerts.
  - *Alternatives Considered*: Requiring users to upload one prescription page at a time (impractical for daily ward PDFs).
- **Decision 2: Unit-Aware & Sparse-Safe Formulary Screening**
  - *Chosen Approach*: Ignore `minDose` / `maxDose` checks when the Sheet cell is blank or `0`; leave `allowedFrequencies` unrestricted when blank; convert between `MG`, `G`, `MCG`, or countable `BIJI`/`TAB` units cleanly; support `daily_total` vs `single` dose checking; and prefer dosage-form matches (`TAB` vs `INJ` vs `GEL`).
  - *Why*: Real hospital `database` sheets often omit min/max bounds for pastes/kits/unrestricted drugs or express topical/tablet bounds in `G` or `BIJI`.
  - *Alternatives Considered*: Forcing every Google Sheet row to conform to strict `MG` + `OD/BD/TDS` cells (creates constant false positives).
- **Decision 3: Realistic Dispensed Quantity Check + Browser-First OCR**
  - *Chosen Approach*: Skip quantity math when `dispensedQty <= 0` (such as `(SF)` or patient-own-supply orders) or when prescribed dose unit (`MG`, `G`, `ML`) differs from dispensed container unit (`VIAL`, `TUBE`, `KIT`, `BOT`), calculate expected quantity using the `Disediakan : X Hari` days when provided, allow ceiling rounding for half-tablets (`2.5 -> 3`), and keep PDF/OCR local by default.
  - *Why*: Matches real hospital ward dispensing practices while eliminating mandatory API key costs.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Data Flow Diagram**:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│             Upload / Paste Workspace (Free Browser Extract Default)     │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ .pdf / image / pasted text
                                    ▼
                 ┌─────────────────────────────────────┐
                 │ 1. Free Browser Extraction          │
                 │  • Digital PDF -> Text layer read   │
                 │  • Scanned PDF/Img -> Canvas + OCR  │
                 └──────────────────┬──────────────────┘
                                    │ Full Extracted Text
                                    ▼
                 ┌─────────────────────────────────────┐
                 │ 2. Multi-Prescription Splitter      │
                 │  • Splits by patient headers (Nama) │
                 │    & item-number resets (04 -> 01)  │
                 └──────────────────┬──────────────────┘
                                    │ 1..N Independent Prescription Blocks
                                    ▼
                 ┌─────────────────────────────────────┐
                 │ 3. Precision Screening Engine       │
                 │  • Unit-aware Min/Max (skip if 0)   │
                 │  • Freq check only if sheet defines │
                 │  • Qty check uses Disediakan days,  │
                 │    ignores 0/SF & vial/tube units   │
                 │  • Duplicates scoped per Rx block   │
                 └──────────────────┬──────────────────┘
                                    │
                  ┌─────────────────┴─────────────────┐
                  ▼                                   ▼
      [ >= 1 Meds Parsed ]                  [ 0 Meds Parsed ]
   Render per-Rx cards in                Open Editable Extracted Text
   Errors-only view (+ Show All)         Preview to edit & re-screen
```

- **State & Component Behavior**:
  - `splitPrescriptionBlocks(text)`: Splits batch text into individual prescriptions (`screenBatchPrescriptions`) so `handleRunScreening` and file upload log each patient's prescription cleanly instead of merging 24 lines into 1 card.
  - `mapRowsToFormulary`: Preserves `0` / empty bounds without inventing `OD/BD/TDS` restrictions, parses dose range strings cleanly, and preserves `doseUnit` for unit-aware comparison.
  - `extractionMode` (`'free'` | `'gemini'`): Defaults to `'free'` in the browser; optional `'gemini'` route fixed for Vercel Node ESM compatibility so it never crashes with `FUNCTION_INVOCATION_FAILED`.
