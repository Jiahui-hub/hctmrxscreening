import * as pdfjsLib from 'pdfjs-dist';
import { createWorker } from 'tesseract.js';

// Let Vite bundle the pdf.js worker locally (no external CDN dependency)
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface ExtractionProgress {
  stage: 'reading_pdf' | 'rendering_page' | 'running_ocr';
  message: string;
  page?: number;
  totalPages?: number;
  progressPct?: number;
}

export interface BrowserExtractionResult {
  text: string;
  method: 'pdf_text' | 'browser_ocr' | 'hybrid';
  pageCount: number;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

/**
 * Reconstructs readable lines from pdf.js text items using Y/X coordinates
 * so patient headers and numbered prescription rows remain intact.
 */
function reconstructLinesFromItems(rawItems: any[]): string {
  const items: PositionedTextItem[] = [];
  for (const item of rawItems) {
    if (!item || typeof item.str !== 'string') continue;
    const str = item.str;
    if (!str.trim()) continue;
    const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    items.push({
      str,
      x: Number(transform[4]) || 0,
      y: Number(transform[5]) || 0,
      width: Number(item.width) || 0,
    });
  }

  if (items.length === 0) return '';

  // Sort top-to-bottom (higher Y first in PDF coordinates), then left-to-right
  items.sort((a, b) => {
    const yDiff = b.y - a.y;
    if (Math.abs(yDiff) > 3.5) return yDiff;
    return a.x - b.x;
  });

  const rows: PositionedTextItem[][] = [];
  for (const item of items) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - item.y) > 4) {
      rows.push([item]);
    } else {
      lastRow.push(item);
    }
  }

  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEndX = -Infinity;
      for (const token of row) {
        const clean = token.str.trim();
        if (!clean) continue;
        if (line.length > 0) {
          const gap = token.x - prevEndX;
          line += gap > 14 ? '  ' : ' ';
        }
        line += clean;
        prevEndX = token.x + token.width;
      }
      return line.trim();
    })
    .filter(Boolean)
    .join('\n');
}

async function renderPdfPageToCanvas(page: any, scale = 2.0): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas 2D context is unavailable for OCR rendering.');
  }
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

/**
 * Extracts text from a PDF or Image 100% locally in the browser (zero API key, zero cost).
 * - Digital PDFs use pdf.js text extraction directly.
 * - Sparse/scanned PDF pages and images fall back to Tesseract.js WebAssembly OCR.
 */
export async function extractDocumentInBrowser(
  file: File,
  onProgress?: (progress: ExtractionProgress) => void
): Promise<BrowserExtractionResult> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (!isPdf) {
    onProgress?.({
      stage: 'running_ocr',
      message: 'Starting free browser OCR on image...',
      page: 1,
      totalPages: 1,
      progressPct: 5,
    });

    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.({
            stage: 'running_ocr',
            message: 'Reading scanned image in browser...',
            page: 1,
            totalPages: 1,
            progressPct: Math.round(m.progress * 100),
          });
        }
      },
    });

    try {
      const { data } = await worker.recognize(file);
      return {
        text: (data.text || '').trim(),
        method: 'browser_ocr',
        pageCount: 1,
      };
    } finally {
      await worker.terminate();
    }
  }

  onProgress?.({
    stage: 'reading_pdf',
    message: 'Reading PDF text layers...',
    progressPct: 10,
  });

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const totalPages = pdf.numPages;

  const pageTexts: string[] = [];
  const pagesNeedingOcr: number[] = [];

  for (let p = 1; p <= totalPages; p++) {
    onProgress?.({
      stage: 'reading_pdf',
      message: `Reading PDF page ${p} of ${totalPages}...`,
      page: p,
      totalPages,
      progressPct: Math.round((p / totalPages) * 100),
    });

    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const reconstructed = reconstructLinesFromItems(textContent.items);

    if (reconstructed.replace(/\s+/g, '').length >= 30) {
      pageTexts[p - 1] = reconstructed;
    } else {
      pageTexts[p - 1] = '';
      pagesNeedingOcr.push(p);
    }
  }

  if (pagesNeedingOcr.length === 0) {
    return {
      text: pageTexts.filter(Boolean).join('\n\n'),
      method: 'pdf_text',
      pageCount: totalPages,
    };
  }

  // Run free browser OCR only on scanned/sparse pages
  let activePage = pagesNeedingOcr[0];
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.({
          stage: 'running_ocr',
          message: `Running free browser OCR on page ${activePage} of ${totalPages}...`,
          page: activePage,
          totalPages,
          progressPct: Math.round(m.progress * 100),
        });
      }
    },
  });

  try {
    for (const p of pagesNeedingOcr) {
      activePage = p;
      onProgress?.({
        stage: 'rendering_page',
        message: `Rendering scanned page ${p} of ${totalPages}...`,
        page: p,
        totalPages,
        progressPct: 0,
      });

      const page = await pdf.getPage(p);
      const canvas = await renderPdfPageToCanvas(page, 2.0);
      const { data } = await worker.recognize(canvas);
      pageTexts[p - 1] = (data.text || '').trim();
    }
  } finally {
    await worker.terminate();
  }

  const usedDigital = pagesNeedingOcr.length < totalPages;
  return {
    text: pageTexts.filter(Boolean).join('\n\n'),
    method: usedDigital ? 'hybrid' : 'browser_ocr',
    pageCount: totalPages,
  };
}
