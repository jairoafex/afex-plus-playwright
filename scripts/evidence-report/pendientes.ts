/**
 * Qué falta para cerrar brechas de un caso (capturas de ACW, ejecuciones con persona, respuestas del desarrollador), anotado a mano en
 * evidence/manual/pendientes.json. Lo muestran los dos reportes: no es un resultado, es lo que se necesita para poder cerrarlo.
 */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";

export interface Pendiente {
  casos: string[];
  titulo: string;
  necesito: string;
  para: string;
}

const FILE = path.join(paths.runEvidence, "manual", "pendientes.json");

export function loadPendientes(): Pendiente[] {
  if (!fs.existsSync(FILE)) return [];
  return (JSON.parse(fs.readFileSync(FILE, "utf8")) as { pendientes?: Pendiente[] }).pendientes ?? [];
}
