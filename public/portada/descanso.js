/* Portada de speakdent.cl: al deslizar, la dentista que trabaja con la tablet se convierte en cubos con los
   colores de la propia foto y se rearma descansando. Al subir, vuelve atrás. WebGL2 sin librerías.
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
  var gl = canvas && canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return;

  var PHOTO_W = 1536, PHOTO_H = 864, CELL = 9;
  var FILES = ["consulta-editorial", "consulta-descanso", "libre-fondo-a", "libre-fondo-b", "libre-mascaras"];

  var COMMON = [
    "uniform float uP, uTime, uDpr; uniform vec2 uRes; uniform vec4 uFrame, uCrop;",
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
    "  vAlpha=ramp(.025,.06,uP)*max(1.-ramp(.91,.985,uP), free_);",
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
    ["uP", "uTime", "uDpr", "uRes", "uFrame", "uCrop", "uA", "uB", "uPlateA", "uPlateB", "uMask"].forEach(function (n) { u[n] = gl.getUniformLocation(p, n); });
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
  var shown = -1, clock = 0, last = 0, frame = 0, visible = false, ready = false;

  function target() {
    var box = scene.getBoundingClientRect();
    var room = Math.max(1, box.height - stick.offsetHeight);
    /* Un respiro al comienzo y al final para ver cada foto quieta. */
    return Math.max(0, Math.min(1, (-box.top / room - 0.08) / 0.80));
  }

  function measure() {
    var box = canvas.getBoundingClientRect(), spot = frameBox.getBoundingClientRect();
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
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
    before.style.opacity = String(1 - Math.min(1, Math.max(0, (shown - 0.06) / 0.18)));
    var reveal = Math.min(1, Math.max(0, (shown - 0.74) / 0.18));
    after.style.opacity = String(reveal);
    after.style.visibility = reveal > 0.01 ? "visible" : "hidden";
    before.style.visibility = shown < 0.23 ? "visible" : "hidden";
  }

  function tick(now) {
    frame = 0;
    if (!ready || !visible || document.hidden || !scene.classList.contains("is-live")) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now; clock += dt;
    var goal = target();
    shown = shown < 0 ? goal : shown + (goal - shown) * (1 - Math.pow(0.003, dt));
    if (Math.abs(goal - shown) < 0.0008) shown = goal;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function wake() { last = 0; if (!frame) frame = requestAnimationFrame(tick); }

  function load(name) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = reject;
      image.src = "/portada/" + name + ".webp";
    });
  }

  /* En pantallas muy bajas (teléfono acostado) la escena no cabe: se muestran las dos fotos fijas. */
  function fit() {
    var live = window.innerHeight >= 540;
    scene.classList.toggle("is-live", live);
    if (!live) { before.removeAttribute("style"); after.removeAttribute("style"); return; }
    measure(); wake();
  }

  var started = false;
  function start() {
    if (started) return;
    started = true;
    Promise.all(FILES.map(load)).then(function (list) {
      images = list;
      build();
      fit();
      ready = true;
      if ("ResizeObserver" in window) new ResizeObserver(function () { measure(); wake(); }).observe(stick);
      window.addEventListener("resize", fit);
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        if (visible) { measure(); wake(); }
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
