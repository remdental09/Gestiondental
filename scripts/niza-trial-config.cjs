// Respuestas de lectura vacías para el arranque de Inicio y Agenda, sin servicios reales.
const emptyReads = new Map([
  [
    "/api/appointment-confirmations",
    { confirmed: {}, declined: [], sent: {}, via: {} },
  ],
  ["/api/controles", { controls: [] }],
  ["/api/agenda-box/blocks", { blocks: [], boxes: [], professionals: [] }],
  ["/api/asistencia", { statuses: {} }],
  ["/api/preferencias", { budgetValidityDays: 30 }],
  ["/api/drive/status", { configured: false, connected: false }],
  ["/api/calendar", { accounts: [], calendars: [], agendaSynced: 0 }],
  ["/api/appointment-mail", { sender: { connected: false } }],
  [
    "/api/agenda-digest",
    {
      digest: {
        mailConnected: false,
        from: "",
        enabled: false,
        toEmail: "",
        sendHour: 9,
        abbreviate: true,
        lastSentAt: null,
        lastResult: null,
      },
    },
  ],
]);

exports.fixture = function (path) {
  if (emptyReads.has(path)) return emptyReads.get(path);
  if (path === "/api/implantes") return { implants: [], labels: [] };
  if (path === "/api/caja")
    return {
      today: "2026-12-21",
      detail: null,
      outside: [],
      lastFund: null,
      sessions: [],
    };
  if (path === "/api/dashboard")
    return require("../lib/dashboard.ts").buildDashboard(
      {
        patients: [],
        calendar: [],
        appointments: [],
        evolutions: [],
        budgets: [],
        payments: [],
        profiles: new Map(),
        confirmedEvents: new Set(),
        declinedEvents: new Set(),
        attendance: {},
      },
      {
        year: 2026,
        month: 12,
        today: "2026-12-21",
        validityDays: 30,
        professional: "",
        titularId: "demo",
        titularName: "Prueba",
        clinicName: "Ensayo",
        methodLabel: (m) => m,
      },
    );
  if (path === "/api/orthodontics")
    return {
      data: require("../lib/orthodontics.ts").emptyOrtho(),
      finished: false,
    };
  if (path === "/api/endodontics")
    return {
      days: [],
      data: {
        version: 1,
        cases: [
          require("../lib/endodontics.ts").newCase("demo", 16, "2026-01-01"),
        ],
      },
    };
  const data = {
    viewer: {
      registered: true,
      spaceRole: "titular",
      name: "Prueba",
      budgetCreationScope: "a".repeat(64),
    },
    patients: [1, 2].map((id) => ({
      id,
      name: id === 1 ? "Ana Pérez" : "Carlos Soto",
      phone: "",
      birthDate: "",
      status: "",
      allergies: "",
      history: "",
      reason: "",
      rut: "",
      email: "test@example.test",
    })),
    trash: [],
    notes: [],
    appointments: [],
    clinicalImages: [],
    periodontalExams: {
      1: [
        {
          id: 20,
          recordedAt: "2026-01-01T12:00:00.000Z",
          teeth: { 36: { mobility: "I" } },
        },
      ],
      2: [],
    },
    toothStatuses: {},
    payments: [],
    budgets: [],
  };
  return path === "/api/agenda-box"
    ? {
        schedules: [],
        appointments: [],
        professionals: [
          { id: 1, name: "Marta Silva", active: true },
          { id: 2, name: "Luis Rodríguez", active: true },
        ],
        boxes: [],
        blocks: [],
      }
    : path === "/api/clinical"
      ? data
      : path === "/api/mejora"
        ? { clinicians: [], overall: [], dictados: 0, casos: [] }
        : path === "/api/auditoria"
          ? { findings: [] }
          : path === "/api/dental-numbering"
            ? { numbering: "chile" }
            : path === "/api/live/usage"
              ? {
                  appEstimate: {
                    sessions: 0,
                    finalized: 0,
                    seconds: 0,
                    activeSeconds: 0,
                    standbySeconds: 0,
                    amountUsd: 0,
                  },
                }
              : null;
};
exports.auditHelpers =
  'import {pointingLabelInput,screenControls,kindOf,elementLabel,INTERACTIVE} from "./lib/live-computer";import {targetList,targetName,isField,describeTarget,namedTargets} from "./lib/niza-targets";import {nativeEngine} from "./lib/niza-native";import {activeDialog,own,visible,contextLabel} from "./lib/live-ui";import {SPEAKDENT_PATIENT_TABS as tabs,SPEAKDENT_SECTIONS as sections} from "./lib/speakdent-map";Object.assign(window,{pointingLabelInput,targetList,targetName,isField,describeTarget,namedTargets,nativeEngine,activeDialog,screenControls,kindOf,elementLabel,INTERACTIVE,visible,own,contextLabel,tabs,sections});';
exports.buildHome = function (
  esbuild,
  trial = false,
  audit = false,
  assisted = false,
) {
  return esbuild.build({
    stdin: {
      contents:
        (audit ? exports.auditHelpers : "") +
        'import Home from "./app/page";import {createRoot} from "react-dom/client";const root=createRoot(document.querySelector("#app"));' +
        (audit
          ? 'import {recordNizaDiagnostic,clearNizaDiagnostics} from "./lib/live-diagnostic-memory";import {recordNizaTrace,clearNizaTraces} from "./lib/live-diagnostic-trace";Object.assign(window,{recordNizaDiagnostic,recordNizaTrace,clearNizaDiagnostics,clearNizaTraces});import Dev from "./app/desarrollador/page";import Importer from "./app/importar/page";import CalendarImporter from "./app/importar-calendario/page";let visit=0;window.auditPage=(section)=>{const Page={Dev,Importer,CalendarImporter}[section];window.auditState={};window.auditScreen={section};root.render(<Page key={++visit}/>)};window.auditTrack=(key,pair)=>{window.auditState[key]=pair;return pair};window.resetHome=()=>{window.auditState={};window.auditReady=false;root.render(<Home key={++visit}/>)};window.resetHome();'
          : "root.render(<Home/>);"),
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    plugins: [
      ...(audit ? [require("./niza-control-source.cjs").plugin] : []),
      {
        name: "wasm",
        setup(b) {
          b.onResolve({ filter: /wasm\?url$/ }, () => ({
            path: "test",
            namespace: "wasm",
          }));
          b.onLoad({ filter: /.*/, namespace: "wasm" }, () => ({
            contents: 'export default ""',
          }));
        },
      },
    ],
    write: false,
    bundle: true,
    jsx: "automatic",
    define: {
      __NIZA_TRIAL__: JSON.stringify(trial),
      __NIZA_ASSISTED__: JSON.stringify(assisted),
      __NIZA_PROFESSIONALS__: JSON.stringify(
        exports.fixture("/api/agenda-box").professionals.map((p) => p.name),
      ),
      "process.env": "{}",
      "process.env.NODE_ENV": '"production"',
      __BUILD_TIME__: '"2026-12-21T12:00:00Z"',
    },
  });
};
