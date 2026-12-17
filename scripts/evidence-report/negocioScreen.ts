/**
 * Pantalla del negocio y boleta de ACW tal como las muestran (capturas del usuario), transcritas a mano en
 * evidence/manual/negocio-acw-pantalla.json. Se comparan con lo cobrado y lo persistido (V8): una diferencia entre
 * dos lugares es un hallazgo.
 */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";
import { loadV8 } from "./bdCsv";
import { money } from "./format";

export interface NegocioScreen {
  negocio: number;
  fecha: string;
  /** Capturas, relativas a evidence/manual. */
  capturas: string[];
  /** `cargoServicio`: fila «Cargo por servicio» de la ficha (Connect con Webpay), aparte del cargo de caja. */
  pantalla: { montoNacional: number; tipoCambio: number; montoUsd: number; cargo: number; cargoServicio?: number; totalVenta: number };
  boleta: { tipo: string; numero: number; montoAfecto: number; noFacturable: number; valorOperacion: number; iva?: number };
}

export interface NegocioDiff {
  screen: NegocioScreen;
  /** Total de la venta de la pantalla menos lo cobrado (negativo: ACW registra menos). */
  ventaDiff: number;
  /** Valor de la operación de la boleta menos lo cobrado más el cargo. */
  boletaDiff: number;
  text: string;
}

const FILE = path.join(paths.runEvidence, "manual", "negocio-acw-pantalla.json");

export function loadNegocioScreens(): Record<string, NegocioScreen> {
  if (!fs.existsSync(FILE)) return {};
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, NegocioScreen>;
  return Object.fromEntries(Object.entries(raw).filter(([id]) => !id.startsWith("_")));
}

const signed = (n: number): string => `${n < 0 ? "−" : "+"}${Math.abs(n)} CLP`;

/** Compara la pantalla del negocio y la boleta de un caso con lo que cobró y persistió ACW (V8); null si no hay captura o no hay datos de ACW. */
export function negocioDiff(caseId: string): NegocioDiff | null {
  const screen = loadNegocioScreens()[caseId];
  const v8 = loadV8().get(caseId);
  if (!screen || !v8) return null;
  const cobrado = Number(v8.MontoRecaudacionCLP);
  const cargo = Number(v8.CargoMedioPago);
  if (!Number.isFinite(cobrado)) return null;
  const { pantalla: p, boleta: b } = screen;
  const ventaDiff = p.totalVenta - cobrado;
  const boletaDiff = b.valorOperacion - (cobrado + (Number.isFinite(cargo) ? cargo : 0));
  const text =
    `Negocio ${screen.negocio} en ACW: venta ${money(p.totalVenta, "CLP")} (${money(p.montoUsd, "USD")} × ${p.tipoCambio}) y cargo ${money(p.cargo, "CLP")}${p.cargoServicio ? `, con la fila «Cargo por servicio» de ${money(p.cargoServicio, "CLP")}` : ""}; boleta «${b.tipo}» N° ${b.numero} por ${money(b.valorOperacion, "CLP")}, con monto afecto ${money(b.montoAfecto, "CLP")}${b.iva !== undefined ? ` e IVA ${money(b.iva, "CLP")} (incluye el cargo por servicio)` : ""}. ` +
    `Lo cobrado, el voucher y los montos persistidos son ${money(cobrado, "CLP")} (afecto ${money(Number(v8.AfectoDTECLP), "CLP")}, IVA ${money(Number(v8.IvaDTECLP), "CLP")}). ` +
    `Diferencia: venta ${signed(ventaDiff)}, boleta ${signed(boletaDiff)}.`;
  return { screen, ventaDiff, boletaDiff, text };
}
