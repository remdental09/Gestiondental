import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECOGNIZED_KINDS, RECOGNITION_PROMPT, judgeCapture, judgeRadiograph, parseRecognition } from "../lib/radiograph-recognition.ts";
import { COLOR_LIMIT, WIDE_ASPECT, decideUpload, imageTraits } from "../lib/image-rules.ts";
import { apiDenied } from "../lib/role-policy.ts";
import { privacyPage } from "../lib/public-pages.ts";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const seen = (tipo, seguridad = "alta") => ({ tipo, seguridad });

test("reconocer radiografía: avisa cuando lo capturado no es lo pedido", () => {
  const wrong = judgeRadiograph("Radiografía periapical", seen("bitewing"));
  assert.equal(wrong.state, "no-coincide");
  assert.equal(wrong.found.id, "bitewing");
  assert.equal(wrong.message, "Pediste radiografía periapical y esto parece radiografía bite-wing.");
  for (const tipo of ["tomografia", "otra"]) for (const requested of ["Radiografía periapical", null]) assert.equal(judgeRadiograph(requested, seen(tipo, "media")).state, "no-coincide", tipo);
  assert.equal(judgeRadiograph("Radiografía periapical", seen("periapical")).state, "coincide");
  assert.equal(judgeRadiograph("Serie periapical completa", seen("periapical")).state, "coincide");
  assert.equal(judgeRadiograph("Radiografía periapical", seen("serie")).state, "no-coincide");
  assert.equal(judgeRadiograph(null, seen("carpal")).state, "coincide");
});

test("reconocer radiografía: con duda o sin respuesta no afirma nada", () => {
  for (const result of [null, seen("indeterminada"), seen("bitewing", "baja"), seen("tomografia", "baja")]) assert.equal(judgeRadiograph("Radiografía periapical", result).state, "sin-verificar");
  assert.equal(parseRecognition({ tipo: "caries", seguridad: "alta" }), null);
  assert.equal(parseRecognition({ tipo: "periapical" }), null);
  assert.equal(parseRecognition(null), null);
  assert.deepEqual(parseRecognition({ tipo: "periapical", seguridad: "alta", nombre: "x" }), seen("periapical"));
  assert.ok(RECOGNIZED_KINDS.includes("tomografia"));
});

test("reconocer radiografía: a la IA va solo la copia reducida, se puede desactivar y la privacidad lo dice", () => {
  const route = read("app/api/images/tipo/route.ts");
  assert.match(route, /store: false/);
  assert.doesNotMatch(route, /patient|getDb|BUCKET/);
  const review = read("components/radiograph-review.tsx");
  assert.match(review, /data\.set\("image", copy\.blob, "copia\.jpg"\)/);
  assert.doesNotMatch(review, /data\.set\("(?!image)/);
  assert.match(read("components/patient-images.tsx"), /verify && !confirmed && capturedView === "Radiografía"/);
  assert.match(privacyPage(), /Verificar el tipo con IA/);
  assert.equal(apiDenied("asistente", "POST", "/api/images/tipo"), null);
  assert.ok(apiDenied("recepcion", "POST", "/api/images/tipo"));
});

test("reconocer radiografía: una imagen marcada como captura CBCT que es radiografía 2D se detiene antes de guardarse", () => {
  const wrong = judgeCapture(seen("periapical", "media"));
  assert.equal(wrong.state, "no-coincide");
  assert.equal(wrong.found.id, "periapical");
  assert.equal(wrong.message, "Marcaste captura CBCT y esto parece radiografía periapical.");
  for (const tipo of ["panoramica", "bitewing", "lateral"]) assert.equal(judgeCapture(seen(tipo)).state, "no-coincide", tipo);
  assert.equal(judgeCapture(seen("tomografia")).state, "coincide");
  // Con duda, o si no es una radiografía, se guarda como la marcó el profesional.
  for (const result of [null, seen("indeterminada"), seen("periapical", "baja"), seen("otra")]) assert.equal(judgeCapture(result).state, "sin-verificar");
  assert.match(RECOGNITION_PROMPT, /radiografía 2D en una sola imagen/);
});

test("reconocer radiografía: la subida como captura CBCT sin ventana de Blue Sky también se verifica", () => {
  const images = read("components/patient-images.tsx");
  assert.match(images, /selectedKind === "Captura CBCT" && verify/);
  assert.match(images, /verifyCapture\(file\)/);
  assert.match(images, /mode === "keep" && item\.from/);
});

test("reconocer radiografía: sin tipo marcado, la imagen queda guardada con el tipo que reconoció la IA", () => {
  assert.equal(judgeRadiograph(null, seen("bitewing")).type.id, "bitewing");
  assert.match(read("components/patient-images.tsx"), /radiographName = verdict\.type\.name/);
});

const flat = (width, height, paint) => ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : paint(i % 4)) });

