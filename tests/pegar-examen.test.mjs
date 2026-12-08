import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { filesFromClipboard, filesFromPaste } from "../lib/clipboard-files.ts";

const item = (type, text = "x") => ({ types: [type], getType: async () => new Blob([text], { type }) });

test("«Pegar» toma las fotos copiadas y deja fuera el texto", async () => {
  const files = await filesFromClipboard([item("text/plain"), item("image/png"), item("image/jpeg")], "examen");
  assert.deepEqual(files.map(file => [file.name, file.type]), [["examen.png", "image/png"], ["examen-2.jpg", "image/jpeg"]]);
  assert.deepEqual(await filesFromClipboard([item("text/plain")], "pase"), []);
});

test("al pegar a mano se acepta también un PDF sin tipo", () => {
  const pdf = new File(["x"], "informe.pdf");
  const [file] = filesFromPaste({ items: [], files: [pdf, new File(["x"], "nota.txt", { type: "text/plain" })] });
  assert.equal(file.type, "application/pdf");
});

test("la bandeja ofrece pegar junto a subir", () => {
  const upload = readFileSync(new URL("../components/inbox-upload.tsx", import.meta.url), "utf8");
  assert.match(upload, /Pegar examen"\], \["pase", "Pegar pase"/);
  assert.match(upload, /navigator\.clipboard\.read\(\)/);
});
