/**
 * Giros hechos a mano con la sucursal Connect (evidence/manual/giros-connect.json).
 * No hay llamadas HTTP de la aplicación: solo lo que mostró la pantalla (capturas del usuario). Se comparan con lo que quedó
 * persistido en ACW (Negocio.vGiroMontos y Negocio.giro). El análisis de vouchers los suma y deja su resultado en
 * evidence/manual/giros-connect-resultado.json para que el reporte principal los muestre.
 */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";
import { clean, dec, money, num, roundHalfEven } from "./format";

type Row = Record<string, string>;

/** Lo que mostraron las pantallas de un giro hecho a mano. */
export interface ManualCase {
  nombre: string;
  pais: string;
  agente: string;
  /** Resumen de la operación: ciudad, método de entrega, promocode. */
  descripcion?: string;
  beneficiario?: string;
  promocode?: string;
  codigoAfex?: string | null;
  estadoPantalla?: string;
  /** Pantalla del cotizador: monto ingresado, TC USD→CLP (si se ve) y lo que recibe el beneficiario. */
  cotizacion: { envia: number; tcUsdClp?: number; recibe: number; monedaRecibe: string; descontarComisionEnvio?: boolean };
  /** Pantalla «Detalle» y «Detalle final». */
  detalle: { envias: number; tarifaClp: number; comisionMedioPagoClp: number; totalAPagar: number; pagaPor?: string };
  derivado?: { nota?: string };
  /** Capturas del usuario (ruta relativa a evidence/manual) con su título. */
  capturas?: { archivo: string; titulo: string }[];
  /** Día en que se hizo el giro (AAAA-MM-DD). */
  fecha?: string;
  /** Id del caso que repite a este con lo último (p. ej. tras una corrección): este queda como historial y los reportes no lo muestran. */
  reemplazadoPor?: string;
}

const MANUAL_DIR = path.join(paths.runEvidence, "manual");
export const MANUAL_RESULT_FILE = path.join(MANUAL_DIR, "giros-connect-resultado.json");

export function loadManualCases(): Record<string, ManualCase> {
  const file = path.join(MANUAL_DIR, "giros-connect.json");
  if (!fs.existsSync(file)) return {};
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, ManualCase>;
  return Object.fromEntries(Object.entries(raw).filter(([id]) => !id.startsWith("_")));
}

export interface ScreenCheck {
  name: string;
  expected: string;
  actual: string;
  ok: boolean;
  short: string;
  note?: string;
}

