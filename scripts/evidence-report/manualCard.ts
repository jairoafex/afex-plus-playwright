/**
 * Tarjeta de un giro hecho a mano con la sucursal Connect, para que entre en la ejecución global del reporte
 * (matriz, totales y detalle por caso) igual que los giros automatizados.
 * El resultado lo deja el análisis de vouchers (npm run report:vouchers) en evidence/manual/giros-connect-resultado.json.
 */
import * as path from "path";
import { paths } from "../../utils/config/env";
import { esc, money, num } from "./format";
import type { ManualResult } from "./manual";
import { img, joinReasons, pill, type CaseResult } from "./render";

const verdictOk = (v: string): boolean | null => (v === "OK" ? true : v === "NOK" ? false : null);
const STATUS: Record<string, CaseResult["status"]> = { OK: "ok", REVISAR: "revisar", NOK: "nok" };
const LABEL: Record<CaseResult["status"], string> = { ok: "OK", revisar: "OK · por revisar", nok: "NOK", fallo: "No terminó" };

export function renderManualCase(m: ManualResult): CaseResult {
  const c = m.caso;
  const pass = m.checks.filter((x) => x.verdict === "OK").length;
  const fail = m.checks.filter((x) => x.verdict === "NOK").length;
  const review = m.checks.filter((x) => x.verdict === "REVISAR").length;
  const worst = [m.giroStatus, m.voucherStatus].includes("NOK") ? "NOK" : [m.giroStatus, m.voucherStatus].includes("REVISAR") ? "REVISAR" : "OK";
  const status = STATUS[worst] ?? "ok";
  const tone = fail > 0 ? "ko" : review > 0 ? "warn" : "ok";
  const pay = (m.pantalla.medioPago ?? "Webpay").replace(/\s*\(.*\)\s*$/, "");
  const who = `${m.pais} · ${m.agente} · ${pay}`;
  const amount = `Envía ${num(m.pantalla.ingresado)} CLP${m.pantalla.tarifaIncluida ? " · tarifa incluida" : ""}${m.promocode ? ` · ${m.promocode}` : ""}`;
  const reason = joinReasons([...m.hallazgosBd, ...m.hallazgosVoucher]);

  const li = (icon: string, cls: string, body: string) => `<li class="${cls}"><span class="ico">${icon}</span><span>${body}</span></li>`;
  const groups = [...new Set(m.checks.map((x) => x.group))];
  const okGroups = groups.filter((g) => m.checks.filter((x) => x.group === g).every((x) => x.verdict === "OK"));
  const okOf = (prefix: string): boolean => m.checks.filter((x) => x.name.startsWith(prefix)).every((x) => x.verdict === "OK") && m.checks.some((x) => x.name.startsWith(prefix));
  const screenOk = ["El monto a recibir de la pantalla", "El envío en pesos del Detalle", "La tarifa en pesos del Detalle", "La comisión del medio de pago", "Total a recaudar (R3)"].every(okOf);
  const girosOk = okOf("Los montos de BD Giros");
  const summaryItems = [
    li("✔", "ok", `Giro <b>${esc(m.codigo)}</b> creado desde la app de Connect y pagado con ${esc(pay)}.`),
    screenOk ? li("✔", "ok", "La pantalla coincide con lo que guardó ACW (monto a recibir, envío, tarifa y cargo) y el total a recaudar cumple R3.") : "",
    girosOk ? li("✔", "ok", "BD Giros (API.GiroMontos) guarda los mismos montos que ACW.") : "",
    okGroups.length ? li("✔", "ok", `Cuadran en todos sus controles: ${okGroups.map(esc).join(" · ")}.`) : "",
    ...m.checks.filter((x) => x.verdict === "NOK").map((x) => li("✖", "ko", `<b>${esc(x.short ?? x.name)}</b>`)),
    ...m.checks.filter((x) => x.verdict === "REVISAR").map((x) => li("!", "warn", `<b>${esc(x.short ?? x.name)}</b>`)),
  ].join("");
  const title = status === "nok" ? "NOK: hay diferencias que corregir" : status === "revisar" ? "OK en lo verificable · hay puntos por revisar" : "OK: todo se ve bien";

  const params: [string, string][] = [
    ["Operación", c.descripcion ?? `${m.pais} · ${m.agente}`],
    ["Monto ingresado", `Envía ${num(m.pantalla.ingresado)} CLP`],
    ["Incluir tarifa", m.pantalla.tarifaIncluida ? "Sí (descontando comisión de envío)" : "No"],
    ["Promocode", m.promocode ?? "Ninguno"],
    ["Agente", m.agente],
    ["Beneficiario", c.beneficiario ?? "—"],
    ["Medio de pago", pay],
  ];
  const facts: [string, string][] = [
    ["Código de giro · negocio", `${m.codigo} · ${m.negocio}`],
    ["Estado en pantalla", c.estadoPantalla ?? "—"],
    ["Giro (USD) · tarifa (USD)", m.acw ? `${num(m.acw.giroUsd)} · ${num(m.acw.tarifaUsd)}` : "—"],
    ["Tipo de cambio de venta", m.acw ? num(m.acw.tc) : "—"],
    ["Total pagado según la pantalla", money(m.pantalla.totalPagado, "CLP")],
    ["Total recaudado en ACW", m.acw ? money(m.acw.totalRecaudado, "CLP") : "—"],
    ["Voucher generado por", m.generador ?? "—"],
  ];

  const stages = (c.capturas ?? [])
    .map((cap) => {
      const src = img(path.join(paths.runEvidence, "manual", cap.archivo));
      return src ? `<figure class="stage"><figcaption>${esc(cap.titulo)}</figcaption><img loading="lazy" src="${src}" alt="${esc(cap.titulo)}" onclick="this.classList.toggle('zoom')"></figure>` : "";
    })
    .join("");

  let group = "";
  const checksBody = m.checks
    .map((x) => {
      const head = x.group !== group ? `<tr class="grp"><th colspan="4">${esc(x.group)}</th></tr>` : "";
      group = x.group;
      return `${head}<tr class="${x.verdict === "NOK" ? "bad" : x.verdict === "REVISAR" ? "rev" : ""}"><td>${esc(x.name)}${x.note ? `<div class="note">${esc(x.note)}</div>` : ""}</td><td class="n">${esc(x.expected)}</td><td class="n">${esc(x.actual)}</td><td class="c">${pill(verdictOk(x.verdict))}</td></tr>`;
    })
    .join("");

  const html = `<details class="card" id="${esc(m.id)}" data-status="${status}" data-group="connect"><summary class="card-head"><div><span class="cid">${esc(m.id)}</span><h2>${esc(m.nombre)}</h2></div><div class="badges"><span class="pill na">Giro manual</span><span class="pill ok">Giro creado</span><span class="pill ${tone}">${pass} pasan · ${fail} fallan · ${review} por revisar</span></div></summary><div class="card-body">
  <p class="esperado"><b>Giro manual</b> · Hecho a mano con la sucursal Connect (App Afex) y pagado con ${esc(pay)}. No hay llamadas de la aplicación: la evidencia son las capturas del usuario, lo que dejó ACW y el voucher.</p>
  <p class="giro">Código de giro <b>${esc(m.codigo)}</b></p>
  <div class="summary ${tone}"><h3>Resumen · ${esc(title)}</h3><ul>${summaryItems}</ul></div>
  <div class="two"><div><h3>Parámetros</h3><dl>${params.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div><div><h3>Datos del giro</h3><dl>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div></div>
  ${m.nota ? `<details class="more"><summary>Cómo cuadran los montos (R3 y R5)</summary><p>${esc(m.nota)}</p></details>` : ""}
  ${stages ? `<h3>Evidencia: capturas del usuario</h3><div class="stages">${stages}</div>` : ""}
  <h3>Validación de montos y voucher</h3>
  <p class="sub">Pantalla frente a lo que guardó ACW (<span class="mono">Negocio.vGiroMontos</span>, <span class="mono">Negocio.giro</span>) y BD Giros, y el voucher contable. El voucher completo está en <a href="vouchers-analisis.html#${esc(m.id)}">vouchers-analisis.html</a>.</p>
  <div class="scroll"><table class="checks"><colgroup><col><col class="w"><col class="w"><col class="r"></colgroup><thead><tr><th>Control</th><th class="n">Esperado</th><th class="n">Obtenido</th><th class="c">Resultado</th></tr></thead><tbody>${checksBody}</tbody></table></div>
</div></details>`;

  return {
    id: m.id,
    pruebasId: "Giro manual",
    name: m.nombre,
    who,
    amount,
    giro: m.codigo,
    run: `Capturas del usuario, ${c.fecha ?? "2026-12-01"}`,
    status,
    label: LABEL[status],
    vs: [
      { id: "V6", status: m.voucherStatus },
      { id: "V8", status: m.v8Status },
    ],
    pass,
    fail,
    review,
    html,
    error: "",
    collect: `${pay} (Connect)`,
    reason,
    manual: true,
  };
}
