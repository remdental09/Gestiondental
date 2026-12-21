// Se revisan casos sin destino propio. Ninguna de estas pruebas cuenta como un acierto de Niza.
const fs = require("node:fs");
const ts = require("typescript");
const path = require("node:path").posix;
const { list } = require("./niza-control-source.cjs");
const fileOf = (r) => r.id.split(":")[0];
const compact = (s) => s?.replace(/\s+/g, "");
const attr = (node, key) =>
  node?.attributes.properties.find((p) => p.name?.getText() === key);
const expression = (node, key) =>
  compact(attr(node, key)?.initializer?.getText());
const literal = (node, key) => attr(node, key)?.initializer?.text;

function inspectSources(files, read) {
  const nodes = new Map(),
    mounts = new Map(),
    imports = new Map();
  const pending = files.filter((f) => !f.startsWith("components/ui/"));
  const visited = new Set();
  // Seguir también importaciones entre componentes de la biblioteca. Una importación
  // dinámica, por espacio de nombres o de reexportación desconocida impide descartar el módulo.
  function record(file, spec, names) {
    if (!spec) return;
    const base = spec.startsWith("@/")
      ? spec.slice(2)
      : path.join(path.dirname(file), spec);
    const key = base.replace(/\.[jt]sx?$/, "") + ".tsx";
    if (!key.startsWith("components/")) return;
    if (!imports.has(key)) imports.set(key, new Set());
    for (const name of names) imports.get(key).add(name);
    if (key.startsWith("components/ui/") && files.includes(key))
      pending.push(key);
  }
  for (const file of pending) {
    if (visited.has(file)) continue;
    visited.add(file);
    const text = read(file);
    if (
      !file.endsWith(".tsx") &&
      !/components\/|\/ui\/|clinical-voice-assistant/.test(text)
    )
      continue;
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    function visit(n) {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
        const binding = n.importClause?.namedBindings;
        record(
          file,
          n.moduleSpecifier?.text,
          binding && ts.isNamedImports(binding) && !n.importClause.name
            ? binding.elements.map((el) => (el.propertyName || el.name).text)
            : ["*"],
        );
      } else if (
        ts.isCallExpression(n) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
          n.expression.getText() === "require")
      ) {
        record(file, n.arguments[0]?.text, ["*"]);
      } else if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
        const { line, character } = tree.getLineAndCharacterOfPosition(
          n.getStart(),
        );
        nodes.set(file + ":" + (line + 1) + ":" + (character + 1), n);
        const tag = n.tagName.getText();
        if (!mounts.has(tag)) mounts.set(tag, []);
        mounts.get(tag).push(n);
      }
      ts.forEachChild(n, visit);
    }
    visit(tree);
  }
  return { nodes, mounts, imports };
}

