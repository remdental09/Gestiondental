import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const page = read('app/page.tsx');
const css = read('app/globals.css');

test('las dos bandejas muestran la dirección bajo el título del menú', () => {
  const nav = page.slice(page.indexOf('<nav className="min-h-0 flex-1'), page.indexOf('</nav>', page.indexOf('<nav className="min-h-0 flex-1')));
  assert.match(nav, /<span className="block">\{sectionLabel\(name\)\}<\/span>/);
  assert.match(nav, /\(name==="Imagenología recibida"\|\|name==="Exámenes y pases"\)&&<span className="inbox-reception-email"[^>]*>informes@speakdent\.cl<\/span>/);
  assert.match(nav, /name==="Imagenología recibida"&&imagingInboxBadge\(\)/);
  assert.match(nav, /name==="Exámenes y pases"&&medicalInboxBadge\(\)/);
  assert.match(read('app/page.tsx'), /sectionLabel\(name\)/);
});

test('el salto respeta la preferencia de movimiento reducido', () => {
  assert.match(css, /\.inbox-reception-email\s*\{[^}]*animation: inbox-email-bounce/s);
  assert.match(css, /@keyframes inbox-email-bounce\s*\{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.inbox-reception-email\s*\{\s*animation: none/s);
});
