/**
 * Botón «Detener» siempre a la vista mientras Niza actúa (22-dic-2026): vivía dentro del panel de Niza, así que lo tapaba
 * cualquier ventana y no existía con la pantalla del micrófono. Va en una capa propia, por encima de todo, y tocarlo no
 * cierra la ventana abierta: esas ventanas se cierran al ver un toque fuera de ellas, y este no les llega.
 */
let layer: HTMLDivElement | null = null;

function ensureLayer(): HTMLDivElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement("div");
  // El prefijo gpt-live marca lo propio de Niza: no lo lee, no lo pulsa y su aparición no cuenta como cambio de pantalla.
  layer.setAttribute("data-testid", "gpt-live-stop");
  // Con aria-live, una ventana abierta no lo esconde a los lectores de pantalla.
  layer.setAttribute("aria-live", "off");
  layer.className = "niza-stop-layer";
  document.body.appendChild(layer);
  return layer;
}

/** Muestra el botón y devuelve cómo quitarlo. */
export function showStopButton(onStop: () => void): () => void {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("data-testid", "niza-stop");
  button.setAttribute("aria-label", "Detener a Niza");
  button.textContent = "Detener";
  // Sin mover el foco: el cursor sigue en la caja donde estaba.
  for (const type of ["pointerdown", "mousedown"]) button.addEventListener(type, event => { event.preventDefault(); event.stopPropagation(); });
  button.addEventListener("touchstart", event => event.stopPropagation(), { passive: true });
  button.addEventListener("click", event => { event.stopPropagation(); onStop(); });
  ensureLayer().appendChild(button);
  return () => button.remove();
}
