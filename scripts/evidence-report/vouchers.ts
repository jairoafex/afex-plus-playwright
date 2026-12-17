/**
 * Análisis de los vouchers contables (V6 de tasks/AGR-13030/PRUEBAS.md) de los giros del reporte AGR-13030.
 *
 * Entrada:
 *  - evidence/manual/bd/giros.csv y voucher.csv: resultados de la consulta a BD Giros / Contabilidad, exportados desde SSMS
 *    (consultas Q1 y Q2 de .context/sql-reference.md: giro, Contabilidad.OrigenVoucher y Contabilidad.VVoucher por giro).
 *  - La evidencia de la app (última ejecución de cada caso en evidence/<corrida>/<CPxxx>/calls.json).
 * Salida: evidence/vouchers-analisis.html (autocontenido).
 *
 * Uso: npm run report:vouchers [-- --out vouchers-analisis.html]
 */
import { serviceState, type ServiceState } from "./serviceState";
import * as fs from "fs";
import * as path from "path";
import { SCENARIOS } from "../../tests/data/quote-scenarios";
import { paths } from "../../utils/config/env";
import { chooseRuns, loadRuns, type StoredRun } from "./evidence-store";
import { apiPath, clean, dec, esc, idKey, money, num, roundHalfEven } from "./format";
import { loadManualCases, MANUAL_RESULT_FILE, screenChecks, type ManualCase, type ManualResult } from "./manual";
import { parseRows, parseV8, V8_COLS } from "./bdCsv";
import type { Call, Json } from "./types";
import { compareScreenVoucher, loadScreenVouchers, screenImage, type ScreenVoucher } from "./voucherScreen";
import { negocioDiff } from "./negocioScreen";
import { loadVeredictos } from "./veredictos";
import { loadPendientes } from "./pendientes";

type Verdict = "OK" | "REVISAR" | "NOK";
type Status = Verdict | "PENDIENTE";
type Row = Record<string, string>;

interface VCheck {
  group: string;
  name: string;
  expected: string;
  actual: string;
  verdict: Verdict;
  source: string;
  note?: string;
  /** Resumen corto para la columna «Qué pasó» de la tabla de casos. */
  short?: string;
  /** Diferencia real que ya existía antes de AGR-13030 (la causa otro componente, no este ticket). */
  preexisting?: boolean;
}

/**
 * Quién generó el voucher (confirmado por el desarrollador el 2026-12-01):
 *  - acw: ACW en línea (CrearVoucherEnvioGiro, usuario cajero 2070) al confirmar el giro; envío a TC compra; glosa solo con el monto del giro.
 *  - lote: accounting-api en lote (usuario 1057); envío a TC observado; glosa con giro + tarifa; ajusta 1 CLP en una línea para cuadrar.
 */
type Generator = "acw" | "lote" | "otro";
const ACW_USER = "2070";
const BATCH_USER = "1057";

interface VLine {
  n: number;
  account: string;
  description: string;
  glosa: string;
  glosaDetail: string;
  dE: number;
  hE: number;
  dN: number;
  hN: number;
  sale: boolean;
}

interface AppFacts {
  run: string;
  created: Json;
  conf: Json;
  action: string;
  collectForm: string;
  /** Giro hecho a mano (sin llamadas HTTP): se compara con lo que mostró la pantalla. */
  manual?: ManualCase;
  /** Estado del giro según el servicio de remesas al cerrar el test (si la corrida lo dejó). */
  service?: ServiceState;
}

interface CaseResult {
  id: string;
  name: string;
  country: string;
  agent: string;
  promo: string;
  giroRow: Row;
  app: AppFacts;
  lines: VLine[];
  voucherId: string;
  fechaIngreso: string;
  checks: VCheck[];
  status: Status;
  giroStatus: Verdict;
  tcUsed: string;
  /** Explicación de una diferencia en la venta de dólares (p. ej. excedente de promocode no descontado). */
  saleNote?: string;
  generator?: Generator;
  userId: string;
  /** NOK cuya causa ya existía antes de AGR-13030. */
  preexisting: boolean;
  /** Cómo se ve la diferencia preexistente en este voucher (para el hallazgo). */
  preexNote?: string;
  /** Línea del envío que absorbe 1 CLP para cuadrar (ajuste normal del lote). */
  absorbedLine?: string;
  /** Cargo del medio de pago persistido en ACW (CLP), si lo hay. */
  cargoMedioPago?: number;
  /** Estado del voucher en Contabilidad («Ingresado», «Actualizado»…). */
  voucherState?: string;
  /** Montos persistidos en ACW (Negocio.vGiroMontos), si hay fila. */
  v8?: Row;
  /** El generador se dedujo por el formato de la glosa (el usuario no es 2070 ni 1057). */
  generatorInferred?: boolean;
}

const BD = path.join(paths.runEvidence, "manual", "bd");
const ACC = { POSICION: "910102001", CAJA_USD: "110102001", CAJA_CLP: "110101001", CTA_CTE: "110502026", COMISION: "610102005", CTA_MESA: "110501001", COM_TBK: "610102019", COM_GNT: "610102048" };
const ORDER: Record<Verdict, number> = { OK: 0, REVISAR: 1, NOK: 2 };
const worst = (verdicts: Verdict[]): Verdict => verdicts.reduce<Verdict>((a, v) => (ORDER[v] > ORDER[a] ? v : a), "OK");

function parseCsv(file: string): Row[] {
  const [header = [], ...body] = parseRows(file);
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

/** Columnas de la consulta de API.GiroMontos (base Giros) + validación, en el orden de la consulta; SSMS puede exportar sin cabecera. */
const GIROS_COLS = "Caso CodigoGiroAFEX EnGiroMontos CodigoGiro MonedaCotizacion ModeloReparto TipoCambioGiro DecimalesRecibir MontoGiroUSD MontoGiroCLP TarifaUSD TarifaCLP TarifaSugeridaUSD TarifaSugeridaCLP MontoRecaudacionUSD MontoRecaudacionCLP GastoTransferenciaUSD GastoTransferenciaCLP ComisionIntermediarioUSD ComisionIntermediarioCLP ComisionCaptadorUSD ComisionCaptadorCLP ComisionMatrizUSD ComisionMatrizCLP ComisionAfexUSD ComisionAfexCLP ExentoDTEUSD ExentoDTECLP AfectoDTEUSD AfectoDTECLP IvaDTEUSD IvaDTECLP MontoRecibir MonedaRecibir MontoRecibirUSD MontoRecibirCLP ValorParidad ValorParidadMayorista DiferenciaCambioTasaUSD DiferenciaCambioTasaCLP FechaIngreso TipoCotizacion MontoIngresado MonedaIngresada IncluyeTarifa ValidacionId ValidacionModo ValidacionFalla ValidacionFecha".split(" ");

/** giros-montos.csv: una fila por caso (opcional). */
function parseGirosMontos(file: string): Map<string, Row> {
  const rows = parseRows(file);
  const hasHeader = rows[0]?.[0] === "Caso";
  const header = hasHeader ? (rows[0] ?? []) : GIROS_COLS;
  const body = hasHeader ? rows.slice(1) : rows;
  return new Map(body.filter((r) => r.length > 1).map((r) => [r[0] ?? "", Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]))]));
}

/**
 * Columnas de Contabilidad.VVoucher tras «Caso, CodigoGiroAFEX, IdNegocio, IdTipoOrigenVoucher», en el orden de la consulta;
 * SSMS puede exportar sin cabecera (los nombres repetidos se resuelven como en parseCsv: gana el último).
 */
const VOUCHER_COLS = "Caso CodigoGiroAFEX IdNegocio IdTipoOrigenVoucher IdVoucher IdDetalleVoucher NumeroLinea NumeroCuentaContable DescripcionCuentaContable GlosaVoucher GlosaDetalleVoucher DebeExtranjera HaberExtranjera DebeNacional HaberNacional IdCuentaContable CentralizacionContabilidad IdTipoVoucher IdEstadoVoucher DescripcionEstadoVoucher IdJornada IdItemCuenta IdTipoOrigenVoucher DescripcionTipoOrigenVoucher FechaIngreso IdNegocio IdUsuario IdClaseVoucher Analisis".split(" ");

