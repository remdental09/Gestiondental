/**
 * Post-it 3D de «Recordatorios» en Inicio: WebGL2 escrito a mano, sin librerías (~5 KB), que corre solo unos 3 segundos.
 * Malla de papel que se flexiona y se enrolla en una esquina, iluminación sobre la superficie curva, sombra suave que se
 * afila al acercarse y motas de polvo. Se carga de forma diferida (import dinámico) solo en Inicio; si el equipo no tiene
 * WebGL2, el componente deja la versión CSS.
 */
export const PW = 176, DUR = 3.3, FOCAL = 900, WALL = -2;
/** Alto máximo del papel (px); si no caben todos los recordatorios, el resto va en «y N más…» y al tocarlo se abre la lista. */
export const MAX_HEIGHT = 300;

export type PostItRow = { lines: string[]; meta: string[] };
export type PostItContent = { title: string; rows: PostItRow[]; more: number; height: number };
export type PostItItem = { text: string; meta: string };
import type { PostItPalette } from "./postit-display";
export type PostItOptions = { content: PostItContent; animate: boolean; reduceMotion: boolean; rightPad: number; topPad: number; palette?: PostItPalette; scale?: number; durationMs?: number; delayMs?: number; texture?: HTMLCanvasElement; finalAngle?: number; onSettled?: (canvas: HTMLCanvasElement) => void };

// ---------- Trayectoria (Catmull-Rom entre fotogramas clave) ----------
// [t, x, y, z, rx, ry, rz, flexión k, dirección de flexión, tamaño del enrollado]
export const KEYS: number[][] = [
  [0, 300, 380, 140, .9, -1.4, 1.0, .010, .3, 90], [.22, -70, 250, 90, -.4, .9, -.6, -.008, 1.0, 78],
  [.44, 60, 140, 55, .35, -.7, .45, .009, .2, 60], [.64, -26, 58, 30, -.17, .42, -.25, -.006, .8, 44],
  [.82, 10, 12, 10, .07, -.16, .12, .003, .4, 30], [.91, 0, -3, 3, -.04, 0, .04, 0, 0, 24], [1, 0, 0, 0, 0, 0, -.052, 0, 0, 22]];
export function sampleKeys(u: number): number[] {
  u = Math.min(Math.max(u, 0), 1); let i = 0; while (i < KEYS.length - 2 && u > KEYS[i + 1][0]) i++;
  const k0 = KEYS[Math.max(i - 1, 0)], k1 = KEYS[i], k2 = KEYS[i + 1], k3 = KEYS[Math.min(i + 2, KEYS.length - 1)];
  const f = (u - k1[0]) / (k2[0] - k1[0]), f2 = f * f, f3 = f2 * f, out: number[] = [];
  for (let n = 1; n < k1.length; n++) out.push(.5 * ((2 * k1[n]) + (-k0[n] + k2[n]) * f + (2 * k0[n] - 5 * k1[n] + 4 * k2[n] - k3[n]) * f2 + (-k0[n] + 3 * k1[n] - 3 * k2[n] + k3[n]) * f3));
  return out;
}
const mul = (A: number[], B: number[]) => { const R = new Array(9).fill(0); for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) R[c * 3 + r] += A[k * 3 + r] * B[c * 3 + k]; return R; };
const Rx = (a: number) => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)];
const Ry = (a: number) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
const Rz = (a: number) => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];

/** Parte `text` en a lo más `maxLines` líneas que caben en `maxWidth` (medido con `measure`), con «…» si sobra. */
export function wrapText(text: string, maxWidth: number, maxLines: number, measure: (value: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean), lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (measure(test) <= maxWidth || !line) { line = test; continue; }
    lines.push(line); line = words[i];
    if (lines.length === maxLines - 1) { line = words.slice(i).join(" "); break; }
  }
  lines.push(line);
  let last = lines[lines.length - 1];
  if (measure(last) > maxWidth) { while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1); lines[lines.length - 1] = `${last.trimEnd()}…`; }
  return lines.slice(0, maxLines);
}

/** Geometría de una fila: baselines del texto, de la línea de paciente/fecha, y dónde empieza la siguiente. */
const rowHeight = (row: PostItRow) => (row.lines.length - 1) * 15 + 14 + (row.meta.length - 1) * 13 + 7 + 10;
const FIRST_BASELINE = 44;
const heightFor = (y: number, more: number) => Math.ceil(y + (more > 0 ? 18 : 0) + 22);

