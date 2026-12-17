/**
 * Informe de F7 (vouchers de giros con promocode) de las dos rondas: una sola página con cada giro verificado contra las reglas de
 * F7 (`tasks/AGR-13030/F7-QA-ENTREGA.md`) y los datos de BD que aportó QA (`evidence/manual/bd/*.csv`).
 *
 * Uso:  npm run report:f7   →   tasks/AGR-13030-F7-R2/evidence/informe-f7.html (todo el giro) y vouchers-f7.html (las líneas de cada voucher)
 *
 * Qué comprueba por giro: montos persistidos (ACW = BD Giros), cadena de montos, voucher de ACW (cuadre, cuenta corriente de
 * giros = recaudado − captador) y voucher de Giros (cuadre, sucursal = recaudado − captador, línea 3102635 = `vCostoPromocodeGiro`).
 * El estado del test (V1–V9) lo calcula `f7-status.ts` para cada ronda.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { parseRows } from "./bdCsv";
import { esc } from "./format";
import type { ScenarioStatus } from "./f7-status";

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "tasks", "AGR-13030-F7-R2", "evidence", "informe-f7.html");
const OUT_VOUCHERS = path.join(ROOT, "tasks", "AGR-13030-F7-R2", "evidence", "vouchers-f7.html");

type Row = Record<string, string>;
type Verdict = "OK" | "POR REVISAR" | "DIFERENCIA" | "ABIERTO" | "SIN VOUCHER" | "SIN CONSULTA" | "INCOMPLETA";

interface Check {
  name: string;
  ok: boolean | null;
  text: string;
  /** Dato opcional que falta: se muestra, pero no baja el veredicto. */
  info?: boolean;
}

interface GiroReport {
  round: string;
  caso: string;
  code: string;
  flow: string;
  test: string;
  controls: number;
  checks: Check[];
  verdict: Verdict;
  note: string;
}

interface RoundData {
  key: string;
  task: string;
  title: string;
  giros: Map<string, Row>;
  montos: Map<string, Row>;
  gMontos: Map<string, Row>;
  voucher: Map<string, Row[]>;
  gVoucher: Map<string, Row[]>;
  costo: Map<string, Row>;
  caso: Map<string, string>;
  status: Map<string, ScenarioStatus>;
}

const ROUNDS = [
  { key: "R1", task: "AGR-13030-F7", title: "Ronda 1 · antes del cambio del desarrollador (2026-12-16, mañana)" },
  { key: "R2", task: "AGR-13030-F7-R2", title: "Ronda 2 · después del cambio (2026-12-16 tarde y 2026-12-17)" },
];

/** Giros que no cuentan como caso de la suite (y por qué). */
const ORPHANS: Record<string, string> = {
  ZB60083728: "R1 · CP040b: el pagador lo anuló solo 4 minutos después (simulación de error de otro ticket, AGR-12349); sin voucher de envío en ACW.",
  ZB60083738: "R1 · CP009: la tanda se detuvo a pedido y el giro quedó en PRE-GIRO.",
  ZB60083743: "R2 · CP001: el asíncrono se corrió antes de tiempo y no generó voucher; se recreó como ZB60083746.",
  ZB60083744: "R2 · CP040c: el asíncrono se corrió antes de tiempo y no generó voucher; se recreó como ZB60083747.",
  ZB60083770: "R2 · CP038 GetNet, 1.er intento: la terminal rechazó la transacción; el giro sigue en PRE-GIRO.",
  ZB60083773: "R2 · CP038 GetNet, 2.º intento: nadie pagó en la terminal; el giro sigue en PRE-GIRO.",
};

/** Casos cuyo test terminó antes de recaudar y se completaron a mano (el resto de la verificación sale de BD). */
const COMPLETED_BY_HAND: Record<string, string> = {
  ZB60083771: "El test se detuvo antes de recaudar (la pantalla de formas de pago tardó más de 45 s); el giro se recaudó a mano con el framework (Registrar giro, efectivo). Cumplimiento: aprobó el jefe de sucursal.",
};

/** Diferencias ya conocidas y pendientes de una decisión o respuesta del desarrollador (por nombre de control). */
const OPEN: Record<string, { check: string; text: string }[]> = {
  CL06a: [
    { check: "Giros: sucursal = recaudado − captador", text: "En Giros la sucursal queda en 33.000 (el giro) porque el excedente no tiene línea." },
    { check: "Promocode (3102635)", text: "Giro en pesos: le toca la cuenta en pesos del excedente, que está vacía (decisión de Contabilidad)." },
  ],
  "PE-A01": [{ check: "Voucher de Giros", text: "Afex Pay depósito: falta la línea de gastos (4,00 USD / 3.988 CLP); pendiente del desarrollador." }],
};

/** Giros recreados del mismo escenario y con los mismos montos: sus montos de BD se leen del giro original (no se volvieron a consultar). */
const SAME_AS: Record<string, string> = { ZB60083746: "ZB60083743", ZB60083747: "ZB60083744" };

/** Notas fijas por giro. */
const NOTES: Record<string, string> = {
  ZB60083719: "Defecto corregido en la ronda 2 (ZB60083747).",
  ZB60083727: "Pendiente: comprobante de envío impreso (comparar «Monto a recibir» con 55 USD).",
  ZB60083756: "Pendiente: comprobante de envío impreso (comparar «Monto a recibir» con 55 USD).",
};

const MANUAL_FLOWS: Record<string, string> = {
  CN10: "Connect · Perú, BCP, 350.000 CLP, transferencia desde tu banco (sin cargo de medio de pago)",
  CN11: "Connect · Ecuador, Banco Bolivariano, 25.000 CLP, DESCUENTO1, Webpay",
};

