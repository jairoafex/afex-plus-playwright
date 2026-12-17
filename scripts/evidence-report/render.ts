/** HTML de cada caso (tarjeta) y de los casos que no llegaron a crear el giro. */
import { serviceState } from "./serviceState";
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";
import { SCENARIOS } from "../../tests/data/quote-scenarios";
import type { QuoteScenario } from "../../tests/types/scenario.types";
import { STAGE_TITLES, esc, num, money, apiPath } from "./format";
import type { Json, Call, Snap } from "./types";
import type { CollectAttempt, ScenarioRecord } from "../../tests/types/evidence.types";
import { analyze } from "./analysis";
import { parseWire, verifyVs } from "./verification";
import { acwCardCharge } from "./bdCsv";
import { loadScreenVouchers, screenImage } from "./voucherScreen";

export const img = (file: string) => (fs.existsSync(file) ? `data:image/${/\.jpe?g$/i.test(file) ? "jpeg" : "png"};base64,${fs.readFileSync(file).toString("base64")}` : "");

export const pill = (ok: boolean | null) => `<span class="pill ${ok === true ? "ok" : ok === false ? "ko" : "warn"}">${ok === true ? "PASA" : ok === false ? "FALLA" : "REVISAR"}</span>`;

export interface CaseResult {
  id: string; pruebasId: string; name: string; who: string; amount: string; giro: string; run: string;
  status: "ok" | "revisar" | "nok" | "fallo"; label: string;
  vs: { id: string; status: string }[]; pass: number; fail: number; review: number; html: string; error: string; exemptAsNF?: boolean; hasDte?: boolean; collect?: string;
  /** Qué pasó, en una o dos frases, para la tabla de casos (vacío si todo está OK). */
  reason?: string;
  /** Giro hecho a mano con Connect (sin llamadas de la aplicación). */
  manual?: boolean;
}

/** Recorta un texto largo para una celda de tabla; el detalle completo está en la tarjeta del caso. */
export const clip = (t: string, n = 150): string => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/** Une los motivos de un caso: los dos primeros, recortados, y cuántos más hay. */
export function joinReasons(list: string[]): string {
  const uniq = [...new Set(list.map((x) => x.trim()).filter(Boolean))];
  return `${uniq.slice(0, 2).map((x) => clip(x)).join(" · ")}${uniq.length > 2 ? ` · (+${uniq.length - 2} más)` : ""}`;
}

/** Tarjeta simple para un flujo que no llegó a crear el giro: parámetros, motivo y capturas hasta donde llegó. */
export function renderFailedCard(dir: string, sc: ScenarioRecord, s: QuoteScenario, snaps: Snap[]): string {
  const stages = snaps.map((sn) => { const src = img(path.join(dir, sn.screenshot)); return `<figure class="stage"><figcaption>${esc(STAGE_TITLES[sn.stage] ?? sn.stage)}<span>${esc(sn.at.slice(11, 19))} UTC</span></figcaption>${src ? `<img loading="lazy" src="${src}" alt="${esc(sn.stage)}" onclick="this.classList.toggle('zoom')">` : ""}</figure>`; }).join("");
  return `<p class="esperado"><b>${esc(s.pruebasId ?? "")}</b> · ${esc(s.esperado ?? "")}</p><div class="summary ko"><h3>Resumen · Falló antes de crear el giro</h3><ul><li class="ko"><span class="ico">✖</span><span>${esc(sc.error || "El flujo terminó sin crear el giro.")}</span></li></ul></div><h3>Capturas hasta donde llegó</h3><div class="stages">${stages}</div>`;
}

/**
 * ¿El giro del caso existe en Negocio.giro (ACW)? Se lee de las consultas a la BD que deja QA en evidence/manual/bd
 * (giros.csv y giros-extra.csv): sin giro, la consulta devuelve la fila con todo NULL. null = sin dato.
 */
function giroInBd(caseId: string): boolean | null {
  const dir = path.join(paths.runEvidence, "manual", "bd");
  for (const file of ["giros.csv", "giros-extra.csv", "giros-extras.csv"]) {
    const f = path.join(dir, file);
    if (!fs.existsSync(f)) continue;
    const [head = "", ...body] = fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
    const idx = head.split(";").indexOf("IdGiro");
    const row = body.find((l) => l.startsWith(`${caseId};`));
    if (row && idx >= 0) return !["", "NULL"].includes(row.split(";")[idx] ?? "");
  }
  return null;
}

