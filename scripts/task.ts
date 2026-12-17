/**
 * Espacio de trabajo local de una tarea: tasks/<ID>/ (ignorado por git).
 *
 *   tasks/<ID>/task.md · execution.md · findings.md   notas breves (objetivo y AC · comandos y resultados · hallazgos)
 *   tasks/<ID>/evidence/<corrida>/<escenario>/        evidencia de negocio de las corridas con TASK=<ID>
 *   tasks/<ID>/report/index.html                      reporte de la última corrida (+ results-<corrida>.json archivado)
 *
 *   npm run task -- init AGR-13030 "Giros a Perú"      crea la carpeta y las plantillas (no pisa lo existente)
 *   npm run task -- report AGR-13030                   reporte HTML de la última corrida de esa tarea
 *   npm run task -- report AGR-13030 --results <json>  reporte de una corrida archivada
 *
 * Ejecutar los tests de la tarea con el mecanismo habitual: `npm run tags -- <tags> --task AGR-13030`
 * (equivale a TASK=AGR-13030 con cualquier comando de Playwright). Los tests y POMs NO se copian aquí.
 */
import * as fs from "fs";
import * as path from "path";
import { TASK_ID_PATTERN, paths } from "../utils/config/env";
import type { ScenarioRecord, UiSnapshot } from "../tests/types/evidence.types";
import { RESULTS_FILE, collectRows, readReport, rel, type ResultRow } from "./results-reader";

function assertTaskId(id: string | undefined): asserts id is string {
  if (!id || !TASK_ID_PATTERN.test(id)) throw new Error(`Identificador de tarea inválido: «${id ?? ""}». Ejemplo: AGR-13030.`);
}

function writeIfMissing(file: string, content: string): void {
  if (!fs.existsSync(file)) fs.writeFileSync(file, content);
}

/** Crea tasks/<ID>/ con sus plantillas; es idempotente y nunca pisa lo que ya existe. */
export function initTask(id: string, title = ""): string {
  assertTaskId(id);
  const dir = paths.taskDir(id);
  for (const sub of ["evidence", "report"]) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  writeIfMissing(
    path.join(dir, "task.md"),
    `# ${id}${title ? ` — ${title}` : ""}\n\n**Objetivo:**\n\n**Descripción:**\n\n**Criterios de aceptación**\n- AC1:\n\n**Alcance de pruebas** (tags o escenarios; ver \`npm run suite:find -- <términos>\`):\n`
  );
  writeIfMissing(path.join(dir, "execution.md"), `# Ejecución ${id}\n\n**Tests seleccionados:**\n\n${EXECUTION_HEADER}\n`);
  writeIfMissing(
    path.join(dir, "findings.md"),
    `# Hallazgos ${id}\n\nSolo hechos verificados; lo no confirmado va marcado como **hipótesis**.\n\n| # | Tipo | Estado | Hallazgo (esperado vs obtenido) | Evidencia |\n|---|---|---|---|---|\n`
  );
  return dir;
}

const EXECUTION_HEADER = "| Corrida | Fecha | Comando | Tests | PASS | FAIL | SKIP |\n|---|---|---|---|---|---|---|";

/** Anota (o reemplaza, si la corrida ya estaba) una fila en la tabla de execution.md. */
function recordRun(dir: string, run: string, row: string): void {
  const file = path.join(dir, "execution.md");
  const lines = (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : `# Ejecución\n\n${EXECUTION_HEADER}\n`).split("\n").filter((l) => !l.startsWith(`| ${run} |`));
  const lastTable = lines.reduce((last, l, i) => (l.startsWith("|") ? i : last), -1);
  if (lastTable >= 0) lines.splice(lastTable + 1, 0, row);
  else lines.push("", EXECUTION_HEADER, row);
  fs.writeFileSync(file, lines.join("\n").replace(/\n*$/, "\n"));
}

const esc = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Fecha y hora local: 2026-12-02 12:34. */
function localStamp(iso: string): string {
  const d = new Date(iso);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
}

interface TestEvidence {
  shots: { stage: string; href: string }[];
  observations: string[];
}

/** Capturas y observaciones de la carpeta de evidencia que el test anotó (ui.json y scenario.json). */
function loadEvidence(row: ResultRow, reportDir: string): TestEvidence | null {
  const dir = row.notes.evidence ? path.resolve(paths.root, row.notes.evidence) : "";
  if (!dir || !fs.existsSync(dir)) return null;
  const read = <T>(name: string): T | null => (fs.existsSync(path.join(dir, name)) ? (JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as T) : null);
  const snaps = read<UiSnapshot[]>("ui.json") ?? [];
  const record = read<ScenarioRecord>("scenario.json");
  return {
    shots: snaps.map((s) => ({ stage: s.stage, href: path.relative(reportDir, path.join(dir, s.screenshot)).split(path.sep).join("/") })),
    observations: record?.observations ?? [],
  };
}