const num = (s: string | undefined): number => {
  if (s === undefined || s === "" || s === "NULL") return NaN;
  return Number(s.replace(",", "."));
};
const near = (a: number, b: number, tol: number): boolean => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
const usd = (n: number): string => (Number.isFinite(n) ? n.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USD" : "—");
const clp = (n: number): string => (Number.isFinite(n) ? n.toLocaleString("es-CL", { maximumFractionDigits: 0 }) + " CLP" : "—");

function table(task: string, file: string): Row[] {
  const f = path.join(ROOT, "tasks", task, "evidence", "manual", "bd", file);
  if (!fs.existsSync(f)) return [];
  const rows = parseRows(f);
  const header = rows[0] ?? [];
  return rows
    .slice(1)
    .filter((r) => r.length > 1)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

function groupBy(rows: Row[], key: string, skip: (r: Row) => boolean = () => false): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    const k = r[key] ?? "";
    if (!k || skip(r)) continue;
    out.set(k, [...(out.get(k) ?? []), r]);
  }
  return out;
}

function loadRound(round: { key: string; task: string; title: string }, tmp: string): RoundData {
  const statusFile = path.join(tmp, `${round.key}.json`);
  execFileSync("npx", ["ts-node", "--transpile-only", path.join(__dirname, "f7-status.ts"), statusFile], { cwd: ROOT, env: { ...process.env, TASK: round.task }, stdio: ["ignore", "ignore", "inherit"] });
  const statuses = JSON.parse(fs.readFileSync(statusFile, "utf8")) as ScenarioStatus[];
  const status = new Map<string, ScenarioStatus>();
  for (const s of statuses) if (s.giro && !status.has(s.giro)) status.set(s.giro, s);
  const giros = new Map(table(round.task, "giros.csv").map((r) => [r.CodigoGiroAFEX ?? "", r]));
  const caso = new Map<string, string>();
  for (const r of table(round.task, "giros.csv")) caso.set(r.CodigoGiroAFEX ?? "", r.Caso ?? "");
  for (const s of statuses) if (s.giro && !caso.has(s.giro)) caso.set(s.giro, s.id);
  return {
    ...round,
    giros,
    montos: new Map(table(round.task, "v8-giromontos.csv").map((r) => [r.CodigoGiroAFEX ?? "", r])),
    gMontos: new Map(table(round.task, "giros-montos.csv").filter((r) => r.EnGiroMontos === "1").map((r) => [r.CodigoGiroAFEX ?? "", r])),
    voucher: groupBy(table(round.task, "voucher.csv"), "CodigoGiroAFEX", (r) => r.NumeroLinea === "NULL"),
    gVoucher: groupBy(table(round.task, "giros-voucher.csv"), "codigo_operacion"),
    costo: new Map(table(round.task, "costo-promocode.csv").map((r) => [r.CodigoGiro ?? "", r])),
    caso,
    status,
  };
}

const MONTOS_COMUNES = [
  "MontoGiroUSD", "MontoGiroCLP", "TarifaUSD", "TarifaCLP", "TarifaSugeridaUSD", "TarifaSugeridaCLP", "MontoRecaudacionUSD", "MontoRecaudacionCLP",
  "GastoTransferenciaUSD", "GastoTransferenciaCLP", "ComisionIntermediarioUSD", "ComisionIntermediarioCLP", "ComisionCaptadorUSD", "ComisionCaptadorCLP",
  "ComisionMatrizUSD", "ComisionMatrizCLP", "ComisionAfexUSD", "ComisionAfexCLP", "ExentoDTEUSD", "ExentoDTECLP", "AfectoDTEUSD", "AfectoDTECLP",
  "IvaDTEUSD", "IvaDTECLP", "MontoRecibirUSD", "MontoRecibirCLP", "DiferenciaCambioTasaUSD", "DiferenciaCambioTasaCLP",
];

interface Lines {
  usdDebe: number;
  usdHaber: number;
  clpDebe: number;
  clpHaber: number;
}
const sumLines = (rows: { d: number; h: number; dn: number; hn: number }[]): Lines => ({
  usdDebe: rows.reduce((a, r) => a + (Number.isFinite(r.d) ? r.d : 0), 0),
  usdHaber: rows.reduce((a, r) => a + (Number.isFinite(r.h) ? r.h : 0), 0),
  clpDebe: rows.reduce((a, r) => a + (Number.isFinite(r.dn) ? r.dn : 0), 0),
  clpHaber: rows.reduce((a, r) => a + (Number.isFinite(r.hn) ? r.hn : 0), 0),
});

