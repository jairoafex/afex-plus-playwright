/**
 * Registro de ejecuciones (logs/ejecuciones.jsonl). Por defecto una línea por corrida; el detalle solo si se pide.
 *
 *   npm run logs                       últimas 10 ejecuciones
 *   npm run logs -- -n 30              últimas 30
 *   npm run logs -- --task AGR-13030   solo las de una tarea
 *   npm run logs -- --last             detalle de la más reciente (o `<id>`: el id completo o su inicio)
 *   npm run logs -- <id> --failures    solo los tests fallidos de esa ejecución
 *   npm run logs -- --giros            giros reales creados por las ejecuciones listadas
 *   npm run logs -- --inestables       tests con resultados mixtos en las últimas 20 ejecuciones
 *   npm run logs -- --json             salida JSON
 */
import { LOG_FILE, clip, failureSummary, flakyCandidates, formatSeconds, readRuns, type RunEntry, type TestEntry } from "../utils/helpers/runLog.helper";
import { paths } from "../utils/config/env";
import * as path from "path";

const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(name);
const valueOf = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const VALUE_FLAGS = new Set(["-n", "--task"]);
const positional = args.filter((a, i) => !a.startsWith("-") && !VALUE_FLAGS.has(args[i - 1]));

const ICON: Record<TestEntry["status"], string> = { passed: "✔", failed: "✖", flaky: "~", skipped: "○" };
const local = (iso: string): string => {
  const d = new Date(iso);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const shortCommand = (command: string): string => clip(command.replace(/^npm run tags -- /, "tags: ").replace(/ --task \S+/, ""), 60);

function runLine(r: RunEntry): string {
  const c = r.counts;
  const bad = c.failed + c.flaky;
  return `${r.id} · ${local(r.start)} · ${c.passed} ok ${bad ? `${bad} FALLOS ` : ""}${c.skipped ? `${c.skipped} omit. ` : ""}· ${formatSeconds(r.ms)} · ${r.task ?? "sin tarea"} · ${shortCommand(r.command)}${r.giros.length ? ` · ${r.giros.length} giro(s)` : ""}`;
}

function testLine(t: TestEntry): string {
  const tail = t.status === "passed" ? formatSeconds(t.ms) : t.status === "skipped" ? "omitido" : `${formatSeconds(t.ms)} · ${failureSummary(t.kind, t.error)}`;
  return `${ICON[t.status]} ${t.id} · ${tail}${t.giro ? ` · giro ${t.giro}` : ""}${t.status === "failed" && t.evidence ? ` · evidencia ${t.evidence}` : ""}`;
}

function detail(r: RunEntry): void {
  console.log(`${runLine(r)}\nfront: ${r.front ?? "—"} · ambiente: ${r.baseUrl ?? "—"} · comando: ${r.command}`);
  const shown = flag("--failures") ? r.tests.filter((t) => t.status === "failed" || t.status === "flaky") : r.tests;
  const sorted = [...shown].sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed"));
  for (const t of sorted) console.log(testLine(t));
  if (!sorted.length) console.log(flag("--failures") ? "Sin fallos." : "Sin tests registrados.");
}

function main(): void {
  const all = readRuns();
  if (!all.length) return console.log(`Sin ejecuciones registradas (${path.relative(paths.root, LOG_FILE)}). Se crea al correr cualquier test: npm run tags -- <tags>`);

  const task = valueOf("--task");
  const runs = task ? all.filter((r) => r.task === task) : all;
  if (!runs.length) return console.log(`Sin ejecuciones de la tarea «${task}».`);

  if (flag("--inestables")) {
    const list = flakyCandidates(runs);
    if (flag("--json")) return console.log(JSON.stringify(list));
    return console.log(list.length ? `Candidatos a inestables (últimas 20 ejecuciones):\n${list.map((f) => `${f.id} · pasó ${f.passed} · falló ${f.failed} · ${f.file}`).join("\n")}` : "Sin tests con resultados mixtos en las últimas 20 ejecuciones.");
  }

  const wanted = positional[0] ?? (flag("--last") ? runs[runs.length - 1].id : undefined);
  if (wanted) {
    const matches = runs.filter((r) => r.id.startsWith(wanted) || r.run === wanted);
    if (!matches.length) return console.log(`No hay una ejecución «${wanted}». Mira las ids con: npm run logs`);
    const run = matches[matches.length - 1];
    return flag("--json") ? console.log(JSON.stringify(run)) : detail(run);
  }

  const count = Number(valueOf("-n") ?? 10);
  const list = runs.slice(-count);
  if (flag("--giros")) {
    const giros = list.flatMap((r) => r.tests.filter((t) => t.giro).map((t) => `${t.giro} · ${t.id} · ${r.id}${t.status === "failed" ? " · FALLÓ" : ""}`));
    return console.log(giros.length ? `Giros reales creados (${giros.length}):\n${giros.join("\n")}` : "Ninguna de esas ejecuciones creó giros.");
  }
  if (flag("--json")) return console.log(JSON.stringify(list));
  console.log(list.map(runLine).join("\n"));
  console.log(`\nDetalle: npm run logs -- <id> · --last · --failures · --giros · --inestables · --task <ID>`);
}

main();
