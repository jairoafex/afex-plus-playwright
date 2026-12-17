import type { AgentCode } from "../types/scenario.types";

/**
 * Agentes pagadores del cotizador. `tag` es el tag de Playwright con que se filtran sus giros
 * (`npm run tags -- peru bcp`).
 */
export const AGENTS: Record<AgentCode, { name: string; country: string; tag: string }> = {
  BC: { name: "Banco De Credito Bcp", country: "Perú", tag: "bcp" },
  IK: { name: "Interbank", country: "Perú", tag: "interbank" },
  GY: { name: "Banco De Guayaquil S.a / Banco De Barrio", country: "Ecuador", tag: "guayaquil" },
  DC: { name: "Delgado Travel - Ecuador", country: "Ecuador", tag: "delgado" },
  BG: { name: "Banco Ganadero S.a.", country: "Bolivia", tag: "ganadero" },
  FP: { name: "Banco W (financiera Pagos)", country: "Colombia", tag: "bancow" },
  BY: { name: "Cbpay", country: "Venezuela", tag: "cbpay" },
  VE: { name: "Cbpay", country: "Venezuela", tag: "cbpay" },
  MG: { name: "Moneygram", country: "Colombia y Bolivia", tag: "moneygram" },
  AF: { name: "Afex Giros Matriz", country: "Chile", tag: "casamatriz" },
};