/**
 * Reparte los recordatorios en el papel: mensaje completo con saltos de línea (sin recortar), paciente y fecha;
 * el alto se ajusta al contenido hasta MAX_HEIGHT y lo que no cabe queda en «y N más…».
 */
export function layoutPostIt(title: string, items: PostItItem[], measure: { body: (value: string) => number; meta: (value: string) => number }): PostItContent {
  const rows: PostItRow[] = []; let y = FIRST_BASELINE;
  for (let i = 0; i < items.length; i++) {
    const row: PostItRow = { lines: wrapText(items[i].text, PW - 24, 10, measure.body), meta: wrapText(items[i].meta, PW - 24, 2, measure.meta) };
    const next = y + rowHeight(row), remaining = items.length - (i + 1);
    if (rows.length > 0 && heightFor(next, remaining) > MAX_HEIGHT) break;
    rows.push(row); y = next;
  }
  const more = items.length - rows.length;
  return { title, rows, more, height: Math.min(heightFor(y, more), MAX_HEIGHT) };
}

/** Mide con el canvas 2D del navegador (mismas fuentes que se dibujan en el papel). */
export function measurePostIt(title: string, items: PostItItem[]): PostItContent {
  const g = document.createElement("canvas").getContext("2d")!;
  const hand = '"Bradley Hand","Segoe Print","Comic Sans MS",cursive';
  return layoutPostIt(title, items, {
    body: value => { g.font = `600 13px ${hand}`; return g.measureText(value).width; },
    meta: value => { g.font = "11px system-ui,sans-serif"; return g.measureText(value).width; },
  });
}

function paperTexture(content: PostItContent, palette?: PostItPalette): HTMLCanvasElement {
  const PH = content.height;
  const s = 2, c = document.createElement("canvas"); c.width = PW * s; c.height = PH * s;
  const g = c.getContext("2d")!; g.scale(s, s);
  const grad = g.createLinearGradient(0, 0, PW * .3, PH); grad.addColorStop(0, palette?.light ?? "#fff3a0"); grad.addColorStop(1, palette?.dark ?? "#ffe45a");
  g.fillStyle = grad; g.fillRect(0, 0, PW, PH);
  for (let i = 0; i < 2600 * PH / 176; i++) { g.fillStyle = `rgba(${150 + Math.random() * 40},${110 + Math.random() * 40},0,${Math.random() * .06})`; g.fillRect(Math.random() * PW, Math.random() * PH, 1 + Math.random(), 1); }
  const adh = g.createLinearGradient(0, 0, 0, 14); adh.addColorStop(0, "rgba(190,150,0,.28)"); adh.addColorStop(1, "rgba(190,150,0,0)");
  g.fillStyle = adh; g.fillRect(0, 0, PW, 14);
  g.fillStyle = palette?.accent ?? "#7a5f00"; g.font = "bold 10px system-ui,sans-serif"; g.fillText(content.title.toUpperCase(), 12, 24);
  const hand = '"Bradley Hand","Segoe Print","Comic Sans MS",cursive';
  let y = FIRST_BASELINE;
  for (const row of content.rows) {
    g.fillStyle = palette?.ink ?? "#4a3b00"; g.font = `600 13px ${hand}`;
    row.lines.forEach((line, n) => g.fillText(line, 12, y + n * 15));
    const metaY = y + (row.lines.length - 1) * 15 + 14;
    g.fillStyle = palette?.accent ?? "#7a5f00"; g.font = "11px system-ui,sans-serif";
    row.meta.forEach((line, n) => g.fillText(line, 12, metaY + n * 13));
    const lineY = metaY + (row.meta.length - 1) * 13 + 7;
    g.strokeStyle = "rgba(120,90,0,.3)"; g.setLineDash([3, 2]); g.beginPath(); g.moveTo(10, lineY); g.lineTo(PW - 10, lineY); g.stroke(); y += rowHeight(row);
  }
  if (content.more > 0) { g.fillStyle = palette?.accent ?? "#7a5f00"; g.font = "11px system-ui,sans-serif"; g.fillText(`y ${content.more} más…`, 12, y + 2); }
  return c;
}

/**
 * Reproduce el texto del botón real (fuente, líneas, altura y color) en la textura.
 * La copia de medición es invisible, sin transformación ni efecto sobre el layout.
 */
