/**
 * Registro de ejecuciones: una línea JSON por invocación de Playwright en `logs/ejecuciones.jsonl` (ignorado por git).
 * Lo escribe el reporter conciso (`scripts/reporters/concise.ts`) y lo leen `npm run logs` y `npm run task -- promote`.
 * Las funciones de análisis son puras (reciben las ejecuciones) para poder probarlas sin tocar el disco.
 */
import * as fs from "fs";
import * as path from "path";
import { paths } from "../config/env";

export type TestStatus = "passed" | "failed" | "flaky" | "skipped";

export interface TestEntry {
  /** Escenario (`CP042`) o, si no tiene, el título del test. */
  id: string;
  /** Archivo del spec relativo a la raíz del repo. */
  file: string;
  status: TestStatus;
  ms: number;
  /** Clasificación del fallo (funcional · infraestructura · automatización · datos…) y su causa en una línea. */
  kind?: string;
  giro?: string;
  /** Primera línea del error (máx. 180 caracteres). */
  error?: string;
  /** Carpeta de evidencia de negocio. */
  evidence?: string;
}

export interface RunEntry {
  /** Identificador único de la invocación (hora UTC de inicio). */
  id: string;
  /** EVIDENCE_RUN: agrupa la evidencia; varias invocaciones pueden compartirlo. */
  run: string;
  start: string;
  ms: number;
  command: string;
  task?: string;
  front?: string;
  baseUrl?: string;
  counts: Record<TestStatus, number>;
  giros: string[];
  tests: TestEntry[];
}

export const LOG_FILE = path.join(paths.logs, "ejecuciones.jsonl");

export function appendRun(entry: RunEntry, file = LOG_FILE): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

/** Todas las ejecuciones, de la más antigua a la más reciente; las líneas dañadas se ignoran. */
export function readRuns(file = LOG_FILE): RunEntry[] {
  if (!fs.existsSync(file)) return [];
  const runs: RunEntry[] = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      runs.push(JSON.parse(line) as RunEntry);
    } catch {
      // línea incompleta (corrida interrumpida): no debe romper la lectura
    }
  }
  return runs;
}

const testKey = (t: Pick<TestEntry, "file" | "id">): string => `${t.file}::${t.id}`;

/** Pasadas verdes consecutivas más recientes de un test (se corta en la primera ejecución que no pasó; las omitidas no cuentan ni cortan). */
export function consecutivePasses(runs: RunEntry[], file: string, id: string): number {
  let passes = 0;
  for (const run of [...runs].reverse()) {
    const test = run.tests.find((t) => testKey(t) === testKey({ file, id }));
    if (!test || test.status === "skipped") continue;
    if (test.status !== "passed") break;
    passes++;
  }
  return passes;
}

/** Tests de un spec que aparecen en el registro (para exigir estabilidad a todos, no solo a uno). */
export function testsOfFile(runs: RunEntry[], file: string): string[] {
  return [...new Set(runs.flatMap((r) => r.tests).filter((t) => t.file === file).map((t) => t.id))];
}

export interface FlakyCandidate {
  id: string;
  file: string;
  passed: number;
  failed: number;
}

/** Tests con resultados mixtos (pasaron y fallaron, o salieron intermitentes) en las últimas `window` ejecuciones: candidatos a inestables. */
export function flakyCandidates(runs: RunEntry[], window = 20): FlakyCandidate[] {
  const stats = new Map<string, FlakyCandidate>();
  for (const run of runs.slice(-window)) {
    for (const t of run.tests) {
      if (t.status === "skipped") continue;
      const s = stats.get(testKey(t)) ?? { id: t.id, file: t.file, passed: 0, failed: 0 };
      if (t.status === "passed") s.passed++;
      else s.failed++;
      if (t.status === "flaky") s.passed++;
      stats.set(testKey(t), s);
    }
  }
  return [...stats.values()].filter((s) => s.passed > 0 && s.failed > 0).sort((a, b) => b.failed - a.failed);
}

/** Texto corto y sin saltos de línea. */
export function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/**
 * Causa de un fallo en una línea: la clasificación con su motivo si lo tiene; si la clasificación no tiene señales
 * («desconocido: Sin señales suficientes»), el tipo seguido del primer error, que es lo que sí explica el fallo.
 */
export function failureSummary(kind?: string, error?: string, max = 160): string {
  const [type, ...rest] = (kind ?? "").split(":");
  const reason = rest.join(":").trim();
  if (kind && reason && !/sin señales/i.test(reason)) return clip(kind, max);
  return clip([type.trim() || undefined, error].filter(Boolean).join(" · ") || "sin detalle", max);
}

export const formatSeconds = (ms: number): string => (ms >= 60_000 ? `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s` : `${Math.round(ms / 1000)} s`);
