exports.fixture = function (path) {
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
exports.buildHome = function (esbuild, trial = false, audit = false) {
  return esbuild.build({
    stdin: {
      contents:
        (audit
          ? 'import {screenControls,kindOf,elementLabel,INTERACTIVE} from "./lib/live-computer";import {targetList,targetName,isField} from "./lib/niza-targets";import {nativeEngine} from "./lib/niza-native";import {activeDialog,own,visible,contextLabel} from "./lib/live-ui";import {SPEAKDENT_PATIENT_TABS as tabs,SPEAKDENT_SECTIONS as sections} from "./lib/speakdent-map";Object.assign(window,{targetList,targetName,isField,nativeEngine,activeDialog,screenControls,kindOf,elementLabel,INTERACTIVE,visible,own,contextLabel,tabs,sections});'
          : "") +
        'import Home from "./app/page";import {createRoot} from "react-dom/client";createRoot(document.querySelector("#app")).render(<Home/>);',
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
      __NIZA_PROFESSIONALS__: JSON.stringify(
        exports.fixture("/api/agenda-box").professionals.map((p) => p.name),
      ),
      "process.env": "{}",
      "process.env.NODE_ENV": '"production"',
      __BUILD_TIME__: '"2026-12-21T12:00:00Z"',
    },
  });
};