export function makeCardTexture(note: HTMLElement, palette: PostItPalette): { texture: HTMLCanvasElement; content: PostItContent } {
  const width = note.offsetWidth, height = note.offsetHeight;
  if (!width || !height) throw new Error("Papel sin dimensiones");
  const clone = note.cloneNode(true) as HTMLElement;
  clone.setAttribute("aria-hidden", "true");
  clone.setAttribute("inert", "");
  Object.assign(clone.style, { position: "absolute", left: "0", top: "0", width: `${width}px`, height: `${height}px`, visibility: "hidden", transform: "none", animation: "none", pointerEvents: "none" });
  note.closest(".postit-card")!.appendChild(clone);
  try {
    const texture = document.createElement("canvas");
    texture.width = width * 2; texture.height = height * 2;
    const g = texture.getContext("2d");
    if (!g) throw new Error("Textura no disponible");
    g.scale(2, 2);
    const grad = g.createLinearGradient(0, 0, width * .3, height);
    grad.addColorStop(0, palette.light); grad.addColorStop(1, palette.dark);
    g.fillStyle = grad; g.fillRect(0, 0, width, height);
    // Grano discreto y adhesivo integrado en la misma textura 3D.
    g.fillStyle = "rgba(0,0,0,.035)";
    for (let y = 1; y < height; y += 4) for (let x = 1; x < width; x += 4) g.fillRect(x, y, 1, 1);
    g.fillStyle = "rgba(255,255,255,.40)"; g.fillRect(width * .28, 0, width * .44, 8);
    const origin = clone.getBoundingClientRect();
    for (const selector of [".postit-card-label", ".postit-card-preview", ".postit-card-meta"]) {
      const el = clone.querySelector<HTMLElement>(selector);
      if (!el) continue;
      const node = el.firstChild;
      if (!node || node.nodeType !== Node.TEXT_NODE) continue;
      const style = getComputedStyle(el);
      g.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      g.fillStyle = style.color;
      g.textBaseline = "middle";
      const range = document.createRange();
      const lines: { text: string; left: number; top: number; height: number }[] = [];
      let offset = 0;
      for (const char of Array.from(node.textContent ?? "")) {
        range.setStart(node, offset); offset += char.length; range.setEnd(node, offset);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const last = lines[lines.length - 1];
        const top = rect.top - origin.top;
        if (last && Math.abs(last.top - top) < 1) last.text += char;
        else lines.push({ text: char, left: rect.left - origin.left, top, height: rect.height });
      }
      const bounds = el.getBoundingClientRect();
      g.save(); g.beginPath(); g.rect(bounds.left - origin.left, bounds.top - origin.top, bounds.width, bounds.height); g.clip();
      for (const line of lines) g.fillText(style.textTransform === "uppercase" ? line.text.toUpperCase() : line.text, line.left, line.top + line.height / 2);
      g.restore();
    }
    return { texture, content: { title: "", rows: [], more: 0, height: height * PW / width } };
  } finally { clone.remove(); }
}