function parseVoucherCsv(file: string): Row[] {
  const rows = parseRows(file);
  const hasHeader = rows[0]?.[0] === "Caso";
  const header = hasHeader ? (rows[0] ?? []) : VOUCHER_COLS;
  return (hasHeader ? rows.slice(1) : rows).filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

/** App de un giro hecho a mano: sin llamadas HTTP; lo cobrado sale de la pantalla y lo registrado en ACW, de Negocio.vGiroMontos. */
function manualApp(m: ManualCase, v8?: Row): AppFacts {
  const p = (k: string): number => dec(v8?.[k]);
  const paid = m.detalle.totalAPagar;
  return {
    run: `Capturas de pantalla del usuario (giro hecho a mano con Connect, ${m.fecha ?? "2026-12-01"}): no hay llamadas de la aplicación`,
    created: { collectionAmountUSD: p("MontoRecaudacionUSD"), collectionAmountCLP: clean(paid - m.detalle.comisionMedioPagoClp) },
    conf: {
      exchangeDetails: { outgoingAmount: p("MontoRecaudacionUSD"), incomingAmount: clean(p("TotalRecaudadoCLP") - p("CargoMedioPago")) },
      collectionDetails: [{ amount: paid, currency: "Peso" }],
    },
    action: "EXCHANGE",
    collectForm: "TRANSBANK",
    manual: m,
  };
}

function readApp(dir: string, run: string): AppFacts {
  const calls = JSON.parse(fs.readFileSync(path.join(dir, "calls.json"), "utf8")) as Call[];
  const find = (re: RegExp) => calls.filter((c) => c.method === "POST" && re.test(apiPath(c.url))).sort((a, b) => a.seq - b.seq);
  const confirm = find(/\/proxy-remittance-v1\/confirm$/).filter((c) => c.status === 200).pop();
  return {
    run,
    created: (find(/\/remittance\/create$/).find((c) => c.status === 200) ?? find(/\/remittance\/create$/)[0])?.responseBody?.data?.data,
    conf: confirm?.responseBody?.data?.data,
    action: confirm?.requestBody?.confirmAction ?? "—",
    collectForm: confirm?.requestBody?.collectForm ?? "—",
    service: serviceState(dir) ?? undefined,
  };
}

function toLines(rows: Row[]): VLine[] {
  return rows
    .map((r) => ({
      n: Number(r.NumeroLinea),
      account: r.NumeroCuentaContable,
      description: r.DescripcionCuentaContable.trim().replace(/\s+/g, " "),
      glosa: r.GlosaVoucher,
      glosaDetail: r.GlosaDetalleVoucher,
      dE: dec(r.DebeExtranjera),
      hE: dec(r.HaberExtranjera),
      dN: dec(r.DebeNacional),
      hN: dec(r.HaberNacional),
      sale: /^Venta Divisa/i.test(r.GlosaDetalleVoucher),
    }))
    .sort((a, b) => a.n - b.n);
}

/** Compara con tolerancia; la diferencia es el valor absoluto. */
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;

// Grupos de comprobaciones (títulos que se ven en el informe)
const G_BD = "A. Giro y montos guardados en la base de datos";
const G_CUADRE = "B. El voucher cuadra";
const G_VENTA = "C. Venta de dólares (voucher frente a ACW)";
const G_ENVIO = "D. Envío del giro (voucher frente al giro en BD)";
const G_TC = "E. Tipo de cambio del envío";
const G_PANT = "F. El voucher que muestra la pantalla de ACW";

/** Vouchers vistos en la pantalla de ACW (capturas del usuario), por caso. */
let SCREEN: Record<string, ScreenVoucher> = {};

const GEN_LABEL: Record<Generator, string> = { acw: "ACW en línea", lote: "accounting-api en lote", otro: "generador desconocido" };
const SRC_DEV = "Confirmado por el desarrollador (2026-12-01)";

/** Filas de API.GiroMontosValidacion (BD Giros): las del giro y cuántas trae el export en total. */
interface ValidationRows {
  rows: Row[];
  total: number;
}

function analyze(id: string, giroRow: Row, voucherRows: Row[], app: AppFacts, v8?: Row, validation?: ValidationRows, girosMontos?: Row): CaseResult {
  const scenario = SCENARIOS[id] as { name?: string; country?: string; rowFilter?: string[]; promocode?: string; agentCode?: string } | undefined;
  const manual = app.manual;
  const meta = manual ? { name: manual.nombre, country: manual.pais, agent: manual.agente, promo: manual.promocode ?? "" } : { name: scenario?.name ?? id, country: scenario?.country ?? "", agent: (scenario?.rowFilter ?? [])[0] ?? "", promo: scenario?.promocode ?? "" };
  const appName = manual ? "la pantalla" : "la aplicación";
  const acwSrc = manual ? "ACW (montos persistidos, Negocio.vGiroMontos)" : "ACW (confirm de la aplicación)";
  const checks: VCheck[] = [];
  const add = (group: string, name: string, expected: string, actual: string, verdict: Verdict, source: string, o: { note?: string; short?: string; preexisting?: boolean } = {}): void => {
    checks.push({ group, name, expected, actual, verdict, source, note: o.note, short: o.short, preexisting: o.preexisting });
  };

  // El giro no existe en Negocio.giro (la consulta lo devuelve con todo NULL): quedó PRE-GIRO y nunca se creó en ACW
  if (!giroRow.IdGiro || giroRow.IdGiro === "NULL") {
    // Si el servicio de remesas ya lo muestra recaudado, el export de ACW es de un giro anterior: faltan sus datos, no es un defecto
    if (app.service?.collected) {
      const waiting: VCheck[] = [
        { group: G_BD, name: "El giro está recaudado en ACW según el servicio de remesas", expected: "recaudado (collectedACW = true)", actual: `estado ${app.service.state} · collectedACW = true`, verdict: "OK", source: "Servicio de remesas (service-detail.json de la corrida)" },
        { group: G_BD, name: "Datos de ACW de este giro (Negocio.giro, voucher, montos persistidos)", expected: "export de las consultas Q1–Q4 con el giro de esta corrida", actual: "el export trae un giro anterior de este caso", verdict: "REVISAR", source: "Consulta a la BD de ACW (evidence/manual/bd)", short: "Faltan los datos de ACW del giro nuevo", note: "Ejecutar las consultas Q1–Q4 (.context/sql-reference.md) con el código de este giro, exportar los CSV a evidence/manual/bd/ y regenerar este informe." },
      ];
      return { id, ...meta, giroRow, app, lines: [], voucherId: "", fechaIngreso: "", checks: waiting, status: "PENDIENTE", giroStatus: "REVISAR", tcUsed: "—", userId: "", preexisting: false };
    }
    const missing: VCheck[] = [{ group: G_BD, name: "El giro existe en ACW (Negocio.giro)", expected: "una fila con el código del giro", actual: "sin fila: el giro no existe", verdict: "NOK", source: "Consulta a la BD de ACW (evidence/manual/bd)", short: "El giro no existe en ACW: sigue PRE-GIRO (ambiente: SVT no devuelve el estado a ACW)", note: "Sin giro en ACW no hay negocio, voucher ni montos persistidos que comprobar." }];
    return { id, ...meta, giroRow, app, lines: [], voucherId: "", fechaIngreso: "", checks: missing, status: "NOK", giroStatus: "NOK", tcUsed: "—", userId: "", preexisting: false };
  }
  const created = app.created ?? {};
  const conf = app.conf ?? {};
  const giro = dec(giroRow.MontoGiro);
  const tarifa = dec(giroRow.MontoTarifaGiro);
  const matriz = dec(giroRow.MontoComisionMatrizGiro);
  const sucursal = dec(giroRow.MontoComisionSucursalGiro);
  const exento = dec(giroRow.MontoExento);
  const interm = dec(giroRow.ComisionIntermediario);
  const total = clean(giro + tarifa);
  const tcObs = dec(giroRow.TipoCambioObservado);
  const tcCompra = dec(giroRow.TipoCambioCompra);
  const excessUsd = Number(created.promoCodeExcessUSD ?? 0);
  const excessClp = Number(created.promoCodeExcessCLP ?? 0);

  // ---- A. Giro en BD ----
  if (!manual && (SCENARIOS[id] as { collectForm?: string } | undefined)?.collectForm !== "WIRE_TRANSFER") {
    const negocioApp = String(conf.orderDetails?.transactionId ?? "");
    add(G_BD, "El negocio de la BD es el mismo que registró la aplicación", negocioApp || "—", giroRow.IdNegocio, negocioApp === giroRow.IdNegocio ? "OK" : "NOK", "Cruce BD ↔ aplicación", { short: "El negocio de la BD no es el de la aplicación" });
  }
  const parts = clean(exento + interm + sucursal + matriz);
  // MoneyGram informa el IVA aparte (`usdVat`): confirmado por el desarrollador (2026-12-02), en los agentes integrados el IVA va aparte del
  // reparto. En los giros estándar el IVA va dentro de las comisiones: si ahí aparece aparte, queda por revisar.
  const vatUsd = Number(created.usdVat);
  const vatExplains = !near(parts, tarifa, 0.005) && Number.isFinite(vatUsd) && vatUsd > 0 && near(clean(parts + vatUsd), tarifa, 0.005);
  const vatApart = vatExplains && scenario?.agentCode === "MG";
  add(
    G_BD,
    vatApart ? "El reparto de la tarifa + el IVA la suma completa (MoneyGram: el IVA va aparte del reparto)" : "El reparto de la tarifa la suma completa (gastos + intermediario + captador + matriz)",
    money(tarifa, "USD"),
    vatApart ? `${money(exento)} + ${money(interm)} + ${money(sucursal)} + ${money(matriz)} + IVA ${money(vatUsd)} = ${money(clean(parts + vatUsd), "USD")}` : `${money(exento)} + ${money(interm)} + ${money(sucursal)} + ${money(matriz)} = ${money(parts, "USD")}`,
    near(parts, tarifa, 0.005) || vatApart ? "OK" : vatExplains ? "REVISAR" : "NOK",
    "Regla R12 (RULE_CHANGES) · prueba V6",
    {
      note: vatApart ? `Con MoneyGram el IVA (${money(vatUsd, "USD")}) va aparte del reparto, según el desarrollador (2026-12-02): ${money(parts, "USD")} + ${money(vatUsd, "USD")} = ${money(tarifa, "USD")}.` : vatExplains ? `El giro informa el IVA aparte (${money(vatUsd, "USD")}) y con él suma la tarifa, pero el agente no es MoneyGram: por confirmar con el desarrollador.` : undefined,
      short: vatExplains && !vatApart ? "El reparto suma la tarifa solo con el IVA aparte" : "El reparto no suma la tarifa",
    }
  );
  if (tarifa === 0) {
    add(G_BD, "Con tarifa 0: captador en 0 y matriz negativa igual a los gastos", `captador 0 · matriz ${money(clean(-(exento + interm)), "USD")}`, `captador ${money(sucursal)} · matriz ${money(matriz, "USD")}`, sucursal === 0 && near(matriz, -(exento + interm), 0.005) ? "OK" : "NOK", "Caso C-T01 (PRUEBAS.md) · regla R12", { short: "El reparto con tarifa 0 no sigue la regla" });
  }
  const closing = clean(total - excessUsd);
  // MoneyGram (agente integrado): el `create` no trae `collectionAmountUSD`; lo recaudado es lo que cobró la orden
  const collectedUsd = created.collectionAmountUSD ?? Number((conf.collectionDetails as { amount?: string | number }[] | undefined)?.[0]?.amount);
  add(G_BD, `Giro + tarifa${excessUsd ? " − excedente" : ""} = lo recaudado en USD`, money(Number(collectedUsd), "USD"), money(closing, "USD"), near(closing, Number(collectedUsd), 0.005) ? "OK" : "NOK", "Cierre del giro (RULE_CHANGES §3)", { short: "El giro no cierra con lo recaudado" });
  // En un giro hecho a mano no hay `create` de la aplicación: la comparación es contra la pantalla (más abajo, con V8)
  if (!manual) {
    const pairs: [string, number, number][] = [
      ["giro", giro, Number(created.usdTransferAmount)],
      ["tarifa", tarifa, Number(created.collectedFee)],
      ["matriz", matriz, Number(created.usdParentCompanyComission)],
      ["captador", sucursal, Number(created.usdCollectingAgentComission)],
      ["gastos", exento, Number(created.usdTransferFee)],
      ["intermediario", interm, Number(created.usdIntermediaryCommission ?? 0)],
    ];
    const diffs = pairs.filter(([, db, ap]) => !near(db, ap, 0.005));
    add(G_BD, "Los montos del giro en la BD son los mismos que creó la aplicación", pairs.map(([k, , ap]) => `${k} ${num(ap)}`).join(" · "), pairs.map(([k, db]) => `${k} ${num(db)}`).join(" · "), diffs.length ? "NOK" : "OK", "Cruce BD ↔ aplicación", { note: diffs.length ? `Difieren: ${diffs.map(([k]) => k).join(", ")}.` : undefined, short: "Montos del giro distintos entre BD y aplicación" });
    add(G_BD, "El tipo de cambio de venta de la BD es el de la cotización", num(Number(created.exchangeRate)), num(dec(giroRow.TipoCambioVenta)), near(dec(giroRow.TipoCambioVenta), Number(created.exchangeRate), 0.005) ? "OK" : "NOK", "Cruce BD ↔ aplicación", { short: "TC de venta distinto entre BD y cotización" });
  }

  // ---- A (cont.). Montos persistidos en ACW (V8): Negocio.vGiroMontos ----
  let cargoMedioPago: number | undefined;
  if (v8) {
    const hasRow = Object.keys(v8).length > 1;
    // Agente integrado (MoneyGram, cotización externa): el giro queda con respaldo y sin montos persistidos (C-RS03)
    const integrated = scenario?.agentCode === "MG";
    add(G_BD, integrated ? "V8: agente integrado (MoneyGram): el giro queda con respaldo (EsRespaldo = 1), sin montos persistidos" : "V8: el giro tiene sus montos persistidos y no está en respaldo (EsRespaldo = 0)", integrated ? "EsRespaldo 1" : "EsRespaldo 0", hasRow ? `EsRespaldo ${v8.EsRespaldo ?? "—"}` : "sin fila en Negocio.vGiroMontos", hasRow && v8.EsRespaldo === (integrated ? "1" : "0") ? "OK" : "NOK", integrated ? "Caso C-RS03 (PRUEBAS.md) · Negocio.vGiroMontos" : "Prueba V8 (PRUEBAS.md) · Negocio.vGiroMontos", { short: integrated ? "El giro de un agente integrado no quedó con respaldo" : "Sin montos persistidos o en respaldo (EsRespaldo distinto de 0)" });
    if (hasRow && !integrated) {
      const p = (k: string): number => dec(v8[k]);
      const rb2 = (x: number): number => roundHalfEven(x * 100) / 100;
      const persisted: [string, number, number, number][] = [
        ["giro", giro, p("MontoGiroUSD"), 0.005],
        ["tarifa", tarifa, p("TarifaUSD"), 0.005],
        ["matriz", matriz, p("ComisionMatrizUSD"), 0.005],
        ["captador", sucursal, p("ComisionCaptadorUSD"), 0.005],
        ["intermediario", interm, p("ComisionIntermediarioUSD"), 0.005],
        ["gastos", exento, p("GastoTransferenciaUSD"), 0.005],
        ["TC de venta", dec(giroRow.TipoCambioVenta), p("TipoCambioGiro"), 0.005],
        // En un giro hecho a mano la recaudación en USD sale de la misma fila de V8: compararla no aporta
        ...(manual ? [] : [["recaudación USD", Number(created.collectionAmountUSD), p("MontoRecaudacionUSD"), 0.005] as [string, number, number, number]]),
        ["recaudación CLP", Number(created.collectionAmountCLP), p("MontoRecaudacionCLP"), 1],
      ];
      const pDiffs = persisted.filter(([, a, b, tol]) => !near(a, b, tol));
      add(G_BD, `Los montos persistidos (ACW) son los mismos del giro y de ${appName}`, persisted.map(([k, a]) => `${k} ${num(a)}`).join(" · "), persisted.map(([k, , b]) => `${k} ${num(b)}`).join(" · "), pDiffs.length ? "NOK" : "OK", `Negocio.vGiroMontos ↔ Negocio.giro y ${manual ? "pantalla" : "create de la aplicación"}`, { note: pDiffs.length ? `Difieren: ${pDiffs.map(([k]) => k).join(", ")}.` : undefined, short: `Montos persistidos distintos del giro o de la aplicación (${pDiffs.map(([k]) => k).join(", ")})` });

      const tc = p("TipoCambioGiro");
      const [gastos, inter, tar, ex, af, afC] = [p("GastoTransferenciaUSD"), p("ComisionIntermediarioUSD"), p("TarifaUSD"), p("ExentoDTEUSD"), p("AfectoDTEUSD"), p("AfectoDTECLP")];
      const clpEntered = v8.MonedaIngresada === "CLP";
      const rels: [string, boolean][] = [
        ["tarifa = gastos + intermediario + captador + matriz", near(tar, clean(gastos + inter + p("ComisionCaptadorUSD") + p("ComisionMatrizUSD")), 0.005)],
        ["exento = el menor entre (gastos + intermediario) y la tarifa", near(ex, Math.min(clean(gastos + inter), tar), 0.005)],
        ["afecto = tarifa − exento", near(af, clean(tar - ex), 0.005)],
        ["exento + afecto = tarifa en CLP (±1)", near(clean(p("ExentoDTECLP") + afC), p("TarifaCLP"), 1)],
        ["IVA USD = afecto − RB(afecto / 1,19)", near(p("IvaDTEUSD"), clean(af - rb2(af / 1.19)), 0.005)],
        ["IVA CLP = afecto − RB(afecto / 1,19) (±1)", near(p("IvaDTECLP"), afC - roundHalfEven(afC / 1.19), 1)],
        ["recaudación USD = giro + tarifa − excedente", near(p("MontoRecaudacionUSD"), clean(p("MontoGiroUSD") + tar - excessUsd), 0.005)],
        ["recaudación CLP = giro CLP + tarifa CLP − excedente (±1)", near(p("MontoRecaudacionCLP"), p("MontoGiroCLP") + p("TarifaCLP") - excessClp, 1)],
        ["giro CLP = RB(giro USD × TC) (±1)", near(p("MontoGiroCLP"), roundHalfEven(p("MontoGiroUSD") * tc), 1)],
        [clpEntered ? "tarifa CLP ≈ RB(tarifa USD × TC), con el ajuste de hasta 11 CLP de un monto en CLP (R5)" : "tarifa CLP = RB(tarifa USD × TC) (±1)", near(p("TarifaCLP"), roundHalfEven(tar * tc), clpEntered ? 11 : 1)],
      ];
      const relBad = rels.filter(([, ok]) => !ok).map(([k]) => k);
      add(G_BD, "Los montos persistidos cuadran entre sí (reparto, exento, afecto, IVA, recaudación, pesos)", `se cumplen las ${rels.length} relaciones`, relBad.length ? `no se cumple: ${relBad.join("; ")}` : `se cumplen las ${rels.length}`, relBad.length ? "NOK" : "OK", "Reglas R4, R5, R11 y R12 (RULE_CHANGES) · Negocio.vGiroMontos", { note: relBad.length ? undefined : `Relaciones comprobadas: ${rels.map(([k]) => k).join("; ")}.`, short: `Montos persistidos que no cuadran entre sí (${relBad.length})` });

      if (girosMontos) {
        // Los montos que guarda BD Giros (API.GiroMontos) deben ser los mismos que los de ACW (Negocio.vGiroMontos).
        const hasGiros = girosMontos.EnGiroMontos === "1";
        const shared = V8_COLS.filter((c) => c in girosMontos && !["IdNegocio", "CodigoGiroAFEX"].includes(c));
        const same = (a: string | undefined, b: string | undefined): boolean => {
          const [x, y] = [(a ?? "").trim(), (b ?? "").trim()];
          return x !== "" && y !== "" && !Number.isNaN(Number(x)) && !Number.isNaN(Number(y)) ? Number(x) === Number(y) : x === y;
        };
        const gDiffs = hasGiros ? shared.filter((c) => !same(v8[c], girosMontos[c])) : [];
        add(G_BD, "Los montos de BD Giros (API.GiroMontos) son los mismos que los de ACW (Negocio.vGiroMontos)", `${shared.length} campos de ACW`, !hasGiros ? "sin fila en API.GiroMontos" : gDiffs.length ? `difieren: ${gDiffs.map((c) => `${c} (ACW ${v8[c]} · Giros ${girosMontos[c]})`).join("; ")}` : `los ${shared.length} campos iguales`, hasGiros && !gDiffs.length ? "OK" : "NOK", "API.GiroMontos (base Giros) ↔ Negocio.vGiroMontos (ACW)", { short: !hasGiros ? "El giro no está en API.GiroMontos (BD Giros)" : `Montos de BD Giros distintos de los de ACW (${gDiffs.join(", ")})` });
      }
      const incoming = conf.exchangeDetails?.incomingAmount;
      cargoMedioPago = p("CargoMedioPago") || undefined;
      if (manual) {
        // Lo que mostró la pantalla frente a lo persistido en ACW (R3: un solo monto en todos los pasos)
        for (const c of screenChecks(manual, v8, giroRow)) add(G_BD, c.name, c.expected, c.actual, c.ok ? "OK" : "NOK", "Pantalla de la app (capturas del usuario) ↔ Negocio.vGiroMontos y Negocio.giro · regla R3 (RULE_CHANGES)", { note: c.note, short: c.short });
      }
      if (!manual && app.action !== "REGISTER" && incoming !== undefined && incoming !== null) {
        const cargo = p("CargoMedioPago");
        add(G_BD, "El total recaudado persistido = pesos recibidos en ACW + cargo del medio de pago", `${money(Number(incoming), "CLP")} + ${money(cargo, "CLP")}`, money(p("TotalRecaudadoCLP"), "CLP"), near(p("TotalRecaudadoCLP"), Number(incoming) + cargo, 1) ? "OK" : "NOK", "Negocio.vGiroMontos · principio de un solo monto en todos los pasos", { short: "El total recaudado persistido no es lo recibido en ACW más el cargo" });
      }
    }
  }
  if (validation) {
    const fails = validation.rows.map((r) => [r.Modo, r.Falla].filter(Boolean).join(": ") || "fila sin detalle");
    add(G_BD, "V8: el giro no aparece en API.GiroMontosValidacion (BD Giros)", "sin filas", validation.rows.length ? `${validation.rows.length} fila(s): ${fails.join(" · ")}` : validation.total === 0 ? "la tabla no tiene filas" : "sin filas para este giro", validation.rows.length ? "NOK" : "OK", "Prueba V8 (PRUEBAS.md) · API.GiroMontosValidacion", { short: "El giro tiene fallas en API.GiroMontosValidacion" });
  }
  const giroStatus = worst(checks.filter((c) => c.group === G_BD).map((c) => c.verdict));

  // ---- Voucher ----
  const lines = toLines(voucherRows.filter((r) => r.IdVoucher && r.IdVoucher !== "NULL"));
  const first = voucherRows.find((r) => r.IdVoucher && r.IdVoucher !== "NULL");
  let tcUsed = "—";
  const base = { id, ...meta, giroRow, app, v8 };
  if (lines.length === 0) return { ...base, lines, voucherId: "", fechaIngreso: "", checks, status: "PENDIENTE", giroStatus, tcUsed, userId: "", preexisting: false, cargoMedioPago };
  const userId = first?.IdUsuario ?? "";
  // El cajero de otra sucursal (p. ej. Connect, usuario 3091) no es el 2070: si no es el lote y la glosa usa coma decimal («85,63 USD»), es ACW en línea
  const acwGlosa = /\d,\d{2} USD/.test(first?.GlosaVoucher ?? "");
  const generator: Generator = userId === ACW_USER ? "acw" : userId === BATCH_USER ? "lote" : userId && acwGlosa ? "acw" : "otro";
  const generatorInferred = userId !== ACW_USER && userId !== BATCH_USER && generator !== "otro";

  const sum = (f: (l: VLine) => number): number => clean(lines.reduce((a, l) => a + f(l), 0));
  const [dE, hE, dN, hN] = [sum((l) => l.dE), sum((l) => l.hE), sum((l) => l.dN), sum((l) => l.hN)];
  const vouchers = new Set(voucherRows.map((r) => r.IdVoucher));
  // «Ingresado» al crearse; «Actualizado» después del cierre de jornada (el desarrollador confirmó que esa actualización es lo esperado).
  const voucherState = first?.DescripcionEstadoVoucher ?? "";
  const afterClose = voucherState === "Actualizado";
  add(G_CUADRE, "Hay un solo voucher del negocio y está «Ingresado» (antes del cierre de jornada) o «Actualizado» (después)", "1 voucher · Ingresado o Actualizado", `${vouchers.size} voucher(s) · ${voucherState || "—"}`, vouchers.size === 1 && (voucherState === "Ingresado" || afterClose) ? "OK" : "REVISAR", `Estructura observada · ${SRC_DEV}: el cierre de jornada actualiza los vouchers`, { note: afterClose ? "Estado «Actualizado»: el cierre de jornada actualiza los vouchers y es lo esperado." : undefined, short: "Hay más de un voucher o su estado no es «Ingresado» ni «Actualizado»" });
  add(G_CUADRE, "Cuadra en USD (lo que entra = lo que sale)", `Debe ${money(dE, "USD")}`, `Haber ${money(hE, "USD")}`, near(dE, hE, 0.005) ? "OK" : "NOK", "Prueba V6 (PRUEBAS.md)", { short: "El voucher no cuadra en USD" });
  add(G_CUADRE, "Cuadra en CLP (lo que entra = lo que sale)", `Debe ${money(dN, "CLP")}`, `Haber ${money(hN, "CLP")}`, dN === hN ? "OK" : Math.abs(dN - hN) <= 1 ? "REVISAR" : "NOK", "Prueba V6 (PRUEBAS.md)", { note: dN !== hN ? "Diferencia de redondeo de 1 CLP: se deja por revisar." : undefined, short: Math.abs(dN - hN) <= 1 ? "El voucher cuadra con 1 CLP de diferencia" : "El voucher no cuadra en CLP" });

  const sale = lines.filter((l) => l.sale);
  const pos = sale.find((l) => l.account === ACC.POSICION);
  const cajaUsdSale = sale.find((l) => l.account === ACC.CAJA_USD);
  const cajaClp = sale.find((l) => l.account === ACC.CAJA_CLP);
  const ship = lines.filter((l) => !l.sale);
  const cajaShip = ship.find((l) => l.account === ACC.CAJA_USD && l.dE > 0);
  const cta = ship.find((l) => l.account === ACC.CTA_CTE);
  const com = ship.filter((l) => l.account === ACC.COMISION);
  const mixed = Array.isArray(conf.collectionDetails) && conf.collectionDetails.length > 1;
  // Pago con tarjeta (TBK / GetNet): los pesos entran por «Cta.cte. mesa Central $» (lo recibido + el cargo) y el cargo va a «Com. por liquidar TBK $»
  const isCard = app.collectForm === "TRANSBANK" || app.collectForm === "TARJETA";
  // Transferencia bancaria: los pesos entran por «Cta.cte. mesa Central $» (la transferencia aceptada en SVT), sin cargo de medio de pago
  const isWire = (SCENARIOS[id] as { collectForm?: string } | undefined)?.collectForm === "WIRE_TRANSFER";
  const ctaMesa = sale.find((l) => l.account === ACC.CTA_MESA);
  // El cargo va a «Com. por liquidar TBK $» (Transbank) o «Com. por Liquidar GNT $ Envío» (GetNet)
  const comTarjeta = lines.find((l) => l.account === (app.collectForm === "TARJETA" ? ACC.COM_GNT : ACC.COM_TBK));
  const collected = (Array.isArray(conf.collectionDetails) ? conf.collectionDetails : []) as { amount?: string | number; currency?: string }[];
  const paidClp = Number(collected.find((p) => /Peso/i.test(String(p.currency)))?.amount);
  const cashUsdPaid = Number(collected.find((p) => /D[oó]lar/i.test(String(p.currency)))?.amount);
  let saleNote: string | undefined;
  let preexNote: string | undefined;
  if (app.action === "REGISTER") {
    add(G_VENTA, "Cobro en USD («Registrar giro»): el voucher no tiene líneas de venta", "0 líneas de venta", `${sale.length} líneas de venta`, sale.length === 0 ? "OK" : "NOK", "Estructura observada · prueba V5", { short: "Tiene líneas de venta en un cobro en USD" });
  } else {
    const outgoing = Number(conf.exchangeDetails?.outgoingAmount ?? created.collectionAmountUSD);
    const incoming = Number(conf.exchangeDetails?.incomingAmount ?? created.collectionAmountCLP);
    const usdOk = !!pos && !!cajaUsdSale && near(pos.dE, outgoing, 0.005) && near(cajaUsdSale.hE, outgoing, 0.005);
    // Con tarjeta los pesos entran por la cuenta corriente de la mesa por lo que pagó el cliente (recibido + cargo)
    const clpLine = isCard || isWire ? ctaMesa : cajaClp;
    const clpExpected = isCard ? paidClp : incoming;
    const clpOk = !!clpLine && !!cajaUsdSale && clpLine.dN === clpExpected && cajaUsdSale.hN === incoming;
    const usdDiff = pos ? clean(pos.dE - outgoing) : NaN;
    const excessExplains = excessUsd > 0 && near(usdDiff, excessUsd, 0.005);
    const excessNote = excessUsd > 0 || excessClp > 0 ? ` El caso tiene un excedente de promocode de ${money(excessUsd, "USD")} (${money(excessClp, "CLP")}).${excessExplains ? " La diferencia con ACW es exactamente ese excedente: la plantilla de accounting-api arma la venta con giro + tarifa y no descuenta el excedente. Ya existía antes de AGR-13030 (según el desarrollador; el 27-11 pasó lo mismo con ZB60083364)." : ""}` : "";
    const saleShort = `La venta del voucher no coincide con ACW (voucher ${money(pos?.dE, "USD")} / ${money(clpLine?.dN, "CLP")}; ACW ${money(outgoing, "USD")} / ${money(incoming, "CLP")})`;
    // Giro manual con tarjeta: el voucher repite lo que registró ACW; la diferencia es contra lo que pagó el cliente
    const clpDiff = clpLine ? clean(paidClp - clpLine.dN) : NaN;
    const clpShort = manual && isCard && clpLine && clpDiff !== 0 ? `El voucher registra ${money(Math.abs(clpDiff), "CLP")} ${clpDiff > 0 ? "menos" : "más"} de lo que pagó el cliente (${money(paidClp, "CLP")} contra ${money(clpLine.dN, "CLP")})` : saleShort;
    if (!usdOk || !clpOk) {
      saleNote = excessNote.trim() || undefined;
      if (excessExplains && cajaClp) preexNote = `Caja Pesos +${money(clean(cajaClp.dN - incoming), "CLP")} sobre lo recaudado`;
    }
    add(G_VENTA, "Dólares vendidos: el voucher y ACW registran lo mismo", `ACW: ${money(outgoing, "USD")}`, `Voucher: Posición ${money(pos?.dE, "USD")} · Caja ${money(cajaUsdSale?.hE, "USD")}`, usdOk ? "OK" : "NOK", "Principio de RULE_CHANGES (un solo monto en todos los pasos) · pruebas V5 y V6", { note: usdOk ? undefined : `${acwSrc} registró ${money(outgoing, "USD")}.`, short: saleShort, preexisting: excessExplains });
    add(G_VENTA, manual ? "Pesos recibidos: el voucher registra lo que pagó el cliente" : "Pesos recibidos: el voucher y ACW registran lo mismo", isCard ? (manual ? `${money(paidClp, "CLP")} pagados según la pantalla (ACW: ${money(incoming, "CLP")} + cargo ${money(manual.detalle.comisionMedioPagoClp, "CLP")})` : `ACW: ${money(incoming, "CLP")} + cargo de la tarjeta = ${money(paidClp, "CLP")} cobrados`) : `ACW: ${money(incoming, "CLP")}`, `Voucher: ${isCard || isWire ? "Cta.cte. mesa Central $" : "Caja Pesos"} ${money(clpLine?.dN, "CLP")} · Caja Dólares ${money(cajaUsdSale?.hN, "CLP")}`, clpOk ? "OK" : "NOK", "Principio de RULE_CHANGES (un solo monto en todos los pasos) · pruebas V5 y V6", { note: clpOk ? undefined : `${acwSrc} registró ${money(incoming, "CLP")}${isCard ? ` y ${manual ? "la pantalla muestra un total pagado de" : "la tarjeta cobró"} ${money(paidClp, "CLP")}` : ""}.`, short: clpShort, preexisting: excessExplains });
    if (isCard) {
      // C-V03 y C-D03: el cargo cobrado va a «Com. por liquidar TBK $»; coincide con lo guardado en ACW (CargoMedioPago)
      const cargoApp = manual ? manual.detalle.comisionMedioPagoClp : clean(paidClp - incoming);
      const cargoOk = !!comTarjeta && comTarjeta.hN === cargoApp && (cargoMedioPago === undefined || cargoMedioPago === cargoApp);
      add(G_VENTA, "Comisión del medio de pago (tarjeta): el voucher registra el cargo cobrado", `${money(cargoApp, "CLP")} cobrados${cargoMedioPago !== undefined ? ` · ${money(cargoMedioPago, "CLP")} guardados en ACW` : ""}`, `Voucher: «${app.collectForm === "TARJETA" ? "Com. por Liquidar GNT $ Envío" : "Com. por liquidar TBK $"}» ${money(comTarjeta?.hN, "CLP")}`, cargoOk ? "OK" : "NOK", "Casos C-V03 y C-D03 (PRUEBAS.md) · Negocio.vGiroMontos", { short: "La comisión del medio de pago del voucher no es el cargo cobrado" });
    }
    if (cajaShip && cajaUsdSale) {
      // Los dólares que salen de Caja en la venta son los que entran en el envío: el neto debe ser 0.
      // Con cobro mixto, el cliente entrega además una parte en USD en efectivo: el neto es esa parte.
      const net = clean(cajaShip.dE - cajaUsdSale.hE);
      const netExpected = mixed && Number.isFinite(cashUsdPaid) ? cashUsdPaid : 0;
      const netOk = near(net, netExpected, 0.005);
      const netExcess = !netOk && excessUsd > 0 && near(net, excessUsd, 0.005);
      if (netExcess) preexNote = `Caja Dólares +${money(net, "USD")}`;
      add(G_VENTA, mixed ? "Caja Dólares queda en la parte pagada en USD: el envío entra completo y la venta saca solo lo vendido" : "Caja Dólares queda en 0: lo que sale en la venta es lo que entra en el envío", mixed ? money(netExpected, "USD") : "0 USD", `${net > 0 && !mixed ? "+" : ""}${money(net, "USD")}`, netOk ? "OK" : "NOK", `${SRC_DEV} · pruebas V5 y V6`, {
        note: netOk ? undefined : netExcess ? `Sobran ${money(net, "USD")} en Caja Dólares: es el excedente del promocode (${money(excessUsd, "USD")}). ACW vende lo recaudado pero registra el envío por el giro completo. Ya existía antes de AGR-13030 (según el desarrollador).` : undefined,
        short: netExcess ? `Caja Dólares queda con ${money(net, "USD")} de más (excedente del promocode)` : `Caja Dólares no queda en 0 (${money(net, "USD")})`,
        preexisting: netExcess,
      });
    }
  }

  add(G_ENVIO, "Caja Dólares del envío = giro + tarifa", money(total, "USD"), money(cajaShip?.dE, "USD"), !!cajaShip && near(cajaShip.dE, total, 0.005) ? "OK" : "NOK", "Prueba V6 (giro y tarifa iguales a los del giro)", { short: "Caja Dólares del envío distinta de giro + tarifa" });
  const glosaAmount = /([\d.,]+) USD/.exec(first?.GlosaVoucher ?? "")?.[1];
  // ACW escribe en es-CL («3.500», «98,06»); accounting-api, el número de JS («72.5»)
  const glosaNum = glosaAmount === undefined ? NaN : generator === "acw" ? dec(glosaAmount.replace(/\./g, "")) : dec(glosaAmount);
  const glosaExp = generator === "acw" ? giro : total;
  const glosaOk = near(glosaNum, glosaExp, 0.005);
  add(G_ENVIO, generator === "acw" ? "El monto escrito en la glosa = monto del giro (ACW no suma la tarifa)" : "El monto escrito en la glosa = giro + tarifa", money(glosaExp, "USD"), glosaAmount ? `${glosaAmount} USD` : "—", glosaOk ? "OK" : "REVISAR", generator === "otro" ? "Prueba V6" : `${SRC_DEV}: la glosa de ACW usa solo el giro; la de accounting-api, giro + tarifa`, { note: glosaOk ? undefined : `El monto de la glosa no es el que escribe ${GEN_LABEL[generator]}; las líneas contables sí tienen el total, así que se deja por revisar (es texto descriptivo).`, short: `El monto de la glosa no es el esperado para ${GEN_LABEL[generator]}` });
  const ctaExp = clean(total - sucursal);
  add(G_ENVIO, "Cta.Cte. Giros Central = giro + tarifa − comisión del captador", money(ctaExp, "USD"), money(cta?.hE, "USD"), !!cta && near(cta.hE, ctaExp, 0.005) ? "OK" : "NOK", "Inferido de los datos (confirmar con contabilidad)", { short: "Cta.Cte. Giros Central distinta de lo esperado" });
  const comSum = clean(com.reduce((a, l) => a + l.hE, 0));
  add(G_ENVIO, "La comisión de envío = comisión del captador del giro", money(sucursal, "USD"), money(comSum, "USD"), near(comSum, sucursal, 0.005) ? "OK" : "NOK", "Prueba V6 (reparto igual al del giro)", { short: "La comisión del voucher no es la del captador" });
  add(G_ENVIO, "Una sola línea de comisión (sin línea de tarifa cero duplicada)", "1 línea", `${com.length} línea(s)`, com.length === 1 ? "OK" : "NOK", "Casos C-T01 y C-V06 (PRUEBAS.md)", { note: tarifa === 0 && com.length === 1 ? "Con tarifa 0 la línea existe, con montos en 0, y no se repite." : undefined, short: "Línea de comisión duplicada o ausente" });

  const candidates: [string, number][] = [["observado", tcObs], ["compra", tcCompra]];
  const matched = cajaShip ? candidates.find(([, tc]) => Math.abs(cajaShip.dN - roundHalfEven(cajaShip.dE * tc)) <= 1) : undefined;
  tcUsed = matched ? `${num(matched[1])} (${matched[0]})` : "ninguno";
  // Mientras está «Ingresado», el TC depende de quién generó el voucher (no del país): ACW en línea → compra; accounting-api en lote → observado.
  // Tras el cierre de jornada («Actualizado») el envío de ACW en línea quedó a observado: así se vio en los datos del 2026-12-01.
  const tcExpected = afterClose ? "observado" : generator === "acw" ? "compra" : generator === "lote" ? "observado" : undefined;
  const tcVerdict: Verdict = !matched ? "NOK" : tcExpected === undefined || matched[0] !== tcExpected ? "REVISAR" : "OK";
  add(G_TC, `El envío usa el TC ${tcExpected ?? "observado o de compra"} del giro (${GEN_LABEL[generator]})`, tcExpected === "compra" ? `compra ${num(tcCompra)}` : tcExpected === "observado" ? `observado ${num(tcObs)}` : `observado ${num(tcObs)} o compra ${num(tcCompra)}`, matched ? `${num(matched[1])} (${matched[0]})` : `${num(cajaShip ? clean(cajaShip.dN / (cajaShip.dE || 1)) : NaN)}`, tcVerdict, afterClose ? `${SRC_DEV}: el cierre de jornada actualiza el T/C del envío (en los datos queda el observado)` : tcExpected ? `${SRC_DEV}: ACW calcula el envío a TC compra; accounting-api, a TC observado` : "Caso C-V05 (PRUEBAS.md)", { note: tcVerdict === "REVISAR" ? (tcExpected ? `El envío usa el TC ${matched?.[0]}, que es el del otro generador.` : `No se pudo determinar el generador (usuario ${userId || "—"}): confirmar la regla.`) : undefined, short: tcVerdict === "REVISAR" ? `El TC del envío (${matched?.[0]}) no es el que corresponde a ${GEN_LABEL[generator]}` : "El TC del envío no es el del giro" });
  const tc = matched?.[1] ?? tcObs;
  const nacional: [string, VLine | undefined, "d" | "h"][] = [["Caja Dólares", cajaShip, "d"], ["Cta.Cte. Giros Central", cta, "h"], ["Comisión", com[0], "h"]];
  const rows = nacional.map(([label, line, side]) => {
    const ext = line ? (side === "d" ? line.dE : line.hE) : NaN;
    const nac = line ? (side === "d" ? line.dN : line.hN) : NaN;
    const exp = roundHalfEven(ext * tc);
    return { label, exp, nac, diff: Math.abs(nac - exp) };
  });
  const offRows = rows.filter((r) => r.diff >= 1);
  const off = offRows.map((r) => r.label).join(", ");
  // accounting-api (normalizeVoucherAmounts) ajusta una sola línea en 1 CLP para que debe = haber: es normal en el lote.
  const envioBalanced = !!cajaShip && !!cta && cajaShip.dN === clean(cta.hN + com.reduce((a, l) => a + l.hN, 0));
  const absorbed = generator === "lote" && offRows.length === 1 && offRows[0]?.diff === 1 && envioBalanced && dN === hN;
  const rowsVerdict: Verdict = absorbed ? "OK" : worst(rows.map((r) => (Number.isNaN(r.diff) ? "NOK" : r.diff === 0 ? "OK" : r.diff <= 1 ? "REVISAR" : "NOK")));
  const absorbedLine = absorbed ? off : undefined;
  add(G_TC, "Los pesos de cada línea = dólares × tipo de cambio (redondeo bancario)", rows.map((r) => `${r.label} ${num(r.exp)}`).join(" · "), rows.map((r) => `${r.label} ${num(r.nac)}`).join(" · "), rowsVerdict, absorbed ? `${SRC_DEV}: el lote ajusta una línea para que debe = haber` : "Reglas R2 y R12 (RULE_CHANGES): ±1 CLP se revisa", { note: absorbed ? `${off} queda 1 CLP distinta de dólares × TC: es el ajuste de cuadre de accounting-api (normalizeVoucherAmounts), que absorbe el peso en una línea para que el voucher cuadre.` : rowsVerdict === "REVISAR" ? `Diferencia de 1 CLP en: ${off}. El voucher cuadra: es redondeo por línea.` : undefined, short: rowsVerdict === "REVISAR" ? `Redondeo de 1 CLP en: ${off}` : `Pesos de una línea distintos de dólares × TC (${off})` });

  // La pantalla de ACW (captura del usuario) debe mostrar el mismo voucher que el export SQL
  const screenVoucher = SCREEN[id];
  if (screenVoucher && screenVoucher.lineas.some((l) => l.glosa.includes(giroRow.CodigoGiroAFEX)) && (!screenVoucher.estado || screenVoucher.estado === voucherState)) {
    const rowsV = voucherRows.filter((r) => r.IdVoucher && r.IdVoucher !== "NULL");
    for (const c of compareScreenVoucher(screenVoucher, lines, rowsV, giroRow.IdNegocio)) add(G_PANT, c.name, c.expected, c.actual, c.ok ? "OK" : "NOK", "Pantalla de ACW (capturas del usuario) ↔ Contabilidad.VVoucher", { note: c.note, short: c.short });
  }

  // Si el `confirm` se cortó (net::ERR_FAILED a ~29 s, conocido: troubleshooting.md) la aplicación no devolvió el negocio ni los montos y el giro
  // quedó recaudado igual (el servicio lo confirma): lo que dependía de esa respuesta no se puede comprobar, así que queda «por revisar» y no NOK.
  if (!app.manual && !app.conf && app.service?.collected) {
    const needsConfirm = ["El negocio de la BD es el mismo que registró la aplicación", "Giro + tarifa = lo recaudado en USD", "Dólares vendidos: el voucher y ACW registran lo mismo", "Pesos recibidos: el voucher y ACW registran lo mismo", "Comisión del medio de pago (tarjeta): el voucher registra el cargo cobrado"];
    for (const c of checks) {
      if (c.verdict === "NOK" && needsConfirm.includes(c.name)) {
        c.verdict = "REVISAR";
        c.note = [c.note, "El `confirm` de la aplicación se cortó (ERR_FAILED a ~29 s) y no devolvió el negocio ni los montos; el servicio de remesas muestra el giro recaudado en ACW. No se puede comparar con la aplicación: se comprueba con las pantallas de ACW."].filter(Boolean).join(" ");
      }
    }
  }
  const status = worst(checks.filter((c) => c.group !== G_BD).map((c) => c.verdict));
  const nokChecks = checks.filter((c) => c.group !== G_BD && c.verdict === "NOK");
  const preexisting = status === "NOK" && nokChecks.length > 0 && nokChecks.every((c) => c.preexisting);
  return { ...base, lines, voucherId: first?.IdVoucher ?? "", fechaIngreso: (first?.FechaIngreso ?? "").slice(0, 19), checks, status, giroStatus, tcUsed, saleNote, generator, generatorInferred, userId, preexisting, preexNote, absorbedLine, cargoMedioPago, voucherState: first?.DescripcionEstadoVoucher };
}

// ------------------------------------------------------------------ HTML ------------------------------------------------------------------

const STATUS_LABEL: Record<Status, string> = { OK: "OK", REVISAR: "Por revisar", NOK: "NOK", PENDIENTE: "Voucher pendiente" };
const STATUS_HELP: Record<Status, string> = {
  OK: "Todo lo que se comprobó coincide.",
  REVISAR: "No es un error comprobado: falta confirmar una regla o es una diferencia de redondeo de 1 CLP.",
  NOK: "Hay una diferencia real frente a lo que registró otro sistema.",
  PENDIENTE: "El voucher todavía no existe: el proceso por lotes no lo ha generado.",
};
const TONE: Record<Status, string> = { OK: "ok", REVISAR: "warn", NOK: "ko", PENDIENTE: "na" };
const pill = (v: Status): string => `<span class="pill ${TONE[v]}">${STATUS_LABEL[v]}</span>`;

/** Resumen de una línea de lo que pasó en un caso, para la tabla general. */
function reasonParts(r: CaseResult): string[] {
  const shorts = (list: VCheck[]): string[] => [...new Set(list.filter((c) => c.verdict !== "OK").map((c) => c.short ?? c.name))];
  const bd = shorts(r.checks.filter((c) => c.group === G_BD)).map((s) => `BD: ${s}`);
  const vo = shorts(r.checks.filter((c) => c.group !== G_BD));
  if (r.status === "PENDIENTE") return ["El proceso por lotes aún no genera el voucher.", ...bd];
  const all = [...bd, ...vo];
  if (r.preexisting) all.push("Ya existía antes de AGR-13030 (según el desarrollador)");
  return all.length ? all : ["Todo coincide."];
}

function checksTable(list: VCheck[]): string {
  let group = "";
  const body = list
    .map((c) => {
      const head = c.group !== group ? `<tr class="grp"><th colspan="5">${esc(c.group)}</th></tr>` : "";
      group = c.group;
      const cls = c.verdict === "NOK" ? "bad" : c.verdict === "REVISAR" ? "rev" : "";
      return `${head}<tr class="${cls}"><td>${esc(c.name)}${c.note ? `<div class="note">${esc(c.note)}</div>` : ""}</td><td class="n">${esc(c.expected)}</td><td class="n">${esc(c.actual)}</td><td class="c">${pill(c.verdict)}</td><td class="note">${esc(c.source)}</td></tr>`;
    })
    .join("");
  return `<div class="scroll"><table class="checks"><colgroup><col><col class="w"><col class="w"><col class="r"><col class="w"></colgroup><thead><tr><th>Qué se comprueba</th><th class="n">Esperado</th><th class="n">Obtenido</th><th class="c">Resultado</th><th>De dónde sale el criterio</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function linesTable(lines: VLine[]): string {
  const t = (f: (l: VLine) => number) => lines.reduce((a, l) => a + f(l), 0);
  const body = lines
    .map((l) => `<tr class="${l.sale ? "sale" : ""}"><td class="c">${l.n}</td><td>${esc(l.description)}<div class="note"><span class="mono">${esc(l.account)}</span> · ${esc(l.sale ? "Venta de dólares" : "Envío del giro")}</div></td><td class="n">${l.dE ? num(l.dE) : "·"}</td><td class="n">${l.hE ? num(l.hE) : "·"}</td><td class="n">${l.dN ? num(l.dN) : "·"}</td><td class="n">${l.hN ? num(l.hN) : "·"}</td></tr>`)
    .join("");
  const foot = `<tr class="grp"><th colspan="2">Totales (deben ser iguales: debe = haber)</th><th class="n">${num(clean(t((l) => l.dE)))}</th><th class="n">${num(clean(t((l) => l.hE)))}</th><th class="n">${num(t((l) => l.dN))}</th><th class="n">${num(t((l) => l.hN))}</th></tr>`;
  return `<div class="scroll"><table><thead><tr><th class="c">Línea</th><th>Cuenta contable</th><th class="n">Debe USD</th><th class="n">Haber USD</th><th class="n">Debe CLP</th><th class="n">Haber CLP</th></tr></thead><tbody>${body}${foot}</tbody></table></div>`;
}

function giroTable(r: CaseResult): string {
  const g = r.giroRow;
  const m = r.app.manual;
  if (m) {
    const v = r.v8 ?? {};
    const differs = (a: number, b: number): boolean => Math.abs(a - b) > 0.005;
    const rows: [string, string, string, boolean][] = [
      ["Monto a recibir", `${num(m.cotizacion.recibe)} ${m.cotizacion.monedaRecibe}`, `${num(dec(v.MontoRecibir))} ${v.MonedaRecibir ?? ""}`.trim(), differs(m.cotizacion.recibe, dec(v.MontoRecibir))],
      ["Envía (monto ingresado)", money(m.cotizacion.envia, "CLP"), money(dec(v.MontoIngresado), "CLP"), differs(m.cotizacion.envia, dec(v.MontoIngresado))],
      ["Envío en pesos (Envías del Detalle)", money(m.detalle.envias, "CLP"), money(dec(v.MontoGiroCLP), "CLP"), differs(m.detalle.envias, dec(v.MontoGiroCLP))],
      ["Tarifa en pesos", money(m.detalle.tarifaClp, "CLP"), money(dec(v.TarifaCLP), "CLP"), differs(m.detalle.tarifaClp, dec(v.TarifaCLP))],
      ["Comisión del medio de pago", money(m.detalle.comisionMedioPagoClp, "CLP"), money(dec(v.CargoMedioPago), "CLP"), differs(m.detalle.comisionMedioPagoClp, dec(v.CargoMedioPago))],
      ["Total pagado", money(m.detalle.totalAPagar, "CLP"), money(dec(v.TotalRecaudadoCLP), "CLP"), differs(m.detalle.totalAPagar, dec(v.TotalRecaudadoCLP))],
      ["Tipo de cambio de venta", m.cotizacion.tcUsdClp !== undefined ? num(m.cotizacion.tcUsdClp) : "—", `${g.TipoCambioVenta} (giro) · ${num(dec(v.TipoCambioGiro))} (persistido)`, m.cotizacion.tcUsdClp !== undefined && differs(m.cotizacion.tcUsdClp, dec(g.TipoCambioVenta))],
      ["Giro · tarifa (USD)", "—", `${g.MontoGiro} · ${g.MontoTarifaGiro} (giro) · ${num(dec(v.MontoGiroUSD))} · ${num(dec(v.TarifaUSD))} (persistido)`, false],
    ];
    return `<div class="scroll"><table><thead><tr><th>Dato</th><th class="n">Pantalla (capturas del usuario)</th><th class="n">ACW (Negocio.vGiroMontos y Negocio.giro)</th></tr></thead><tbody>${rows.map(([k, a, b, bad]) => `<tr class="${bad ? "bad" : ""}"><td>${esc(k)}</td><td class="n">${esc(a)}</td><td class="n">${esc(b)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  const c = r.app.created ?? {};
  const rows: [string, string, string][] = [
    ["Monto del giro (USD)", g.MontoGiro, num(Number(c.usdTransferAmount))],
    ["Tarifa (USD)", g.MontoTarifaGiro, num(Number(c.collectedFee))],
    ["Gastos del pagador, exento (USD)", g.MontoExento, num(Number(c.usdTransferFee))],
    ["Intermediario (USD)", g.ComisionIntermediario, num(Number(c.usdIntermediaryCommission ?? 0))],
    ["Comisión del captador / sucursal (USD)", g.MontoComisionSucursalGiro, num(Number(c.usdCollectingAgentComission))],
    ["Comisión de la matriz (USD)", g.MontoComisionMatrizGiro, num(Number(c.usdParentCompanyComission))],
    ["Tipo de cambio de venta", g.TipoCambioVenta, num(Number(c.exchangeRate))],
    ["Tipo de cambio de compra · observado", `${g.TipoCambioCompra} · ${g.TipoCambioObservado}`, "—"],
  ];
  return `<div class="scroll"><table><thead><tr><th>Dato</th><th class="n">Base de datos (Negocio.giro)</th><th class="n">Aplicación (al crear el giro)</th></tr></thead><tbody>${rows.map(([k, a, b]) => `<tr><td>${esc(k)}</td><td class="n">${esc(a)}</td><td class="n">${esc(b)}</td></tr>`).join("")}</tbody></table></div>`;
}

const EXTRA_CSS = `
:root{--warn:#9a5b00;--warn-bg:#fdf2e1}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--warn:#f0b960;--warn-bg:#352812}}
:root[data-theme="dark"]{--warn:#f0b960;--warn-bg:#352812}
html{scroll-behavior:smooth}
a{color:var(--brand,var(--ink))}
body{font-size:16px;line-height:1.6}
.wrap{max-width:1040px}
.top h1{font-size:26px}
.lead{font-size:18px;line-height:1.5;margin:4px 0 14px}
.card h2{font-size:21px;margin:0 0 8px}
.card h3{text-transform:none;letter-spacing:0;font-size:16px;color:var(--ink);margin:20px 0 8px}
.pill{font-size:13px}
.pill.warn{color:var(--warn);background:var(--warn-bg)}
.legend{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin:12px 0}
.legend div{border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:var(--bg)}
.legend p{margin:6px 0 0;font-size:14px;color:var(--mute)}
ol.steps{margin:8px 0 0;padding-left:22px}ol.steps li{margin:6px 0}
.kpis{gap:12px;margin:12px 0 4px}
.kpis button.kpi{font:inherit;color:var(--ink);text-align:left;cursor:pointer;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 18px;min-width:130px}
.kpis button.kpi:hover{border-color:var(--ink)}
.kpis button.kpi b{display:block;font-size:28px;line-height:1.2}
.kpis button.kpi span{font-size:13px;color:var(--mute)}
.kpis .k-ok b{color:var(--ok)}.kpis .k-warn b{color:var(--warn)}.kpis .k-ko b{color:var(--ko)}
.hint{font-size:13px;color:var(--mute);margin:4px 0 0}
.finding{border:1px solid var(--line);border-left:6px solid var(--na);border-radius:10px;padding:12px 16px;margin:12px 0;background:var(--bg)}
.finding.ko{border-left-color:var(--ko)}.finding.warn{border-left-color:var(--warn)}.finding.ok{border-left-color:var(--ok)}
.finding h3{margin:6px 0 4px}
.finding p{margin:6px 0}
.finding .todo{background:var(--card);border:1px dashed var(--line);border-radius:8px;padding:6px 10px}
.finding .cases a{display:inline-block;margin:2px 6px 2px 0;padding:0 8px;border:1px solid var(--line);border-radius:6px;text-decoration:none;color:var(--ink);font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}
.toolbar{position:sticky;top:0;z-index:5;background:var(--card);border-bottom:1px solid var(--line);padding:10px 0;margin:0 0 8px;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.toolbar .lbl{font-weight:600;font-size:14px}
.chip{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:5px 14px;font:inherit;font-size:14px;cursor:pointer}
.chip[aria-pressed="true"]{background:var(--ink);color:var(--card);border-color:var(--ink)}
.chip b{font-weight:700}
.toolbar input[type=search]{font:inherit;font-size:14px;padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:var(--bg);color:var(--ink);min-width:220px;flex:1;max-width:340px}
.toolbar .count{font-size:13px;color:var(--mute);margin-left:auto}
.btn{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;padding:5px 12px;font:inherit;font-size:13px;cursor:pointer}
table.cases td{vertical-align:top}
table.cases td.why{min-width:280px;font-size:14px}table.cases td.why div+div{margin-top:3px}
.why-box div+div{margin-top:3px}
table.cases td small{display:block;color:var(--mute);font-size:12px}
details.case{border:1px solid var(--line);border-radius:12px;margin:10px 0;background:var(--card)}
details.case>summary{cursor:pointer;padding:12px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
details.case>summary .t{flex:1;min-width:200px}
details.case>div{padding:0 18px 18px}
.why-box{border-left:4px solid var(--line);padding:6px 12px;margin:6px 0 12px;background:var(--bg);border-radius:0 8px 8px 0}
dl.facts{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:8px 0}
dl.facts dt{color:var(--mute)}
tr.bad td{background:var(--ko-bg)}
tr.rev td{background:var(--warn-bg)}
tr.sale td{background:transparent}
img.shot{max-width:100%;height:auto;border:1px solid var(--line);border-radius:8px}
details.more{margin:4px 0 8px}details.more>summary{cursor:pointer;color:var(--mute);font-size:13px}details.more>p{margin:6px 0 0;padding:8px 12px;border-left:3px solid var(--line);font-size:14px;color:var(--mute)}
details.ref{border:1px solid var(--line);border-radius:10px;margin:10px 0;background:var(--bg)}
details.ref>summary{cursor:pointer;padding:10px 14px;font-weight:600}
details.ref>div{padding:0 16px 14px}
dl.gl{display:grid;grid-template-columns:max-content 1fr;gap:6px 18px}
dl.gl dt{font-weight:600}
@media (max-width:640px){.top h1{font-size:22px}.lead{font-size:16px}.toolbar input[type=search]{max-width:none}}
`;

const SCRIPT = `
(function(){
  var filter='all', q='';
  var items=document.querySelectorAll('[data-status]');
  var chips=document.querySelectorAll('button.chip');
  var shown=document.getElementById('shown');
  function apply(){
    var rows=0, total=0;
    items.forEach(function(el){
      var okS=filter==='all'||el.getAttribute('data-status')===filter||(filter==='connect'&&el.getAttribute('data-group')==='connect');
      var okQ=!q||(el.getAttribute('data-q')||'').indexOf(q)>-1;
      el.style.display=(okS&&okQ)?'':'none';
      if(el.tagName==='TR'){total++; if(okS&&okQ) rows++;}
    });
    chips.forEach(function(c){c.setAttribute('aria-pressed',c.getAttribute('data-f')===filter?'true':'false');});
    if(shown) shown.textContent='Mostrando '+rows+' de '+total+' casos';
  }
  document.querySelectorAll('[data-f]').forEach(function(b){b.addEventListener('click',function(){
    filter=b.getAttribute('data-f'); apply();
    if(b.classList.contains('kpi')){var t=document.getElementById('casos'); if(t) t.scrollIntoView();}
  });});
  var s=document.getElementById('buscar');
  if(s) s.addEventListener('input',function(){q=s.value.trim().toLowerCase(); apply();});
  document.querySelectorAll('[data-expand]').forEach(function(b){b.addEventListener('click',function(){
    var open=b.getAttribute('data-expand')==='1';
    document.querySelectorAll('details.case').forEach(function(d){ if(d.style.display!=='none') d.open=open; });
  });});
  function openCase(id){var d=document.getElementById(id); if(d&&d.tagName==='DETAILS'){d.style.display=''; d.open=true; d.scrollIntoView();}}
  document.querySelectorAll('a[data-case]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault(); openCase(a.getAttribute('data-case'));});});
  if(location.hash) openCase(location.hash.slice(1));
  apply();
})();`;

interface Finding {
  tone: "ko" | "warn" | "na" | "ok";
  tag: string;
  title: string;
  /** Una o dos frases claras: qué pasó. */
  what: string;
  /** Contexto y cifras de apoyo; se muestra plegado. */
  detail?: string;
  todo: string;
  cases: string[];
}

function render(results: CaseResult[], css: string, valTotal?: number): string {
  const count = (s: Status) => results.filter((r) => r.status === s).length;
  const withV = results.filter((r) => r.lines.length > 0);
  const awaitingBd = results.filter((r) => (!r.giroRow.IdGiro || r.giroRow.IdGiro === "NULL") && r.app.service?.collected);
  const pending = results.filter((r) => r.status === "PENDIENTE" && !awaitingBd.includes(r));
  const giroNok = results.filter((r) => r.giroStatus !== "OK");
  const nok = results.filter((r) => r.status === "NOK");
  const noGiro = results.filter((r) => (!r.giroRow.IdGiro || r.giroRow.IdGiro === "NULL") && !r.app.service?.collected);
  const preex = nok.filter((r) => r.preexisting);
  const manualRes = results.filter((r) => r.app.manual);
  const nokNew = nok.filter((r) => !r.preexisting && !noGiro.includes(r) && !r.app.manual);
  const acw = withV.filter((r) => r.generator === "acw");
  const lote = withV.filter((r) => r.generator === "lote");
  const otros = withV.filter((r) => r.generator === "otro");
  const round1 = results.filter((r) => r.checks.some((c) => c.group === G_TC && c.name.startsWith("Los pesos de cada línea") && c.verdict === "REVISAR"));
  const absorbed = results.filter((r) => r.absorbedLine);
  const glosaOff = results.filter((r) => r.checks.some((c) => c.name.startsWith("El monto escrito en la glosa") && c.verdict === "REVISAR"));
  const tcOff = results.filter((r) => r.checks.some((c) => c.group === G_TC && c.name.startsWith("El envío usa el TC") && c.verdict === "REVISAR"));
  const lastProcessed = [...withV].sort((a, b) => Number(b.giroRow.IdGiro) - Number(a.giroRow.IdGiro))[0];
  const firstPending = [...pending].sort((a, b) => Number(a.giroRow.IdGiro) - Number(b.giroRow.IdGiro))[0];
  const idsOf = (list: CaseResult[]) => list.map((r) => r.id).join(", ");
  // ¿Los giros con voucher son un rango contiguo (por número de giro)?
  const seq = withV.map((r) => Number(/(\d+)$/.exec(r.giroRow.CodigoGiroAFEX)?.[1] ?? NaN)).sort((a, b) => a - b);
  const contiguous = seq.length > 0 && !seq.some(Number.isNaN) && (seq[seq.length - 1] ?? 0) - (seq[0] ?? 0) + 1 === seq.length;
  const glosaFmt = (list: CaseResult[]) => {
    const f = { coma: 0, punto: 0, entero: 0 };
    for (const r of list) {
      const m = /([\d.,]+) USD/.exec(r.lines[0]?.glosa ?? "")?.[1] ?? "";
      f[m.includes(",") ? "coma" : m.includes(".") ? "punto" : "entero"]++;
    }
    return f;
  };
  const fAcw = glosaFmt(acw);
  const fLote = glosaFmt(lote);
  const tcObsEx = dec(results[0]?.giroRow.TipoCambioObservado ?? "");
  const tcCompraEx = dec(results[0]?.giroRow.TipoCambioCompra ?? "");

  // ---- Hallazgos, de lo más importante a lo menos: primero una frase clara; el detalle va aparte ----
  const findings: Finding[] = [];
  if (preex.length) {
    const viaLote = preex.filter((r) => r.generator === "lote").map((r) => `${r.id} (${r.preexNote ?? "venta de más"})`);
    const viaAcw = preex.filter((r) => r.generator === "acw").map((r) => `${r.id} (${r.preexNote ?? "Caja Dólares de más"})`);
    findings.push({
      tone: "ko",
      tag: "Diferencia real (NOK) · preexistente",
      title: "El costo del promocode (excedente) no va a ninguna cuenta de gasto",
      what: "Cuando un promocode deja excedente, ese dinero queda como sobrante en las cajas del voucher. Según el desarrollador ya ocurría antes de AGR-13030: ningún generador lo manda a una cuenta de gasto.",
      detail: [
        viaLote.length ? `En el lote se ve como venta de más (la plantilla arma la venta con giro + tarifa): ${viaLote.join("; ")}.` : "",
        viaAcw.length ? `En ACW en línea se ve como Caja Dólares de más (el envío registra el giro completo y la venta solo lo recaudado): ${viaAcw.join("; ")}.` : "",
        preex.some((r) => r.id === "CP024") ? "CP024 repite lo que ya pasó el 27-11 con ZB60083364." : "",
      ].filter(Boolean).join(" "),
      todo: "Ticket aparte para Contabilidad: definir en qué cuenta se registra el costo del promocode. No bloquea AGR-13030.",
      cases: preex.map((r) => r.id),
    });
  }
  for (const r of nokNew) {
    const bad = r.checks.filter((c) => c.verdict === "NOK" && c.group !== G_BD);
    const shorts = [...new Set(bad.map((c) => c.short ?? c.name))].join(". ");
    const notes = [...new Set(bad.map((c) => c.note).filter((n): n is string => !!n))].join(" ");
    findings.push({
      tone: "ko",
      tag: "Diferencia real (NOK)",
      title: `${r.id}: el voucher no coincide con lo que registró ACW`,
      what: `${shorts}.`,
      detail: r.saleNote ?? notes,
      todo: "Confirmar con el desarrollador si es intencional.",
      cases: [r.id],
    });
  }
  if (manualRes.length) {
    // ¿El total recaudado persistido es recaudación + cargo en los giros automatizados? (CP035, cobro mixto, no aplica)
    const auto = results.filter((r) => !r.app.manual && r.v8 && r.v8.EsRespaldo === "0" && Array.isArray(r.app.conf?.collectionDetails) && r.app.conf.collectionDetails.length === 1);
    const autoHold = auto.filter((r) => dec(r.v8?.TotalRecaudadoCLP) === dec(r.v8?.MontoRecaudacionCLP) + dec(r.v8?.CargoMedioPago));
    const gap = manualRes.filter((r) => r.checks.some((c) => c.group === G_BD && c.name.startsWith("El total pagado de la pantalla") && c.verdict === "NOK"));
    const girosSame = manualRes.every((r) => r.checks.some((c) => c.name.startsWith("Los montos de BD Giros") && c.verdict === "OK"));
    if (gap.length) {
      const fixedIds = manualRes.filter((r) => !gap.includes(r) && /repetición/.test(r.name) && r.checks.some((c) => c.name.startsWith("El total pagado de la pantalla") && c.verdict === "OK")).map((r) => r.id);
      const lack = (r: CaseResult): number => clean((r.app.manual?.detalle.totalAPagar ?? 0) - dec(r.v8?.TotalRecaudadoCLP));
      const recalcAll = gap.every((r) => roundHalfEven(dec(r.v8?.MontoRecaudacionUSD) * dec(r.v8?.TipoCambioGiro)) === clean(dec(r.v8?.TotalRecaudadoCLP) - dec(r.v8?.CargoMedioPago)));
      findings.push({
        tone: "ko",
        tag: "Diferencia real (NOK) · defecto de implementación",
        title: "Giros de Connect: ACW registra menos pesos de los que pagó el cliente",
        what: `${gap.map((r) => `${r.id}: ${money(lack(r), "CLP")} menos (pagó ${money(r.app.manual?.detalle.totalAPagar, "CLP")}, ACW registró ${money(dec(r.v8?.TotalRecaudadoCLP), "CLP")})`).join(" · ")}. El voucher repite lo que registró ACW, así que hereda la diferencia.`,
        detail: `El monto cotizado que ACW guardó (MontoRecaudacionCLP) sí coincide con la pantalla; lo que difiere es la venta de dólares.${recalcAll ? " ACW la registra como dólares × tipo de cambio de venta (redondeado) y no como el monto cotizado." : ""} En ${autoHold.length} de los ${auto.length} giros automatizados con V8 (sin CP035, cobro mixto) el total recaudado sí es recaudación + cargo: la diferencia aparece solo en el flujo de Connect.${girosSame ? " BD Giros (API.GiroMontos) trae los mismos valores que ACW: la diferencia nace en ACW, no en la sincronización." : ""} Regla de RULE_CHANGES: los montos se calculan una sola vez, en la cotización, y todos los pasos los leen. Qué cobró realmente Webpay no se pudo verificar.`,
        todo: fixedIds.length
          ? `Defecto de implementación confirmado por el desarrollador (2026-12-02) y corregido en remittance-api (quoteExchange): la repetición ${fixedIds.join(", ")} el mismo día coincide con la pantalla. ${gap.map((r) => r.id).join(", ")} quedan como evidencia de antes de la corrección.`
          : "Defecto de implementación confirmado por el desarrollador (2026-12-02): el flujo de Connect no usa el total persistido. Se corrige en remittance-api (`quoteExchange`). Con la corrección, repetir los giros a mano y comprobar también cuánto cobra Webpay (la pantalla muestra el total cotizado más el cargo).",
        cases: gap.map((r) => r.id),
      });
    }
    findings.push({
      tone: "na",
      tag: "Observación",
      title: "Giros de Connect: el panel del cotizador no suma",
      what: "Los redondeos de R3 y R5 se cumplen (la tarifa absorbe los pesos que sobran al calcular el giro a centavos), pero el panel del cotizador muestra el monto ingresado junto a una tarifa que ya incluye ese ajuste, y no suma.",
      detail: manualRes.map((r) => `${r.id}: ${r.app.manual?.derivado?.nota ?? ""}`).join(" "),
      todo: "Confirmar con el desarrollador que el panel puede no sumar el total, o que debería mostrar el envío ajustado.",
      cases: manualRes.map((r) => r.id),
    });
  }
  if (noGiro.length) {
    findings.push({
      tone: "ko",
      tag: "Ambiente (staging) · no es defecto de AGR-13030",
      title: `${noGiro.map((r) => r.id).join(", ")}: el giro no se completa porque SVT no devuelve el estado a ACW`,
      what: `El giro ${noGiro.map((r) => `${r.app.created?.transferCode ?? r.app.conf?.transferDetails?.transferCode ?? ""}`.trim()).filter(Boolean).join(", ") || "de la aplicación"} no está en Negocio.giro: sigue PRE-GIRO, sin negocio ni voucher.`,
      detail: "El test acepta la transferencia en «Transferencias» (SVT) con «Transacción actualizada», pero SVT no le devuelve el estado a ACW. Según el desarrollador (2026-12-02) pasa desde el 21-10 y también afecta la venta de divisas.",
      todo: "El desarrollador revisa la integración de SVT en staging. Cuando esté corregida, volver a ejecutar CP040 (crea un giro real: pedir confirmación) y regenerar los reportes.",
      cases: noGiro.map((r) => r.id),
    });
  }
  if (awaitingBd.length) {
    findings.push({
      tone: "na",
      tag: "Pendiente",
      title: `${awaitingBd.map((r) => r.id).join(", ")}: el giro se completó; faltan sus datos de ACW`,
      what: `El servicio de remesas muestra ${awaitingBd.map((r) => `${r.app.created?.transferCode ?? ""} (${r.app.service?.state ?? "—"}, recaudado en ACW)`).join(", ")}. El export de ACW trae un giro anterior de este caso, así que no se pudo comprobar el negocio, el voucher ni los montos persistidos.`,
      detail: "SVT ya devuelve el estado a ACW (el giro pasó de PRE-GIRO a recaudado tras aceptar la transferencia).",
      todo: "Ejecutar las consultas Q1–Q4 (.context/sql-reference.md) con el código del giro nuevo, exportar los CSV a evidence/manual/bd/ y volver a correr npm run report:vouchers.",
      cases: awaitingBd.map((r) => r.id),
    });
  }
  // Giro completo en ACW pero sin montos persistidos (respaldo) fuera de los casos que lo admiten (C-RS01, C-RS03, C-RS04): MoneyGram queda aparte
  const cp040b = results.find((r) => r.id === "CP040b");
  const noMontos = giroNok.filter((r) => !r.app.manual && !noGiro.includes(r) && r.v8?.EsRespaldo === "1" && (SCENARIOS[r.id] as { agentCode?: string } | undefined)?.agentCode !== "MG");
  if (noMontos.length) {
    findings.push({
      tone: "ko",
      tag: "Hallazgo confirmado por el desarrollador · por verificar si ya se corrigió",
      title: `${noMontos.map((r) => r.id).join(", ")}: ACW dejó el giro sin montos persistidos (EsRespaldo = 1)`,
      what: `${noMontos.map((r) => r.giroRow.CodigoGiroAFEX).join(", ")} se completó, pero en ACW (Negocio.vGiroMontos) figura en respaldo y sin montos, mientras BD Giros (API.GiroMontos) sí los tiene. Los demás giros de la regresión traen sus montos en ACW (EsRespaldo = 0).`,
      detail: `El criterio de aceptación AC2 solo admite giros en respaldo en C-RS01, C-RS03 y C-RS04. El voucher y el giro (Negocio.giro) sí coinciden con la aplicación; lo que falta son los montos persistidos en ACW. El desarrollador confirmó (2026-12-03) que no es lo esperado para SVT: el cierre por transferencia lo hace la DLL de ACW, que todavía no copia los montos de Giros; la boleta y lo cobrado cuadran porque se usa el cálculo de respaldo, y la venta en ACW queda con medio peso (19.441,5 contra 19.442), igual que en producción.${cp040b?.v8?.EsRespaldo === "0" ? " En CP040b (2026-12-03, misma vía con monto en CLP) los montos sí quedaron persistidos en ACW (EsRespaldo = 0, iguales a BD Giros): no se sabe si hubo un despliegue entre las dos corridas o si depende del monto en CLP." : ""}`,
      todo: "Preguntar al desarrollador si ya se desplegó la corrección de la DLL (CP040b sí persistió los montos) o reejecutar CP040 (18 USD) para ver si sigue en respaldo.",
      cases: noMontos.map((r) => r.id),
    });
  }
  // Pantalla del negocio y boleta de ACW (capturas del usuario) que difieren de lo cobrado y persistido
  const screenDiffs = results.flatMap((r) => {
    const d = negocioDiff(r.id);
    return d && (d.ventaDiff !== 0 || d.boletaDiff !== 0) ? [{ id: r.id, d }] : [];
  });
  if (screenDiffs.length) {
    findings.push({
      tone: "ko",
      tag: "Impacto medido · por confirmar con el desarrollador",
      title: `${screenDiffs.map((x) => x.id).join(", ")}: en ACW la venta y la boleta quedan por debajo de lo cobrado (SVT, monto en CLP)`,
      what: screenDiffs.map((x) => `${x.id}: ${x.d.text}`).join(" "),
      detail: "El desarrollador pidió medir el impacto con un monto en CLP sin tarifa incluida (CP040b, 33.000 CLP). El cierre por transferencia lo hace la DLL de ACW, que según el desarrollador usa el cálculo de respaldo: la venta (34.486) y las líneas de la boleta coinciden con dólares × tipo de cambio, no con los montos persistidos. Con un monto en USD la diferencia es de medio peso (19.441,5 contra 19.442); con un monto en CLP llega al ajuste de redondeo de la tarifa (R5, hasta ~11 CLP). La boleta sale «no afecta o exenta» y sin la línea afecta ni el IVA que tienen los montos persistidos. El voucher sí registra lo cobrado.",
      todo: "Que el desarrollador diga si esa diferencia es aceptable (igual que en producción) o si la DLL debe usar los montos persistidos del giro.",
      cases: screenDiffs.map((x) => x.id),
    });
  }
  // Pantalla del negocio y boleta de ACW que coinciden con lo cobrado y persistido
  const screenOk = results.flatMap((r) => {
    const d = negocioDiff(r.id);
    return d && d.ventaDiff === 0 && d.boletaDiff === 0 ? [{ id: r.id, d }] : [];
  });
  const screenGroups = [
    {
      ids: screenOk.filter((x) => x.id.startsWith("CP")),
      detail: "Cumple C-F10 (USD con tarifa x,5: venta 19.442, sin el medio peso) y C-F11 (CLP sin tarifa incluida: boleta con línea afecta de 9 CLP e IVA 1). La venta y la boleta toman los montos persistidos y no dólares × tipo de cambio. Antes del arreglo (negocio 18683952, 11:43 del 03-12) la venta de CP040b era 34.486 y la boleta exenta por 34.487; esas capturas quedan en evidence/manual/negocio-acw/antes-fix/.",
      todo: "Nada pendiente en este punto: confirmar con el desarrollador que el arreglo queda en la versión que se despliega.",
    },
    {
      ids: screenOk.filter((x) => x.id.startsWith("CN")),
      detail: "Cumple C-F13: «Total venta» y la grilla son lo recaudado sin el 1 CLP de menos de antes (venta = monto persistido, no dólares × tipo de cambio) y la ficha muestra la fila «Cargo por servicio» de 1.000. La boleta suma ese cargo al afecto (CN07: 5.327 + 1.000 = 6.327, IVA 1.010; CN08: 139 + 1.000 = 1.139, IVA 182; CN09: 29.902 + 1.000 = 30.902, IVA 4.934), por eso difiere del afecto persistido (5.327 con IVA 851; 139 con IVA 22; 29.902 con IVA 4.774), que no lo incluye; el voucher registra el cargo en la cuenta 610102019 (Com. por liquidar TBK).",
      todo: "Falta el export del voucher «Actualizado» de CN08 (ver pendientes).",
    },
  ];
  for (const g of screenGroups.filter((x) => x.ids.length)) {
    findings.push({
      tone: "ok",
      tag: "Verificado con las pantallas de ACW",
      title: `${g.ids.map((x) => x.id).join(", ")}: la venta y la boleta de ACW coinciden con lo cobrado y persistido`,
      what: g.ids.map((x) => x.d.text).join(" "),
      detail: g.detail,
      todo: g.todo,
      cases: g.ids.map((x) => x.id),
    });
  }
  // Lo que falta para cerrar brechas (anotado a mano en evidence/manual/pendientes.json)
  for (const p of loadPendientes()) {
    findings.push({ tone: "warn", tag: "Pendiente · para cerrar", title: `${p.casos.join(", ")}: ${p.titulo}`, what: p.necesito, detail: p.para, todo: "Cuando esté disponible: cargarlo y regenerar con npm run report:vouchers.", cases: p.casos });
  }
  const giroDiff = giroNok.filter((r) => !noGiro.includes(r) && !awaitingBd.includes(r) && !noMontos.includes(r) && !r.app.manual);
  if (giroDiff.length) findings.push({ tone: "ko", tag: "Diferencia real (NOK)", title: "El giro guardado en la BD difiere de la aplicación", what: "Ver el detalle de cada caso, sección A.", todo: "Revisar con el desarrollador.", cases: giroDiff.map((r) => r.id) });
  if (pending.length) {
    findings.push({
      tone: "na",
      tag: "Pendiente",
      title: `${pending.length} giros todavía no tienen voucher`,
      what: `El último giro con voucher es ${lastProcessed?.giroRow.CodigoGiroAFEX} (ingresado ${lastProcessed?.fechaIngreso}); desde ${firstPending?.giroRow.CodigoGiroAFEX} en adelante no hay ninguno${contiguous ? " y los giros con voucher son un rango contiguo, sin huecos" : ""}.`,
      detail: "Según el desarrollador, para esos giros no existe ningún comando de accounting-api (ni pendiente, ni ejecutado, ni con error): el lote encoló 27 comandos entre las 17:48 y las 17:49 y no los incluyó. No es que lleguen tarde: se crearon antes de ese encolado. Mientras no existan no se puede comprobar el voucher del pago mixto (CP035) ni la comisión del medio de pago de los pagos con tarjeta (CP036 y CP037).",
      todo: "Que el desarrollador averigüe qué disparó ese encolado y por qué excluyó estos giros. Cuando existan los vouchers: volver a correr la consulta SQL, exportar de nuevo los dos CSV a evidence/manual/bd/ y regenerar este informe con npm run report:vouchers.",
      cases: pending.map((r) => r.id),
    });
  }
  const actualizados = withV.filter((r) => r.voucherState === "Actualizado");
  if (actualizados.length) {
    findings.push({
      tone: "na",
      tag: "Observación",
      title: `${actualizados.length} vouchers están «Actualizado»: es el cierre de jornada`,
      what: "Los vouchers nacen «Ingresado» y el cierre de jornada los pasa a «Actualizado». El desarrollador confirmó que es lo esperado; este informe valida contra «Actualizado», que es el estado contable final.",
      detail: "El export de la noche anterior (30-11, 18:46) los traía «Ingresado»; el de la mañana siguiente (1-12, 10:52), ya «Actualizado». En ese paso los 10 vouchers de ACW en línea pasaron del TC de compra al observado, y CP027a y CP027b cambiaron 1 o 2 CLP por línea; el desarrollador confirmó que ese cambio de T/C es correcto. La historia del voucher (Contabilidad.HistoriaVoucher) no registra el cambio de estado y las líneas conservan sus IdDetalleVoucher originales (se actualizaron en sitio).",
      todo: "Pendiente solo CP027a: confirmar con el desarrollador cómo se reparte el peso de redondeo por línea tras el cierre.",
      cases: [],
    });
  }
  if (tcOff.length || glosaOff.length || otros.length) {
    findings.push({
      tone: "warn",
      tag: "Por revisar",
      title: "Un voucher no sigue lo que escribe su generador",
      what: `${tcOff.length ? `El tipo de cambio del envío no es el del generador (${idsOf(tcOff)}). ` : ""}${glosaOff.length ? `El monto de la glosa no es el del generador (${idsOf(glosaOff)}). ` : ""}${otros.length ? `Usuario que no es 2070 ni 1057 (${idsOf(otros)}): no se sabe qué generador lo creó.` : ""}`.trim(),
      todo: "Confirmar con el desarrollador.",
      cases: [...new Set([...tcOff, ...glosaOff, ...otros].map((r) => r.id))],
    });
  }
  if (round1.length) {
    findings.push({
      tone: "warn",
      tag: "Por revisar",
      title: "Una línea del voucher difiere en 1 peso por redondeo",
      what: "El voucher cuadra, pero una línea en pesos queda 1 CLP distinta de dólares × tipo de cambio y no es el ajuste de cuadre del lote. RULE_CHANGES: ±1 CLP se revisa, no se rechaza.",
      todo: "Confirmar con contabilidad que 1 CLP por línea es aceptable.",
      cases: round1.map((r) => r.id),
    });
  }
  const inferred = acw.filter((r) => r.generatorInferred);
  findings.push({
    tone: "na",
    tag: "Observación",
    title: "Hay dos generadores de voucher y se comportan distinto",
    what: `ACW en línea (usuario ${ACW_USER}, ${acw.length} casos) y accounting-api en lote (usuario ${BATCH_USER}, ${lote.length} casos) difieren en el tipo de cambio del envío, la glosa y los decimales. Según el desarrollador las dos reglas ya existían y cuadran.`,
    detail: `ACW en línea (${idsOf(acw)}${inferred.length ? `; ${idsOf(inferred)} se deduce por la glosa con coma decimal, usuario ${[...new Set(inferred.map((r) => r.userId))].join(", ")}` : ""}) crea el voucher al confirmar el giro: mientras está «Ingresado» envía a TC compra (${num(tcCompraEx)}) y tras el cierre de jornada («Actualizado») queda a TC observado; la glosa lleva solo el monto del giro y los decimales con coma (${fAcw.coma} con coma, ${fAcw.entero} enteros). accounting-api en lote lo crea después: envío a TC observado (${num(tcObsEx)}), glosa con giro + tarifa y decimales con punto (${fLote.punto} con punto, ${fLote.entero} enteros). Depende del generador, no del país.${absorbed.length ? ` Además, el lote ajusta una línea en 1 CLP para que debe = haber (normalizeVoucherAmounts): ${absorbed.map((r) => `${r.id} (${r.absorbedLine})`).join(", ")}.` : ""}`,
    todo: "Opcional: preguntar a Contabilidad si es intencional que el mismo giro se contabilice a TC distinto según el camino.",
    cases: [],
  });
  // Los giros hechos a mano (Connect) tienen su propio hallazgo: aquí solo los automatizados
  const v8Checks = results.filter((r) => !r.app.manual && r.checks.some((c) => c.name.startsWith("V8:")));
  if (v8Checks.length) {
    const v8Bad = v8Checks.filter((r) => r.checks.some((c) => c.group === G_BD && c.verdict !== "OK" && (c.name.startsWith("V8:") || c.name.startsWith("Los montos persistidos") || c.name.startsWith("Los montos de BD Giros") || c.name.startsWith("El total recaudado persistido"))));
    const integratedN = v8Checks.filter((r) => r.checks.some((c) => c.name.startsWith("V8: agente integrado"))).length;
    const gmCompared = v8Checks.filter((r) => r.checks.some((c) => c.name.startsWith("Los montos de BD Giros")));
    findings.push({
      tone: v8Bad.length ? "ko" : "ok",
      tag: v8Bad.length ? "Diferencia real (NOK)" : valTotal === undefined ? "V8 comprobado en ACW" : "V8 comprobado",
      title: v8Bad.length ? "V8: los montos persistidos de algunos giros no cuadran" : `V8: ${v8Checks.length - integratedN} giros tienen sus montos persistidos y ninguno está en respaldo${integratedN ? `; ${integratedN} con respaldo por agente integrado (C-RS03)` : ""}`,
      what: v8Bad.length
        ? "Ver la sección A del detalle de cada caso."
        : `EsRespaldo = 0 en ${v8Checks.length - integratedN} de ${results.length - integratedN} giros y los montos guardados en ACW coinciden con el giro, con la aplicación y entre sí.${gmCompared.length ? ` BD Giros (API.GiroMontos) es idéntico a ACW en los ${gmCompared.length} giros.` : ""} ${valTotal === undefined ? "Falta comprobar API.GiroMontosValidacion (BD Giros)." : valTotal === 0 ? "API.GiroMontosValidacion (BD Giros) no tiene ninguna fila: ningún giro tiene fallas de validación." : `Ninguno aparece en las ${valTotal} filas de API.GiroMontosValidacion (BD Giros).`}`,
      detail: v8Bad.length ? undefined : `Se comparan el reparto de la tarifa, exento, afecto, IVA, recaudación (con el excedente del promocode descontado), pesos por tipo de cambio y total recaudado.${integratedN ? ` Los ${integratedN} giros de agente integrado (MoneyGram) salen con EsRespaldo = 1 y sin montos persistidos, lo esperado en C-RS03.` : ""}`,
      todo: v8Bad.length ? "Revisar con el desarrollador." : valTotal === undefined ? "Exportar API.GiroMontosValidacion de la base Giros (consulta de los 40 giros) a evidence/manual/bd/giros-validacion.csv." : "Nada pendiente para V8.",
      cases: v8Bad.map((r) => r.id),
    });
    const withCargo = results.filter((r) => r.cargoMedioPago);
    const shownCard = withCargo.filter((r) => r.checks.some((c) => c.group === G_PANT));
    if (withCargo.length) {
      findings.push({
        tone: "na",
        tag: "Observación",
        title: "ACW guardó el cargo de la tarjeta",
        what: `El cargo del medio de pago persistido en ACW (${withCargo.map((r) => `${r.id}: ${money(r.cargoMedioPago, "CLP")}`).join("; ")}) coincide con lo cobrado: el total recaudado es lo recibido más ese cargo. Es la evidencia del punto «el registro del cargo en ACW» de V5: report.html ya lo compara con lo cobrado.`,
        detail: shownCard.length ? `La pantalla de ACW de ${idsOf(shownCard)} ${shownCard.every((r) => r.checks.filter((c) => c.group === G_PANT).every((c) => c.verdict === "OK")) ? "muestra el mismo voucher que el export SQL (líneas, glosa, ítem de análisis, montos, totales y centralización)" : "difiere del export SQL: ver el grupo F de cada caso"}. El cargo entra por «Com. por liquidar TBK $» (TBK) o «Com. por liquidar GNT $» (GetNet) y los pesos por «Cta.cte. mesa Central $» (lo recibido + el cargo). El export dice que los creó el usuario ${[...new Set(shownCard.map((r) => r.userId))].join(", ")}${shownCard.every((r) => r.generator === "lote") ? " (accounting-api en lote)" : ""}.` : undefined,
        todo: "Nada pendiente para V5. Aparte: H4 (tipo de tarjeta en el voucher de TBK, CP037) y la regla del cargo de GetNet (CP038) no están documentadas ni verificadas aquí.",
        cases: withCargo.map((r) => r.id),
      });
    }
  } else {
    findings.push({
      tone: "na",
      tag: "No cubierto",
      title: "V8 (montos persistidos, EsRespaldo) sigue sin comprobarse",
      what: "Falta evidence/manual/bd/v8-giromontos.csv (resultado de Negocio.vGiroMontos en ACW).",
      todo: "Correr la consulta de V8 y exportar el CSV.",
      cases: [],
    });
  }

  const findingsHtml = findings
    .map((f) => `<article class="finding ${f.tone}"><span class="pill ${f.tone === "ok" ? "ok" : f.tone}">${esc(f.tag)}</span><h3>${esc(f.title)}</h3><p>${esc(f.what)}</p>${f.detail ? `<details class="more"><summary>Ver detalle</summary><p>${esc(f.detail)}</p></details>` : ""}<p class="todo"><b>Qué hacer:</b> ${esc(f.todo)}</p>${f.cases.length ? `<p class="cases">${f.cases.map((c) => `<a href="#${esc(c)}" data-case="${esc(c)}">${esc(c)}</a>`).join("")}</p>` : ""}</article>`)
    .join("");

  const queryOf = (r: CaseResult) => [r.id, r.giroRow.CodigoGiroAFEX, r.giroRow.IdNegocio, r.name, r.country, r.agent, r.promo, STATUS_LABEL[r.status]].join(" ").toLowerCase();
  const summaryRows = results
    .map(
      (r) =>
        `<tr data-status="${r.status}" data-group="${r.app.manual ? "connect" : "auto"}" data-q="${esc(queryOf(r))}"><td><a href="#${esc(r.id)}" data-case="${esc(r.id)}"><b>${esc(r.id)}</b></a></td><td>${esc(r.name)}<small>${esc(r.country)}${r.agent ? " · " + esc(r.agent) : ""}${r.promo ? " · " + esc(r.promo) : ""}</small></td><td><span class="mono">${esc(r.giroRow.CodigoGiroAFEX)}</span><small>negocio ${esc(r.giroRow.IdNegocio)}</small></td><td class="c">${pill(r.giroStatus)}</td><td class="c">${pill(r.status)}${r.preexisting ? "<small>preexistente</small>" : ""}</td><td class="why">${reasonParts(r).map((t) => `<div>${esc(t)}</div>`).join("")}</td></tr>`
    )
    .join("");

  const cases = results
    .map((r) => {
      const modeTxt = r.app.manual ? "Cliente paga con Webpay (tarjeta, Transbank) desde la app de Connect" : r.app.action === "REGISTER" ? "Registrar giro (cobro en USD)" : r.app.action === "EXCHANGE" ? "Vender y Registrar Giro (cobro en CLP)" : r.app.action;
      const voucherBlock = r.lines.length
        ? `<h3>2. Voucher contable <span class="note">(n.º ${esc(r.voucherId)}, ingresado ${esc(r.fechaIngreso)})</span></h3>${linesTable(r.lines)}`
        : `<h3>2. Voucher contable</h3><p class="sub">Todavía no existe: el proceso por lotes no lo ha generado para este giro.</p>`;
      const screenVoucher = SCREEN[r.id];
      const shot = screenVoucher ? screenImage(screenVoucher.captura) : "";
      const staleScreen = !!screenVoucher?.estado && screenVoucher.estado !== r.voucherState;
      const screenBlock = shot ? `<details class="ref"><summary>Captura del voucher en la pantalla de ACW</summary><div><p class="sub">${staleScreen ? `Aportada por el usuario. Muestra el voucher «${esc(screenVoucher?.estado ?? "")}» y el export SQL es el «${esc(r.voucherState ?? "")}»: no se comparan hasta volver a exportar el voucher.` : "Aportada por el usuario; la comparación con el export SQL está en las comprobaciones (grupo F)."}</p><img class="shot" loading="lazy" src="${shot}" alt="Voucher de ${esc(r.id)} en ACW"></div></details>` : "";
      return `<details class="case" id="${esc(r.id)}" data-status="${r.status}" data-group="${r.app.manual ? "connect" : "auto"}" data-q="${esc(queryOf(r))}"><summary><span class="t"><b>${esc(r.id)}</b> · ${esc(r.name)}</span> ${pill(r.status)}</summary><div>
<div class="why-box"><b>Resumen</b>${reasonParts(r).map((t) => `<div>${esc(t)}</div>`).join("")}${r.saleNote ? `<div class="note">${esc(r.saleNote)}</div>` : ""}</div>
<dl class="facts"><dt>Escenario</dt><dd>${esc(r.country)}${r.agent ? " · " + esc(r.agent) : ""}${r.promo ? " · promocode " + esc(r.promo) : ""}</dd><dt>Giro · negocio</dt><dd><span class="mono">${esc(r.giroRow.CodigoGiroAFEX)}</span> · ${esc(r.giroRow.IdNegocio)}</dd><dt>Forma de cobro</dt><dd>${esc(modeTxt)}</dd><dt>Quién generó el voucher</dt><dd>${r.generator ? esc(`${GEN_LABEL[r.generator]} (usuario ${r.userId})${r.generatorInferred ? " · deducido por el formato de la glosa" : ""}`) : "—"}</dd><dt>Tipo de cambio del envío</dt><dd>${esc(r.tcUsed)}</dd><dt>Evidencia</dt><dd>${esc(r.app.manual ? `Capturas del usuario con la app de Connect (se ven en report.html, caso ${r.id})` : r.app.run)}</dd></dl>
<h3>1. Giro en la BD frente a ${r.app.manual ? "la pantalla" : "la aplicación"}</h3>${giroTable(r)}
${voucherBlock}
${screenBlock}
<h3>3. Comprobaciones</h3>${checksTable(r.checks)}
</div></details>`;
    })
    .join("");

  const structure: [string, string, string, string][] = [
    ["1", "Posición Dólares (910102001)", "Debe USD = dólares vendidos", "Venta de dólares"],
    ["2", "Caja Dólares (110102001)", "Haber USD = dólares vendidos · Haber CLP = pesos recibidos", "Venta de dólares"],
    ["3", "Caja Pesos (110101001)", "Debe CLP = pesos recibidos", "Venta de dólares"],
    ["4", "Caja Dólares (110102001)", "Debe USD = giro + tarifa · Debe CLP = USD × tipo de cambio", "Envío del giro"],
    ["5", "Cta.Cte. Giros Central USD (110502026)", "Haber USD = giro + tarifa − comisión del captador · Haber CLP = USD × tipo de cambio", "Envío del giro"],
    ["6", "Com. Giros Envío Inter. USD (610102005)", "Haber USD = comisión del captador · Haber CLP = USD × tipo de cambio", "Envío del giro"],
  ];
  const criteria: [string, string, string][] = [
    ["El voucher cuadra en USD y en CLP (debe = haber)", "Prueba V6 (PRUEBAS.md)", "Documentado"],
    ["Giro, tarifa y reparto del voucher iguales a los del giro", "Prueba V6 (PRUEBAS.md)", "Documentado; los montos exactos salen del giro en BD"],
    ["Una sola línea de comisión, sin línea de tarifa cero duplicada", "Casos C-T01 y C-V06 (PRUEBAS.md)", "Documentado"],
    ["El reparto del giro en BD suma la tarifa; con tarifa 0, captador 0 y matriz negativa igual a los gastos", "Regla R12 (RULE_CHANGES) y caso C-T01", "Documentado"],
    ["Giro + tarifa − excedente = lo recaudado", "RULE_CHANGES §3", "Documentado"],
    ["La venta de dólares del voucher es la que registró ACW", "Principio de RULE_CHANGES: un solo monto en todos los pasos", "El principio está documentado; la comparación concreta es del análisis"],
    ["Caja Dólares queda en 0: los dólares que salen en la venta son los que entran en el envío", "Respuesta del desarrollador (2026-12-01)", "Confirmado por el desarrollador; detecta el excedente de promocode en ACW"],
    ["Con tarjeta: los pesos entran por Cta.cte. mesa Central = lo cobrado (recibido + cargo) y el cargo va a «Com. por liquidar TBK $» = cargo guardado en ACW", "Casos C-V03 y C-D03 (PRUEBAS.md) y estructura observada", "C-V03 está documentado; las cuentas se infieren de los datos"],
    ["Cta.Cte. Giros Central = giro + tarifa − comisión del captador", "Estructura observada en los datos", "Inferido: confirmar con contabilidad"],
    ["El TC del envío depende del generador mientras el voucher está «Ingresado»: ACW en línea → compra; accounting-api en lote → observado. Tras el cierre de jornada («Actualizado») el envío queda a TC observado en ambos", "Respuesta del desarrollador (2026-12-01) y caso C-V05", "Confirmado por el desarrollador, incluido el cambio de T/C del cierre; no está escrito en PRUEBAS.md"],
    ["Pesos por línea = dólares × TC (±1 CLP a revisar; el lote puede absorber 1 CLP en una línea para cuadrar)", "Reglas R2 y R12 y normalizeVoucherAmounts (desarrollador)", "Confirmado por el desarrollador"],
    ["Glosa: ACW escribe solo el giro; accounting-api, giro + tarifa", "Respuesta del desarrollador (2026-12-01)", "Confirmado por el desarrollador (texto descriptivo)"],
    ["Montos del giro en BD = los que creó la aplicación", "Cruce BD ↔ aplicación", "Propio del análisis"],
    ["La pantalla de ACW muestra el mismo voucher que el export SQL (líneas, glosa, ítem, montos, totales y centralización)", "Captura del usuario ↔ Contabilidad.VVoucher", "Propio del análisis: una diferencia entre dos lugares es un defecto"],
    ["Giros hechos a mano (Connect): monto a recibir, envío, tarifa, cargo y total pagado de la pantalla = lo persistido en ACW; total a recaudar según R3", "Pantalla (capturas del usuario) ↔ Negocio.vGiroMontos · regla R3 (RULE_CHANGES)", "R3 está documentada; la comparación con la pantalla es propia del análisis"],
    ["V8: EsRespaldo = 0 y montos persistidos en ACW (Negocio.vGiroMontos) iguales al giro, a la aplicación y entre sí; sin filas en API.GiroMontosValidacion; API.GiroMontos (base Giros) igual a ACW", "Prueba V8 (PRUEBAS.md) y reglas R4, R5, R11 y R12", "Documentado (V8); las relaciones entre montos aplican las reglas del desarrollador; la comparación Giros ↔ ACW es propia del análisis"],
  ];
  const glossary: [string, string][] = [
    ["Voucher", "El asiento contable (debe / haber) que el sistema genera para cada giro."],
    ["ACW", "AfexChangeWeb: el sistema de cambios donde se registra la venta de dólares de cada operación (el «negocio»)."],
    ["Negocio", "El número de la operación de venta de dólares en ACW."],
    ["Debe / Haber", "Las dos columnas de un asiento contable. En un voucher correcto, el total del debe es igual al del haber."],
    ["Tipo de cambio (TC)", `Hay tres en cada giro: venta (lo que paga el cliente, ${num(dec(results[0]?.giroRow.TipoCambioVenta ?? ""))}), compra (${num(tcCompraEx)}) y observado (${num(tcObsEx)}). El envío del voucher se contabiliza con el de compra (ACW en línea) o con el observado (lote).`],
    ["Reparto de la tarifa", "La tarifa se divide en gastos del pagador (exento), intermediario, comisión del captador (la sucursal que vende) y comisión de la matriz. Todo junto debe sumar la tarifa."],
    ["Excedente", "La parte de un descuento (promocode) que supera la tarifa. Se descuenta del total que paga el cliente."],
    ["Redondeo bancario (RB)", "Mitad al par: 2.492,5 pasa a 2.492 y 71.285,5 pasa a 71.286."],
    ["Proceso por lotes", "La tarea automática (accounting-api) que genera los vouchers un rato después de crear el giro."],
    ["Generador del voucher", "Hay dos: ACW en línea (usuario 2070; el voucher nace al confirmar el giro) y accounting-api en lote (usuario 1057). Difieren en tipo de cambio del envío, glosa y formato decimal."],
    ["V6, C-V05, C-T01, R12…", "Códigos de PRUEBAS.md (V = verificaciones comunes, C = casos) y de RULE_CHANGES (R = reglas de cálculo del desarrollador)."],
  ];

  const kpi = (f: string, n: number, label: string, cls = ""): string => `<button type="button" class="kpi ${cls}" data-f="${f}"><b>${n}</b><span>${label}</span></button>`;
  const chip = (f: string, label: string, n: number, pressed = false): string => `<button type="button" class="chip" data-f="${f}" aria-pressed="${pressed}">${label} <b>${n}</b></button>`;
  const generated = new Date().toLocaleString("es-CL");

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vouchers AGR-13030</title><style>${css}${EXTRA_CSS}</style></head><body>
<header class="top"><div class="wrap"><h1>Vouchers contables · AGR-13030</h1>
<p>Informe generado el ${esc(generated)} · ambiente staging · ${results.length} giros de prueba, última ejecución de cada caso</p></div></header>
<main class="wrap">

<section class="card"><h2>¿Qué es este informe?</h2>
<p>Revisa el <b>voucher contable</b> de los ${results.length} giros de prueba de AGR-13030 (corrección del descuadre de la comisión matriz). Compara tres fuentes: lo que registró la <b>aplicación</b>, lo guardado en la <b>base de datos</b> y el <b>voucher</b>. Si las tres cuentan lo mismo, el caso es OK.${manualRes.length ? ` Los giros ${esc(idsOf(manualRes))} se hicieron a mano con la sucursal Connect: ahí la «aplicación» son las capturas de pantalla del usuario.` : ""}</p>
<h3>Cómo leerlo</h3>
<ol class="steps"><li>Mira <b>«Resultado en una mirada»</b> y <b>«Lo que hay que saber»</b>: ahí está lo importante.</li><li>En <b>«Todos los casos»</b> filtra por estado, o busca un caso o un código de giro, y lee la columna <i>Qué pasó</i>.</li><li>Abre un caso para ver las líneas del voucher y cada comprobación con lo esperado y lo obtenido.</li></ol>
<h3>Qué significa cada estado</h3>
<div class="legend">${(["OK", "REVISAR", "NOK", "PENDIENTE"] as Status[]).map((s) => `<div>${pill(s)}<p>${esc(STATUS_HELP[s])}</p></div>`).join("")}</div>
</section>

<section class="card"><h2>Resultado en una mirada</h2>
<p class="lead">De los ${results.length} giros: <b>${count("OK")}</b> coinciden en todo, <b>${count("REVISAR")}</b> están por confirmar (no son errores comprobados) y <b>${count("NOK")}</b> tienen una diferencia real${nok.length ? ` (${esc(idsOf(nok))})` : ""}${preex.length ? `; ${preex.length === nok.length ? "todas" : `${preex.length} de ellas`} ya existían antes de AGR-13030, según el desarrollador` : ""}.${pending.length ? ` ${pending.length} todavía no tienen voucher.` : ""}</p>
<div class="kpis">${kpi("all", results.length, "giros en total")}${kpi("OK", count("OK"), "voucher OK", "k-ok")}${kpi("REVISAR", count("REVISAR"), "por revisar", "k-warn")}${kpi("NOK", count("NOK"), "NOK", "k-ko")}${kpi("PENDIENTE", count("PENDIENTE"), "voucher pendiente")}</div>
<p class="hint">Haz clic en un número para ver esos casos en la tabla. El giro guardado en la BD coincide con la aplicación en ${results.length - giroNok.length} de ${results.length} casos.</p></section>

<section class="card"><h2>Lo que hay que saber</h2><p class="sub">De lo más importante a lo menos. Cada punto dice qué pasó y qué hacer.</p>${findingsHtml}</section>

<section class="card" id="casos"><h2>Todos los casos</h2>
<div class="toolbar"><span class="lbl">Mostrar:</span>${chip("all", "Todos", results.length, true)}${chip("NOK", "NOK", count("NOK"))}${chip("REVISAR", "Por revisar", count("REVISAR"))}${chip("OK", "OK", count("OK"))}${chip("PENDIENTE", "Voucher pendiente", count("PENDIENTE"))}${manualRes.length ? chip("connect", "Giros Connect (a mano)", manualRes.length) : ""}<input id="buscar" type="search" placeholder="Buscar caso, giro o país…" aria-label="Buscar caso, giro o país"><span class="count" id="shown"></span></div>
<p class="sub"><b>Giro en BD</b> compara la tabla del giro con la aplicación. <b>Voucher</b> evalúa las líneas contables. Haz clic en un caso para ver su detalle.</p>
<div class="scroll"><table class="cases"><thead><tr><th>Caso</th><th>Escenario</th><th>Giro</th><th class="c">Giro en BD</th><th class="c">Voucher</th><th>Qué pasó</th></tr></thead><tbody>${summaryRows}</tbody></table></div></section>

<section class="card"><h2>Detalle de cada caso</h2>
<div class="toolbar"><button type="button" class="btn" data-expand="1">Abrir todos</button><button type="button" class="btn" data-expand="0">Cerrar todos</button><span class="hint">Respeta el filtro de arriba.</span></div>
${cases}</section>

<section class="card"><h2>Cómo se leyó el voucher, criterios y glosario</h2>
<details class="ref"><summary>Estructura de un voucher</summary><div><p class="sub">Los ${withV.filter((r) => r.lines.length === 6).length} vouchers de «Vender y Registrar Giro» tienen 6 líneas en dos bloques (7 con tarjeta: los pesos entran por «Cta.cte. mesa Central $», lo recibido más el cargo, y el cargo va a «Com. por liquidar TBK $»); el de «Registrar giro» (CP034) solo tiene el bloque de envío. Esta lectura sale de los datos, no de un documento de contabilidad.</p>
<div class="scroll"><table><thead><tr><th class="c">Línea</th><th>Cuenta</th><th>Qué contiene</th><th>Bloque</th></tr></thead><tbody>${structure.map(([a, b, c, d]) => `<tr><td class="c">${a}</td><td>${esc(b)}</td><td>${esc(c)}</td><td>${esc(d)}</td></tr>`).join("")}</tbody></table></div></div></details>
<details class="ref"><summary>Criterios aplicados y de dónde salen</summary><div><div class="scroll"><table><thead><tr><th>Comprobación</th><th>Fuente</th><th>Estado del criterio</th></tr></thead><tbody>${criteria.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join("")}</tbody></table></div></div></details>
<details class="ref"><summary>Glosario</summary><div><dl class="gl">${glossary.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join("")}</dl></div></details>
<details class="ref"><summary>Límites del análisis</summary><div><ul class="find"><li>V8 sale de tres archivos en <code>evidence/manual/bd/</code>: <code>v8-giromontos.csv</code> (<code>Negocio.vGiroMontos</code>, ACW: <code>EsRespaldo</code> y montos persistidos), <code>giros-montos.csv</code> (<code>API.GiroMontos</code>, base <code>Giros</code>) y <code>giros-validacion.csv</code> (<code>API.GiroMontosValidacion</code>, debe estar sin filas). Si falta alguno, esa parte queda sin comprobar.</li><li>Las capturas de la pantalla de ACW (${esc(Object.keys(SCREEN).join(", ") || "ninguna")}) las transcribí a mano en <code>evidence/manual/voucher-acw-pantalla.json</code>; lo que se compara es esa transcripción, no la imagen.</li><li>Los criterios marcados como «inferido» salen de la estructura que se observa en los vouchers, no de un documento de contabilidad.</li><li>Quién generó cada voucher se lee del usuario (2070 = ACW en línea, 1057 = lote). La regla de TC, glosa y ajuste de 1 CLP por generador la confirmó el desarrollador y no está en PRUEBAS.md.</li><li>Que una diferencia «ya existía antes de AGR-13030» es lo que dice el desarrollador; solo CP024 se corroboró con una ejecución anterior (ZB60083364, 27-11).</li><li>Los decimales con error de punto flotante que menciona el desarrollador (p. ej. 33,489999999999995) no se ven en el export, que SSMS redondea.</li><li>Los vouchers pendientes se comprueban al volver a ejecutar la consulta y regenerar el informe con <code>npm run report:vouchers</code>.</li><li>V9 (Datadog) y la aceptación de la boleta en el SII no se leen desde aquí.</li>${manualRes.length ? `<li>Los giros hechos a mano con Connect (${esc(idsOf(manualRes))}) no tienen llamadas de la aplicación: lo que cuenta la pantalla sale de <code>evidence/manual/giros-connect.json</code> (capturas del usuario). Sí se compararon con ACW (<code>Negocio.vGiroMontos</code>) y con BD Giros (<code>API.GiroMontos</code>).</li>` : ""}</ul></div></details>
</section>
</main><script>${SCRIPT}</script></body></html>`;
}

const isNational = (id: string): boolean => (SCENARIOS[id] as { agentCode?: string } | undefined)?.agentCode === "AF";

/**
 * Giro nacional (Chile, «Afex Giros Matriz»): todo en CLP, sin dólares, y el voucher tiene 3 líneas (Caja Pesos 110101001,
 * Cta.cte. giros Central $ 110501026 y Comisiones Ganadas 610102001). Los controles en dólares del análisis general no aplican:
 * se reemplazan por los del plan C-N (PRUEBAS.md §3.11) y las reglas R3, R4, R11 y R12 en CLP.
 */
function applyNational(r: CaseResult): void {
  const v8: Row = r.v8 ?? {};
  const sc = (SCENARIOS[r.id] ?? {}) as { expect?: { collectedClp?: number; receive?: number } };
  const n = (k: string): number => Number(v8[k]);
  const rbank = (x: number): number => {
    const f = Math.floor(x);
    const d = x - f;
    return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
  };
  const SRC = "Plan de pruebas C-N (PRUEBAS.md §3.11) y reglas R3, R4, R11, R12";
  const checks: VCheck[] = r.checks.filter((c) => c.group === G_CUADRE || c.group === G_PANT || (c.group === G_BD && (c.name.startsWith("V8:") || c.name.startsWith("Los montos de BD Giros"))));
  const add = (group: string, name: string, expected: string, actual: string, ok: boolean | null, short?: string): void => {
    checks.push({ group, name, expected, actual, verdict: ok === null ? "REVISAR" : ok ? "OK" : "NOK", source: SRC, short });
  };
  const hasV8 = Object.keys(v8).length > 1 && Number.isFinite(n("MontoRecaudacionCLP"));
  const code = r.giroRow.CodigoGiroAFEX;
  if (hasV8) {
    const exp = sc.expect ?? {};
    if (exp.collectedClp !== undefined) add(G_BD, "El total recaudado persistido en ACW es el del plan", money(exp.collectedClp, "CLP"), `${money(n("MontoRecaudacionCLP"), "CLP")} (total recaudado ${money(n("TotalRecaudadoCLP"), "CLP")})`, n("MontoRecaudacionCLP") === exp.collectedClp && n("TotalRecaudadoCLP") === exp.collectedClp, "El recaudado de ACW no es el del plan");
    if (exp.receive !== undefined) add(G_BD, "El monto a recibir persistido es el del plan", money(exp.receive, "CLP"), money(n("MontoRecibir"), "CLP"), n("MontoRecibir") === exp.receive, "El monto a recibir de ACW no es el del plan");
    const parts = n("GastoTransferenciaCLP") + n("ComisionIntermediarioCLP") + n("ComisionCaptadorCLP") + n("ComisionMatrizCLP");
    const dParts = Math.abs(parts - n("TarifaCLP"));
    add(G_BD, "El reparto de la tarifa suma la tarifa en CLP (gastos + intermediario + captador + matriz)", money(n("TarifaCLP"), "CLP"), money(parts, "CLP"), dParts === 0 ? true : dParts <= 1 ? null : false, "El reparto no suma la tarifa");
    add(G_BD, "Exento + afecto = tarifa en CLP", money(n("TarifaCLP"), "CLP"), money(n("ExentoDTECLP") + n("AfectoDTECLP"), "CLP"), n("ExentoDTECLP") + n("AfectoDTECLP") === n("TarifaCLP"), "Exento + afecto no suma la tarifa");
    const iva = n("AfectoDTECLP") - rbank(n("AfectoDTECLP") / 1.19);
    add(G_BD, "IVA = afecto − RB(afecto / 1,19)", money(iva, "CLP"), money(n("IvaDTECLP"), "CLP"), n("IvaDTECLP") === iva, "IVA distinto del esperado");
    add(G_BD, "Negocio.giro coincide con los montos persistidos (giro y tarifa en CLP)", `giro ${money(n("MontoGiroCLP"), "CLP")} · tarifa ${money(n("TarifaCLP"), "CLP")}`, `giro ${money(Number(r.giroRow.MontoGiro), "CLP")} · tarifa ${money(Number(r.giroRow.MontoTarifaGiro), "CLP")}`, Number(r.giroRow.MontoGiro) === n("MontoGiroCLP") && Number(r.giroRow.MontoTarifaGiro) === n("TarifaCLP"), "Negocio.giro difiere de lo persistido");
  } else add(G_BD, "Montos persistidos en ACW (Negocio.vGiroMontos)", "una fila con montos", "sin montos", null);
  if (r.lines.length) {
    const caja = r.lines.find((l) => l.account === "110101001");
    const cta = r.lines.find((l) => l.account === "110501026");
    const com = r.lines.find((l) => l.account === "610102001");
    const recaudado = n("TotalRecaudadoCLP");
    const captador = n("ComisionCaptadorCLP");
    add(G_VENTA, "Sin líneas en dólares (giro nacional)", "0 USD", `${money(r.lines.reduce((a, l) => a + l.dE + l.hE, 0), "USD")}`, r.lines.every((l) => l.dE === 0 && l.hE === 0), "Hay líneas en dólares");
    add(G_VENTA, "Caja Pesos = lo recaudado", money(recaudado, "CLP"), money(caja?.dN, "CLP"), hasV8 && caja?.dN === recaudado, "Caja Pesos distinta de lo recaudado");
    add(G_ENVIO, "Cta.cte. giros Central $ = giro + tarifa − comisión del captador", money(n("MontoGiroCLP") + n("TarifaCLP") - captador, "CLP"), money(cta?.hN, "CLP"), hasV8 && cta?.hN === n("MontoGiroCLP") + n("TarifaCLP") - captador, "Cta.cte. giros Central distinta de lo esperado");
    add(G_ENVIO, "Comisiones Ganadas = comisión del captador", money(captador, "CLP"), money(com?.hN, "CLP"), hasV8 && (com?.hN ?? 0) === captador, "La comisión del voucher no es la del captador");
    add(G_ENVIO, "La glosa lleva el código del giro", code, r.lines.every((l) => l.glosa.includes(code)) ? code : "otro código", r.lines.every((l) => l.glosa.includes(code)), "Glosa sin el código del giro");
  }
  r.checks = checks;
  r.giroStatus = worst(checks.filter((c) => c.group === G_BD).map((c) => c.verdict));
  r.status = r.lines.length === 0 ? "PENDIENTE" : worst(checks.filter((c) => c.group !== G_BD).map((c) => c.verdict));
  r.tcUsed = "—";
}

function main(): void {
  const girosFile = path.join(BD, "giros.csv");
  const voucherFile = path.join(BD, "voucher.csv");
  if (!fs.existsSync(girosFile) || !fs.existsSync(voucherFile)) {
    console.error(`Faltan giros.csv y voucher.csv en ${path.relative(paths.root, BD)} (resultados de la consulta a BD exportados desde SSMS).`);
    process.exit(1);
  }
  // Casos agregados después de la primera consulta (CP038, CP040, AM01…): mismos formatos, archivos «-extra» opcionales
  // Los giros hechos a mano con Connect (CN01…) traen sus propios archivos «-connect»
  const extras = (...names: string[]): string[] => names.map((n) => path.join(BD, n)).filter((f) => fs.existsSync(f));
  const giros = [...parseCsv(girosFile), ...extras("giros-extra.csv", "giros-extras.csv", "giros-connect.csv").flatMap(parseCsv)];
  const vouchers = [...parseCsv(voucherFile), ...extras("voucher-extra.csv", "voucher-extras.csv", "voucher-connect.csv").flatMap(parseVoucherCsv)];
  const v8File = path.join(BD, "v8-giromontos.csv");
  const v8 = fs.existsSync(v8File) ? new Map([...parseV8(v8File), ...extras("v8-giromontos-extra.csv", "v8-giromontos-extras.csv", "v8-giromontos-connect.csv").flatMap((f) => [...parseV8(f)])]) : undefined;
  const valFile = path.join(BD, "giros-validacion.csv");
  const valRows = fs.existsSync(valFile) ? parseCsv(valFile) : undefined;
  const gmFile = path.join(BD, "giros-montos.csv");
  // El export de la consulta 4 de Connect podía venir con el contenido del voucher: se comprueba que la 3.ª columna sea EnGiroMontos (0 o 1)
  const gmConnect = path.join(BD, "giros-montos-connect.csv");
  const gmConnectRows = fs.existsSync(gmConnect) ? parseRows(gmConnect) : [];
  const gmConnectOk = ["0", "1"].includes((gmConnectRows[0]?.[0] === "Caso" ? gmConnectRows[1] : gmConnectRows[0])?.[2] ?? "");
  if (gmConnectRows.length && !gmConnectOk) console.error("giros-montos-connect.csv no tiene el formato de API.GiroMontos (parece una copia del voucher): se ignora. Falta exportar la consulta 4.");
  const girosMontos = fs.existsSync(gmFile) ? new Map([...parseGirosMontos(gmFile), ...extras("giros-montos-extra.csv", "giros-montos-extras.csv").flatMap((f) => [...parseGirosMontos(f)]), ...(gmConnectOk ? parseGirosMontos(gmConnect) : [])]) : undefined;

  const byId = new Map<string, StoredRun[]>();
  for (const [id, list] of loadRuns()) if (id in SCENARIOS && list.length) byId.set(id, list);
  const picks = new Map(chooseRuns(byId, {}).map((c) => [c.id, c.pick]));
  const manualCases = loadManualCases();
  SCREEN = loadScreenVouchers();

  const results: CaseResult[] = [];
  for (const g of giros) {
    // El giro de la BD se compara con la corrida que lo creó; si ninguna tiene su código, con la última que creó un giro
    const pick = byId.get(g.Caso)?.find((r) => r.sc.giroCode === g.CodigoGiroAFEX.trim()) ?? picks.get(g.Caso);
    const manual = pick ? undefined : manualCases[g.Caso];
    // Un giro hecho a mano que ya fue repetido con lo último no se muestra: su evidencia queda en disco, pero el reporte usa solo lo vigente
    if (manual?.reemplazadoPor) continue;
    if (!pick && !manual) {
      console.error(`Sin evidencia de la aplicación para ${g.Caso}: se omite.`);
      continue;
    }
    const app = pick ? readApp(pick.dir, pick.run) : manualApp(manual as ManualCase, v8?.get(g.Caso));
    const res = analyze(g.Caso, g, vouchers.filter((v) => v.Caso === g.Caso), app, v8?.get(g.Caso), valRows ? { rows: valRows.filter((r) => (r.CodigoGiro ?? "").trim() === g.CodigoGiroAFEX.trim()), total: valRows.length } : undefined, girosMontos?.get(g.Caso));
    if (isNational(g.Caso)) applyNational(res);
    results.push(res);
  }
  // Casos que QA acepta como OK con el motivo escrito (evidence/manual/veredictos.json): solo controles «por revisar» y nunca con un NOK
  const veredictos = loadVeredictos();
  for (const r of results) {
    const v = veredictos[r.id];
    if (!v || (v.estado ?? "ok") !== "ok" || !r.checks.some((c) => c.verdict === "REVISAR") || r.checks.some((c) => c.verdict === "NOK")) continue;
    for (const c of r.checks) {
      if (c.verdict !== "REVISAR") continue;
      c.verdict = "OK";
      c.note = [c.note, `Aceptado por QA (${v.fecha}): ${v.motivo}`].filter(Boolean).join(" ");
    }
    r.giroStatus = worst(r.checks.filter((c) => c.group === G_BD).map((c) => c.verdict));
    r.status = worst(r.checks.filter((c) => c.group !== G_BD).map((c) => c.verdict));
  }
  // Los giros hechos a mano van al final
  results.sort((a, b) => Number(!!a.app.manual) - Number(!!b.app.manual) || idKey(a.id).localeCompare(idKey(b.id)));

  // Resultado de los giros manuales para el reporte principal (report:agr-13030)
  const manualResults: ManualResult[] = results
    .filter((r) => r.app.manual)
    .map((r) => {
      const m = r.app.manual as ManualCase;
      const shorts = (list: VCheck[]): string[] => [...new Set(list.filter((c) => c.verdict !== "OK").map((c) => c.short ?? c.name))];
      const v8Own = r.checks.filter((c) => c.group === G_BD && (c.name.startsWith("V8:") || c.name.startsWith("Los montos persistidos") || c.name.startsWith("Los montos de BD Giros") || c.name.startsWith("El total recaudado persistido")));
      return {
        id: r.id,
        nombre: r.name,
        pais: r.country,
        agente: r.agent,
        promocode: r.promo || undefined,
        codigo: r.giroRow.CodigoGiroAFEX,
        negocio: r.giroRow.IdNegocio,
        giroStatus: r.giroStatus,
        voucherStatus: r.status,
        v8Status: worst(v8Own.map((c) => c.verdict)),
        pantalla: { ingresado: m.cotizacion.envia, envias: m.detalle.envias, tarifa: m.detalle.tarifaClp, totalPagado: m.detalle.totalAPagar, cargo: m.detalle.comisionMedioPagoClp, tarifaIncluida: !!m.cotizacion.descontarComisionEnvio, medioPago: m.detalle.pagaPor },
        acw: r.v8 && Object.keys(r.v8).length > 1 ? { totalRecaudado: dec(r.v8.TotalRecaudadoCLP), giroUsd: dec(r.v8.MontoGiroUSD), tarifaUsd: dec(r.v8.TarifaUSD), tc: dec(r.v8.TipoCambioGiro) } : null,
        hallazgosBd: shorts(r.checks.filter((c) => c.group === G_BD)),
        hallazgosVoucher: shorts(r.checks.filter((c) => c.group !== G_BD)),
        checks: r.checks.map((c) => ({ group: c.group, name: c.name, expected: c.expected, actual: c.actual, verdict: c.verdict, note: c.note, short: c.short })),
        generador: r.generator ? `${GEN_LABEL[r.generator]} (usuario ${r.userId})${r.generatorInferred ? " · deducido por el formato de la glosa" : ""}` : undefined,
        caso: m,
        nota: m.derivado?.nota,
      };
    });
  if (manualResults.length) fs.writeFileSync(MANUAL_RESULT_FILE, `${JSON.stringify(manualResults, null, 2)}\n`);
  // Resultado por caso (solo lo que no está OK), para consultarlo sin abrir el HTML
  fs.writeFileSync(path.join(paths.runEvidence, "vouchers-resultado.json"), `${JSON.stringify(results.map((r) => ({ id: r.id, status: r.status, giro: r.giroRow?.CodigoGiroAFEX, generador: r.generator, noOk: r.checks.filter((c) => c.verdict !== "OK").map((c) => ({ grupo: c.group, control: c.name, esperado: c.expected, obtenido: c.actual, veredicto: c.verdict })) })), null, 2)}\n`);

  const css = fs.readFileSync(path.join(__dirname, "report.css"), "utf8");
  const outIdx = process.argv.indexOf("--out");
  const out = path.join(paths.runEvidence, path.basename(outIdx >= 0 ? (process.argv[outIdx + 1] ?? "") : "vouchers-analisis.html"));
  fs.writeFileSync(out, render(results, css, valRows?.length));
  const c = (s: Status) => results.filter((r) => r.status === s).length;
  console.log(`Reporte generado: ${out} · ${results.length} casos · voucher OK ${c("OK")} · por revisar ${c("REVISAR")} · NOK ${c("NOK")} · pendientes ${c("PENDIENTE")}`);
}

main();
