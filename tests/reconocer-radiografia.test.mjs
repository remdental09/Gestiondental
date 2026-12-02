import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECOGNIZED_KINDS, RECOGNITION_PROMPT, judgeCapture, judgeRadiograph, parseRecognition } from "../lib/radiograph-recognition.ts";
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
  assert.match(review, /data\.set\("image", await reducedCopy\(file\), "copia\.jpg"\)/);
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
  assert.match(images, /!relabel && item\.from/);
});

test("reconocer radiografía: sin tipo marcado, la imagen queda guardada con el tipo que reconoció la IA", () => {
  assert.equal(judgeRadiograph(null, seen("bitewing")).type.id, "bitewing");
  assert.match(read("components/patient-images.tsx"), /radiographName = verdict\.type\.name/);
});
