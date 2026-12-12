// Ruta pública real, base en memoria y correo simulado. No usa servicios externos.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const transpile = (path) => ts.transpileModule(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const sandboxGlobals = { crypto, TextEncoder, Response, Request, URL, URLSearchParams, Date, Uint8Array, btoa, JSON, Promise, Error, Intl };
const loadLib = (path) => { const exports = {}; runInNewContext(transpile(path), { exports, require: () => ({}), ...sandboxGlobals }); return exports; };
const consentLib = loadLib("lib/consent-signature.ts");
const {sha256Hex, signLinkExpiry} = consentLib;
const verifyLib = loadLib("lib/document-verification.ts");
const patientDocumentLib = loadLib("lib/patient-document.ts");

export const TOKEN = "T".repeat(32);
export const png = `data:image/png;base64,${"A".repeat(900)}`;
export const contentHash = "c".repeat(64);

export async function setup({ expired = false, docStatus = "emitido", content, copyFails = false, document = "123456785" } = {}) {
  const tables = {
    consentSignatures: Object.fromEntries(["id", "documentId", "ownerId", "patientId", "status", "tokenHash", "tokenExpiresAt"].map(k => [k, k])),
    patientDocuments: Object.fromEntries(["id", "ownerId", "kind", "status", "patientId"].map(k => [k, k])),
    patients: Object.fromEntries(["id", "ownerId", "name", "rut"].map(k => [k, k])),
  };
  const rows = {
    consentSignatures: [{ id: 1, documentId: 10, ownerId: "o1", patientId: 5, status: "pendiente", tokenHash: await sha256Hex(TOKEN), tokenExpiresAt: expired ? "2020-01-01T00:00:00.000Z" : signLinkExpiry(new Date()), signerName: "", image: "", signatureHash: "" }],
    patientDocuments: [{ id: 10, ownerId: "o1", patientId: 5, kind: "consentimiento", status: docStatus, contentHash, revokedAt: "", createdBy: "p1", createdByName: "Dr. Prueba",
      content: JSON.stringify(content ?? { procedimiento: "Exodoncia <b>simple</b>", descripcion: "Se retira la pieza.", riesgos: "Dolor e inflamación.", alternativas: "Observación.", declaracion: "Declaro haber sido informado." }) }],
    patients: [{ id: 5, ownerId: "o1", name: "María José Pérez Soto", rut: document }],
  };
  const keyOf = table => Object.keys(tables).find(key => tables[key] === table);
  const flat = (c) => (Array.isArray(c) ? c.flatMap(flat) : [c]);
  const eq = (column, value) => ({ column, value });
  const and = (...conditions) => conditions;
  const match = (table, cond) => rows[keyOf(table)].filter(row => flat(cond).every(({ column, value }) => row[column] === value));
  const getDb = () => ({
    select: () => ({ from: table => ({ where: cond => ({ async limit(n) { return match(table, cond).slice(0, n); } }) }) }),
    update: table => ({ set: value => ({ where: cond => ({ async returning() { const hit = match(table, cond); hit.forEach(row => Object.assign(row, value)); return hit.map(row => ({ id: row.id })); } }) }) }),
  });
  const copies = [];
  const exports = {};
  runInNewContext(transpile("app/api/firmar/route.ts"), {
    exports,
    require: name => ({
      "drizzle-orm": { and, eq },
      "@/db": { getDb }, "@/db/schema": tables,
      "@/app/document-issuance-db": { ensureDocumentIssuanceColumns: async () => undefined },
      "@/app/consent-signature-db": { ensureConsentSignatureTable: async () => undefined },
      "@/app/clinician-profile-db": { loadProfile: async () => ({ clinicName: "Clínica Sonrisa" }) },
      "@/app/document-pdf": { sendSignedCopy: async (...args) => { if (copyFails) throw new Error("sin correo"); copies.push(args); } },
      "@/lib/patient-document": patientDocumentLib, "@/lib/consent-signature": consentLib, "@/lib/document-verification": verifyLib,
    })[name],
    ...sandboxGlobals,
  });
  return { ...exports, rows, copies };
}

