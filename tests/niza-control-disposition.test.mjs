import { test } from "node:test";
import assert from "node:assert/strict";
import audit from "../scripts/niza-control-disposition.cjs";

const page = "app/page.tsx";
const id = (line) => page + ":" + line + ":1";
const trigger = { id: id(2), owner: "Panel", type: "Botón" };
const proof = { view: "Inicio", number: 4, command: "señala el botón subir" };
const setup = (code, row, opts = {}) => {
  const reports = audit.review({
    files: [page],
    read: () => code,
    rows: [row, trigger],
    group: new Set([row.id]),
    observations: [],
    positive: new Map([[trigger.id, proof]]),
    failed: new Set(),
    ...opts,
  });
  return reports.get(row.id);
};

test("un archivo oculto necesita un botón probado que use la misma referencia", () => {
  const code = `const panel=<><span/>
<button onClick={()=>picker.current?.click()}>Subir</button>
<input type="file" ref={picker} className="hidden"/>
</>`;
  const row = { id: id(3), owner: "Panel", filePresentation: "hidden" };
  assert.equal(setup(code, row).links[0].proof, proof);
  assert.equal(
    setup(code.replace("picker.current", "otro.current"), row),
    undefined,
  );
  assert.equal(setup(code, row, { positive: new Map() }), undefined);
  assert.equal(setup(code, row, { failed: new Set([trigger.id]) }), undefined);
  assert.equal(
    setup(code, row, { observations: [{ id: row.id, state: "Reservado" }] }),
    undefined,
  );
});
test("un fondo necesita un cierre con el mismo manejador dentro de esa vista", () => {
  const code = `const panel=<>
<button onClick={volver}>Cancelar</button>
<button onClick={volver} className="absolute inset-0"/>
</>`;
  const row = { id: id(3), owner: "Panel" };
  const data = {
    observations: [{ id: row.id, state: "Tras diálogo", view: "Inicio" }],
  };
  assert.equal(setup(code, row, data).links[0].proof, proof);
  assert.equal(setup(code.replace("volver", "guardar"), row, data), undefined);
  assert.equal(
    setup(code, row, {
      ...data,
      positive: new Map([[trigger.id, { ...proof, view: "Otra" }]]),
    }),
    undefined,
  );
  assert.equal(
    setup(code, row, {
      observations: [...data.observations, { id: row.id, state: "Sin nombre" }],
    }),
    undefined,
  );
});
test("el uso indirecto o con alias de una plantilla reabre la revisión", () => {
  const file = "components/ui/action.tsx";
  const row = { id: file + ":1:1", owner: "Action" };
  const module = "components/ui/menu.tsx";
  const inspect = (source) =>
    setup("", row, {
      files: [page, module, file],
      read: (f) =>
        f === page
          ? source
          : f === module
            ? 'import {Action as Item} from "./action";export function Menu(){return <Item/>}'
            : "export function Action(){return <button/>}",
    });
  assert.equal(inspect("export const App=()=> <div/>").links.length, 0);
  assert.equal(
    inspect(
      'import {Menu} from "@/components/ui/menu";export const App=()=> <Menu/>',
    ),
    undefined,
  );
  assert.equal(
    inspect('import {Action as Guardar} from "@/components/ui/action"'),
    undefined,
  );
});
test("un indicador habilitado, con una incidencia o sin observaciones no se puede descartar", () => {
  const row = { id: id(1), owner: "ToothDictation", props: { disabled: true } };
  const data = { observations: [{ id: row.id, state: "Deshabilitado" }] };
  assert.equal(setup("", row, data).links.length, 0);
  assert.equal(setup("", row), undefined);
  assert.equal(
    setup("", row, { ...data, failed: new Set([row.id]) }),
    undefined,
  );
  assert.equal(setup("", { ...row, props: {} }, data), undefined);
});
