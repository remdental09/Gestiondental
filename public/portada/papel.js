/* Portada de speakdent.cl, tarjetas de herramientas: del papel a lo digital.
   - «cubos» (certificados): un escáner recorre la foto y el papel se deshace en cubos con sus colores.
   - «arrugar» (recetas): la hoja se arruga en una bola, se descarta y aparece la receta en el teléfono.
   - «llenar» (presupuestos): las filas se completan, la hoja se endereza y queda como PDF.
   - «avisar» (agenda): suena el aviso, se marca el día y llega «Cita confirmada».
   Con el dedo siguen el desplazamiento; con ratón o panel táctil de computador se reproducen solas, a ritmo
   continuo, al aparecer la tarjeta (la rueda avanza a saltos). En ambos sentidos, sin detener la página
   y respetando «reducir movimiento».
   Sin librerías (Canvas 2D, WebGL2 y SVG). Decorativo: no lee ni envía datos; los documentos son ejemplos. */
(function () {
  "use strict";
  var cards = [].slice.call(document.querySelectorAll("[data-papel]"));
  if (!cards.length) return;
  /* Con «reducir movimiento» cada tarjeta muestra directamente su resultado, sin animar. */
  var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ramp(a, b, v) { var t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }

  /* ---------- Certificado: escáner y cubos ---------- */
  function cubes(card) {
    var figure = card.querySelector("figure");
    var img = figure.querySelector("img");
    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return null;
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "papel-canvas";
    var photo = document.createElement("canvas"), sample = document.createElement("canvas");
    var cells = [], side = 4, fig = { x: 0, y: 0, w: 0, h: 0 }, size = { w: 0, h: 0, dpr: 1 }, shown = 0;
    /* Azar repetible: los cubos hacen el mismo camino al subir y al bajar. */
    function noise(i, k) { var v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }

    function measure() {
      var c = card.getBoundingClientRect(), f = figure.getBoundingClientRect();
      size.w = card.clientWidth; size.h = card.clientHeight; size.dpr = Math.min(window.devicePixelRatio || 1, 2);
      fig = { x: f.left - c.left - card.clientLeft, y: f.top - c.top - card.clientTop, w: Math.round(f.width), h: Math.round(f.height) };
      if (!fig.w || !fig.h) return;
      canvas.width = Math.round(size.w * size.dpr); canvas.height = Math.round(size.h * size.dpr);
      photo.width = sample.width = Math.round(fig.w * size.dpr); photo.height = sample.height = Math.round(fig.h * size.dpr);
      var p = photo.getContext("2d"), reader = sample.getContext("2d", { willReadFrequently: true });
      var scale = Math.max(photo.width / img.naturalWidth, photo.height / img.naturalHeight);
      var sw = photo.width / scale, sh = photo.height / scale;
      p.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, photo.width, photo.height);
      /* Los colores se leen de una copia: así la foto que se dibuja en cada cuadro queda en la tarjeta gráfica. */
      reader.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, photo.width, photo.height);
      var pixels = reader.getImageData(0, 0, photo.width, photo.height).data;
      side = fig.w < 180 ? 4 : 5;
      var cols = Math.ceil(fig.w / side), rows = Math.ceil(fig.h / side), i = 0;
      cells = [];
      for (var row = 0; row < rows; row++) {
        for (var col = 0; col < cols; col++, i++) {
          var x = col * side, y = row * side, w = Math.min(side, fig.w - x), h = Math.min(side, fig.h - y);
          var at = (Math.min(photo.height - 1, Math.round((y + h / 2) * size.dpr)) * photo.width
            + Math.min(photo.width - 1, Math.round((x + w / 2) * size.dpr))) * 4;
          cells.push({ x: x, y: y, w: w, h: h, top: shade(pixels, at, 1.16), edge: shade(pixels, at, .66), face: shade(pixels, at, 1),
            start: .11 + (y / fig.h) * .50 + noise(i, 1) * .11,
            dx: 18 + noise(i, 2) * 96, dy: -(6 + noise(i, 3) * 78), spin: (noise(i, 4) - .5) * 2.2 });
        }
      }
      draw(shown);
    }

    function shade(px, at, k) { return "rgb(" + Math.min(255, px[at] * k | 0) + "," + Math.min(255, px[at + 1] * k | 0) + "," + Math.min(255, px[at + 2] * k | 0) + ")"; }

    function draw(p) {
      shown = p;
      if (!cells.length) return;
      var d = size.dpr, scan = ramp(.05, .62, p), line = scan * fig.h, flying = [];
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      /* De esta altura hacia abajo ningún cubo ha partido: la foto va en un solo trazo. */
      var whole = Math.min(fig.h, Math.max(0, Math.ceil((p - .11) / .50 * fig.h / side) * side));
      if (whole < fig.h) ctx.drawImage(photo, 0, whole * d, photo.width, photo.height - whole * d, fig.x, fig.y + whole, fig.w, fig.h - whole);
      /* Los cubos quietos y contiguos de una fila se dibujan juntos, en un solo trazo. */
      var rx = 0, ry = 0, rw = 0, rh = 0;
      function rest() { if (rw) ctx.drawImage(photo, rx * d, ry * d, rw * d, rh * d, fig.x + rx, fig.y + ry, rw + .4, rh + .4); rw = 0; }
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i], t = clamp((p - c.start) / .22);
        if (t >= 1) continue;
        if (t > 0) flying.push([c, t]);
        else if (c.y < whole) {
          if (rw && ry === c.y && rx + rw === c.x) rw += c.w;
          else { rest(); rx = c.x; ry = c.y; rw = c.w; rh = c.h; }
        }
      }
      rest();
      /* Cuadrícula violeta sobre lo ya escaneado que aún no se desprende. */
      if (p > .05 && line > whole) {
        ctx.beginPath();
        for (var gy = whole; gy <= line; gy += side) { ctx.moveTo(fig.x, fig.y + gy + .5); ctx.lineTo(fig.x + fig.w, fig.y + gy + .5); }
        for (var gx = 0; gx <= fig.w; gx += side) { ctx.moveTo(fig.x + gx + .5, fig.y + whole); ctx.lineTo(fig.x + gx + .5, fig.y + line); }
        ctx.strokeStyle = "rgba(122,95,158,.38)"; ctx.lineWidth = .5; ctx.stroke();
      }
      for (var j = 0; j < flying.length; j++) {
        var q = flying[j][0], u = flying[j][1], e = u * u * (3 - 2 * u);
        var px = fig.x + q.x + q.dx * e, py = fig.y + q.y + q.dy * e, z = q.w * (1 - .4 * e), depth = z * .45 * Math.min(1, u * 5);
        var alpha = 1 - ramp(.45, 1, u);
        /* Fuera de la foto se apagan pronto: el texto de la tarjeta debe seguir legible. */
        if (px > fig.x + fig.w) alpha *= .5 * (1 - clamp((px - fig.x - fig.w) / 56));
        if (alpha < .03) continue;
        var cos = Math.cos(q.spin * e) * d, sin = Math.sin(q.spin * e) * d;
        ctx.globalAlpha = alpha;
        ctx.setTransform(cos, sin, -sin, cos, (px + z / 2) * d, (py + z / 2) * d);
        var o = -z / 2;
        ctx.fillStyle = q.top; ctx.beginPath(); ctx.moveTo(o, o); ctx.lineTo(o + depth, o - depth); ctx.lineTo(o + z + depth, o - depth); ctx.lineTo(o + z, o); ctx.fill();
        ctx.fillStyle = q.edge; ctx.beginPath(); ctx.moveTo(o + z, o); ctx.lineTo(o + z + depth, o - depth); ctx.lineTo(o + z + depth, o + z - depth); ctx.lineTo(o + z, o + z); ctx.fill();
        ctx.fillStyle = q.face; ctx.fillRect(o, o, z, z);
      }
      ctx.globalAlpha = 1; ctx.setTransform(d, 0, 0, d, 0, 0);
      var beam = ramp(.03, .08, p) * (1 - ramp(.60, .68, p));
      if (beam > 0) {
        var y = fig.y + Math.max(1, line);
        ctx.save(); ctx.beginPath(); ctx.rect(fig.x, fig.y, fig.w, fig.h); ctx.clip(); ctx.globalAlpha = beam;
        var glow = ctx.createLinearGradient(0, y - 34, 0, y + 10);
        glow.addColorStop(0, "rgba(122,95,158,0)"); glow.addColorStop(.77, "rgba(157,132,214,.50)"); glow.addColorStop(1, "rgba(239,137,95,0)");
        ctx.fillStyle = glow; ctx.fillRect(fig.x, y - 34, fig.w, 44);
        var bar = ctx.createLinearGradient(fig.x, 0, fig.x + fig.w, 0);
        bar.addColorStop(0, "#8f74c9"); bar.addColorStop(.5, "#fff"); bar.addColorStop(1, "#ef895f");
        /* Halo con dos franjas translúcidas: una sombra difuminada cuesta mucho más en cada cuadro. */
        ctx.fillStyle = "rgba(143,116,201,.20)"; ctx.fillRect(fig.x, y - 6, fig.w, 12); ctx.fillRect(fig.x, y - 3.5, fig.w, 7);
        ctx.fillStyle = bar; ctx.fillRect(fig.x, y - 1.25, fig.w, 2.5);
        ctx.restore();
      }
      card.style.setProperty("--firma", ramp(.70, .90, p).toFixed(3));
      card.style.setProperty("--qr", ramp(.74, .92, p).toFixed(3));
      card.style.setProperty("--listo", ramp(.86, .96, p).toFixed(3));
      card.style.setProperty("--lema", ramp(.82, .98, p).toFixed(3));
    }


    return { img: img, measure: measure, draw: draw, mount: function () { card.appendChild(canvas); } };
  }

  /* ---------- Receta: la hoja se arruga ---------- */
  /* Matriz que lleva la hoja enderezada (0..1) a su lugar dentro de la foto de 512 × 512. */
  var HOJA = [296.60445, -44.88771, 0.00991, 73.56129, 304.09289, -0.12998, 9.7, 127.7, 1];

  var VS = [
    "#version 300 es", "precision highp float;",
    "in vec2 aUv; in vec3 aWr, aBall;",
    "uniform mat3 uHoja; uniform vec3 uCrop; uniform vec2 uRes, uCenter, uShift; uniform float uK, uR, uSpin, uScale;",
    "out vec2 vUv; out vec3 vPos; out float vDeep;",
    "void main(){",
    "  vec3 m = uHoja * vec3(aUv, 1.), n = uHoja * vec3(.5, .5, 1.);",
    "  vec2 flatPx = m.xy / m.z * uCrop.x + uCrop.yz, mid = n.xy / n.z * uCrop.x + uCrop.yz;",
    "  float a = smoothstep(0., .55, uK), b = smoothstep(.30, 1., uK);",
    /* Primero se frunce sobre la mesa… */
    "  vec3 wrinkled = vec3(mix(mid, uCenter, a) + (flatPx - mid) * (1. - .32 * a) + aWr.xy * a * uR * .8, aWr.z * a * uR * .9);",
    /* …y luego se envuelve sobre sí misma hasta quedar hecha una bola de caras irregulares. */
    "  vec3 ball = vec3(uCenter, 0.) + aBall * uR;",
    "  vec3 pos = mix(wrinkled, ball, b);",
    "  vDeep = mix(1., smoothstep(.62, 1.12, length(aBall)), b);",
    /* Giro y lanzamiento. */
    "  vec3 c = vec3(uCenter, 0.), v = (pos - c) * uScale;",
    "  float s = sin(uSpin), k = cos(uSpin); v.xy = mat2(k, s, -s, k) * v.xy;",
    "  s = sin(uSpin * .7); k = cos(uSpin * .7); v.xz = mat2(k, s, -s, k) * v.xz;",
    "  pos = c + v; vPos = pos; vUv = aUv;",
    "  float persp = 520. / (520. - pos.z);",
    "  vec2 scr = uCenter + (pos.xy - uCenter) * persp + uShift;",
    "  gl_Position = vec4(scr.x / uRes.x * 2. - 1., 1. - scr.y / uRes.y * 2., -pos.z / 900., 1.);",
    "}"
  ].join("\n");

  var FS = [
    "#version 300 es", "precision highp float;",
    "in vec2 vUv; in vec3 vPos; in float vDeep; uniform sampler2D uTex; uniform float uK, uAlpha; out vec4 outColor;",
    "void main(){",
    "  vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos))); if (n.z < 0.) n = -n;",
    "  vec3 light = normalize(vec3(-.55, -.62, .56));",
    "  float amount = smoothstep(0., .22, uK);",
    "  float shade = 1. + (dot(n, light) - light.z) * .62 * amount;",
    "  shade *= mix(1., .74 + .26 * vDeep, amount);",
    "  vec3 paper = texture(uTex, vUv).rgb;",
    "  paper = mix(paper, vec3(.93, .89, .84), .35 * smoothstep(.4, 1., uK));",
    "  vec3 col = paper * clamp(shade, .52, 1.15);",
    "  col = mix(col, col * vec3(.90, .88, 1.04), clamp(1. - shade, 0., 1.) * .6);",
    "  outColor = vec4(col * uAlpha, uAlpha);",
    "}"
  ].join("\n");

  function paperMesh() {
    var seed = 11;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - .5; }
    var NX = 5, NY = 7, v = [], tris = [];
    for (var y = 0; y <= NY; y++) for (var x = 0; x <= NX; x++) {
      var u = (x + (x > 0 && x < NX ? rnd() * .62 : 0)) / NX, w = (y + (y > 0 && y < NY ? rnd() * .62 : 0)) / NY;
      /* El borde de la hoja queda entero hacia atrás para que la bola cierre. */
      var qx = u * 2 - 1, qy = w * 2 - 1, t = Math.max(Math.abs(qx), Math.abs(qy)) * 2.85 + rnd() * .4;
      var f = Math.atan2(qy * 1.2, qx) + rnd() * .55, rad = .88 + rnd() * .55;
      v.push([u, w, rnd() * .7, rnd() * .7, rnd() * 1.5,
        Math.sin(t) * Math.cos(f) * rad, Math.sin(t) * Math.sin(f) * rad, Math.cos(t) * rad]);
    }
    for (var j = 0; j < NY; j++) for (var i = 0; i < NX; i++) {
      var a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
      if (rnd() > 0) tris.push([a, b, c], [b, d, c]); else tris.push([a, b, d], [a, d, c]);
    }
    [[.26, .22], [.07, .055]].forEach(function (amp) {
      var made = {}, next = [];
      function mid(a, b) {
        var key = a < b ? a + "-" + b : b + "-" + a;
        if (made[key] === undefined) {
          var m = v[a].map(function (n, k) { return (n + v[b][k]) / 2; });
          for (var k = 2; k < 5; k++) m[k] += rnd() * amp[0];
          for (var h = 5; h < 8; h++) m[h] += rnd() * amp[1];
          made[key] = v.push(m) - 1;
        }
        return made[key];
      }
      tris.forEach(function (t) {
        var ab = mid(t[0], t[1]), bc = mid(t[1], t[2]), ca = mid(t[2], t[0]);
        next.push([t[0], ab, ca], [ab, t[1], bc], [ca, bc, t[2]], [ab, bc, ca]);
      });
      tris = next;
    });
    var verts = [], index = [];
    v.forEach(function (n) { verts.push.apply(verts, n); });
    tris.forEach(function (t) { index.push.apply(index, t); });
    return { verts: new Float32Array(verts), index: new Uint16Array(index) };
  }

  function crumple(card) {
    var figure = card.querySelector("figure");
    var img = figure.querySelector("img");
    var canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "papel-canvas papel-hoja";
    var gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return null;
    function shader(type, src) {
      var sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(sh)); return null; }
      return sh;
    }
    var vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return null;
    var prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);

    var mesh = paperMesh(), index = mesh.index;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    [["aUv", 2, 0], ["aWr", 3, 2], ["aBall", 3, 5]].forEach(function (at) {
      var loc = gl.getAttribLocation(prog, at[0]);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, at[1], gl.FLOAT, false, 32, at[2] * 4);
    });
    var U = {};
    ["uHoja", "uCrop", "uRes", "uCenter", "uShift", "uK", "uR", "uSpin", "uScale", "uTex", "uAlpha"].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });
    gl.uniformMatrix3fv(U.uHoja, false, new Float32Array(HOJA));
    gl.enable(gl.DEPTH_TEST);

    var shadow = document.createElement("span"); shadow.className = "papel-sombra"; shadow.setAttribute("aria-hidden", "true");
    var sheet = new Image(), ready = false, shown = 0, fig = { w: 0, h: 0 }, crop = [1, 0, 0];
    sheet.onload = function () {
      var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, sheet);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ready = true; card.classList.add("is-papel"); draw(shown);
    };
    canvas.addEventListener("webglcontextlost", function () { card.classList.remove("is-papel"); ready = false; });

    function measure() {
      fig.w = figure.clientWidth; fig.h = figure.clientHeight;
      if (!fig.w || !fig.h) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2), s = Math.max(fig.w / 512, fig.h / 512);
      crop = [s, (fig.w - 512 * s) / 2, (fig.h - 512 * s) / 2];
      canvas.width = Math.round(fig.w * dpr); canvas.height = Math.round(fig.h * dpr);
      draw(shown);
    }

    function draw(p) {
      shown = p;
      if (!ready || !fig.w) return;
      var k = ramp(.12, .62, p), toss = clamp((p - .64) / .20), alpha = ramp(.02, .10, p) * (1 - ramp(.75, 1, toss));
      var R = Math.min(fig.w * .32, fig.h * .23), cx = fig.w * .5, cy = fig.h * .46;
      /* El lanzamiento: un pequeño salto y cae fuera del cuadro. */
      var sx = fig.w * .42 * toss, sy = -fig.h * .55 * toss + fig.h * 1.35 * toss * toss;
      card.style.setProperty("--fondo", ramp(.08, .30, p).toFixed(3));
      card.style.setProperty("--tel", ramp(.72, .92, p).toFixed(3));
      card.style.setProperty("--firma", ramp(.84, .97, p).toFixed(3));
      card.style.setProperty("--qr", ramp(.86, .97, p).toFixed(3));
      card.style.setProperty("--listo", ramp(.90, .99, p).toFixed(3));
      card.style.setProperty("--lema", ramp(.82, .98, p).toFixed(3));
      var so = ramp(.30, .55, p) * (1 - ramp(0, .45, toss));
      shadow.style.opacity = so.toFixed(3);
      shadow.style.width = (R * 2.2).toFixed(1) + "px"; shadow.style.height = (R * .5).toFixed(1) + "px";
      shadow.style.transform = "translate(" + (cx - R * .95 + sx * .5).toFixed(1) + "px," + (cy + R * .95).toFixed(1) + "px)";
      canvas.style.visibility = alpha > 0 ? "visible" : "hidden";
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (alpha <= 0) return;
      gl.uniform3f(U.uCrop, crop[0], crop[1], crop[2]);
      gl.uniform2f(U.uRes, fig.w, fig.h);
      gl.uniform2f(U.uCenter, cx, cy);
      gl.uniform2f(U.uShift, sx, sy);
      gl.uniform1f(U.uK, k); gl.uniform1f(U.uR, R);
      gl.uniform1f(U.uSpin, ramp(.40, .66, p) * .8 + toss * 4.2);
      gl.uniform1f(U.uScale, 1 - .28 * toss);
      gl.uniform1f(U.uAlpha, alpha);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    }
    return { img: img, measure: measure, draw: draw, owns: true,
      mount: function () { figure.appendChild(shadow); figure.appendChild(canvas); sheet.src = figure.getAttribute("data-hoja"); } };
  }

  /* ---------- Presupuesto: las líneas se llenan, la hoja se endereza y queda como PDF ---------- */
  /* Esquinas de la hoja dentro de la foto de 887 × 887: arriba izq., arriba der., abajo der., abajo izq. */
  var TABLA = [[75, 210.5], [554, 129.5], [761, 727.5], [215, 834]];

  /* matrix3d que lleva un rectángulo de w × h a las cuatro esquinas pedidas. */
  function toQuad(w, h, q) {
    var dx1 = q[1][0] - q[2][0], dx2 = q[3][0] - q[2][0], dx3 = q[0][0] - q[1][0] + q[2][0] - q[3][0];
    var dy1 = q[1][1] - q[2][1], dy2 = q[3][1] - q[2][1], dy3 = q[0][1] - q[1][1] + q[2][1] - q[3][1];
    var den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    var a = q[1][0] - q[0][0] + g * q[1][0], b = q[3][0] - q[0][0] + k * q[3][0];
    var d = q[1][1] - q[0][1] + g * q[1][1], e = q[3][1] - q[0][1] + k * q[3][1];
    return "matrix3d(" + [a / w, d / w, 0, g / w, b / h, e / h, 0, k / h, 0, 0, 1, 0, q[0][0], q[0][1], 0, 1].join(",") + ")";
  }

  function fill(card) {
    var figure = card.querySelector("figure"), sheet = figure.querySelector(".hoja-pdf");
    if (!sheet) return null;
    var rows = [].slice.call(sheet.querySelectorAll("[data-fila]")), fig = { w: 0, h: 0 }, shown = 0;
    function measure() { fig.w = figure.clientWidth; fig.h = figure.clientHeight; draw(shown); }
    function draw(p) {
      shown = p;
      if (!fig.w) return;
      rows.forEach(function (row) {
        var at = .08 + Number(row.getAttribute("data-fila")) * .047;
        row.style.setProperty("--f", ramp(at, at + .09, p).toFixed(3));
      });
      var s = Math.max(fig.w / 887, fig.h / 887), ox = (fig.w - 887 * s) / 2, oy = (fig.h - 887 * s) / 2;
      var w = Math.min(fig.w * .86, 160, fig.h * .74 * .75), h = w * 4 / 3, x = (fig.w - w) / 2, y = fig.h * .45 - h / 2;
      var end = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      var t = ramp(.60, .86, p), lift = Math.sin(t * Math.PI) * .07;
      var quad = TABLA.map(function (c, i) {
        var px = c[0] * s + ox + (end[i][0] - c[0] * s - ox) * t, py = c[1] * s + oy + (end[i][1] - c[1] * s - oy) * t;
        return [fig.w / 2 + (px - fig.w / 2) * (1 + lift), fig.h * .45 + (py - fig.h * .45) * (1 + lift)];
      });
      sheet.style.transform = toQuad(300, 400, quad);
      card.style.setProperty("--blanco", ramp(.50, .66, p).toFixed(3));
      card.style.setProperty("--fondo", ramp(.54, .76, p).toFixed(3));
      card.style.setProperty("--sello", ramp(.80, .90, p).toFixed(3));
      card.style.setProperty("--listo", ramp(.86, .97, p).toFixed(3));
      card.style.setProperty("--lema", ramp(.82, .98, p).toFixed(3));
    }
    return { img: figure.querySelector("img"), measure: measure, draw: draw, mount: function () {} };
  }

  /* ---------- Agenda: suena el aviso, se marca el día y llega «Cita confirmada» ---------- */
  function ring(card) {
    var figure = card.querySelector("figure"), bell = figure.querySelector("[data-campana]");
    if (!bell) return null;
    var waves = [].slice.call(figure.querySelectorAll("[data-onda]"));
    function draw(p) {
      var on = ramp(.10, .18, p) * (1 - ramp(.80, .94, p));
      bell.setAttribute("transform", "rotate(" + (Math.sin(p * 85) * 19 * on).toFixed(2) + " 0 -24)");
      waves.forEach(function (w, i) {
        var phase = (p * 4.2 + i / 3) % 1;
        w.setAttribute("r", (46 + phase * 76).toFixed(1));
        w.style.opacity = ((1 - phase) * on).toFixed(3);
      });
      card.style.setProperty("--suena", ramp(.08, .20, p).toFixed(3));
      card.style.setProperty("--dia", ramp(.34, .50, p).toFixed(3));
      card.style.setProperty("--visto", ramp(.46, .60, p).toFixed(3));
      card.style.setProperty("--aviso", ramp(.56, .80, p).toFixed(3));
      card.style.setProperty("--lema", ramp(.82, .98, p).toFixed(3));
    }
    return { img: figure.querySelector("img"), measure: function () {}, draw: draw, mount: function () {} };
  }

  /* ---------- Desplazamiento ---------- */
  var items = [], frame = 0, last = 0;
  /* 0 cuando la tarjeta asoma por abajo; 1 cuando ya subió hasta el tercio superior de la pantalla. */
  function progress(card) {
    var r = card.getBoundingClientRect(), vh = window.innerHeight || document.documentElement.clientHeight;
    var from = vh - r.height - vh * .08, to = vh * .20;
    if (from - to < 160) from = to + 160;
    return clamp((from - r.top) / (from - to));
  }
  /* En computador la rueda salta de a ~100 px y la animación entera cabía en dos saltos: ahí basta con que la
     tarjeta asome para que se reproduzca sola; vuelve atrás cuando baja casi fuera de la pantalla. */
  var mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  var PLAY = 2600, BACK = 1600; /* milisegundos de ida y de vuelta */
  function aim(it) {
    if (!mouse.matches) { it.out = false; it.target = progress(it.card); return; }
    var r = it.card.getBoundingClientRect(), vh = window.innerHeight || document.documentElement.clientHeight;
    it.out = r.bottom <= 0 || r.top >= vh;
    if (r.top < vh - r.height * .7) it.target = 1;
    else if (r.top > vh - r.height * .35) it.target = 0;
  }
  /* Cada tarjeta avanza hacia su punto; en reposo no se dibuja nada. */
  function tick(now) {
    frame = 0;
    /* El avance se mide en tiempo, igual en pantallas de 60, 120 o 144 Hz. */
    var dt = last ? Math.min(now - last, 50) : 16.7, again = false;
    items.forEach(function (it) {
      if (it.shown === it.target) return;
      if (!mouse.matches) {
        it.shown += (it.target - it.shown) * .2;
        if (Math.abs(it.target - it.shown) < .002) it.shown = it.target;
      } else if (it.out) it.shown = it.target; /* fuera de la vista no se gasta en animar */
      else if (it.target > it.shown) it.shown = Math.min(it.target, it.shown + dt / PLAY);
      else it.shown = Math.max(it.target, it.shown - dt / BACK);
      if (it.shown !== it.target) again = true;
      it.fx.draw(it.shown);
    });
    last = again ? now : 0;
    if (again) wake();
  }
  function wake() { if (!frame) frame = requestAnimationFrame(tick); }
  function follow() { items.forEach(aim); wake(); }

  cards.forEach(function (card) {
    var make = { cubos: cubes, arrugar: crumple, llenar: fill, avisar: ring }[card.getAttribute("data-papel")];
    var fx = make && make(card);
    if (!fx) return;
    card.classList.add("con-lema");
    function start() {
      var at = still ? 1 : progress(card), it = { card: card, fx: fx, shown: at, target: at, out: false };
      /* En computador una tarjeta a la vista parte desde el papel; una que ya quedó arriba, terminada. */
      if (!still && mouse.matches) {
        at = card.getBoundingClientRect().bottom <= 0 ? 1 : 0;
        it.shown = it.target = at;
      }
      items.push(it);
      fx.mount();
      if (!fx.owns) card.classList.add("is-papel");
      fx.draw(at); fx.measure();
      if (!still) { aim(it); wake(); }
      if (window.ResizeObserver) new ResizeObserver(fx.measure).observe(card);
    }
    var img = fx.img;
    /* Las fotos cargan al acercarse: el efecto parte cuando la suya está lista. */
    if (img.complete && img.naturalWidth) start(); else img.addEventListener("load", start, { once: true });
  });
  window.addEventListener("resize", function () { items.forEach(function (it) { it.fx.measure(); }); if (!still) follow(); });
  if (still) return;
  window.addEventListener("scroll", follow, { passive: true });
})();
