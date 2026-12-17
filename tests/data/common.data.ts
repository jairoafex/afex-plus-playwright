import type { Currency } from "../types/feelookup.types";

/** Datos compartidos por todos los specs de UI. */

export const CLIENT_NAME = "Diana Paez";
export const CLIENT_COMPANY_NAME = "First Pay Finance Ltd";

/**
 * Cliente (RUT) con perfil para montos altos (> 3.000 USD): el sistema pide Cumplimiento y origen de fondos.
 * Alternativas equivalentes entregadas por el equipo: 128621059 y 216890566.
 */
export const CLIENT_ALTO_MONTO = "168285930";

/** Código de giro generado por AFEX Plus (ej.: ZB60083248). */
export const GIRO_CODE_PATTERN = /ZB\d\w+/;

/**
 * Rango [mínimo, máximo] de los montos de prueba por moneda cuando el escenario no fija el monto (el cotizador solo admite enteros).
 * El monto se sortea con la semilla de la corrida (`randomAmount`, `seed.helper.ts`): reproducible con SEED.
 */
export const AMOUNT_RANGES: Record<Currency, [number, number]> = {
  USD: [20, 80],
  COP: [250000, 350000],
  BOB: [120, 200],
  HTG: [3000, 4000],
  ARP: [2600, 4000],
  PEN: [10, 40],
  BRL: [600, 900],
  CAD: [15, 100],
  EUR: [120, 200],
  GBP: [250, 400],
  CLP: [12000, 30000],
  VEF: [5000, 15000],
};