const STATUS = {
  expected: { label: "PASS", css: "pass" },
  unexpected: { label: "FAIL", css: "fail" },
  flaky: { label: "INTERMITENTE", css: "flaky" },
  skipped: { label: "SKIP", css: "skip" },
} as const;

function renderRow(row: ResultRow, reportDir: string): string {
  const st = STATUS[row.status as keyof typeof STATUS] ?? { label: row.status.toUpperCase(), css: "skip" };
  const name = row.name;
  const ev = loadEvidence(row, reportDir);
  const failed = row.status === "unexpected" || row.status === "flaky";
  // En un fallo se muestran las dos últimas capturas (la etapa previa y la del error); en un PASS, todas, plegadas.
  const shown = ev ? (failed ? ev.shots.slice(-2) : ev.shots) : [];
  const figures = shown.map((s) => `<figure><figcaption>${esc(s.stage)}</figcaption><a href="${esc(s.href)}"><img loading="lazy" src="${esc(s.href)}" alt="${esc(s.stage)}"></a></figure>`).join("");

  const obtained =
    row.status === "skipped"
      ? `Omitido${row.notes.skip ? `: ${esc(row.notes.skip)}` : ""}`
      : failed
        ? `${st.label === "FAIL" ? "Falló" : "Pasó tras reintentar"}${row.notes["failure-kind"] ? ` · <b>${esc(row.notes["failure-kind"])}</b>` : ""}${row.error ? `<pre>${esc(row.error.slice(0, 600))}</pre>` : ""}`
        : `OK${row.notes.giro ? ` · giro <code>${esc(row.notes.giro)}</code>` : ""}`;
  const technical = row.artifacts.filter((a) => a !== row.notes.evidence);

  return `<article class="test ${st.css}" id="t-${esc(row.notes.scenario || name).replace(/\W+/g, "-")}">
  <header><span class="badge ${st.css}">${st.label}</span> <b>${esc(name)}</b> <span class="muted">${esc(formatDuration(row.durationMs))}</span></header>
  <p class="muted">${esc(row.group)} · ${row.tags.map((t) => `@${esc(t)}`).join(" ")}</p>
  <dl><dt>Esperado</dt><dd>${row.notes.esperado ? esc(row.notes.esperado) : "—"}</dd><dt>Obtenido</dt><dd>${obtained}</dd></dl>
  ${ev?.observations.length ? `<p class="muted">${ev.observations.map(esc).join("<br>")}</p>` : ""}
  ${figures ? (failed ? `<div class="shots">${figures}</div>` : `<details><summary>Evidencia (${shown.length} capturas)</summary><div class="shots">${figures}</div></details>`) : ""}
  ${technical.length ? `<details><summary>Archivos técnicos</summary><ul>${technical.map((a) => `<li><code>${esc(a)}</code></li>`).join("")}</ul></details>` : ""}
</article>`;
}

const CSS = `
body{font:14px/1.45 system-ui,sans-serif;margin:0;color:#1d2433;background:#f6f7f9}
main{max-width:1000px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 4px} h2{font-size:16px;margin:28px 0 8px}
.muted{color:#5b6475;margin:2px 0} code,pre{font:12px ui-monospace,monospace} pre{background:#f0f1f4;padding:8px;border-radius:6px;white-space:pre-wrap;margin:6px 0 0}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px 24px;margin:12px 0}
.meta div{background:#fff;border:1px solid #e1e4ea;border-radius:8px;padding:8px 12px}.meta b{display:block;font-size:11px;color:#5b6475;text-transform:uppercase}
.counts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.counts span{background:#fff;border:1px solid #e1e4ea;border-radius:8px;padding:6px 12px}
.status{font-weight:600;margin:8px 0}
.test{background:#fff;border:1px solid #e1e4ea;border-left:4px solid #9aa3b2;border-radius:8px;padding:10px 14px;margin:8px 0}
.test.pass{border-left-color:#2a9d4b}.test.fail{border-left-color:#d13b3b}.test.flaky{border-left-color:#d98e04}
.badge{display:inline-block;font-size:11px;font-weight:700;color:#fff;background:#9aa3b2;border-radius:4px;padding:1px 6px}
.badge.pass{background:#2a9d4b}.badge.fail{background:#d13b3b}.badge.flaky{background:#d98e04}
dl{display:grid;grid-template-columns:90px 1fr;gap:4px 12px;margin:8px 0}dt{color:#5b6475}dd{margin:0}
.shots{display:flex;flex-wrap:wrap;gap:12px;margin-top:8px}figure{margin:0;max-width:300px}figcaption{font-size:12px;color:#5b6475}
img{max-width:100%;border:1px solid #e1e4ea;border-radius:4px}summary{cursor:pointer;color:#3b5bdb}
`;

