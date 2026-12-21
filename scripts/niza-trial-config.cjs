exports.fixture = function (path) {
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
              : {};
};
exports.buildHome = function (esbuild, trial = false) {
  return esbuild.build({
    stdin: {
      contents:
        'import Home from "./app/page";import {createRoot} from "react-dom/client";createRoot(document.querySelector("#app")).render(<Home/>);',
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    plugins: [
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
