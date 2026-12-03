import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { embeddedPdfWorks } from '../lib/pdf-embed.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('en el teléfono el PDF no se incrusta: se dibujan sus páginas', () => {
  assert.equal(embeddedPdfWorks({ userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' }), false);
  assert.equal(embeddedPdfWorks({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' }), false);
  assert.equal(embeddedPdfWorks({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', maxTouchPoints: 5 }), false);
  assert.equal(embeddedPdfWorks({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36', pdfViewerEnabled: false }), false);
  assert.equal(embeddedPdfWorks({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36', pdfViewerEnabled: true, maxTouchPoints: 10 }), true);
  assert.equal(embeddedPdfWorks({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1', maxTouchPoints: 0 }), true);
});

test('presupuesto e imágenes en PDF usan las páginas dibujadas cuando no se puede incrustar', () => {
  for (const file of ['components/budget-print-dialog.tsx', 'components/image-lienzo.tsx']) assert.match(src(file), /<PdfPages /, file);
});

test('hojas escaneadas, botones sobre la hoja anterior y PDF largos', () => {
  const pages = src('components/pdf-pages.tsx');
  assert.ok(pages.indexOf('registerImageDecoders();') < pages.indexOf('await getDocumentProxy('));
  assert.match(pages, /ready\.current\?\.\(url, false\)/);
  const dialog = src('components/budget-print-dialog.tsx');
  assert.match(dialog, /inSync: inSync && !drawing/);
  assert.match(dialog, /canSend: allowed\.canSend && !undrawn/);
  assert.match(src('components/image-lienzo.tsx'), /openLink className="h-\[60vh\] shrink-0/);
});
