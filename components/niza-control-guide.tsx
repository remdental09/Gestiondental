import { useState } from "react";
import { screenControls, elementLabel, kindOf } from "../lib/live-computer";
import { contextLabel, pointAt } from "../lib/live-ui";

const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
function list() {
  return screenControls().map((el, index) => ({
    el,
    index,
    name: elementLabel(el),
    kind: kindOf(el),
    context: contextLabel(el),
    disabled: !!el.closest(":disabled,[aria-disabled=true]"),
  }));
}

export function NizaControlGuide() {
  const [items, setItems] = useState<ReturnType<typeof list>>([]);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  function refresh() {
    setItems(list());
    setMessage("");
  }
  const matches = items.filter((x) =>
    normalize([x.name, x.kind, x.context].join(" ")).includes(normalize(query)),
  );
  return (
    <details
      style={{ width: "100%", minWidth: 0 }}
      onToggle={(e) => {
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
        los números» y luego «Niza, señala el número tres».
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
      <div style={{ maxHeight: "30vh", overflowY: "auto" }}>
        {matches.map(({ el, index, name, kind, context, disabled }) => (
          <button
            key={index}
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
              if (
                !screenControls().includes(el) ||
                elementLabel(el) !== name ||
                contextLabel(el) !== context
              ) {
                refresh();
                setMessage("Cambió la vista. Elige de nuevo.");
                return;
              }
              e.currentTarget.closest("details")!.open = false;
              pointAt(el);
            }}
          >
            <strong>{name || "Sin etiqueta"}</strong> · {kind}
            {disabled ? " · deshabilitado" : ""}
            {context && <div>{context}</div>}
          </button>
        ))}
      </div>
    </details>
  );
}
