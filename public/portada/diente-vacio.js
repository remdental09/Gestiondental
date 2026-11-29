/* Portada de speakdent.cl: cubos que vienen del vacío, arman un diente en 3D y se reconfiguran
   (implante, arcada) pasando por racimos ordenados en una retícula, y cierran escribiendo «Para cirujanos
   dentistas». WebGL2 sin librerías. Si no hay WebGL queda el diente fijo dibujado en la página.
   Decorativo: no lee ni envía datos. */
(function () {
  "use strict";
  var scene = document.querySelector("[data-diente]");
  if (!scene) return;
  var canvas = scene.querySelector("canvas");
  var anchor = scene.querySelector(".void-tooth");
  var gl = canvas && canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return;

  var still = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* Azar repetible: cada visita se ve igual de ordenada. */
  var seed = 7;
  function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  /* ---------- Estructuras: cada punto es [x, y, z, tono]. Solo se guarda la superficie. ---------- */
  var mask = scene.getAttribute("data-diente").split(",");
  var ROWS = mask.length, COLS = mask[0].length;
  function filled(c, r) { return r >= 0 && r < ROWS && c >= 0 && c < COLS && mask[r].charAt(c) === "1"; }

  function molar() {
    /* Grosor de cada columna según su distancia al borde: bordes redondeados. */
    var depth = [], out = [];
    for (var r = 0; r < ROWS; r++) {
      depth.push([]);
      for (var c = 0; c < COLS; c++) {
        var best = 6;
        for (var j = -6; j <= 6; j++) for (var i = -6; i <= 6; i++) {
          if (!filled(c + i, r + j)) best = Math.min(best, Math.sqrt(i * i + j * j));
        }
        depth[r].push(filled(c, r) ? Math.round(Math.sqrt(Math.max(0, best - 1)) * 2.5) : -1);
      }
    }
    for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) {
      var h = depth[r][c];
      if (h < 0) continue;
      var inner = h;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (n) {
        var other = filled(c + n[0], r + n[1]) ? depth[r + n[1]][c + n[0]] : -1;
        inner = Math.min(inner, other + 1);
      });
      inner = Math.max(0, inner);
      for (var z = -h; z <= h; z++) {
        if (Math.abs(z) >= inner) out.push([c - (COLS - 1) / 2, (ROWS - 1) / 2 - r, z * 0.92, rand()]);
      }
    }
    return out;
  }

  /* Implante: pilar, cuello y cuerpo cónico con espiras. */
  function implant() {
    var out = [], step = 0.92;
    for (var y = -13.8; y <= 14; y += step) {
      var radius, tone;
      if (y > 6.5) { radius = 4.6 - (y - 6.5) * 0.24; tone = 0.6; }
      else if (y > 4.4) { radius = 6.2; tone = 0.96; }
      else {
        var taper = 3.2 + (y + 13.8) / 18.2 * 2.2;
        if (y < -11.8) taper *= 0.55 + (y + 13.8) * 0.22;
        var thread = ((y + 40) % 2.76) < 1.2;
        radius = taper + (thread ? 1.15 : -0.1); tone = thread ? 0.3 : 0.8;
      }
      var around = Math.max(8, Math.round(2 * Math.PI * radius / step));
      for (var i = 0; i < around; i++) {
        var a = i / around * Math.PI * 2;
        out.push([Math.cos(a) * radius, y, Math.sin(a) * radius, tone]);
      }
    }
    for (var x = -3; x <= 3; x += step) for (var z = -3; z <= 3; z += step) {
      if (x * x + z * z < 8) out.push([x, 14, z, 0.6]);
    }
    return out;
  }

  /* Arcada: catorce coronas separadas en herradura sobre la encía, vista desde arriba y al frente. */
  function arch() {
    var out = [], tilt = 1.2, c = Math.cos(tilt), s = Math.sin(tilt);
    function add(x, y, z, tone) { out.push([x, y * c - z * s + 1.5, y * s + z * c, tone]); }
    function curve(t) { return [Math.sin(t * 1.38) * 14.2, 14.5 - (1 - Math.cos(t * 1.38)) * 29]; }
    /* Dirección de la curva medida por longitud, para que las piezas no se amontonen. */
    var samples = [], length = 0, prev = curve(-1);
    for (var k = 0; k <= 200; k++) {
      var point = curve(k / 100 - 1);
      length += Math.hypot(point[0] - prev[0], point[1] - prev[1]); prev = point;
      samples.push({ s: length, at: point, t: k / 100 - 1 });
    }
    function frameAt(distance) {
      var i = 1; while (i < samples.length - 1 && samples[i].s < distance) i++;
      var a = samples[i - 1], b = samples[i];
      var tx = b.at[0] - a.at[0], tz = b.at[1] - a.at[1], len = Math.hypot(tx, tz) || 1;
      return { x: b.at[0], z: b.at[1], tx: tx / len, tz: tz / len };
    }
    var widths = [4.4, 4.7, 3.3, 3.3, 3.2, 2.7, 3.4, 3.4, 2.7, 3.2, 3.3, 3.3, 4.7, 4.4];
    var total = widths.reduce(function (a, b) { return a + b; }, 0), run = 0;
    widths.forEach(function (width, tooth) {
      var f = frameAt((run + width / 2) / total * length); run += width;
      var molarTooth = width > 4, front = width !== 3.3 && width !== 3.2 && !molarTooth;
      var nx = molarTooth ? 5 : 3, nz = molarTooth ? 4 : front ? 2 : 3, ny = 4;
      var wide = width * (length / total) - 2.05, deep = molarTooth ? 3.4 : front ? 0.9 : 2.5;
      for (var i = 0; i < nx; i++) for (var j = 0; j < ny; j++) for (var k = 0; k < nz; k++) {
        var rim = i === 0 || i === nx - 1 || k === 0 || k === nz - 1;
        if (!rim && j !== ny - 1) continue;
        var corner = (i === 0 || i === nx - 1) && (k === 0 || k === nz - 1);
        if (corner && j === ny - 1 && !front) continue;
        var u = (i / (nx - 1) - 0.5) * wide, v = (k / (nz - 1) - 0.5) * deep;
        add(f.x + f.tx * u - f.tz * v, j * 0.9 + 0.3, f.z + f.tz * u + f.tx * v - 3, tooth % 2 ? 0.76 : 0.5);
      }
    });
    for (var g = 0; g <= 70; g++) {
      var f = frameAt(g / 70 * length);
      for (var q = -2; q <= 2; q++) {
        var v = q * 1.2;
        add(f.x - f.tz * v, -1.5 - Math.abs(q) * 0.55, f.z + f.tx * v - 3, 0.01);
      }
    }
    return out;
  }

  /* Cierre: «Para cirujanos dentistas» con letras de 7 cubos de alto, blancas y coral sobre un canto violeta.
     Se mide en cubos de letra; el sombreador la escala para que quepa en cada pantalla. */
  var FONT = {
    A: "01110 10001 10001 11111 10001 10001 10001", C: "01110 10001 10000 10000 10000 10001 01110",
    D: "11110 10001 10001 10001 10001 10001 11110", E: "11111 10000 10000 11110 10000 10000 11111",
    I: "111 010 010 010 010 010 111", J: "00111 00010 00010 00010 00010 10010 01100",
    N: "10001 11001 11001 10101 10011 10011 10001", O: "01110 10001 10001 10001 10001 10001 01110",
    P: "11110 10001 10001 11110 10000 10000 10000", R: "11110 10001 10001 11110 10100 10010 10001",
    S: "01111 10000 10000 01110 00001 00001 11110", T: "11111 00100 00100 00100 00100 00100 00100",
    U: "10001 10001 10001 10001 10001 10001 01110"
  };
  var LINES = [["PARA", 0.6], ["CIRUJANOS", 0.78], ["DENTISTAS", 1.08]];
  var WORD_COLS = 51, WORD_ROWS = 27;
  function words() {
    var out = [];
    LINES.forEach(function (line, row) {
      var glyphs = line[0].split("").map(function (letter) { return FONT[letter].split(" "); });
      var width = glyphs.reduce(function (sum, g) { return sum + g[0].length + 1; }, -1), x = -width / 2 + 0.5;
      glyphs.forEach(function (g) {
        g.forEach(function (bits, y) {
          for (var i = 0; i < bits.length; i++) {
            if (bits.charAt(i) !== "1") continue;
            var up = (WORD_ROWS - 1) / 2 - row * 10 - y;
            out.push([x + i, up, 0, line[1]], [x + i, up, -1.05, 0.04]);
          }
        });
        x += g[0].length + 1;
      });
    });
    return out;
  }

  var SHAPES = [molar(), implant(), arch(), words()];
  var NAMES = ["Odontograma", "Implantología", "Periodontograma", "Orgullo de tu profesión"];
  var SWAY = [0.55, 0.62, 0.16, 0.05]; /* la arcada y el texto se mecen menos para que se lean enteros */
  var COUNT = Math.max.apply(null, SHAPES.map(function (s) { return s.length; }));
  /* Los cubos se emparejan por altura para que cada cambio fluya; los que sobran orbitan apagados. */
  SHAPES = SHAPES.map(function (shape) {
    var sorted = shape.map(function (p) { return { p: p, key: p[1] + rand() * 7 }; })
      .sort(function (a, b) { return a.key - b.key; }).map(function (o) { return o.p; });
    var slots = [], used = 0;
    for (var i = 0; i < COUNT; i++) {
      if (Math.floor((i + 1) * sorted.length / COUNT) > used) { var p = sorted[used++]; slots.push([p[0], p[1], p[2], p[3]]); }
      else {
        var a = rand() * Math.PI * 2, far = 19 + rand() * 20;
        slots.push([Math.cos(a) * far, Math.sin(a) * far * 1.25, -10 - rand() * 80, -1]);
      }
    }
    return slots;
  });

  /* Por cubo: cuatro destinos, el origen en el vacío y su azar. */
  var STRIDE = 23, data = [];
  for (var n = 0; n < COUNT; n++) {
    var angle = rand() * Math.PI * 2, side = rand() < 0.22;
    var radius = side ? 45 + rand() * 40 : 12 + rand() * 110;
    SHAPES.forEach(function (shape) { Array.prototype.push.apply(data, shape[n]); });
    data.push(Math.cos(angle) * radius, Math.sin(angle) * radius * 1.35, side ? -40 + rand() * 55 : -90 - rand() * 270);
    data.push(rand(), rand(), rand(), rand());
  }

  var DUST = 520, dust = [];
  for (var d = 0; d < DUST; d++) {
    dust.push((rand() - 0.5) * 220, (rand() - 0.5) * 300, rand(), rand(), rand(), rand(), rand());
  }

  /* ---------- Sombreadores ---------- */
  var COMMON = [
    "uniform float uTime, uStill, uScale, uDpr, uPush;",
    "uniform vec2 uRes, uCenter, uTilt, uPointer;",
    "const float CAM = 95.0;",
    "mat3 rotY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s, 0.,1.,0., s,0.,c);}",
    "mat3 rotX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0., 0.,c,s, 0.,-s,c);}",
    "mat3 rotAxis(vec3 u,float a){float c=cos(a),s=sin(a),k=1.-c;return mat3(",
    " c+u.x*u.x*k,u.y*u.x*k+u.z*s,u.z*u.x*k-u.y*s,",
    " u.x*u.y*k-u.z*s,c+u.y*u.y*k,u.z*u.y*k+u.x*s,",
    " u.x*u.z*k+u.y*s,u.y*u.z*k-u.x*s,c+u.z*u.z*k);}",
    "vec4 project(vec3 p){",
    "  float w=max(CAM-p.z,6.0)/CAM;",
    "  vec2 px=uCenter+vec2(p.x,-p.y)*uScale/w;",
    "  vec2 ndc=vec2(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2.);",
    "  return vec4(ndc*w, clamp(-p.z/420.,-.99,.99)*w, w);",
    "}"
  ].join("\n");

  /* Recorrido de cada cubo: llega desde el vacío y después viaja entre estructuras por la retícula. */
  var MOTION = [
    "uniform float uIntro, uMix, uSway, uWord; uniform vec4 uFrom, uTo;",
    "in vec4 aShape0; in vec4 aShape1; in vec4 aShape2; in vec4 aShape3; in vec3 aStart; in vec4 aSeed;",
    "struct Cube{vec3 pos; float joined; float flash; float fade; float size; float tone; float word; mat3 body;};",
    "float glide(float k){return k*k*k*(k*(k*6.-15.)+10.);}",
    "vec3 hash3(vec3 p){return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453)-.5;}",
    "Cube cube(){",
    "  vec4 word=vec4(aShape3.xyz*(aShape3.w<0.?1.:uWord), aShape3.w);",
    "  vec4 a=aShape0*uFrom.x+aShape1*uFrom.y+aShape2*uFrom.z+word*uFrom.w;",
    "  vec4 b=aShape0*uTo.x+aShape1*uTo.y+aShape2*uTo.z+word*uTo.w;",
    "  float order=clamp((a.y+15.)/30.,0.,1.)*.6+aSeed.x*.4;",
    "  float m=clamp(uMix*1.5-order*.5,0.,1.);",
    /* Racimo intermedio: se agrupan en bloques de la retícula y se mueven eje por eje. */
    "  vec3 cell=floor((a.xyz+b.xyz)*.5/6.+.5);",
    "  vec3 knot=cell*8.2+hash3(cell+uTo.xyz*7.+uTo.w*21.)*9.;",
    "  knot+=floor(hash3(aSeed.xyz*31.)*3.+.5)*1.35;",
    "  float up=clamp(m*2.,0.,1.), down=clamp(m*2.-1.,0.,1.);",
    "  vec3 first=vec3(glide(clamp(up*1.5,0.,1.)),glide(clamp(up*1.5-.25,0.,1.)),glide(clamp(up*1.5-.5,0.,1.)));",
    "  vec3 second=vec3(glide(clamp(down*1.5-.5,0.,1.)),glide(clamp(down*1.5,0.,1.)),glide(clamp(down*1.5-.25,0.,1.)));",
    "  vec3 body=mix(mix(a.xyz,knot,first),b.xyz,second);",
    "  float moving=sin(m*3.14159);",
    "  float awakeA=step(0.,a.w), awakeB=step(0.,b.w);",
    "  float awake=mix(awakeA,awakeB,glide(m));",
    "  body+=(1.-awake)*vec3(sin(uTime*.3+aSeed.y*6.3),cos(uTime*.25+aSeed.z*6.3),0.)*2.2*(1.-uStill);",
    "  body*=1.+.01*sin(uTime*1.7+body.y*.22)*(1.-uStill);",
    "  float begin=.2+clamp((a.y+15.)/30.,0.,1.)*1.7+aSeed.x*1.1, len=1.7+aSeed.y*.9;",
    "  float inK=clamp((uIntro-begin)/len,0.,1.);",
    "  float e=mix(1.-pow(1.-inK,3.2),1.,uStill);",
    "  float away=1.-e;",
    "  mat3 turn=rotX(-.09+uTilt.y*.22)*rotY((sin(uTime*.36)*uSway+uTilt.x*.42)*(1.-uStill)+uStill*.28);",
    "  vec3 home=turn*body;",
    "  vec3 p=mix(aStart,home,e);",
    "  p=rotY(away*away*(2.2+aSeed.z*1.6))*p;",
    "  vec2 gap=p.xy-uPointer;",
    "  float near=exp(-dot(gap,gap)/26.)*uPush*e;",
    "  p+=vec3(normalize(gap+vec2(.001))*near*3.4, near*7.);",
    "  Cube k;",
    "  k.pos=p; k.joined=e*(1.-moving*.85);",
    "  float landed=uIntro-(begin+len*.78);",
    "  float arrived=(m-.97)*14.;",
    "  k.flash=(exp(-landed*landed*22.)+exp(-arrived*arrived)*step(.001,uMix)*awakeB*.55)*(1.-uStill)+near*.8;",
    "  k.size=mix(.27+aSeed.w*.16,.84,awake)*mix(1.,.72+step(.82,aSeed.w)*1.1,moving);",
    "  k.size=mix(.28+aSeed.w*.3,k.size,e)*(1.+k.flash*.14);",
    /* En el texto cada cubo mide lo que su punto de letra. */
    "  k.word=mix(uFrom.w,uTo.w,glide(m))*awake;",
    "  k.size*=mix(1.,uWord*1.08,k.word);",
    "  k.fade=mix(smoothstep(0.,.16,inK),1.,uStill)*mix(smoothstep(-330.,-30.,p.z),1.,e*e)*mix(.38,1.,awake);",
    "  k.tone=mix(a.w<0.?aSeed.z:a.w, b.w<0.?aSeed.z:b.w, glide(m));",
    "  vec3 axis=normalize(aSeed.yzw-.5+vec3(.001));",
    /* En vuelo giran libres desde el vacío; al reconfigurarse dan cuartos de vuelta, como bloques. */
    "  float quarter=1.5708*(glide(up)+glide(down))*step(.45,aSeed.y);",
    "  vec3 hinge=aSeed.w<.33?vec3(1.,0.,0.):aSeed.w<.66?vec3(0.,1.,0.):vec3(0.,0.,1.);",
    "  k.body=turn*rotAxis(axis,away*(5.+aSeed.w*7.))*rotAxis(hinge,quarter);",
    "  return k;",
    "}"
  ].join("\n");

  var CUBE_VS = [
    "#version 300 es", "precision highp float;", COMMON, MOTION,
    "in vec3 aCorner; in vec3 aNormal; in vec2 aUv;",
    "out vec2 vUv; out vec4 vColor; out float vEdge; out float vBlur;",
    "void main(){",
    "  Cube k=cube();",
    "  vec3 n=k.body*aNormal;",
    "  vec3 p=k.pos+k.body*(aCorner*k.size*.5);",
    "  gl_Position=project(p);",
    /* Gama de la marca: esmeralda, menta, pálido, hielo. */
    "  float t=clamp(k.tone+(aSeed.z-.4)*.2*(1.-.8*k.word),0.,1.);",
    "  vec3 base=mix(vec3(.43,.31,.58),vec3(.62,.57,.80),smoothstep(0.,.42,t));",
    "  base=mix(base,vec3(.91,.89,.96),smoothstep(.42,.74,t));",
    "  base=mix(base,vec3(.96,.58,.40),smoothstep(.80,1.,t));",
    /* Tres luces de estudio: principal cálida, relleno turquesa y contraluz violeta. */
    "  float light=max(dot(n,normalize(vec3(-.45,.62,.70))),0.);",
    "  float fill=max(dot(n,normalize(vec3(.85,-.1,.45))),0.);",
    "  float back=max(dot(n,normalize(vec3(.55,.35,-.75))),0.);",
    "  vec3 col=base*(.20+.82*light)+vec3(.24,.10,.38)*fill*.55+vec3(.85,.40,.24)*back*.55;",
    "  col*=mix(1.,mix(.45,1.,smoothstep(-9.,6.,k.pos.z)),k.joined);",
    "  float sweepY=19.-mod(uTime*13.,70.);",
    "  float sweep=exp(-pow((k.pos.y-sweepY)/1.7,2.))*smoothstep(.96,1.,k.joined)*smoothstep(.2,.5,uSway)*(1.-uStill);",
    /* Sobre el texto pasa un brillo en diagonal, y casi no se destella para que se lea. */
    "  float shine=exp(-pow((k.pos.x+k.pos.y*.5-(mod(uTime*15.,80.)-40.))/1.4,2.))*k.word*(1.-uStill);",
    "  col+=vec3(1.,.68,.50)*(k.flash*.55*(1.-.7*k.word)+sweep*.40+shine*.38);",
    "  col*=mix(1.,1.42,k.word);",
    /* Profundidad de campo: lo que está lejos del plano de enfoque se ve suave. */
    "  vBlur=clamp((abs(k.pos.z)-13.)/70.,0.,.75);",
    "  vColor=vec4(col,k.fade); vUv=aUv; vEdge=light;",
    "}"
  ].join("\n");

  var CUBE_FS = [
    "#version 300 es", "precision highp float;",
    "in vec2 vUv; in vec4 vColor; in float vEdge; in float vBlur; out vec4 outColor;",
    "void main(){",
    "  vec2 q=abs(vUv)-vec2(.82);",
    "  float dist=length(max(q,0.))-.18;",
    "  float aa=max(fwidth(dist),.001)+vBlur*.45;",
    "  float shape=1.-smoothstep(-aa,aa*.35,dist);",
    "  if(shape<.12||vColor.a<.01) discard;",
    "  float bevel=smoothstep(-.17,-.015,dist)*(1.-vBlur);",
    "  vec3 col=vColor.rgb*(1.04-.16*(vUv.y*.5+.5)+.07*vUv.x)+vec3(.55,.45,.76)*bevel*(vUv.y<0.?-.14:.34)*(.4+vEdge);",
    "  float a=vColor.a*shape;",
    "  outColor=vec4(col*a,a);",
    "}"
  ].join("\n");

  var GLOW_VS = [
    "#version 300 es", "precision highp float;", COMMON, MOTION,
    "out vec4 vColor;",
    "void main(){",
    "  Cube k=cube();",
    "  vec4 pos=project(k.pos);",
    "  gl_Position=pos;",
    "  gl_PointSize=min(uScale*uDpr*mix(3.6,3.0,k.joined)/pos.w,96.);",
    "  float strength=mix(.060,.018,k.joined)+k.flash*.13;",
    "  vColor=vec4(mix(vec3(.58,.40,.86),vec3(.90,.52,.50),k.word),strength*(1.+.7*k.word)*k.fade);",
    "}"
  ].join("\n");

  var DUST_VS = [
    "#version 300 es", "precision highp float;", COMMON,
    "in vec3 aStart; in vec4 aSeed; out vec4 vColor;",
    "void main(){",
    "  vec3 aTarget=aStart;",
    "  float travel=fract(aTarget.z+uTime*(.012+aSeed.y*.02)*(1.-uStill));",
    "  vec3 p=vec3(aTarget.xy,-340.+travel*390.);",
    "  p.xy+=uTilt*vec2(-7.,5.)*travel;",
    "  vec4 pos=project(p);",
    "  gl_Position=pos;",
    "  gl_PointSize=clamp(uScale*uDpr*(.20+aSeed.z*.34)/pos.w,1.,14.);",
    "  float twinkle=.7+.3*sin(uTime*(1.+aSeed.w*2.)+aSeed.x*6.3);",
    "  vColor=vec4(mix(vec3(.96,.62,.45),vec3(.72,.66,.98),aSeed.w),sin(travel*3.14159)*.55*twinkle);",
    "}"
  ].join("\n");

  var POINT_FS = [
    "#version 300 es", "precision highp float;",
    "in vec4 vColor; out vec4 outColor;",
    "void main(){",
    "  vec2 q=gl_PointCoord*2.-1.;",
    "  float f=max(0.,1.-dot(q,q)); f*=f;",
    "  outColor=vec4(vColor.rgb*vColor.a*f,0.);",
    "}"
  ].join("\n");

  var UNIFORMS = ["uTime", "uStill", "uScale", "uDpr", "uPush", "uRes", "uCenter", "uTilt", "uPointer", "uIntro", "uMix", "uFrom", "uTo", "uSway", "uWord"];
  var programs = {};

  function compile(type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var uniforms = {};
    UNIFORMS.forEach(function (name) { uniforms[name] = gl.getUniformLocation(p, name); });
    return { id: p, uniforms: uniforms };
  }
  function buffer(values) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
    return b;
  }
  function attribute(p, name, size, stride, offset, divisor) {
    var at = gl.getAttribLocation(p.id, name);
    if (at < 0) return;
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(at, divisor);
  }
  function instanced(p, b, divisor) {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    attribute(p, "aShape0", 4, STRIDE, 0, divisor);
    attribute(p, "aShape1", 4, STRIDE, 4, divisor);
    attribute(p, "aShape2", 4, STRIDE, 8, divisor);
    attribute(p, "aShape3", 4, STRIDE, 12, divisor);
    attribute(p, "aStart", 3, STRIDE, 16, divisor);
    attribute(p, "aSeed", 4, STRIDE, 19, divisor);
  }
  function vao(setup) {
    var v = gl.createVertexArray();
    gl.bindVertexArray(v);
    setup();
    gl.bindVertexArray(null);
    return v;
  }

  function init() {
    programs.cube = program(CUBE_VS, CUBE_FS);
    programs.glow = program(GLOW_VS, POINT_FS);
    programs.dust = program(DUST_VS, POINT_FS);
    var mesh = [];
    [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].forEach(function (n) {
      var u = n[0] ? [0, 0, -n[0]] : n[1] ? [n[1], 0, 0] : [n[2], 0, 0];
      var v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (q) {
        for (var i = 0; i < 3; i++) mesh.push(n[i] + u[i] * q[0] + v[i] * q[1]);
        mesh.push(n[0], n[1], n[2], q[0], q[1]);
      });
    });
    var meshBuffer = buffer(mesh), cubeBuffer = buffer(data), dustBuffer = buffer(dust);
    programs.cube.vao = vao(function () {
      gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
      attribute(programs.cube, "aCorner", 3, 8, 0, 0);
      attribute(programs.cube, "aNormal", 3, 8, 3, 0);
      attribute(programs.cube, "aUv", 2, 8, 6, 0);
      instanced(programs.cube, cubeBuffer, 1);
    });
    programs.glow.vao = vao(function () { instanced(programs.glow, cubeBuffer, 0); });
    programs.dust.vao = vao(function () {
      gl.bindBuffer(gl.ARRAY_BUFFER, dustBuffer);
      attribute(programs.dust, "aStart", 3, 7, 0, 0);
      attribute(programs.dust, "aSeed", 4, 7, 3, 0);
    });
  }

  /* ---------- Medidas, puntero y ciclo ---------- */
  var view = { w: 0, h: 0, dpr: 1, cx: 0, cy: 0, scale: 8, word: 0.6 };
  var tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  var finger = { x: 0, y: 0, push: 0, target: 0 };
  var clock = 0, last = 0, frame = 0, visible = true, lost = false, named = -1;
  var label = scene.querySelector(".void-name");

  /* Guion: el diente se arma, se queda, y luego se reconfigura en cada estructura. */
  var INTRO = 4.8, MORPH = 3.2, HOLD = [4.6, 3.4, 3.8, 6];
  var LOOP = HOLD.reduce(function (sum, hold) { return sum + hold + MORPH; }, 0);
  function stage(time) {
    if (still.matches || time < INTRO) return { from: 0, to: 0, mix: 0 };
    var t = (time - INTRO) % LOOP;
    for (var i = 0; i < HOLD.length; i++) {
      if (t < HOLD[i]) return { from: i, to: i, mix: 0 };
      t -= HOLD[i];
      if (t < MORPH) return { from: i, to: (i + 1) % HOLD.length, mix: t / MORPH };
      t -= MORPH;
    }
    return { from: 0, to: 0, mix: 0 };
  }
  function one(index) { return SHAPES.map(function (shape, i) { return i === index ? 1 : 0; }); }

  function measure() {
    var box = canvas.getBoundingClientRect(), spot = anchor.getBoundingClientRect();
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = box.width; view.h = box.height;
    view.cx = spot.left - box.left + spot.width / 2;
    view.cy = spot.top - box.top + spot.height / 2;
    view.scale = Math.max(2, Math.min(spot.width / (COLS + 10), spot.height / (ROWS + 3)));
    view.word = Math.min(spot.width * 0.97 / WORD_COLS, spot.height * 0.9 / WORD_ROWS) / view.scale;
    var w = Math.round(view.w * view.dpr), h = Math.round(view.h * view.dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function pass(p, time, now) {
    gl.useProgram(p.id);
    var u = p.uniforms;
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uStill, still.matches ? 1 : 0);
    gl.uniform1f(u.uScale, view.scale);
    gl.uniform1f(u.uDpr, view.dpr);
    gl.uniform1f(u.uPush, finger.push);
    gl.uniform2f(u.uRes, view.w, view.h);
    gl.uniform2f(u.uCenter, view.cx, view.cy);
    gl.uniform2f(u.uTilt, tilt.x, tilt.y);
    gl.uniform2f(u.uPointer, finger.x, finger.y);
    gl.uniform1f(u.uIntro, still.matches ? 60 : clock);
    gl.uniform1f(u.uMix, now.mix);
    gl.uniform4fv(u.uFrom, one(now.from));
    gl.uniform4fv(u.uTo, one(now.to));
    gl.uniform1f(u.uWord, view.word);
    var blend = now.mix * now.mix * (3 - 2 * now.mix);
    gl.uniform1f(u.uSway, SWAY[now.from] + (SWAY[now.to] - SWAY[now.from]) * blend);
    gl.bindVertexArray(p.vao);
  }

  function draw() {
    var time = still.matches ? 6 : clock;
    var now = stage(clock);
    var shown = now.mix > 0.5 ? now.to : now.from;
    /* Quieto, el rótulo conserva el mensaje escrito en la página. */
    if (label && !still.matches && shown !== named) { named = shown; label.textContent = NAMES[shown]; }
    if (label) label.style.opacity = (still.matches ? 1 : clock < 3.2 ? 0 : Math.abs(now.mix > 0 ? now.mix * 2 - 1 : 1)).toFixed(2);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);

    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE);
    pass(programs.dust, time, now); gl.drawArrays(gl.POINTS, 0, DUST);
    pass(programs.glow, time, now); gl.drawArrays(gl.POINTS, 0, COUNT);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    pass(programs.cube, time, now); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, COUNT);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  function tick(now) {
    frame = 0;
    if (lost || !visible || document.hidden) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    clock += dt;
    var ease = 1 - Math.pow(0.02, dt);
    tilt.x += (tilt.tx - tilt.x) * ease; tilt.y += (tilt.ty - tilt.y) * ease;
    finger.push += (finger.target - finger.push) * ease;
    draw();
    if (!still.matches) frame = requestAnimationFrame(tick);
  }
  function wake() { last = 0; if (!frame) frame = requestAnimationFrame(tick); }

  function point(event) {
    var box = canvas.getBoundingClientRect();
    var x = event.clientX - box.left, y = event.clientY - box.top;
    finger.x = (x - view.cx) / view.scale;
    finger.y = (view.cy - y) / view.scale;
    finger.target = 1;
    tilt.tx = Math.max(-1, Math.min(1, (x / view.w) * 2 - 1));
    tilt.ty = Math.max(-1, Math.min(1, (y / view.h) * 2 - 1));
  }
  function release() { finger.target = 0; tilt.tx = 0; tilt.ty = 0; }

  try { init(); } catch (error) { console.warn("Portada: se muestra el diente fijo.", error); return; }

  scene.addEventListener("pointermove", point, { passive: true });
  scene.addEventListener("pointerdown", point, { passive: true });
  scene.addEventListener("pointerleave", release, { passive: true });
  scene.addEventListener("pointercancel", release, { passive: true });
  scene.addEventListener("pointerup", function (e) { if (e.pointerType !== "mouse") release(); }, { passive: true });
  document.addEventListener("visibilitychange", wake);
  if (still.addEventListener) still.addEventListener("change", wake);
  if ("ResizeObserver" in window) new ResizeObserver(function () { measure(); wake(); }).observe(scene);
  else window.addEventListener("resize", function () { measure(); wake(); });
  if ("IntersectionObserver" in window) new IntersectionObserver(function (entries) {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) wake();
  }).observe(scene);
  canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); lost = true; scene.classList.remove("is-live"); });
  canvas.addEventListener("webglcontextrestored", function () { lost = false; init(); scene.classList.add("is-live"); wake(); });

  measure();
  scene.classList.add("is-live");
  wake();
})();
