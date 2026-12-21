import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

const require = createRequire(import.meta.url);
function fontPath(file: string) {
  try {
    const p = require.resolve(`@fontsource/noto-sans-ethiopic/files/${file}`);
    return existsSync(p) ? p : null;
  } catch {
    return null;
  }
}
const REGULAR = fontPath('noto-sans-ethiopic-ethiopic-400-normal.woff');
const BOLD = fontPath('noto-sans-ethiopic-ethiopic-700-normal.woff');
const hasEthiopic = (s: string) => /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/.test(s);

/** Registers the Ethiopic fonts and returns a chooser: Ethiopic text gets them, other text keeps its Latin font. */
export function pdfFonts(doc: PDFKit.PDFDocument) {
  if (REGULAR) doc.registerFont('Ethiopic', REGULAR);
  if (BOLD) doc.registerFont('EthiopicBold', BOLD);
  return (text: string, latin: string, bold = false) => (hasEthiopic(text) && REGULAR ? (bold && BOLD ? 'EthiopicBold' : 'Ethiopic') : latin);
}
