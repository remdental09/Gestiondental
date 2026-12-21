// Inventario por declaración, independiente de los datos que tenga la clínica.
const ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
const { execFileSync } = require("node:child_process");
const list = () =>
  execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(
      (f) =>
        /^(app\/|components\/|lib\/|public\/|workers\/|worker\.ts$|desktop\/)/.test(
          f,
        ) &&
        /\.(?:[cm]?[jt]sx?|html)$/.test(f) &&
        !f.endsWith(".d.ts"),
    );
const plain = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 110);
const attr = (n, key) =>
  n.attributes.properties.find((p) => p.name?.getText() === key);
const value = (n, k) => {
  const a = attr(n, k)?.initializer;
  if (!a) return "";
  if (ts.isStringLiteral(a)) return plain(a.text);
  const v = a.expression;
  return v && (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v))
    ? plain(v.text)
    : "";
};
function contents(n) {
  if (!ts.isJsxOpeningElement(n)) return "";
  return plain(
    n.parent.children
      .map((c) => {
        if (ts.isJsxText(c)) return c.text;
        if (
          ts.isJsxExpression(c) &&
          c.expression &&
          ts.isStringLiteral(c.expression)
        )
          return c.expression.text;
        if (
          ts.isJsxElement(c) &&
          /^(?:span|strong|em|b|small|i|u|p|div|label|legend)$/.test(
            c.openingElement.tagName.getText(),
          )
        )
          return contents(c.openingElement);
        return "";
      })
      .join(" "),
  );
}
function classify(tag, n) {
  const role = value(n, "role");
  if (
    /^(input|textarea|select|Input|Textarea|Select|NativeSelect|Checkbox|Switch|Slider|RadioGroupItem|Combobox)$/.test(
      tag,
    ) ||
    /(?:Input|Select|Switch|EditField|DecimalField|DocumentField)$/.test(tag) ||
    attr(n, "contentEditable") ||
    /^(textbox|searchbox|combobox|spinbutton|radio|slider|checkbox|switch)$/.test(
      role,
    )
  )
    return "Campo";
  if (
    /^(?:button|summary|Button|Link|a)$/.test(tag) ||
    /(?:Button|Trigger|MenuItem|MenuCheckboxItem|MenuRadioItem|DialogAction|DialogCancel|DialogClose|SheetClose|Toggle|ToggleGroupItem)$/.test(
      tag,
    ) ||
    /^(button|tab|link|menuitem|menuitemcheckbox|menuitemradio)$/.test(role)
  )
    return tag === "a" || tag === "Link" ? "Enlace" : "Botón";
  if (tag === "option" || tag === "SelectItem" || role === "option")
    return "Opción";
  if (
    [
      "onClick",
      "onDoubleClick",
      "onPointerDown",
      "onMouseDown",
      "onKeyDown",
      "onChange",
      "onInput",
      "onPress",
      "onTouchStart",
      "onSelect",
      "onValueChange",
      "onDrop",
      "data-tooth-cell",
    ].some((k) => attr(n, k))
  )
    return "Interacción";
  if (
    tag.includes("Primitive.") &&
    /\.([A-Za-z]*(Trigger|Item|Button)|Action|Close|Cancel|Input|Thumb|Toggle|Checkbox|Switch)$/.test(
      tag,
    )
  )
    return "Primitiva";
  return "";
}
function scan(
  file,
  source = fs.readFileSync(file, "utf8"),
  instrument = false,
) {
  const rows = [],
    inserts = [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const loc = (offset) => {
    const p = tree.getLineAndCharacterOfPosition(offset);
    return file + ":" + (p.line + 1) + ":" + (p.character + 1);
  };
  if (
    /\.[jt]sx$/.test(file) ||
    (instrument &&
      [
        "components/use-niza-chat-history.ts",
        "components/use-niza-wake.ts",
      ].includes(file))
  ) {
    const visit = (n) => {
      // En el bundle de Playwright únicamente. Preparar estados válidos con los setters
      // de React sin sustituir el JSX ni instalar código de ensayo en la aplicación.
      if (
        instrument &&
        ts.isVariableDeclaration(n) &&
        ts.isArrayBindingPattern(n.name) &&
        n.initializer &&
        ts.isCallExpression(n.initializer) &&
        /^(React\.)?useState$/.test(n.initializer.expression.getText())
      ) {
        const state = n.name.elements[0]?.getText();
        let parent = n.parent;
        while (
          parent &&
          !ts.isFunctionDeclaration(parent) &&
          !ts.isArrowFunction(parent) &&
          !ts.isFunctionExpression(parent)
        )
          parent = parent.parent;
        const owner =
          parent?.name?.getText() || parent?.parent?.name?.getText() || file;
        const key = owner + "." + state;
        inserts.push(
          [
            n.initializer.getStart(),
            "window.auditTrack(" + JSON.stringify(key) + ",",
          ],
          [n.initializer.end, ")"],
        );
      }
      // Sólo referencias transitorias de la UI de ensayo. No se llama a sus acciones.
      if (
        instrument &&
        ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        [
          "quickBudgetOrigin",
          "aiReviewedRef",
          "chatBusyRef",
          "callResumeConfirmationPendingRef",
        ].includes(n.name.text) &&
        n.initializer &&
        ts.isCallExpression(n.initializer) &&
        n.initializer.expression.getText() === "useRef"
      ) {
        inserts.push(
          [
            n.initializer.getStart(),
            "window.auditTrack(" + JSON.stringify(n.name.text) + ",",
          ],
          [n.initializer.end, ")"],
        );
      }
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const tag = n.tagName.getText(),
          type = classify(tag, n);
        if (type) {
          let node = n.parent,
            label = "",
            dynamic = false,
            owner = "",
            scope = "",
            repeat = false;
          while (node) {
            if (ts.isJsxElement(node)) {
              const p = node.openingElement,
                t = p.tagName.getText();
              if (!label && /^(?:label|L|Field|FormField|FieldLabel)$/.test(t))
                label = value(p, "label") || contents(p);
              if (
                !scope &&
                /^(?:form|section|fieldset|DialogContent|TabsContent|Dialog|SheetContent|nav|aside)$/.test(
                  t,
                )
              )
                scope =
                  value(p, "aria-label") ||
                  value(p, "value") ||
                  value(p, "data-testid");
            }
            if (
              ts.isCallExpression(node) &&
              /\.((flat)?[mM]ap|forEach)$/.test(node.expression.getText())
            )
              repeat = true;
            if (
              !owner &&
              (ts.isFunctionDeclaration(node) ||
                ts.isVariableDeclaration(node)) &&
              node.name
            )
              owner = plain(node.name.getText());
            node = node.parent;
          }
          const attrs = [
            "aria-label",
            "label",
            "title",
            "placeholder",
            "alt",
            "name",
          ];
          const from = attrs.find((k) => value(n, k));
          const text = contents(n);
          const name =
            value(n, "aria-label") ||
            value(n, "label") ||
            label ||
            (type !== "Campo" ? text : "") ||
            (from ? value(n, from) : "") ||
            (/^(submit|button|reset)$/.test(value(n, "type"))
              ? value(n, "value")
              : "");
          dynamic =
            attrs.some((k) => attr(n, k) && !value(n, k)) ||
            !!attr(n, "aria-labelledby") ||
            n.attributes.properties.some(ts.isJsxSpreadAttribute) ||
            (ts.isJsxOpeningElement(n) &&
              n.parent.children.some(ts.isJsxExpression));
          const id = loc(n.getStart()),
            key = value(n, "data-testid") || value(n, "id") || value(n, "name");
          const event = n.attributes.properties.find((p) =>
            /^on(Click|Change|Input|Select|DoubleClick|PointerDown|ValueChange|KeyDown|Press|Drop)$/.test(
              p.name?.getText() || "",
            ),
          );
          const handler = event?.initializer?.expression;
          const model = (
            attr(n, "value") ||
            attr(n, "checked") ||
            attr(n, "defaultValue")
          )?.initializer?.expression;
          // Sólo identificadores del código. Nunca extraer literales, argumentos o valores de ejecución.
          const binding =
            model
              ?.getText()
              .match(
                /^[a-zA-Z_$][\w$]*(?:(?:\??\.[\w$]+)|(?:\[[\w$]+\]))*/,
              )?.[0] || "";
          const calls = new Set();
          function collectCalls(node) {
            if (
              ts.isCallExpression(node) &&
              /^[\w$.]+$/.test(node.expression.getText())
            )
              calls.add(node.expression.getText());
            ts.forEachChild(node, collectCalls);
          }
          if (handler) collectCalls(handler);
          const action =
            handler && ts.isIdentifier(handler)
              ? handler.text
              : event?.name.getText() || "";
          const props = {};
          for (const k of [
            "aria-label",
            "name",
            "title",
            "placeholder",
            "alt",
            "label",
            "kind",
            "role",
            "type",
            "testId",
            "ariaLabel",
            "data-testid",
            "tabIndex",
            "contentEditable",
            "hidden",
            "disabled",
            "readOnly",
          ]) {
            if (value(n, k)) props[k] = value(n, k);
            else if (attr(n, k) && !attr(n, k).initializer) props[k] = true;
          }
          const child =
            ts.isJsxOpeningElement(n) &&
            n.parent.children.find(
              (c) => ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c),
            );
          const slot =
            attr(n, "asChild") && child
              ? (child.openingElement || child).tagName.getText()
              : "";
          rows.push({
            props,
            text,
            label,
            slot,
            id,
            tag,
            type,
            name,
            key,
            scope,
            owner,
            action,
            binding,
            calls: [...calls],
            repeat,
            source: name
              ? dynamic
                ? "Mixto"
                : "Literal"
              : dynamic
                ? "Dinámico"
                : attr(n, "id")
                  ? "Ver asociación"
                  : "Revisar",
            input: value(n, "type"),
            filePresentation:
              value(n, "type") === "file"
                ? value(n, "className")
                    .split(/\s+/)
                    .find((token) => token === "hidden" || token === "sr-only")
                : undefined,
          });
          if (
            instrument &&
            !file.startsWith("components/ui/") &&
            (/^[a-z][\w-]*$/.test(tag) ||
              /^(Button|Textarea|Input|TabsTrigger|DropdownMenuItem|SelectTrigger|Checkbox|Switch)$/.test(
                tag,
              ))
          )
            inserts.push([n.tagName.end, ' data-niza-source="' + id + '"']);
          else if (instrument && ["Botón", "Campo"].includes(type)) {
            const key = file.startsWith("components/ui/")
              ? "data-niza-inner"
              : /^(MoneyInput|BudgetDecimalField|CountryPhoneInput|MedicationNameInput|PatientDocumentField|PredictiveInput)$/.test(
                    tag,
                  )
                ? "data-niza-field-call"
                : "data-niza-call";
            inserts.push([n.tagName.end, " " + key + '="' + id + '"']);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(tree);
  } else {
    // Plantillas HTML de las rutas públicas, formularios de ingreso y autenticación.
    for (const m of source.matchAll(
      /<(button|input|select|textarea|option|summary|a)\b([^<>]*?)>/gi,
    )) {
      if (instrument)
        inserts.push([
          m.index + 1 + m[1].length,
          " data-niza-source='" + loc(m.index) + "'",
        ]);
      const tag = m[1].toLowerCase(),
        a = m[2];
      if (tag === "a" && !/\bhref\s*=/.test(a)) continue;
      const read = (k) =>
        plain(
          a.match(
            new RegExp(
              "\\b" + k + '\\s*=\\s*["\\x27]([^"\\x27]*)["\\x27]',
              "i",
            ),
          )?.[1],
        );
      const text = /button|option|summary|^a$/.test(tag)
        ? plain(source.slice(m.index + m[0].length).split("<")[0])
        : "";
      const name =
        read("aria-label") ||
        read("title") ||
        text ||
        read("placeholder") ||
        read("name");
      rows.push({
        id: loc(m.index),
        tag,
        type:
          tag === "a"
            ? "Enlace"
            : tag === "option"
              ? "Opción"
              : /button|summary/.test(tag)
                ? "Botón"
                : "Campo",
        props: Object.fromEntries(
          ["name", "title", "placeholder", "aria-label", "type", "role"]
            .map((k) => [k, read(k)])
            .filter(([, v]) => v && !v.includes("${")),
        ),
        text: text && !text.includes("${") ? text : "",
        name: name.includes("\${") ? "" : name,
        key: read("id") || read("name"),
        owner: "HTML",
        scope: "",
        action: "",
        repeat: false,
        source: "Plantilla HTML",
        input: read("type"),
      });
    }
  }
  if (instrument)
    for (const [pos, str] of inserts.sort(([a], [b]) => b - a))
      source = source.slice(0, pos) + str + source.slice(pos);
  return { rows, source };
}
const plugin = {
  name: "niza-declarations",
  setup(build) {
    build.onLoad(
      { filter: /(?:\.tsx|use-niza-(?:chat-history|wake)\.ts)$/ },
      (args) => {
        const file = path
          .relative(process.cwd(), args.path)
          .split(path.sep)
          .join("/");
        if (!/^(app|components)\//.test(file)) return;
        let contents = scan(file, undefined, true).source;
        // En la auditoría se puede mostrar el estado de escucha sin iniciar el motor de audio.
        if (file === "components/use-niza-native.tsx")
          contents = contents.replace(
            'import { listenLocal } from "../lib/niza-audio";',
            "const listenLocal = () => null;",
          );
        // En Playwright se puede ver el panel normal sin cambiar trialOnly ni iniciar una sesión.
        if (file === "components/gpt-live-panel.tsx")
          contents = contents.replace(
            "if (trialOnly) return <aside",
            "if (trialOnly && !window.auditPanel) return <aside",
          );
        if (file === "app/page.tsx")
          contents = contents.replace(
            "const liveNewPatient=",
            "Object.assign(window,{auditNavigate:liveNavigate,auditScreen:liveScreen,auditReady:!loading&&patients.length>0});const liveNewPatient=",
          );
        return { contents, loader: file.endsWith(".tsx") ? "tsx" : "ts" };
      },
    );
  },
};
const inventory = () => {
  const files = list(),
    rows = files.flatMap((f) => scan(f).rows);
  return { files: files.length, rows };
};
module.exports = { inventory, plugin, scan, list };
if (require.main === module) {
  const { files, rows } = inventory();
  console.log(files, rows.length);
  for (const key of ["type", "source"])
    console.log(
      Object.fromEntries(
        Object.entries(Object.groupBy(rows, (x) => x[key])).map(([k, v]) => [
          k,
          v.length,
        ]),
      ),
    );
  console.log(
    rows
      .filter((r) => r.source === "Revisar")
      .slice(0, 22)
      .map((r) => [r.id, r.tag, r.owner]),
  );
}
