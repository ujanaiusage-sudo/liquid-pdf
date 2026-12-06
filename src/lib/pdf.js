import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { cleanExtractedText } from './text.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjsLib };
export { cleanExtractedText, isUsefulText } from './text.js';

export async function openPdf(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const task = pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
    stopAtErrors: false,
  });
  return task.promise;
}

export async function extractSelectableText(page) {
  const content = await page.getTextContent({ includeMarkedContent: false });
  const items = content.items.filter((item) => typeof item.str === 'string' && item.str.trim());
  if (!items.length) return '';

  let result = '';
  let previousY = null;
  let previousHeight = 11;
  for (const item of items) {
    const value = item.str.replace(/[\u0000\u0008]/g, '').trim();
    if (!value) continue;

    const matrix = item.transform;
    const y = Array.isArray(matrix) ? matrix[5] : null;
    const height = Math.max(1, Number(item.height) || Math.hypot(matrix?.[2] || 0, matrix?.[3] || 0) || 11);
    if (result && y !== null && previousY !== null) {
      const verticalGap = Math.abs(y - previousY);
      if (verticalGap > Math.max(previousHeight * 0.7, 3)) {
        result = result.replace(/[ \t]+$/, '');
        result += verticalGap > Math.max(previousHeight * 1.55, 13) ? '\n\n' : '\n';
      } else if (!/[\s-]$/.test(result)) {
        result += ' ';
      }
    } else if (result && !/[\s-]$/.test(result)) {
      result += ' ';
    }

    result += value;
    if (item.hasEOL) result += '\n';
    if (y !== null) previousY = y;
    previousHeight = height;
  }

  return cleanExtractedText(result);
}

export function renderPage(page, canvas, { width, zoom = 1, maxScale = 1.2, rotation = 0 } = {}) {
  const pageRotation = (((Number(page.rotate) || 0) + rotation) % 360 + 360) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
  const availableWidth = Math.max(240, width || baseViewport.width);
  const fitScale = Math.min(maxScale, availableWidth / baseViewport.width);
  const cssScale = fitScale * zoom;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const cssViewport = page.getViewport({ scale: cssScale, rotation: pageRotation });
  const renderViewport = page.getViewport({ scale: cssScale * pixelRatio, rotation: pageRotation });

  canvas.width = Math.ceil(renderViewport.width);
  canvas.height = Math.ceil(renderViewport.height);
  canvas.style.width = `${Math.ceil(cssViewport.width)}px`;
  canvas.style.height = `${Math.ceil(cssViewport.height)}px`;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  return page.render({
    canvasContext: context,
    viewport: renderViewport,
    intent: 'display',
    background: 'rgb(255,255,255)',
  });
}

export async function renderPageForOcr(page, rotation = 0) {
  const pageRotation = (((Number(page.rotate) || 0) + rotation) % 360 + 360) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
  const longestSide = Math.max(baseViewport.width, baseViewport.height);
  let scale = Math.min(3.2, Math.max(1.35, 2200 / longestSide));
  const estimatedPixels = baseViewport.width * baseViewport.height * scale * scale;
  if (estimatedPixels > 8_000_000) scale *= Math.sqrt(8_000_000 / estimatedPixels);

  const viewport = page.getViewport({ scale, rotation: pageRotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  await page.render({ canvasContext: context, viewport, intent: 'print', background: 'rgb(255,255,255)' }).promise;
  enhanceForOcr(context, canvas.width, canvas.height);
  return canvas;
}

function enhanceForOcr(context, width, height) {
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 16) {
    const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
    sum += gray;
    count += 1;
  }
  const mean = count ? sum / count : 220;
  const contrast = mean > 185 ? 1.22 : 1.12;

  for (let i = 0; i < pixels.length; i += 4) {
    let gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
    gray = (gray - 128) * contrast + 128;
    if (gray > 247) gray = 255;
    if (gray < 28) gray = 0;
    gray = Math.max(0, Math.min(255, gray));
    pixels[i] = gray;
    pixels[i + 1] = gray;
    pixels[i + 2] = gray;
  }
  context.putImageData(image, 0, 0);
}
