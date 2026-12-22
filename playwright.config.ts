import { defineConfig, devices, type ReporterDescription } from "@playwright/test";
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });
// Todos los workers comparten la misma corrida de evidencia (evidence/<EVIDENCE_RUN>/...).
process.env.EVIDENCE_RUN ??= new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
// Semilla de los datos aleatorios (montos, nombres, cartola): única por invocación y compartida por los workers, porque dos
// ejecuciones del mismo lote (mismo EVIDENCE_RUN) no pueden repetir monto y beneficiario el mismo día. Queda en scenario.json;
// `SEED=<valor> npm run tags -- …` repite una ejecución con los mismos datos.
process.env.SEED ||= `${process.env.EVIDENCE_RUN}-${Date.now().toString(36)}`; // `||=`: también reemplaza el `SEED=` vacío de .env

const UI_SPECS = "ui/**/*.spec.ts";
const chrome = { ...devices["Desktop Chrome"] };

// Salida: reporter conciso (una línea por test, resumen y registro en logs/ejecuciones.jsonl; `npm run logs`) +
// HTML nativo + results.json (lo leen results:summary, el reporte de tareas y Slack).
// Allure solo se genera con ALLURE=1: únicamente lo consume la notificación de Slack (npm run test:notify).
const reporter: ReporterDescription[] = [
  ["./scripts/reporters/concise.ts"],
  ["html", { open: "never" }],
  ["json", { outputFile: "test-results/results.json" }],
  ...(process.env.ALLURE ? [["allure-playwright", { outputFolder: "allure-results", cleanResultsFolder: true }] as ReporterDescription] : []),
];

/**
 * Los tests etiquetados @giro crean giros REALES en staging: ejecutar de a uno (workers: 1) y
 * solo con autorización. `--workers=N` permite paralelizar de forma explícita.
 * Un reintento de un @giro crearía otro giro real: cada describe @giro fija `retries: 0`, así que `CI=1` no los reintenta.
 * `HEADLESS=1` ejecuta sin ventana sin activar el resto del modo CI (reintentos, trace, forbidOnly).
 * Proyectos: chromium (por defecto), firefox/webkit (opt-in), api, explore (solo con EXPLORE=1) y tarea (solo con TASK=<ID>:
 * los flujos de esa tarea en tasks/<ID>/specs/; `npm run task -- promote` los pasa a la suite).
 */
export default defineConfig({
  testDir: "./tests",
  timeout: 240_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter,
  // Queda en results.json (config.metadata): el reporte de tarea sabe de qué tarea, corrida y ambiente es.
  metadata: {
    task: process.env.TASK,
    run: process.env.EVIDENCE_RUN,
    baseUrl: process.env.BASE_URL,
    command: process.env.TASK_COMMAND,
    // plus-web que respondía al iniciar (`npm run tags` lo calcula; con `npx playwright test` directo queda vacío)
    front: process.env.FRONT_VERSION,
  },
  use: {
    headless: !!process.env.HEADLESS || !!process.env.CI,
    baseURL: process.env.BASE_URL,
    // Opt-in: la red de AFEX inspecciona TLS con su CA interna (AFEX-TC-SIGMA-CA) y el Chromium de Playwright no confía en ella; sin esto SVT (cloudfront) queda vacío.
    ignoreHTTPSErrors: !!process.env.IGNORE_HTTPS_ERRORS,
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [
    { name: "chromium", testMatch: UI_SPECS, use: chrome },
    { name: "firefox", testMatch: UI_SPECS, use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", testMatch: UI_SPECS, use: { ...devices["Desktop Safari"] } },
    { name: "api", testMatch: "api/**/*.spec.ts" },
    ...(process.env.EXPLORE
      ? [{ name: "explore", testMatch: "explore/**/*.spec.ts", use: chrome }]
      : []),
    ...(process.env.TASK
      ? [{ name: "tarea", testDir: "./tasks", testMatch: `${process.env.TASK}/specs/**/*.spec.ts`, use: chrome }]
      : []),
  ],
});
