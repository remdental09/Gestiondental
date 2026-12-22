const { createRequire } = require("node:module");
const load = createRequire(
  require("node:path").resolve(
    process.env.NIZA_BROWSER_MODULES || ".",
    "package.json",
  ),
);
const { chromium } = load("playwright");
const assert = require("node:assert/strict");
const bundle = load("esbuild").buildSync({
  stdin: {
    contents:
      'import * as api from "./lib/niza-native";import {targetList} from "./lib/niza-targets";Object.assign(window,api,{targetList})',
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
}).outputFiles[0].text;
(async () => {
  const browser = await chromium.launch({
    channel: process.env.NIZA_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const requests = [];
    p.on("request", (r) => requests.push(r.url()));
    await p.setContent(
      '<body style="height:5000px"><button style="position:fixed;left:650px;top:380px;width:90px;height:40px" onclick="window.hits++;this.textContent=\'Listo\'">Ver</button></body>',
    );
    await p.addScriptTag({ content: bundle });
    const result = await p.evaluate(async () => {
      window.hits = 0;
      let screen = { section: "Inicio" };
      const engine = nativeEngine({
        screen: () => screen,
        blocked: () => false,
        navigate: (n) => {
          screen = n;
          return true;
        },
        notice: () => {},
        live() {
          throw Error();
        },
      });
      const checks = [],
        times = [];
      for (const s of orders) {
        const t = performance.now();
        const ok = await engine.hear("niza " + s, 1);
        times.push(Math.round(performance.now() - t));
        if (s === "sigue bajando") await new Promise((r) => setTimeout(r, 450));
        const y = scrollY;
        if (s === "detente") await new Promise((r) => setTimeout(r, 500));
        checks.push([
          ok,
          scrollY,
          document.documentElement.style.zoom,
          screen.section,
          hits,
          y === scrollY,
        ]);
      }
      const probe = async (s, c = 1) => engine.hear(s, c);
      const negative = [
        await probe("baja"),
        await probe("niza sube", 0.2),
        await probe("la agenda"),
        await probe("niza consulta"),
      ];
      if (negative.some(Boolean)) throw Error("Activación accidental");
      document.body.innerHTML =
        '<button disabled>Desactivado</button><button hidden>Oculto</button><button onclick="window.hits++">Eliminar ficha</button><button onclick="window.hits++;this.textContent=\'Abierto\'">Abrir</button>';
      window.scrollTo(0, 0);
      await probe("niza muestra los números");
      if (document.querySelectorAll("b").length !== 2)
        throw Error("Numeración");
      await probe("niza pulsa el número uno");
      if (hits !== 1) throw Error("Acción sin confirmar");
      engine.stop();
      await probe("niza confirmo");
      if (hits !== 1) throw Error("Confirmación caducada");
      document.body.innerHTML =
        "<button>Ver</button>".repeat(30) +
        '<label>Ciudad<input value="secreto"/></label><select aria-label="Comuna"><option>A</option></select><textarea aria-label="Nota"></textarea><input type="password">';
      if (await probe("niza señala ver")) throw Error("Nombre repetido");
      if (document.querySelectorAll("b").length !== 33)
        throw Error("Campos y numeración");
      if (
        !(await probe("nisa señala el número treinta y uno")) ||
        !document.querySelector("input[data-niza-pointed]") ||
        hits !== 1
      )
        throw Error("Señalar campo");
      if (
        !(await probe("niza enfoca el campo ciudad")) ||
        document.activeElement.value !== "secreto"
      )
        throw Error("Foco");
      if (await probe("niza señala secreto"))
        throw Error("Valor usado como nombre");
      document.querySelector("button").textContent = "Otro";
      if (await probe("niza pulsa el número uno"))
        throw Error("Destino cambiado");
      engine.stop();
      document.body.innerHTML =
        '<button>Inicio</button><section aria-label="Ingreso"><button>Ver</button></section><section aria-label="Agenda"><button>Ver</button></section><select aria-label="Estado"><option>Otro</option><option>Alta</option></select><input disabled><input type=hidden><input type=password value="clave"><input type=file><div style="height:1100px"></div><input aria-label="Dirección (opcional)">';
      await probe("niza muestra los números");
      if (
        !(await probe("niza señala el botón ver en agenda")) ||
        !document.querySelector("[aria-label=Agenda] button[data-niza-pointed]")
      )
        throw Error("Señaló otra sección");
      if (
        !(await probe("niza señala alta")) ||
        document.querySelector("select").selectedIndex !== 0
      )
        throw Error("Opción de lista");
      if (
        (await probe("niza enfoca el número seis")) ||
        (await probe("niza pulsa el número siete")) ||
        (await probe("niza señala clave"))
      )
        throw Error("Control protegido");
      if (!(await probe("niza señala el campo número cinco")))
        throw Error("Campo fuera de vista");
      await new Promise((r) => setTimeout(r, 650));
      const address = document.querySelector("[aria-label^=Direc]");
      if (
        address.getBoundingClientRect().top > innerHeight ||
        !address.hasAttribute("data-niza-pointed")
      )
        throw Error("Desplazamiento");
      if (
        !(await probe("niza enfoca el campo direccion opcional")) ||
        document.activeElement !== address
      )
        throw Error("Nombre con signos");
      if (await probe("niza señala el botón número cinco"))
        throw Error("Tipo incorrecto");
      const replacement = address.cloneNode();
      replacement.removeAttribute("data-niza-pointed");
      address.replaceWith(replacement);
      await new Promise((r) => setTimeout(r, 470));
      if (
        (await probe("niza señala el número cinco")) ||
        replacement.hasAttribute("data-niza-pointed")
      )
        throw Error("Número reasignado");
      if (
        !(await probe("niza señala el número ocho")) ||
        !replacement.hasAttribute("data-niza-pointed")
      )
        throw Error("Control dinámico");
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div role="dialog" aria-modal="true"><button>Salir</button></div>',
      );
      if (await probe("niza señala inicio")) throw Error("Atravesó un diálogo");
      engine.stop();
      document.body.innerHTML =
        '<button>Ver</button><button id="second">Ver</button><button id="piece">Pieza 1.6</button><input aria-label="Número de teléfono">';
      await probe("niza muestra los números");
      for (const [label, selector] of [
        ["botón ver coincidencia dos", "#second"],
        ["botón pieza uno punto seis", "#piece"],
        ["campo número de teléfono", "input"],
      ]) {
        if (
          !(await probe("niza señala el " + label)) ||
          !document.querySelector(selector + "[data-niza-pointed]")
        )
          throw Error("Destino incorrecto para " + label);
      }
      engine.stop();
      document.body.innerHTML = "<button>A</button>";
      const one = probe("niza baja y luego amplía");
      await probe("detente");
      await one;
      if (document.documentElement.style.zoom)
        throw Error("Secuencia no cancelada");
      const again = probe("niza amplía");
      if (await probe("niza amplía")) throw Error("Duplicado");
      await again;
      engine.dispose();
      let chosen,
        people = [
          { id: 1, name: "Ana Pérez" },
          { id: 2, name: "Ana Pérez" },
        ];
      const byName = nativeEngine({
        patients: () => people,
        blocked: () => false,
        screen: () => chosen ?? { section: "Inicio" },
        notice: () => {},
        live() {
          throw Error("Live");
        },
        navigate: (n) => {
          chosen = n;
          return true;
        },
      });
      for (const phrase of [
        "nisa revisa",
        "niza ingresa al odontograma",
        "niza abre el odontograma de Ana Pérez",
        "niza abre el periodontograma de Ana",
        "nisa revisa la ficha de Ana Pérez",
        "niza revisa el paciente Carlos Soto",
        "niza revisa la ficha de Ana",
      ]) {
        if ((await byName.hear(phrase, 1)) || chosen)
          throw Error("Abrió una ficha incierta");
      }
      people.pop();
      await byName.hear("Nisa", 1);
      if (
        !(await byName.hear("revisa la ficha de Ana Pérez", 1)) ||
        chosen.patientId !== 1
      )
        throw Error("Nombre con pausa");
      for (const [command, tab] of [
        ["niza ingresa al o don to grama", "odontograma"],
        ["niza abre el peri o don to grama", "periodontograma"],
        ["niza entra a endodoncia", "endodoncia"],
        ["niza anda a ortodoncia", "ortodoncia"],
        ["niza abre im planta logia", "implantologia"],
        ["niza imagen o logia", "imagenes"],
        ["niza entra al historial", "historial"],
        ["niza ingresa al cad cam", "cadcam"],
        ["niza abre productos", "productos"],
        ["niza abre la pestaña de pagos", "pagos"],
        ["niza entra a la pestaña de presupuestos", "presupuestos"],
        ["niza abre la pestaña de aranceles", "aranceles"],
        ["niza ingresa a evoluciones", "evoluciones"],
      ]) {
        if (
          !(await byName.hear(command, 1)) ||
          chosen.patientId !== 1 ||
          chosen.tab !== tab
        )
          throw Error("No llegó a la pestaña de la misma ficha: " + command);
      }
      await byName.hear("Niza", 1);
      if (
        !(await byName.hear("entra al odontograma", 1)) ||
        chosen.tab !== "odontograma"
      )
        throw Error("Pausa antes de entrar al odontograma");
      chosen = undefined;
      if (
        !(await byName.hear("niza abre el o don to grama de Ana Pérez", 1)) ||
        chosen.patientId !== 1 ||
        chosen.tab !== "odontograma"
      )
        throw Error("No reconoció ficha y pestaña juntas");
      byName.dispose();
      return { checks, times };
    });
    console.log(result, requests);
    const a = result.checks;
    assert(a.every((x) => x[0]));
    assert(a[0][1] > 0 && a[1][1] === 0 && a[2][1] > 0 && a[3][5]);
    assert(
      a[4][2] === "1.25" &&
        !a[5][2] &&
        a[7][4] === 1 &&
        a[8][3] === "Agenda" &&
        a[9][3] === "Inicio",
    );
    await p.setContent(`<style>label{display:inline-block;position:relative;width:70px;height:36px}input{opacity:0;position:absolute;inset:0}</style>
      <div role="listbox" aria-label="Sin resultados" style="height:0"></div><a href="/" style="display:block;width:0;height:0"></a>
      <fieldset class="hq"><legend>Pregunta de prueba</legend><div class="yn">
        <label><input type="radio" name="test"><span>Sí</span></label>
        <label><input type="radio" name="test" disabled><span>No</span></label>
        <label hidden style="display:none"><input type="radio" name="test"><span>Oculta</span></label>
      </div></fieldset>
      <label data-testid="signature-ink-otro"><input type="color" aria-label="Elegir otro color"></label>
      <label><input type="text" value="privado"></label>`);
    await p.evaluate(async () => {
      const engine = nativeEngine({
        screen: () => ({ section: "Inicio" }),
        blocked: () => false,
        navigate: () => false,
        notice() {},
        live() {
          throw Error("Live");
        },
      });
      await engine.hear("niza muestra los números", 1);
      for (const [index, name] of ["sí", "elegir otro color"].entries()) {
        const label = document.querySelectorAll("label")[index ? 3 : 0];
        for (const target of ["campo " + name, "número " + (index + 1)]) {
          label.removeAttribute("data-niza-pointed");
          if (
            !(await engine.hear("niza señala el " + target, 1)) ||
            !label.hasAttribute("data-niza-pointed")
          )
            throw Error("Sin señalar " + name);
        }
        if (await engine.hear("niza pulsa el número " + (index + 1), 1))
          throw Error("Etiqueta activada");
      }
      if (
        (await engine.hear("niza señala el número 3", 1)) ||
        document.querySelector("input:checked")
      )
        throw Error("Opción no disponible");
      engine.dispose();
    });
    await p.setContent(`<button>Agenda</button>
      <div data-niza-results>
        <button data-niza-guide-result="Agenda">Abrir agenda</button>
        <button>Ajeno a la guía</button>
      </div><input aria-label="Fecha" value="valor privado">`);
    await p.evaluate(async () => {
      let names = [];
      const engine = nativeEngine({
        screen: () => ({ section: "Inicio" }),
        blocked: () => false,
        navigate: () => false,
        notice() {},
        vocabulary(next) {
          names = next;
        },
        live() {
          throw Error("Live");
        },
      });
      const row = document.querySelector("[data-niza-guide-result]");
      let clicks = 0;
      row.onclick = () => {
        clicks++;
      };
      await engine.hear("niza muestra los números", 1);
      const local = JSON.parse(grammar([], names));
      if (
        !local.includes("niza señala el botón resultado de guía agenda") ||
        local.some(
          (t) =>
            t.includes("valor privado") ||
            (t.includes("resultado de guía") && !t.startsWith("niza señala ")),
        )
      )
        throw Error("Vocabulario de señalamiento incorrecto");
      if (
        targetList({ includeResults: false }).length !== 2 ||
        targetList().length !== 3
      )
        throw Error("La guía se incluyó en su propio listado");
      for (const [command, el] of [
        ["botón agenda", document.querySelector("button")],
        ["número 2", document.querySelector("input")],
        ["botón resultado de guía agenda", row],
        ["número 3", row],
      ]) {
        el.removeAttribute("data-niza-pointed");
        if (
          !(await engine.hear("niza señala el " + command, 1)) ||
          !el.hasAttribute("data-niza-pointed")
        )
          throw Error("Destino incorrecto " + command);
      }
      if (
        (await engine.hear("niza pulsa el número 3", 1)) ||
        (await engine.hear("niza enfoca el botón resultado de guía agenda", 1))
      )
        throw Error("La fila solo permite señalar");
      row.dataset.nizaGuideResult = "Pacientes";
      if (clicks || (await engine.hear("niza señala el número 3", 1)))
        throw Error("Se reutilizó un número después de filtrar");
      engine.dispose();
    });
    await p.setContent(
      '<button>Hoy</button><input type="date" aria-label="Fecha">',
    );
    await p.evaluate(async () => {
      const engine = nativeEngine({
        screen: () => ({ section: "Agenda" }),
        blocked: () => false,
        navigate: () => false,
        notice() {},
        live() {
          throw Error("Live");
        },
      });
      const heard = (s, c = 1) => engine.hear(s, c);
      const expectPoint = async (phrase, selector) => {
        const el = document.querySelector(selector);
        el.removeAttribute("data-niza-pointed");
        if (!(await heard(phrase)) || !el.hasAttribute("data-niza-pointed"))
          throw Error("No se señaló tras la pausa: " + phrase);
      };
      if (await heard("señala el campo fecha")) throw Error("Sin activación");
      await heard("Nisa");
      await expectPoint("señala el campo fecha", "input");
      await heard("Niza");
      if (!(await heard("muestra los números")))
        throw Error("Faltan números tras la pausa");
      await heard("Niza");
      await expectPoint("señala el número uno", "button");
      if (await heard("señala el campo fecha"))
        throw Error("Reutilizó la activación");
      await heard("Niza");
      if (await heard("pulsa el número uno"))
        throw Error("Clic tras activación aislada");
      await heard("Niza");
      engine.stop();
      if (await heard("señala el botón hoy"))
        throw Error("Activación después de detener");
      if (await heard("Niza señala el botón hoy", 0.4))
        throw Error("Confianza baja");
      await expectPoint("Niza señala el botón hoy", "button");
      engine.dispose();
    });
    await p.setContent(
      '<div data-tooth-cell="21"><button aria-pressed="false">2.1</button></div><div data-tooth-cell="36"><button aria-pressed="true">3.6</button></div><input aria-label="Estado general">',
    );
    await p.evaluate(async () => {
      let screen = { section: "Inicio" },
        blocked = false,
        allow = true;
      const visits = [];
      const engine = nativeEngine({
        screen: () => screen,
        blocked: () => blocked,
        notice() {},
        live() {
          throw Error("Live");
        },
        navigate(n) {
          visits.push(n);
          if (!allow) return false;
          screen = { section: "Ficha clínica", ...n };
          document
            .querySelectorAll("[data-tooth-cell]")
            .forEach((cell) =>
              cell
                .querySelector("button")
                .setAttribute(
                  "aria-pressed",
                  String(Number(cell.dataset.toothCell) === n.tooth),
                ),
            );
          return true;
        },
      });
      const hear = (s, conf = 1) => engine.hear(s, conf);
      if (await hear("Niza anda a la pieza 2.1")) throw Error("Sin ficha");
      screen = { section: "Ficha clínica", patientId: 2, tab: "evoluciones" };
      if (await hear("anda a la pieza dos punto uno"))
        throw Error("Sin activación");
      blocked = true;
      if (await hear("Niza ve a la pieza 3.6"))
        throw Error("Edición pendiente");
      blocked = false;
      if (await hear("Niza ve a la pieza 2.1", 0.45))
        throw Error("Confianza baja");
      for (const s of [
        "pieza dos uno",
        "anda a la pieza dos punto nueve",
        "pieza 33",
        "pieza 5.7",
        "pieza 2.1 y pulsa el número uno",
      ]) {
        if (await hear("Niza " + s)) throw Error("Pieza ambigua: " + s);
      }
      if (visits.length) throw Error("Navegación sin validar");
      await hear("Nisa");
      if (
        !(await hear("anda a la pieza dos punto uno")) ||
        visits[0]?.patientId !== 2 ||
        visits[0]?.tooth !== 21 ||
        visits[0]?.tab !== "odontograma"
      )
        throw Error("No abrió 2.1 en la ficha correcta");
      if (
        !(await hear("Niza señala la pieza 3.6")) ||
        visits.length !== 1 ||
        !document.querySelector(
          '[data-tooth-cell="36"] [data-niza-pointed][aria-pressed="false"]',
        )
      )
        throw Error("Señalar no debe seleccionar");
      await hear("Niza muestra los números");
      const fieldNumber =
        targetList().indexOf(document.querySelector("input")) + 1;
      if (
        !(await hear("Niza señala el campo número " + fieldNumber)) ||
        !document.querySelector("input[data-niza-pointed]")
      )
        throw Error("Campo por número");
      if (
        !(await hear("Niza señala el campo estado general")) ||
        (await hear("Niza señala el botón número " + fieldNumber))
      )
        throw Error("Confundió botón y campo");
      if (
        !(await hear("Niza anda a la pieza treinta")) ||
        visits.at(-1).tooth !== 36
      )
        throw Error("Numeración chilena");
      if (
        !(await hear("Niza anada a la pieza 2.1")) ||
        visits.at(-1).tooth !== 21
      )
        throw Error("Orden escrita");
      allow = false;
      if (await hear("Niza anda al diente 3.6"))
        throw Error("Navegación denegada");
      engine.dispose();
    });
    assert.deepEqual(requests, []);
  } finally {
    await browser.close();
  }
})();
