import { GoogleGenAI, Type } from "@google/genai";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb",
    },
  },
};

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

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "Gemini API key is not configured on this server.",
      details:
        "Use Free Browser Extract (default) to read PDFs and images at zero cost with no API key required.",
    });
  }

  try {
    const body =
      typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const { base64Data, mimeType = "application/pdf", filename } = body;

    if (!base64Data || typeof base64Data !== "string") {
      return res.status(400).json({
        error: "Missing base64Data parameter.",
        details: "Upload a valid PDF or image file.",
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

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
      return res.status(502).json({
        error: "Gemini OCR returned an empty response.",
        details: "Try Free Browser Extract or upload a clearer file.",
      });
    }

    const parsed = JSON.parse(rawText);
    return res.status(200).json({ success: true, filename, data: parsed });
  } catch (err: any) {
    console.error("Vercel OCR Extraction Error:", err);
    const msg = err?.message || String(err);
    const status = typeof err?.status === "number" ? err.status : 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: "Failed to extract prescription using Gemini OCR.",
      details: msg,
    });
  }
}
