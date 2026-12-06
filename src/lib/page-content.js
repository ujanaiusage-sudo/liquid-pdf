import { extractSelectableText, isUsefulText, renderPageForOcr } from './pdf.js';
import { recognizeImage } from './ocr.js';
import { getPageContent, savePageContent } from './storage.js';

const inflightPages = new Map();

export function preparePageContent(pdf, documentId, pageNumber, language, options = {}) {
  const forceOcr = Boolean(options.forceOcr);
  const rotation = ((Number(options.rotation) || 0) % 360 + 360) % 360;
  const key = `${documentId}:${pageNumber}:${language}:${rotation}:${forceOcr ? 'force' : 'auto'}`;
  if (inflightPages.has(key)) return inflightPages.get(key);
  const task = preparePageContentInternal(pdf, documentId, pageNumber, language, options)
    .finally(() => inflightPages.delete(key));
  inflightPages.set(key, task);
  return task;
}

async function preparePageContentInternal(pdf, documentId, pageNumber, language, {
  forceOcr = false,
  rotation = 0,
  onProgress = () => {},
} = {}) {
  rotation = ((Number(rotation) || 0) % 360 + 360) % 360;
  const cacheLanguage = rotation ? `${language}-r${rotation}` : language;
  if (!forceOcr) {
    const nativeCache = await getPageContent(documentId, pageNumber, 'native');
    if (nativeCache) return nativeCache;
  }

  const page = await pdf.getPage(pageNumber);
  if (!forceOcr) {
    const text = await extractSelectableText(page);
    if (isUsefulText(text)) {
      return savePageContent(documentId, pageNumber, 'native', {
        source: 'text',
        text,
        confidence: 100,
        lines: [],
      });
    }

    const ocrCache = await getPageContent(documentId, pageNumber, cacheLanguage);
    if (ocrCache) return ocrCache;
  }

  onProgress({ status: 'Preparing the scan', progress: 0.06 });
  const canvas = await renderPageForOcr(page, rotation);
  onProgress({ status: 'Reading page image', progress: 0.12 });
  const result = await recognizeImage(canvas, language, (message) => {
    const progress = Math.max(0.12, Math.min(0.98, 0.12 + (Number(message.progress) || 0) * 0.86));
    onProgress({ status: message.status || 'Reading page image', progress });
  });

  const content = {
    source: 'ocr',
    text: result.text,
    confidence: result.confidence,
    lines: result.lines,
    imageWidth: canvas.width,
    imageHeight: canvas.height,
  };
  return savePageContent(documentId, pageNumber, cacheLanguage, content);
}