/** Compara la pantalla con lo persistido en ACW (Negocio.vGiroMontos) y con el giro (Negocio.giro). */
export function screenChecks(m: ManualCase, v8: Row, giroRow: Row): ScreenCheck[] {
  const p = (k: string): number => dec(v8[k]);
  const { cotizacion: cot, detalle: det } = m;
  const tc = p("TipoCambioGiro");
  const out: ScreenCheck[] = [];
  const add = (name: string, expected: string, actual: string, ok: boolean, short: string, note?: string): void => {
    out.push({ name, expected, actual, ok, short, note });
  };

  add("El monto a recibir de la pantalla = el persistido", `${num(cot.recibe)} ${cot.monedaRecibe}`, `${num(p("MontoRecibir"))} ${v8.MonedaRecibir ?? ""}`.trim(), Math.abs(cot.recibe - p("MontoRecibir")) <= 0.005 && v8.MonedaRecibir === cot.monedaRecibe, "El monto a recibir de la pantalla no es el persistido");
  add("El envío en pesos del Detalle (Envías) = el giro en pesos persistido", money(det.envias, "CLP"), money(p("MontoGiroCLP"), "CLP"), det.envias === p("MontoGiroCLP"), "El envío en pesos de la pantalla no es el persistido");
  add("La tarifa en pesos del Detalle = la tarifa persistida", money(det.tarifaClp, "CLP"), money(p("TarifaCLP"), "CLP"), det.tarifaClp === p("TarifaCLP"), "La tarifa de la pantalla no es la persistida");
  add("La comisión del medio de pago de la pantalla = el cargo persistido", money(det.comisionMedioPagoClp, "CLP"), money(p("CargoMedioPago"), "CLP"), det.comisionMedioPagoClp === p("CargoMedioPago"), "El cargo del medio de pago de la pantalla no es el persistido");
  if (cot.tcUsdClp !== undefined) {
    add("El tipo de cambio de la pantalla = el de venta del giro", num(cot.tcUsdClp), num(dec(giroRow.TipoCambioVenta)), Math.abs(cot.tcUsdClp - dec(giroRow.TipoCambioVenta)) <= 0.005, "El TC de la pantalla no es el de venta del giro");
  }

  // R3: con tarifa incluida el total a recaudar es lo ingresado; sin ella, lo ingresado + la tarifa (menos el descuento del promocode).
  const included = v8.IncluyeTarifa === "1";
  const discountUsd = clean(p("TarifaSugeridaUSD") - p("TarifaUSD"));
  const r3 = included ? p("MontoIngresado") : p("MontoIngresado") + p("TarifaSugeridaCLP") - roundHalfEven(discountUsd * tc);
  add(
    `Total a recaudar (R3) = ${included ? "lo ingresado (tarifa incluida)" : `lo ingresado + la tarifa${discountUsd > 0 ? " − el descuento" : ""}`}`,
    money(r3, "CLP"),
    money(p("MontoRecaudacionCLP"), "CLP"),
    r3 === p("MontoRecaudacionCLP"),
    "El total a recaudar persistido no cumple R3",
    `Ingresado ${money(p("MontoIngresado"), "CLP")}${included ? "" : ` + tarifa ${money(p("TarifaSugeridaCLP"), "CLP")}${discountUsd > 0 ? ` − descuento ${money(discountUsd, "USD")} × TC ${num(tc)} = ${money(roundHalfEven(discountUsd * tc), "CLP")}` : ""}`}.`
  );

  // Lo que pagó el cliente (pantalla) frente a lo que ACW dejó como total recaudado
  const acwIncoming = clean(p("TotalRecaudadoCLP") - p("CargoMedioPago"));
  const recalc = roundHalfEven(p("MontoRecaudacionUSD") * tc);
  const gap = clean(det.totalAPagar - p("TotalRecaudadoCLP"));
  add(
    "El total pagado de la pantalla = el total recaudado por ACW",
    money(det.totalAPagar, "CLP"),
    `${money(p("TotalRecaudadoCLP"), "CLP")} (venta ${money(acwIncoming, "CLP")} + cargo ${money(p("CargoMedioPago"), "CLP")})`,
    gap === 0,
    `ACW registró ${money(Math.abs(gap), "CLP")} ${gap > 0 ? "menos" : "más"} de lo que pagó el cliente`,
    gap === 0
      ? undefined
      : `La pantalla muestra ${money(det.totalAPagar, "CLP")} pagados (${money(p("MontoRecaudacionCLP"), "CLP")} cotizados + ${money(det.comisionMedioPagoClp, "CLP")} de cargo del medio de pago). ACW registró la venta en ${money(acwIncoming, "CLP")}${recalc === acwIncoming ? `, que es ${money(p("MontoRecaudacionUSD"), "USD")} × TC ${num(tc)} = ${money(recalc, "CLP")}: ACW recalcula los pesos desde los dólares en vez de usar el monto cotizado` : ""}. RULE_CHANGES: los montos se calculan una sola vez, en la cotización, y todos los pasos los leen.`
  );
  return out;
}

/** Resultado de un giro manual para el reporte principal (lo escribe el análisis de vouchers). */
export interface ManualResult {
  id: string;
  nombre: string;
  pais: string;
  agente: string;
  promocode?: string;
  codigo: string;
  negocio: string;
  /** Giro y montos en BD frente a la pantalla (grupo A del análisis de vouchers). */
  giroStatus: string;
  voucherStatus: string;
  /** V8 (PRUEBAS.md): montos persistidos, sin respaldo y consistentes en ACW y BD Giros. */
  v8Status: string;
  /** Lo que mostró la pantalla. */
  pantalla: { ingresado: number; envias: number; tarifa: number; totalPagado: number; cargo: number; tarifaIncluida: boolean; medioPago?: string };
  /** Lo que dejó ACW (null si no hay montos persistidos). */
  acw: { totalRecaudado: number; giroUsd: number; tarifaUsd: number; tc: number } | null;
  /** Lo que no está OK, separado entre el giro en BD y el voucher. */
  hallazgosBd: string[];
  hallazgosVoucher: string[];
  /** Todas las comprobaciones del análisis de vouchers. */
  checks: { group: string; name: string; expected: string; actual: string; verdict: string; note?: string; short?: string }[];
  /** Quién generó el voucher, tal como lo dedujo el análisis. */
  generador?: string;
  /** Datos de pantalla del caso (para el detalle del reporte principal). */
  caso: ManualCase;
  nota?: string;
}

export function loadManualResults(): ManualResult[] {
  if (!fs.existsSync(MANUAL_RESULT_FILE)) return [];
  return JSON.parse(fs.readFileSync(MANUAL_RESULT_FILE, "utf8")) as ManualResult[];
}
