/**
 * Genera <raíz>/report.html: un HTML autocontenido (capturas embebidas) con la evidencia de cada
 * escenario de AGR-13030 ejecutado, leyendo <raíz>/<corrida>/<CPxxx>/.
 * <raíz> es la carpeta de evidencia de la tarea (tasks/<TASK>/evidence) cuando hay TASK, y evidence/ si no.
 * `npm run report:agr-13030` fija TASK=AGR-13030, así que lee y escribe en tasks/AGR-13030/evidence/
 * (también ahí: pins.json, manual/ con los datos aportados a mano y manual/bd/ con las consultas de BD).
 *
 * Uso:  npm run report:agr-13030
 * Por escenario muestra la ejecución fijada en <raíz>/pins.json o, si no hay, la última con giro.
 *
 * Reporte completo con la última ejecución de cada caso, sin usar pins.json (no toca report.html):
 *   npm run report:agr-13030 -- --no-pins --out report-completo-2026-11-30.html
 *
 * Reporte parcial (solo algunas corridas; no usa pins.json y no toca report.html):
 *   npm run report:agr-13030 -- --runs 2026-11-30-p3000-revalida,2026-11-30-p3000-revalida-cp013 --out report-2026-11-30.html
 */
import * as fs from "fs";
import * as path from "path";
import { SCENARIOS } from "../../tests/data/quote-scenarios";
import { paths } from "../../utils/config/env";
import { loadV8 } from "./bdCsv";
import { chooseRuns, loadRuns, readPins, type StoredRun } from "./evidence-store";
import { esc, money } from "./format";
import { loadManualResults } from "./manual";
import { renderManualCase } from "./manualCard";
import { loadVeredictos } from "./veredictos";
import { negocioDiff } from "./negocioScreen";
import { loadPendientes } from "./pendientes";
import { renderPage, type CaseRow } from "./page";
import { renderScenario } from "./render";

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main(): void {
  const onlyRuns = option("runs")?.split(",").filter(Boolean);
  const pins = onlyRuns || process.argv.includes("--no-pins") ? {} : readPins();
  // Solo los escenarios de AGR-13030; la evidencia de otros tests queda fuera de este reporte
  const byId = new Map<string, StoredRun[]>();
  for (const [id, list] of loadRuns()) {
    const runs = onlyRuns ? list.filter((r) => onlyRuns.includes(r.run)) : list;
    if (id in SCENARIOS && runs.length) byId.set(id, runs);
  }
  const auto: CaseRow[] = chooseRuns(byId, pins).map((c) => ({ ...renderScenario(c.pick.dir), pinned: c.pinned, runs: c.attempts }));
  // Los giros hechos a mano (Connect) los deja listos el análisis de vouchers y entran en la ejecución global, al final;
  // un reporte parcial por corridas no los incluye
  const manualResults = onlyRuns ? [] : loadManualResults();
  const manual: CaseRow[] = manualResults.map((m) => ({ ...renderManualCase(m), pinned: false, runs: 1 }));
  const results = [...auto, ...manual];
  // Lo que dejó ACW frente a lo que pagó el cliente: un solo hallazgo para todos los giros manuales afectados
  const gaps = manualResults.filter((m) => m.acw && m.pantalla.totalPagado !== m.acw.totalRecaudado);
  const fixedRepeats = manualResults.filter((m) => /repetición/.test(m.nombre) && m.acw && m.pantalla.totalPagado === m.acw.totalRecaudado);
  // Giros completos en ACW sin montos persistidos (respaldo) que no son de un agente integrado: BD Giros sí los tiene
  const noMontos = auto.filter((r) => loadV8().get(r.id)?.EsRespaldo === "1" && (SCENARIOS[r.id as keyof typeof SCENARIOS] as { agentCode?: string } | undefined)?.agentCode !== "MG");
  const manualFindings = gaps.length
    ? [`<b>Connect (antes de la corrección):</b> ACW registra menos pesos de los que pagó el cliente (${gaps.map((m) => `<a href="#${esc(m.id)}">${esc(m.id)}</a> ${esc(money(m.pantalla.totalPagado - (m.acw?.totalRecaudado ?? 0), "CLP"))}`).join(" · ")}). Defecto de implementación confirmado por el desarrollador (2026-12-02): el flujo de Connect no usa el total persistido (remittance-api <span class="mono">quoteExchange</span>); el voucher repite esa cifra. ${fixedRepeats.length ? `Corregido: la repetición ${fixedRepeats.map((m) => `<a href="#${esc(m.id)}">${esc(m.id)}</a>`).join(", ")} (2026-12-02) coincide con la pantalla.` : "Lo corrige el desarrollador y después se repiten los giros."}`]
    : [];
  // Giro completo, pero ACW lo dejó sin montos persistidos y BD Giros sí los tiene: queda «OK · por revisar» hasta que el desarrollador lo confirme
  for (const r of noMontos.filter((x) => x.status === "ok")) {
    r.status = "revisar";
    r.label = "OK · por revisar";
    r.reason = "ACW dejó el giro sin montos persistidos (EsRespaldo = 1) aunque BD Giros los tiene. El desarrollador confirmó (2026-12-03) que no es lo esperado: la DLL de ACW que cierra la transferencia aún no copia los montos de Giros. Queda por verificar si ya se corrigió (detalle en vouchers-analisis.html).";
    r.html = r.html.replace('data-status="ok"', 'data-status="revisar"');
  }
  // Pantalla del negocio y boleta de ACW (capturas del usuario) que difieren de lo cobrado y persistido: el caso queda «OK · por revisar» con la diferencia medida
  for (const r of auto) {
    const d = negocioDiff(r.id);
    if (!d || (d.ventaDiff === 0 && d.boletaDiff === 0)) continue;
    if (r.status === "ok") {
      r.status = "revisar";
      r.label = "OK · por revisar";
      r.html = r.html.replace('data-status="ok"', 'data-status="revisar"');
    }
    r.reason = [r.reason, `Pantallas de ACW: ${d.text}`].filter(Boolean).join(" · ");
  }
  // Veredictos de QA con el motivo escrito (evidence/manual/veredictos.json): OK sobre un caso «por revisar», o NOK sobre uno que no terminó y QA completó a mano
  const veredictos = loadVeredictos();
  for (const r of auto) {
    const v = veredictos[r.id];
    if (!v) continue;
    const to = v.estado ?? "ok";
    if (to === "ok" ? r.status !== "revisar" : r.status !== "fallo" && r.status !== "revisar") continue;
    const from = r.status;
    r.status = to;
    r.label = to === "ok" ? "OK · aceptado por QA" : "NOK · completado a mano";
    r.reason = v.motivo;
    r.html = r.html
      .replace(`data-status="${from}"`, `data-status="${to}"`)
      .replace('<div class="card-body">', `<div class="card-body"><p class="esperado"><b>${to === "ok" ? "Aceptado por QA" : "Completado a mano por QA"} (${esc(v.fecha)}):</b> ${esc(v.motivo)}</p>`);
  }
  const css = fs.readFileSync(path.join(__dirname, "report.css"), "utf8");
  // Qué falta para cerrar brechas (evidence/manual/pendientes.json): se muestra en la portada
  const pending = loadPendientes().map((p) => `<b>Pendiente · ${p.casos.map((c) => `<a href="#${esc(c)}">${esc(c)}</a>`).join(", ")} · ${esc(p.titulo)}:</b> ${esc(p.necesito)} <i>${esc(p.para)}</i>`);
  const html = renderPage({ results, pins, executedIds: new Set(byId.keys()), css, onlyRuns, manualFindings, pending });

  const out = path.join(paths.runEvidence, path.basename(option("out") ?? "report.html"));
  fs.writeFileSync(out, html);
  console.log(`Reporte generado: ${out} (${Math.round(html.length / 1024)} KB) · ${results.length} casos (${auto.length} automatizados + ${manual.length} de Connect)`);
}

main();