test("subida automática: el color y la proporción se miden en el equipo", () => {
  const gray = imageTraits(flat(40, 20, () => 120), 2800, 1400);
  assert.equal(gray.color, 0);
  assert.equal(gray.aspect, 2);
  const colored = imageTraits(flat(40, 20, channel => channel === 0 ? 220 : 40), 100, 100);
  assert.equal(colored.color, 1);
});

test("subida automática: guarda sola solo cuando la IA y las reglas coinciden; con duda pregunta", () => {
  const gray = { aspect: 1.4, color: 0.01 };
  const ok = decideUpload(seen("bitewing"), gray);
  assert.equal(ok.action, "radiografia");
  assert.equal(ok.type.id, "bitewing");
  assert.equal(decideUpload(seen("periapical", "media"), { aspect: 0.7, color: 0 }).action, "radiografia");
  assert.equal(decideUpload(seen("panoramica"), { aspect: 2.1, color: 0.02 }).action, "radiografia");
  assert.equal(decideUpload(seen("tomografia"), gray).action, "tomografia");
  // La IA dice intraoral pero la imagen es muy ancha, o con mucho color: no se guarda sola.
  const wide = decideUpload(seen("periapical"), { aspect: WIDE_ASPECT + 0.2, color: 0 });
  assert.equal(wide.action, "preguntar");
  assert.equal(wide.suggest.id, "periapical");
  assert.equal(decideUpload(seen("panoramica"), { aspect: 1.1, color: 0 }).action, "preguntar");
  assert.equal(decideUpload(seen("bitewing"), { aspect: 1.4, color: COLOR_LIMIT + 0.1 }).action, "preguntar");
  // Sin certeza o sin respuesta: pregunta y no adivina.
  for (const result of [null, seen("indeterminada"), seen("bitewing", "baja"), seen("otra"), seen("tomografia", "media")]) assert.equal(decideUpload(result, gray).action, "preguntar");
  assert.equal(decideUpload(seen("bitewing"), null).action, "radiografia");
});

test("subida automática: modo por defecto, ventanas de Blue Sky sin IA y pregunta antes de guardar con duda", () => {
  const images = read("components/patient-images.tsx");
  assert.match(images, /useState\(true\)/);
  assert.match(images, /if \(auto\) \{/);
  assert.ok(images.indexOf("cutViews(original") < images.indexOf("identifyImage(original)"));
  assert.match(images, /ask: true/);
  assert.match(images, /data-testid="image-auto"/);
  assert.match(read("components/radiograph-review.tsx"), /Elige cómo guardarla/);
  assert.match(privacyPage(), /salvo las ventanas de Blue Sky Plan/);
});

test("pegar imagen: el recuadro «Pegar aquí» está siempre visible para pegar con el menú del teléfono", () => {
  const images = read("components/patient-images.tsx");
  assert.doesNotMatch(images, /pasteZone/);
  assert.match(images, /Pegar aquí: toca este recuadro/);
  assert.doesNotMatch(images, /pasteButton|data-testid="patient-image-paste"/);
  assert.match(images, /data-testid="patient-image-paste-zone"/);
  assert.match(images, /clipboardData\?\.getData\("text\/plain"\)/);
  assert.match(images, /\[\.\.\.data\.files\]/);
});

test("reconocer radiografía: varias aletas de mordida juntas son bitewing, no una serie completa", () => {
  assert.match(RECOGNITION_PROMPT, /serie: lámina de seis o más radiografías intraorales de toda la boca/);
  assert.match(RECOGNITION_PROMPT, /varias aletas de mordida juntas son bitewing/);
});
