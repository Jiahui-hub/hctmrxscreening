# MedScreen Clinical Workspace & Live Google Sheets Bridge

Redesigning the Medication Screening Assistant into a clean, easy-to-navigate 3-tab clinical workspace with a dedicated Sheet Settings panel that reads live data from your Google Sheet (`database` and `medication error` tabs) via a Google Apps Script Web App URL bridge—fully compatible with Vercel deployment.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> The following architectural and UX choices were confirmed during clarification and form the foundation of this plan:

- **Google Sheet Connection Method**: **Google Apps Script Web App URL bridge** (`doGet` JSON endpoint deployed from your spreadsheet's Apps Script project). Works reliably from both AI Studio and Vercel without requiring Google Cloud OAuth setup or redirect URI allowlisting.
- **Sync Direction**: **Read-only from Google Sheet**. The web app pulls your `database` (formulary reference) and `medication error` (known error patterns) tabs into the screening engine, while keeping built-in sample data as an offline fallback.
- **Simplified Navigation**: **3 core tabs** (`Screen`, `Reference & Errors`, `Analytics`) plus a dedicated **Sheet Settings** view accessible from the primary header action.
- **Configurable Mapping**: Users can paste their **Google Sheet URL** (for quick access), paste their **Apps Script Web App URL**, specify their exact **tab names** (e.g., `database`, `medication error`), and map sheet columns inside **Sheet Settings**.

> [!NOTE]
> **Answering Your Vercel Question**: Yes — once linked via the Apps Script Web App URL, deploying this app to **Vercel** will continue to read your live Google Sheet automatically. Because Google Apps Script Web Apps serve read-only `GET` JSON responses over HTTPS with cross-origin support, Vercel can read your spreadsheet directly from the browser without needing server secrets. (If you also use the PDF OCR upload feature on Vercel, you will only need to add `GEMINI_API_KEY` to your Vercel project environment variables.)

---

## 1. Overview & Core Concept

- **What It Does**: Provides hospital pharmacists with a focused, low-friction clinical screening workspace that evaluates prescription text or uploaded PDFs against live formulary min/max dosage bounds and known medication error rules pulled directly from a multi-tab Google Sheet.
- **Target Audience**: Clinical and outpatient hospital pharmacists screening prescriptions daily, who maintain their drug formulary and detected error patterns inside a shared Google Sheet.
- **Key Value**: Eliminates manual copy-pasting or re-uploading Excel files whenever the team updates their Google Sheet. Pharmacists open the web app (locally or on Vercel), click **Sync Sheet**, and immediately screen prescriptions against the latest `database` and `medication error` rows.

---

## 2. User Experience & Visual Design

### Simplified 3-Tab Navigation + Sheet Settings
To make the app effortless to navigate, the previous 6-tab bar and cluttered header metadata are consolidated into a strict single-row header and 3 clear workspaces:

1. **Screen** *(Default Landing Workspace)*:
   - Compact 4-outcome filter strip (`Normal`, `Unusual`, `Known Error`, `Unable to Interpret`) with tabular counts and one-click filtering.
   - Clean prescription input panel with segmented mode switch (`Paste Text / Presets` vs. `Upload PDF / Image OCR`).
   - Expandable per-patient and per-medication screening cards with clear clinical rationale, pharmacist decision selector, and an integrated collapsible/exportable screening log table.
2. **Reference & Errors** *(Unified Knowledge Base)*:
   - A clean segmented switcher at the top toggles between **Drug Database** (your `database` tab) and **Medication Errors** (your `medication error` tab), plus a secondary **Reviewed Exceptions** drawer/sub-view.
   - Displays a subtle live source indicator (`Synced from Google Sheet` with last sync timestamp, or `Local Sample Data`), instant search, and read-only badge when synced from Google Sheets so users know the Sheet is the single source of truth.
3. **Analytics**:
   - Clean outcome distribution chart, top flagged drugs, ward breakdown, and Excel export for reporting.
4. **Sheet Settings** *(Accessible via Header Primary Action)*:
   - Step-by-step **Connection Wizard** containing:
     1. **Google Sheet URL** (optional reference link with an "Open Sheet" shortcut) and **Apps Script Web App URL** input (`https://script.google.com/macros/s/.../exec`).
     2. **Tab Name Mapping** inputs (defaulting to `database` and `medication error`, editable to match exact sheet tab names).
     3. **Smart Column Mapping**: Automatically detects common header names (e.g., `Drug Name`, `Min Dose`, `Max Dose`, `Error Pattern`) from the first row of each tab, with dropdown overrides if your spreadsheet uses custom headers.
     4. **Test Connection & Sync Now** button with clear row counts and preview rows.
     5. **Ready-to-Paste `Code.gs` Bridge Script**: Built-in one-click Copy / Download of the updated Apps Script containing the `doGet(e)` Web App JSON endpoint alongside your existing Google Sheet menu tools.

### Visual Identity & Design Discipline
- **Aesthetic Direction**: Calm, clinical-grade utility inspired by modern healthcare workstations—crisp, high-legibility white surfaces on a neutral cool-slate canvas (`#F8FAFC`) with zero decorative clutter.
- **Color Palette (60-30-10)**:
  - *60% Canvas*: Cool neutral slate (`#F8FAFC`) and crisp white (`#FFFFFF`) panels.
  - *30% Structure*: Hairline `1px` borders (`#E2E8F0`) and deep slate typography (`#0F172A`, `#475569`). No nested cards-within-cards and no thick left accent stripes.
  - *10% Accent & Semantic States*: Deep clinical navy/slate (`#0F172A`) for primary actions and active navigation; semantic status colors paired with explicit text labels and icons (`#16A34A` Normal, `#D97706` Unusual, `#DC2626` Known Error, `#64748B` Uninterpretable).
- **Typography & Tabular Discipline**:
  - *Display & Navigation*: `Plus Jakarta Sans` (SemiBold/Bold) for headings and top bar labels.
  - *Body & Tables*: `DM Sans` for crisp clinical scannability at `13px`–`15px`.
  - *Doses, IDs & Metrics*: `JetBrains Mono` with `tabular-nums` so numbers, mg bounds, and screening IDs align cleanly down every column.
- **Top Bar Contract & Cleanliness**:
  - Single-row, 3-zone header: `MedScreen` wordmark on the left, 3 single-line text nav links (`Screen`, `Reference & Errors`, `Analytics`) in the center, and 1 primary action (`Sheet Settings` / sync trigger) on the right.
  - Removes fake static status labels (`APPS SCRIPT: ACTIVE`, `v2.0 Clinical` pill badges, and decorative dots). Only shows real sync state inside the workspace toolbar when connected.
- **State Completeness & Bug Fix**:
  - Every data table and sync panel supports explicit **Loading** (skeleton rows), **Empty** (clear guidance + primary CTA), **Error** (actionable Apps Script troubleshooting message), and **Populated** states.
  - Fixes the existing outcome key typo (`UNUAL` vs. `UNUSUAL`) across dashboard counts, filters, and analytics so unusual doses tally and filter accurately.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Google Apps Script Web App URL Bridge (`doGet`) over Google OAuth**
  - *Chosen Approach*: Expose a read-only `doGet(e)` JSON endpoint in the spreadsheet's Apps Script (`Code.gs`), deployed as a Web App (`Execute as: Me`, `Who has access: Anyone`).
  - *Why*: Eliminates Google Cloud Console OAuth client setup, avoids `redirect_uri_mismatch` errors across dynamic preview/Vercel URLs, and requires no end-user Google login prompt during busy clinical shifts.
  - *Trade-Off*: Anyone who possesses the long `/exec` Web App URL can read the non-patient formulary and error-rule tabs. Because patient prescriptions are NOT stored in those two reference tabs, clinical formulary data stays safe to read, while keeping patient screening local to the pharmacist's session.

- **Decision 2: Client-Side Direct Fetch + Local Settings Persistence**
  - *Chosen Approach*: Store the Web App URL, Google Sheet URL, tab names, and column mappings in browser `localStorage`, and fetch the JSON feed directly from the browser on load / manual refresh.
  - *Why*: Guarantees identical behavior in AI Studio, local development, and static or serverless Vercel deployments with zero database setup.
  - *Alternatives Considered*: Server-side proxy with hardcoded env vars (rejected because the user wants to configure Sheet URLs and tab names directly in the UI).

- **Decision 3: Consolidated 3-Tab Layout + Drawer/View Settings**
  - *Chosen Approach*: Merge Dosage Reference, Error Patterns, and Exceptions into **Reference & Errors**, and fold Apps Script generation into **Sheet Settings**.
  - *Why*: Pharmacists spend 90% of their time on **Screen** and occasionally inspect **Reference & Errors** or **Analytics**. Reducing top-level tabs from 6 to 3 cuts visual noise and keeps navigation effortless.

---

## 4. Technical Architecture & Data Strategy

### System Architecture & Data Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         USER'S GOOGLE SHEET                             │
│  ┌───────────────────────┐  ┌───────────────────────┐                   │
│  │  Tab: "database"      │  │  Tab: "medication     │                   │
│  │  (Formulary Min/Max)  │  │   error" (Error Rules)│                   │
│  └───────────┬───────────┘  └───────────┬───────────┘                   │
│              └──────────────┬───────────┘                               │
│                             ▼                                           │
│              ┌─────────────────────────────┐                            │
│              │  Apps Script (Code.gs)      │                            │
│              │  doGet(e) -> JSON Response  │                            │
│              └──────────────┬──────────────┘                            │
└─────────────────────────────┼───────────────────────────────────────────┘
                              │ HTTPS GET (?databaseTab=...&errorsTab=...)
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                  REACT CLINICAL WORKSPACE (AI Studio / Vercel)          │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  Top Bar:  MedScreen  │  Screen · Reference & Errors · Analytics  │  │
│  │                       │  Primary Action: [Sheet Settings / Sync]  │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│                                                                         │
│  ┌──────────────────────┐       ┌────────────────────────────────────┐  │
│  │ Sheet Settings Store │──────▶│  Sheet Sync & Header Mapper        │  │
│  │ (Web App URL, Tabs,  │       │  Auto-maps columns -> Formulary &  │  │
│  │  Column Mapping)     │       │  KnownErrorRule arrays             │  │
│  └──────────────────────┘       └─────────────────┬──────────────────┘  │
│                                                   ▼                     │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │                 Client-Side Screening Engine                      │  │
│  │  Prescription Text / OCR ─▶ Min/Max Bounds + Known Error Rules    │  │
│  └──────────────┬─────────────────────────────────┬──────────────────┘  │
│                 ▼                                 ▼                     │
│        ┌─────────────────┐               ┌─────────────────┐            │
│        │ Screen View     │               │ Analytics View  │            │
│        │ & Log Export    │               │ (Charts & KPIs) │            │
│        └─────────────────┘               └─────────────────┘            │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State
- **SheetConnectionConfig**:
  - `sheetUrl`: User's Google Sheet URL (stored for quick "Open Google Sheet" link).
  - `webAppUrl`: Deployed Google Apps Script `/exec` URL.
  - `databaseTabName`: Target sheet tab for formulary bounds (default: `database`).
  - `errorsTabName`: Target sheet tab for detected medication errors (default: `medication error`).
  - `exceptionsTabName`: Optional tab for reviewed exceptions (default: `Reviewed Exceptions`).
  - `columnMapping`: Maps spreadsheet headers to `FormularyReference` fields (`drugName`, `minDose`, `maxDose`, `doseUnit`, `doseType`, `allowedFrequencies`, `maxDurationDays`, `category`, `indication`) and `KnownErrorRule` fields (`flagType`, `drugKeyword`, `attribute`, `wrongValue`, `correctValue`, `jenisKesalahan`, `notes`).
  - `autoSyncOnLoad`: Boolean toggle to automatically refresh from Google Sheets when opening the app.
- **SyncStatus State**:
  - `status`: `'idle' | 'syncing' | 'connected' | 'error'`
  - `lastSyncedAt`: ISO timestamp displayed quietly in the workspace toolbar.
  - `sourceMode`: `'google_sheet' | 'local_sample'`
  - `rawHeaders` & `previewRows`: Returned by the bridge so the Column Mapping UI displays actual column names from the user's sheet.

### Interactive Component & State Mapping
- **Sheet Settings Panel / View**:
  - Validates the `/exec` Web App URL format before testing.
  - Clicking **Test & Sync Now** triggers an HTTPS `GET` request with `databaseTab` and `errorsTab` query parameters, handles Google's redirect response, parses raw headers/rows, runs smart header auto-detection, updates `formulary` and `knownErrors` state, and displays exact loaded row counts or clear troubleshooting hints (e.g., if the Web App wasn't deployed with `Anyone` access or a tab name doesn't match).
  - Includes a **Reset to Built-in Sample Data** button for offline testing.
  - Displays the upgraded `Code.gs` generator (with `doGet(e)` + `sheetToObjects_` helpers) with one-click copy/download and 3-step deployment instructions (`Deploy > New deployment > Web app`).
- **Screening Workspace (`Screen`)**:
  - Displays a clean status strip showing whether screening is using **Live Google Sheet** rules or **Sample Data**, with a one-click **Refresh Sheet** action.
  - Runs the corrected 4-outcome engine (`NORMAL`, `UNUSUAL`, `KNOWN_ERROR_PATTERN`, `UNABLE_TO_INTERPRET`) against the active `formulary`, `knownErrors`, and `exceptions` lists.
- **Knowledge Base (`Reference & Errors`)**:
  - Segmented toggle switches cleanly between **Drug Database**, **Medication Errors**, and **Exceptions**.
  - Provides instant search, category filtering, and Excel export; when synced with Google Sheets, clearly indicates read-only live sync while still allowing local exception testing or manual sample fallback.
- **Analytics (`Analytics`)**:
  - Computes accurate counts and percentages across all 4 outcomes (fixing the prior `UNUAL` typo), ward breakdowns, and top flagged drugs.

### Key Sequence: Linking Your Google Sheet (Works on Vercel)
1. Open your Google Sheet → **Extensions > Apps Script**.
2. Paste the generated `Code.gs` from **Sheet Settings** (which includes `doGet(e)` to read your `database` and `medication error` tabs as JSON).
3. Click **Deploy > New deployment > Web app** (`Execute as: Me`, `Who has access: Anyone`) and copy the `/exec` URL.
4. Paste the `/exec` URL and your tab names into **Sheet Settings** inside this app (on AI Studio or on your deployed **Vercel** URL) and click **Test & Sync Now**.
