/** Formato de números, montos y HTML del reporte. */
export const STAGE_TITLES: Record<string, string> = {
  cotizacion: "1. Cotización",
  "seleccion-agente": "2. Selección de agente",
  "resumen-transaccion": "3. Resumen de la transacción",
  "formas-recaudacion": "4. Selección de formas de recaudar",
  "giro-creado": "5. Giro creado",
  "detalle-giro": "6. Detalle del giro",
  error: "Error",
};

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

/** "72,50" → 72.5 ; "72.282" → 72282 ; "$ 0,75" → 0.75 */
export const parseEs = (s: string | undefined): number | null => {
  if (!s) return null;
  const n = Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
/** Número con todos sus dígitos (sin redondear ni forzar decimales); solo agrega separador de miles. */
export const num = (n: number) => n.toLocaleString("es-CL", { minimumFractionDigits: 0, maximumFractionDigits: 20 });

/** Monto con su moneda, con los dígitos exactos del dato: 70 USD · 72.282 CLP · 0,75 USD. */
export const money = (n: number | null | undefined, cur?: string): string => {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return cur ? `${num(n)} ${cur}` : num(n);
};

/** Redondeo «mitad al par» definido en PRUEBAS.md §2 (71.285,5 → 71.286). Solo se usa para calcular el valor ESPERADO de una regla. */
export const roundHalfEven = (x: number): number => {
  const f = Math.floor(x);
  return Math.abs(x - f - 0.5) < 1e-9 ? (f % 2 === 0 ? f : f + 1) : Math.round(x);
};

/** Número de un export de SSMS: «72,5» → 72.5; NULL o vacío → 0. */
export const dec = (s: string | undefined): number => (s === undefined || s === "" || s === "NULL" ? 0 : Number(s.replace(/\s/g, "").replace(",", ".")));

/** Elimina solo el ruido binario de una suma (0.1+0.2) sin cambiar el valor real. */
export const clean = (x: number): number => Number(x.toPrecision(12));

export const apiPath = (url: string) => (url.split("amazonaws.com")[1] ?? url).split("?")[0];

export const idKey = (id: string) => id.replace(/\d+/, (m) => m.padStart(4, "0"));
