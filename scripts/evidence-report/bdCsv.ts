/** Lectura de los CSV de BD que deja QA en evidence/manual/bd (exports de SSMS). */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";

type Row = Record<string, string>;

export const BD_DIR = path.join(paths.runEvidence, "manual", "bd");

/** CSV de SSMS: separador «;», comillas dobles, BOM y CRLF. Devuelve todas las filas, incluida la cabecera si existe. */
export function parseRows(file: string): string[][] {
  const raw = fs.readFileSync(file, "utf8");
  const src = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ";") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Columnas de Negocio.vGiroMontos (ACW) tras «Caso», en el orden de la consulta; SSMS puede exportar sin cabecera. */
export const V8_COLS = "IdNegocio CodigoGiroAFEX EsRespaldo MonedaCotizacion ModeloReparto TipoCotizacion MontoIngresado MonedaIngresada IncluyeTarifa TipoCambioGiro DecimalesRecibir MontoGiroUSD MontoGiroCLP TarifaUSD TarifaCLP TarifaSugeridaUSD TarifaSugeridaCLP MontoRecaudacionUSD MontoRecaudacionCLP GastoTransferenciaUSD GastoTransferenciaCLP ComisionIntermediarioUSD ComisionIntermediarioCLP ComisionCaptadorUSD ComisionCaptadorCLP ComisionMatrizUSD ComisionMatrizCLP ComisionAfexUSD ComisionAfexCLP ExentoDTEUSD ExentoDTECLP AfectoDTEUSD AfectoDTECLP IvaDTEUSD IvaDTECLP MontoRecibir MonedaRecibir MontoRecibirUSD MontoRecibirCLP ValorParidad ValorParidadMayorista DiferenciaCambioTasaUSD DiferenciaCambioTasaCLP CargoMedioPago TotalRecaudadoCLP MontoGiroEquivalentePesos IdQuoteExchange".split(" ");

/** v8-giromontos.csv: una fila por caso (opcional: si no existe, V8 queda sin comprobar). */
export function parseV8(file: string): Map<string, Row> {
  const rows = parseRows(file);
  const hasHeader = rows[0]?.[0] === "Caso";
  const header = hasHeader ? (rows[0] ?? []) : ["Caso", ...V8_COLS];
  const body = hasHeader ? rows.slice(1) : rows;
  return new Map(body.filter((r) => r.length > 1).map((r) => [r[0] ?? "", Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]))]));
}

/** Montos persistidos en ACW (Negocio.vGiroMontos) por caso: v8-giromontos.csv, los «-extra(s)» y el de Connect. */
export function loadV8(): Map<string, Row> {
  const files = ["v8-giromontos.csv", "v8-giromontos-extra.csv", "v8-giromontos-extras.csv", "v8-giromontos-connect.csv"].map((n) => path.join(BD_DIR, n)).filter((f) => fs.existsSync(f));
  return new Map(files.flatMap((f) => [...parseV8(f)]));
}

/** Cargo del medio de pago que ACW persistió para el caso (CLP); null si no hay fila de V8. */
export function acwCardCharge(caseId: string): number | null {
  const v = loadV8().get(caseId);
  if (!v || v.EsRespaldo === undefined) return null;
  const n = Number((v.CargoMedioPago ?? "").replace(",", "."));
  return Number.isFinite(n) && v.CargoMedioPago !== "" && v.CargoMedioPago !== "NULL" ? n : null;
}
