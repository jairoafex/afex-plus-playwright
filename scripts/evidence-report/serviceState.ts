/**
 * Estado del giro según el servicio de remesas, tal como lo dejó la revisión al cerrar el test (`service-detail.json` de la corrida).
 * Se usa donde el giro no se puede leer de la pantalla (transferencia bancaria) y los datos de ACW del giro todavía no se exportaron.
 */
import * as fs from "fs";
import * as path from "path";

export interface ServiceState {
  state: string;
  /** El giro está recaudado en ACW (`collectedACW`) en la última revisión. */
  collected: boolean;
  at: string;
}

export function serviceState(runCaseDir: string): ServiceState | null {
  const file = path.join(runCaseDir, "service-detail.json");
  if (!fs.existsSync(file)) return null;
  const checks = (JSON.parse(fs.readFileSync(file, "utf8")) as { checks?: { at?: string; state?: string; collectedACW?: boolean }[] }).checks ?? [];
  const last = checks[checks.length - 1];
  return last ? { state: last.state ?? "—", collected: last.collectedACW === true, at: last.at ?? "" } : null;
}
