import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { nizaFileTools } from "../lib/niza-file-tools.ts";

test("el catálogo compartido expone cada herramienta documental con confirmación", async () => {
  // Ejecuta la composición real del catálogo con los demás motores aislados.
  const source = await readFile(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  const isolated = source.replace(
    /^import\s+\{([^}]+)\}\s+from\s+"([^"]+)";\r?$/gm,
    (_, names, path) => `const { ${names.replace(/\bas\b/g, ":")} } = modules(${JSON.stringify(path)});`,
  ).replace(/^export\s+/gm, "");
  const modules = path => {
    if (path === "@/lib/niza-file-tools") return { nizaFileTools };
    if (path === "@/app/mcp/route") return { POST: async () => ({ json: async () => ({ result: { tools: [] } }) }) };
    return new Proxy({}, { get: (_, key) => {
      if (key === "DIRECT_WRITES") return new Set();
      if (key === "declaresAnswer") return () => false;
      if (key === "VOICE_CONFIRM_PROPERTY") return { confirmationId: { type: "string" } };
      if (String(key).endsWith("Functions") || String(key).endsWith("Tools")) return [];
      return { type: "function", name: String(key), strict: false, description: "", parameters: { properties: {} } };
    } });
  };
  const compiled = stripTypeScriptTypes(isolated, { mode: "strip" });
  const clinicalFunctions = new Function("modules", compiled + "\nreturn clinicalFunctions;")(modules);
  const catalog = await clinicalFunctions("fixture");
  for (const name of ["read_patient_anamnesis", "read_clinical_file", "upload_cadcam_file", "import_clinical_records"]) {
    const matches = catalog.filter(tool => tool.name === name);
    assert.equal(matches.length, 1, name);
    assert.equal(matches[0].parameters.properties.confirmationId.type, "string", name);
  }
});
