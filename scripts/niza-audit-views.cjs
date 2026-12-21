// Sólo escenarios de Playwright. El árbol y los diálogos pertenecen a Home.
// Los estados sintéticos sustituyen datos y resultados de servicios, nunca el marcado.
const day = "2026-12-21",
  stamp = day + "T13:00:00.000Z";
const lite = { id: 1, name: "Ana Pérez", phone: "", rut: "" };
const note = {
  id: 11,
  patientId: 1,
  date: day,
  clinicalDate: day,
  recordedAt: stamp,
  title: "Registro de ensayo",
  body: "Prueba de interfaz",
  diagnoses: [],
  status: "active",
};
const item = {
  label: "Prestación de ensayo",
  amount: 50000,
  quantity: 1,
  unitPrice: 50000,
  phase: "Fase 1",
  tooth: 16,
  teeth: [16],
  discountPercent: 0,
};
const budget = {
  id: 1,
  patientId: 1,
  title: "Plan de ensayo",
  items: [
    item,
    {
      ...item,
      label: "Segunda prestación",
      phase: "Fase 2",
      doneOn: day,
      status: "done",
    },
  ],
  status: "Pendiente",
  date: day,
  createdOn: day,
  isAlternative: false,
  parentBudgetId: null,
  mine: true,
  editable: true,
};
const payment = {
  id: 1,
  patientId: 1,
  patientName: lite.name,
  budgetId: 1,
  amount: 10000,
  method: "efectivo",
  paidOn: day,
  date: day,
  createdAt: stamp,
  concept: "Prueba",
};
const appt = {
  id: 1,
  key: "app:1",
  source: "app",
  day,
  start: "10:00",
  time: "10:00",
  minutes: 30,
  professional: "Marta Silva",
  professionalId: 1,
  patientId: 1,
  patientName: lite.name,
  phone: "",
  reason: "Prueba",
  boxId: 1,
  status: "agendada",
  arrivedAt: null,
  inBoxAt: null,
  doneAt: null,
};
const cases = {
  budgets: [budget],
  payments: [payment],
  notes: [note],
  appointments: [appt],
};
const pro = {
  id: 1,
  name: "Marta Silva",
  enabled: true,
  active: true,
  color: "#423856",
};
const box = { id: 1, name: "Box de ensayo", enabled: true, color: "#473a6d" };
const agenda = {
  boxes: [box],
  schedules: [],
  blocks: [],
  appointments: [appt],
  patients: [lite],
  professionals: [pro],
  professional: pro.name,
  defaultProfessionalId: 1,
};
const session = {
  id: 1,
  openedAt: stamp,
  openedByName: "Prueba",
  openingAmount: 1000,
  openingNote: "",
  closedAt: null,
};
const movements = [
  {
    id: 1,
    kind: "gasto",
    amount: 100,
    reason: "Prueba",
    createdAt: stamp,
    createdByName: "Ensayo",
    voidedAt: null,
  },
];
const detail = {
  session,
  payments: [payment],
  backdated: [],
  movements,
  summary: require("../lib/cash.ts").summarizeCash(1000, [payment], movements),
};
const review = {
  id: "demo",
  decision: "accepted",
  evidence: "Ensayo",
  origin: "manual",
  tooth: 16,
  toothText: "1.6",
};
const proposal = require("../lib/dictation/proposal.ts").structureTranscript(
  "Prueba de interfaz",
  { today: day },
);
const changes = {
  open: true,
  reviewLevel: "full",
  detail: true,
  transcript: "Prueba de interfaz",
  outcome: { proposal },
  evolutionTitle: note.title,
  evolutionBody: note.body,
  patientConfirmed: true,
  teeth: [
    {
      ...review,
      surface: "oclusal",
      condition: "caries",
      depth: "dentina",
      material: "",
      color: "",
    },
  ],
  perioItems: [
    {
      ...review,
      site: "",
      depthText: "2",
      bleeding: false,
      suppuration: false,
      pending: false,
    },
  ],
  mobilityItems: [{ ...review, grade: "I" }],
  recessionItems: [{ ...review, mmText: "1" }],
  priorEndoItems: [{ ...review, year: "" }],
  dxItems: [
    { ...review, code: "", title: "Ensayo", findingsText: "", codeSearch: "" },
  ],
  paymentItems: [
    { ...review, amountText: "10000", methodValue: "efectivo", budgetId: "1" },
  ],
  appointmentItems: [
    { ...review, dayValue: day, timeValue: "10:00", reason: "Prueba" },
  ],
  budgets: [{ ...review, label: "Prueba", amountText: "50000" }],
};
async function run({ page, open, collect, subset, errors, setView }) {
  const sleep = (ms) => page.waitForTimeout(ms);
  async function state(owner, values) {
    const missing = await page.evaluate(
      ({ owner, values }) => {
        const bag = window.auditState;
        const missing = [];
        for (const [key, value] of Object.entries(values)) {
          const name = owner + "." + key;
          if (!bag[name]) missing.push(name);
          else bag[name][1](value);
        }
        return missing;
      },
      { owner, values },
    );
    if (missing.length) throw Error("No se montó " + missing.join(", "));
    await sleep(130);
  }
  const home = (values) => state("Home", values);
  // Con el navegador bajo carga, esperar el destino y la vista en vez de descartar el recorrido.
  const click = async (name, role = "button") => {
    await page
      .getByRole(role, { name: new RegExp("^" + name, "i") })
      .first()
      .click({ timeout: 10000 });
    await sleep(150);
  };
  const expand = async () => {
    await page
      .locator("details:not([open])")
      .evaluateAll((els) => els.forEach((el) => (el.open = true)));
    await sleep(120);
  };
  const mock = async (path, json) =>
    page.route("http://127.0.0.1/api/" + path + "*", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json })
        : route.abort(),
    );
  let current = "";
  async function see(label) {
    current = label;
    setView(label);
    await collect(label);
  }
  async function visit(label, target, steps) {
    current = label;
    setView(label);
    try {
      await open();
      if (target !== "Inicio") {
        const t = /^[a-z]/.test(target)
          ? { kind: "patient", patientId: 1, tab: target }
          : { kind: "section", section: target };
        await page.evaluate((t) => window.auditNavigate(t), t);
        await page.waitForFunction(
          (t) =>
            t.section
              ? window.auditScreen.section === t.section
              : window.auditScreen.patientId === 1 &&
                window.auditScreen.tab ===
                  window.tabs.find((x) => x.id === t.tab).label,
          t,
          { timeout: 10000 },
        );
      }
      await sleep(300);
      await steps();
    } catch (e) {
      console.warn("FALLO", label, e.message.slice(0, 150));
      errors.push([label, e.message.slice(0, 150)]);
    }
  }
  const show = (label, target, values) =>
    visit(label, target, async () => {
      await home(values);
      await see(label);
    });
  if (!subset || subset === "office") {
    await visit("Plan con abono", "presupuestos", async () => {
      await home(cases);
      await see("Plan y prestaciones");
      await home({ paymentBudgetId: 1 });
      await see("Registrar abono");
      await home({ paymentBudgetId: null, printingBudgetId: 1 });
      await see("Impresión de presupuesto");
    });
    await visit("Pagos con saldo", "pagos", async () => {
      await home(cases);
      await see("Cartola con saldo");
      await state("PatientPaymentsTab", { planningBudgetId: 1 });
      await see("Plan de cuotas");
    });
    await show("Comparar alternativas", "presupuestos", {
      ...cases,
      budgets: [
        budget,
        { ...budget, id: 2, isAlternative: true, parentBudgetId: 1 },
      ],
      treeOpen: true,
    });
    await show("Citas y evoluciones", "evoluciones", cases);
    await show("Edición de cita", "evoluciones", {
      ...cases,
      modal: "editAppointment",
      editingAppointmentId: 1,
      apptDate: day,
      apptTime: "10:00",
    });
    await show("Cita en la ficha", "evoluciones", {
      modal: "appointment",
      apptDate: day,
    });
    await show("Anulación de evolución", "evoluciones", {
      ...cases,
      annulTarget: note,
    });
    await show("Historia con movimientos", "historial", cases);
    await show("Datos de clínica", "Inicio", { clinicOpen: true });
    await show("Perfil profesional", "Inicio", { profileOpen: true });
    await show("Contacto", "Inicio", { contactOpen: true });
    await show("Alta de profesional", "Inicio", { needsRegistration: true });
    await show("Preingreso por enlace", "Pacientes", {
      patientIntakePublicOpen: true,
    });
    await show("Envíos de preingreso", "Pacientes", {
      patientIntakeSendsOpen: true,
    });
    await show("Confirmación de eliminación de ficha", "Pacientes", {
      patientToDelete: lite,
    });
    await show("Pacientes recientes", "Pacientes", {
      recentPatientSearchOpen: true,
    });
    await show("Bloqueo de agenda", "Agenda", { blockSeed: { day } });
    await show("Cita con box", "Agenda", {
      newAppt: {
        day,
        name: "",
        phone: "",
        reason: "",
        time: "10:00",
        minutes: 30,
        patientId: null,
        search: "",
        box: "",
        professionalId: 1,
        priority: "",
      },
      boxes: [box.name],
    });
    await visit("Agenda del día", "Agenda", async () => {
      const change = (v) => state("AgendaBoxDay", v);
      await change({ data: agenda, day });
      await see("Agenda con cita");
      await change({ selected: appt });
      await see("Estado de la cita");
      await change({ selected: null, draft: appt });
      await see("Reserva de hora");
      await state("SlotSheet", { isNew: true });
      await see("Paciente nuevo en agenda");
      await state("SlotSheet", { tab: "bloqueo", repeat: "weekly" });
      await see("Bloqueo recurrente");
    });
    await visit("Caja del día", "Caja", async () => {
      const change = (v) => state("CashRegisterSection", v);
      await change({
        current: { today: day, detail, outside: [], lastFund: null },
        form: "gasto",
      });
      await see("Caja con gasto");
      await change({ form: "cierre" });
      await see("Cierre de caja");
      await change({
        view: "cerradas",
        closed: [{ ...session, closedAt: stamp }],
        shown: detail,
      });
      await see("Revisión de cierres");
    });
    await visit("Equipo", "Configuración", async () => {
      await state("BoxPanel", { boxes: [box], professionals: [pro] });
      await see("Boxes activos");
    });
    await visit("Panel de Niza", "Inicio", async () => {
      await page
        .getByText("Uso", { exact: true })
        .first()
        .click({ timeout: 2500 });
      await page
        .getByText("Señalar botones y campos", { exact: true })
        .first()
        .click({ timeout: 2500 });
      await see("Ayuda de Niza en escritorio");
    });
  }
  if (!subset || subset === "ficha") {
    await visit("Dictado de evolución", "evoluciones", async () => {
      await home(cases);
      await state("ClinicalDictation", { open: true, transcript: "Ensayo" });
      await see("Transcripción en revisión");
      await state("ClinicalDictation", changes);
      await see("Revisión clínica completa");
    });
    await visit("Dictado global", "Inicio", async () => {
      await state("GlobalDictation", { open: true, transcript: "Ensayo" });
      await see("Dictado sin paciente");
    });
    await visit("CAD", "cadcam", async () => {
      await state("CadcamPanel", { adding: true });
      await see("Subir escaneo");
      await state("CadcamPanel", { source: "enlace" });
      await see("Escaneo por enlace");
    });
    await visit("Imagenología", "imagenes", async () => {
      await home({
        clinicalImages: [
          {
            id: 1,
            patientId: 1,
            kind: "Radiografía",
            name: "ensayo.png",
            note: "Panorámica",
            url: "/ensayo.png",
            addedAt: stamp,
            addedOn: day,
            size: 300,
            tooth: 16,
            contentType: "image/png",
          },
        ],
      });
      await see("Imagen clínica en ficha");
    });
    await visit("Implante", "implantologia", async () => {
      await click("Registrar implante en");
      await state("ImplantologyPanel", { tab: "imagenes" });
      await see("Imágenes de implante");
      await state("ImplantologyPanel", { tab: "datos" });
      await see("Datos de implante");
      await state("ImplantologyPanel", { tab: "etapas", stage: null });
      await see("Etapas de implante");
    });
    await visit("Producto", "productos", async () => {
      await click("Registrar sin foto");
      await state("BiomedicalProducts", { more: true, otherKind: true });
      await see("Detalle de producto");
    });
    await visit("Evolución de pieza", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      await state("ToothDictation", { open: true });
      await see("Dictado de pieza");
    });
    await visit("Pieza y corona", "odontograma", async () => {
      await state("Odontogram", { selectedTooth: 16, crownOpen: true });
      await see("Corona y material");
    });
    await visit("Paciente ampliado", "Pacientes", async () => {
      await click("Nuevo paciente");
      await page
        .locator("details:not([open])")
        .evaluateAll((els) => els.forEach((el) => (el.open = true)));
      await see("Campos adicionales de paciente");
    });
  }
  if (!subset || subset === "clinical") {
    await visit("Detalle de dictado", "evoluciones", async () => {
      await home({ ...cases, controlFor: 11 });
      await expand();
      await see("Seguimiento de evolución");
      await state("ClinicalDictation", {
        ...changes,
        controlItem: {
          ...review,
          dueOn: day,
          dayValue: day,
          reason: "Control",
          note: "Prueba",
        },
      });
      await expand();
      await see("Campos estructurados de dictado");
    });
    await visit("Etapas clínicas", "implantologia", async () => {
      const { emptyImplantTreatmentPlan } = require("../lib/implants.ts");
      const implant = {
        id: 1,
        phase: "plan",
        note: "",
        brand: "",
        system: "",
        connection: "",
        tooth: "16",
        diameter: null,
        length: null,
        placedOn: "",
        torque: null,
        isq: null,
        productId: null,
        images: [{ imageId: 1, view: "Radiografía", stage: "plan" }],
        history: [{ phase: "plan", date: day }],
        stageNotes: {},
        treatmentPlan: emptyImplantTreatmentPlan(),
      };
      const img = {
        id: 1,
        patientId: 1,
        kind: "Radiografía",
        name: "ensayo.png",
        note: "Panorámica",
        url: "/ensayo.png",
        addedAt: stamp,
        addedOn: day,
        size: 300,
        tooth: 16,
        contentType: "image/png",
      };
      await home({ clinicalImages: [img] });
      const change = (v) => state("ImplantologyPanel", v);
      const draft = {
        ...implant,
        productId: "",
        diameter: "",
        length: "",
        torque: "",
        isq: "",
        treatmentPlan: {
          ...implant.treatmentPlan,
          plannedDiameter: "",
          plannedLength: "",
        },
      };
      await change({
        implants: [implant, { ...implant, id: 2, tooth: "17" }],
        draft,
        baseline: JSON.stringify(draft),
        tab: "etapas",
      });
      await see("Implante guardado");
      for (const phase of ["plan", "cirugia", "mantencion"]) {
        await change({
          stage: { phase, date: day, eventDate: day, note: "Prueba" },
        });
        await expand();
        await see("Implante · " + phase);
      }
      await change({ stage: null, tab: "imagenes" });
      await expand();
      await see("Imágenes guardadas de implante");
    });
    await visit("Control en ficha", "evoluciones", async () => {
      await home(cases);
      await state("PatientNextControl", { formFor: 1 });
      await see("Programar control");
    });
    await visit("Arancel de paciente", "aranceles", async () => {
      await home({
        ...cases,
        arancelCart: {
          patientId: 1,
          items: [{ key: 1, label: "Consulta", amount: 25000 }],
        },
      });
      const change = (v) => state("ArancelesPanel", v);
      await change({
        loaded: true,
        loadError: "",
        query: "consulta",
        customs: [
          {
            id: 1,
            name: "Consulta de ensayo",
            label: "Consulta de ensayo",
            price: 25000,
            specialty: "general",
            billingUnit: "unit",
          },
        ],
      });
      await see("Prestaciones con carrito");
      await change({ renaming: 1, renameDraft: "Consulta ficticia" });
      await see("Editar prestación personal");
    });
    await visit("Caja activa", "Caja", async () => {
      const change = (v) => state("CashRegisterSection", v);
      await sleep(500);
      await change({
        current: { today: day, detail, outside: [], lastFund: null },
        form: "gasto",
      });
      await expand();
      await see("Movimientos de caja");
      await change({ form: "cierre" });
      await see("Cierre de turno");
    });
  }
  if (!subset || subset === "team") {
    const email = "prueba@example.test",
      member = "profesional@example.test";
    const team = {
      entry: "clinica",
      email,
      profileComplete: true,
      hasClinics: true,
      supportOnly: false,
      link: null,
      space: {
        name: "Ensayo",
        role: "titular",
        roleLabel: "Titular",
        inClinic: true,
        manage: true,
      },
      spaces: [
        { id: "uno", name: "Ensayo", current: true },
        { id: "dos", name: "Ejemplo", current: false },
      ],
      invitations: [
        {
          clinicId: "tres",
          clinicName: "Ensayo tres",
          invitedBy: "Prueba",
          role: "admin",
          roleLabel: "Administrador",
          expiresAt: "2030-12-01T00:00:00Z",
        },
      ],
      team: {
        titular: email,
        members: [
          {
            email: member,
            name: "Prueba",
            specialty: "",
            role: "admin",
            roleLabel: "Administrador",
            status: "activa",
            invitedAt: stamp,
            acceptedAt: stamp,
            expiresAt: stamp,
            isMe: false,
          },
        ],
      },
      mail: { to: member },
      inviteText: "Prueba",
      inviteLink: "https://example.test/",
    };
    await mock("equipo", team);
    await mock("actividad", { events: [] });
    await visit("Integrantes", "Configuración", async () => {
      await home({ viewerEmail: email });
      await expand();
      await see("Miembros e invitaciones");
      await state("EquipoPanel", {
        confirmRemove: member,
        invited: member,
        email: member,
        confirmLeave: true,
      });
      await see("Confirmaciones del equipo");
    });
    const task = {
      id: 1,
      text: "Recordatorio de ejemplo",
      eventDay: day,
      time: "12:30",
      remindDays: 1,
      repeatEvery: 1,
      patientId: 1,
      patientName: lite.name,
      eventRepeat: "",
      nextAt: null,
      doneAt: null,
      lastShownAt: null,
      createdAt: stamp,
    };
    await mock("recordatorios", {
      items: [task, { ...task, id: 2, doneAt: stamp }],
    });
    await visit("Recordatorios", "Inicio", async () => {
      await home({ viewerEmail: email });
      await state("RemindersPanel", { draft: task, showDone: true });
      await expand();
      await see("Frecuencia del recordatorio");
      await state("useReminders", {
        items: [{ ...task, nextAt: "2020-01-01T08:00:00Z" }],
      });
      await see("Alerta de recordatorio");
    });
    await mock("controles", {
      controls: [
        {
          id: 1,
          patientId: 1,
          dueOn: day,
          reason: "Ensayo",
          note: "",
          status: "pendiente",
          evolutionId: 11,
          createdBy: "Prueba",
          createdAt: stamp,
          updatedAt: stamp,
          patientName: lite.name,
          patientPhone: "",
        },
      ],
    });
    await visit("Lista de controles", "Controles", async () => {
      await state("NextControlsPanel", {
        filter: "todos",
        noteFor: { id: 1, text: "Revisado" },
      });
      await expand();
      await see("Anotación de contacto");
    });
    const report = {
      id: 1,
      name: "ensayo.pdf",
      contentType: "application/pdf",
      size: 150,
      subject: "Ensayo",
      receivedOn: stamp,
      readStatus: "leido",
      docKind: "informe",
      patientName: lite.name,
      center: "",
      radiologist: "",
      reportDate: day,
      examDate: day,
      exam: "",
      patientRut: "",
      summary: "",
    };
    await mock("inbox", {
      items: [report, { ...report, id: 2, docKind: "examen" }],
    });
    for (const [section, id] of [
      ["Imagenología recibida", 1],
      ["Exámenes y pases", 2],
    ]) {
      await visit(section, section, async () => {
        await state("ReceivedImagingSection", {
          edits: { [id]: { patientId: 1 } },
          previewId: id,
        });
        await expand();
        await see("Bandeja · " + section);
        await page.setViewportSize({ width: 1800, height: 1050 });
        await see("Bandeja amplia · " + section);
        await page.setViewportSize({ width: 385, height: 850 });
        await see("Bandeja móvil · " + section);
      });
      await page.setViewportSize({ width: 1440, height: 950 });
    }
    await visit("Menú móvil", "Inicio", async () => {
      await page.setViewportSize({ width: 390, height: 850 });
      await home({ viewerEmail: email });
      await see("Inicio en móvil");
      await home({ mobileNav: true });
      await see("Barra de navegación móvil");
    });
    await page.setViewportSize({ width: 1440, height: 950 });
    await visit("Preferencias de agenda", "Agenda", async () => {
      await home({ viewerEmail: email });
      await expand();
      await see("Preferencias y notificaciones de agenda");
    });
    for (const path of [
      "equipo",
      "actividad",
      "recordatorios",
      "controles",
      "inbox",
    ])
      await page.unroute("http://127.0.0.1/api/" + path + "*");
  }
  if (!subset || subset === "dental") {
    await visit("Prestaciones de pieza", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      await page
        .getByTestId("evolve-open")
        .filter({ visible: true })
        .first()
        .click({ timeout: 3000 });
      for (const kind of [
        "corona",
        "incrustacion",
        "carilla",
        "perno",
        "puente",
        "protesis_removible",
        "implante",
        "extraccion",
        "endodoncia",
        "ortodoncia",
        "lesion",
        "destartraje",
      ]) {
        await state("ToothEvolve", { kind, withCrown: true });
        await see("Prestación de pieza · " + kind);
      }
    });
    await visit("Revisión de pieza", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      const change = (v) => state("ToothDictation", v);
      await change({
        open: true,
        step: "plan",
        mode: "plan",
        choosing: false,
        answerMethod: "manual",
        diagnosisText: "Prueba",
        planText: "Prestación de ensayo",
        answerReady: true,
      });
      await expand();
      await see("Respuesta manual de pieza");
      await change({
        mode: "done",
        step: "plan",
        proposalReady: true,
        planItems: [item],
      });
      await see("Prestaciones propuestas");
    });
    await visit("Endograma con conducto", "endodoncia", async () => {
      const c = require("../lib/endodontics.ts").newCase("demo", 16, day);
      c.canals = [
        {
          id: "ensayo",
          name: "Prueba",
          apparentLength: 0,
          apexLocator: 0,
          workingLength: 0,
          reference: "",
          notes: "",
        },
      ];
      const change = (v) => state("EndodonticsPanel", v);
      await change({
        data: { version: 1, cases: [c] },
        selectedId: "demo",
        section: "Conductos",
        dirty: true,
      });
      await expand();
      await see("Longitudes de conducto");
      await change({ section: "Informe" });
      await expand();
      await see("Informe con cambios");
    });
    await visit("Identificación de paciente", "Inicio", async () => {
      const change = (v) => state("GlobalDictation", v);
      await change({
        open: true,
        transcript: "Ensayo de identificación",
        decision: {
          explanation: "Prueba",
          identity: lite,
          candidates: [{ ...lite, reason: "Ensayo" }],
        },
        choice: "1",
        otherSearch: "Carlos",
      });
      await see("Candidatos del dictado");
      await change({ choice: "new" });
      await see("Alta desde dictado");
    });
    await visit("Producto guardado", "productos", async () => {
      const product = {
        id: 1,
        patientId: 1,
        imageId: null,
        category: "implante",
        brand: "Ensayo",
        reference: "",
        lot: "",
        serial: "",
        expiry: "",
        manufacturer: "",
        tooth: "16",
        note: "",
        placedOn: day,
        aiRead: false,
        createdByName: "Prueba",
        createdAt: stamp,
        imageUrl: "",
        thumbUrl: "",
        model: "",
        diameter: "",
        length: "",
        registration: "",
        manufactured: "",
        gtin: "",
        details: [{ name: "Prueba", value: "Ensayo" }],
        code: "",
        kind: "Otro",
        implantId: null,
        stage: "",
      };
      await state("BiomedicalProducts", { products: [product], error: "" });
      await expand();
      await see("Productos registrados");
      await click("Editar producto");
      await state("BiomedicalProducts", { more: true });
      await expand();
      await see("Producto con serie");
    });
    await visit("Escaneo disponible", "cadcam", async () => {
      const scan = {
        id: 1,
        kind: "escaneo",
        name: "ensayo.stl",
        format: "stl",
        size: 1200,
        takenOn: day,
        arch: "",
        source: "",
        job: "",
        software: "",
        teeth: "16",
        status: "",
        note: "",
        viewable: true,
        storage: "app",
        isFolder: false,
        driveUrl: "",
      };
      const change = (v) => state("CadcamPanel", v);
      await change({
        items: [scan, { ...scan, id: 2, isFolder: true }],
        space: {
          usedBytes: 3000,
          quotaBytes: 100000,
          pct: 3,
          warning: false,
          exceeded: false,
          drive: {
            connected: true,
            email: "prueba@example.test",
            picker: true,
          },
        },
        error: "",
        loaded: true,
      });
      await expand();
      await see("Escaneos y carpetas");
      await change({ editing: 1, draft: scan, confirmId: 2 });
      await expand();
      await see("Edición de escaneo");
      await change({
        adding: true,
        editing: null,
        confirmId: null,
        source: "carpeta",
      });
      await expand();
      await see("Carpeta de escaneos");
    });
    await visit("Documentación guardada", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await home(cases);
      await change({ query: "Ana" });
      await see("Búsqueda para documentos");
      await change({
        requestedPatientId: 1,
        query: "",
        composing: true,
        kind: "receta",
      });
      await expand();
      await see("Receta en preparación");
      const doc = {
        id: 1,
        patientId: 1,
        kind: "consentimiento",
        title: "Consentimiento de ensayo",
        content: "Ensayo",
        status: "emitido",
        createdBy: "test@example.test",
        createdByName: "Prueba",
        createdAt: stamp,
        issuedAt: stamp,
        documentMark: "",
      };
      await change({
        documentsState: {
          patientId: 1,
          documents: [doc, { ...doc, id: 2, status: "borrador" }],
          error: "",
        },
        activeDocumentId: 1,
        composing: false,
      });
      await expand();
      await see("Consentimiento emitido");
      await state("ConsentSigningCard", {
        mode: "sign",
        role: "representante",
      });
      await see("Firma de representante");
    });
  }
  if (!subset || subset === "admin") {
    const email = "prueba@example.test";
    const event = {
      id: 1,
      title: lite.name,
      startAt: stamp,
      endAt: day + "T13:30:00.000Z",
      sourceTimeZone: "America/Santiago",
      htmlLink: null,
      status: "confirmed",
      allDay: false,
      patientId: 1,
    };
    const priority = {
      eventId: 1,
      eventIds: [1],
      day,
      time: "10:00",
      who: lite.name,
      patientId: 1,
      reason: "Ensayo",
      note: "Prueba",
      remindDays: 3,
      repeatEvery: 1,
      readyAt: null,
    };
    await mock("agenda-digest", {
      digest: {
        mailConnected: true,
        from: email,
        enabled: true,
        toEmail: email,
        sendHour: 9,
        abbreviate: true,
        lastSentAt: null,
        lastResult: null,
      },
    });
    await mock("appointment-mail", {
      sender: {
        connected: true,
        email,
        enabled: true,
        sendHour: 9,
        message: "Prueba",
        lastRunAt: null,
        lastResult: null,
      },
    });
    await visit("Cita semanal", "Agenda", async () => {
      await home({
        viewerEmail: email,
        agendaView: "semana",
        calendarEvents: [event],
        weekStart: day,
        voiceAgendaDay: day,
      });
      await state("usePriorities", {
        items: [priority],
        loaded: true,
        error: "",
      });
      await expand();
      await see("Cita semanal con avisos");
      await home({ agendaView: "vip" });
      await see("Lista de prioridades");
      await home({
        priorityTarget: {
          eventId: 1,
          title: lite.name,
          day,
          current: priority,
        },
      });
      await see("Edición de prioridad");
    });
    await show("Notificación de cita", "Agenda", {
      mailDialog: {
        event,
        loading: false,
        preview: {
          patientName: lite.name,
          email,
          day,
          time: "10:00",
          from: email,
          previousSentAt: null,
          previousResponse: null,
        },
      },
    });
    await show("Editar evento de agenda", "Agenda", {
      agendaEdit: {
        event,
        title: lite.name,
        day,
        time: "10:00",
        end: "10:30",
        was: null,
        initial: "",
      },
    });
    await visit("Horarios de box", "Configuración", async () => {
      const change = (v) => state("BoxPanel", v);
      const hours = {
        id: 1,
        boxId: 1,
        professionalId: 1,
        weekdays: [1],
        start: "09:00",
        end: "17:00",
        validFrom: day,
        validTo: "",
        blockMinutes: 30,
      };
      await change({
        boxes: [box],
        professionals: [pro],
        defaultPro: 1,
        schedules: [hours],
        error: "",
        draft: hours,
      });
      await expand();
      await see("Horario del profesional");
      await change({
        draft: null,
        editing: { id: 1, name: box.name, color: box.color, kind: "box" },
      });
      await expand();
      await see("Editar nombre del box");
    });
    await visit("Insumos", "Inventario", async () => {
      const change = (v) => state("InventoryPanel", v);
      await change({
        items: [
          {
            id: 1,
            name: "Insumo",
            detail: "",
            category: "Otros",
            unit: "unidad",
            quantity: 1,
            minimum: 1,
            location: "Box",
          },
        ],
        loading: false,
      });
      await expand();
      await see("Insumos disponibles");
      await change({ dialog: "movement", movementItemId: 1 });
      await see("Registrar consumo");
    });
    await visit("Corrección de evolución", "evoluciones", async () => {
      await home({ ...cases, annulTarget: note });
      await state("AnnulEvolutionDialog", {
        mode: "annul",
        replace: true,
        reason: "Prueba",
        body: "Ensayo local",
      });
      await see("Anulación con reemplazo");
    });
    await visit("Edición en historial", "evoluciones", async () => {
      await home(cases);
      await state("EvolutionHistory", {
        editingId: 11,
        draftTitle: "Prueba",
        draftBody: "Ensayo",
      });
      await expand();
      await see("Historial editable");
    });
    await visit("Pago por prestación", "presupuestos", async () => {
      await home({ ...cases, paymentBudgetId: 1 });
      await state("BudgetPaymentDialog", {
        mode: "items",
        selected: [0],
        amountText: "10000",
        showPasteTarget: true,
      });
      await expand();
      await see("Distribución de abono");
    });
    await visit("Editor de presupuesto", "presupuestos", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      await home({
        ...cases,
        modal: "budget",
        budgetOrigin: origin,
        budgetItems: budget.items,
        budgetTitle: budget.title,
      });
      await expand();
      await see("Edición de prestaciones");
      await state("BudgetProtocols", { open: true });
      await expand();
      await see("Agregar protocolo");
    });
    await visit("Diseño de documento", "presupuestos", async () => {
      await home({ ...cases, printingBudgetId: 1 });
      await sleep(350);
      const format = require("../lib/budget-format.ts").DEFAULT_FORMAT;
      await state("BudgetPrintBody", {
        saved: format,
        draft: format,
        loadFailed: false,
        editable: true,
      });
      await expand();
      await see("Formato de presupuesto");
    });
    for (const path of ["agenda-digest", "appointment-mail"])
      await page.unroute("http://127.0.0.1/api/" + path + "*");
  }
  if (!subset || subset === "other") {
    await visit("Periodoncia", "periodontograma", async () => {
      await state("Periodontogram", { tooth: 36 });
      await expand();
      await see("Historia periodontal de 36");
      const edit = page
        .getByRole("button", { name: /Editar medición del/i })
        .first();
      if (await edit.isVisible()) {
        await edit.click({ timeout: 2000 });
        await see("Revisión de sondaje");
      }
      const start = require("../lib/dictation/perio-guide.ts").guideStart(
        {},
        "",
        36,
        true,
      );
      await state("PerioGuide", {
        state: start.state,
        typed: "Ensayo",
        voiceOff: true,
      });
      await see("Periodontograma guiado por texto");
    });
    const config = require("../lib/live-models.ts").DEFAULT_LIVE_MODEL_CONFIG;
    await mock("desarrollador", {
      dentists: [],
      summary: require("../lib/developer-dashboard.ts").dashboardSummary([]),
      generatedAt: stamp,
    });
    await mock("desarrollador/niza-voz", {
      config,
      blockedUntil: 0,
      blockedReason: null,
      updatedAt: null,
      updatedBy: null,
      source: "env",
      models: [config.primary, config.fallback].map((id) => ({
        id,
        label: id,
      })),
      health: [],
      recent: [],
      now: Date.parse(stamp),
    });
    await mock("desarrollador/niza-asignaciones", {
      pool: { enabled: 1, funded_seconds: 0, frozen: 0, revision: 1 },
      totals: { granted: 0, spent: 0, overrun: 0 },
      users: [
        {
          id: "demo",
          name: "Ensayo",
          email: "prueba@example.test",
          registered: true,
          availableSeconds: 0,
          spentSeconds: 0,
          revision: 1,
          inUse: false,
        },
      ],
      pending: 0,
      holds: [],
    });
    const separate = async (section) => {
      await page.evaluate((section) => window.auditPage(section), section);
      await sleep(600);
    };
    await visit("Administración técnica", "Inicio", async () => {
      await separate("Dev");
      await state("NizaDeveloperPanel", {
        summary: {
          canEditCredit: true,
          officialOrganizationCost: null,
          officialCostConfigured: false,
        },
        error: "",
      });
      const drug = {
        principio: "Ensayo",
        indicacion: "",
        forma: "",
        fuente: { url: "https://example.test/", titulo: "Ejemplo" },
        adulto: {},
        contraindicaciones: [],
        precauciones: [],
        pediatrico: [],
        grave: "",
      };
      await state("PharmacologyValidationPanel", {
        loaded: true,
        canReview: true,
        selected: "demo",
        rows: [
          {
            candidate: { id: "demo", hash: "demo", precheck: "", drug },
            review: null,
          },
        ],
      });
      await expand();
      await see("Desarrollador · panel y formularios");
    });
    await visit("Importar registros", "Inicio", async () => {
      await separate("Importer");
      await state("Importar", {
        payload: "[]",
        fileName: "ensayo.json",
        preview: [
          {
            name: lite.name,
            patientAlreadyLinked: false,
            notesToCreate: 1,
            notesAlreadyPresent: 0,
            sameNameMatches: 0,
          },
        ],
      });
      await see("Importación · vista previa");
      await separate("CalendarImporter");
      await state("ImportarCalendario", {
        batch: {
          calendarId: "ensayo",
          events: [
            {
              eventId: "1",
              title: "Ensayo",
              startAt: stamp,
              endAt: day + "T13:30:00.000Z",
            },
          ],
        },
      });
      await see("Importación · calendario");
    });
    for (const path of [
      "desarrollador",
      "desarrollador/niza-voz",
      "desarrollador/niza-asignaciones",
    ])
      await page.unroute("http://127.0.0.1/api/" + path + "*");
  }
  if (!subset || subset === "practice") {
    const email = "ensayo@example.test";
    const stampMark = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 120;
      c.height = 60;
      c.getContext("2d").fillText("Ensayo", 20, 30);
      return c.toDataURL();
    });
    await mock("documentos/imagen", {
      documentMark: stampMark,
      stampMark,
      locked: false,
      stampLocked: false,
    });
    await mock("agenda-digest", {
      digest: {
        mailConnected: true,
        from: email,
        enabled: true,
        toEmail: email,
        sendHour: 9,
        abbreviate: true,
        lastSentAt: null,
        lastResult: null,
      },
    });
    await mock("appointment-mail", {
      sender: {
        connected: true,
        email,
        enabled: true,
        sendHour: 9,
        message: "Prueba",
        lastRunAt: null,
        lastResult: null,
      },
    });
    await visit("Configuración avanzada", "Configuración", async () => {
      await home({ viewerEmail: email, calendarSnapshotAt: stamp });
      await expand();
      await sleep(400);
      await expand();
      await see("Configuración de timbre y correo");
      await state("PatientImportPanel", {
        sheets: [
          {
            id: "1",
            file: "prueba.csv",
            sheet: "Ensayo",
            header: ["Nombre", "Correo"],
            rows: [[lite.name, email]],
            firstLine: 2,
            mapping: ["name", "email"],
          },
        ],
      });
      await expand();
      await see("Columnas de importación");
    });
    await visit("Alertas de paciente", "evoluciones", async () => {
      await home(cases);
      const alert = {
        id: 1,
        kind: "administrativa",
        text: "Prueba",
        updatedAt: stamp,
      };
      await state("PatientAlertsBar", {
        loaded: { patientId: 1, anamnesis: null, alerts: [alert], error: "" },
        open: true,
      });
      await state("AlertBox", { draft: "Ensayo" });
      await expand();
      await see("Alertas de ficha");
      await state("AlertBox", { editing: alert });
      await see("Editar alerta");
    });
    await mock("lista-espera", { entries: [] });
    await visit("Lista de espera", "Agenda", async () => {
      await state("AgendaBoxDay", { data: agenda, day, waitlistOpen: true });
      await state("WaitlistSheet", { query: "Ana", name: lite.name });
      await see("Paciente en lista de espera");
    });
    await visit("Enlace de pago", "Pagos", async () => {
      await home({ ...cases, paymentLinkPatientId: 1, paymentLinkBudgetId: 1 });
      await expand();
      await state("PaymentLinkPanel", { amount: "10000", mailOpen: true });
      await see("Preparar enlace de pago");
    });
    await visit("Informe financiero", "Finanzas y Auditoría", async () => {
      const report = require("../lib/finance-report.ts").makeFinanceReport(
        {
          patients: [lite],
          budgets: [
            {
              id: 1,
              patient_id: 1,
              items: JSON.stringify(budget.items),
              status: "Pendiente",
              author_id: "a",
              author_name: "Ensayo",
            },
          ],
          payments: [
            {
              id: 1,
              patient_id: 1,
              budget_id: 1,
              amount: 10000,
              method: "efectivo",
              paid_on: day,
            },
          ],
          movements: [],
          closures: [],
          events: [],
          adjustments: [],
        },
        day,
        day,
      );
      for (const tab of [
        "Dashboard",
        "Pacientes",
        "Cuentas por cobrar",
        "Ingresos y gastos",
        "Rentabilidad",
        "Liquidaciones",
        "Conciliación bancaria",
        "Auditoría general",
        "Alertas e informes",
      ]) {
        await state("FinancePanel", {
          report,
          error: "",
          busy: false,
          tab,
          patientId: 1,
          percentage: "10",
        });
        await expand();
        await see("Finanzas · " + tab);
      }
    });
    for (const path of [
      "documentos/imagen",
      "agenda-digest",
      "appointment-mail",
      "lista-espera",
    ])
      await page.unroute("http://127.0.0.1/api/" + path + "*");
  }
  if (!subset || subset === "detail") {
    const email = "prueba@example.test";
    await visit("Avisos programados", "Agenda", async () => {
      await home({ viewerEmail: email, agendaView: "semana" });
      await expand();
      await state("CalendarSources", {
        accounts: [
          {
            id: "prueba",
            email,
            connectedAt: stamp,
            lastSyncAt: stamp,
            lastResult: null,
            ok: true,
            canWrite: true,
          },
        ],
        choices: [
          {
            account: "prueba",
            id: "demo",
            summary: "Calendario de ensayo",
            isPrimary: true,
            enabled: true,
          },
        ],
      });
      await state("AppointmentMailSettings", {
        sender: {
          connected: true,
          email,
          enabled: true,
          sendHour: 9,
          message: "Mensaje de ensayo",
          lastRunAt: null,
          lastResult: null,
        },
        draft: "Ensayo adicional",
      });
      await state("AgendaDigestSettings", {
        digest: {
          mailConnected: true,
          from: email,
          enabled: true,
          toEmail: email,
          sendHour: 9,
          abbreviate: true,
          lastSentAt: null,
          lastResult: null,
        },
        email: "correo@example.test",
        phone: "900000000",
      });
      await expand();
      await see("Correo y calendarios conectados");
    });
    await mock("payment-link", {
      mercadoPagoUrl: "https://link.mercadopago.cl/ensayo",
    });
    await visit("Cobro por enlace", "Pagos", async () => {
      await home({
        ...cases,
        paymentLinkPatientId: 1,
        paymentLinkBudgetId: null,
      });
      await state("PaymentLinkPanel", {
        amount: "10000",
        selectedBudgetId: "1",
        budgetPreviewOpen: false,
        mailOpen: false,
      });
      await expand();
      await see("Cobro con presupuesto");
      await state("PaymentLinkPanel", { mailOpen: true });
      await see("Revisión de correo de pago");
    });
    await page.unroute("http://127.0.0.1/api/payment-link*");
    await visit("Informe adjunto", "imagenes", async () => {
      const url = await page.evaluate(() =>
        document.createElement("canvas").toDataURL(),
      );
      const img = {
        id: 1,
        patientId: 1,
        kind: "Radiografía",
        name: "ejemplo.png",
        note: "Panorámica",
        url,
        addedAt: stamp,
        addedOn: day,
        size: 300,
        tooth: 16,
        contentType: "image/png",
      };
      await home({
        clinicalImages: [img, { ...img, id: 2 }, { ...img, id: 3 }],
      });
      await state("ImageLienzo", {
        selectedId: 2,
        zoomState: { id: 2, percent: 120 },
      });
      await expand();
      await see("Radiografía en lienzo");
      await state("ImageLienzo", { expandedId: 2 });
      await see("Imagen en pantalla completa");
      await state("ImageLienzo", { expandedId: null });
      await state("PatientImages", {
        auto: false,
        reports: [
          {
            id: 1,
            file: { name: "ejemplo.pdf", type: "application/pdf", size: 20 },
            notice: "Ensayo",
            fields: {
              centro: "Ensayo",
              radiologo: "",
              fechaInforme: day,
              fechaExamen: day,
              examen: "Ensayo",
            },
          },
        ],
      });
      await see("Informe por confirmar");
    });
    await visit("Sondaje sin ventana flotante", "periodontograma", async () => {
      const start = require("../lib/dictation/perio-guide.ts").guideStart(
        {},
        "",
        36,
        true,
      );
      const change = (v) =>
        state("PerioGuide", {
          state: { ...start.state, ...v },
          typed: "Ensayo",
          voiceOff: true,
        });
      await change({ step: "await" });
      await state("Periodontogram", { liveHidden: 36 });
      await see("Guía periodontal · autorización");
      await change({ noisy: true });
      await see("Guía periodontal · respuesta escrita");
      await change({ done: true, absent: [36] });
      await see("Guía periodontal · resumen");
    });
    await visit("Receta en edición", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await home(cases);
      await change({ requestedPatientId: 1, query: "", kind: "receta" });
      await sleep(550);
      const meds = JSON.stringify([
        {
          nombre: "Ensayo",
          dosis: "",
          via: "",
          frecuencia: "",
          duracion: "",
          cantidad: "",
          pauta: "",
        },
      ]);
      const content = {
        medicamentos: meds,
        diagnostico: "Prueba",
        examenes: "",
        indicacion: "",
        prescripcion: "Ensayo",
        instrucciones: "",
        motivo: "",
        observaciones: "",
        vigencia: "",
        procedimiento: "",
        descripcion: "",
        riesgos: "",
        alternativas: "",
        declaracion: "",
      };
      await change({ content, composing: true });
      await expand();
      await see("Receta con una línea");
      const doc = {
        id: 1,
        patientId: 1,
        kind: "receta",
        title: "Ensayo",
        content: JSON.stringify(content),
        status: "borrador",
        createdBy: email,
        createdByName: "Prueba",
        createdAt: stamp,
        documentMark: "",
      };
      await change({
        documentsState: { patientId: 1, documents: [doc], error: "" },
        activeDocumentId: 1,
        composing: false,
      });
      await expand();
      await see("Receta guardada en borrador");
      await change({
        documentsState: {
          patientId: 1,
          documents: [{ ...doc, status: "emitido", issuedAt: stamp }],
          error: "",
        },
      });
      await see("Receta emitida");
    });
  }
  if (!subset || subset === "variants") {
    const email = "prueba@example.test";
    await visit("Correo en Inicio", "Inicio", async () => {
      await home({ viewerEmail: email });
      await expand();
      await state("AppointmentMailSettings", {
        sender: {
          connected: true,
          email,
          enabled: true,
          sendHour: 9,
          message: "Mensaje de ensayo",
          lastRunAt: null,
          lastResult: null,
        },
        draft: "Ensayo adicional",
      });
      await state("AgendaDigestSettings", {
        digest: {
          mailConnected: true,
          from: email,
          enabled: true,
          toEmail: email,
          sendHour: 9,
          abbreviate: true,
          lastSentAt: null,
          lastResult: null,
        },
        email: "correo@example.test",
        phone: "900000000",
      });
      await expand();
      await see("Agenda semanal de Inicio · correo");
    });
    await visit("Documentos recientes", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      const doc = {
        id: 3,
        patientId: 1,
        patientName: lite.name,
        kind: "certificado",
        title: "Ejemplo",
        content: "{}",
        status: "borrador",
        createdBy: email,
        createdByName: "Prueba",
        createdAt: stamp,
        issuedAt: stamp,
        documentMark: "",
      };
      await change({
        recentDocuments: [doc],
        recentHasMore: true,
        recentError: "",
      });
      await see("Documentos recientes · paginación");
      await change({ requestedPatientId: 1, query: "" });
      await sleep(400);
      await change({
        documentsState: { patientId: 1, documents: [doc], error: "" },
        activeDocumentId: 3,
        composing: false,
      });
      await expand();
      await see("Certificado en borrador");
      await change({
        documentsState: {
          patientId: 1,
          documents: [{ ...doc, status: "emitido", verifyToken: "ensayo" }],
          error: "",
        },
      });
      await see("Certificado emitido");
    });
    await visit("Impresión y envío", "presupuestos", async () => {
      await home({ ...cases, printingBudgetId: 1 });
      await sleep(400);
      const format = require("../lib/budget-format.ts").DEFAULT_FORMAT;
      const change = (v) => state("BudgetPrintBody", v);
      await change({
        saved: format,
        draft: format,
        loadFailed: false,
        editable: true,
      });
      await sleep(450);
      const pdfUrl = await page.evaluate(() =>
        URL.createObjectURL(new Blob(["Ensayo"], { type: "text/plain" })),
      );
      await change({
        pdfUrl,
        loadedUrl: pdfUrl,
        renderedKey: "detailed|" + JSON.stringify(format) + "|0",
        mode: "detailed",
        busy: "",
        problem: null,
        documentProof: {},
        pdfFile: { name: "Ensayo.pdf" },
      });
      await see("Presupuesto · vista previa lista");
      await change({ target: { to: email, from: email } });
      await see("Presupuesto · destinatario");
      await change({
        target: null,
        deliveryUncertain: true,
        pendingDelivery: {
          receiptId: "ensayo",
          state: "incierto",
          createdAt: stamp,
          canReconcile: true,
        },
      });
      await see("Presupuesto · conciliación de envío");
    });
    await visit("Dictado de hallazgos", "evoluciones", async () => {
      await home(cases);
      const change = (v) => state("ClinicalDictation", v);
      const surface = {
        ...review,
        kind: "surface",
        surface: "O",
        finding: {
          condition: "caries",
          depth: null,
          icdas: null,
          activity: null,
        },
        numbering: "FDI",
        numberingLabel: "FDI",
        sourceText: "Ensayo",
      };
      await change({
        ...changes,
        teeth: [
          surface,
          {
            ...surface,
            id: "corona",
            kind: "crown",
            tooth: 17,
            toothText: "1.7",
            material: "",
            color: "",
          },
        ],
        fichaItems: [{ ...review, field: "history", text: "Prueba" }],
        prestItems: [{ ...review, code: "", name: "Ensayo" }],
        prestSearch: "Consulta",
        dxSearch: "Prueba",
        patientConfirmed: false,
      });
      await expand();
      await see("Hallazgos y prestaciones en revisión");
    });
    await page.evaluate(() => {
      window.auditPanel = true;
    });
    await visit("Panel local de escritorio", "Inicio", async () => {
      const change = (v) => state("GptLivePanel", v);
      await change({ launcher: true, wakeDevice: "desktop" });
      await expand();
      await see("Niza · lanzador en reposo");
      await change({
        chatOpen: true,
        chatText: "Prueba",
        chatHistory: [
          { id: "uno", role: "user", text: "Prueba", source: "text" },
        ],
      });
      await see("Niza · chat sin envío");
      await change({
        chatOpen: false,
        launcher: false,
        visibleActivity: {
          phase: "finished",
          label: "Ensayo",
          lines: ["Ensayo"],
        },
        draft: { args: {}, title: "Ensayo", body: "Ensayo", date: day },
      });
      await see("Niza · revisión de borrador");
    });
    await visit("Panel de configuración", "Configuración", async () => {
      await state("GptLivePanel", { wakeDevice: "desktop" });
      await expand();
      await see("Niza · ajustes en reposo");
    });
    await page.evaluate(() => {
      window.auditPanel = false;
    });
  }
  if (!subset || subset === "chart") {
    await visit("Historia de pieza", "odontograma", async () => {
      const event = {
        id: "demo",
        tooth: 36,
        recordedAt: stamp,
        clinicalDate: day,
        eventType: "evolution",
        source: "manual",
        title: "Ensayo",
        detail: "Ejemplo",
      };
      const data = {
        teeth: { 36: "Corona" },
        surfaces: {
          36: {
            O: {
              condition: "caries",
              depth: null,
              icdas: null,
              activity: null,
            },
            M: { condition: "restored", material: "resina" },
          },
        },
        missingReason: {},
        history: [event],
        extras: { 36: ["Fractura"] },
      };
      await home({ ...cases, toothStatuses: { 1: data } });
      await state("Odontogram", { selectedTooth: 36, crownOpen: true });
      await expand();
      await see("Pieza con corona y superficies");
      await state("ToothTimeline", {
        editingEvent: "demo",
        eventDraft: { title: "Ensayo", detail: "Ejemplo", clinicalDate: day },
      });
      await see("Editar hito manual de pieza");
      await home({
        toothStatuses: { 1: { ...data, teeth: { 36: "Ausente" } } },
      });
      await see("Pieza ausente");
      await state("Odontogram", { view3d: true });
      await see("Ficha tridimensional de pieza");
    });
    await visit("Líneas del dictado", "evoluciones", async () => {
      await home(cases);
      const line = {
        id: "ensayo",
        tooth: 16,
        zones: [],
        surfaces: ["O"],
        kind: "plan",
        category: "otro",
        what: "Ensayo",
        prestacion: "Prueba",
        state: "ok",
        pendingBudget: true,
        canBudget: true,
      };
      await state("ClinicalDictation", { ...changes, lines: [line] });
      await expand();
      await state("EvolutionLinesBlock", { openId: "ensayo" });
      await see("Editar línea del dictado");
      const match = {
        budgetId: 1,
        budgetTitle: budget.title,
        index: 0,
        label: item.label,
        from: "pendiente",
        to: "realizado",
      };
      await state("ClinicalDictation", {
        lines: [
          {
            ...line,
            kind: "realizado",
            match,
            options: [match],
            pendingBudget: false,
          },
        ],
      });
      await see("Línea asociada a un presupuesto");
    });
    await show("Confirmación de cambios por pieza", "evoluciones", {
      changesAsk: {
        cards: [
          {
            tooth: 16,
            title: "Prueba",
            lines: [{ label: "Ensayo", before: "", after: "Ejemplo" }],
            ids: ["demo"],
            review: false,
            askMaterial: true,
          },
        ],
        extra: [],
      },
    });
    await visit("Formularios de caja", "Caja", async () => {
      await state("OpenForm", { amount: 1000 });
      await see("Apertura con fondo");
      await state("CashRegisterSection", {
        current: { today: day, detail, outside: [], lastFund: null },
        form: "gasto",
      });
      await state("MovementForm", { amount: 100, reason: "Ensayo" });
      await see("Movimiento preparado");
      await state("CashRegisterSection", { form: "cierre" });
      await state("CloseForm", { counted: 10900, fund: 1000, note: "Ensayo" });
      await see("Arqueo con monto");
    });
    await visit("Ficha móvil", "odontograma", async () => {
      await page.setViewportSize({ width: 390, height: 850 });
      await state("Odontogram", { selectedTooth: 36, sheetOpen: true });
      await see("Panel de pieza en teléfono");
      await state("Odontogram", { sheetOpen: false });
      await see("Cuadrante en teléfono");
    });
    await page.setViewportSize({ width: 1440, height: 950 });
  }
  if (!subset || subset === "intake") {
    const email = "prueba@example.test",
      url = "https://example.test/ensayo";
    await visit("Formulario privado", "Pacientes", async () => {
      await home({ patientIntakeOpen: true });
      await state("PatientIntakeDialog", { email });
      await see("Preparar enlace de ingreso");
      await state("PatientIntakeDialog", {
        created: { url, expiresAt: stamp, emailStatus: "sent" },
      });
      await see("Enlace de ingreso disponible");
    });
    await visit("Formulario público por QR", "Pacientes", async () => {
      await home({ patientIntakePublicOpen: true });
      await state("PatientIntakePublicDialog", {
        link: { url, createdAt: stamp },
        error: "",
        busy: false,
      });
      await see("QR de ingreso disponible");
    });
    await visit("Acompañantes", "Pacientes", async () => {
      await click("Nuevo paciente");
      const profile = require("../lib/patient-profile.ts").emptyProfile();
      profile.companions = [
        { name: "Ejemplo", relationship: "Familiar", phone: "" },
      ];
      await home({
        name: "Paciente de ensayo",
        profile,
        patientAttemptedSave: true,
      });
      await expand();
      await state("CarePanel", { open: "companions" });
      await see("Ficha con acompañante");
    });
    await visit("Profesionales del equipo", "Configuración", async () => {
      const person = {
        ...pro,
        specialty: "General",
        rut: "",
        email,
        defaultBoxId: 1,
      };
      await state("ProfessionalsPanel", {
        list: [person, { ...person, id: 2, active: false }],
        boxes: [box],
        error: "",
      });
      await expand();
      await see("Listado de profesionales");
      await state("ProfessionalsPanel", { editing: person });
      await see("Editar profesional");
    });
    await visit("Bloqueo acotado", "Agenda", async () => {
      await home({
        blockSeed: { day, time: "10:00", minutes: 60 },
        boxes: [box.name],
      });
      await state("AgendaBlockDialog", {
        repeat: "weekly",
        reason: "Ensayo",
        until: "2027-01-21",
        allDay: false,
      });
      await expand();
      await see("Bloqueo semanal con horario");
    });
    await show("Crear box desde la cita", "Agenda", {
      newAppt: {
        day,
        name: "Ejemplo",
        phone: "",
        reason: "",
        time: "10:00",
        minutes: 30,
        patientId: null,
        search: "",
        box: "",
        professionalId: 1,
        priority: { on: true, remindDays: 3, repeatEvery: 1 },
      },
      newBoxName: "Box de ensayo",
      boxes: [box.name],
    });
    await visit("Presupuesto en evolución", "evoluciones", async () => {
      await home({ ...cases, treeOpen: true });
      await expand();
      await see("Árbol de presupuesto");
      await page.evaluate(() =>
        window.auditState["BudgetTree.openBudgets"][1](new Set([1])),
      );
      await see("Desglose de prestaciones");
      await state("BudgetTree", { itemOpen: "1:0" });
      await see("Acciones sobre prestación");
    });
    await visit("Producto por etapa", "implantologia", async () => {
      const implant = {
        id: 1,
        phase: "cirugia",
        note: "",
        brand: "",
        system: "",
        connection: "",
        tooth: "16",
        diameter: null,
        length: null,
        placedOn: day,
        torque: null,
        isq: null,
        productId: null,
        images: [],
        history: [{ phase: "cirugia", date: day }],
        stageNotes: {},
        treatmentPlan:
          require("../lib/implants.ts").emptyImplantTreatmentPlan(),
      };
      const draft = {
        ...implant,
        productId: "",
        diameter: "",
        length: "",
        torque: "",
        isq: "",
        treatmentPlan: {
          ...implant.treatmentPlan,
          plannedDiameter: "",
          plannedLength: "",
        },
      };
      await state("ImplantologyPanel", {
        implants: [implant],
        draft,
        baseline: JSON.stringify(draft),
        tab: "etapas",
        stage: { phase: "cirugia", date: day, eventDate: day, note: "Prueba" },
      });
      await expand();
      await state("BiomedicalProducts", { products: [], error: "" });
      await see("Registro de producto en cirugía");
      await page.evaluate(() => {
        const bag = window.auditState;
        const set = bag["BiomedicalProducts.draft"][1];
        set({
          id: null,
          kind: "Otro",
          moveTo: "",
          imageId: null,
          imageUrl: "",
          category: "implante",
          brand: "Ensayo",
          reference: "",
          lot: "",
          serial: "",
          expiry: "",
          manufacturer: "",
          tooth: "16",
          note: "",
          placedOn: "",
          model: "",
          diameter: "",
          length: "",
          registration: "",
          manufactured: "",
          gtin: "",
          details: [],
          code: "",
          suggested: new Set(),
          fromCode: new Set(),
        });
      });
      await state("BiomedicalProducts", { more: true, otherKind: true });
      await expand();
      await see("Tipo de componente implantológico");
    });
  }
  if (!subset || subset === "followup") {
    const email = "prueba@example.test";
    await visit("Ayuda en Inicio", "Inicio", async () => {
      await home({ viewerEmail: email });
      await state("HelpPanel", {
        open: true,
        showAll: true,
        question: "¿Cómo abro la agenda?",
        log: [{ question: "Ensayo", answer: "Ejemplo", topics: ["agenda"] }],
      });
      await see("Ayuda de navegación");
    });
    await visit("Buscador por nombre", "Inicio", async () => {
      await state("PatientSearch", {
        query: "Ana",
        listOpen: true,
        panelOpen: true,
      });
      await see("Sugerencias de pacientes");
      await state("PatientSearch", {
        query: "Nombre ficticio",
        listOpen: true,
        panelOpen: true,
      });
      await see("Búsqueda sin coincidencias");
    });
    await visit("Personas sin cita", "Controles", async () => {
      await state("ControlsSection", { view: "llamar" });
      await sleep(400);
      const row = {
        patientId: 1,
        name: lite.name,
        phone: "",
        message: "Ensayo",
        detail: "Prueba",
        whatsapp: null,
        contactedOn: null,
      };
      const data = {
        today: day,
        months: 12,
        lists: {
          sinCita: [row, { ...row, patientId: 2, contactedOn: day }],
          inactivos: [row],
          presupuestos: [],
          morosos: [],
        },
        unassignedFutureEvents: 0,
      };
      await state("CallLists", { data, showContacted: true, error: "" });
      await see("Controles · pacientes para llamar");
      await state("CallLists", { tab: "inactivos" });
      await see("Controles · pacientes inactivos");
    });
    await visit("Remitentes de informes", "Imagenología recibida", async () => {
      await state("InboxSenders", {
        senders: [{ id: 1, email, verified: false }],
        error: "",
      });
      await expand();
      await see("Remitente sin confirmar");
      await state("InboxSenders", { pending: 1, code: "000000" });
      await see("Código de remitente ficticio");
    });
    await visit("Herramientas de nota", "evoluciones", async () => {
      await page.setViewportSize({ width: 1900, height: 1100 });
      await home({
        ...cases,
        notes: [
          { ...note, annulledAt: null, editable: true, mine: true },
          { ...note, id: 12, annulledAt: stamp, status: "annulled" },
        ],
      });
      await expand();
      await see("Evoluciones vigentes y anuladas");
      await page.evaluate(() =>
        window.auditState["EvolutionHistory.expanded"][1](new Set([11])),
      );
      await sleep(300);
      // Hay más de una barra montada. Abrir sólo la que el profesional ve.
      const documents = page
        .locator('button[aria-controls="rail-documentos-arbol"]:visible')
        .first();
      if (
        (await documents.getAttribute("aria-expanded", { timeout: 4500 })) !==
        "true"
      )
        await documents.click({ timeout: 4500 });
      const help = page.locator('[data-testid="rail-ayuda"]:visible').first();
      if (
        (await help.getAttribute("aria-expanded", { timeout: 4500 })) !== "true"
      )
        await help.click({ timeout: 4500 });
      await page
        .getByRole("dialog", { name: "Qué hace cada botón" })
        .first()
        .waitFor({ timeout: 4500 });
      await page
        .locator('[data-testid="rail-documentos-arbol"]:visible button')
        .first()
        .waitFor({ timeout: 4500 });
      await see("Herramientas y documentación de evolución");
    });
    await page.setViewportSize({ width: 1440, height: 950 });
    await visit("Borradores recuperables", "presupuestos", async () => {
      const draft = {
        draftId: "prueba",
        title: "Ensayo",
        statusLabel: "En edición",
        items: 1,
        firstItems: ["Consulta"],
        total: 10000,
        updatedAt: stamp,
        budgetId: null,
      };
      await state("BudgetOpenDrafts", { drafts: [draft], message: null });
      await expand();
      await see("Planes pendientes de la ficha");
      await state("BudgetOpenDrafts", { confirmId: "prueba" });
      await see("Confirmación de descarte de plan");
    });
    await visit("Sondaje dictado", "periodontograma", async () => {
      await state("PerioDictation", { phase: "recording" });
      await see("Captura periodontal simulada");
      await state("PerioDictation", {
        phase: "review",
        text: "Pieza tres seis movilidad uno",
        help: true,
      });
      await see("Transcripción periodontal para revisar");
    });
    await visit("Firma protegida", "Configuración", async () => {
      await state("SignatureEditor", {
        mark: "",
        locked: true,
        codeSentTo: email,
        code: "000000",
      });
      await expand();
      await see("Revisión de código de timbre");
      await state("SignatureEditor", { codeSentTo: null });
      await see("Solicitud de código de timbre");
    });
    await visit("Campos de importes", "Caja", async () => {
      await state("OpenForm", { amount: 100 });
      await see("Importe de apertura");
      await state("CashRegisterSection", {
        current: { today: day, detail, outside: [], lastFund: null },
        form: "gasto",
      });
      await see("Importe del movimiento");
      await state("CashRegisterSection", { form: "cierre" });
      await see("Importes de cierre");
      await state("CashRegisterSection", {
        view: "cerradas",
        closed: [{ ...session, closedAt: stamp, countedCash: 1000 }],
        shown: null,
      });
      await see("Sesiones anteriores de caja");
    });
    await visit("Importes en editor", "presupuestos", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      await home({
        ...cases,
        modal: "budget",
        budgetOrigin: origin,
        budgetItems: [item],
        budgetTitle: budget.title,
      });
      await expand();
      await see("Precios unitarios y descuentos");
    });
    await visit("Documento y celular", "Pacientes", async () => {
      await click("Nuevo paciente");
      await expand();
      await see("Campos de identidad y contacto");
    });
  }
  if (!subset || subset === "slots") {
    await visit("Agenda múltiple", "Agenda", async () => {
      const blocked = {
        id: 1,
        boxId: 1,
        day,
        start: "11:00",
        end: "11:30",
        reason: "Reunión",
        repeat: "weekly",
        until: null,
        note: "Prueba",
      };
      const change = (v) => state("AgendaBoxDay", v);
      const data = {
        ...agenda,
        boxes: [box, { ...box, id: 2, name: "Box dos" }],
        professionals: [pro, { ...pro, id: 2, name: "Luz Rojas" }],
        blocks: [
          blocked,
          {
            ...blocked,
            id: 2,
            professionalId: 1,
            boxId: null,
            start: "12:00",
            end: "12:30",
          },
        ],
        schedules: [
          {
            id: 1,
            boxId: 1,
            professionalId: 1,
            weekdays: [1],
            start: "09:00",
            end: "14:00",
            validFrom: day,
            validTo: "",
            blockMinutes: 30,
          },
        ],
      };
      await change({ data, day, mobile: true, legendOpen: true, proFilter: 1 });
      await page.evaluate(() =>
        window.auditState["AgendaBoxDay.hidden"][1](new Set(["anulada"])),
      );
      await see("Filtros y horas de dos boxes");
      await change({ selectedBlock: blocked });
      await see("Liberar bloqueo recurrente");
      await change({
        selectedBlock: null,
        draft: { ...appt, patientId: null },
      });
      await state("SlotSheet", { query: "Ana", patient: null });
      await see("Elegir paciente del horario");
      await state("SlotSheet", { patient: lite, tab: "bloqueo" });
      await see("Bloquear intervalo");
    });
    await visit("Recuperación de planes", "Inicio", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      await home({ budgetOrigin: origin, budgetHidden: false });
      await see("Plan abierto en otra sección");
      await home({
        budgetOrigin: null,
        releasedDraft: { draftId: "ensayo", scope: origin.scope, patientId: 1 },
      });
      await see("Plan pendiente de recuperar");
      await home({
        clinicalReview: {
          patientId: 1,
          heading: "Revisión",
          details: ["Ejemplo"],
        },
      });
      await see("Confirmación de revisión clínica");
    });
  }
  if (!subset || subset === "review") {
    await visit("Dictado para corregir", "evoluciones", async () => {
      await home(cases);
      const change = (v) => state("ClinicalDictation", v);
      const transcript = "Paciente Luis Campos. Control simulado.";
      await change({
        open: true,
        transcript,
        formError: "Ensayo",
        audioRetry: "main",
        lastStructured: transcript,
      });
      await see("Reintento tras error de dictado");
      await change({
        audioRetry: null,
        literalFallback: true,
        patientConfirmed: false,
      });
      await see("Revisión del texto sin estructurar");
      const question = "¿Cuál es la pieza?";
      await change({
        ...changes,
        literalFallback: false,
        transcript,
        formError: "",
        outcome: {
          proposal: {
            ...proposal,
            clarifications: [question],
            diagnosisPrompts: [
              {
                id: "d1",
                question: "¿Qué diagnóstico corresponde?",
                tooth: 16,
                options: [{ title: "Ejemplo", code: "X" }],
              },
            ],
          },
        },
        answers: { [question]: "16" },
        patientConfirmed: false,
      });
      await expand();
      await see("Aclaración y sugerencia de diagnóstico");
      await change({ outcome: null, transcript: "Anula la evolución de hoy" });
      await see("Revisión de orden de anulación");
    });
    await visit("Revisión por pieza", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      const change = (v) => state("ToothDictation", v);
      const text = "Hoy realicé una restauración";
      await change({
        open: true,
        mode: "plan",
        step: "plan",
        choosing: false,
        rawAnswerText: text,
        planText: text,
        answerMethod: "voice",
        answerReady: true,
        reviewDraft: { text },
      });
      await expand();
      await see("Texto recibido para la pieza");
      await change({ audioStatus: "starting" });
      await see("Estado previo a grabar sin micrófono");
      await change({ audioStatus: "transcribing" });
      await see("Estado de transcripción simulada");
      await change({
        audioStatus: "idle",
        reviewDraft: null,
        proposalReady: true,
        diagnosisPreview: {
          changes: [
            {
              kind: "surface",
              id: "p1",
              tooth: 16,
              surface: "O",
              finding: { condition: "caries" },
            },
          ],
          held: [],
          otherTeeth: [],
          question: "¿Qué cara?",
        },
        planItems: [item],
      });
      await expand();
      await see("Superficie y propuesta de tratamiento");
    });
  }
  if (!subset || subset === "records") {
    await visit("Diseños disponibles", "cadcam", async () => {
      const scan = {
        id: 1,
        kind: "diseno",
        name: "ensayo.stl",
        format: "stl",
        size: 1200,
        takenOn: day,
        arch: "",
        source: "",
        job: "",
        software: "",
        teeth: "16",
        status: "",
        note: "",
        viewable: true,
        storage: "app",
        isFolder: false,
        driveUrl: "",
      };
      const change = (v) => state("CadcamPanel", v);
      await change({
        kind: "diseno",
        items: [scan, { ...scan, id: 2, isFolder: true, storage: "drive" }],
        space: {
          usedBytes: 3000,
          quotaBytes: 100000,
          pct: 3,
          warning: false,
          exceeded: false,
          drive: {
            connected: true,
            email: "prueba@example.test",
            picker: true,
          },
        },
        error: "",
        loaded: true,
        adding: true,
        fields: scan,
      });
      await page.evaluate(() =>
        window.auditState["CadcamPanel.file"][1](
          new File(["solid demo"], "ensayo.stl"),
        ),
      );
      await expand();
      await see("Diseño con archivo seleccionado");
      await change({ source: "elegir", storage: "drive" });
      await see("Selector de diseño externo sin conectar");
    });
    await visit("Comprobante con advertencia", "presupuestos", async () => {
      await home({ ...cases, paymentBudgetId: 1 });
      await state("BudgetPaymentDialog", {
        receipt: {
          provider: "Demo",
          operation: "Ejemplo",
          draftId: 1,
          possibleDuplicate: true,
          reviewRequired: true,
          amount: 10000,
          date: day,
          method: "efectivo",
        },
        amountText: "10000",
      });
      await expand();
      await see("Revisión de comprobante duplicado");
    });
    await visit("Identificación interrumpida", "Inicio", async () => {
      await state("GlobalDictation", {
        open: true,
        audioRetry: "main",
        transcript: "Consulta ficticia",
        error: "Reintentar identificación",
      });
      await see("Reintento de identificación");
    });
    await visit("Importación de contactos", "Configuración", async () => {
      await expand();
      const change = (v) => state("PatientImportPanel", v);
      await page.evaluate(() =>
        window.auditState["PatientImportPanel.existing"][1](
          new Set(["111111111"]),
        ),
      );
      await change({
        sheets: [
          {
            id: "1",
            file: "prueba.csv",
            sheet: "Ensayo",
            header: ["Nombre", "RUT", "Correo"],
            rows: [
              [lite.name, "11.111.111-1", "prueba@example.test"],
              ["Luz Rojas", "22.222.222-2", ""],
            ],
            firstLine: 2,
            mapping: ["name", "rut", "email"],
          },
        ],
      });
      await expand();
      await see("Importación con duplicados");
      await change({ confirming: true });
      await see("Confirmación de la importación");
      const tally = { creados: 1, actualizados: 0, omitidos: 0, errores: 1 };
      await change({
        confirming: false,
        summary: {
          pacientes: tally,
          citas: tally,
          evoluciones: tally,
          noImportado: [],
          rejected: [{}],
          failedBatches: 0,
        },
      });
      await see("Resumen con filas rechazadas");
    });
    await mock("desarrollador", {
      dentists: [],
      summary: require("../lib/developer-dashboard.ts").dashboardSummary([]),
      generatedAt: stamp,
    });
    await visit("Mensajes de soporte", "Inicio", async () => {
      await page.evaluate(() => window.auditPage("Dev"));
      await sleep(650);
      const msg = {
        id: 1,
        email: "prueba@example.test",
        name: "Prueba",
        topic: "Consulta",
        message: "Mensaje ficticio",
        source: "app",
        createdAt: stamp,
        resolvedAt: null,
      };
      await state("ContactInbox", {
        messages: [msg, { ...msg, id: 2, resolvedAt: stamp }],
        error: "",
      });
      await expand();
      await see("Consultas de soporte");
      await state("ContactInbox", { replying: 1, draft: "Prueba" });
      await see("Borrador de respuesta de soporte");
    });
    await page.unroute("http://127.0.0.1/api/desarrollador*");
  }
  if (!subset || subset === "images") {
    await visit("Verificación de imagen", "imagenes", async () => {
      const url = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
      const picture = { id: 1, url, tooth: 16, view: "Transversal" };
      const change = (v) => state("PatientImages", v);
      await change({
        windows: true,
        auto: false,
        holds: [
          {
            ...picture,
            ask: true,
            verdict: { message: "Prueba", found: "panoramica" },
          },
        ],
        offers: [
          {
            ...picture,
            cuts: [{ view: "Transversal", url }],
            chosen: ["Transversal"],
          },
        ],
      });
      await expand();
      await see("Revisar radiografía y cortes");
      await change({ offers: [], holds: [] });
      const capture = (v) => state("CaptureLink", v);
      await capture({
        state: {
          kind: "receiving",
          status: { viewer: "Blue Sky Plan", title: "Prueba", marked: [] },
        },
        held: [{ ...picture, why: "Ensayo" }],
      });
      await see("Opciones de captura simulada");
      for (const kind of ["other", "missing"]) {
        await capture({ state: { kind }, held: [] });
        await see(
          kind === "other" ? "Captura en otra ficha" : "Capturadora ausente",
        );
      }
    });
    await visit("Edición simultánea de etapa", "implantologia", async () => {
      const treatmentPlan =
        require("../lib/implants.ts").emptyImplantTreatmentPlan();
      const implant = {
        id: 1,
        phase: "cirugia",
        note: "",
        brand: "",
        system: "",
        connection: "",
        tooth: "16",
        diameter: null,
        length: null,
        placedOn: day,
        torque: null,
        isq: null,
        productId: null,
        images: [],
        history: [{ phase: "cirugia", date: day }],
        stageNotes: { cirugia: "Nota previa" },
        treatmentPlan,
      };
      const draft = {
        ...implant,
        productId: "",
        diameter: "",
        length: "",
        torque: "",
        isq: "",
        treatmentPlan: {
          ...treatmentPlan,
          plannedDiameter: "",
          plannedLength: "",
        },
      };
      const change = (v) => state("ImplantologyPanel", v);
      await change({
        implants: [implant, { ...implant, id: 2, tooth: "17" }],
        draft,
        baseline: JSON.stringify(draft),
        tab: "etapas",
      });
      const stage = {
        phase: "cirugia",
        date: "2026-12-20",
        dateFrom: null,
        eventDate: day,
        note: "Anotación",
        noteFrom: "",
        pasted: [{ name: "prueba.png" }],
      };
      await change({ stage });
      await expand();
      await see("Conflicto de fecha, anotación e imagen pegada");
      await change({
        stage: { ...stage, pasted: [], noteFrom: "Nota previa", date: day },
      });
      await state("StageDictation", {
        open: true,
        transcript: "Prueba",
        error: "Prueba",
        retryable: true,
      });
      await see("Revisar dictado de etapa");
    });
  }
  if (!subset || subset === "patient") {
    const future = new Date(Date.now() + 7 * 86400000)
      .toISOString()
      .slice(0, 10);
    const event = {
      id: 8,
      title: lite.name,
      startAt: future + "T13:00:00.000Z",
      endAt: future + "T13:30:00.000Z",
      sourceTimeZone: "America/Santiago",
      htmlLink: null,
      status: "confirmed",
      allDay: false,
      patientId: 1,
    };
    await visit("Citas próximas", "evoluciones", async () => {
      await home({
        isDeveloper: true,
        calendarEvents: [event],
        notes: [
          note,
          {
            ...note,
            id: 13,
            status: "anulada",
            annulledAt: stamp,
            createdAt: stamp,
          },
        ],
        appointments: [
          {
            ...appt,
            day: future.split("-").reverse().join("-"),
            time: "12:30",
            start: "12:30",
            createdAt: stamp,
          },
        ],
        railNotice: { text: "Ejemplo", tone: "ok", at: Date.now() },
      });
      await expand();
      await see("Ficha con cita futura y nota anulada");
      await home({ modal: "editPatient", name: lite.name });
      await expand();
      await see("Editar documento y celular");
    });
    await visit("Preingreso recibido", "Pacientes", async () => {
      await click("Nuevo paciente");
      await home({
        pendingPatientIntakes: [{ id: 1, name: lite.name, receivedAt: stamp }],
        patientAttemptedSave: true,
        name: "",
        rut: "123",
        email: "ejemplo",
      });
      await expand();
      await see("Preingreso por revisar y datos inválidos");
    });
    await visit("Avisos del inicio", "Inicio", async () => {
      await home({ ...cases, loadError: "Ejemplo" });
      await expand();
      await see("Inicio con actividad y aviso de recarga");
    });
    await visit("Cita futura editable", "Agenda", async () => {
      const newAppt = {
        day: future,
        name: "",
        phone: "",
        reason: "",
        time: "10:00",
        minutes: 30,
        patientId: null,
        search: "Ana",
        box: "",
        professionalId: 1,
        priority: "",
      };
      await home({
        agendaView: "semana",
        calendarEvents: [event],
        weekStart: future,
        voiceAgendaDay: future,
      });
      await expand();
      await see("Cita de la próxima semana");
      await home({ newAppt, agendaError: "solo lectura", boxes: [box.name] });
      await see("Cita en calendario de solo lectura");
      await home({ newAppt: { ...newAppt, name: lite.name, patientId: 1 } });
      await see("Profesional de una cita vinculada");
      await home({
        newAppt: null,
        agendaEdit: {
          event,
          title: lite.name,
          day: future,
          time: "10:00",
          end: "10:30",
          was: null,
          initial: "",
        },
        agendaError: "solo lectura",
      });
      await see("Editar cita sin acceso de escritura");
    });
  }
  if (!subset || subset === "history") {
    await page.evaluate(() => {
      window.auditPanel = true;
    });
    await visit("Conversación local ficticia", "Inicio", async () => {
      const change = (v) => state("GptLivePanel", v);
      await change({
        launcher: true,
        chatOpen: true,
        chatText: "Prueba",
        chatHistory: [
          { id: "uno", role: "user", text: "Prueba", source: "text" },
        ],
      });
      await state("useNizaChatHistory", {
        selected: "uno",
        conversations: [{ id: "uno", title: "Prueba" }],
        more: 1,
        older: 2,
        error: "Ejemplo",
        loading: false,
      });
      await expand();
      await see("Niza · historial ficticio paginado");
      await change({ confirmDeleteChat: true });
      await see("Niza · confirmación en historial sin enviar");
      await change({
        chatOpen: false,
        launcher: false,
        startupTiming: { trigger: "button", marks: {} },
        handoffNotice: { text: "Prueba", message: "Ensayo", tone: "ok" },
        wakeDevice: "phone",
        handsFreeScreen: true,
      });
      await expand();
      await see("Niza · aviso de dictado y ajustes de teléfono");
    });
    await page.evaluate(() => {
      window.auditPanel = false;
    });
  }
  if (!subset || subset === "pricing") {
    await visit("Protocolo guardado", "presupuestos", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      await home({
        ...cases,
        modal: "budget",
        budgetOrigin: origin,
        budgetItems: budget.items,
        budgetTitle: budget.title,
      });
      await state("BudgetProtocols", { open: true });
      const draft = {
        name: "Protocolo de ejemplo",
        rows: [
          {
            label: "Consulta",
            phase: "1 · Planificación",
            quantity: "1",
            billingUnit: "prestación",
          },
        ],
      };
      await state("BudgetProtocols", {
        draft,
        editing: "demo",
        saved: [
          { ...draft, id: "demo", rows: [{ ...draft.rows[0], quantity: 1 }] },
        ],
        loading: false,
      });
      await expand();
      await see("Aplicación y edición de protocolo guardado");
    });
    await visit("Crear variantes de prestación", "aranceles", async () => {
      await state("ArancelesPanel", {
        creating: true,
        loaded: true,
        loadError: "",
      });
      await state("CreatePrestacionDialog", {
        specialty: "operatoria",
        name: "Ejemplo",
        dimension: "__own",
        ownText: "Uno,Dos",
        rows: { Uno: { on: true, price: "5000" } },
      });
      await expand();
      await see("Precios por variante de prestación");
    });
  }
  if (!subset || subset === "waiting") {
    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Santiago",
    }).format(new Date());
    const entry = {
      id: 1,
      patientId: 2,
      name: "Luz Rojas",
      phone: "",
      preference: "cualquiera",
      note: "Ensayo",
      createdAt: stamp,
    };
    await mock("lista-espera", { entries: [entry] });
    await visit("Atención del día", "Agenda", async () => {
      const change = (v) => state("AgendaBoxDay", v);
      const waiting = {
        ...appt,
        day: today,
        status: "en_espera",
        arrivedAt: new Date().toISOString(),
      };
      await change({
        data: { ...agenda, appointments: [waiting] },
        day: today,
      });
      await see("Paciente esperando box");
      await change({ freed: { ...appt, day: today } });
      await sleep(350);
      await see("Sugerencia tras liberar una hora");
      await change({ freed: null, waitlistOpen: true });
      await sleep(350);
      await state("WaitlistSheet", { patient: lite });
      await see("Lista de espera con paciente seleccionado");
    });
    const block = {
      id: 1,
      boxId: 1,
      day: today,
      start: "09:00",
      end: "10:00",
      reason: "Reunión",
      repeat: "weekly",
      until: null,
      note: "Prueba",
    };
    await mock("agenda-box/blocks", {
      boxes: [box],
      professionals: [pro],
      blocks: [block],
    });
    await visit("Agenda con bloqueos", "Agenda", async () => {
      await home({ blockSeed: { day: today, time: "11:00" } });
      await sleep(400);
      await state("AgendaBlockDialog", {
        repeat: "weekly",
        until: today,
        scope: "id:1",
        reason: "Ejemplo",
        start: "11:00",
        end: "11:30",
        allDay: false,
      });
      await expand();
      await see("Bloqueo semanal existente y nueva franja");
    });
    for (const path of ["lista-espera", "agenda-box/blocks"])
      await page.unroute("http://127.0.0.1/api/" + path + "*");
  }
  if (!subset || subset === "technical") {
    await visit("Pieza con múltiples vistas", "odontograma", async () => {
      const data = {
        teeth: { 36: "Corona" },
        surfaces: {
          36: {
            O: {
              condition: "caries",
              depth: null,
              icdas: null,
              activity: null,
            },
          },
        },
        missingReason: {},
        history: [],
        extras: { 36: ["Fractura"] },
      };
      await home({ ...cases, toothStatuses: { 1: data } });
      await state("Odontogram", { selectedTooth: 36, view3d: true });
      await state("Tooth3DModal", { grown: true, videoFailed: true });
      await see("Corona con lesión y selector de vista");
      await state("Odontogram", { selectedTooth: 11, view3d: true });
      await state("Tooth3DModal", { videoFailed: true });
      await see("Cara palatina de incisivo");
    });
    await visit("Recuperación de arancel", "aranceles", async () => {
      await state("ArancelesPanel", {
        loaded: true,
        loadError: "",
        hidden: ["5001001"],
        showHidden: true,
        query: "consulta de urgencia",
        renamingCode: "5001003",
        codeDraft: "Consulta",
      });
      await expand();
      await see("Editar nombre y recuperar prestación oculta");
    });
    await mock("desarrollador", {
      dentists: [],
      summary: require("../lib/developer-dashboard.ts").dashboardSummary([]),
      generatedAt: stamp,
    });
    await visit("Administración de prueba", "Inicio", async () => {
      await page.evaluate(() => window.auditPage("Dev"));
      await sleep(700);
      await state("NizaDeveloperPanel", {
        summary: {
          canEditCredit: true,
          officialOrganizationCost: null,
          officialCostConfigured: false,
        },
        error: "",
      });
      const data = {
        pool: { enabled: 0, funded_seconds: 600, frozen: 1, revision: 1 },
        totals: { granted: 0, spent: 0, overrun: 0 },
        users: [
          {
            id: "demo",
            name: "Ensayo",
            email: "prueba@example.test",
            registered: true,
            availableSeconds: 0,
            spentSeconds: 0,
            revision: 1,
            inUse: false,
          },
        ],
        pending: 0,
        holds: [
          {
            canReconcile: true,
            token: "demo",
            owner: "Demo",
            startedMs: Date.parse(stamp),
          },
        ],
      };
      await state("NizaAllocationPanel", { data, fund: "12", fundDirty: true });
      await state("UserAllocation", { value: "2" });
      await state("NizaDiagnostics", { serverDeveloper: true });
      await expand();
      await see("Desarrollador · fondo ficticio y diagnóstico sin conexión");
      await state("NizaDiagnosticRecovery", { selected: "recheck_storage" });
      await expand();
      await see("Desarrollador · confirmación sin ejecutar diagnóstico");
      const drug = {
        principio: "Ensayo",
        indicacion: "",
        forma: "",
        fuente: { url: "https://example.test/", titulo: "Ejemplo" },
        adulto: {},
        contraindicaciones: [],
        precauciones: [],
        pediatrico: [],
        grave: "",
      };
      await state("PharmacologyValidationPanel", {
        loaded: true,
        canReview: true,
        selected: "demo",
        rows: [
          {
            candidate: { id: "demo", hash: "demo", precheck: "", drug },
            review: {
              id: 1,
              decision: "reviewed",
              scope: "Prueba",
              note: "Ejemplo",
              reviewed_at: stamp,
              evidence: "Prueba",
              reviewer_email: "prueba@example.test",
            },
          },
        ],
      });
      await expand();
      await see("Desarrollador · revisión registrada simulada");
      await state("PharmacologyRegimenEditor", { loaded: true });
      await expand();
      await see("Desarrollador · campos de pauta vacíos");
    });
    await page.unroute("http://127.0.0.1/api/desarrollador*");
  }
  if (!subset || subset === "intakePlus") {
    await visit("Inicio con pacientes recientes", "Inicio", async () => {
      const today = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "America/Santiago",
      }).format(new Date());
      const event = {
        id: 1,
        title: lite.name,
        startAt: today + "T14:00:00Z",
        endAt: today + "T14:30:00Z",
        sourceTimeZone: "America/Santiago",
        htmlLink: null,
        status: "confirmed",
        allDay: false,
        patientId: 1,
      };
      await home({
        ...cases,
        calendarEvents: [
          event,
          {
            ...event,
            id: 2,
            startAt: today + "T18:00:00Z",
            endAt: today + "T18:30:00Z",
          },
        ],
      });
      await state("TodayPanel", { recentOpen: true });
      await see("Actividad y lista de pacientes recientes");
      await state("TodayPanel", { query: "Ana" });
      await see("Paciente encontrado al inicio");
    });
    await visit("Preferencias de dictado", "Inicio", async () => {
      await home({ profileOpen: true });
      await expand();
      await sleep(350);
      await state("PersonalGlossaryPanel", {
        state: {
          terms: [
            {
              id: 1,
              heard: "Ejemplo",
              written: "Prueba",
              hits: 3,
              active: true,
            },
          ],
          enabled: true,
          activateAt: 3,
        },
        error: "",
      });
      await expand();
      await see("Términos personales de dictado");
    });
    await visit("Revisión de antecedentes", "evoluciones", async () => {
      const saved = {
        ...require("../lib/anamnesis.ts").emptyAnamnesis(),
        allergies: "Penicilina",
        anticoagulants: "si",
        conditions: ["diabetes"],
      };
      await state("AnamnesisButton", { saved, loadedFor: 1, open: true });
      await expand();
      await see("Preguntas de seguimiento de antecedentes");
    });
    await visit("Prestación por zona", "presupuestos", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      const line = {
        ...item,
        teeth: [],
        tooth: null,
        label: "Restauración pieza 16",
        discountAmount: 5000,
        code: "5001003",
      };
      await home({
        ...cases,
        modal: "budget",
        budgetOrigin: origin,
        budgetItems: [line],
        budgetTitle: budget.title,
      });
      await state("BudgetItemsEditor", { prices: { 5001003: 40000 } });
      await expand();
      await see("Descuento fijo y números de pieza ambiguos");
      await state("WherePicker", { pending: "cuadrante" });
      await see("Selección de cuadrante");
      await state("PrestacionField", { open: true });
      await see("Resultados de prestación");
    });
    await visit("Presupuesto por texto", "presupuestos", async () => {
      await home({ quickBudgetOpen: true });
      await state("QuickBudgetBody", {
        text: "Consulta de urgencia y limpieza dental",
        pricesState: "ready",
        prices: { 5001003: 30000 },
      });
      await expand();
      await see("Presupuesto rápido con resultado");
    });
    await visit("Receta con dos filas", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await change({ requestedPatientId: 1, query: "" });
      await sleep(450);
      const row = {
        nombre: "Ejemplo",
        cantidad: "",
        pauta: "Prueba",
        dosis: "",
        via: "",
        frecuencia: "",
        duracion: "",
      };
      await change({
        kind: "receta",
        composing: true,
        content: {
          medicamentos: JSON.stringify([row, { ...row, nombre: "Ensayo" }]),
          prescripcion: "Prueba",
          diagnostico: "",
          indicacion: "",
          instrucciones: "",
        },
      });
      await expand();
      await see("Edición de dos líneas de receta");
    });
  }
  if (!subset || subset === "notices") {
    await visit("Resumen con actividad", "Inicio", async () => {
      await home({ ...cases, section: "Resumen" });
      await sleep(400);
      const finding = {
        key: "demo",
        patientName: lite.name,
        patientId: 1,
        message: "Ensayo",
        fix: "Ejemplo",
        rule: "prueba",
        severity: "alta",
        decision: "abierta",
      };
      await state("useAudit", {
        report: {
          findings: [finding, { ...finding, key: "demo2", decision: "real" }],
          abiertas: 1,
          real: 1,
          falsa: 0,
          precision: null,
          iaDisponible: false,
          pendientesIA: 0,
          titular: true,
        },
      });
      await expand();
      await see("Observaciones de auditoría y actividad");
    });
    await visit("Recepción de formulario", "Inicio", async () => {
      await home({
        viewerEmail: "prueba@example.test",
        intakeAlertSound: false,
        pendingPatientIntakes: [
          { id: 5, name: lite.name, receivedAt: new Date().toISOString() },
        ],
      });
      await see("Aviso de preingreso reciente");
    });
    await visit("Aclarar evolución", "evoluciones", async () => {
      await home(cases);
      const change = (v) => state("ClinicalDictation", v);
      await change({
        ...changes,
        outcome: { proposal, aiError: "Ensayo de recuperación" },
        literalFallback: true,
      });
      await see("Dictado literal con error de corrección");
      await change({
        amend: { ...note, label: "Ejemplo" },
        outcome: null,
        literalFallback: false,
      });
      await see("Adición a sesión existente");
      const body = "Consulta de prueba";
      await change({
        ...changes,
        amend: null,
        evolutionBody: body,
        teeth: [],
        perioItems: [],
        dxItems: [],
        dxSearch: "caries",
        outcome: {
          proposal: {
            ...proposal,
            transcript: body,
            evolution: { title: note.title, body },
          },
        },
      });
      await expand();
      await see("Avisos y diagnósticos sugeridos");
    });
    await visit("Material asignado a cirugía", "implantologia", async () => {
      const treatmentPlan =
        require("../lib/implants.ts").emptyImplantTreatmentPlan();
      const implant = {
        id: 1,
        phase: "cirugia",
        note: "",
        brand: "",
        system: "",
        connection: "",
        tooth: "16",
        diameter: null,
        length: null,
        placedOn: day,
        torque: null,
        isq: null,
        productId: null,
        images: [],
        history: [{ phase: "cirugia", date: day }],
        stageNotes: {},
        treatmentPlan,
      };
      const draft = {
        ...implant,
        productId: "",
        diameter: "",
        length: "",
        torque: "",
        isq: "",
        treatmentPlan: {
          ...treatmentPlan,
          plannedDiameter: "",
          plannedLength: "",
        },
      };
      await state("ImplantologyPanel", {
        implants: [implant],
        draft,
        baseline: JSON.stringify(draft),
        tab: "etapas",
        stage: { phase: "cirugia", date: day, eventDate: day, note: "" },
      });
      await sleep(450);
      const product = {
        id: 1,
        patientId: 1,
        imageId: null,
        category: "implante",
        brand: "Ensayo",
        reference: "",
        lot: "",
        serial: "",
        expiry: "",
        manufacturer: "",
        tooth: "16",
        note: "",
        placedOn: day,
        aiRead: false,
        createdByName: "Prueba",
        createdAt: stamp,
        imageUrl: "",
        thumbUrl: "",
        model: "",
        diameter: "",
        length: "",
        registration: "",
        manufactured: "",
        gtin: "",
        details: [{ name: "Prueba", value: "Ensayo" }],
        code: "",
        kind: "Otro",
        implantId: 1,
        stage: "cirugia",
      };
      await state("BiomedicalProducts", {
        products: [product, { ...product, id: 2, implantId: null, stage: "" }],
        error: "",
      });
      await expand();
      await see("Material registrado y pendiente de asignación");
      await page
        .getByTestId("stage-pieces")
        .getByRole("button", { name: /^Editar / })
        .first()
        .click({ timeout: 10000 });
      await sleep(200);
      await state("BiomedicalProducts", { more: true });
      await expand();
      await see("Cambiar material de fase");
    });
  }
  if (!subset || subset === "forms") {
    await visit("Cita por confirmar", "Agenda", async () => {
      await home({
        pendingDelete: { who: lite.name, when: day, detail: "Prueba" },
      });
      await see("Confirmación de borrado sin ejecutar");
    });
    await visit("Política de planes", "presupuestos", async () => {
      await home(cases);
      await state("BudgetCardsBoard", {
        editingValidity: true,
        validityText: "60",
      });
      await state("BudgetTrash", {
        rows: [
          {
            id: 2,
            groupId: 2,
            total: 50000,
            title: "Plan descartado",
            daysLeft: 3,
          },
        ],
        error: "",
      });
      await expand();
      await see("Vigencia y recuperación de presupuestos");
    });
    await visit("Clínica y marca", "Inicio", async () => {
      await home({ clinicOpen: true });
      await sleep(400);
      await page.evaluate(() => {
        const b = window.auditState,
          f = b["ClinicDialog.form"][0];
        b["ClinicDialog.original"][1](f);
        b["ClinicDialog.form"][1]({
          ...f,
          clinicName: "Clínica de ensayo",
          logo: "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
        });
      });
      await state("ClinicDialog", { loading: false, error: "" });
      await see("Logotipo y datos modificados");
    });
    await visit("Contacto respondido", "Inicio", async () => {
      await home({ contactOpen: true });
      await state("ContactDialog", { sent: true });
      await see("Acuse de recibo de contacto");
    });
    await visit("Importación con numeración", "Configuración", async () => {
      const tables = {
        pacientes: [{ Nombre: "Ana", Apellido: "Pérez", DNI: "11111111-1" }],
        tratamientos: [
          {
            Zona: "21",
            "Nombre Paciente": lite.name,
            "DNI Paciente": "11111111-1",
            "Número Plan de tratamiento": "1",
          },
        ],
      };
      await state("ConfiguracionPanel", { tables });
      await state("SignatureEditor", {
        mark: "",
        locked: false,
        hasImage: true,
        dirty: true,
      });
      await expand();
      await see("Elegir numeración y guardar timbre editado");
      await state("ConfiguracionPanel", { numbering: "chile" });
      await see("Importación con numeración chilena");
      await state("ConfiguracionPanel", { confirming: true });
      await see("Confirmar carga de historial sin importar");
    });
    await visit("Opciones del preingreso", "Pacientes", async () => {
      await click("Preingreso");
      await state("PreingresoMenu", { waitingRoomExpanded: true });
      await see("Preingreso para sala de espera");
    });
  }
  if (!subset || subset === "profiles") {
    const email = "ensayo@example.test";
    await visit("Paciente con pasaporte", "Pacientes", async () => {
      await click("Nuevo paciente");
      await home({ docType: "pasaporte" });
      await expand();
      await see("País del documento extranjero");
    });
    const stampMark = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.getContext("2d").fillText("Ensayo", 20, 30);
      return c.toDataURL();
    });
    await mock("documentos/imagen", {
      documentMark: stampMark,
      stampMark,
      locked: false,
      stampLocked: false,
    });
    await visit("Timbre desplazado", "Configuración", async () => {
      await home({ viewerEmail: email, calendarSnapshotAt: stamp });
      await expand();
      await sleep(400);
      await expand();
      await page.evaluate(() => {
        const [x, set] = window.auditState["StampPlacement.layout"];
        set({ ...x, dx: 0.2 });
      });
      await state("SpeakDentPrintSettings", {
        key: "ensayo",
        printers: [{ name: "Impresora de prueba", default: true }],
      });
      await see("Impresora ficticia y posición de timbre");
    });
    await page.unroute("http://127.0.0.1/api/documentos/imagen*");
    await visit("Calendarios disponibles", "Inicio", async () => {
      await home({ profileOpen: true, viewerEmail: email });
      await sleep(450);
      await expand();
      await state("CalendarSources", {
        accounts: [
          {
            id: "demo",
            email,
            connectedAt: stamp,
            lastSyncAt: stamp,
            lastResult: null,
            ok: true,
            canWrite: true,
          },
        ],
        choices: [
          {
            account: "demo",
            id: "ejemplo",
            summary: "Ensayo",
            enabled: true,
            isPrimary: false,
          },
        ],
        error: "",
      });
      await expand();
      await see("Selección de calendario en perfil");
    });
    await mock("desarrollador", {
      dentists: [],
      summary: require("../lib/developer-dashboard.ts").dashboardSummary([]),
      generatedAt: stamp,
    });
    await visit("Diagnóstico de operación", "Inicio", async () => {
      await page.evaluate(() => window.auditPage("Dev"));
      await sleep(750);
      await state("NizaDeveloperPanel", {
        summary: {
          canEditCredit: true,
          officialOrganizationCost: null,
          officialCostConfigured: false,
        },
        failures: [
          { at: stamp, tool: "prueba", screen: "Inicio", reason: "Ensayo" },
        ],
        error: "",
      });
      const professional = {
        professionalId: "demo",
        email,
        status: "pendiente",
        fullName: "Luz Rojas",
        profession: "Ejemplo",
        regSis: "",
        specialties: [],
        run: "",
        validationCode: "",
        issuedOn: day,
        updatedAt: stamp,
        reviewNote: "",
      };
      await state("PrestadoresReview", {
        rows: [
          professional,
          { ...professional, professionalId: "otro", status: "aprobado" },
        ],
        loading: false,
        error: "",
      });
      const rows = ["api", "formulario", "turnos", "voz", "menu"].map(
        (source) => ({
          source,
          task: "agenda",
          previous: "inicio",
          seconds: 1,
          result: source === "api" ? "aceptado" : "uno",
          total: 3,
        }),
      );
      await state("SpeakDentUsageDashboard", {
        rows,
        loading: false,
        error: "",
      });
      await expand();
      await see(
        "Desarrollador · comprobación de prestadores y actividad ficticia",
      );
    });
    await page.unroute("http://127.0.0.1/api/desarrollador*");
    await visit("Visor de malla", "cadcam", async () => {
      await state("CadcamPanel", {
        viewing: {
          key: "1",
          format: "stl",
          url: "/ensayo.stl",
          name: "Ensayo",
        },
        loaded: true,
        error: "",
      });
      await sleep(450);
      await state("CadViewer", { state: "listo" });
      await see("Controles del visor de malla en estado listo");
    });
  }
  if (!subset || subset === "course") {
    const { newCase } = require("../lib/endodontics.ts");
    const c = newCase("demo", 36, day);
    const sessionEntry = {
      id: "uno",
      date: day,
      steps: [],
      irrigants: [],
      medication: "",
      temporary: "",
      notes: "Ejemplo",
    };
    c.sessions = [sessionEntry];
    c.obturation.date = day;
    c.followUps = [
      {
        id: "uno",
        date: day,
        pai: 1,
        symptoms: "",
        outcome: "",
        notes: "Ejemplo",
      },
    ];
    c.rx = [{ imageId: 1, stage: "Inicial", date: day }];
    const exam = {
      id: 1,
      recordedAt: stamp,
      teeth: { 36: { sites: { MV: { depth: 7, bleeding: true } } } },
    };
    await visit("Seguimiento de conductos", "endodoncia", async () => {
      await home({
        clinicalImages: [
          {
            id: 1,
            patientId: 1,
            kind: "RX endodoncia",
            url: "/prueba-rx.png",
            addedAt: day,
            name: "ensayo.png",
            note: "Prueba",
            createdAt: stamp,
            size: 300,
            tooth: 36,
            contentType: "image/png",
          },
        ],
      });
      const change = (v) => state("EndodonticsPanel", v);
      const data = { version: 1, cases: [c] };
      await change({
        data,
        selectedId: "demo",
        section: "Sesiones",
        session: { ...sessionEntry, id: "", toChart: false },
      });
      await expand();
      await see("Sesión de endodoncia con nota escrita");
      await change({ section: "Controles" });
      await expand();
      await see("Seguimiento con obturación previa");
      await change({ section: "RX" });
      await expand();
      await see("Radiografía asociada a conducto");
      await change({
        section: "Informe",
        data: {
          version: 1,
          cases: [{ ...c, closedReason: "Derivado a especialista" }],
        },
      });
      await see("Ficha de endodoncia cerrada");
    });
    await visit("Alertas de examen", "Inicio", async () => {
      await home({ section: "Resumen", periodontalExams: { 1: [exam] } });
      await see("Resumen de atención periodontal");
    });
    await visit("Seguimiento de pieza tratada", "odontograma", async () => {
      const crown = {
        source: "evolution",
        material: "Zirconio",
        foundation: "tooth",
        clinicalDate: day,
      };
      const stages = ["Sin hallazgos", "Fractura", "Corona"].map((status) => ({
        status,
        surfaces: {},
        missingReason: null,
        crown: status === "Corona" ? crown : null,
      }));
      const history = [1, 2].map((i) => ({
        id: "demo" + i,
        tooth: 36,
        recordedAt: "2026-12-1" + i + "T12:00:00Z",
        clinicalDate: "2026-12-1" + i,
        eventType: "status",
        source: "manual",
        title: "Ensayo",
        detail: "Ejemplo",
        before: stages[i - 1],
        after: stages[i],
      }));
      const data = {
        teeth: { 36: "Corona" },
        surfaces: {},
        missingReason: {},
        crowns: { 36: crown },
        history,
        extras: { 36: ["Fractura"] },
      };
      const plan = {
        ...budget,
        items: [
          { ...item, tooth: 36, teeth: [36], label: "Corona en pieza 36" },
        ],
      };
      await home({
        budgets: [plan],
        periodontalExams: { 1: [exam] },
        toothStatuses: { 1: data },
        endoByPatient: {
          1: { version: 1, cases: [{ ...c, prior: true, priorYear: "2022" }] },
        },
      });
      await state("Odontogram", { selectedTooth: 36, crownOpen: false });
      await expand();
      await see("Historia de corona y endodoncia anterior");
      await state("Odontogram", { view3d: true, crownOpen: false });
      await sleep(400);
      await expand();
      await see("Opciones de soporte y etapas de la corona");
    });
  }
  if (!subset || subset === "clarify") {
    await visit("Dictado con plan y diagnóstico", "evoluciones", async () => {
      const diagnoses = [{ code: "DA08.0", title: "Ejemplo", tooth: 16 }];
      await home({ ...cases, notes: [{ ...note, diagnoses }] });
      const change = (v) => state("ClinicalDictation", v);
      const body = "Ensayo de atención en pieza 16";
      const planned = {
        id: "linea",
        tooth: null,
        zones: [],
        surfaces: [],
        kind: "plan",
        category: "otro",
        what: "Ejemplo",
        prestacion: "Prueba",
        state: "ok",
        pendingBudget: true,
        canBudget: true,
      };
      const match = {
        budgetId: 1,
        budgetTitle: budget.title,
        index: 0,
        label: item.label,
        from: "pendiente",
        to: "realizado",
      };
      await change({
        ...changes,
        workingText: "Texto para corregir",
        evolutionBody: body,
        outcome: {
          proposal: {
            ...proposal,
            evolution: { title: note.title, body },
            transcript: "Prueba de interfaz",
          },
        },
        dxItems: [
          {
            ...review,
            decision: "rejected",
            code: "",
            title: "Ejemplo",
            findingsText: "",
            codeSearch: "caries",
          },
        ],
        lines: [planned],
      });
      await page.evaluate(() =>
        window.auditState["ClinicalDictation.lineSelected"][1](
          new Set(["linea"]),
        ),
      );
      await state("EvolutionLinesBlock", { openId: "linea" });
      await expand();
      await see("Selección de zonas y destino de presupuesto");
      await change({
        lines: [
          {
            ...planned,
            kind: "realizado",
            pendingBudget: false,
            match,
            options: [match, { ...match, index: 1, label: "Otra prestación" }],
          },
        ],
        dxItems: [],
      });
      await state("EvolutionLinesBlock", { openId: "linea" });
      await expand();
      await see("Elegir entre dos prestaciones coincidentes");
    });
    await visit("Anulación de nota dictada", "evoluciones", async () => {
      await home(cases);
      await state("ClinicalDictation", {
        open: true,
        transcript: "Anula la última evolución",
      });
      await state("VoiceCommandCard", { mode: "annul" });
      await see("Motivo de anulación de la última nota");
      await state("VoiceCommandCard", { step: "confirm" });
      await see("Confirmar o volver sin anular");
    });
    await visit("Respuesta de pieza por voz", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      const change = (v) => state("ToothDictation", v);
      await change({
        open: true,
        mode: "plan",
        step: "plan",
        choosing: false,
        planText: "Ensayo",
        answerMethod: "voice",
        answerReady: false,
        audioStatus: "recording",
      });
      await see("Interfaz de grabación simulada sin micrófono");
      await change({
        audioStatus: "idle",
        answerReady: true,
        answerMethod: "manual",
        planText: "Ensayo",
      });
      await see("Revisión previa al análisis de pieza");
      await change({
        proposalReady: true,
        diagnosisPreview: { changes: [], held: [], otherTeeth: [] },
        planItems: [item, { ...item, label: "Otra prestación" }],
      });
      await expand();
      await see("Plan con dos prestaciones para pieza");
    });
  }
  if (!subset || subset === "more") {
    await visit("Ortodoncia con registros", "ortodoncia", async () => {
      const { emptyOrtho, PHOTO_SLOTS } = require("../lib/orthodontics.ts");
      const data = emptyOrtho();
      data.templates = [
        {
          id: "demo",
          label: "Inicial",
          date: day,
          photos: { [PHOTO_SLOTS[0].key]: 1 },
        },
      ];
      data.controls = [
        {
          id: "c1",
          date: day,
          notes: "Prueba",
          upperArch: "",
          lowerArch: "",
          elastics: "",
          hygiene: "",
        },
      ];
      const image = {
        id: 1,
        patientId: 1,
        kind: "Foto ortodoncia",
        url: "/prueba-foto.png",
        tooth: null,
        name: "foto.png",
        note: "",
        addedAt: day,
        createdAt: stamp,
        size: 300,
        contentType: "image/png",
      };
      await home({
        clinicalImages: [image, { ...image, id: 2, kind: "RX ortodoncia" }],
      });
      for (const section of [
        "Resumen",
        "Fotos",
        "Controles",
        "RX y CF",
        "Plan técnico",
      ]) {
        await state("OrthodonticsPanel", {
          data,
          dirty: true,
          loaded: true,
          section,
        });
        await expand();
        await see("Ortodoncia con historial · " + section);
      }
    });
    await visit("Importación con coincidencias", "Configuración", async () => {
      await page.evaluate(() =>
        window.auditState["PatientImportPanel.existing"][1](
          new Set(["111111111"]),
        ),
      );
      await state("PatientImportPanel", {
        sheets: [
          {
            id: "demo",
            file: "ejemplo.csv",
            sheet: "Hoja",
            header: ["Nombre completo", "RUT"],
            rows: [
              [lite.name, "11.111.111-1"],
              ["Luz Rojas", ""],
            ],
            firstLine: 2,
            mapping: ["nombreCompleto", "rut"],
          },
        ],
      });
      await expand();
      await see("Omitir o completar fichas coincidentes");
    });
    await visit("Cambiar plazo del plan", "presupuestos", async () => {
      await home(cases);
      await page
        .locator('[data-testid^="budget-filter-"]')
        .first()
        .waitFor({ timeout: 5000 });
      await page
        .getByRole("button", { name: "Cambiar", exact: true })
        .first()
        .click({ timeout: 5000 });
      await sleep(300);
      await see("Edición del plazo de vigencia");
    });
    await visit("Nuevo precio por prestación", "aranceles", async () => {
      await state("ArancelesPanel", {
        creating: true,
        loaded: true,
        loadError: "",
      });
      await state("CreatePrestacionDialog", {
        specialty: "operatoria",
        name: "Ensayo",
        dimension: "",
        single: "5000",
      });
      await see("Prestación de precio único");
    });
    await visit("Hora hasta medianoche", "Agenda", async () => {
      await home({ blockSeed: { day, time: "23:00", minutes: 60 } });
      await state("AgendaBlockDialog", { allDay: false, end: "24:00" });
      await see("Fin de bloqueo a medianoche");
    });
    await visit("Teléfono en espera", "Agenda", async () => {
      await state("AgendaBoxDay", { data: agenda, day, waitlistOpen: true });
      await state("WaitlistSheet", {
        name: "Luz Rojas",
        query: "Luz Rojas",
        patient: null,
      });
      await see("Nuevo contacto de la lista de espera");
    });
  }
  if (!subset || subset === "recordsPlus") {
    await visit("Detalle de antecedentes", "evoluciones", async () => {
      const { emptyAnamnesis, withFollowUp } = require("../lib/anamnesis.ts");
      const saved = { ...emptyAnamnesis(), conditions: ["asma"] };
      const q = require("../lib/clinical-alerts.ts")
        .clinicalAlerts(saved, {})
        .alerts.find((x) => x.question).question;
      const change = (v) => state("AnamnesisButton", v);
      await change({ saved, loadedFor: 1, peek: true });
      await expand();
      await see("Resumen de antecedentes y preguntas abiertas");
      await change({
        saved: withFollowUp(
          saved,
          q.id,
          q.options[0][0],
          q.basis,
          new Date().toISOString().slice(0, 10),
        ),
      });
      await expand();
      await see("Revisión de respuesta registrada");
      await change({ peek: false, open: true });
      await state("AnamnesisDialog", {
        mode: "interview",
        transcript: "Ejemplo",
        turns: [{ speaker: "paciente", text: "Ejemplo" }],
      });
      await expand();
      await see("Entrevista de antecedentes simulada");
    });
    await visit("Consentimiento con enlace", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await home(cases);
      await change({ requestedPatientId: 1, query: "" });
      await sleep(450);
      const doc = {
        id: 1,
        patientId: 1,
        kind: "consentimiento",
        title: "Ensayo",
        content: "{}",
        status: "emitido",
        createdBy: "test@example.test",
        createdAt: stamp,
        issuedAt: stamp,
      };
      await change({
        documentsState: { patientId: 1, documents: [doc], error: "" },
        activeDocumentId: 1,
        composing: false,
      });
      await state("ConsentSigningCard", {
        link: {
          url: "https://example.test/ensayo",
          message: "Prueba",
          whatsapp: null,
        },
      });
      await expand();
      await see("Enlace de consentimiento listo sin enviar");
      await change({
        activeDocumentId: null,
        kind: "consentimiento",
        composing: true,
      });
      await state("ConsentTemplatePicker", {
        specialty: require("../lib/consent-templates.ts")
          .CONSENT_SPECIALTIES[0],
      });
      await expand();
      await see("Procedimientos para consentimiento");
      await change({
        kind: "certificado",
        content: {
          descripcion: "Ejemplo",
          indicacion: "Ejemplo",
          diagnostico: "Ensayo",
          motivo: "Prueba",
        },
      });
      await expand();
      await see("Certificado con texto para corregir");
      await page.evaluate(() => {
        const bag = window.auditState;
        bag["RewriteDocumentButton.change"][1]({
          before: {},
          after: bag["DocumentationPanel.content"][0],
        });
      });
      await see("Deshacer corrección de certificado");
    });
    await visit("Próxima consulta de hoy", "Inicio", async () => {
      const start = Date.now() + 120000;
      const event = {
        id: 1,
        title: lite.name,
        startAt: new Date(start).toISOString(),
        endAt: new Date(start + 1800000).toISOString(),
        sourceTimeZone: "America/Santiago",
        allDay: false,
        status: "confirmed",
        patientId: 1,
      };
      await home({
        calendarEvents: [
          event,
          {
            ...event,
            id: 2,
            startAt: new Date(start + 2100000).toISOString(),
            endAt: new Date(start + 3900000).toISOString(),
          },
        ],
      });
      await expand();
      await see("Ficha de cita próxima y paciente siguiente");
    });
    await visit("Recarga de caja", "Caja", async () => {
      await state("CashRegisterSection", {
        current: null,
        error: "Prueba",
        busy: false,
      });
      await see("Reintentar consulta de caja");
    });
  }
  if (!subset || subset === "checks") {
    await visit("Edición de prioridad", "evoluciones", async () => {
      await home({
        ...cases,
        modal: "editAppointment",
        editingAppointmentId: 1,
        apptDate: day,
        apptTime: "10:00",
      });
      await state("usePriorities", { loaded: true, error: "", items: [] });
      await home({
        priorityEdit: {
          on: true,
          note: "Ejemplo",
          remindDays: 1,
          repeatEvery: 0,
        },
      });
      await expand();
      await see("Datos de prioridad al cambiar cita");
    });
    await visit("Programación de seguimiento", "evoluciones", async () => {
      await home(cases);
      await state("PatientNextControl", { formFor: 1 });
      await state("ScheduleControlForm", {
        dueOn: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        time: "10:00",
        reason: "Ejemplo",
      });
      await see("Control con fecha y motivo");
      await state("PatientNextControl", {
        formFor: null,
        notice: { patientId: 1, status: "ok", day, time: "10:00" },
      });
      await see("Aviso de control agendado simulado");
    });
    await visit("Identificación radiográfica", "imagenes", async () => {
      await state("PatientImages", { auto: false, choosingRadiograph: true });
      await see("Tipo de radiografía en el lienzo");
    });
    await visit("Revisión de transferencia", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await change({ requestedPatientId: 1, query: "" });
      await sleep(450);
      await change({ kind: "receta", composing: true });
      await expand();
      await page.evaluate(() => {
        const bag = window.auditState,
          content = bag["DocumentationPanel.content"][0],
          key = JSON.stringify([1, content, "", "", ""]);
        bag["PharmacologyTransferCard.preview"][1]({
          key,
          value: {
            medication: { nombre: "Ejemplo", cantidad: "", via: "", dosis: "" },
            reference: {
              principle: "Ensayo",
              indication: "Ejemplo",
              presentation: "Prueba",
              source: "Ejemplo",
              reviewId: 1,
              version: "demo",
            },
            exclusions: "",
            maximum: "",
            assessment: { issues: [] },
            fingerprint: "demo",
          },
        });
      });
      await state("PharmacologyTransferCard", { confirmed: true });
      await expand();
      await see("Confirmación de traspaso sin incorporar datos");
    });
  }
  if (!subset || subset === "billing") {
    const email = "ensayo@example.test";
    await visit("Cita para paciente conocido", "Agenda", async () => {
      await state("AgendaBoxDay", { data: agenda, day, draft: appt });
      await state("SlotSheet", { tab: "bloqueo", blockReason: "Ensayo" });
      await expand();
      await see("Franja con motivo de bloqueo");
    });
    await visit("Historial de ficha anulado", "historial", async () => {
      await home({
        ...cases,
        notes: [
          note,
          { ...note, id: 43, status: "anulada", annulledAt: stamp },
        ],
      });
      await expand();
      await see("Mostrar entradas anuladas de ficha");
    });
    await visit("Abono preparado", "presupuestos", async () => {
      await home({ ...cases, paymentBudgetId: 1 });
      await state("BudgetPaymentDialog", {
        amountText: "100",
        paidOn: "2026-01-12",
        method: "efectivo",
        requestId: "ensayo",
      });
      await see("Abono listo sin registrar");
    });
    await visit("Enlace configurado", "Pagos", async () => {
      await home({ ...cases, paymentLinkPatientId: 1, paymentLinkBudgetId: 1 });
      await page.evaluate(() => {
        const [patients, set] = window.auditState["Home.patients"];
        set(
          patients.map((x) => ({
            ...x,
            phone: "+56900000000",
            email: "prueba@example.test",
          })),
        );
      });
      const urls = {
        mercadopago: "https://example.test/ensayo",
        transbank: "",
      };
      await state("usePaymentLinks", {
        paymentUrls: urls,
        savedUrls: urls,
        loadingLink: false,
        linkError: "",
      });
      await state("PaymentLinkPanel", { amount: "100" });
      await see("Compartir enlace configurado sin enviar");
    });
    await visit("Prestaciones con precio propio", "presupuestos", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      await home({
        ...cases,
        modal: "budget",
        budgetOrigin: origin,
        budgetItems: [{ ...item, label: "Consulta" }],
        budgetTitle: budget.title,
      });
      await state("BudgetItemsEditor", {
        customs: [
          {
            id: 11,
            name: "Consulta de ensayo",
            specialty: "general",
            price: 10000,
          },
        ],
      });
      await page
        .getByPlaceholder(/rehabilitación protésica/)
        .first()
        .focus({ timeout: 5000 });
      await sleep(450);
      await see("Coincidencias del catálogo y del arancel propio");
    });
    await visit("Formato modificado", "presupuestos", async () => {
      await home({ ...cases, printingBudgetId: 1 });
      await sleep(450);
      const saved = require("../lib/budget-format.ts").DEFAULT_FORMAT;
      const clinic = { ...saved.clinic, name: "Ejemplo" };
      await state("BudgetPrintBody", {
        saved,
        draft: { ...saved, clinic },
        profileClinic: clinic,
        editable: true,
        loadFailed: false,
        resend: {
          receiptId: "ensayo",
          token: 1,
          digest: "demo",
          to: email,
          from: email,
        },
      });
      await expand();
      await see("Recuperar datos clínicos y guardar formato");
    });
    await visit("Correo de remitente", "Imagenología recibida", async () => {
      await state("InboxSenders", {
        senders: [],
        pending: null,
        email,
        error: "",
      });
      await expand();
      await see("Solicitud preparada sin enviar el código");
    });
  }
  function implantCase() {
    const treatmentPlan =
      require("../lib/implants.ts").emptyImplantTreatmentPlan();
    const implant = {
      id: 1,
      phase: "cirugia",
      note: "",
      brand: "",
      system: "",
      connection: "",
      tooth: "16",
      diameter: null,
      length: null,
      placedOn: day,
      torque: null,
      isq: null,
      productId: null,
      images: [],
      history: [{ phase: "cirugia", date: day }],
      stageNotes: {},
      treatmentPlan,
    };
    const draft = {
      ...implant,
      productId: "",
      diameter: "",
      length: "",
      torque: "",
      isq: "",
      treatmentPlan: {
        ...treatmentPlan,
        plannedDiameter: "",
        plannedLength: "",
      },
    };
    return { implant, draft };
  }
  if (!subset || subset === "adaptive") {
    const viewport = page.viewportSize();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await visit("Cámara de ortodoncia", "ortodoncia", async () => {
        const data = require("../lib/orthodontics.ts").emptyOrtho();
        data.templates = [
          { id: "demo", label: "Inicial", date: day, photos: {} },
        ];
        await state("OrthodonticsPanel", {
          data,
          loaded: true,
          section: "Fotos",
        });
        await state("CameraButton", { android: true });
        await see("Fotos de ortodoncia · modo Android simulado");
      });
      await visit("Imagen de implante", "implantologia", async () => {
        const { implant, draft } = implantCase();
        await state("ImplantologyPanel", {
          implants: [implant],
          draft,
          baseline: JSON.stringify(draft),
          tab: "imagenes",
        });
        await state("CameraButton", { android: true });
        await see("Imagen de implante · modo Android simulado");
        await state("ImplantologyPanel", {
          open: {
            id: 1,
            url: "/imagen.png",
            name: "Ensayo",
            note: "Prueba",
            kind: "Foto clínica",
            addedAt: day,
          },
        });
        await see("Visor de imagen del implante en móvil");
        await state("ImplantologyPanel", {
          open: null,
          tab: "etapas",
          stage: { phase: "cirugia", date: day, eventDate: day, note: "" },
        });
        await state("CameraButton", { android: true });
        await expand();
        await see("Fotos de etapa · modo Android simulado");
      });
      await visit("Tratamiento profesional", "Configuración", async () => {
        await expand();
        await sleep(450);
        await state("ProfessionalTitleSetting", {
          state: "listo",
          title: "Dr.",
          name: "Prueba",
        });
        await see("Tratamiento profesional en móvil");
      });
      await visit("Cita prioritaria móvil", "evoluciones", async () => {
        await home({
          ...cases,
          modal: "editAppointment",
          editingAppointmentId: 1,
          apptDate: day,
          apptTime: "10:00",
        });
        await state("usePriorities", { loaded: true, error: "", items: [] });
        await home({
          priorityEdit: {
            on: true,
            note: "Ejemplo",
            remindDays: 1,
            repeatEvery: 0,
          },
        });
        await see("Editar prioridad en móvil");
      });
      await visit("Prioridad de franja", "Agenda", async () => {
        await state("AgendaBoxDay", { data: agenda, day, draft: appt });
        await state("SlotSheet", {
          tab: "cita",
          patient: lite,
          priority: { on: true, remindDays: 3, repeatEvery: 1 },
        });
        await see("Prioridad al crear una cita en móvil");
      });
      await visit("Certificado móvil", "Documentación", async () => {
        const change = (v) => state("DocumentationPanel", v);
        await change({ requestedPatientId: 1, query: "" });
        await sleep(450);
        await change({
          kind: "certificado",
          composing: true,
          content: {
            descripcion: "Ejemplo",
            indicacion: "Ejemplo",
            diagnostico: "Ensayo",
            motivo: "Prueba",
          },
        });
        await expand();
        await see("Edición de certificado en móvil");
      });
    } finally {
      await page.setViewportSize(viewport);
    }
  }
  if (!subset || subset === "recovery") {
    const result = {
      source: "Ensayo",
      text: "Ensayo.",
      redraftedNote: "Nota ficticia.",
    };
    await visit("Vista previa local", "Inicio", async () => {
      await state("GlobalDictation", { open: true, transcript: "Ensayo" });
      await state("useTextCorrection", { result });
      await see("Vista previa de nota sin incorporar");
    });
    await visit("Error de carga y nota de etapa", "implantologia", async () => {
      await state("ImplantologyPanel", {
        implants: null,
        error: "Error de ensayo",
        draft: null,
      });
      await see("Recuperar listado de implantes");
      const { implant, draft } = implantCase();
      await state("ImplantologyPanel", {
        implants: [implant],
        draft,
        baseline: JSON.stringify(draft),
        error: "",
        tab: "etapas",
        stage: null,
      });
      await state("ImplantologyPanel", {
        stage: {
          phase: "cirugia",
          date: day,
          eventDate: day,
          note: "Ensayo",
          pasted: [],
        },
      });
      await expand();
      await state("StageDictation", { open: true, transcript: "Ensayo" });
      await state("useTextCorrection", { result });
      await see("Nota de etapa corregida sin incorporar");
    });
    await visit("Deshacer estado de prestación", "evoluciones", async () => {
      await home({ ...cases, treeOpen: true });
      await expand();
      await page.evaluate(() =>
        window.auditState["BudgetTree.openBudgets"][1](new Set([1])),
      );
      await state("BudgetTree", { itemOpen: "1:1" });
      await see("Prestación terminada en árbol de presupuesto");
    });
    await visit("Protocolo múltiple", "presupuestos", async () => {
      const origin = {
        scope: "a".repeat(64),
        patientId: 1,
        mode: "budget",
        budgetId: null,
        parentId: null,
        version: null,
        editorKey: "ensayo",
      };
      await home({
        ...cases,
        modal: "budget",
        budgetOrigin: origin,
        budgetItems: budget.items,
        budgetTitle: budget.title,
      });
      await state("BudgetProtocols", { open: true });
      const rows = ["Consulta", "Control"].map((label) => ({
        label,
        phase: "1 · Planificación",
        quantity: "1",
        billingUnit: "prestación",
      }));
      await state("BudgetProtocols", {
        draft: { name: "Dos filas", rows },
        editing: "demo",
        saved: [
          {
            name: "Dos filas",
            id: "demo",
            rows: rows.map((r) => ({ ...r, quantity: 1 })),
          },
        ],
        loading: false,
      });
      await expand();
      await see("Protocolo con dos prestaciones");
    });
    await visit("Dashboard con actividad", "Dashboard", async () => {
      const year = Number(day.slice(0, 4)),
        month = Number(day.slice(5, 7));
      const data = require("../lib/dashboard.ts").buildDashboard(
        {
          patients: [
            { id: 1, name: "Paciente ficticio", birthDate: "", createdAt: day },
          ],
          calendar: [],
          appointments: [],
          evolutions: [],
          budgets: ["A", "B"].map((authorId, i) => ({
            ...budget,
            id: i + 1,
            authorId,
            authorName: "Equipo " + authorId,
          })),
          payments: [
            { budgetId: 1, amount: 1000, method: "cash", paidOn: day },
          ],
          profiles: new Map(),
          confirmedEvents: new Set(),
          declinedEvents: new Set(),
          attendance: {},
        },
        {
          year,
          month,
          today: day,
          validityDays: 30,
          professional: "",
          titularId: "A",
          titularName: "Equipo A",
          clinicName: "Ensayo",
          methodLabel: (m) => m,
        },
      );
      await state("DashboardPanel", {
        query: { year, month, professional: "" },
      });
      await sleep(350);
      await state("DashboardPanel", {
        state: { key: year + "-" + month + "-", data, error: "" },
      });
      await expand();
      await see("Dashboard de dos profesionales con actividad ficticia");
    });
  }
  if (!subset || subset === "conditions") {
    const email = "ensayo@example.test";
    await visit("Clima de ensayo", "Inicio", async () => {
      await home({ viewerEmail: email });
      await state("useClimaVisible", { visible: true });
      await state("ClimaEncabezado", {
        clima: { city: "Ciudad de ensayo", temperature: 20, code: 0 },
      });
      await see("Clima en encabezado con datos ficticios");
    });
    await visit("Revisión posterior", "Resumen", async () => {
      await state("useAudit", {
        report: {
          findings: [],
          titular: true,
          iaDisponible: true,
          pendientesIA: 0,
          casos: 1,
        },
      });
      await see("Revisión posterior sin ejecutar IA");
    });
    await visit("Lector sin cámara", "productos", async () => {
      await state("BiomedicalProducts", { scanning: true });
      await page
        .getByRole("dialog", { name: "Lector de códigos" })
        .first()
        .waitFor({ timeout: 5000 });
      await see("Lector de códigos con cámara bloqueada");
    });
    await visit("Carpeta CAD", "cadcam", async () => {
      const entry = {
        id: "ensayo",
        name: "prueba.stl",
        size: 100,
        viewable: true,
      };
      await state("CadcamPanel", {
        kind: "diseno",
        items: [
          {
            ...entry,
            id: 1,
            kind: "diseno",
            format: "stl",
            takenOn: day,
            storage: "drive",
            isFolder: true,
            driveUrl: "",
            teeth: "16",
            note: "",
            viewable: false,
          },
        ],
        open: 1,
        entries: { list: [entry], truncated: false },
        loaded: true,
        error: "",
      });
      await expand();
      await see("Archivo tridimensional dentro de carpeta CAD");
    });
    await visit("Firma pendiente", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await home(cases);
      await change({ requestedPatientId: 1, query: "" });
      await sleep(450);
      const doc = {
        id: 1,
        patientId: 1,
        kind: "consentimiento",
        title: "Ensayo",
        content: "{}",
        status: "emitido",
        createdBy: "test@example.test",
        createdAt: stamp,
        issuedAt: stamp,
        signature: {
          status: "pendiente",
          linkActive: true,
          tokenExpiresAt: new Date(Date.now() + 3600000).toISOString(),
        },
      };
      await change({
        documentsState: { patientId: 1, documents: [doc], error: "" },
        activeDocumentId: 1,
        composing: false,
      });
      await expand();
      await see("Firma pendiente con enlace activo sin cancelar");
      const row = {
        nombre: "Ejemplo ficticio",
        via: "",
        cantidad: "Manual",
        dosis: "Texto previo",
      };
      await change({
        activeDocumentId: null,
        kind: "receta",
        composing: true,
        content: {
          medicamentos: JSON.stringify([
            row,
            {
              ...row,
              nombre: "Otro ejemplo",
              dosis: "",
              unidad: "comprimido",
              posologia: "1",
              cada: "2",
              cadaUnidad: "hora",
              duracion: "4",
              duracionUnidad: "hora",
            },
          ]),
        },
      });
      await expand();
      await see("Receta anterior y diferencia en cálculo ficticio");
    });
    await visit("Menú clínico abierto", "evoluciones", async () => {
      await state("ClinicalModuleMenu", { visible: true, closing: false });
      await sleep(1400);
      await see("Selector de módulos de la ficha abierto");
    });
  }
  if (!subset || subset === "details") {
    const viewport = page.viewportSize();
    try {
      await page.setViewportSize({ width: 1900, height: 1100 });
      const anamnesis = {
        ...require("../lib/anamnesis.ts").emptyAnamnesis(),
        allergies: "Ejemplo ficticio",
        otherConditions: "Ejemplo",
        surgeries: "Ensayo",
      };
      const now = Date.now(),
        event = {
          id: 1,
          title: lite.name,
          sourceTimeZone: "America/Santiago",
          htmlLink: null,
          status: "confirmed",
          allDay: false,
          patientId: 1,
          startAt: new Date(now + 1200000).toISOString(),
          endAt: new Date(now + 3000000).toISOString(),
        };
      await visit("Antecedentes de evolución", "evoluciones", async () => {
        await home({
          ...cases,
          calendarEvents: [event],
          notes: [
            {
              ...note,
              annulledAt: null,
              editable: true,
              mine: true,
              pieces: [
                { t: "3.6", s: "ok" },
                { t: "4.6", s: "ok" },
              ],
              body: "Se instaló un implante de 3,3 × 8 mm en la pieza 30.",
            },
          ],
        });
        await state("PatientAnamnesisSummary", {
          snapshot: { patientId: 1, anamnesis },
        });
        await page.evaluate(() =>
          window.auditState["EvolutionHistory.expanded"][1](new Set([11])),
        );
        await expand();
        await see("Evolución con dos zonas y antecedentes");
        await state("EvolutionRail", { open: false });
        await see("Herramientas de evolución contraídas");
      });
      await visit("Resumen de atención", "Inicio", async () => {
        await home({ ...cases, calendarEvents: [event] });
        await state("PatientBriefCard", { anamnesis, state: "listo" });
        await expand();
        await see("Resumen con antecedentes y próxima cita");
      });
      await visit("Inventario de escritorio", "Inventario", async () => {
        await state("InventoryPanel", {
          items: [
            {
              id: 1,
              name: "Insumo",
              detail: "",
              category: "Otros",
              unit: "unidad",
              quantity: 1,
              minimum: 1,
              location: "Box",
            },
          ],
          loading: false,
        });
        await expand();
        await see("Tabla de inventario en pantalla grande");
      });
      await visit(
        "Error en lectura de informe",
        "Imagenología recibida",
        async () => {
          const report = {
            id: 1,
            name: "ensayo.pdf",
            contentType: "application/pdf",
            size: 150,
            subject: "Ensayo",
            receivedOn: stamp,
            readStatus: "fallido",
            docKind: "informe",
            patientName: lite.name,
            center: "",
            radiologist: "",
            reportDate: day,
            examDate: day,
            exam: "",
            patientRut: "",
            summary: "",
          };
          await state("ReceivedImagingSection", {
            items: [report],
            loaded: true,
            error: "",
          });
          await expand();
          await state("InboxUpload", { pasteBox: true });
          await see("Lectura fallida en bandeja de escritorio");
          await page.setViewportSize({ width: 390, height: 844 });
          await see("Lectura fallida en bandeja móvil");
        },
      );
      await visit("Prestador pendiente", "Documentación", async () => {
        await state("DocumentationPanel", { requestedPatientId: 1, query: "" });
        await sleep(500);
        await expand();
        await state("usePrestador", {
          registration: {
            professionalId: "demo",
            status: "pendiente",
            fullName: "Persona de ensayo",
            profession: "Ejemplo",
            regSis: "",
            specialties: [],
            run: "",
            validationCode: "",
            issuedOn: day,
            updatedAt: stamp,
            reviewNote: "",
          },
          loading: false,
        });
        await state("PrestadorCard", {
          pasted: "Texto de ensayo. ".repeat(15),
        });
        await expand();
        await see("Datos de prestador sin subir certificado");
      });
      const email = "prueba@example.test",
        space = {
          name: "Ensayo",
          role: "titular",
          roleLabel: "Titular",
          inClinic: true,
          manage: true,
        },
        team = {
          entry: "clinica",
          email,
          profileComplete: false,
          hasClinics: true,
          supportOnly: false,
          link: null,
          space,
          spaces: [{ id: "uno", name: "Ensayo", current: true }],
          invitations: [
            {
              clinicId: "tres",
              clinicName: "Ensayo tres",
              invitedBy: "Prueba",
              role: "admin",
              roleLabel: "Administrador",
              expiresAt: "2030-12-01T00:00:00Z",
            },
          ],
          team: {
            titular: email,
            members: ["invitada", "revocada"].map((status, i) => ({
              email: "prof" + i + "@example.test",
              name: "Ensayo",
              specialty: "",
              role: "admin",
              roleLabel: "Administrador",
              status,
              invitedAt: stamp,
              acceptedAt: null,
              expiresAt: stamp,
              isMe: false,
            })),
          },
        };
      await mock("equipo", team);
      await visit("Invitaciones pendientes", "Configuración", async () => {
        await home({ viewerEmail: email });
        await expand();
        await sleep(500);
        await see("Invitación sin perfil e historial de miembros");
      });
    } finally {
      await page.unroute("http://127.0.0.1/api/equipo*");
      await page.setViewportSize(viewport);
    }
  }
  if (!subset || subset === "teeth") {
    await visit("Odontograma con alertas", "odontograma", async () => {
      const prior = {
        ...note,
        title: "Pieza FDI 3.6 · Evolución",
        clinicalDate: "2025-01-01",
        body: "Procedimientos realizados\n- Inicio de endodoncia en pieza 3.6\n- Obturación de resina en pieza 3.6",
      };
      const data = {
        teeth: { 46: "Implante" },
        surfaces: { 46: { O: { condition: "caries", depth: "dentin" } } },
        missingReason: {},
        extras: {},
        crowns: {},
        history: [],
      };
      await home({
        notes: [prior],
        budgets: [
          {
            ...budget,
            items: [
              {
                ...item,
                teeth: [36],
                tooth: 36,
                label: "Obturación de resina",
              },
            ],
          },
        ],
        toothStatuses: { 1: data },
      });
      await state("Odontogram", { selectedTooth: 36 });
      await expand();
      await see("Tratamiento abierto y discrepancia en superficies");
      await state("Odontogram", { sheetOpen: true });
      await expand();
      await see("Prestación pendiente en ficha de pieza");
    });
    await visit("Periodoncia sin dictado", "periodontograma", async () => {
      await state("Periodontogram", {
        dirty: true,
        showLatest: false,
        tooth: 36,
      });
      await see("Examen periodontal con cambios sin guardar");
      await state("Periodontogram", { viewer: { tooth: 36, trigger: null } });
      await see("Ficha periodontal de pieza en revisión");
      await state("Periodontogram", { viewer: null });
      const start = require("../lib/dictation/perio-guide.ts").guideStart(
        {},
        "",
        36,
        true,
      );
      await state("PerioGuide", {
        state: { ...start.state, step: "await" },
        typed: "Ensayo",
        voiceOff: true,
      });
      await see("Autorización en ventana de pieza sin audio");
    });
    try {
      await page.evaluate(() =>
        Object.defineProperty(navigator, "userAgent", {
          configurable: true,
          value: navigator.userAgent + " Android",
        }),
      );
      await visit("Seguimiento de implantes", "implantologia", async () => {
        const { implant, draft } = implantCase(),
          lib = require("../lib/implants.ts");
        Object.assign(implant, {
          brand: "Marca",
          system: "Serie",
          history: [{ phase: "cirugia", date: "2026-12-01" }],
        });
        Object.assign(draft, {
          brand: implant.brand,
          system: implant.system,
          history: implant.history,
        });
        const change = (v) => state("ImplantologyPanel", v);
        await change({
          implants: [implant, { ...implant, id: 2, tooth: "11" }],
          draft,
          baseline: JSON.stringify(draft),
          known: [
            {
              brand: implant.brand,
              system: implant.system,
              connection: lib.IMPLANT_CONNECTIONS[0].id,
            },
          ],
          tab: "datos",
        });
        await expand();
        await see("Sugerencia de conexión de implante registrado");
        await change({
          tab: "etapas",
          stage: {
            phase: "cirugia",
            date: null,
            note: "",
            eventDate: day,
            pasted: [],
          },
        });
        await state("CameraButton", { android: true });
        await expand();
        await see("Etapa con fecha distinta de instalación");
        const record = {
          id: 1,
          implantId: 1,
          date: day,
          keratinizedWidth: null,
          sites: Object.fromEntries(
            lib.PERI_IMPLANT_SITES.map((site) => [
              site,
              {
                probingDepth: null,
                mucosalMargin: null,
                bleeding: null,
                suppuration: null,
              },
            ]),
          ),
        };
        await change({
          stage: {
            phase: "mantencion",
            date: null,
            note: "",
            eventDate: day,
            pasted: [],
          },
          periImplantAssessments: [record],
        });
        await expand();
        await see("Historia periimplantaria de ensayo");
      });
    } finally {
      await page.evaluate(() => {
        delete navigator.userAgent;
      });
    }
    await visit("Recuperar presupuesto", "presupuestos", async () => {
      const scope = "a".repeat(64),
        key = "gd-budget-creation-v1:" + scope + ":1";
      await page.evaluate(
        (key) =>
          localStorage.setItem(
            key,
            JSON.stringify({
              id: crypto.randomUUID(),
              fingerprint: "a".repeat(64),
            }),
          ),
        key,
      );
      try {
        await home({
          ...cases,
          budgetCreationScope: scope,
          modal: "budget",
          budgetOrigin: {
            scope,
            patientId: 1,
            mode: "budget",
            budgetId: null,
            parentId: null,
            version: null,
            editorKey: "ensayo",
          },
          budgetItems: [{ ...item, label: "Consulta" }],
          budgetTitle: budget.title,
        });
        await sleep(600);
        await see("Presupuesto con guardado previo por verificar");
        await page
          .getByRole("button", { name: /Protocolos y plantillas/ })
          .first()
          .click({ timeout: 3500 });
        await sleep(400);

        const rows = ["Consulta", "Control"].map((label) => ({
          label,
          phase: "1 · Planificación",
          quantity: "1",
          billingUnit: "prestación",
        }));
        await state("BudgetProtocols", {
          open: true,
          draft: { name: "Ejemplo", rows },
        });
        await see("Protocolo abierto con varias filas");
        await state("BudgetItemsEditor", {
          customs: [
            {
              id: 11,
              name: "Consulta de ensayo",
              specialty: "general",
              price: 10000,
            },
          ],
        });
        await state("PrestacionField", { open: true });
        await see("Prestación personalizada en selector abierto");
      } finally {
        await page.evaluate((key) => localStorage.removeItem(key), key);
      }
    });
  }
  if (!subset || subset === "offline") {
    await visit("Indicadores sin conexión", "Resumen", async () => {
      await state("ImprovementPanel", {
        data: {
          dictados: 1,
          casos: 1,
          iaDisponible: true,
          overall: [],
          clinicians: [
            {
              owner_id: "demo",
              label: "Ensayo",
              fichas: 1,
              evoluciones: 1,
              evoluciones30d: 1,
              dictados: 1,
              ultima: null,
              aceptacion: 1,
              groups: [],
              aprendido: [],
            },
          ],
        },
      });
      await expand();
      await see("Resumen de correcciones sin evaluar IA");
    });
    const config = {
      ...require("../lib/live-models.ts").DEFAULT_LIVE_MODEL_CONFIG,
      rollout: "percent",
      percent: 10,
    };
    await mock("desarrollador", {
      dentists: [],
      summary: require("../lib/developer-dashboard.ts").dashboardSummary([]),
      generatedAt: stamp,
    });
    await mock("desarrollador/niza-voz", {
      config,
      blockedUntil: 0,
      blockedReason: null,
      updatedAt: null,
      updatedBy: null,
      source: "env",
      models: [config.primary, config.fallback].map((id) => ({
        id,
        label: id,
      })),
      health: [],
      recent: [],
      now: Date.parse(stamp),
    });
    await visit("Diagnóstico sin servicios", "Inicio", async () => {
      await page.evaluate(() => window.auditPage("Dev"));
      await sleep(800);
      await state("NizaDeveloperPanel", {
        summary: {
          canEditCredit: true,
          officialOrganizationCost: null,
          officialCostConfigured: false,
        },
        error: "",
      });
      const data = {
        pool: { enabled: 0, funded_seconds: 600, frozen: 0, revision: 1 },
        totals: { granted: 120, spent: 0, overrun: 0 },
        users: [
          {
            id: "demo",
            name: "Ensayo",
            email: "prueba@example.test",
            registered: true,
            availableSeconds: 120,
            spentSeconds: 0,
            revision: 1,
            inUse: false,
          },
        ],
        pending: 0,
        holds: [],
      };
      await state("NizaAllocationPanel", { data });
      await state("NizaDiagnostics", { serverDeveloper: true });
      await state("SpeakDentUsageDashboard", {
        rows: [
          {
            source: "habla",
            task: "agenda",
            previous: "inicio",
            seconds: 3,
            result: "verificado",
            total: 1,
          },
        ],
        loading: false,
        error: "",
      });
      try {
        await page.evaluate(() => {
          window.recordNizaDiagnostic("list_agenda", "{}", 5);
          window.recordNizaTrace({
            group: "agenda",
            points: [{ stage: "result", code: "ok", ms: 5 }],
          });
        });
        await expand();
        await see(
          "Desarrollador · métricas ficticias y distribución sin aplicar",
        );
      } finally {
        await page.evaluate(() => {
          window.clearNizaDiagnostics();
          window.clearNizaTraces();
        });
      }
      const drug = {
        principio: "Ensayo",
        indicacion: "",
        forma: "",
        fuente: { url: "https://example.test/", titulo: "Ejemplo" },
        adulto: {},
        contraindicaciones: [],
        precauciones: [],
        pediatrico: [],
        grave: "",
      };
      const evidence = "https://example.test/",
        note = "Datos ficticios",
        scope = "Ensayo";
      await state("PharmacologyValidationPanel", {
        loaded: true,
        canReview: true,
        selected: "demo",
        rows: [
          {
            candidate: { id: "demo", hash: "demo", precheck: "", drug },
            review: {
              id: 1,
              decision: "reviewed",
              scope,
              note,
              reviewed_at: stamp,
              evidence,
              reviewer_email: "prueba@example.test",
            },
          },
        ],
      });
      await state("PharmacologyValidationPanel", {
        checks: [
          "indication",
          "presentation",
          "dose",
          "interval",
          "duration",
          "maximum",
          "contraindications",
          "localContext",
        ],
        scope,
        note,
        evidence,
        confirmed: true,
      });
      await state("PharmacologyRegimenEditor", {
        loaded: true,
        confirmed: true,
        form: {
          indication: note,
          presentation: note,
          route: note,
          dose: note,
          interval: note,
          duration: note,
          quantity: note,
          maximum: note,
          exclusions: note,
          evidence,
        },
      });
      await expand();
      await see("Desarrollador · revisión ficticia completa sin registrar");
    });
  }
  if (!subset || subset === "labels") {
    await visit("Color de la firma", "Configuración", async () => {
      await state("SignatureEditor", {
        mark: "",
        locked: false,
        hasImage: true,
        dirty: true,
      });
      await expand();
      await see("Color de firma personalizado sin cambio");
    });
  }
  if (!subset || subset === "pendingVariants") {
    await visit("Importación desplegada", "Inicio", async () => {
      await page.evaluate(() => window.auditPage("Importer"));
      await sleep(700);
      await expand();
      await see("Importación · lote manual sin registros");
    });
    await mock("desarrollador", {
      dentists: [],
      summary: require("../lib/developer-dashboard.ts").dashboardSummary([]),
      generatedAt: stamp,
    });
    await visit("Exportación disponible", "Inicio", async () => {
      await page.evaluate(() => window.auditPage("Dev"));
      await sleep(700);
      const dentists = [
        {
          key: "ejemplo",
          email: "prueba@example.test",
          googleName: "",
          name: "Ensayo",
          rut: "",
          specialty: "",
          clinic: "",
          extraTitles: "",
          registered: true,
          registeredAt: stamp,
          firstSeen: stamp,
          lastSeen: stamp,
          visits: 1,
          patients: 0,
          notes: 0,
          lastNote: null,
        },
      ];
      await state("PanelDesarrollador", {
        data: {
          dentists,
          summary: require("../lib/developer-dashboard.ts").dashboardSummary(
            dentists,
          ),
          generatedAt: stamp,
        },
        loading: false,
      });
      await see("Desarrollador · exportación habilitada sin descargar");
    });
    await visit("Avisos de hoy", "Inicio", async () => {
      await home({ viewerEmail: "prueba@example.test" });
      const items = Array.from({ length: 14 }, (_, i) => ({
        id: i + 1,
        text: "Ensayo " + i,
        eventDay: day,
        time: "12:30",
        remindDays: 1,
        repeatEvery: 1,
        patientId: 1,
        patientName: lite.name,
        eventRepeat: "",
        nextAt: null,
        doneAt: null,
        lastShownAt: null,
        createdAt: stamp,
      }));
      await state("useReminders", { items, quietKeys: [] });
      await see("Notas adhesivas con más recordatorios");
      await state("useReminders", {
        items: [{ ...items[0], nextAt: "2020-01-01T08:00:00Z" }],
        quietKeys: [],
      });
      await sleep(380);
      await state("ReminderAlert", {
        editing: { remindDays: 2, repeatEvery: 1 },
      });
      await see("Edición de frecuencia en recordatorio activo");
    });
    await visit("Plan de pieza realizado", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      const change = (v) => state("ToothDictation", v);
      await change({
        open: true,
        mode: "done",
        step: "plan",
        choosing: false,
        planText: "Ejemplo",
        answerMethod: "manual",
        answerReady: false,
        audioStatus: "idle",
      });
      await see("Propuesta escrita antes de revisar");
      await change({
        proposalReady: true,
        diagnosisPreview: { changes: [], held: [], otherTeeth: [] },
        planItems: [item, { ...item, label: "Otra prestación" }],
      });
      await expand();
      await see("Dos prestaciones en procedimiento realizado");
    });
    await mock("payment-link", {
      mercadoPagoUrl: "https://link.mercadopago.cl/ensayo",
    });
    await visit("Cobro sin envío", "Pagos", async () => {
      await home({
        ...cases,
        patients: [
          {
            ...lite,
            phone: "+56900000000",
            email: "prueba@example.test",
            status: "Activo",
          },
        ],
        paymentLinkPatientId: 1,
        paymentLinkBudgetId: null,
      });
      await sleep(400);
      await state("PaymentLinkPanel", { amount: "10000", mailOpen: false });
      await see("Enlace de pago y teléfono de ensayo");
    });
    await page.unroute("http://127.0.0.1/api/payment-link*");
    await open();
    await page.evaluate(() => {
      window.auditPanel = true;
    });
    try {
      await visit("Interfaz de Niza aislada", "Inicio", async () => {
        const change = (v) => state("GptLivePanel", v);
        await change({
          launcher: true,
          wakeDevice: "phone",
          handsFreeScreen: true,
          startupTiming: { trigger: "button", marks: {} },
        });
        await state("useNizaWake", { notice: "Ensayo sin escucha" });
        await expand();
        await see("Niza · teléfono con diagnóstico sin audio");
        await change({ chatOpen: true, chatText: "Texto de ensayo" });
        await change({
          attachedImage: { name: "ejemplo.png", type: "image/png", size: 100 },
        });
        await see("Niza · archivo en chat sin enviar");
        await change({
          chatOpen: false,
          launcher: false,
          voiceStatus: "connected",
          attachedImage: { name: "ejemplo.png", type: "image/png", size: 100 },
        });
        await see("Niza · interfaz compacta simulada sin conexión");
        await change({ error: "Ensayo sin red" });
        await expand();
        await see("Niza · interfaz ampliada sin conexión");
        await change({ voiceStatus: "idle", error: "", attachedImage: null });
      });
    } finally {
      await page.evaluate(() => {
        window.auditPanel = false;
      });
    }
  }
  if (!subset || subset === "remaining") {
    await visit("Vínculo de cita y calendario", "evoluciones", async () => {
      const date = "09-01-2030",
        iso = "2030-01-09T13:00:00.000Z";
      const event = {
        id: 27,
        appointmentId: 1,
        title: lite.name,
        sourceTimeZone: "America/Santiago",
        htmlLink: null,
        status: "confirmed",
        allDay: false,
        patientId: 1,
        startAt: iso,
        endAt: "2030-01-09T13:30:00.000Z",
      };
      await home({
        ...cases,
        appointments: [{ ...appt, day: date }],
        calendarEvents: [event],
        apptNote: JSON.stringify({
          day: date,
          iso: iso.slice(0, 10),
          time: "10:00",
          text: "Cita de ensayo",
        }),
      });
      await expand();
      await see("Ficha con cita futura vinculada al calendario");
    });
    await visit("Referencia de paciente", "Pacientes", async () => {
      await click("Nuevo paciente");
      const profile = require("../lib/patient-profile.ts").emptyProfile();
      profile.referral = "Internet";
      await home({ name: "Paciente de ensayo", profile });
      await expand();
      await see("Ficha con referencia sin retirar");
    });
    await visit("Presupuesto sin abonos", "presupuestos", async () => {
      await home({
        budgets: [
          budget,
          {
            ...budget,
            id: 2,
            title: "Alternativa",
            isAlternative: true,
            parentBudgetId: 1,
          },
        ],
        payments: [],
      });
      await expand();
      await see("Presupuesto y alternativa sin abonos");
    });
    await visit("Historial de planes", "pagos", async () => {
      await home({
        ...cases,
        budgets: [
          {
            ...budget,
            paymentSchedules: [
              {
                id: 1,
                status: "replaced",
                frequency: "mensual",
                installmentCount: 2,
                totalAmount: 10000,
                createdAt: stamp,
              },
            ],
          },
        ],
      });
      await expand();
      await see("Plan de pago reemplazado");
    });
    await visit("Respaldo interrumpido", "Configuración", async () => {
      await home({ viewerEmail: "prueba@example.test" });
      await expand();
      await state("GoogleDriveBackup", {
        status: {
          configured: true,
          connected: true,
          email: "prueba@example.test",
          failures: [],
        },
        syncError: true,
      });
      await see("Reintento de respaldo sin conectar Drive");
    });
    await visit("Cara palatina", "odontograma", async () => {
      const data = {
        teeth: {},
        surfaces: {
          11: { P: { condition: "restored", material: "composite" } },
        },
        missingReason: {},
        history: [],
        crowns: {},
        extras: {},
      };
      await home({ toothStatuses: { 1: data } });
      await state("Odontogram", { selectedTooth: 11, view3d: true });
      await sleep(450);
      await state("Tooth3DModal", { videoFailed: true });
      await expand();
      await see("Incisivo restaurado en cara palatina");
    });
    await visit("Avisos de revisión", "evoluciones", async () => {
      const evidence = "Restauración de ensayo en 3.6",
        body = "Procedimientos realizados\n- Obturación de resina en pieza 3.6",
        face = {
          ...review,
          id: "cara",
          tooth: 36,
          toothText: "3.6",
          kind: "surface",
          surface: "O",
          finding: { condition: "restored" },
          evidence,
          sourceText: evidence,
        };
      await home({
        budgets: [
          {
            ...budget,
            items: [
              {
                ...item,
                tooth: 36,
                teeth: [36],
                label: "Obturación de resina",
              },
            ],
          },
        ],
      });
      const base = {
        ...changes,
        evolutionBody: body,
        outcome: {
          proposal: {
            ...proposal,
            evolution: { title: "Ensayo", body },
            clarifications: ["Confirmar pieza del ensayo"],
          },
        },
        speakAlerts: true,
        teeth: [],
      };
      await state("ClinicalDictation", base);
      await expand();
      await see("Avisos de evolución y prestación coincidente sin audio");
      await state("ClinicalDictation", {
        teeth: [face],
        outcome: {
          proposal: {
            ...base.outcome.proposal,
            odontogram: [face],
            items: [
              {
                ...review,
                id: "acto",
                kind: "realizado",
                category: "obturacion",
                tooth: 36,
                surfaces: ["O"],
                evidence,
                label: "Ensayo",
              },
            ],
          },
        },
      });
      await expand();
      await see("Restauración propuesta para revisión del dictado");
    });
  }
  if (!subset || subset === "prepared") {
    await visit("Producto en alta de implante", "implantologia", async () => {
      const { draft } = implantCase();
      draft.id = null;
      await state("ImplantologyPanel", {
        implants: [],
        draft,
        baseline: JSON.stringify(draft),
        tab: "datos",
      });
      await state("BiomedicalProducts", {
        products: [
          {
            id: 1,
            patientId: 1,
            imageId: null,
            category: "implante",
            brand: "Ensayo",
            reference: "",
            lot: "",
            serial: "",
            expiry: "",
            manufacturer: "",
            tooth: "16",
            note: "",
            placedOn: day,
            aiRead: false,
            createdByName: "Prueba",
            createdAt: stamp,
            imageUrl: "",
            thumbUrl: "",
            model: "",
            diameter: "",
            length: "",
            registration: "",
            manufactured: "",
            gtin: "",
            details: [],
            code: "",
            kind: "Otro",
            implantId: null,
            stage: "",
          },
        ],
        error: "",
      });
      await expand();
      await see("Productos registrados en alta de implante");
    });
    await visit("Consulta de transferencia", "Documentación", async () => {
      const change = (v) => state("DocumentationPanel", v);
      await change({ requestedPatientId: 1, query: "" });
      await sleep(500);
      await change({ kind: "receta", composing: true });
      await expand();
      await state("PharmacologyTransferCard", {
        drug: "Ejemplo",
        indication: "Ejemplo",
        presentation: "Ejemplo",
      });
      await see("Consulta preparada sin transferir a receta");
    });
    await visit("Borrador de otro paciente", "presupuestos", async () => {
      await page.evaluate(() => {
        window.auditState.quickBudgetOrigin.current = {
          scope: "a".repeat(64),
          patientId: 2,
        };
      });
      await home({ quickBudgetOpen: true });
      await see("Borrador rápido de otra ficha sin descartar");
    });
    await visit("Reenvío manual", "presupuestos", async () => {
      await home({ ...cases, printingBudgetId: 1 });
      await sleep(450);
      const format = require("../lib/budget-format.ts").DEFAULT_FORMAT;
      const change = (v) => state("BudgetPrintBody", v);
      await change({
        saved: format,
        draft: format,
        loadFailed: false,
        editable: true,
      });
      await sleep(450);
      const pdfUrl = await page.evaluate(() =>
        URL.createObjectURL(new Blob(["Ensayo"], { type: "text/plain" })),
      );
      const email = "prueba@example.test";
      await change({
        pdfUrl,
        loadedUrl: pdfUrl,
        renderedKey: "detailed|" + JSON.stringify(format) + "|0",
        mode: "detailed",
        busy: "",
        problem: null,
        documentProof: { digest: "demo" },
        pdfFile: { name: "Ensayo.pdf" },
        resend: {
          receiptId: "ensayo",
          token: 0,
          digest: "demo",
          to: email,
          from: email,
        },
      });
      await expand();
      await see("Reenvío deliberado disponible sin enviar");
    });
    await visit("Aplicación de propuesta", "odontograma", async () => {
      await click("Seleccionar pieza FDI");
      await state("ToothDictation", {
        open: true,
        mode: "done",
        step: "plan",
        choosing: false,
        planText: "Ejemplo",
        answerMethod: "manual",
        answerReady: true,
        audioStatus: "idle",
      });
      await page.evaluate(() => {
        window.auditState.aiReviewedRef.current = {
          diagnosis: true,
          plan: true,
        };
      });
      await state("ToothDictation", {
        proposalReady: true,
        diagnosisText: "Ejemplo de prueba",
        diagnosisPreview: { changes: [], held: [], otherTeeth: [] },
        planItems: [item],
      });
      await expand();
      await see("Propuesta simulada lista sin aplicar");
    });
    await open();
    await page.evaluate(() => {
      window.auditPanel = true;
    });
    try {
      await visit("Reanudación simulada", "Inicio", async () => {
        const change = (v) => state("GptLivePanel", v);
        await change({ launcher: true, wakeDevice: "desktop" });
        await state("useNizaWake", {
          lang: "",
          armed: true,
          notice: "Prueba sin micrófono",
          diagnostic: { phase: "empty", alternatives: [] },
        });
        await expand();
        await see("Niza · diagnóstico previo sin iniciar escucha");
        await state("useNizaWake", { armed: false, diagnostic: null });
        await page.evaluate(() => {
          window.auditState.callResumeConfirmationPendingRef.current = true;
        });
        await change({ error: "Interrupción simulada" });
        await see("Niza · aviso para reanudar en el lanzador");
        await change({ launcher: false });
        await see("Niza · aviso para reanudar en el panel");
        await page.evaluate(() => {
          window.auditState.callResumeConfirmationPendingRef.current = false;
          window.auditState.chatBusyRef.current = true;
        });
        await change({
          error: "",
          chatOpen: true,
          chatBusy: true,
          uiWorking: true,
        });
        await sleep(350);
        await see("Niza · detener tarea de chat simulada");
        await page.evaluate(() => {
          window.auditState.chatBusyRef.current = false;
        });
        await change({ chatBusy: false, chatOpen: false, uiWorking: false });
      });
    } finally {
      await page.evaluate(() => {
        window.auditPanel = false;
      });
    }
  }
  if (!subset || subset === "lastControls") {
    await visit("Navegación entre implantes", "implantologia", async () => {
      const { implant, draft } = implantCase(),
        other = { ...implant, id: 2, tooth: "11" };
      const second = { ...draft, id: 2, tooth: "11" };
      await state("ImplantologyPanel", {
        implants: [implant, other],
        draft: second,
        baseline: JSON.stringify(second),
        tab: "datos",
      });
      await expand();
      await see("Implante posterior en la lista con navegación anterior");
    });
    await visit("Detención local", "Inicio", async () => {
      await state("useNizaNative", { enabled: true, wanted: true });
      await expand();
      await see("Niza · detener escucha simulada sin micrófono");
      await state("useNizaNative", { wanted: false });
    });
  }
  if (!subset || subset === "remaining84") {
    // Probar el estado de error explícitamente aunque el servidor de ensayo responda bien.
    const url = "http://127.0.0.1/api/agenda-box/blocks*";
    const unavailable = (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            status: 503,
            json: { error: "Lectura de ensayo no disponible" },
          })
        : route.abort();
    await page.route(url, unavailable);
    try {
      await visit("Reintentar bloqueos en la cita", "Agenda", async () => {
        await home({
          newAppt: {
            day,
            name: "",
            phone: "",
            reason: "",
            time: "10:00",
            minutes: 30,
            patientId: null,
            search: "",
            box: "",
            professionalId: 1,
            priority: "",
          },
          boxes: [box.name],
        });
        await page
          .locator(
            'button[data-niza-source^="components/appointment-block-notice.tsx:"]',
          )
          .first()
          .waitFor({ timeout: 7500 });
        await see("Cita con lectura de bloqueos no disponible");
      });
      await visit("Reintentar lectura de bloqueos", "Agenda", async () => {
        await home({ blockSeed: { day } });
        await page
          .getByRole("button", { name: "Reintentar lectura", exact: true })
          .waitFor({ timeout: 7500 });
        await see("Bloqueo de agenda sin conexión");
      });
    } finally {
      await page.unroute(url, unavailable);
    }
    await visit(
      "Editar hito sin ventana de corona",
      "odontograma",
      async () => {
        const event = {
          id: "manual",
          tooth: 36,
          recordedAt: stamp,
          clinicalDate: day,
          eventType: "evolution",
          source: "manual",
          title: "Ensayo",
          detail: "Ejemplo",
        };
        await home({
          ...cases,
          toothStatuses: {
            1: {
              teeth: { 36: "Ausente" },
              surfaces: {
                36: {
                  O: {
                    condition: "caries",
                    depth: null,
                    icdas: null,
                    activity: null,
                  },
                },
              },
              missingReason: {},
              history: [event],
              extras: { 36: ["Fractura"] },
            },
          },
        });
        await state("Odontogram", {
          selectedTooth: 36,
          crownOpen: false,
          sheetOpen: false,
        });
        await page
          .getByTestId("chart-audit")
          .locator("summary")
          .waitFor({ timeout: 7500 });
        await page
          .locator('section[aria-label^="Evolución de la pieza"] details')
          .evaluateAll((els) => els.forEach((el) => (el.open = true)));
        await state("ToothTimeline", {
          editingEvent: event.id,
          eventDraft: {
            title: event.title,
            detail: event.detail,
            clinicalDate: day,
          },
        });
        await page
          .getByLabel("Hito", { exact: true })
          .first()
          .waitFor({ timeout: 7500 });
        await see("Revisión del odontograma y edición del hito de pieza");
      },
    );
  }
}
module.exports = { run };
