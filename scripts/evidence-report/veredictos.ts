/**
 * Veredictos de QA sobre casos que el análisis automático no cierra, con el motivo escrito en evidence/manual/veredictos.json.
 * «ok» (por defecto): acepta como OK un caso «por revisar»; nunca convierte un NOK en OK.
 * «nok»: un caso que la prueba no terminó (o dejó «por revisar») y QA completó a mano queda NOK, con el motivo.
 */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";

export interface Veredicto {
  /** Resultado que fija QA; «ok» si no se indica. */
  estado?: "ok" | "nok";
  /** Fecha en que QA aceptó el caso (AAAA-MM-DD). */
  fecha: string;
  /** Por qué se acepta, con la evidencia que lo respalda. */
  motivo: string;
}

const FILE = path.join(paths.runEvidence, "manual", "veredictos.json");

export function loadVeredictos(): Record<string, Veredicto> {
  if (!fs.existsSync(FILE)) return {};
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, Veredicto>;
  return Object.fromEntries(Object.entries(raw).filter(([id]) => !id.startsWith("_")));
}
