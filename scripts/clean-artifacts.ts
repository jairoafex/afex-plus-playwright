/**
 * Limpieza de artefactos. Política (ver README):
 *  - Desechables (se regeneran en cada corrida): test-results/, playwright-report/, allure-results/, allure-report/.
 *  - Durable: evidence/. Con --evidence se conserva por escenario la ejecución que usa el reporte
 *    consolidado (la fijada en evidence/pins.json o la última con giro) y toda ejecución que creó un
 *    giro real (es el único registro de ese giro en staging); el resto se borra.
 *
 *  - Con --latest se deja solo la última ejecución de cada escenario/test (se ignora pins.json y la regla del
 *    giro real): se borran las corridas anteriores, los reportes `report-*.html` y los `pins-*.json`, y se poda
 *    allure-results/ a lo posterior al inicio de la última corrida. Los giros reales de lo borrado quedan
 *    anotados en evidence/giros-creados-anteriores.csv (no se pueden borrar de staging). pins.json se reescribe
 *    con las ejecuciones que quedan; después conviene regenerar el reporte (`npm run report:agr-13030`).
 *
 *   npm run clean                         borra los desechables
 *   npm run clean -- --evidence           además poda evidence/
 *   npm run clean -- --evidence --latest  deja solo la última ejecución de cada caso
 *   npm run clean -- --evidence --latest --dry-run   muestra qué se borraría (no escribe nada)
 *   npm run clean -- --evidence --task AGR-13030     poda tasks/AGR-13030/evidence en vez de evidence/ (también acepta --latest y --dry-run)
 *
 * La evidencia de las tareas vive en tasks/<ID>/evidence (fuera de git): ahí está el único registro de sus giros reales, así que
 * nunca se poda sin `--task <ID>` explícito, y `--task` aplica las mismas protecciones (corridas con giro, pins.json, manifiesto CSV).
 */
import * as fs from "fs";
import * as path from "path";
import { TASK_ID_PATTERN, paths } from "../utils/config/env";
import { SCENARIOS } from "../tests/data/quote-scenarios";
import { chooseRuns, loadRuns, readPins, type StoredRun } from "./evidence-report/evidence-store";

const DISPOSABLE = ["test-results", "playwright-report", "allure-results", "allure-report", "blob-report"];
const dryRun = process.argv.includes("--dry-run");
const latestOnly = process.argv.includes("--latest");
const MANIFEST = "giros-creados-anteriores.csv";

// `--task <ID>` poda la evidencia de tasks/<ID>/evidence en vez de evidence/ (mismas reglas de protección de giros).
const taskAt = process.argv.indexOf("--task");
const taskId = taskAt >= 0 ? process.argv[taskAt + 1] : undefined;
if (taskAt >= 0 && (!taskId || !TASK_ID_PATTERN.test(taskId))) {
  console.error("Uso: --task <ID> (ejemplo: npm run clean -- --evidence --task AGR-13030 --dry-run)");
  process.exit(1);
}
const EVIDENCE_ROOT = taskId ? path.join(paths.taskDir(taskId), "evidence") : paths.evidence;

const removed = new Set<string>();

function remove(target: string): void {
  removed.add(target);
  console.log(`${dryRun ? "borraría" : "borra"}: ${path.relative(paths.root, target)}`);
  if (!dryRun) fs.rmSync(target, { recursive: true, force: true });
}

function pruneEvidence(): void {
  if (!fs.existsSync(EVIDENCE_ROOT)) return;
  const byId = loadRuns(EVIDENCE_ROOT);
  const keep = new Set(chooseRuns(byId, readPins(EVIDENCE_ROOT)).map((c) => c.pick.dir));
  for (const list of byId.values()) {
    for (const stored of list) if (stored.sc.giroCode || stored.sc.createdGiro) keep.add(stored.dir);
  }
  for (const list of byId.values()) {
    for (const stored of list) if (!keep.has(stored.dir)) remove(stored.dir);
  }
  // Corridas que quedaron sin escenarios
  for (const run of fs.readdirSync(EVIDENCE_ROOT)) {
    const dir = path.join(EVIDENCE_ROOT, run);
    if (run.startsWith("_") || !fs.statSync(dir).isDirectory()) continue;
    const left = fs.readdirSync(dir).filter((entry) => entry !== "report.html" && !removed.has(path.join(dir, entry)));
    if (left.length === 0) remove(dir);
  }
}

type CapturedCall = { method: string; url: string; status: number; responseBody?: { data?: { data?: { orderDetails?: { transactionId?: number | string; orderId?: number | string } } } } };

