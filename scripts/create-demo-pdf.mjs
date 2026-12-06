import { mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import sharp from 'sharp';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sampleDirectory = resolve(root, 'public/samples');
const outputPath = resolve(sampleDirectory, 'liquid-guide.pdf');
const scanSvgPath = resolve(sampleDirectory, '.scan-page.svg');
const scanPngPath = resolve(sampleDirectory, '.scan-page.png');

await mkdir(sampleDirectory, { recursive: true });

const scanLines = [
  ['A page, unbound', 48, 123, 'bold'],
  ['A printed page has a shape. Its ideas do not.', 28, 202, 'normal'],
  ['A scanned page is only a picture until a reader', 24, 264, 'normal'],
  ['looks closely. Liquid PDF does that work on your', 24, 304, 'normal'],
  ['phone, then lets every sentence find its own line.', 24, 344, 'normal'],
  ['The words below are part of the page image, not a', 24, 420, 'normal'],
  ['hidden text layer. Switch to Liquid mode to see', 24, 460, 'normal'],
  ['on-device OCR turn the scan into readable text.', 24, 500, 'normal'],
  ['No upload. No account. Just the page, made fluid.', 24, 578, 'normal'],
  ['A sample scan for testing Bengali-friendly OCR.', 20, 666, 'italic'],
];
const textMarkup = scanLines.map(([text, size, y, weight]) => {
  const style = weight === 'bold' ? 'font-weight="700"' : weight === 'italic' ? 'font-style="italic"' : '';
  return `<text x="112" y="${y}" font-family="DejaVu Sans, sans-serif" font-size="${size}" fill="#26312a" ${style}>${text}</text>`;
}).join('\n');
const scanSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1275" height="1650" viewBox="0 0 1275 1650"><rect width="1275" height="1650" fill="#f9f7ef"/><path d="M92 82h1091" stroke="#d1d7c9" stroke-width="3"/><path d="M92 738h1091" stroke="#d1d7c9" stroke-width="3"/>${textMarkup}<text x="112" y="1532" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#7d897d">FIELD NOTES  /  03</text></svg>`;
await writeFile(scanSvgPath, scanSvg, 'utf8');
await sharp(Buffer.from(scanSvg)).png().toFile(scanPngPath);

const pdf = await PDFDocument.create();
pdf.setTitle('Liquid PDF — a field guide');
pdf.setAuthor('Liquid PDF');
pdf.setSubject('A sample document for testing page reflow and scanned-page OCR.');
const regular = await pdf.embedFont(StandardFonts.Helvetica);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
const ink = rgb(0.12, 0.16, 0.13);
const muted = rgb(0.34, 0.40, 0.35);

const page1 = pdf.addPage([612, 792]);
page1.drawText('LIQUID PDF  /  FIELD GUIDE', { x: 56, y: 716, size: 10, font: bold, color: rgb(0.31, 0.48, 0.25), characterSpacing: 1.4 });
page1.drawText('Read beyond', { x: 56, y: 598, size: 45, font: bold, color: ink });
page1.drawText('the page.', { x: 56, y: 548, size: 45, font: bold, color: ink });
page1.drawText('A tiny guide to a more flexible way to read.', { x: 58, y: 498, size: 17, font: regular, color: muted });
page1.drawRectangle({ x: 56, y: 420, width: 500, height: 1.5, color: rgb(0.78, 0.83, 0.75) });
page1.drawText('Some PDFs arrive as pages. Others arrive as photographs', { x: 58, y: 375, size: 13, font: regular, color: ink });
page1.drawText('of pages. Liquid reading rebuilds the text into a quiet,', { x: 58, y: 354, size: 13, font: regular, color: ink });
page1.drawText('comfortable column that follows your screen and your eyes.', { x: 58, y: 333, size: 13, font: regular, color: ink });
page1.drawText('Try page three: its words are baked into a scan. Switch to', { x: 58, y: 280, size: 13, font: regular, color: ink });
page1.drawText('Liquid mode and let the on-device OCR do the rest.', { x: 58, y: 259, size: 13, font: regular, color: ink });
page1.drawText('01  /  03', { x: 500, y: 40, size: 9, font: bold, color: muted });

const page2 = pdf.addPage([612, 792]);
page2.drawText('A calmer reading rhythm', { x: 56, y: 710, size: 25, font: bold, color: ink });
page2.drawText('01  /  KEEP YOUR PLACE', { x: 56, y: 652, size: 9, font: bold, color: rgb(0.31, 0.48, 0.25), characterSpacing: 1.1 });
page2.drawText('Your library stays on this device. Reopen a document', { x: 56, y: 621, size: 11, font: regular, color: ink });
page2.drawText('and continue from the page you last read. Bookmarks', { x: 56, y: 603, size: 11, font: regular, color: ink });
page2.drawText('make a useful place easy to find again.', { x: 56, y: 585, size: 11, font: regular, color: ink });
page2.drawText('02  /  MAKE IT YOURS', { x: 56, y: 522, size: 9, font: bold, color: rgb(0.31, 0.48, 0.25), characterSpacing: 1.1 });
page2.drawText('Change the reading size, move between pages, or', { x: 56, y: 491, size: 11, font: regular, color: ink });
page2.drawText('return to the original page whenever layout matters.', { x: 56, y: 473, size: 11, font: regular, color: ink });
page2.drawText('The PDF is always there beneath the liquid layer.', { x: 56, y: 455, size: 11, font: regular, color: ink });
page2.drawRectangle({ x: 56, y: 393, width: 500, height: 1, color: rgb(0.84, 0.87, 0.81) });
page2.drawText('PRIVATE BY DESIGN', { x: 56, y: 350, size: 9, font: bold, color: rgb(0.31, 0.48, 0.25), characterSpacing: 1.1 });
page2.drawText('Text extraction and OCR run locally. Your document', { x: 56, y: 321, size: 12, font: regular, color: ink });
page2.drawText('never needs to leave the phone to become readable.', { x: 56, y: 301, size: 12, font: regular, color: ink });
page2.drawText('02  /  03', { x: 500, y: 40, size: 9, font: bold, color: muted });

const page3 = pdf.addPage([612, 792]);
const scannedPng = await pdf.embedPng(await readFile(scanPngPath));
page3.drawImage(scannedPng, { x: 0, y: 0, width: 612, height: 792 });

const bytes = await pdf.save({ useObjectStreams: false });
await writeFile(outputPath, bytes);
await rm(scanSvgPath, { force: true });
await rm(scanPngPath, { force: true });
console.log(`Wrote ${outputPath} (${(bytes.byteLength / 1024).toFixed(1)} KiB)`);
