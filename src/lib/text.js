export function cleanExtractedText(text) {
  return String(text || '')
    .replace(/\u00ad/g, '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\t\f\v ]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\u0000/g, '')
    .trim();
}

export function isUsefulText(text) {
  const value = cleanExtractedText(text);
  // A few page numbers or a stamped footer must not make an image-only scan
  // look like a searchable text page. OCR the whole page unless there is a
  // useful amount of selectable copy to reflow.
  if (value.length < 34) return false;
  const meaningful = (value.match(/[\p{L}\p{N}]/gu) || []).length;
  return meaningful >= 22 && meaningful / value.length > 0.35;
}
