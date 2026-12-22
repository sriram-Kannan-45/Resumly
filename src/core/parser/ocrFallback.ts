/**
 * Lazy-loaded local WASM OCR fallback (tesseract.js) for scanned/image-only PDFs.
 * Dynamically imported ONLY when the user explicitly requests OCR, keeping the
 * initial PWA bundle fast and lightweight on mobile devices.
 */
export async function runLocalOcrOnPdfFile(
  file: File,
  onProgress?: (pct: number, status: string) => void
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('Browser canvas is required for local PDF OCR.');
  }
  onProgress?.(5, 'Loading PDF renderer...');
  const pdfjs = await import('pdfjs-dist');
  const bytes = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const maxPages = Math.min(pdf.numPages, 5);

  onProgress?.(15, 'Loading local OCR engine (first run downloads WASM once)...');
  const Tesseract = await import('tesseract.js');
  const worker = await Tesseract.createWorker('eng');

  try {
    const texts: string[] = [];
    for (let p = 1; p <= maxPages; p++) {
      onProgress?.(15 + Math.round(((p - 1) / maxPages) * 80), `Scanning page ${p}/${maxPages}...`);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize 2D canvas context.');
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const result = await worker.recognize(canvas);
      texts.push(result.data.text);
    }
    onProgress?.(100, 'OCR complete.');
    return texts.join('\n\n').trim();
  } finally {
    await worker.terminate();
  }
}