function analyze(d: RoundData, code: string, manualFlow?: string): GiroReport {
  const caso = d.caso.get(code) ?? "";
  const st = d.status.get(code);
  const src = SAME_AS[code] ?? code;
  const g = d.giros.get(code) ?? d.giros.get(src);
  const m = d.montos.get(code) ?? d.montos.get(src);
  const gm = d.gMontos.get(code) ?? d.gMontos.get(src);
  const checks: Check[] = [];
  const add = (name: string, ok: boolean | null, text: string, info = false): void => void checks.push({ name, ok, text, info });

  const national = g?.IdMonedaMontoGiro === "1";
  const respaldo = m?.EsRespaldo === "1";
  const giroUsd = num(g?.MontoGiro);
  // Recaudado y captador: de los montos persistidos; con respaldo (MoneyGram) de Negocio.giro (giro + tarifa y comisión de sucursal)
  const recUsd = respaldo || !m ? giroUsd + num(g?.MontoTarifaGiro) : num(m.MontoRecaudacionUSD);
  const capUsd = respaldo || !m ? num(g?.MontoComisionSucursalGiro) : num(m.ComisionCaptadorUSD);
  const recClp = m && !respaldo ? num(m.MontoRecaudacionCLP) : NaN;
  const capClp = m && !respaldo ? num(m.ComisionCaptadorCLP) : NaN;

  // 1 · Montos persistidos
  if (!m) add("Montos persistidos (ACW)", null, "Sin consulta de BD para este giro.", true);
  else if (respaldo) add("Montos persistidos (ACW)", null, "Con respaldo (MoneyGram cotiza afuera): sin montos persistidos; esperado, pendiente de confirmar con el desarrollador.");
  else {
    if (src !== code) add("Montos persistidos (ACW)", null, `Leídos de ${src} (mismo escenario y mismos montos; no se volvieron a consultar).`, true);
    const exc = Math.round((giroUsd + num(m.TarifaUSD) - recUsd) * 100) / 100;
    add("Montos persistidos (ACW)", true, `Recaudado ${usd(recUsd)} / ${clp(recClp)}${exc > 0.005 ? `; excedente ${usd(exc)}` : "; sin excedente"}${num(m.CargoMedioPago) > 0 ? `; cargo del medio de pago ${clp(num(m.CargoMedioPago))}` : ""}.`);
    const comp = num(m.ComisionCaptadorUSD) + num(m.ComisionMatrizUSD) + num(m.GastoTransferenciaUSD) + num(m.ComisionIntermediarioUSD);
    if (!national) add("Cadena de montos", near(comp, num(m.TarifaUSD), 0.011), `Captador + matriz + gastos + intermediario = ${usd(comp)}; tarifa ${usd(num(m.TarifaUSD))}.`);
  }

  // 2 · ACW = Giros
  if (m && !respaldo) {
    if (!gm) add("Montos ACW = BD Giros", null, "Sin consulta de montos de BD Giros para este giro (dato opcional).", true);
    else {
      const bad = MONTOS_COMUNES.filter((c) => !near(num(m[c]), num(gm[c]), 1e-9));
      add("Montos ACW = BD Giros", bad.length === 0, bad.length ? `Difieren: ${bad.join(", ")}.` : "Idénticos (sin falla de validación).");
    }
  }

  // 3 · Voucher de ACW
  const av = d.voucher.get(code);
  const acwUser = av?.[0]?.IdUsuario ?? "";
  if (!av) add("Voucher de ACW", null, "Sin voucher.");
  else {
    const rows = av.map((r) => ({ d: num(r.DebeExtranjera), h: num(r.HaberExtranjera), dn: num(r.DebeNacional), hn: num(r.HaberNacional), cuenta: r.NumeroCuentaContable ?? "" }));
    const s = sumLines(rows);
    const okBal = near(s.usdDebe, s.usdHaber, 0.006) && near(s.clpDebe, s.clpHaber, 0);
    add("Voucher de ACW", okBal, okBal ? `Cuadra en USD y CLP (${rows.length} líneas, usuario ${acwUser}).` : `Descuadre: USD ${(s.usdDebe - s.usdHaber).toFixed(2)} / CLP ${s.clpDebe - s.clpHaber}.`);
    const cta = rows.find((r) => r.cuenta === "110502026" || r.cuenta === "110501026");
    if (cta) {
      const inClp = cta.cuenta === "110501026";
      const exp = inClp ? recClp - capClp : recUsd - capUsd;
      const got = inClp ? cta.hn : cta.h;
      const ok = near(got, exp, inClp ? 1 : 0.006);
      add("ACW: cuenta corriente de giros", ok, `${inClp ? clp(got) : usd(got)}; recaudado − captador = ${inClp ? clp(exp) : usd(exp)}.`);
    }
  }

  // 4 · Voucher de Giros
  const gv = d.gVoucher.get(code);
  if (!gv) add("Voucher de Giros", null, "Sin voucher.");
  else {
    const docs = new Map<string, Row[]>();
    for (const r of gv) docs.set(r.numero_voucher ?? "", [...(docs.get(r.numero_voucher ?? "") ?? []), r]);
    const msgs: string[] = [];
    let allOk = true;
    for (const [n, rows] of docs) {
      const s = sumLines(rows.map((r) => ({ d: num(r.debe_extranjera), h: num(r.haber_extranjera), dn: num(r.debe_nacional), hn: num(r.haber_nacional) })));
      const okBal = near(s.usdDebe, s.usdHaber, 0.006) && near(s.clpDebe, s.clpHaber, 0);
      if (!okBal) allOk = false;
      msgs.push(`${n} ${okBal ? "cuadra" : `descuadre ${(s.usdDebe - s.usdHaber).toFixed(2)} USD / ${s.clpDebe - s.clpHaber} CLP`}`);
    }
    add("Voucher de Giros", allOk, `${msgs.join("; ")}.`);
    const recepcion = gv.filter((r) => /Recepci/.test(r.detalle_voucher ?? ""));
    const suc = recepcion.find((r) => num(r.debe_extranjera) > 0 || num(r.debe_nacional) > 0);
    if (suc && Number.isFinite(recUsd - capUsd)) {
      const inClp = national || !(num(suc.debe_extranjera) > 0);
      const exp = inClp ? (Number.isFinite(recClp) ? recClp - capClp : NaN) : recUsd - capUsd;
      const got = inClp ? num(suc.debe_nacional) : num(suc.debe_extranjera);
      add("Giros: sucursal = recaudado − captador", near(got, exp, inClp ? 1 : 0.006), `${inClp ? clp(got) : usd(got)}; esperado ${inClp ? clp(exp) : usd(exp)}.`);
    }
  }

  // 5 · Promocode (3102635)
  const cost = d.costo.get(code);
  const line = (gv ?? []).find((r) => r.numero_cuenta === "3102635");
  if (cost) {
    const eUsd = num(cost.CostoPromoUSD);
    const eClp = num(cost.CostoPromoCLP);
    if (!gv) add("Promocode (3102635)", null, `La vista espera ${usd(eUsd)} / ${clp(eClp)}; falta el voucher de Giros.`);
    else if (!line) add("Promocode (3102635)", false, `La vista espera ${usd(eUsd)} / ${clp(eClp)} pero el voucher no trae la línea 3102635.`);
    else {
      const ok = near(num(line.debe_extranjera), eUsd, 0.006) && near(num(line.debe_nacional), eClp, 1);
      add("Promocode (3102635)", ok, `Línea ${usd(num(line.debe_extranjera))} / ${clp(num(line.debe_nacional))}; vista ${usd(eUsd)} / ${clp(eClp)} (excedente ${usd(num(cost.ExcedenteUSD))}).`);
    }
  } else if (gv) add("Promocode (3102635)", !line, line ? "Trae línea 3102635 sin que la vista espere un costo." : "Sin promocode: no hay línea 3102635, como corresponde.");

  if (NOTES[code]?.startsWith("Pendiente: comprobante")) add("Comprobante de envío impreso", null, "Pendiente: comparar «Monto a recibir» con 55 USD (el test no lo captura).");

  // Veredicto
  const known = OPEN[caso] ?? [];
  const failing = checks.filter((c) => c.ok === false);
  const knownFail = failing.length > 0 && failing.every((c) => known.some((k) => k.check === c.name));
  const hand = COMPLETED_BY_HAND[code];
  let verdict: Verdict = "OK";
  if (st?.status === "fallo" && !hand && !manualFlow) verdict = "INCOMPLETA";
  else if (failing.length) verdict = knownFail ? "ABIERTO" : "DIFERENCIA";
  else if (!av && !gv) verdict = !g && !m ? "SIN CONSULTA" : "SIN VOUCHER";
  else if (checks.some((c) => c.ok === null && !c.info)) verdict = "POR REVISAR";
  const notes: string[] = [];
  if (hand) notes.push(hand);
  if (NOTES[code] && !NOTES[code].startsWith("Pendiente: comprobante")) notes.push(NOTES[code]);
  for (const k of known) if (failing.some((c) => c.name === k.check)) notes.push(k.text);
  if (st && st.status === "revisar") notes.push(`Test por revisar: ${(st.warn[0] ?? "").slice(0, 140)}`);
  return {
    round: d.key,
    caso,
    code,
    flow: manualFlow ?? st?.name ?? g?.NombreCliente ?? "",
    test: manualFlow ? "manual" : hand ? "completado a mano" : (st?.status ?? "sin test"),
    controls: st?.controlsOk ?? 0,
    checks,
    verdict,
    note: notes.join(" "),
  };
}

