import * as fs from "fs";
import * as path from "path";
import { paths } from "../../utils/config/env";
import type { ScenarioRecord } from "../../tests/types/evidence.types";
import { idKey } from "./format";

/** Una ejecución de un escenario guardada en evidence/<corrida>/<escenario>/. */
export interface StoredRun {
  run: string;
  dir: string;
  sc: ScenarioRecord;
  mtime: number;
}

/** La ejecución que se muestra de un escenario. */
export interface ChosenRun {
  id: string;
  pick: StoredRun;
  /** Cuántas ejecuciones existen del escenario. */
  attempts: number;
  pinned: boolean;
}

/** pins.json: { "CP001": "<corrida>" } fija la ejecución válida de un escenario. */
export function readPins(root = paths.runEvidence): Record<string, string> {
  const file = path.join(root, "pins.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string>) : {};
}

/** Todas las ejecuciones de cada escenario, de todas las corridas (las carpetas que empiezan con «_» se ignoran). */
export function loadRuns(root = paths.runEvidence): Map<string, StoredRun[]> {
  const byId = new Map<string, StoredRun[]>();
  const runs = fs.readdirSync(root).filter((d) => !d.startsWith("_") && fs.statSync(path.join(root, d)).isDirectory());
  for (const run of runs) {
    for (const scenarioDir of fs.readdirSync(path.join(root, run))) {
      const file = path.join(root, run, scenarioDir, "scenario.json");
      if (!fs.existsSync(file)) continue;
      const sc = JSON.parse(fs.readFileSync(file, "utf8")) as ScenarioRecord;
      const id = sc.scenario?.id ?? scenarioDir;
      const list = byId.get(id) ?? [];
      list.push({ run, dir: path.join(root, run, scenarioDir), sc, mtime: fs.statSync(file).mtimeMs });
      byId.set(id, list);
    }
  }
  return byId;
}

/**
 * Qué ejecución se muestra por escenario: la fijada en pins.json; si no, la última con giro;
 * si no, la última con un giro creado; si no, la última.
 */
export function chooseRuns(byId: Map<string, StoredRun[]>, pins: Record<string, string>): ChosenRun[] {
  return [...byId.entries()]
    .map(([id, list]) => {
      const sorted = [...list].sort((a, b) => b.mtime - a.mtime);
      const pinned = pins[id] ? sorted.find((x) => x.run === pins[id]) : undefined;
      const pick = pinned ?? sorted.find((x) => x.sc.giroCode) ?? sorted.find((x) => x.sc.createdGiro) ?? sorted[0];
      return { id, pick, attempts: list.length, pinned: !!pinned };
    })
    .sort((a, b) => idKey(a.id).localeCompare(idKey(b.id)));
}