function review({
  rows,
  group,
  observations,
  positive,
  failed,
  files = list(),
  read = (f) => fs.readFileSync(f, "utf8"),
}) {
  const { nodes, mounts, imports } = inspectSources(files, read);
  const reviewed = new Map(),
    instances = new Map();
  for (const shot of observations) {
    for (const id of new Set([shot.id, ...(shot.sources || [])])) {
      if (!group.has(id)) continue;
      if (!instances.has(id)) instances.set(id, []);
      instances.get(id).push(shot);
    }
  }
  const byNode = new Map(
    rows.filter((r) => nodes.has(r.id)).map((r) => [nodes.get(r.id), r]),
  );
  const buttons = rows.filter((r) => r.type === "Botón");
  function reviewOne(r) {
    const { id, owner } = r,
      file = fileOf(r),
      node = nodes.get(id),
      shots = instances.get(id) || [];
    if (failed.has(id) || positive.has(id) || shots.some((x) => x.number))
      return;
    const matches = buttons.filter(
      (t) => fileOf(t) === file && t.id !== id && t.owner === owner,
    );
    const code = read(file),
      source = compact(code);
    const check = (reason, links = []) => {
      if (links.some((t) => !t || failed.has(t.id) || !positive.has(t.id)))
        return;
      reviewed.set(id, {
        reason,
        links: links.map((t) => ({ id: t.id, proof: positive.get(t.id) })),
      });
    };
    const trigger = (t) => expression(nodes.get(t.id), "onClick");
    const click = expression(node, "onClick");
    // Solo se acepta el cierre del mismo componente con la misma acción en el mismo diálogo.
    if (shots.length) {
      if (
        owner === "ToothDictation" &&
        r.props.disabled === true &&
        !r.action &&
        shots.every((x) => x.state === "Deshabilitado")
      )
        return check("Indicador siempre deshabilitado");
      if (
        click &&
        literal(node, "className")?.includes("inset-0") &&
        shots.every((x) => x.state === "Tras diálogo")
      ) {
        const same = matches.filter(
          (t) =>
            trigger(t) === click &&
            shots.some((x) => x.view === positive.get(t.id)?.view),
        );
        if (same.length === 1)
          return check("Fondo fuera del diálogo activo", same);
      }
      return;
    }
    if (r.input === "hidden") return check("Campo técnico oculto");
    if (r.source === "Plantilla HTML") {
      const [, ln, col] = id.split(":"),
        line = code.split("\n")[ln - 1],
        before = line.slice(0, col - 1),
        after = line.slice(col - 1);
      if (before.trim().startsWith("//") && after.startsWith("<input>"))
        return check("Ejemplo HTML en un comentario");
      if (
        ["website", "sitio"].includes(r.key) &&
        /aria-hidden="true"[^<]*(?:<label>)?[^<]*$/.test(before) &&
        /^<input[^>]*tabindex="-1"/.test(after) &&
        (/left:-10000px/.test(before.slice(-150)) ||
          (before.includes('class="trampa"') &&
            code.includes(".trampa{position:absolute;left:-9999px}")))
      )
        return check("Campo antispam oculto");
      return;
    }
    if (r.filePresentation === "hidden" && literal(node, "type") === "file") {
      const ref = attr(node, "ref")?.initializer?.expression?.getText();
      if (!ref) return;
      const links = matches.filter((t) => {
        const action = trigger(t);
        if (!action) return false;
        return (
          action.includes(ref + ".current?.click()") ||
          (owner === "BiomedicalProducts" &&
            action.includes("openPicker(" + ref + ")") &&
            source.includes("if(!blocked())input.current?.click()")) ||
          (owner === "InboxUpload" &&
            ref === "input" &&
            action.includes("=>choose(") &&
            source.includes("kind.current=value;input.current?.click()"))
        );
      });
      if (links.length) return check("Selector de archivo oculto", links);
    }
    if (
      r.tag === "FolderInput" &&
      node?.parent?.openingElement?.tagName.getText() === "a" &&
      code.includes("lucide-react")
    )
      return check("Icono dentro del enlace de importación", [
        byNode.get(node.parent.openingElement),
      ]);

    const uses = mounts.get(owner) || [],
      imported = imports.get(file);
    const baseOnly =
      uses.length === 1 &&
      uses[0].getSourceFile().fileName === "app/page.tsx" &&
      !uses[0].attributes.properties.some(ts.isJsxSpreadAttribute);
    if (
      owner === "ClinicalDictation" &&
      baseOnly &&
      attr(uses[0], "prominent") &&
      !attr(uses[0], "prominent").initializer &&
      r.key === "dictation-open" &&
      source.includes("prominent?<Buttontype=")
    )
      return check("Variante compacta de Dictar sin instancia", [
        matches.find((t) => t.key === r.key),
      ]);
    if (
      owner === "GlobalDictation" &&
      baseOnly &&
      expression(uses[0], "onOpenNewPatientForm") === "{openNewPatientForm}" &&
      source.includes('choice==="new"&&!onOpenNewPatientForm&&') &&
      source.includes('choice==="new"&&onOpenNewPatientForm?<Button')
    )
      return check("Alta sustituida por el formulario completo", [
        matches.find((t) => t.key === "global-dictation-open-form"),
      ]);
    if (owner === "ClinicalVoiceAssistant" && !imported && !uses.length)
      return check("Asistente sin instancia en la aplicación");
    if (file.startsWith("components/ui/")) {
      if (
        owner === "DialogFooter" &&
        source.includes(
          "functionDialogFooter({className,showCloseButton=false,",
        ) &&
        source.includes("{showCloseButton&&(") &&
        uses.every(
          (n) =>
            !attr(n, "showCloseButton") &&
            !n.attributes.properties.some(ts.isJsxSpreadAttribute),
        )
      )
        return check("Cierre opcional del pie de diálogo desactivado");
      if (!uses.length && !imported?.has(owner) && !imported?.has("*"))
        return check("Componente de biblioteca sin instancia");
    }
  }
  for (const row of rows) if (group.has(row.id)) reviewOne(row);
  return reviewed;
}
module.exports = { review };