// ---- Comparación entre rondas -------------------------------------------------------------------------------------------------------

const sig = (rows: Row[], f: { c: string; d: string; h: string; dn: string; hn: string }): Map<string, number> => {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r[f.c] ?? "", (out.get(r[f.c] ?? "") ?? 0) + (num(r[f.dn]) || 0) - (num(r[f.hn]) || 0));
  return out;
};

function diffDocs(a: Row[] | undefined, b: Row[] | undefined, cols: { c: string; d: string; h: string; dn: string; hn: string }): string {
  if (!a || !b) return "sin datos en una de las rondas";
  const sa = sig(a, cols);
  const sb = sig(b, cols);
  const accounts = new Set([...sa.keys(), ...sb.keys()]);
  const added = [...accounts].filter((k) => !sa.has(k));
  const removed = [...accounts].filter((k) => !sb.has(k));
  let maxDelta = 0;
  for (const k of accounts) if (sa.has(k) && sb.has(k)) maxDelta = Math.max(maxDelta, Math.abs((sb.get(k) ?? 0) - (sa.get(k) ?? 0)));
  const parts: string[] = [];
  if (added.length) parts.push(`agrega ${added.join(", ")}`);
  if (removed.length) parts.push(`quita ${removed.join(", ")}`);
  if (maxDelta > 0) parts.push(`cambia hasta ${maxDelta} CLP en una cuenta`);
  return parts.length ? parts.join("; ") : "idéntico";
}

// ---- HTML -------------------------------------------------------------------------------------------------------------------------------

const CSS = `
body{font:14px/1.5 system-ui,Segoe UI,Arial,sans-serif;margin:0;background:#f4f6f5;color:#1d2b24}
main{max-width:1240px;margin:0 auto;padding:24px 20px 60px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:34px 0 10px;border-bottom:2px solid #2d6a4f;padding-bottom:4px}h3{font-size:15px;margin:18px 0 6px}
.sub{color:#52645b;margin:0 0 18px}.card{background:#fff;border:1px solid #d8e0dc;border-radius:8px;padding:14px 16px;margin:10px 0}
table{border-collapse:collapse;width:100%;background:#fff;font-size:13px}th,td{border:1px solid #d8e0dc;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#e7efeb}tr:nth-child(even) td{background:#fafcfb}
.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600;white-space:nowrap}
.OK{background:#d8f3dc;color:#1b4332}.POR-REVISAR{background:#fff3bf;color:#7a5b00}.DIFERENCIA{background:#ffd6d6;color:#8a1c1c}
.ABIERTO{background:#ffe3c2;color:#8a4600}.SIN-VOUCHER{background:#ffd6d6;color:#8a1c1c}.SIN-CONSULTA{background:#e8e8e8;color:#444}.INCOMPLETA{background:#e0e0e0;color:#333}.manual{background:#dbe7ff;color:#1c3d8a}
.c-ok{color:#1b7a3b}.c-ko{color:#b3261e;font-weight:600}.c-nr{color:#7a5b00}
ul.checks{margin:0;padding-left:16px}ul.checks li{margin:1px 0}.code{font-family:ui-monospace,Menlo,monospace;font-size:12px}
.n{text-align:right;white-space:nowrap}img{max-width:100%;border:1px solid #d8e0dc;border-radius:6px}.imgs{display:flex;gap:14px;flex-wrap:wrap}.imgs figure{margin:0;flex:1 1 420px}
figcaption{font-size:12px;color:#52645b}`;