const DPR_PLACEHOLDER = "__DPR__";
function shaderSources(PH: number) {
const DEFORM = `
uniform mat3 uR; uniform vec3 uT; uniform vec2 uBend; uniform vec2 uCurl; uniform vec2 uRes;
const vec2 D = vec2(0.70710678, -0.70710678);
const float S0 = ${((PW / 2 + PH / 2) * 0.70710678).toFixed(4)};
vec3 deform(vec2 p) {
  vec3 q = vec3(p, 0.0);
  float c = uCurl.x;
  float a = dot(p, D) - (S0 - c);
  if (a > 0.0 && c > 0.0) {
    float r = c / 2.4; float ph = a / r;
    q.xy = p - D * a + D * (r * sin(ph)); q.z = r * (1.0 - cos(ph));
  }
  float k = uBend.x;
  if (abs(k) > 1e-5) {
    vec2 dir = vec2(cos(uBend.y), sin(uBend.y)); vec2 perp = vec2(-dir.y, dir.x);
    float u = dot(q.xy, dir), v = dot(q.xy, perp); float ph = u * k;
    q.z += (1.0 - cos(ph)) / k; u = sin(ph) / k; q.xy = dir * u + perp * v;
  }
  return uR * q + uT;
}
vec4 project(vec3 w) {
  float persp = ${FOCAL.toFixed(1)} / (${FOCAL.toFixed(1)} - w.z);
  return vec4(w.x * persp / (uRes.x * .5), w.y * persp / (uRes.y * .5), -w.z / 1000.0, 1.0);
}`;
const VS_PAPER = `#version 300 es
precision highp float; in vec2 aP; out vec2 vUv; out vec3 vN;
${DEFORM}
void main() {
  vec3 w = deform(aP);
  vec3 wx = deform(aP + vec2(1.5, 0.0)), wy = deform(aP + vec2(0.0, 1.5));
  vN = normalize(cross(wx - w, wy - w));
  vUv = vec2(aP.x / ${PW.toFixed(1)} + .5, .5 - aP.y / ${PH.toFixed(1)});
  gl_Position = project(w);
}`;
const FS_PAPER = `#version 300 es
precision highp float; in vec2 vUv; in vec3 vN; uniform sampler2D uTex; out vec4 o;
void main() {
  vec3 n = normalize(vN); bool back = n.z < 0.0; if (back) n = -n;
  vec3 base = back ? texture(uTex, vec2(.98, .94)).rgb * .94 : texture(uTex, vUv).rgb;
  vec3 L = normalize(vec3(-.45, .62, .65)); vec3 V = vec3(0.,0.,1.); vec3 H = normalize(L + V);
  float lam = dot(n, L);
  float shade = .60 + .52 * max(lam, 0.0) - .08 * max(-lam, 0.0);
  float spec = pow(max(dot(n, H), 0.0), 40.0) * .22;
  float rim = pow(1.0 - max(n.z, 0.0), 2.0) * .10; // borde que gira, un poco más oscuro
  o = vec4(base * (shade - rim) + spec, 1.0);
}`;
const VS_SHADOW = `#version 300 es
precision highp float; in vec2 aP; uniform vec2 uJ; out float vA;
${DEFORM}
void main() {
  vec3 w = deform(aP); float h = max(w.z - ${WALL.toFixed(1)}, 0.0);
  vec2 s = w.xy + vec2(.55, -.85) * h * .9 + uJ * (1.5 + .20 * h);
  vA = 1.0 / (1.0 + h / 240.0);
  gl_Position = project(vec3(s, ${WALL.toFixed(1)}));
}`;
const FS_SHADOW = `#version 300 es
precision highp float; in float vA; uniform float uA; out vec4 o;
void main() { float a = uA * vA; o = vec4(.16, .10, 0.0, 1.0) * a; }`;
const VS_DUST = `#version 300 es
precision highp float; in vec3 aS; uniform float uT; uniform vec2 uRes; uniform float uEnv; out float vA;
void main() {
  float id = aS.z; vec2 p = vec2(aS.x, aS.y) * uRes;
  p += vec2(sin(uT * .9 + id * 6.0) * 14.0, -uT * 14.0 * (.5 + fract(id * 3.7)) + cos(uT * .7 + id * 9.0) * 9.0);
  gl_Position = vec4((p.x / uRes.x) * 2.0 - 1.0, 1.0 - (p.y / uRes.y) * 2.0, 0.0, 1.0);
  gl_PointSize = (1.6 + 2.6 * fract(id * 7.3)) * ${DPR_PLACEHOLDER};
  vA = uEnv * (.35 + .5 * fract(id * 5.1));
}`;
const FS_DUST = `#version 300 es
precision highp float; in float vA; out vec4 o;
void main() { float d = length(gl_PointCoord - .5) * 2.0; float a = smoothstep(1.0, .0, d) * vA; o = vec4(1., .96, .72, 1.) * a; }`;


return { VS_PAPER, FS_PAPER, VS_SHADOW, FS_SHADOW, VS_DUST, FS_DUST };
}

