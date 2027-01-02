import { createRequire, registerHooks } from "node:module";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");
const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

/** La ruta real contra una base D1 local con las migraciones del repositorio. Sin red ni datos reales. */
async function loadRoute(referenceRoot) {
  const stubs = {
    "cloudflare:workers": "export const env = globalThis.__ficha.env;",
    "@/app/chatgpt-auth": `export const getChatGPTUser = async () => globalThis.__ficha.user;
      export const personalIdOf = user => user.personalId ?? user.userId; export const spaceRoleOf = user => user.spaceRole;`,
  };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
      const root = referenceRoot && context.parentURL?.startsWith(referenceRoot.href) ? referenceRoot : new URL("../../", import.meta.url);
      const base = specifier.startsWith("@/") ? new URL(specifier.slice(2), root)
        : specifier.startsWith(".") && context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/") ? new URL(specifier, context.parentURL) : null;
      const file = base && ["", ".ts", ".tsx", "/index.ts"].map(end => new URL(base.href + end)).find(url => /\.\w+$/.test(url.pathname) && existsSync(url));
      if (file?.pathname.endsWith("/tests/fixtures/auditoria-notas.json")) {
        return { url: "data:text/javascript," + encodeURIComponent("export default " + readFileSync(file, "utf8")), shortCircuit: true };
      }
      return next(file ? file.href : specifier, context);
    },
  });
  // La carga completa importa la agenda de Google al usarla: el gancho sigue activo hasta el final de la prueba.
  try {
    const route = await import("../../app/api/clinical/route.ts?una-ficha");
    const reference = referenceRoot && await import(new URL("app/api/clinical/route.ts", referenceRoot));
    return { route, reference, close: () => hooks.deregister() };
  } catch (error) {
    hooks.deregister();
    throw error;
  }
}

export async function withClinicalD1(run, referenceRoot) {
  const mf = new Miniflare({ cf: false, modules: true, script: "export default {fetch(){return new Response('')}}", compatibilityDate: "2026-05-01", d1Databases: { DB: "una-ficha" } });
  let close = () => {};
  try {
    const db = await mf.getD1Database("DB");
    for (const file of readdirSync(new URL("../../drizzle/", import.meta.url)).filter(name => name.endsWith(".sql")).sort())
      for (const sql of read("drizzle/" + file).split("--> statement-breakpoint").map(part => part.replace(/^--.*$/gm, "").trim()).filter(Boolean)) await db.prepare(sql).run();
    /** Completa las columnas obligatorias que la prueba no nombra. */
    const add = async (table, row) => {
      const info = (await db.prepare(`PRAGMA table_info(${table})`).all()).results;
      for (const col of info) if (!(col.name in row) && col.notnull && col.dflt_value === null && !(col.pk && /INT/i.test(col.type))) row[col.name] = /INT/i.test(col.type) ? 0 : "";
      const names = Object.keys(row);
      await db.prepare(`INSERT INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")})`).bind(...Object.values(row)).run();
    };
    for (const [id, owner] of [[1, "clinica"], [2, "clinica"], [3, "ajena"]]) {
      await add("patients", { id, owner_id: owner, name: "Ficha Ficticia " + id, allergies: "Alergia " + id, history: "Antecedente " + id });
      await add("evolutions", { id: id * 10, owner_id: owner, patient_id: id, clinical_date: "2026-12-2" + id, recorded_at: "2026-12-2" + id, title: "Control", body: "Se cementa corona de zirconio en la pieza 1.6", status: "vigente" });
      await add("evolution_diagnoses", { id: id * 10, owner_id: owner, patient_id: id, evolution_id: id * 10, title: "Diagnóstico " + id });
      await add("budgets", { id, owner_id: owner, patient_id: id, title: "Plan", items: JSON.stringify([{ label: "Corona ficticia", amount: 1000 * id }]), status: "Borrador", created_at: "2026-12-20" });
      await add("payments", { id, owner_id: owner, patient_id: id, budget_id: id, amount: 100 * id, method: "efectivo", paid_on: "2026-12-20", created_at: "2026-12-20" });
      await add("appointments", { id, owner_id: owner, patient_id: id, day: "2026-12-30", time: "09:00", reason: "Control" });
      await add("tooth_statuses", { patient_id: id, owner_id: owner, data: JSON.stringify({ teeth: { 16: "Corona", [20 + id]: "Ausente" } }), updated_at: "2026-12-20" });
      await add("periodontal_exams", { id, owner_id: owner, patient_id: id, recorded_at: "2026-12-20", teeth: "{}" });
    }
    globalThis.__ficha = { env: { DB: db }, user: { userId: "clinica", personalId: "persona", spaceRole: "titular", email: "p@example.com", displayName: "Prueba" } };
    const loaded = await loadRoute(referenceRoot); close = loaded.close;
    const readRoute = route => async query => {
      const response = await route.GET(new Request("https://x.test/api/clinical" + query));
      return { status: response.status, body: await response.json() };
    };

    const post = async (payload, origin = "https://x.test") => {
      const request = new Request("https://x.test/api/clinical", { method: "POST", headers: { origin }, body: JSON.stringify(payload) });
      const response = await loaded.route.POST(request);
      return { status: response.status, body: await response.json() };
    };
    return await run({ get: readRoute(loaded.route), reference: loaded.reference && readRoute(loaded.reference), post, db });
  } finally { close(); delete globalThis.__ficha; await mf.dispose(); }
}
