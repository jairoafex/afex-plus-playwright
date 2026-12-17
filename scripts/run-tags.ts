/**
 * Atajo para ejecutar tests por tags con el runner NATIVO de Playwright (no consume tokens ni reimplementa nada):
 * arma el `--grep` y lanza `playwright test`. Tags con TODAS las condiciones (Y); `a,b` dentro de un tag = a O b; `!tag` excluye.
 *
 *   npm run tags -- peru bcp              giros a Perú con BCP          (@peru Y @bcp)
 *   npm run tags -- europa terrapay       giros a Europa con Terrapay
 *   npm run tags -- cp042                 un escenario por su id
 *   npm run tags -- peru bcp,interbank    Perú con BCP o Interbank
 *   npm run tags -- cp001,cp042           varios escenarios del cotizador
 *   npm run tags -- peru "!yape"          Perú, sin Yape
 *   npm run tags -- peru bcp --list       solo listar, sin ejecutar
 *   npm run tags -- cotizador --headed    cualquier otra opción pasa tal cual a playwright
 *   npm run tags -- peru bcp --task AGR-13030   asocia la corrida a tasks/AGR-13030/ (evidencia allí) y genera su reporte al terminar
 *   npm run tags -- peru bcp --front feature/AGR-13030-b   exige que plus-web esté en esa rama (o commit); si no, no ejecuta nada
 *
 * Antes de ejecutar tests con UI muestra qué plus-web hay en BASE_URL (rama, commit, si está al día con su remoto) y deja esa versión en el
 * reporte de la corrida; detalle y verificación a mano: `npm run front:check`.
 *
 * Qué tags existen: `npm run suite:find` · qué tests tienen un tag: `npm run suite:find -- <tag>`.
 */
import { spawnSync } from "child_process";
import { paths } from "../utils/config/env";
import { generateTaskReport, initTask } from "./task";
import { rel } from "./results-reader";
import { describeFront, frontVersion, matchesExpectation, readFront } from "./front-version";

const rawArgs = process.argv.slice(2);
// `--task <ID>` / `--task=<ID>` es de este script, no de Playwright (TASK=<ID> en el entorno equivale)
let task = process.env.TASK?.trim() || undefined;
// `--front <rama|commit>` también es de este script: exige esa versión de plus-web antes de ejecutar
let expectedFront: string | undefined;
const args: string[] = [];
for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === "--task") task = rawArgs[++i];
  else if (arg.startsWith("--task=")) task = arg.slice("--task=".length);
  else if (arg === "--front") expectedFront = rawArgs[++i];
  else if (arg.startsWith("--front=")) expectedFront = arg.slice("--front=".length);
  else args.push(arg);
}
const options = args.filter((a) => a.startsWith("--"));
const tags = args.filter((a) => !a.startsWith("--")).map((a) => a.replace(/^(!?)@/, "$1").toLowerCase());

if (tags.length === 0) {
  console.error("Uso: npm run tags -- <tag> [<tag> …] [--list] [opciones de playwright]\nEjemplo: npm run tags -- peru bcp --list\nTags disponibles: npm run suite:find");
  process.exit(1);
}

// Cada tag debe aparecer completo (@bcp no coincide con @bcp2): termina en espacio o fin del título.
// `a,b` = a O b.
const hasAny = (group: string): string => `(?:${group.split(",").map((t) => `@${t}`).join("|")})(?:\\s|$)`;
const include = tags.filter((t) => !t.startsWith("!")).map((t) => `(?=.*${hasAny(t)})`).join("");
const exclude = tags.filter((t) => t.startsWith("!")).map((t) => hasAny(t.slice(1))).join("|");

const playwrightArgs = ["playwright", "test"];
// UI y API (como `npm test` y `suite:find`): los tags eligen los tests, no el proyecto
if (!options.some((o) => o.startsWith("--project"))) playwrightArgs.push("--project=chromium", "--project=api");
if (include) playwrightArgs.push("--grep", include);
if (exclude) playwrightArgs.push("--grep-invert", exclude);
// --list no debe pisar test-results/results.json con el reporte de la configuración
if (options.includes("--list") && !options.some((o) => o.startsWith("--reporter"))) playwrightArgs.push("--reporter=list");
playwrightArgs.push(...options);

console.log(`npx ${playwrightArgs.map((a) => (/[\s()|?*$]/.test(a) ? `"${a}"` : a)).join(" ")}\n`);

// Con tarea: crea tasks/<ID>/ si falta, pasa TASK al runner (evidencia y metadata de la corrida) y al terminar genera el reporte.
async function main(): Promise<void> {
  const execute = !!task && !options.includes("--list");

  // Versión de plus-web: solo si la corrida puede abrir la UI (no con --list ni con tests solo de API)
  const usesUi = !options.includes("--list") && !tags.includes("api") && !playwrightArgs.every((a) => !a.startsWith("--project=") || a === "--project=api");
  let front: string | undefined;
  if (usesUi) {
    const info = await readFront();
    front = frontVersion(info);
    console.log(`plus-web (${info.url}): ${describeFront(info)}`);
    for (const note of info.notes) console.log(`  aviso: ${note}`);
    if (expectedFront && !matchesExpectation(info, expectedFront)) {
      console.error(`\nSe pidió plus-web en «${expectedFront}» y está en ${info.branch ? `«${info.branch}@${info.commit}»` : "una versión sin determinar"}: no se ejecuta nada. Cámbialo (lo hace el usuario) o quita --front.`);
      process.exit(1);
    }
    console.log("");
  } else if (expectedFront) {
    console.log("Aviso: --front no aplica a una corrida sin UI; se ignora.\n");
  }

  if (execute) {
    try {
      initTask(task as string);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  const result = spawnSync("npx", playwrightArgs, {
    cwd: paths.root,
    stdio: "inherit",
    env: { ...process.env, ...(task ? { TASK: task, TASK_COMMAND: `npm run tags -- ${rawArgs.join(" ")}` } : {}), ...(front ? { FRONT_VERSION: front } : {}) },
  });
  if (execute) {
    try {
      console.log(`\nReporte de la tarea: ${rel(generateTaskReport(task as string))}`);
    } catch (error) {
      console.error(`No se pudo generar el reporte: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  process.exit(result.status ?? 1);
}

void main();
