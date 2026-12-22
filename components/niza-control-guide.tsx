import { useEffect, useState } from "react";
import {
  describeTarget, namedTargets,
  normalizeTarget as normalize,
  targetList,
  shownNumber,
  observeTargets,
  sameTarget,
} from "../lib/niza-targets";
import { pointAt } from "../lib/live-ui";
const guideTargets = () => targetList({ includeDisabled: true, includeResults: false });
function list() {
  const all = guideTargets().map(describeTarget);
  const commands = new Map(namedTargets(all.filter(t => !t.disabled)).map(({ item, command }) => [item.el, command]));
  return all.map(t => ({ ...t, command: commands.get(t.el) }));
}
export function NizaControlGuide() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    return observeTargets(() => setItems(list()));
  }, [open]);
  const [items, setItems] = useState<ReturnType<typeof list>>([]);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  function refresh() {
    setItems(list());
    setMessage("");
  }
  const matches = items.filter((x) =>
    normalize(
      [
        x.name, x.command,
        x.kind,
        x.context,
        String(shownNumber(x.el) ?? ""),
        x.el instanceof HTMLSelectElement
          ? Array.from(x.el.options)
              .map((o) => o.label)
              .join(" ")
          : "",
      ].join(" "),
    ).includes(normalize(query)),
  );
  return (
    <details
      style={{ width: "100%", minWidth: 0 }}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) refresh();
        else {
          setItems([]);
          setQuery("");
        }
      }}
    >
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>
        Señalar botones y campos
      </summary>
      <p>
        Elige un destino para resaltarlo sin pulsar. Por voz, di «Niza, muestra
        los números» y luego «Niza, señala el número tres». Los números grises
        solo permiten señalar. Para señalar una fila, di «Niza, señala el botón
        resultado de guía» seguido del nombre.
      </p>
      <input
        type="search"
        aria-label="Buscar control"
        placeholder="Buscar por nombre o sección"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{
          width: "100%",
          padding: 5,
          border: "1px solid #9689ac",
          borderRadius: 6,
        }}
      />
      <div>
        {matches.length} de {items.length} ·{" "}
        <button type="button" onClick={refresh}>
          Actualizar lista
        </button>
      </div>
      <div role="status">{message}</div>
      <div
        data-niza-results=""
        style={{ maxHeight: "30vh", overflowY: "auto" }}
      >
        {matches.map(
          ({ el, index, name, kind, context, disabled, reserved, command }) => (
            <button
              key={index}
              data-niza-guide-result={name || kind}
              type="button"
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                overflowWrap: "anywhere",
                padding: "6px 2px",
                borderBottom: "1px solid #ded9e7",
              }}
              onClick={(e) => {
                if (!sameTarget(items[index], guideTargets())) {
                  refresh();
                  setMessage("Cambió la vista. Elige de nuevo.");
                  return;
                }
                const guide = e.currentTarget.closest("details")!;
                if (!guide.contains(el)) guide.open = false;
                pointAt(el);
              }}
            >
              <strong>
                {shownNumber(el) ? "Destino " + shownNumber(el) + " · " : ""}
                {name || kind}
              </strong>{" "}
              · {kind}
              {disabled
                ? " · deshabilitado"
                : reserved
                  ? " · solo señalar"
                  : ""}
              {context && <div>{context}</div>}
              {command && <div>«Niza, {command}»</div>}
            </button>
          ),
        )}
      </div>
    </details>
  );
}
