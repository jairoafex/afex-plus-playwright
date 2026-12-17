/**
 * Lectura de test-results/results.json (reporter JSON nativo de Playwright), compartida por
 * `results:summary` y por el reporte de tarea (`npm run task -- report <ID>`).
 */
import * as fs from "fs";
import * as path from "path";
import { stripVTControlCharacters } from "util";
import type { JSONReport, JSONReportSpec, JSONReportSuite } from "@playwright/test/reporter";
import { paths } from "../utils/config/env";

export interface ResultRow {
  /** Título del test y describes que lo contienen (de arriba abajo, sin el nombre del archivo). */
  name: string;
  group: string;
  /** Forma compacta que usa `results:summary` (omite el describe más externo). */
  title: string;
  file: string;
  tags: string[];
  /** Estado nativo: expected · unexpected · flaky · skipped. */
  status: string;
  durationMs: number;
  /** Primeras líneas del error, sin códigos de color. */
  error: string;
  /** Anotaciones del test (giro, scenario, esperado, failure-kind, evidence…). */
  notes: Record<string, string>;
  /** Evidencia de negocio (carpeta) y archivos nativos (trace, video, captura). */
  artifacts: string[];
}

export const RESULTS_FILE = path.join(paths.root, "test-results", "results.json");

export const rel = (p: string): string => path.relative(paths.root, p);

/** Lee un results.json; devuelve null si no existe. */
export function readReport(file = RESULTS_FILE): JSONReport | null {
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as JSONReport) : null;
}

export function collectRows(report: JSONReport): ResultRow[] {
  const rows: ResultRow[] = [];
  const walk = (suite: JSONReportSuite, trail: string[]): void => {
    for (const spec of suite.specs) rows.push(...toRows(spec, trail));
    for (const child of suite.suites ?? []) walk(child, [...trail, child.title]);
  };
  for (const top of report.suites) walk(top, []);
  return rows;
}

function toRows(spec: JSONReportSpec, trail: string[]): ResultRow[] {
  return spec.tests.map((test) => {
    const last = test.results[test.results.length - 1];
    const nativeFiles = (last?.attachments ?? []).filter((a) => a.path && /trace|video|screenshot/i.test(a.name)).map((a) => rel(a.path ?? ""));
    const notes = Object.fromEntries(test.annotations.map((a) => [a.type, a.description ?? ""]));
    return {
      name: spec.title,
      group: trail.join(" › "),
      title: [...trail.slice(1), spec.title].join(" › "),
      file: spec.file,
      tags: spec.tags,
      status: test.status,
      durationMs: last?.duration ?? 0,
      error: stripVTControlCharacters(last?.error?.message ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" "),
      notes,
      artifacts: [...(notes.evidence ? [notes.evidence] : []), ...nativeFiles],
    };
  });
}