/** Arranca el post-it en `canvas`. Devuelve null si el equipo no tiene WebGL2 (entonces queda la versión CSS). */
export function startPostIt(canvas: HTMLCanvasElement, options: PostItOptions): { stop: () => void } | null {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return null;
  const dprNow = Math.min(window.devicePixelRatio || 1, 2);
  const PH = options.content.height;
  try {
    const { VS_PAPER, FS_PAPER, VS_SHADOW, FS_SHADOW, VS_DUST, FS_DUST } = shaderSources(PH);
    const program = (vs: string, fs: string) => {
      const mk = (type: number, source: string) => { const sh = gl.createShader(type)!; gl.shaderSource(sh, source); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader"); return sh; };
      const p = gl.createProgram()!; gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "programa"); return p;
    };
    const pPaper = program(VS_PAPER, FS_PAPER), pShadow = program(VS_SHADOW, FS_SHADOW), pDust = program(VS_DUST.replace(DPR_PLACEHOLDER, dprNow.toFixed(1)), FS_DUST);
    const NX = 40, NY = Math.max(24, Math.min(80, Math.round(PH / 4))), verts: number[] = [], idx: number[] = [];
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) verts.push((i / NX - .5) * PW, (.5 - j / NY) * PH);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    const dust: number[] = []; for (let i = 0; i < 26; i++) dust.push(Math.random(), Math.random(), i + Math.random());
    const dbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, dbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dust), gl.STATIC_DRAW);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, options.texture ?? paperTexture(options.content, options.palette));
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const loc = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);

    let W = 0, H = 0, raf = 0, dead = false;
    const scale = options.scale ?? 1;
    const duration = (options.durationMs ?? DUR * 1000) / 1000;
    const resize = () => { W = canvas.clientWidth / scale; H = canvas.clientHeight / scale; canvas.width = Math.round(canvas.clientWidth * dprNow); canvas.height = Math.round(canvas.clientHeight * dprNow); };
    // Centro final del papel (origen al centro del canvas, Y hacia arriba).
    const finalCenter = () => [W - options.rightPad - PW / 2 - W / 2, -((options.topPad + PH / 2) - H / 2)];
    const render = (t: number) => {
      const raw = options.animate && !options.reduceMotion ? Math.min(1, t / DUR) : 1;
      const tail = Math.max(0, (raw - .8) / .2);
      const u = raw <= .8 ? raw : .8 + .2 * (1 - (1 - tail) ** 2);
      const s = sampleKeys(u), fin = finalCenter();
      // La inclinación definitiva pertenece a la trayectoria 3D, no a una transformación CSS posterior.
      const settle = Math.max(0, Math.min(1, (u - .76) / .24));
      const ease = settle * settle * (3 - 2 * settle);
      const angle = s[5] + ((options.finalAngle ?? -.052) + .052) * ease;
      const R = mul(Rz(angle), mul(Rx(s[3]), Ry(s[4])));
      const T = [fin[0] + s[0], fin[1] + s[1], s[2]];
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const common = (p: WebGLProgram) => {
        gl.useProgram(p);
        gl.uniformMatrix3fv(loc(p, "uR"), false, R); gl.uniform3fv(loc(p, "uT"), T);
        gl.uniform2f(loc(p, "uBend"), s[6], s[7]); gl.uniform2f(loc(p, "uCurl"), s[8], 0); gl.uniform2f(loc(p, "uRes"), W, H);
        const a = gl.getAttribLocation(p, "aP"); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      };
      gl.disable(gl.DEPTH_TEST); common(pShadow); gl.uniform1f(loc(pShadow, "uA"), .021);
      for (let n = 0; n < 24; n++) { const a = n * 2.39996, r = Math.sqrt((n + .5) / 24); gl.uniform2f(loc(pShadow, "uJ"), Math.cos(a) * r, Math.sin(a) * r); gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0); }
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); common(pPaper);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc(pPaper, "uTex"), 0);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      const env = options.animate && !options.reduceMotion ? Math.sin(Math.min(Math.max(u * 1.1, 0), 1) * Math.PI) : 0;
      if (env > .01) {
        gl.disable(gl.DEPTH_TEST); gl.useProgram(pDust);
        gl.uniform1f(loc(pDust, "uT"), t); gl.uniform1f(loc(pDust, "uEnv"), env); gl.uniform2f(loc(pDust, "uRes"), W, H);
        const a = gl.getAttribLocation(pDust, "aS"); gl.bindBuffer(gl.ARRAY_BUFFER, dbo); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, dust.length / 3);
      }
    };
    resize();
    let lastT = options.animate ? 0 : DUR;
    const onResize = () => { resize(); render(lastT); };
    window.addEventListener("resize", onResize);
    if (!options.animate || options.reduceMotion) { raf = requestAnimationFrame(() => { if (!dead) { render(DUR); options.onSettled?.(canvas); } }); }
    else {
      const t0 = performance.now() + (options.delayMs ?? 300);
      const tick = (now: number) => { if (dead) return; const t = Math.max(0, (now - t0) / 1000); lastT = Math.min(t / duration * DUR, DUR); render(lastT); if (t < duration) raf = requestAnimationFrame(tick); else options.onSettled?.(canvas); };
      raf = requestAnimationFrame(tick);
    }
    return { stop: () => { dead = true; cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); gl.getExtension("WEBGL_lose_context")?.loseContext(); } };
  } catch {
    return null;
  }
}
