import { GoogleGenAI, Type } from "@google/genai";

export interface ExtractedPatient {
  nama: string;
  rn: string;
  ward: string;
  tarikh: string;
}

export interface ExtractedMedication {
  itemNo: string;
  drugName: string;
  kategori?: string;
  doseValue: number;
  doseUnit: string;
  freqTimes: number;
  freqCode?: string;
  durationValue: number;
  durationUnit?: string;
  dispensedQty?: number | null;
  rawLine?: string;
}

export interface ExtractedPrescriptionPayload {
  patient: ExtractedPatient;
  medications: ExtractedMedication[];
}

export class OcrExtractionError extends Error {
  statusCode: number;
  details: string;

  constructor(message: string, statusCode = 500, details = "") {
    super(message);
    this.name = "OcrExtractionError";
    this.statusCode = statusCode;
    this.details = details || message;
  }
}

let aiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new OcrExtractionError(
      "Gemini API key is not configured on the server.",
      500,
      "Set GEMINI_API_KEY in AI Studio Settings > Secrets (or in Vercel Project Settings > Environment Variables)."
    );
  }
  if (!aiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

export async function extractPrescriptionWithGemini(params: {
  base64Data: string;
  mimeType?: string;
  filename?: string;
}): Promise<ExtractedPrescriptionPayload> {
  const { base64Data, mimeType = "application/pdf" } = params;

  if (!base64Data || typeof base64Data !== "string") {
    throw new OcrExtractionError(
      "Missing file payload.",
      400,
      "No file data was received by the OCR endpoint."
    );
  }

  const ai = getGeminiClient();

  const prompt = `You are an expert hospital clinical pharmacy document parser.
Extract patient header information and all numbered medication prescription lines from the provided prescription PDF or image.
Return a structured JSON object matching the schema strictly.

Extraction Rules:
1. Patient header:
   - nama: Patient full name (after "Nama :"). Use "Extracted Patient" if missing.
   - rn: Patient MRN / RN (after "MRN :" or "RN :"). Use "N/A" if missing.
   - ward: Ward or clinic name (after "Wad :"). Use "General Ward" if missing.
   - tarikh: Date in DD/MM/YYYY format (after "Tarikh :").
2. Medications array (extract every prescribed medication line):
   - itemNo: Line number as string ("1", "2", etc.).
   - drugName: Full drug name with strength and dosage form (e.g. "AZITHROMYCIN 250MG TAB").
   - kategori: Formulary category code if printed (e.g. "A*", "A/KK", "B", "C") or empty string.
   - doseValue: Numeric dose count or amount per administration (e.g. 2, 1, 0.5).
   - doseUnit: Unit string (e.g. "BIJI", "TAB", "MG", "G", "ML", "PUFF").
   - freqTimes: Integer times per day (e.g. 1 for OD, 2 for BD, 3 for TDS, 4 for QID).
   - freqCode: Standard frequency code ("OD", "BD", "TDS", "QID", "PRN", "STAT", or "EOD").
   - durationValue: Integer duration value (default 1 if Stat).
   - durationUnit: "Hari", "Days", or "Stat".
   - dispensedQty: Integer dispensed quantity (from "Disediakan : X Hari Y BIJI") or omit/0 if not shown.
   - rawLine: Exact prescription line text.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: {
        parts: [
          {
            inlineData: {
              data: base64Data,
              mimeType,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            patient: {
              type: Type.OBJECT,
              properties: {
                nama: { type: Type.STRING },
                rn: { type: Type.STRING },
                ward: { type: Type.STRING },
                tarikh: { type: Type.STRING },
              },
              required: ["nama", "rn", "ward", "tarikh"],
            },
            medications: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  itemNo: { type: Type.STRING },
                  drugName: { type: Type.STRING },
                  kategori: { type: Type.STRING },
                  doseValue: { type: Type.NUMBER },
                  doseUnit: { type: Type.STRING },
                  freqTimes: { type: Type.INTEGER },
                  freqCode: { type: Type.STRING },
                  durationValue: { type: Type.INTEGER },
                  durationUnit: { type: Type.STRING },
                  dispensedQty: { type: Type.INTEGER },
                  rawLine: { type: Type.STRING },
                },
                required: [
                  "itemNo",
                  "drugName",
                  "doseValue",
                  "doseUnit",
                  "freqTimes",
                  "durationValue",
                ],
              },
            },
          },
          required: ["patient", "medications"],
        },
      },
    });

    const rawText = stripMarkdownFences(response.text || "");
    if (!rawText) {
      throw new OcrExtractionError(
        "Gemini OCR returned an empty response.",
        502,
        "The document could not be read. Try uploading a clearer PDF or image."
      );
    }

    const parsed = JSON.parse(rawText) as ExtractedPrescriptionPayload;
    if (!parsed.patient || !Array.isArray(parsed.medications)) {
      throw new OcrExtractionError(
        "Unexpected OCR output format.",
        502,
        "Gemini returned JSON without patient or medications fields."
      );
    }

    return parsed;
  } catch (err: any) {
    if (err instanceof OcrExtractionError) {
      throw err;
    }

    const msg = err?.message || String(err);
    const status = typeof err?.status === "number" ? err.status : 500;

    if (
      status === 403 ||
      msg.includes("PERMISSION_DENIED") ||
      msg.includes("API_KEY_INVALID") ||
      msg.includes("API key not valid")
    ) {
      throw new OcrExtractionError(
        "Gemini API key was rejected or lacks permission.",
        403,
        "Check your GEMINI_API_KEY in AI Studio Settings > Secrets or Vercel Environment Variables."
      );
    }

    if (status === 429 || msg.includes("RESOURCE_EXHAUSTED")) {
      throw new OcrExtractionError(
        "Gemini API rate limit or quota exceeded.",
        429,
        "Wait a moment and retry, or check your Gemini API quota in Settings > Secrets."
      );
    }

    throw new OcrExtractionError(
      "Failed to extract prescription using Gemini OCR.",
      status >= 400 && status < 600 ? status : 500,
      msg
    );
  }
}
