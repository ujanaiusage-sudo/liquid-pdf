import { createWorker, OEM } from 'tesseract.js';

export const OCR_LANGUAGES = [
  { id: 'eng', label: 'English', short: 'EN', note: 'Best for English-only scans' },
  { id: 'eng+ben', label: 'English + বাংলা', short: 'EN + BN', note: 'Bilingual pages and Bengali text' },
  { id: 'ben', label: 'বাংলা', short: 'BN', note: 'Bengali-only pages' },
  { id: 'eng+hin', label: 'English + हिन्दी', short: 'EN + HI', note: 'Bilingual pages and Hindi text' },
  { id: 'hin', label: 'हिन्दी', short: 'HI', note: 'Hindi-only pages' },
];

let workerPromise;
let workerLanguage;
let progressListener;
let queue = Promise.resolve();

function assetUrl(path) {
  const base = new URL(import.meta.env.BASE_URL, window.location.href);
  return new URL(path, base).href;
}

async function getWorker(language) {
  if (workerPromise && workerLanguage === language) return workerPromise;

  if (workerPromise) {
    try {
      const oldWorker = await workerPromise;
      await oldWorker.terminate();
    } catch {
      // A failed first load can still be replaced with a fresh worker.
    }
  }

  workerLanguage = language;
  workerPromise = createWorker(language, OEM.LSTM_ONLY, {
    workerPath: assetUrl('ocr/worker.min.js'),
    corePath: assetUrl('ocr/core/'),
    langPath: assetUrl('ocr/lang/'),
    gzip: true,
    cacheMethod: 'write',
    logger(message) {
      if (progressListener) progressListener(message);
    },
  }).catch((error) => {
    workerPromise = undefined;
    workerLanguage = undefined;
    throw error;
  });
  return workerPromise;
}

export function recognizeImage(image, language, onProgress) {
  const run = async () => {
    progressListener = onProgress;
    try {
      const worker = await getWorker(language);
      await worker.setParameters({ preserve_interword_spaces: '1' });
      const result = await worker.recognize(image, {}, { text: true, blocks: true });
      const data = result.data || {};
      const detectedLines = (data.blocks || []).flatMap((block) =>
        (block.paragraphs || []).flatMap((paragraph) => paragraph.lines || []),
      );
      const lines = detectedLines
        .map((line) => ({
          text: String(line.text || '').trim(),
          confidence: Number(line.confidence) || 0,
          bbox: line.bbox ? {
            x0: Number(line.bbox.x0) || 0,
            y0: Number(line.bbox.y0) || 0,
            x1: Number(line.bbox.x1) || 0,
            y1: Number(line.bbox.y1) || 0,
          } : null,
        }))
        .filter((line) => line.text && line.bbox);
      return {
        text: String(data.text || '').trim(),
        confidence: Math.round(Number(data.confidence) || 0),
        lines,
      };
    } finally {
      progressListener = undefined;
    }
  };

  const task = queue.then(run, run);
  queue = task.then(() => undefined, () => undefined);
  return task;
}

export async function terminateOcrWorker() {
  const active = workerPromise;
  workerPromise = undefined;
  workerLanguage = undefined;
  progressListener = undefined;
  if (!active) return;
  try {
    const worker = await active;
    await worker.terminate();
  } catch {
    // Ignore teardown errors; the reader can still continue without OCR.
  }
}
