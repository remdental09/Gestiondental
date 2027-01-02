import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import vinext from "vinext";
import { defineConfig, normalizePath, type Rolldown } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { sites } from "./build/sites-vite-plugin";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";
const externalCloudflareDeploy = process.env.CLOUDFLARE_DEPLOY === "1";

const localBindingConfig = {
  main: "vinext/server/fetch-handler",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

// Agrupar únicamente dependencias estáticas de Inicio. Los paneles abiertos
// por import() conservan su carga diferida y las otras rutas no arrastran la ficha.
function homeSharedModules(): Rolldown.CodeSplittingNameFunction {
  let home: Set<string> | undefined;
  return (id, graph) => {
    if (!home) {
      const entry = normalizePath(resolve("app/page.tsx"));
      const otherPages = readdirSync("app", { recursive: true, encoding: "utf8" })
        .filter(file => /(^|[\\/])(page|layout|error|global-error)\.tsx$/.test(file))
        .map(file => normalizePath(resolve("app", file)))
        .filter(file => file !== entry);
      function reachable(entries: string[]) {
        const seen = new Set(entries);
        for (const source of seen) {
          for (const dep of graph.getModuleInfo(source)?.importedIds ?? []) {
            if (!dep.includes("node_modules")) seen.add(dep);
          }
        }
        return seen;
      }
      home = reachable([entry]);
      for (const shared of reachable(otherPages)) home.delete(shared);
    }
    return home.has(id) ? "home-shared" : null;
  };
}

export default defineConfig(async () => {
  // Use Miniflare's local Request.cf placeholder unless fetching is requested.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  const homeGroup = homeSharedModules();
  return {
    // Momento de compilación (= de publicación): se muestra arriba a la derecha como «Actualizada».
    define: { __NIZA_COMMIT__: JSON.stringify(process.env.GITHUB_SHA ?? ""), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
    server: {
      ...(managedLinux ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] } : {}),
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    // Evitar decenas de solicitudes diminutas en la primera vista. Los
    // importadores perezosos de PDF, 3D y dictado siguen separados.
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                includeDependenciesRecursively: false,
                groups: [
                  { name: "icons", test: /[\\/]lucide-react[\\/]/, priority: -1 },
                  {
                    test: /[\\/](lib|components|hooks)[\\/]/,
                    priority: -2,
                    minShareCount: 2,
                    name: homeGroup,
                  },
                ],
              },
            },
          },
        },
      },
    },
    plugins: [
      // El lector de códigos solo corre en el navegador: su .wasm no debe ir dentro del Worker.
      {
        name: "wasm-solo-navegador", enforce: "pre" as const,
        resolveId(this: { environment: { name: string } }, id: string) { return id.endsWith("zxing_reader.wasm?url") && this.environment.name !== "client" ? "\0wasm-solo-navegador" : null; },
        load(id: string) { return id === "\0wasm-solo-navegador" ? 'export default ""' : null; },
      },
      vinext(),
      ...(!externalCloudflareDeploy ? [sites({ mockAuth: !managedLinux })] : []),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        ...(externalCloudflareDeploy
          ? { configPath: "./wrangler.cloudflare.jsonc" }
          : { config: localBindingConfig }),
      }),
    ],
  };
});