/** N.º de negocio ACW de una ejecución: del confirm exitoso o, si no, del último detalle del giro. */
function negocioOf(dir: string): string {
  try {
    const calls = JSON.parse(fs.readFileSync(path.join(dir, "calls.json"), "utf8")) as CapturedCall[];
    const confirm = calls.filter((c) => /\/proxy-remittance-v1\/confirm$/.test(c.url) && c.status === 200).pop();
    const detail = calls.filter((c) => c.method === "GET" && /\/remittance\/[^/]+\/detail$/.test(c.url)).pop();
    return String(confirm?.responseBody?.data?.data?.orderDetails?.transactionId ?? detail?.responseBody?.data?.data?.orderDetails?.orderId ?? "");
  } catch {
    return "";
  }
}

/** Anota los giros reales de las ejecuciones que se van a borrar (sin duplicar filas ya anotadas). */
function recordGiros(stored: StoredRun[]): void {
  const file = path.join(EVIDENCE_ROOT, MANIFEST);
  const header = "corrida;caso;codigo_giro;id_negocio;fecha_ejecucion";
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean) : [header];
  const known = new Set(lines);
  for (const r of stored) {
    const giro = r.sc.giroCode || r.sc.createdGiro;
    if (!giro) continue;
    const row = [r.run, r.sc.scenario?.id ?? path.basename(r.dir), giro, negocioOf(r.dir), new Date(r.mtime).toISOString().slice(0, 16).replace("T", " ")].join(";");
    if (!known.has(row)) { lines.push(row); known.add(row); }
  }
  if (!dryRun) fs.writeFileSync(file, `\uFEFF${lines.join("\n")}\n`);
}

/** Deja solo la última ejecución de cada escenario/test (ver cabecera). */
function pruneToLatest(): void {
  if (!fs.existsSync(EVIDENCE_ROOT)) return;
  const byId = loadRuns(EVIDENCE_ROOT);
  const picks = chooseRuns(byId, {});
  const keep = new Set(picks.map((c) => c.pick.dir));
  const drop = [...byId.values()].flat().filter((r) => !keep.has(r.dir));
  recordGiros(drop);
  for (const r of drop) remove(r.dir);
  // Corridas que quedaron sin escenarios (la carpeta manual/ y las que empiezan con «_» no son corridas)
  for (const run of fs.readdirSync(EVIDENCE_ROOT)) {
    const dir = path.join(EVIDENCE_ROOT, run);
    if (run.startsWith("_") || run === "manual" || !fs.statSync(dir).isDirectory()) continue;
    const left = fs.readdirSync(dir).filter((entry) => entry !== "report.html" && !removed.has(path.join(dir, entry)));
    if (left.length === 0) remove(dir);
  }
  // Reportes y fijados de corridas anteriores (report.html se regenera con `npm run report:agr-13030`)
  for (const file of fs.readdirSync(EVIDENCE_ROOT)) {
    if (/^report-.*\.html$/.test(file) || /^pins-.*\.json$/.test(file)) remove(path.join(EVIDENCE_ROOT, file));
  }
  // pins.json: la ejecución que queda de cada escenario de AGR-13030
  const pins = Object.fromEntries(picks.filter((c) => c.id in SCENARIOS).map((c) => [c.id, c.pick.run]));
  console.log(`${dryRun ? "reescribiría" : "reescribe"}: ${path.relative(paths.root, path.join(EVIDENCE_ROOT, "pins.json"))} (${Object.keys(pins).length} escenarios)`);
  if (!dryRun) fs.writeFileSync(path.join(EVIDENCE_ROOT, "pins.json"), `${JSON.stringify(pins, null, 2)}\n`);
  if (!taskId) pruneAllure();
}

/** allure-results acumula corridas: se conserva lo posterior al inicio de la última (stats.startTime de test-results/results.json). */
function pruneAllure(): void {
  const dir = path.join(paths.root, "allure-results");
  const results = path.join(paths.root, "test-results", "results.json");
  if (!fs.existsSync(dir) || !fs.existsSync(results)) return;
  const start = Date.parse((JSON.parse(fs.readFileSync(results, "utf8")) as { stats?: { startTime?: string } }).stats?.startTime ?? "");
  if (!Number.isFinite(start)) return;
  for (const file of fs.readdirSync(dir)) {
    const target = path.join(dir, file);
    if (fs.statSync(target).mtimeMs < start - 60_000) remove(target);
  }
}

// Con --latest los desechables de la última corrida (test-results, playwright-report) se conservan; allure-results se poda aparte
for (const name of latestOnly ? [] : DISPOSABLE) {
  const target = path.join(paths.root, name);
  if (fs.existsSync(target)) remove(target);
}
if (process.argv.includes("--evidence")) (latestOnly ? pruneToLatest : pruneEvidence)();