/** Estado global con las frases del resumen de tarea. */
function verdict(pass: number, fail: number, flaky: number, skip: number): string {
  if (fail > 0 || flaky > 0) return "Ejecución completada con observaciones";
  if (pass === 0) return skip > 0 ? "Sin ejecución: todos los tests se omitieron" : "Sin tests ejecutados";
  return skip > 0 ? "Ejecución satisfactoria (con tests omitidos)" : "Ejecución satisfactoria";
}

/** Reporte HTML de la corrida guardada en results.json, que debe ser de esta tarea (config.metadata.task). */
export function generateTaskReport(id: string, resultsFile = RESULTS_FILE): string {
  assertTaskId(id);
  const report = readReport(resultsFile);
  if (!report) throw new Error(`No hay ${rel(resultsFile)}. Ejecuta primero: npm run tags -- <tags> --task ${id}`);
  const meta = (report.config.metadata ?? {}) as Record<string, string | undefined>;
  if (meta.task !== id) {
    throw new Error(`${rel(resultsFile)} es de la tarea «${meta.task ?? "ninguna"}», no de «${id}». Ejecuta con --task ${id} (o TASK=${id}) y vuelve a generar el reporte.`);
  }

  const dir = initTask(id);
  const reportDir = path.join(dir, "report");
  const rows = collectRows(report);
  const count = (status: string): number => rows.filter((r) => r.status === status).length;
  const [pass, fail, flaky, skip] = [count("expected"), count("unexpected"), count("flaky"), count("skipped")];
  const when = localStamp(report.stats.startTime);
  const run = meta.run ?? report.stats.startTime.slice(0, 19).replace(/[:.]/g, "-");
  const flows = [...new Set(rows.map((r) => r.group.split(" › ")[0]).filter(Boolean))];
  const order = ["unexpected", "flaky", "skipped", "expected"];
  const section = (title: string, status: string): string => {
    const list = rows.filter((r) => r.status === status);
    return list.length ? `<h2>${title} (${list.length})</h2>${list.map((r) => renderRow(r, reportDir)).join("")}` : "";
  };

  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(id)} — Reporte de ejecución</title><style>${CSS}</style></head>
<body><main>
<h1>${esc(id)} — Reporte de ejecución</h1>
<p class="status">${esc(verdict(pass, fail, flaky, skip))}</p>
<div class="meta">
  <div><b>Fecha y hora</b>${esc(when)}</div>
  <div><b>Ambiente</b>${esc(meta.baseUrl ?? "—")}</div>
  <div><b>Front (plus-web)</b>${esc(meta.front ?? "—")}</div>
  <div><b>Corrida</b>${esc(run)}</div>
  <div><b>Tiempo de ejecución</b>${esc(formatDuration(report.stats.duration))}</div>
  <div><b>Flujos</b>${flows.map(esc).join("<br>") || "—"}</div>
  <div><b>Comando</b><code>${esc(meta.command ?? "—")}</code></div>
</div>
<div class="counts"><span>Tests <b>${rows.length}</b></span><span>PASS <b>${pass}</b></span><span>FAIL <b>${fail}</b></span><span>INTERMITENTES <b>${flaky}</b></span><span>SKIP <b>${skip}</b></span></div>
${order.map((status) => section({ unexpected: "Fallidos", flaky: "Intermitentes", skipped: "Omitidos", expected: "Pasaron" }[status] ?? status, status)).join("")}
<p class="muted">Evidencia: <code>tasks/${esc(id)}/evidence/</code> · Notas: <code>task.md</code>, <code>execution.md</code>, <code>findings.md</code></p>
</main></body></html>
`;
  const out = path.join(reportDir, "index.html");
  fs.writeFileSync(out, html);

  // Archiva los resultados de la corrida (test-results/results.json se sobrescribe en la siguiente) y la anota en execution.md
  const archive = path.join(reportDir, `results-${run}.json`);
  if (path.resolve(resultsFile) !== path.resolve(archive)) fs.copyFileSync(resultsFile, archive);
  const command = meta.command ? `\`${meta.command.replace(/\|/g, "\\|")}\`` : "—";
  recordRun(dir, run, `| ${run} | ${when} | ${command} | ${rows.length} | ${pass} | ${fail + flaky} | ${skip} |`);
  return out;
}

function main(): void {
  const [command, id, ...rest] = process.argv.slice(2);
  try {
    if (command === "init") {
      const dir = initTask(id ?? "", rest.join(" "));
      console.log(`Tarea lista: ${rel(dir)}/ (task.md, execution.md, findings.md, evidence/, report/)`);
    } else if (command === "report") {
      const at = rest.indexOf("--results");
      const results = at >= 0 && rest[at + 1] ? path.resolve(rest[at + 1]) : undefined;
      console.log(`Reporte: ${rel(generateTaskReport(id ?? "", results))}`);
    } else {
      console.error("Uso: npm run task -- init <ID> [título] · npm run task -- report <ID> [--results <json>]\nEjecutar: npm run tags -- <tags> --task <ID>");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (require.main === module) main();