const pill = (v: string): string => `<span class="pill ${esc(v.replace(/ /g, "-"))}">${esc(v)}</span>`;

function checksHtml(cs: Check[]): string {
  return `<ul class="checks">${cs.map((c) => `<li class="${c.ok === true ? "c-ok" : c.ok === false ? "c-ko" : "c-nr"}">${c.ok === true ? "✔" : c.ok === false ? "✘" : "•"} <b>${esc(c.name)}:</b> ${esc(c.text)}</li>`).join("")}</ul>`;
}

function girosTable(rows: GiroReport[]): string {
  return `<table><thead><tr><th>Caso</th><th>Flujo</th><th>Giro</th><th>Test</th><th>Verificación contra las reglas de F7</th><th>Resultado</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td><b>${esc(r.caso)}</b></td><td>${esc(r.flow)}</td><td class="code">${esc(r.code)}</td><td>${esc(r.test)}${r.controls ? ` · ${r.controls} controles` : ""}</td><td>${checksHtml(r.checks)}${r.note ? `<p style="margin:4px 0 0;color:#52645b">${esc(r.note)}</p>` : ""}</td><td>${pill(r.verdict)}</td></tr>`
    )
    .join("")}</tbody></table>`;
}

const FINDINGS: { n: string; que: string; giros: string; estado: string }[] = [
  { n: "1", que: "<b>Resuelto con el cambio:</b> transferencia con DESCUENTO5 por lote (CP040c). Antes: sucursal 18,00, línea 3102628 y venta de ACW de 18 USD. Ahora: sucursal 14,50, 3102635 = 5,00 USD / 4.986 CLP (= vista) y venta de 14,5 USD.", giros: "R1 ZB60083719 → R2 ZB60083747", estado: "Cerrado" },
  { n: "2", que: "<b>Chile con promocode (giro en pesos):</b> el voucher de Giros no trae la línea 3102635 (985 CLP); la vista deja la cuenta en pesos vacía. ACW sí pasó a lo recaudado (32.015).", giros: "CL06a ZB60083762 (R2)", estado: "Abierto · decisión de Contabilidad" },
  { n: "3", que: "<b>Afex Pay (depósito):</b> el voucher de Giros descuadra en 4,00 USD / 3.988 CLP porque falta la línea de gastos.", giros: "PE-A01 ZB60083722 (R1) y ZB60083752 (R2)", estado: "Abierto · desarrollador" },
  { n: "4", que: "<b>Pesos del voucher de Giros por lote:</b> los USD son idénticos pero el CLP cambia entre 1 y 9 pesos frente a la ronda 1 y al 11-12 (CP001, CP003, CP005, CP034, CP035, CP040b). Los valores nuevos coinciden con los montos persistidos y los vouchers cuadran; falta confirmar que es intencional.", giros: "Ver «Cambios entre rondas»", estado: "Por confirmar · desarrollador" },
  { n: "5", que: "<b>MoneyGram:</b> el IVA va aparte (línea propia en Giros): en pantalla las comisiones suman 1.247 CLP menos que la tarifa. Sin montos persistidos (respaldo).", giros: "PE-M01 ZB60083720 / ZB60083758, AM01 ZB60083771", estado: "Por confirmar · desarrollador" },
  { n: "6", que: "<b>Numeración de líneas con saltos</b> en el voucher de Giros cuando una línea queda en cero (por ejemplo 1, 3, 4, 5, 7).", giros: "CP009, CP020, CP024, CP027b, CP043, CP044, CP040c", estado: "Por confirmar · desarrollador" },
  { n: "7", que: "<b>Connect:</b> la cuenta de la sucursal en Giros es 110502158 con transferencia (CN10) y 11065919 con Webpay (CN11); parece depender del medio de pago.", giros: "CN10 YR60012509 · CN11 YR60012510", estado: "Por confirmar · desarrollador" },
  { n: "8", que: "<b>PE-B01 con 20 USD sin voucher de lote</b> (ni ACW ni Giros) tras tres corridas del lote; el mismo escenario con 1.500 USD sí lo tuvo.", giros: "ZB60083759 (R2) · ZB60083772", estado: "Observación (sin investigar la cola)" },
  { n: "9", que: "<b>Hipótesis descartada:</b> el lote no necesita que el giro llegue a ENVIO; genera el voucher en CAPTACION. Por qué los dos primeros intentos del 16-12 no tuvieron voucher sigue sin explicarse.", giros: "ZB60083743 / ZB60083744", estado: "Información" },
];

const PENDIENTES = [
  "Anulaciones: S07 y S08 (mismo día), S09 y S10 (otro día) y las del plan (CP040b, CP003, CP005, MoneyGram, CP020, CL06a). Las hace QA en ACW/Afexpress; la nota de crédito falló por tiempo en staging el 11-12.",
  "GetNet (CP038): requiere una persona frente a la terminal. Giros ZB60083770 y ZB60083773 en PRE-GIRO, sin recaudar.",
  "App móvil (S12): giro desde la app con DESCUENTO5 (Connect cubrió el descuento parcial, CN11).",
  "Comprobante de envío impreso de CP035 (ZB60083727 y ZB60083756): comparar «Monto a recibir» con 55 USD.",
  "Fuera de alcance: S11 y la parte «expirado» de S13 (el front bloquea el promocode vencido); S14 a S16 (agentes externos) y S17 (config sin CUENTA_USD), a coordinar con el desarrollador.",
];

const AMBIENTE = [
  "El `collect` respondió 504 (CLL_REMITTANCE_TIMEOUT) en algunos giros y el front lo reintentó; el motor ahora lee el último `collect` que respondió 200.",
  "El `confirm` se cortó a ~29 s (ERR_FAILED) en CP013, CP001, PE-Y01 y AM01; el giro quedó recaudado y el framework lo recuperó desde «Buscar giros» (esos casos quedan «por revisar» solo por el corte).",
  "Errores de impresión de la boleta electrónica (DTE) y del voucher de envío al terminar la recaudación, igual que en la ronda 1 (patrón de staging).",
  "Cumplimiento (AM01) no atendió en los primeros intentos (modal «Jefe de la Sucursal»); la autorización la dio el jefe de sucursal. AM01 se completó a mano tras una recaudación lenta.",
  "plus-web volvió a `main` el 17-12 a las 09:30 por el script de reinicio y se dejó de nuevo en feature/AGR-13030-b@65632068 antes de ejecutar.",
  "Un error simulado por otro ticket (AGR-12349) anuló solo el CP040b de la ronda 1.",
];

function img(file: string, caption: string): string {
  if (!fs.existsSync(file)) return "";
  return `<figure><img alt="${esc(caption)}" src="data:image/png;base64,${fs.readFileSync(file).toString("base64")}"><figcaption>${esc(caption)}</figcaption></figure>`;
}

// ---- Análisis de vouchers (líneas reales de cada voucher) ---------------------------------------------------------------------------------

const GENERATOR: Record<string, string> = {
  "1057": "lote (accounting-api · tipo de cambio observado)",
  "2070": "en línea (ACW · tipo de cambio de compra)",
  "3091": "en línea, Connect Ecuador (ACW · tipo de cambio de compra)",
};
const ACCOUNT_ROLE: Record<string, string> = { "3102635": "costo del promocode", "2106102": "IVA" };

const fmtUsd = (s: string | undefined): string => (Number.isFinite(num(s)) && num(s) !== 0 ? num(s).toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
const fmtClp = (s: string | undefined): string => (Number.isFinite(num(s)) && num(s) !== 0 ? num(s).toLocaleString("es-CL", { maximumFractionDigits: 0 }) : "–");
const icon = (c: Check | undefined): string => (!c ? "" : c.ok === true ? '<span class="c-ok">✔</span>' : c.ok === false ? '<span class="c-ko">✘</span>' : '<span class="c-nr">•</span>');

function linesTable(head: string[], body: string[][]): string {
  return `<table><thead><tr>${head.map((h, i) => `<th${i >= head.length - 4 ? ' class="n"' : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c, i) => `<td${i >= head.length - 4 ? ' class="n"' : ""}>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function voucherCard(d: RoundData, r: GiroReport): string {
  const av = d.voucher.get(r.code) ?? [];
  const gv = d.gVoucher.get(r.code) ?? [];
  const acw = av.length
    ? linesTable(["#", "Cuenta", "Descripción", "Debe USD", "Haber USD", "Debe CLP", "Haber CLP"], av.map((x) => [x.NumeroLinea ?? "", x.NumeroCuentaContable ?? "", (x.DescripcionCuentaContable ?? "").replace(/\s+/g, " "), fmtUsd(x.DebeExtranjera), fmtUsd(x.HaberExtranjera), fmtClp(x.DebeNacional), fmtClp(x.HaberNacional)]))
    : '<p class="sub">Sin voucher de ACW.</p>';
  const giros = gv.length
    ? linesTable(["Voucher", "#", "Cuenta", "Detalle", "Debe USD", "Haber USD", "Debe CLP", "Haber CLP"], gv.map((x) => [x.numero_voucher ?? "", x.numero_linea ?? "", x.numero_cuenta ?? "", `${/Arbitraje/.test(x.detalle_voucher ?? "") ? "Arbitraje" : "Recepción de giro"}${ACCOUNT_ROLE[x.numero_cuenta ?? ""] ? ` · ${ACCOUNT_ROLE[x.numero_cuenta ?? ""]}` : ""}`, fmtUsd(x.debe_extranjera), fmtUsd(x.haber_extranjera), fmtClp(x.debe_nacional), fmtClp(x.haber_nacional)]))
    : '<p class="sub">Sin voucher de Giros.</p>';
  const gen = GENERATOR[av[0]?.IdUsuario ?? ""] ?? (av.length ? `usuario ${av[0]?.IdUsuario ?? ""}` : "");
  const fails = r.checks.filter((c) => c.ok !== true && !c.info);
  return `<div class="card"><h3>${esc(r.caso)} · <span class="code">${esc(r.code)}</span> ${pill(r.verdict)}</h3><p class="sub">${esc(r.flow)}</p>
<div class="imgs"><figure><figcaption><b>Voucher de ACW</b>${gen ? ` · generado ${esc(gen)}` : ""}</figcaption>${acw}</figure><figure><figcaption><b>Voucher de Giros</b></figcaption>${giros}</figure></div>
${fails.length ? checksHtml(fails) : ""}${r.note ? `<p class="sub">${esc(r.note)}</p>` : ""}</div>`;
}

function vouchersReport(r1: RoundData, r2: RoundData, rep1: GiroReport[], rep2: GiroReport[], connect: GiroReport[]): string {
  const find = (r: GiroReport, name: string): Check | undefined => r.checks.find((c) => c.name === name);
  const summary = (rs: GiroReport[]): string =>
    `<table><thead><tr><th>Caso</th><th>Giro</th><th>Voucher de ACW cuadra</th><th>ACW: cta. cte. de giros = recaudado − captador</th><th>Voucher de Giros cuadra</th><th>Giros: sucursal = recaudado − captador</th><th>Promocode: 3102635 = vista</th><th>Resultado</th></tr></thead><tbody>${rs
      .map((r) => `<tr><td><b>${esc(r.caso)}</b></td><td class="code">${esc(r.code)}</td><td>${icon(find(r, "Voucher de ACW"))}</td><td>${icon(find(r, "ACW: cuenta corriente de giros"))}</td><td>${icon(find(r, "Voucher de Giros"))}</td><td>${icon(find(r, "Giros: sucursal = recaudado − captador"))}</td><td>${icon(find(r, "Promocode (3102635)"))}</td><td>${pill(r.verdict)}</td></tr>`)
      .join("")}</tbody></table>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>AGR-13030 · F7 · Análisis de vouchers</title><style>${CSS}</style></head><body><main>
<h1>AGR-13030 · F7 · Análisis de vouchers</h1>
<p class="sub">Voucher contable de ACW y de BD Giros de cada giro, con las líneas tal como las exportó QA, verificadas contra las reglas de F7. ✔ cumple · ✘ no cumple · • sin dato o por confirmar. El detalle del resto de las verificaciones está en <code>informe-f7.html</code>.</p>
<div class="card"><ul>
<li><b>Voucher de ACW:</b> cuadra en USD y CLP; cuenta corriente de giros = recaudado − comisión del captador. Dos generadores: <b>lote</b> (usuario 1057, tipo de cambio observado 820) y <b>en línea</b> (usuario 2070, o 3091 en Connect Ecuador; tipo de cambio de compra).</li>
<li><b>Voucher de Giros:</b> cada documento cuadra; la sucursal (primer debe de «Recepción de giro») = recaudado − captador; la línea 3102635 = <code>API.vCostoPromocodeGiro</code>; sin promocode no hay línea 3102635.</li>
<li>El IVA de MoneyGram va en una línea aparte; el voucher de Giros omite las líneas en cero, por eso la numeración tiene saltos.</li></ul></div>
<h2>1. Ronda 2 · resumen</h2>${summary(rep2)}
<h2>2. Connect · resumen</h2>${summary(connect)}
<h2>3. Ronda 2 · líneas de cada voucher</h2>${rep2.map((r) => voucherCard(r2, r)).join("")}
<h2>4. Connect · líneas de cada voucher</h2>${connect.map((r) => voucherCard(r2, r)).join("")}
<h2>5. Ronda 1 · resumen y líneas</h2><p class="sub">Antes del cambio del desarrollador; algunos giros no tienen consulta de BD (la tanda se detuvo).</p>${summary(rep1)}<details><summary>Ver las líneas de cada voucher de la ronda 1</summary>${rep1.map((r) => voucherCard(r1, r)).join("")}</details>
</main></body></html>`;
}

function main(): void {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "f7-"));
  const data = ROUNDS.map((r) => loadRound(r, tmp));
  const [r1, r2] = data as [RoundData, RoundData];
  const mainReports = (d: RoundData): GiroReport[] => {
    const codes = [...new Set([...d.giros.keys(), ...d.status.keys()])].filter((c) => c && !ORPHANS[c] && !MANUAL_FLOWS[d.caso.get(c) ?? ""]);
    return codes
      .map((c) => analyze(d, c))
      .filter((r) => r.caso)
      .sort((a, b) => a.caso.localeCompare(b.caso, "es", { numeric: true }));
  };
  const rep1 = mainReports(r1);
  const rep2 = mainReports(r2);
  const connect = [...r2.giros.keys()].filter((c) => MANUAL_FLOWS[r2.caso.get(c) ?? ""]).map((c) => analyze(r2, c, MANUAL_FLOWS[r2.caso.get(c) ?? ""]));
  const count = (rs: GiroReport[]): string =>
    (["OK", "POR REVISAR", "ABIERTO", "DIFERENCIA", "SIN VOUCHER", "SIN CONSULTA", "INCOMPLETA"] as Verdict[]).map((v) => ({ v, n: rs.filter((r) => r.verdict === v).length })).filter((x) => x.n).map((x) => `${pill(x.v)} ${x.n}`).join(" &nbsp; ");

  // Cambios entre rondas (mismo caso)
  const byCaso = (rs: GiroReport[]): Map<string, GiroReport> => new Map(rs.filter((r) => r.test !== "fallo" || COMPLETED_BY_HAND[r.code]).map((r) => [r.caso, r]));
  const m1 = byCaso(rep1);
  const m2 = byCaso(rep2);
  const changes = [...m1.keys()]
    .filter((k) => m2.has(k))
    .sort((a, b) => a.localeCompare(b, "es", { numeric: true }))
    .map((k) => {
      const a = m1.get(k) as GiroReport;
      const b = m2.get(k) as GiroReport;
      const amountOf = (d: RoundData, c: string): number => num((d.giros.get(c) ?? d.giros.get(SAME_AS[c] ?? ""))?.MontoGiro);
      const [amt1, amt2] = [amountOf(r1, a.code), amountOf(r2, b.code)];
      const reason = !Number.isFinite(amt1) || !Number.isFinite(amt2) ? "sin datos de BD del giro en una de las rondas" : near(amt1, amt2, 0.005) ? "" : "monto distinto (aleatorio): no comparable";
      const acw = reason || diffDocs(r1.voucher.get(a.code), r2.voucher.get(b.code), { c: "NumeroCuentaContable", d: "DebeExtranjera", h: "HaberExtranjera", dn: "DebeNacional", hn: "HaberNacional" });
      const gir = reason || diffDocs(r1.gVoucher.get(a.code), r2.gVoucher.get(b.code), { c: "numero_cuenta", d: "debe_extranjera", h: "haber_extranjera", dn: "debe_nacional", hn: "haber_nacional" });
      return `<tr><td><b>${esc(k)}</b></td><td class="code">${esc(a.code)}</td><td class="code">${esc(b.code)}</td><td>${esc(acw)}</td><td>${esc(gir)}</td></tr>`;
    });

  const imgs = [
    img(path.join(ROOT, "tasks/AGR-13030-F7-R2/evidence/manual/connect/CN10/4-ficha-acw.png"), "CN10 · ficha de ACW: sin la fila «Cargo por servicio» (transferencia, sin cargo de medio de pago)"),
    img(path.join(ROOT, "tasks/AGR-13030-F7-R2/evidence/manual/connect/CN11/4-ficha-acw.png"), "CN11 · ficha de ACW: fila «Cargo por servicio» de 1.000 (Webpay)"),
  ].join("");

  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>AGR-13030 · F7 · Informe de pruebas</title><style>${CSS}</style></head><body><main>
<h1>AGR-13030 · F7 · Informe de pruebas de vouchers con promocode</h1>
<p class="sub">Ambiente: staging · plus-web <b>feature/AGR-13030-b@65632068</b> · generado el ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · rondas del 2026-12-16 y 2026-12-17.</p>

<h2>1. Resumen</h2>
<div class="card"><p><b>Ronda 2 (después del cambio):</b> ${rep2.length} giros revisados → ${count(rep2)}</p>
<p><b>Ronda 1 (antes del cambio):</b> ${rep1.length} giros revisados → ${count(rep1)}</p>
<p><b>Connect (a mano):</b> ${connect.length} giros → ${count(connect)} · C-F13 cumplido: sin cargo de medio de pago no hay fila «Cargo por servicio», y con Webpay aparece con 1.000.</p>
<p>La ruta por lote ya funciona con excedente de promocode: la transferencia con DESCUENTO5 (CP040c) quedó corregida y los giros con COSTO01, DESCUENTO5 y GIROCLUB2 en Perú llevan la línea 3102635 igual a <code>vCostoPromocodeGiro</code>. Las diferencias que siguen abiertas están en la sección 2.</p></div>

<h2>2. Diferencias y observaciones para el desarrollador</h2>
<table><thead><tr><th>#</th><th>Qué</th><th>Giros</th><th>Estado</th></tr></thead><tbody>${FINDINGS.map((f) => `<tr><td>${esc(f.n)}</td><td>${f.que}</td><td>${esc(f.giros)}</td><td>${esc(f.estado)}</td></tr>`).join("")}</tbody></table>

<h2>3. Ronda 2 · giro por giro</h2>${girosTable(rep2)}

<h2>4. Connect · giros a mano</h2>${girosTable(connect)}<div class="imgs">${imgs}</div>

<h2>5. Cambios entre rondas (mismo caso, mismo monto)</h2>
<p class="sub">Compara los vouchers de la ronda 1 con los de la ronda 2 por cuenta contable. «Idéntico» = mismas cuentas y mismos importes.</p>
<table><thead><tr><th>Caso</th><th>Giro R1</th><th>Giro R2</th><th>Voucher de ACW</th><th>Voucher de Giros</th></tr></thead><tbody>${changes.join("")}</tbody></table>

<h2>6. Ronda 1 · giro por giro</h2>${girosTable(rep1)}

<h2>7. Giros que no cuentan como caso</h2>
<table><thead><tr><th>Giro</th><th>Motivo</th></tr></thead><tbody>${Object.entries(ORPHANS).map(([c, t]) => `<tr><td class="code">${esc(c)}</td><td>${esc(t)}</td></tr>`).join("")}</tbody></table>

<h2>8. Pendientes</h2><ul>${PENDIENTES.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>

<h2>9. Observaciones del ambiente</h2><ul>${AMBIENTE.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>

<h2>10. Cómo se verificó</h2>
<div class="card"><ul>
<li><b>Montos:</b> <code>Negocio.vGiroMontos</code> (ACW) = <code>API.GiroMontos</code> (BD Giros); tarifa = captador + matriz + gastos; excedente = giro + tarifa − recaudado.</li>
<li><b>Voucher de ACW:</b> cuadra en USD y CLP; cuenta corriente de giros = recaudado − comisión del captador.</li>
<li><b>Voucher de Giros:</b> cada documento cuadra; sucursal = recaudado − captador; línea 3102635 = <code>API.vCostoPromocodeGiro</code> (excedente + gastos con tarifa 0; excedente + máx(0, −(matriz − IVA)) con tarifa &gt; 0); sin promocode no hay línea.</li>
<li><b>Test:</b> verificaciones V1 a V9 del motor (<code>npm run report:agr-13030</code>); un «por revisar» por el <code>confirm</code> cortado significa que se recuperó desde «Buscar giros».</li>
</ul></div>
</main></body></html>`;
  fs.writeFileSync(OUT, html);
  fs.writeFileSync(OUT_VOUCHERS, vouchersReport(r1, r2, rep1, rep2, connect));
  process.stdout.write(`Informe de F7 → ${path.relative(ROOT, OUT)} y ${path.relative(ROOT, OUT_VOUCHERS)} (R1 ${rep1.length} giros, R2 ${rep2.length}, Connect ${connect.length})\n`);
}

main();
