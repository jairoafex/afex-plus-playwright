/** Página HTML del reporte consolidado: KPIs, hallazgos, matriz de casos, detalle por caso y casos no automatizados. */
import { SCENARIOS } from "../../tests/data/quote-scenarios";
import { esc, idKey } from "./format";
import { NOT_AUTOMATED } from "./notAutomated";
import type { CaseResult } from "./render";

export interface CaseRow extends CaseResult {
  pinned: boolean;
  /** Cuántas ejecuciones existen del escenario. */
  runs: number;
}

const link = (id: string): string => `<a href="#${esc(id)}">${esc(id)}</a>`;

export function renderPage(args: { results: CaseRow[]; pins: Record<string, string>; executedIds: Set<string>; css: string; onlyRuns?: string[]; manualFindings?: string[]; pending?: string[] }): string {
  const { results, pins, executedIds, css, onlyRuns, manualFindings = [], pending = [] } = args;
  const count = (st: string) => results.filter((r) => r.status === st).length;
  const auto = results.filter((r) => !r.manual);
  const manual = results.filter((r) => r.manual);
  const exemptN = results.filter((r) => r.exemptAsNF).length;
  const dteN = results.filter((r) => r.hasDte).length;
  const pendingIds = Object.keys(SCENARIOS).filter((id) => !executedIds.has(id)).sort((a, b) => idKey(a).localeCompare(idKey(b)));
  const dot = (v: { id: string; status: string } | undefined, id: string) =>
    `<span class="vdot ${v?.status === "OK" ? "ok" : v?.status === "NOK" ? "ko" : v?.status === "REVISAR" ? "warn" : v ? "na" : "off"}" title="${esc(id)}: ${esc(v?.status ?? "sin datos")}">${esc(id.slice(1))}</span>`;

  const rows = results
    .map((r) => {
      const text = `${r.id} ${r.pruebasId} ${r.name} ${r.who} ${r.amount} ${r.giro}`.toLowerCase();
      const tone = r.status === "ok" ? "ok" : r.status === "nok" || r.status === "fallo" ? "ko" : "warn";
      return `<tr data-id="${esc(r.id)}" data-status="${r.status}" data-group="${r.manual ? "connect" : "auto"}" data-text="${esc(text)}"><td><a href="#${esc(r.id)}"><b>${esc(r.id)}</b></a><div class="note">${esc(r.pruebasId)}</div></td><td>${esc(r.name)}<div class="note">${esc(r.who)}</div></td><td>${esc(r.amount)}<div class="note">${esc(r.collect ?? "—")}</div></td><td class="mono">${esc(r.giro || "—")}</td><td class="c"><span class="pill ${tone}">${esc(r.label)}</span><div class="note">${r.pass} pasan · ${r.fail} fallan · ${r.review} revisar</div></td><td class="vdots">${["V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9"].map((id) => dot(r.vs.find((v) => v.id === id), id)).join("")}</td><td class="why">${r.reason ? esc(r.reason) : '<span class="note">—</span>'}</td></tr>`;
    })
    .join("");

  const notAutoHtml = NOT_AUTOMATED.map((n) => `<tr><td><b>${esc(n.ids)}</b></td><td>${esc(n.name)}</td><td>${esc(n.reason)}</td></tr>`).join("");

  // Ejecución usada de cada caso, agrupada por corrida (plegada: es referencia, no lo primero que se mira)
  const byRun = new Map<string, string[]>();
  for (const [id, run] of Object.entries(pins)) byRun.set(run, [...(byRun.get(run) ?? []), id]);
  const pinsHtml = onlyRuns
    ? `<p class="note">Reporte parcial: solo las corridas ${esc(onlyRuns.join(", "))}.</p>`
    : byRun.size
      ? `<p class="note">Ejecución fijada como válida (<span class="mono">evidence/pins.json</span>); los demás casos muestran su última ejecución con giro.</p><dl class="runs">${[...byRun.entries()].map(([run, ids]) => `<dt class="mono">${esc(run)}</dt><dd>${esc(ids.join(", "))}</dd>`).join("")}</dl>`
      : `<p class="note">Cada caso muestra su última ejecución con giro.</p>`;

  const bad = results.filter((r) => r.status === "nok");
  const fell = results.filter((r) => r.status === "fallo");
  const rev = results.filter((r) => r.status === "revisar");
  const glance = [
    bad.length ? `<li class="ko"><span class="ico">✖</span><span><b>${bad.length} NOK:</b> ${bad.map((r) => link(r.id)).join(" ")}. La columna «Qué pasó» de la tabla dice por qué.</span></li>` : "",
    fell.length ? `<li class="ko"><span class="ico">✖</span><span><b>${fell.length} no terminaron:</b> ${fell.map((r) => link(r.id)).join(" ")}.</span></li>` : "",
    rev.length ? `<li class="warn"><span class="ico">!</span><span><b>${rev.length} OK por revisar:</b> ${rev.map((r) => link(r.id)).join(" ")}. Cumplen lo verificable; falta confirmar un punto.</span></li>` : "",
    ...manualFindings.map((t) => `<li class="ko"><span class="ico">✖</span><span>${t}</span></li>`),
    ...pending.map((t) => `<li class="warn"><span class="ico">!</span><span>${t}</span></li>`),
  ].join("");

  const crit = `<ul class="find"><li><b>Criterios:</b> PRUEBAS.md y las reglas de cálculo del desarrollador (RULE_CHANGES, R1–R15). Tolerancias: reparto ±1 CLP a revisar; tarifa en CLP hasta 1 u 11 CLP; tarifa 0 con monto en CLP hasta 10 CLP menos; excedente en CLP validado por el cierre del giro.</li><li><b>V6 (voucher contable), V8 (BD Giros) y V9 (Datadog)</b> no se pueden comprobar desde la aplicación: salen como MANUAL.${manual.length ? " En los giros de Connect, V6 y V8 vienen del análisis de vouchers (vouchers-analisis.html); V1–V5, V7 y V9 no aplican porque no hay llamadas de la aplicación." : ""}</li>${exemptN ? `<li><b>Preexistente, fuera de alcance:</b> en ${exemptN} de ${dteN} boletas la línea «Gasto exento Envío Giro USD» va como <i>no facturable</i> (IndExe=2) y MntExe queda en 0. Es anterior a AGR-13030 y es decisión de negocio; no se cuenta como falla.</li>` : ""}</ul>`;

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Evidencia AGR-13030</title><style>${css}</style></head><body>
<header class="top"><div class="wrap"><h1>Evidencia AGR-13030 · cotizador y cadena de montos</h1>
<p>Ambiente staging · generado ${esc(new Date().toLocaleString("es-CL"))} · ${results.length} giros: ${auto.length} automatizados${manual.length ? ` + ${manual.length} hechos a mano con Connect (${esc(manual.map((r) => r.id).join(", "))})` : ""}</p>
<div class="kpis"><div><b>${results.length}</b><span>giros ejecutados</span></div><div class="k-ok"><b>${count("ok")}</b><span>OK</span></div><div class="k-warn"><b>${count("revisar")}</b><span>OK · por revisar</span></div><div class="k-ko"><b>${count("nok")}</b><span>NOK</span></div><div class="k-ko"><b>${count("fallo")}</b><span>no terminaron</span></div></div>
</div></header>
<main class="wrap">
${glance ? `<section class="panel"><h2>Qué hay que mirar</h2><ul class="glance">${glance}</ul><details class="more"><summary>Criterios, límites y ejecución usada de cada caso</summary>${crit}${pinsHtml}</details></section>` : `<section class="panel"><h2>Criterios y ejecución usada</h2>${crit}${pinsHtml}</section>`}
<section class="panel"><h2>Resumen de casos</h2>
<div class="toolbar"><div class="filters" id="filters"><button data-f="all" class="on">Todos (${results.length})</button><button data-f="ok">OK (${count("ok")})</button><button data-f="revisar">Por revisar (${count("revisar")})</button><button data-f="nok">NOK (${count("nok")})</button><button data-f="fallo">No terminaron (${count("fallo")})</button>${manual.length ? `<button data-f="connect">Connect, a mano (${manual.length})</button>` : ""}</div><input id="q" type="search" placeholder="Buscar caso, agente, giro…" aria-label="Buscar"><span class="btns"><button id="openAll">Abrir todos</button><button id="closeAll">Cerrar todos</button></span></div>
<div class="scroll"><table class="matrix" id="matrix"><thead><tr><th>Caso</th><th>Escenario</th><th>Monto y recaudación</th><th>Giro</th><th class="c">Resultado</th><th>V1 – V9</th><th>Qué pasó</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="note">V1–V9: verde = OK · rojo = NOK · amarillo = por revisar · gris = MANUAL (no verificable desde la aplicación) · punteado = sin datos. <b>Recaudación</b>: opción usada, tomada del confirm (REGISTER = «Registrar giro», cobro en USD · EXCHANGE = «Vender y Registrar Giro», cobro en CLP); con * es la planificada porque no hubo confirm. Haz clic en el código para ir al detalle.</p></section>
<section class="cases"><h2>Detalle por caso</h2>${results.map((r) => r.html).join("\n")}</section>
${pendingIds.length && !onlyRuns ? `<section class="panel"><h2>Definidos sin ejecutar</h2><p>${pendingIds.map(esc).join(" · ")}</p></section>` : ""}
<section class="panel"><h2>Casos del Excel no automatizados</h2><div class="scroll"><table class="mini"><thead><tr><th>Casos</th><th>Escenario</th><th>Motivo</th></tr></thead><tbody>${notAutoHtml}</tbody></table></div></section>
</main>
<script>
(function(){
  var cur='all', rows=[].slice.call(document.querySelectorAll('#matrix tbody tr')), q=document.getElementById('q');
  function apply(){var t=q.value.toLowerCase();rows.forEach(function(r){var okF=cur==='all'||r.dataset.status===cur||(cur==='connect'&&r.dataset.group==='connect');var ok=okF&&r.dataset.text.indexOf(t)>-1;r.hidden=!ok;var c=document.getElementById(r.dataset.id);if(c)c.hidden=!ok;});}
  document.getElementById('filters').addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;cur=b.dataset.f;[].slice.call(this.children).forEach(function(x){x.classList.toggle('on',x===b);});apply();});
  q.addEventListener('input',apply);
  function setAll(v){[].slice.call(document.querySelectorAll('details.card')).forEach(function(d){if(!d.hidden)d.open=v;});}
  document.getElementById('openAll').onclick=function(){setAll(true)};document.getElementById('closeAll').onclick=function(){setAll(false)};
  function fromHash(){var id=location.hash.slice(1);var el=id&&document.getElementById(id);if(el&&el.tagName==='DETAILS'){el.hidden=false;el.open=true;el.scrollIntoView();}}
  window.addEventListener('hashchange',fromHash);fromHash();
})();
</script></body></html>`;
}