export function renderScenario(dir: string): CaseResult {
  const sc = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8")) as ScenarioRecord;
  const calls: Call[] = JSON.parse(fs.readFileSync(path.join(dir, "calls.json"), "utf8"));
  const snaps: Snap[] = JSON.parse(fs.readFileSync(path.join(dir, "ui.json"), "utf8"));
  const s = { ...SCENARIOS[sc.scenario.id], ...sc.scenario } as QuoteScenario;
  const giro: string = sc.giroCode || sc.createdGiro || "";
  if (!giro) {
    const who0 = `${s.country} · ${s.agentCode} ${s.agentName}${s.method ? " · " + s.method : ""}`;
    const amount0 = `${s.amountType === "Enviar" ? "Envía" : "Recibe"} ${s.amount} ${s.amountCurrency}${s.includeFee ? " · tarifa incluida" : ""}${s.promocode ? " · " + s.promocode : ""}`;
    const html0 = `<details class="card" id="${esc(s.id)}" data-status="fallo"><summary class="card-head"><div><span class="cid">${esc(s.id)}</span><h2>${esc(s.name)}</h2></div><div class="badges"><span class="pill ko">Sin giro</span></div></summary><div class="card-body">${renderFailedCard(dir, sc, s, snaps)}</div></details>`;
    return { id: s.id, pruebasId: s.pruebasId ?? "", name: s.name, who: who0, amount: amount0, giro: "", run: String(sc.runId ?? ""), status: "fallo", label: "No terminó", vs: [], pass: 0, fail: 0, review: 0, html: html0, error: sc.error ?? "", reason: joinReasons([sc.error || "El flujo terminó sin crear el giro."]) };
  }
  const complete = !!sc.giroCode;
  const attempts: CollectAttempt[] = sc.attempts ?? [];
  const a = analyze(s, giro, calls, snaps);
  // Opción de recaudación usada: sale del request del confirm (REGISTER / EXCHANGE); si no hubo confirm, de lo planificado
  const confirmAny = calls.filter((c) => /\/proxy-remittance-v1\/confirm$/.test(apiPath(c.url))).pop();
  const actUsed: string | undefined = (confirmAny?.requestBody as Json)?.confirmAction ?? undefined;
  const collectLabels: Record<string, string> = { REGISTER: "Registrar giro (cobro en USD)", EXCHANGE: "Vender y Registrar Giro (cobro en CLP)" };
  const collectText = sc.collectOption?.parts ? "Efectivo mixto USD + CLP (Vender y Registrar Giro)" : actUsed ? collectLabels[actUsed] ?? actUsed : s.collectAction ? `${collectLabels[s.collectAction]} (planificada)` : "—";
  const collectShort = actUsed ? (actUsed === "REGISTER" ? "Registrar giro" : actUsed === "EXCHANGE" ? "Vender y Registrar" : actUsed) : s.collectAction === "REGISTER" ? "Registrar giro*" : s.collectAction === "EXCHANGE" ? "Vender y Registrar*" : "—";
  const printedFile = path.join(paths.runEvidence, "manual", s.id, "comprobante-impreso.json");
  const printed: Json = fs.existsSync(printedFile) ? JSON.parse(fs.readFileSync(printedFile, "utf8")) : null;
  // Comprobante de Envío impreso aportado por QA (monto, cargo, total y monto a recibir); solo cuenta si es del mismo giro
  const sendReceiptFile = path.join(path.dirname(path.dirname(dir)), "manual", s.id, "comprobante-envio.json");
  const sendReceiptRaw: Json = fs.existsSync(sendReceiptFile) ? JSON.parse(fs.readFileSync(sendReceiptFile, "utf8")) : null;
  const sendReceipt: Json = sendReceiptRaw?.codigo === giro ? sendReceiptRaw : null;
  // Transferencia bancaria: si el servicio ya muestra el giro recaudado en ACW, vale más que un export de BD de un giro anterior
  const svc = serviceState(dir);
  const ver = verifyVs(giro, calls, snaps, printed, sendReceipt, parseWire(sc.observations), svc?.collected ? true : giroInBd(s.id), acwCardCharge(s.id));
  const v5 = ver.vs.find((v) => v.id === "V5");
  if (svc?.collected && v5 && v5.items.some((i) => i.text.startsWith("El giro existe en ACW"))) {
    v5.note = `Según el servicio de remesas (revisión del ${svc.at.slice(0, 16).replace("T", " ")} UTC): estado ${svc.state} y recaudado en ACW. La boleta, el comprobante, el negocio y el voucher no se leyeron: faltan los datos de ACW de este giro (consultas Q1–Q4 de .context/sql-reference.md).`;
  }
  const confirmFail = calls.filter((c) => /\/proxy-remittance-v1\/confirm$/.test(apiPath(c.url)) && c.status !== 200).pop();
  const confirmFailTxt = confirmFail
    ? `HTTP ${confirmFail.status}: ${typeof confirmFail.responseBody === "string" ? confirmFail.responseBody : ((confirmFail.responseBody as Json)?.details?.error ?? (confirmFail.responseBody as Json)?.message ?? JSON.stringify(confirmFail.responseBody))}`
    : "";
  const detCall = calls.filter((c) => c.method === "GET" && /\/remittance\/[^/]+\/detail$/.test(apiPath(c.url))).pop();
  const attendant = (detCall?.responseBody as Json)?.data?.data?.orderDetails?.attendant;
  const fi = a.facts.findIndex(([k]) => k === "Forma de recaudación");
  if (fi >= 0) a.facts[fi] = ["Opción de recaudación usada", `${collectText}${(confirmAny?.requestBody as Json)?.collectForm ? " · forma " + (confirmAny?.requestBody as Json).collectForm : ""}`];
  a.facts.push(
    ["Fecha de ejecución", String(sc.runId ?? "—").replace("T", " ").replace(/-(\d\d)-(\d\d)-(\d\d)$/, ":$1:$2:$3")],
    ["Tester (atendedor en la aplicación)", attendant ?? "—"],
    ["Folio de boleta (DTE)", ver.dte?.folio ?? "—"],
    ["Cargo del medio de pago", s.method === "Efectivo" ? "0 (efectivo)" : "—"],
    ["Total cobrado", ver.paid]
  );
  // Intentos de recaudación: todo lo que no sea «éxito al primer intento» se marca para revisar
  if (attempts.length > 1) a.checks.push({ group: "Intentos de recaudación", name: `La recaudación requirió ${attempts.length} intentos`, expected: "1 intento", actual: `${attempts.length} intentos`, ok: null, note: "Ver el detalle de cada intento más abajo." });
  for (const t of attempts.filter((x) => x.outcome !== "ok")) {
    a.checks.push({ group: "Intentos de recaudación", name: `Intento ${t.attempt}: ${t.failureKind}`, expected: "Recaudación exitosa", actual: t.uiMessage || "sin respuesta en pantalla", ok: null, note: t.decision });
  }
  if (!complete) a.checks.push({ group: "Intentos de recaudación", name: "El flujo no llegó al detalle del giro", expected: "Detalle del giro", actual: "Flujo incompleto", ok: false, note: "El giro se creó, pero la prueba terminó antes de la etapa 6." });
  const pass = a.checks.filter((c) => c.ok === true).length;
  const fail = a.checks.filter((c) => c.ok === false).length;
  const review = a.checks.filter((c) => c.ok === null).length;
  const created = !!giro;

  const params: [string, string][] = [
    ["País / ciudad", `${s.country}${s.city ? " · " + s.city : ""}`],
    ["Método de entrega", s.method],
    ["Monto", `${s.amountType === "Enviar" ? "Enviar" : "Recibir"} ${s.amount} ${s.amountCurrency}`],
    ["Incluir tarifa", s.includeFee ? "Sí" : "No"],
    ["Promocode", s.promocode ?? "Ninguno"],
    ["Agente", `${s.agentCode} · ${s.agentName}`],
    ["Beneficiario", `${sc.beneficiary?.name ?? "—"} ${sc.beneficiary?.surname ?? ""} (nuevo)`],
  ];

  // Resumen
  const groups = [...new Set(a.checks.map((c) => c.group))];
  const okGroups = groups.filter((g) => a.checks.filter((c) => c.group === g).every((c) => c.ok === true));
  const failed = a.checks.filter((c) => c.ok === false);
  const toReview = a.checks.filter((c) => c.ok === null);
  const vOk = ver.vs.filter((v) => v.status === "OK");
  const vNok = ver.vs.filter((v) => v.status === "NOK");
  const vManual = ver.vs.filter((v) => v.status === "MANUAL");
  const vRev = ver.vs.filter((v) => v.status === "REVISAR");
  const vNoData = ver.vs.filter((v) => v.status === "SIN_DATOS");
  const tone = fail > 0 || vNok.length > 0 || vNoData.length > 0 ? "ko" : review > 0 || vManual.length > 0 || vRev.length > 0 ? "warn" : "ok";
  const title =
    tone === "ko"
      ? "NOK: hay diferencias que corregir"
      : tone === "warn"
        ? `OK en lo verificable (${vOk.map((v) => v.id).join(", ")})${vRev.length ? ` · por revisar: ${vRev.map((v) => v.id).join(", ")}` : ""} · pendiente de verificación manual: ${vManual.map((v) => v.id).join(", ")}`
        : "OK: todo se ve bien";
  const li = (icon: string, cls: string, body: string) => `<li class="${cls}"><span class="ico">${icon}</span><span>${body}</span></li>`;
  const summaryItems = [
    created ? li("✔", "ok", `Giro <b>${esc(giro)}</b> creado${complete ? " y confirmado" : ""}.`) : li("✖", "ko", "El giro no se creó."),
    vOk.length ? li("✔", "ok", `Verificaciones de PRUEBAS.md automatizadas y OK: ${vOk.map((v) => v.id).join(", ")}.`) : "",
    confirmFailTxt && !complete ? li("✖", "ko", `<b>La recaudación fue rechazada por el confirm</b> (${esc(confirmFailTxt)}). El giro ${esc(giro)} quedó creado y sin recaudar.`) : "",
    ...vNok.map((v) => li("✖", "ko", `<b>${esc(v.id)} NOK</b>: ${esc(v.items.filter((i) => i.ok === false).map((i) => i.text).join(" · "))}`)),
    ...vRev.map((v) => li("!", "warn", `<b>${esc(v.id)} REVISAR</b>: ${esc(v.items.filter((i) => i.ok === null).map((i) => i.text).join(" · "))}`)),
    vNoData.length ? li("!", "warn", `Sin datos (el confirm no respondió OK): ${vNoData.map((v) => v.id).join(", ")}.`) : "",
    vManual.length ? li("!", "warn", `Sin verificar (requieren acceso fuera de la aplicación): ${vManual.map((v) => v.id).join(", ")}.`) : "",
    okGroups.length ? li("✔", "ok", `Cuadran en todos sus controles: ${okGroups.map(esc).join(" · ")}.`) : "",
    ...failed.map((c) => li("✖", "ko", `<b>${esc(c.name)}</b>: esperado ${esc(c.expected)}, obtenido ${esc(c.actual)}.${c.note ? ` ${esc(c.note)}` : ""}`)),
    ...toReview.map((c) => li("!", "warn", `<b>${esc(c.name)}</b>: esperado ${esc(c.expected)}, obtenido ${esc(c.actual)}. ${esc(c.note ?? "")}`)),
  ].join("");

  const checksHtml = groups
    .map((g) => {
      const rows = a.checks
        .filter((c) => c.group === g)
        .map(
          (c) => `<tr class="${c.ok === false ? "bad" : c.ok === null ? "rev" : ""}"><td>${esc(c.name)}${c.note ? `<div class="note">${esc(c.note)}</div>` : ""}</td><td class="n">${esc(c.expected)}</td><td class="n">${esc(c.actual)}</td><td class="c">${pill(c.ok)}</td></tr>`
        )
        .join("");
      return `<tbody><tr class="grp"><th colspan="4">${esc(g)}</th></tr>${rows}</tbody>`;
    })
    .join("");

  const quoteHtml = `<p class="sub">${esc(a.quoteInfo)}</p><div class="scroll"><table class="quote"><thead><tr><th>Origen</th><th>Agente</th><th>Forma de pago</th><th class="n">Tarifa</th><th class="n">Monto a recaudar</th><th class="n">Monto a recibir</th></tr></thead><tbody>${a.quoteTable
    .map((r) => `<tr><td>${esc(r.origin)}</td><td>${esc(r.agent)}</td><td>${esc(r.method)}</td><td class="n">${esc(r.fee)}</td><td class="n">${esc(r.total)}</td><td class="n">${esc(r.receive)}</td></tr>`)
    .join("")}</tbody></table></div>`;

  const cur = a.feesCur;
  const feesHtml = `<p class="sub">Valores de <span class="mono">fees</span> de la cotización utilizada, comparados con lo que quedó registrado al crear el giro, en el detalle y en el modal de recaudación.</p><div class="scroll"><table class="fees"><thead><tr><th>Concepto</th><th class="n">Cotización</th><th class="n">Giro creado</th><th class="n">Detalle</th><th class="n">Modal</th><th class="n">CLP creado</th><th class="n">CLP detalle</th><th class="c">Resultado</th></tr></thead><tbody>${a.feesTable
    .map(
      (r) =>
        `<tr><td>${esc(r.label)}<div class="note mono">${esc(r.field)}</div></td><td class="n">${esc(money(r.quote, cur))}</td><td class="n">${esc(money(r.created, cur))}</td><td class="n">${esc(money(r.detail, cur))}</td><td class="n">${esc(r.modalTxt ?? "—")}</td><td class="n">${esc(money(r.clpCreated, "CLP"))}</td><td class="n">${esc(money(r.clpDetail, "CLP"))}</td><td class="c">${r.ok === null ? '<span class="pill na">—</span>' : pill(r.ok)}</td></tr>`
    )
    .join("")}</tbody></table></div>`;

  const pillV = (st: string) => `<span class="pill ${st === "OK" ? "ok" : st === "NOK" ? "ko" : st === "REVISAR" ? "warn" : "na"}">${st === "SIN_DATOS" ? "SIN DATOS" : st}</span>`;
  const vHtml = `<p class="sub">Verificaciones comunes de PRUEBAS.md §2. «MANUAL» significa que no se puede comprobar desde la aplicación y debe revisarse a mano.</p><div class="scroll"><table class="vt"><thead><tr><th>V</th><th>Verificación</th><th class="c">Resultado</th><th>Qué se comparó</th></tr></thead><tbody>${ver.vs
    .map(
      (v) =>
        `<tr class="${v.status === "NOK" ? "bad" : v.status === "REVISAR" ? "rev" : ""}"><td><b>${esc(v.id)}</b></td><td>${esc(v.title)}</td><td class="c">${pillV(v.status)}</td><td>${v.items.length ? `<ul class="vl">${v.items.map((i) => `<li class="${i.ok === true ? "ok" : i.ok === false ? "ko" : "warn"}"><span class="ico">${i.ok === true ? "✔" : i.ok === false ? "✖" : "!"}</span><span>${esc(i.text)}</span></li>`).join("")}</ul>` : ""}${v.note ? `<div class="note">${esc(v.note)}</div>` : ""}</td></tr>`
    )
    .join("")}</tbody></table></div>`;

  const r = ver.receipt;
  const d = ver.dte;
  const receiptHtml =
    r || d
      ? `<p class="sub">Tomados de la respuesta del confirm (plantilla de impresión y XML del DTE). No se consultó el SII.</p><div class="two">
    <div><h4>Comprobante (plantilla de impresión)</h4>${r ? `<div class="scroll"><table class="mini"><thead><tr><th class="n">Cant.</th><th class="n">Precio</th><th>Descripción</th><th class="n">Total</th></tr></thead><tbody>${r.lines.map((l) => `<tr><td class="n">${esc(num(l.qty ?? NaN))}</td><td class="n">${esc(num(l.price ?? NaN))}</td><td>${esc(l.desc)}</td><td class="n">${esc(money(l.total, "CLP"))}</td></tr>`).join("")}</tbody></table></div><dl><dt>Monto Total (facturable)</dt><dd>${esc(money(r.montoTotal, "CLP"))}</dd><dt>Monto No Facturable</dt><dd>${esc(money(r.noFacturable, "CLP"))}</dd><dt>Valor Operación</dt><dd>${esc(money(r.valorOperacion, "CLP"))}</dd><dt>IVA de la boleta</dt><dd>${esc(money(r.iva, "CLP"))}</dd><dt>N° de boleta</dt><dd>${esc(r.folio ?? "—")}</dd><dt>N° de negocio</dt><dd>${esc(r.negocio ?? "—")}</dd></dl>` : "<p class=\"note\">Sin datos</p>"}</div>
    <div><h4>DTE (XML)</h4>${d ? `<div class="scroll"><table class="mini"><thead><tr><th>Línea</th><th>Tipo</th><th>Detalle</th><th class="n">Cant.</th><th class="n">Precio</th><th class="n">Monto</th></tr></thead><tbody>${d.lines.map((l) => `<tr><td>${esc(l.n)}</td><td>${esc(l.kind)}</td><td>${esc(l.desc)}</td><td class="n">${esc(num(l.qty ?? NaN))}</td><td class="n">${esc(num(l.price ?? NaN))}</td><td class="n">${esc(money(l.amount, "CLP"))}</td></tr>`).join("")}</tbody></table></div><dl><dt>Monto neto</dt><dd>${esc(money(d.neto, "CLP"))}</dd><dt>Monto exento (MntExe)</dt><dd>${esc(money(d.exento, "CLP"))}</dd><dt>IVA</dt><dd>${esc(money(d.iva, "CLP"))}</dd><dt>Monto total (MntTotal)</dt><dd>${esc(money(d.total, "CLP"))}</dd><dt>Folio</dt><dd>${esc(d.folio ?? "—")}</dd></dl>` : "<p class=\"note\">Sin datos</p>"}</div>
  </div>`
      : "";

  const manualDir = path.join(paths.runEvidence, "manual", s.id);
  const manualImgs = fs.existsSync(manualDir) ? fs.readdirSync(manualDir).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort() : [];
  const manualImgsHtml = manualImgs.length
    ? `<div class="stages">${manualImgs.map((f) => `<figure class="stage"><figcaption>Comprobante impreso aportado por QA<span>${esc(f)}</span></figcaption><img loading="lazy" src="${img(path.join(manualDir, f))}" alt="${esc(f)}" onclick="this.classList.toggle('zoom')"></figure>`).join("")}</div>`
    : "";
  const printedHtml = (() => {
    if (!printed || !r) return "";
    const pAf = (printed.lineas ?? []).find((l: Json) => /Comisi[oó]n afecta/i.test(l.desc));
    const cAf = r.lines.find((l) => /Comisi[oó]n afecta/i.test(l.desc));
    const row = (name: string, conf: number | null | undefined, imp: number | null | undefined) =>
      `<tr class="${conf === imp ? "" : "rev"}"><td>${esc(name)}</td><td class="n">${esc(money(conf ?? null, "CLP"))}</td><td class="n">${esc(money(imp ?? null, "CLP"))}</td><td class="c">${conf === imp ? pill(true) : pill(null)}</td></tr>`;
    return `<h4>Comprobante impreso aportado vs respuesta del confirm</h4><p class="sub">${esc(printed.fuente ?? "")}. Fecha y hora ${esc(printed.fechaHora ?? "—")} · N° de negocio ${esc(printed.negocio ?? "—")}. Esta versión no se captura automáticamente (el front llama al servicio local de impresión, que no responde en el entorno de pruebas).</p><div class="scroll"><table class="mini"><thead><tr><th>Concepto</th><th class="n">Confirm / DTE</th><th class="n">Impreso</th><th class="c">Resultado</th></tr></thead><tbody>${row("Línea «Comisión afecta» (1 × 997)", cAf?.total, pAf?.total)}${row("Monto Total (facturable)", r.montoTotal, printed.montoTotal)}${row("Monto No Facturable", r.noFacturable, printed.noFacturable)}${row("Valor Operación", r.valorOperacion, printed.valorOperacion)}${row("IVA de la boleta", r.iva, printed.iva)}</tbody></table></div><p class="note">El Valor Operación impreso (${esc(money(printed.valorOperacion, "CLP"))}) tampoco coincide con lo recaudado (${esc(money(r.valorOperacion, "CLP"))}).</p>${manualImgsHtml}`;
  })();

  // Voucher contable tal como lo muestra ACW (captura del usuario); la comparación con el export SQL está en vouchers-analisis.html
  const screenVoucher = loadScreenVouchers()[s.id];
  const screenVoucherImg = screenVoucher ? screenImage(screenVoucher.captura) : "";
  const screenVoucherHtml = screenVoucherImg
    ? `<h3>Voucher contable en ACW</h3><p class="sub">Captura de la pantalla de ACW aportada por el usuario. La comparación con el voucher del export SQL está en <a href="vouchers-analisis.html#${esc(s.id)}">vouchers-analisis.html</a>.</p><div class="stages"><figure class="stage"><figcaption>Voucher en ACW<span>${esc(giro)}</span></figcaption><img loading="lazy" src="${screenVoucherImg}" alt="Voucher en ACW" onclick="this.classList.toggle('zoom')"></figure></div>`
    : "";

  const attemptsHtml = attempts.length
    ? `<h3>Intentos de recaudación</h3><p class="sub">Cada intento de «Recaudar»: cuánto tardó, qué respondió el confirm, si el giro quedó recaudado y qué se decidió. Solo se reintenta si el giro no está recaudado y el confirm ya no está en curso.</p><div class="scroll"><table class="attempts"><thead><tr><th>Intento</th><th>Resultado</th><th class="n">Duración</th><th class="n">Confirm</th><th>Falla detectada</th><th class="c">Giro recaudado</th><th>Decisión</th><th>Mensaje de la UI</th><th>Respuesta del confirm</th></tr></thead><tbody>${attempts
        .map(
          (t) =>
            `<tr><td>${esc(t.attempt)}</td><td>${pill(t.outcome === "ok")}</td><td class="n">${esc(t.ms)} ms</td><td class="n">${t.confirmStatus === null ? "sin respuesta" : `${esc(t.confirmStatus)}${typeof t.confirmMs === "number" ? ` · ${esc(t.confirmMs)} ms` : ""}`}</td><td>${esc(t.failureKind || "—")}</td><td class="c">${t.giroCollected === null ? "no se pudo leer" : t.giroCollected ? "Sí" : "No"}</td><td>${esc(t.decision)}</td><td>${esc(t.uiMessage || "—")}</td><td>${esc(t.outcome === "ok" ? "—" : confirmFailTxt || "—")}</td></tr>`
        )
        .join("")}</tbody></table></div>`
    : "";

  const stagesHtml = snaps
    .map((sn) => {
      const src = img(path.join(dir, sn.screenshot));
      return `<figure class="stage"><figcaption>${esc(STAGE_TITLES[sn.stage] ?? sn.stage.replace(/^recaudacion-intento-(\d+)-error$/, "Intento $1 de recaudación: error"))}<span>${esc(sn.at.slice(11, 19))} UTC</span></figcaption>${sn.stage === "formas-recaudacion" ? `<div class="opt">Opción usada: <b>${esc(collectText)}</b></div>` : ""}${src ? `<img loading="lazy" src="${src}" alt="${esc(sn.stage)}" onclick="this.classList.toggle('zoom')">` : ""}</figure>`;
    })
    .join("");

  const keyCalls = calls.filter((c) => /feelookupV2$|remittance\/feelookup$|feelookup\/fields$|remittance\/create$|\/collect$|\/confirm$|\/detail$/.test(apiPath(c.url)));
  const payloadsHtml = keyCalls
    .map(
      (c) => `<details class="payload"><summary><b>${esc(c.method)}</b> <span class="mono">${esc(apiPath(c.url))}</span> <span class="pill ${c.status < 300 ? "ok" : "na"}">${c.status}</span></summary>${c.requestBody ? `<h5>Request</h5><pre>${esc(JSON.stringify(c.requestBody, null, 2))}</pre>` : ""}<h5>Response</h5><pre>${esc(JSON.stringify(c.responseBody, null, 2))}</pre></details>`
    )
    .join("");

  const reason = joinReasons([
    ...(!complete ? [confirmFailTxt ? `La recaudación fue rechazada (${confirmFailTxt})` : "El giro se creó, pero el flujo no llegó al detalle (etapa 6)"] : []),
    ...vNok.map((v) => `${v.id}: ${v.items.filter((i) => i.ok === false).map((i) => i.text).join(" · ")}`),
    ...failed.map((c) => `${c.name}: esperado ${c.expected}, obtenido ${c.actual}`),
    ...vRev.map((v) => `${v.id} por revisar: ${v.items.filter((i) => i.ok === null).map((i) => i.text).join(" · ")}`),
    ...toReview.map((c) => `${c.name}${c.note ? `: ${c.note}` : ""}`),
  ]);
  const resultStatus: CaseResult["status"] = !created || !complete ? "fallo" : fail > 0 || vNok.length > 0 ? "nok" : review > 0 || vRev.length > 0 ? "revisar" : "ok";
  const statusLabel = { ok: "OK", revisar: "OK · por revisar", nok: "NOK", fallo: "No terminó" }[resultStatus];
  const html = `<details class="card" id="${esc(s.id)}" data-status="${resultStatus}">
  <summary class="card-head">
    <div><span class="cid">${esc(s.id)}</span><h2>${esc(s.name)}</h2></div>
    <div class="badges">
      <span class="pill ${created ? "ok" : "ko"}">${created ? "Giro creado" : "Sin giro"}</span>
      <span class="pill ${tone}">${pass} pasan · ${fail} fallan · ${review} por revisar</span>
    </div>
  </summary><div class="card-body">
  ${s.pruebasId ? `<p class="esperado"><b>${esc(s.pruebasId)}</b> · Esperado según PRUEBAS.md: ${esc(s.esperado ?? "—")}</p>` : ""}
  ${created ? `<p class="giro">Código de giro <b>${esc(giro)}</b>${complete ? "" : " · flujo incompleto"}</p>` : ""}
  <div class="summary ${tone}"><h3>Resumen · ${esc(title)}</h3><ul>${summaryItems}</ul></div>
  <div class="two">
    <div><h3>Parámetros</h3><dl>${params.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
    <div><h3>Datos del giro</h3><dl>${a.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
  </div>
  <h3>Cotización elegida</h3>
  ${quoteHtml}
  <h3>Verificaciones V1–V9 (PRUEBAS.md §2)</h3>
  ${vHtml}
  <h3>Evidencia por etapa</h3>
  <div class="stages">${stagesHtml}</div>
  <h3>Comprobante y boleta (DTE)</h3>
  ${receiptHtml}
  ${printedHtml}
  ${screenVoucherHtml}
  <h3>Comisiones de la cotización vs giro</h3>
  ${feesHtml}
  ${attemptsHtml}
  <h3>Validación de montos</h3>
  <div class="scroll"><table class="checks"><colgroup><col><col class="w"><col class="w"><col class="r"></colgroup><thead><tr><th>Control</th><th class="n">Esperado</th><th class="n">Obtenido</th><th class="c">Resultado</th></tr></thead>${checksHtml}</table></div>
  <h3>Detalle de llamadas clave</h3>
  ${payloadsHtml}
</div></details>`;
  const who = `${s.country} · ${s.agentCode} ${s.agentName}${s.method ? " · " + s.method : ""}`;
  const amountTxt = `${s.amountType === "Enviar" ? "Envía" : "Recibe"} ${s.amount} ${s.amountCurrency}${s.includeFee ? " · tarifa incluida" : ""}${s.promocode ? " · " + s.promocode : ""}`;
  return { id: s.id, pruebasId: s.pruebasId ?? "", name: s.name, who, amount: amountTxt, giro, run: String(sc.runId ?? ""), status: resultStatus, label: statusLabel, vs: ver.vs.map((v) => ({ id: v.id, status: v.status })), pass, fail, review, html, error: sc.error ?? "", exemptAsNF: !!ver.dte?.lines.some((l) => /exento/i.test(l.desc) && l.kind !== "Exento"), hasDte: !!ver.dte, collect: collectShort, reason };
}
