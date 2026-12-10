import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import {
  extractPrescriptionWithGemini,
  OcrExtractionError,
} from "./server/ocrExtractor";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "20mb" }));

// API Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

// PDF / Image Prescription OCR Extraction Route using Gemini
app.post("/api/ocr-extract", async (req, res) => {
  try {
    const { base64Data, mimeType, filename } = req.body || {};

    if (!base64Data) {
      return res.status(400).json({
        error: "Missing base64Data parameter.",
        details: "Upload a valid PDF or image file.",
      });
    }

    const data = await extractPrescriptionWithGemini({
      base64Data,
      mimeType: mimeType || "application/pdf",
      filename,
    });

    res.json({ success: true, filename, data });
  } catch (err: any) {
    console.error("OCR Extraction Error:", err);
    if (err instanceof OcrExtractionError) {
      return res.status(err.statusCode).json({
        error: err.message,
        details: err.details,
      });
    }
    res.status(500).json({
      error: "Failed to extract prescription using Gemini OCR.",
      details: err?.message || String(err),
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
