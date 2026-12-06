import { describe, expect, it } from 'vitest';
import { contentToBlocks, excerptAround, ocrLinesToBlocks, plainTextToBlocks } from './reflow.js';
import { isUsefulText } from './text.js';

describe('scan detection', () => {
  it('does not mistake a short printed footer for a text layer', () => {
    expect(isUsefulText('03 / IMAGE-ONLY SCAN')).toBe(false);
  });

  it('keeps a substantial selectable page out of OCR', () => {
    expect(isUsefulText('A full page with enough selectable words should stay as PDF text and reflow without a scan.')).toBe(true);
  });
});

describe('plain text reflow', () => {
  it('joins wrapped lines while keeping paragraph breaks and headings', () => {
    const blocks = plainTextToBlocks('A useful heading\n\nThe first line wraps\nonto a second line.\n\nA second paragraph stays separate.');
    expect(blocks).toEqual([
      { type: 'heading', text: 'A useful heading' },
      { type: 'paragraph', text: 'The first line wraps onto a second line.' },
      { type: 'paragraph', text: 'A second paragraph stays separate.' },
    ]);
  });

  it('repairs a hyphenated line break without leaving a stray dash', () => {
    const blocks = plainTextToBlocks('A scan can recog-\nnize a word across lines.');
    expect(blocks[0].text).toBe('A scan can recognize a word across lines.');
  });

  it('does not emit empty or punctuation-only blocks', () => {
    expect(plainTextToBlocks('   \n\n•••\n\n')).toEqual([]);
  });
});

describe('OCR layout reflow', () => {
  it('reads a two-column page down the left column before the right', () => {
    const lines = [
      { text: 'A page, unbound', confidence: 95, bbox: { x0: 90, y0: 20, x1: 900, y1: 50 } },
      ...Array.from({ length: 5 }, (_, i) => ({
        text: `left column line ${i + 1}`,
        confidence: 91,
        bbox: { x0: 100, y0: 100 + i * 24, x1: 425, y1: 116 + i * 24 },
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        text: `right column line ${i + 1}`,
        confidence: 90,
        bbox: { x0: 550, y0: 100 + i * 24, x1: 900, y1: 116 + i * 24 },
      })),
    ];

    const blocks = ocrLinesToBlocks(lines, 1000);
    expect(blocks[0].text).toBe('A page, unbound');
    expect(blocks[1].text).toContain('left column line 1');
    expect(blocks[1].text).toContain('left column line 5');
    expect(blocks[1].text).not.toContain('right column');
    expect(blocks[2].text).toContain('right column line 1');
    expect(blocks[2].text).toContain('right column line 5');
  });

  it('uses text extraction when there are no OCR boxes', () => {
    expect(contentToBlocks({ source: 'text', text: 'Simple page text.' })).toEqual([
      { type: 'paragraph', text: 'Simple page text.' },
    ]);
  });

  it('creates a short matching excerpt around the search term', () => {
    expect(excerptAround('The quiet reader finds a better rhythm.', 'reader', 9)).toBe('…quiet reader finds a…');
  });
});
