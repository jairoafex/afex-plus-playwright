/**
 * Voucher contable tal como lo muestra la pantalla de ACW (capturas del usuario), transcrito a mano en
 * evidence/manual/voucher-acw-pantalla.json. Se compara con el export SQL (Contabilidad.VVoucher): una diferencia
 * entre dos lugares es un defecto.
 */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";
import { clean, money, num } from "./format";

export interface ScreenLine {
  cuenta: string;
  glosa: string;
  /** «Item Análisis» de la pantalla (0 si no tiene). */
  item: number;
  debeUsd: number;
  haberUsd: number;
  debeClp: number;
  haberClp: number;
}

export interface ScreenVoucher {
  /** Captura, relativa a evidence/manual. */
  captura: string;
  /** «Negocio asociado», si la captura lo muestra. */
  negocio?: string;
  /** Estado del voucher cuando se tomó la captura («Ingresado», «Actualizado»); si difiere del export SQL no se comparan las líneas. */
  estado?: string;
  /** «Centralización con contabilidad: Sí / No». */
  centralizacion: string;
  lineas: ScreenLine[];
  totales: { debeUsd: number; haberUsd: number; debeClp: number; haberClp: number };
}

const FILE = path.join(paths.runEvidence, "manual", "voucher-acw-pantalla.json");

export function loadScreenVouchers(): Record<string, ScreenVoucher> {
  if (!fs.existsSync(FILE)) return {};
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, ScreenVoucher>;
  return Object.fromEntries(Object.entries(raw).filter(([id]) => !id.startsWith("_")));
}

/** La captura como data URI (vacío si no existe el archivo). */
export function screenImage(rel: string): string {
  const file = path.join(paths.runEvidence, "manual", rel);
  return fs.existsSync(file) ? `data:image/${/\.jpe?g$/i.test(file) ? "jpeg" : "png"};base64,${fs.readFileSync(file).toString("base64")}` : "";
}

/** Línea del voucher en el export SQL, con los campos que se ven en la pantalla. */
export interface SqlLine {
  n: number;
  account: string;
  glosaDetail: string;
  dE: number;
  hE: number;
  dN: number;
  hN: number;
}

export interface ScreenCheck {
  name: string;
  expected: string;
  actual: string;
  ok: boolean;
  short: string;
  note?: string;
}

/** Compara la pantalla de ACW con las líneas del export SQL: líneas, totales y centralización. */
export function compareScreenVoucher(sv: ScreenVoucher, lines: SqlLine[], rows: Record<string, string>[], negocio: string): ScreenCheck[] {
  const diffs: string[] = [];
  if (sv.lineas.length !== lines.length) diffs.push(`${sv.lineas.length} líneas en la pantalla y ${lines.length} en el export`);
  const itemOf = (n: number): number => {
    const v = rows.find((r) => Number(r.NumeroLinea) === n)?.IdItemCuenta ?? "";
    return v === "" || v === "NULL" ? 0 : Number(v);
  };
  lines.forEach((l, i) => {
    const s = sv.lineas[i];
    if (!s) return;
    const text: [string, string, string][] = [["cuenta", s.cuenta, l.account], ["glosa", s.glosa, l.glosaDetail]];
    for (const [k, a, b] of text) if (a.trim() !== b.trim()) diffs.push(`línea ${l.n}: ${k} «${a}» en la pantalla y «${b}» en el export`);
    const numeric: [string, number, number, "USD" | "CLP" | ""][] = [
      ["ítem de análisis", s.item, itemOf(l.n), ""],
      ["Debe USD", s.debeUsd, l.dE, "USD"],
      ["Haber USD", s.haberUsd, l.hE, "USD"],
      ["Debe CLP", s.debeClp, l.dN, "CLP"],
      ["Haber CLP", s.haberClp, l.hN, "CLP"],
    ];
    for (const [k, a, b, cur] of numeric) if (Math.abs(a - b) > 0.005) diffs.push(`línea ${l.n}: ${k} ${cur ? money(a, cur) : String(a)} en la pantalla y ${cur ? money(b, cur) : String(b)} en el export`);
  });

  const sum = (f: (l: SqlLine) => number): number => clean(lines.reduce((a, l) => a + f(l), 0));
  const sql = { debeUsd: sum((l) => l.dE), haberUsd: sum((l) => l.hE), debeClp: sum((l) => l.dN), haberClp: sum((l) => l.hN) };
  const t = sv.totales;
  const totalsOk = (Object.keys(sql) as (keyof typeof sql)[]).every((k) => Math.abs(sql[k] - t[k]) <= 0.005) && t.debeUsd === t.haberUsd && t.debeClp === t.haberClp;
  const fmt = (x: typeof sql): string => `USD ${num(x.debeUsd)} / ${num(x.haberUsd)} · CLP ${num(x.debeClp)} / ${num(x.haberClp)}`;

  const central = rows.find((r) => r.CentralizacionContabilidad !== undefined)?.CentralizacionContabilidad ?? "";
  const sqlCentral = central === "1" ? "Sí" : central === "0" ? "No" : central || "—";
  const centralOk = sv.centralizacion === sqlCentral && (!sv.negocio || sv.negocio === negocio);

  return [
    {
      name: "La pantalla de ACW muestra las mismas líneas que el export SQL (cuenta, glosa, ítem de análisis y montos)",
      expected: `${lines.length} líneas del export`,
      actual: diffs.length ? diffs.join("; ") : `las ${lines.length} líneas iguales`,
      ok: diffs.length === 0,
      short: "La pantalla de ACW no coincide con el export SQL",
    },
    {
      name: "Los totales de la pantalla son la suma de las líneas y cuadran (debe = haber)",
      expected: `debe / haber · ${fmt(sql)}`,
      actual: `debe / haber · ${fmt(t)}`,
      ok: totalsOk,
      short: "Los totales de la pantalla de ACW no son los del export",
    },
    {
      name: "La centralización con contabilidad y el negocio asociado de la pantalla son los del export",
      expected: `Centralización ${sqlCentral}${sv.negocio ? ` · negocio ${negocio}` : ""}`,
      actual: `Centralización ${sv.centralizacion}${sv.negocio ? ` · negocio ${sv.negocio}` : ""}`,
      ok: centralOk,
      short: "La centralización o el negocio de la pantalla de ACW no son los del export",
    },
  ];
}
