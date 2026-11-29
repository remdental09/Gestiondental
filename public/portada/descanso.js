/* Portada de speakdent.cl: la dentista se convierte en cubos con los colores de la propia foto. Al deslizar hacia
   abajo deja de trabajar con la tablet y se rearma descansando; al deslizar hacia arriba vuelve a trabajar.
   No detiene el desplazamiento. Al tocarla mientras trabaja, de su cabeza salen datos de ejemplo de la atención.
   WebGL2 sin librerías.
   Decorativo: no lee ni envía datos. Las dos fotos son ilustraciones generadas, sin personas reales. */
(function () {
  "use strict";
  var scene = document.querySelector("[data-libre]");
  if (!scene) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { scene.classList.add("is-still"); return; }
  var stick = scene.querySelector(".free-stick");
  var canvas = scene.querySelector("canvas");
  var frameBox = scene.querySelector(".free-frame");
  var before = scene.querySelector(".free-before");
  var after = scene.querySelector(".free-after");
  var notes = scene.querySelector(".free-notes");
  var dense = (window.devicePixelRatio || 1) >= 1.75;
  var gl = canvas && canvas.getContext("webgl2", { alpha: true, antialias: !dense, premultipliedAlpha: true });
  if (!gl) return;

  var PHOTO_W = 1536, PHOTO_H = 864, CELL = 9;
  var FILES = ["consulta-editorial", "consulta-descanso", "libre-fondo-a", "libre-fondo-b", "libre-mascaras"];

  var COMMON = [
    "uniform float uP, uTime, uDpr; uniform vec2 uRes; uniform vec3 uTouch; uniform vec4 uFrame, uCrop;",
    "uniform sampler2D uA, uB, uPlateA, uPlateB, uMask;",
    "float ramp(float a, float b, float x){return smoothstep(a,b,x);}"
  ].join("\n");

  /* Las dos fotos comparten los 864 px superiores; la primera trae además 160 px abajo que aquí no se usan. */
  var PHOTO = "vec2 uvA(vec2 uv){return vec2(uv.x,uv.y*uCrop.w);}";

  var BACK_VS = [
    "#version 300 es", "precision highp float;", COMMON,
    "out vec2 vUv; out vec2 vBox;",
    "void main(){",
    "  vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1);",
    "  vec2 px=uFrame.xy+q*uFrame.zw;",
    "  vBox=q; vUv=vec2(uCrop.x+q.x*uCrop.y, q.y);",
    "  gl_Position=vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., 0., 1.);",
    "}"
  ].join("\n");

  var BACK_FS = [
    "#version 300 es", "precision highp float;", COMMON, PHOTO,
    "in vec2 vUv; in vec2 vBox; out vec4 outColor;",
    "void main(){",
    "  vec3 col=mix(texture(uPlateA,vUv).rgb, texture(uPlateB,vUv).rgb, ramp(.22,.78,uP));",
    "  col=mix(col, texture(uA,uvA(vUv)).rgb, 1.-ramp(.045,.11,uP));",
    "  col=mix(col, texture(uB,vUv).rgb, ramp(.87,.97,uP));",
    /* Bordes fundidos con la página: sin marco. */
    "  float edge=ramp(0.,.06,vBox.y)*ramp(0.,.025,1.-vBox.y);",
    "  outColor=vec4(col*edge,edge);",
    "}"
  ].join("\n");

  var CUBE_VS = [
    "#version 300 es", "precision highp float;", COMMON,
    "in vec3 aCorner; in vec3 aNormal; in vec2 aFrom; in vec2 aTo; in vec4 aSeed;",
    "out vec2 vFrom; out vec2 vTo; out vec2 vFace; out float vMove; out float vFlight; out float vLight; out float vFront; out float vAlpha;",
    "mat3 rotAxis(vec3 u,float a){float c=cos(a),s=sin(a),k=1.-c;return mat3(",
    " c+u.x*u.x*k,u.y*u.x*k+u.z*s,u.z*u.x*k-u.y*s,",
    " u.x*u.y*k-u.z*s,c+u.y*u.y*k,u.z*u.y*k+u.x*s,",
    " u.x*u.z*k+u.y*s,u.y*u.z*k-u.x*s,c+u.z*u.z*k);}",
    "void main(){",
    /* Despega desde la cabeza hacia abajo, viaja y aterriza descansando. */
    "  float lift=ramp(0.,1.,(uP-.07-aFrom.y*.13-aSeed.x*.07)/.22);",
    "  float land=ramp(0.,1.,(uP-.55-aTo.y*.13-aSeed.y*.07)/.18);",
    "  float flight=lift*(1.-land);",
    "  float move=ramp(0.,1.,(uP-.24-aSeed.z*.16)/.40);",
    /* Algunos cubos quedan flotando a su alrededor: aire libre. */
    "  float free_=step(.988,aSeed.w)*ramp(.80,.95,uP);",
    "  float scale=uFrame.z/(uCrop.y*1536.);",
    "  vec2 uv=mix(aFrom,aTo,move);",
    "  vec3 pos=vec3((uv-vec2(uCrop.x+uCrop.y*.5,.5))*vec2(1536.,864.),0.);",
    "  float angle=aSeed.x*6.283+move*2.6+uTime*.12*(aSeed.y-.5);",
    "  float reach=60.+pow(aSeed.y,1.6)*360.;",
    "  vec3 drift=vec3(cos(angle)*reach, sin(angle)*reach*.75-70.*sin(move*3.14159), (aSeed.z-.35)*520.);",
    "  drift+=vec3(sin(uTime*.9+aSeed.w*20.),cos(uTime*.7+aSeed.x*20.),sin(uTime*.5+aSeed.y*20.))*14.;",
    "  pos+=drift*flight;",
    "  float side=aSeed.x<.5?-1.:1.;",
    "  float her=1065.-(uCrop.x+uCrop.y*.5)*1536.;",
    "  vec3 around=vec3(her+side*(310.+aSeed.y*150.)+sin(uTime*.35+aSeed.z*20.)*24., (aSeed.z-.5)*720.+sin(uTime*.5+aSeed.x*40.)*30., aSeed.y*150.);",
    "  pos=mix(pos,around,free_);",
    "  float loose=max(flight,free_);",
    "  vec2 away=pos.xy-(uTouch.xy-uFrame.xy-uFrame.zw*.5)/scale;",
    "  float near=uTouch.z*exp(-dot(away,away)/(135.*135.))*smoothstep(.15,.75,aSeed.z+.25);",
    "  pos.xy+=away/(length(away)+1.)*near*(50.+aSeed.y*80.);",
    "  pos.z+=near*(30.+aSeed.x*150.);",
    "  loose=max(loose,near);",
    "  vec3 axis=normalize(aSeed.yzw-.5+vec3(.001));",
    "  mat3 turn=rotAxis(axis, loose*(2.2+aSeed.w*5.)+uTime*loose*(aSeed.x-.5)*.7);",
    "  float size=CELLSIZE*mix(1.04, .55+pow(aSeed.w,3.)*1.7, loose);",
    "  vec3 corner=aCorner*vec3(.5,.5,.5*loose);",
    "  pos+=turn*(corner*size);",
    "  float w=max(1500.-pos.z,300.)/1500.;",
    "  vec2 px=uFrame.xy+uFrame.zw*.5+pos.xy*scale/w;",
    "  gl_Position=vec4((px.x/uRes.x*2.-1.)*w, (1.-px.y/uRes.y*2.)*w, clamp(-pos.z/900.,-.99,.99)*w, w);",
    "  vec3 n=turn*aNormal;",
    "  vFront=step(.5,aNormal.z);",
    "  vFace=aCorner.xy*.5*1.04*CELLSIZE/vec2(1536.,864.);",
    "  vFrom=aFrom; vTo=aTo; vMove=move; vFlight=loose;",
    "  vLight=mix(1., .70+.38*max(dot(n,normalize(vec3(-.4,-.55,.75))),0.), loose);",
    "  vAlpha=max(ramp(.025,.06,uP)*max(1.-ramp(.91,.985,uP), free_), ramp(.03,.3,near));",
    "}"
  ].join("\n").replace(/CELLSIZE/g, CELL.toFixed(1));

  var CUBE_FS = [
    "#version 300 es", "precision highp float;", COMMON, PHOTO,
    "in vec2 vFrom; in vec2 vTo; in vec2 vFace; in float vMove; in float vFlight; in float vLight; in float vFront; in float vAlpha;",
    "out vec4 outColor;",
    "void main(){",
    /* La cara frontal lleva su trozo de foto; los costados, el color del centro. */
    "  vec2 face=vFace*vFront;",
    "  vec3 col=mix(texture(uA,uvA(vFrom+face)).rgb, texture(uB,vTo+face).rgb, vMove);",
    "  float shape=mix(texture(uMask,vFrom+face).r, texture(uMask,vTo+face).g, vMove);",
    "  float solid=step(.35,mix(texture(uMask,vFrom).r, texture(uMask,vTo).g, vMove));",
    "  float a=mix(shape, solid, ramp(0.,.35,vFlight))*vAlpha;",
    "  if(a<.02) discard;",
    "  col*=vLight;",
    "  outColor=vec4(col*a,a);",
    "}"
  ].join("\n");

  var programs = {}, textures = [], count = 0, images = null;

  function compile(type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {};
    ["uP", "uTime", "uDpr", "uRes", "uTouch", "uFrame", "uCrop", "uA", "uB", "uPlateA", "uPlateB", "uMask"].forEach(function (n) { u[n] = gl.getUniformLocation(p, n); });
    return { id: p, u: u };
  }

  /* Celdas ocupadas por la figura en cada foto, ordenadas de arriba abajo para que cabeza vaya a cabeza. */
  var seed = 11;
  function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function cells(pixels, channel, cols, rows) {
    var out = [];
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var covered = 0;
      for (var j = 0; j < 3; j++) for (var i = 0; i < 3; i++) covered = Math.max(covered, pixels[((r * 3 + j) * cols * 3 + c * 3 + i) * 4 + channel]);
      if (covered > 40) out.push({ u: (c + 0.5) * CELL / PHOTO_W, v: (r + 0.5) * CELL / PHOTO_H, key: r * 3 + c * 0.45 + rand() * 4 });
    }
    return out.sort(function (a, b) { return a.key - b.key; });
  }

  function build() {
    var cols = Math.ceil(PHOTO_W / CELL), rows = Math.ceil(PHOTO_H / CELL);
    var sheet = document.createElement("canvas");
    sheet.width = cols * 3; sheet.height = rows * 3;
    var ctx = sheet.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(images[4], 0, 0, sheet.width * PHOTO_W / (cols * CELL), sheet.height * PHOTO_H / (rows * CELL));
    var pixels = ctx.getImageData(0, 0, sheet.width, sheet.height).data;
    var from = cells(pixels, 0, cols, rows), to = cells(pixels, 1, cols, rows);
    count = Math.max(from.length, to.length);
    var data = new Float32Array(count * 8);
    for (var n = 0; n < count; n++) {
      var a = from[Math.floor(n * from.length / count)], b = to[Math.floor(n * to.length / count)];
      data.set([a.u, a.v, b.u, b.v, rand(), rand(), rand(), rand()], n * 8);
    }

    programs.back = program(BACK_VS, BACK_FS);
    programs.cube = program(CUBE_VS, CUBE_FS);
    var mesh = [];
    [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].forEach(function (nm) {
      var u = nm[0] ? [0, 0, -nm[0]] : nm[1] ? [nm[1], 0, 0] : [nm[2], 0, 0];
      var v = [nm[1] * u[2] - nm[2] * u[1], nm[2] * u[0] - nm[0] * u[2], nm[0] * u[1] - nm[1] * u[0]];
      [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (q) {
        for (var i = 0; i < 3; i++) mesh.push(nm[i] + u[i] * q[0] + v[i] * q[1]);
        mesh.push(nm[0], nm[1], nm[2]);
      });
    });
    programs.back.vao = gl.createVertexArray();
    programs.cube.vao = gl.createVertexArray();
    gl.bindVertexArray(programs.cube.vao);
    function attribute(values, list, stride, divisor) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      list.forEach(function (item) {
        var at = gl.getAttribLocation(programs.cube.id, item[0]);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, item[1], gl.FLOAT, false, stride * 4, item[2] * 4);
        gl.vertexAttribDivisor(at, divisor);
      });
    }
    attribute(new Float32Array(mesh), [["aCorner", 3, 0], ["aNormal", 3, 3]], 6, 0);
    attribute(data, [["aFrom", 2, 0], ["aTo", 2, 2], ["aSeed", 4, 4]], 8, 1);
    gl.bindVertexArray(null);

    textures = images.map(function (image, unit) {
      var t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
  }

  var view = { w: 0, h: 0, dpr: 1, frame: [0, 0, 1, 1], crop: [0, 1] };
  var PAUSE = 0.35, LASTS = 3;
  var heading = 1, anchor = window.scrollY, rate = 0, waited = 0;
  var shown = 0, played = 0, running = false, clock = 0, last = 0, frame = 0, visible = false, ready = false;
  var pointer = { x: 0, y: 0, atX: 0, atY: 0, force: 0, down: false, until: 0 };
  var cap = 2, slow = 0;

  function measure() {
    var box = canvas.getBoundingClientRect(), spot = frameBox.getBoundingClientRect();
    view.dpr = Math.min(window.devicePixelRatio || 1, cap);
    view.w = box.width; view.h = box.height;
    view.frame = [spot.left - box.left, spot.top - box.top, spot.width, spot.height];
    var crop = Math.min(1, (spot.width / spot.height) / (PHOTO_W / PHOTO_H));
    view.crop = [Math.max(0, Math.min(1 - crop, 0.665 - crop / 2)), crop];
    var w = Math.round(view.w * view.dpr), h = Math.round(view.h * view.dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function pass(p) {
    gl.useProgram(p.id);
    gl.uniform1f(p.u.uP, shown);
    gl.uniform1f(p.u.uTime, clock);
    gl.uniform1f(p.u.uDpr, view.dpr);
    gl.uniform2f(p.u.uRes, view.w, view.h);
    gl.uniform3f(p.u.uTouch, pointer.atX, pointer.atY, pointer.force);
    gl.uniform4fv(p.u.uFrame, view.frame);
    /* La cuarta cifra: qué parte de la foto original (1536×1024) corresponde al encuadre común. */
    gl.uniform4f(p.u.uCrop, view.crop[0], view.crop[1], 0, PHOTO_H / images[0].naturalHeight);
    ["uA", "uB", "uPlateA", "uPlateB", "uMask"].forEach(function (n, i) { gl.uniform1i(p.u[n], i); });
    gl.bindVertexArray(p.vao);
  }

  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    pass(programs.back); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    pass(programs.cube); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);
    gl.bindVertexArray(null);
    if (notes) notes.style.opacity = String(1 - Math.min(1, Math.max(0, (shown - 0.03) / 0.14)));
    before.style.opacity = String(1 - Math.min(1, Math.max(0, (shown - 0.06) / 0.18)));
    var reveal = Math.min(1, Math.max(0, (shown - 0.74) / 0.18));
    after.style.opacity = String(reveal);
    after.style.visibility = reveal > 0.01 ? "visible" : "hidden";
    before.style.visibility = shown < 0.23 ? "visible" : "hidden";
  }

  /* El sentido del desplazamiento manda: al bajar pasa a descansar, al subir vuelve a trabajar. Cada cambio
     avanza con el reloj, así la página se desliza libre. Un margen evita que un temblor del dedo lo invierta. */
  function steer() {
    var y = window.scrollY;
    if ((y - anchor) * heading >= 0) anchor = y;
    else if (Math.abs(y - anchor) > 14) { heading = -heading; anchor = y; hold = 0; }
  }

  function advance(dt) {
    if (!running) {
      var spot = frameBox.getBoundingClientRect();
      running = Math.min(spot.bottom, window.innerHeight) - Math.max(spot.top, 0) >= 0.75 * Math.min(spot.height, window.innerHeight);
      if (!running) return;
    }
    if (waited < PAUSE) { waited += dt; return; }
    /* Mientras se leen las notas sigue trabajando; si la persona cambia de sentido, manda el desplazamiento. */
    hold = Math.max(0, hold - dt);
    if (hold > 0 && heading > 0 && shown < 0.06) return;
    /* Al cambiar de sentido frena y vuelve, sin tirón. */
    rate += (heading - rate) * (1 - Math.exp(-dt * 6));
    played = Math.max(0, Math.min(LASTS, played + rate * dt));
    shown = eased(played / LASTS);
  }
  function eased(x) { return (x + x * x * (3 - 2 * x)) / 2; }

  /* Fuera de la pantalla queda lista según por dónde vuelva: desde abajo, descansando; desde arriba, trabajando. */
  function rest() {
    running = false; waited = 0; rate = 0; hold = 0;
    played = scene.getBoundingClientRect().bottom <= 0 ? LASTS : 0;
    shown = eased(played / LASTS);
  }

  /* Dónde termina cada nota respecto de su cabeza, en alturas de la foto: a los lados, sin taparle la cara. */
  var HEAD = [1032, 170], PLACES = [[-0.34, 0.02], [0.33, 0.1], [-0.36, 0.27], [0.35, 0.37]];
  var hold = 0, quiet = 0, voices = [];
  function speak() {
    var now = performance.now();
    if (!ready || !notes || !notes.animate || !scene.classList.contains("is-live") || shown > 0.06 || now < quiet) return;
    quiet = now + 1200; hold = 3.6;
    measure();
    var fx = view.frame[0], fy = view.frame[1], fw = view.frame[2], fh = view.frame[3];
    var hx = fx + (HEAD[0] / PHOTO_W - view.crop[0]) / view.crop[1] * fw, hy = fy + HEAD[1] / PHOTO_H * fh;
    voices.forEach(function (voice) { voice.cancel(); });
    voices = Array.prototype.map.call(notes.children, function (note, i) {
      var half = note.offsetWidth / 2, place = PLACES[i % PLACES.length];
      var x = Math.max(fx + half + 6, Math.min(fx + fw - half - 6, hx + place[0] * fh)), y = hy + place[1] * fh;
      note.style.left = (x - half) + "px"; note.style.top = (y - note.offsetHeight / 2) + "px";
      function step(offset, opacity, dx, dy, scale, blur) {
        return { offset: offset, opacity: opacity, transform: "translate(" + dx + "px," + dy + "px) scale(" + scale + ")", filter: "blur(" + blur + "px)", easing: "ease-out" };
      }
      return note.animate([step(0, 0, hx - x, hy - y, 0.35, 6), step(0.22, 1, 0, 0, 1, 0), step(0.66, 1, 0, -8, 1, 0), step(1, 0, 0, -30, 1.06, 9)],
        { duration: 3600, delay: i * 240, fill: "both" });
    });
    wake();
  }

  function touch(now, dt) {
    var ease = 1 - Math.exp(-dt * 14);
    pointer.atX += (pointer.x - pointer.atX) * ease;
    pointer.atY += (pointer.y - pointer.atY) * ease;
    var wanted = pointer.down || now < pointer.until ? 1 : 0;
    pointer.force += (wanted - pointer.force) * (1 - Math.exp(-dt * (wanted ? 9 : 3.5)));
    if (pointer.force < 0.002) pointer.force = 0;
  }

  /* Si el equipo no alcanza a dibujar con fluidez, baja un poco la resolución. */
  function adapt(dt) {
    slow = dt > 0.024 ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 30 && cap > 1.25) { cap = Math.max(1.25, Math.min(cap, view.dpr) - 0.25); slow = 0; measure(); }
  }

  function tick(now) {
    frame = 0;
    if (!ready || !visible || document.hidden || !scene.classList.contains("is-live")) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now; clock += dt;
    advance(dt);
    touch(now, dt);
    if (dt) adapt(dt);
    draw();
    frame = requestAnimationFrame(tick);
  }
  function wake() { if (!frame) { last = 0; frame = requestAnimationFrame(tick); } }

  function point(x, y) {
    var box = canvas.getBoundingClientRect();
    pointer.x = x - box.left; pointer.y = y - box.top;
    /* Al tocar de nuevo aparece donde está el dedo, sin cruzar la pantalla desde el toque anterior. */
    if (pointer.force < 0.05) { pointer.atX = pointer.x; pointer.atY = pointer.y; }
  }
  function onTouch(event) { var t = event.touches[0]; if (t) { point(t.clientX, t.clientY); pointer.down = true; } }
  function onRelease(event) { if (!event.touches.length) { pointer.down = false; pointer.until = performance.now() + 250; } }
  function onMouse(event) { if (event.pointerType !== "mouse") return; point(event.clientX, event.clientY); pointer.until = performance.now() + 900; }
  stick.addEventListener("touchstart", onTouch, { passive: true });
  stick.addEventListener("touchmove", onTouch, { passive: true });
  stick.addEventListener("touchend", onRelease, { passive: true });
  stick.addEventListener("touchcancel", onRelease, { passive: true });
  stick.addEventListener("pointermove", onMouse);
  stick.addEventListener("pointerleave", function () { pointer.until = 0; });
  /* «click» solo llega con un toque o un clic, no al deslizar la página. */
  frameBox.addEventListener("click", speak);

  function load(name) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { (image.decode ? image.decode() : Promise.resolve()).then(done, done); function done() { resolve(image); } };
      image.onerror = reject;
      image.src = "/portada/" + name + ".webp";
    });
  }

  var started = false;
  function start() {
    if (started) return;
    started = true;
    Promise.all(FILES.map(load)).then(function (list) {
      images = list;
      build();
      scene.classList.add("is-live");
      measure();
      rest();
      ready = true;
      window.addEventListener("scroll", steer, { passive: true });
      if ("ResizeObserver" in window) new ResizeObserver(function () { measure(); wake(); }).observe(stick);
      window.addEventListener("resize", function () { measure(); wake(); });
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        if (visible) { measure(); wake(); return; }
        rest(); draw();
      }).observe(scene);
      document.addEventListener("visibilitychange", wake);
    }).catch(function (error) { scene.classList.remove("is-live"); console.warn("Portada: se muestran las fotos fijas.", error); });
  }
  canvas.addEventListener("webglcontextlost", function () { ready = false; scene.classList.remove("is-live"); before.removeAttribute("style"); after.removeAttribute("style"); });

  if (!("IntersectionObserver" in window)) return;
  new IntersectionObserver(function (entries, observer) {
    if (entries.some(function (e) { return e.isIntersecting; })) { observer.disconnect(); start(); }
  }, { rootMargin: "100% 0px" }).observe(scene);
})();
