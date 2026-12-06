const WORD_PATTERN = /[\p{L}\p{N}]/u;

function tidyLine(text) {
  return String(text || '')
    .replace(/[\u00ad\u200b]/g, '')
    .replace(/[\t\u00a0 ]+/g, ' ')
    .trim();
}

function joinLines(lines) {
  let text = '';
  for (const line of lines) {
    const part = tidyLine(typeof line === 'string' ? line : line.text);
    if (!part) continue;
    if (!text) {
      text = part;
    } else if (/-$/.test(text)) {
      text = `${text.slice(0, -1)}${part}`;
    } else {
      text += ` ${part}`;
    }
  }
  return text.replace(/\s+([,.;:!?%)\]}])/g, '$1').replace(/([([{])\s+/g, '$1').trim();
}

function blockType(text, height, medianHeight) {
  const words = text.split(/\s+/).length;
  const isShortLabel = words <= 11 && text.length <= 90 && !/[.!?]$/.test(text);
  return height > medianHeight * 1.28 || (isShortLabel && text.length <= 62) ? 'heading' : 'paragraph';
}

export function plainTextToBlocks(rawText) {
  const normalized = String(rawText || '')
    .replace(/\r/g, '')
    .replace(/[\u00ad\u200b]/g, '')
    .replace(/[\t\u00a0 ]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
  if (!normalized) return [];

  const chunks = normalized.split(/\n\s*\n+/);
  const blocks = [];
  for (const chunk of chunks) {
    const lines = chunk.split('\n').map(tidyLine).filter(Boolean);
    if (!lines.length) continue;
    const text = joinLines(lines);
    if (!text || ![...text].some((char) => WORD_PATTERN.test(char))) continue;
    const words = text.split(/\s+/).length;
    const likelyHeading = words <= 10 && text.length < 76 && !/[.!?]$/.test(text);
    blocks.push({ type: likelyHeading ? 'heading' : 'paragraph', text });
  }
  return blocks;
}

function sortByReadingPosition(lines) {
  return [...lines].sort((a, b) => {
    const verticalDifference = a.bbox.y0 - b.bbox.y0;
    const tolerance = Math.max(2, Math.min(a.bbox.y1 - a.bbox.y0, b.bbox.y1 - b.bbox.y0) * 0.45);
    return Math.abs(verticalDifference) <= tolerance
      ? a.bbox.x0 - b.bbox.x0
      : verticalDifference;
  });
}

function findColumnSeam(lines, pageWidth) {
  if (lines.length < 8 || !pageWidth) return null;
  let best = null;
  const minimumPerColumn = Math.max(3, Math.ceil(lines.length * 0.2));

  for (let position = 0.32; position <= 0.68; position += 0.01) {
    const seam = pageWidth * position;
    let left = 0;
    let right = 0;
    let crossing = 0;
    for (const line of lines) {
      const { x0, x1 } = line.bbox;
      if (x1 <= seam - pageWidth * 0.015) left += 1;
      else if (x0 >= seam + pageWidth * 0.015) right += 1;
      else crossing += 1;
    }
    if (left < minimumPerColumn || right < minimumPerColumn) continue;
    const ratio = Math.min(left, right) / Math.max(left, right);
    const crossingRatio = crossing / lines.length;
    const score = Math.min(left, right) * ratio - crossing * 1.7;
    if (ratio < 0.32 || crossingRatio > 0.27) continue;
    if (!best || score > best.score) best = { seam, score };
  }
  return best?.seam ?? null;
}

function makeParagraphBlocks(lines, medianHeight) {
  if (!lines.length) return [];
  const groups = [];
  let current = [];

  for (const line of lines) {
    const text = tidyLine(line.text);
    if (!text) continue;
    const previous = current[current.length - 1];
    const lineHeight = Math.max(1, line.bbox.y1 - line.bbox.y0);
    const gap = previous ? line.bbox.y0 - previous.bbox.y1 : 0;
    const isNewHeading = lineHeight > medianHeight * 1.42 && current.length > 0;
    const isNewParagraph = previous && (gap > medianHeight * 0.8 || gap < -medianHeight * 1.2);
    if (current.length && (isNewParagraph || isNewHeading)) {
      groups.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length) groups.push(current);

  return groups.map((group) => {
    const text = joinLines(group);
    const height = group.reduce((sum, line) => sum + Math.max(1, line.bbox.y1 - line.bbox.y0), 0) / group.length;
    return { type: blockType(text, height, medianHeight), text };
  }).filter((block) => block.text);
}

function sortColumnBand(lines, seam) {
  const left = [];
  const right = [];
  const other = [];
  for (const line of lines) {
    const { x0, x1 } = line.bbox;
    if (x1 < seam) left.push(line);
    else if (x0 > seam) right.push(line);
    else other.push(line);
  }
  if (left.length && right.length) {
    return [
      ...sortByReadingPosition(left),
      ...sortByReadingPosition(right),
      ...sortByReadingPosition(other),
    ];
  }
  return sortByReadingPosition(lines);
}

export function ocrLinesToBlocks(rawLines, pageWidth = 0) {
  const lines = (rawLines || [])
    .map((line) => ({ ...line, text: tidyLine(line.text) }))
    .filter((line) => line.text && line.bbox && Number.isFinite(line.bbox.y0) && Number.isFinite(line.bbox.x0));
  if (!lines.length) return [];

  const heights = lines.map((line) => Math.max(1, line.bbox.y1 - line.bbox.y0)).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] || 14;
  const seam = findColumnSeam(lines, pageWidth);

  if (!seam) return makeParagraphBlocks(sortByReadingPosition(lines), medianHeight);

  const wide = lines
    .filter((line) => line.bbox.x1 - line.bbox.x0 > pageWidth * 0.70 || (line.bbox.x0 < seam && line.bbox.x1 > seam))
    .sort((a, b) => a.bbox.y0 - b.bbox.y0);
  const regular = lines.filter((line) => !wide.includes(line));
  const ordered = [];
  let top = Number.NEGATIVE_INFINITY;
  for (const divider of wide) {
    const band = regular.filter((line) => line.bbox.y0 >= top && line.bbox.y1 <= divider.bbox.y0);
    ordered.push(...sortColumnBand(band, seam), divider);
    top = divider.bbox.y1;
  }
  ordered.push(...sortColumnBand(regular.filter((line) => line.bbox.y0 >= top), seam));
  const unique = [...new Set(ordered)];
  return makeParagraphBlocks(unique, medianHeight);
}

export function contentToBlocks(content) {
  if (!content) return [];
  if (Array.isArray(content.lines) && content.lines.length) {
    const fromBoxes = ocrLinesToBlocks(content.lines, content.imageWidth || 0);
    if (fromBoxes.length) return fromBoxes;
  }
  return plainTextToBlocks(content.text);
}

export function excerptAround(text, query, radius = 68) {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  const index = source.toLocaleLowerCase().indexOf(String(query || '').toLocaleLowerCase());
  if (index < 0) return source.slice(0, radius * 2);
  let start = Math.max(0, index - radius);
  let end = Math.min(source.length, index + query.length + radius);
  if (start > 0) {
    const nextSpace = source.indexOf(' ', start);
    if (nextSpace >= 0 && nextSpace < index) start = nextSpace + 1;
  }
  if (end < source.length) {
    const previousSpace = source.lastIndexOf(' ', end);
    if (previousSpace > index + query.length) end = previousSpace;
  }
  return `${start > 0 ? '…' : ''}${source.slice(start, end).trim()}${end < source.length ? '…' : ''}`;
}
