/**
 * Estado de cada escenario de una tarea según el motor de verificaciones (V1–V9): lo usa el reporte de F7 (`f7.ts`).
 * Uso:  TASK=<ID> ts-node --transpile-only scripts/evidence-report/f7-status.ts <salida.json>
 * Devuelve cada ejecución que creó un giro (un escenario puede tener varias: repeticiones, giros reemplazados), la más reciente
 * primero; deja fuera los tests temporales (carpetas «TMP…»).
 */
import * as fs from "fs";
import { loadRuns } from "./evidence-store";
import { renderScenario } from "./render";

export interface ScenarioStatus {
  id: string;
  name: string;
  run: string;
  giro: string;
  status: string;
  controlsOk: number;
  ko: string[];
  warn: string[];
}

const clean = (html: string): string =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

function statusOf(dir: string): Omit<ScenarioStatus, "run"> {
  const r = renderScenario(dir);
  const seen = new Set<string>();
  const ko: string[] = [];
  const warn: string[] = [];
  let controlsOk = 0;
  for (const m of r.html.matchAll(/<li class="(ko|warn|ok)"><span class="ico">[^<]*<\/span><span>([\s\S]*?)<\/span><\/li>/g)) {
    const text = clean(m[2]);
    if (/Sin verificar|^Sin datos/.test(text)) continue;
    const key = `${m[1]}: ${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (m[1] === "ok") controlsOk++;
    else if (m[1] === "ko") ko.push(text.slice(0, 240));
    else warn.push(text.slice(0, 240));
  }
  return { id: r.id, name: r.name, giro: r.giro, status: r.status, controlsOk, ko, warn };
}

function main(): void {
  const out = process.argv[2];
  if (!out) throw new Error("Falta la ruta del JSON de salida");
  const rows: ScenarioStatus[] = [];
  for (const [id, runs] of loadRuns()) {
    if (/^TMP/i.test(id)) continue;
    for (const r of [...runs].sort((a, b) => b.mtime - a.mtime)) {
      if (!r.sc.giroCode && !r.sc.createdGiro) continue;
      rows.push({ run: r.run, ...statusOf(r.dir) });
    }
  }
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  process.stdout.write(`${rows.length} escenarios -> ${out}\n`);
}

main();
