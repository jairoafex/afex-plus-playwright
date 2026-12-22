/**
 * Reporter conciso de Playwright: una línea por test, un resumen final y una línea JSON en `logs/ejecuciones.jsonl`.
 * Reemplaza la salida por defecto (que en un fallo imprime el error completo con código y trazas) para que una corrida
 * se lea en ~10 líneas; el detalle se pide aparte con `npm run logs -- <id>` y la evidencia queda en `evidence/`.
 *
 * Imprime también el stderr de los tests: ahí salen los avisos que requieren a una persona (`[CUMPLIMIENTO]`, `[GETNET]`).
 */
import * as path from "path";
import { stripVTControlCharacters } from "util";
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";
import { paths } from "../../utils/config/env";
import { appendRun, clip, failureSummary, formatSeconds, type RunEntry, type TestEntry, type TestStatus } from "../../utils/helpers/runLog.helper";

const ICON: Record<TestStatus, string> = { passed: "✔", failed: "✖", flaky: "~", skipped: "○" };

const note = (test: TestCase, type: string): string | undefined => test.annotations.find((a) => a.type === type)?.description || undefined;

export default class ConciseReporter implements Reporter {
  private config!: FullConfig;
  private start = new Date();
  private entries: TestEntry[] = [];
  private total = 0;

  printsToStdio(): boolean {
    return true;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.config = config;
    this.start = new Date();
    this.total = suite.allTests().length;
    const meta = (config.metadata ?? {}) as Record<string, string | undefined>;
    const parts = [`${this.total} tests`, meta.front, meta.task ? `tarea ${meta.task}` : undefined].filter(Boolean);
    console.log(`▶ ${parts.join(" · ")}`);
  }

  onStdErr(chunk: string | Buffer): void {
    process.stderr.write(chunk);
  }

  onError(error: { message?: string }): void {
    console.log(`✖ error del runner: ${clip(stripVTControlCharacters(error.message ?? ""), 160)}`);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    // Con reintentos, solo cuenta el último intento
    const final = result.status === "passed" || result.status === "skipped" || result.retry >= test.retries;
    if (!final) return;

    const outcome = test.outcome();
    const status: TestStatus = outcome === "skipped" ? "skipped" : outcome === "flaky" ? "flaky" : outcome === "unexpected" ? "failed" : "passed";
    const id = note(test, "scenario") ?? test.titlePath().slice(3).join(" › ");
    const giro = note(test, "giro");
    const kind = note(test, "failure-kind");
    const firstError = clip((stripVTControlCharacters(result.error?.message ?? "").split("\n").map((l) => l.trim()).find((l) => l && !/^Error:?$/.test(l)) ?? "").replace(/^Error:\s*/, ""), 180);
    const entry: TestEntry = {
      id: clip(id, 90),
      file: path.relative(paths.root, test.location.file),
      status,
      ms: result.duration,
      ...(kind ? { kind: clip(kind, 160) } : {}),
      ...(giro ? { giro } : {}),
      ...(status === "failed" || status === "flaky" ? { error: firstError } : {}),
      ...(note(test, "evidence") ? { evidence: note(test, "evidence") } : {}),
    };
    this.entries.push(entry);

    const tail =
      status === "skipped" ? `omitido: ${clip(note(test, "skip") ?? "sin motivo", 100)}` : status === "passed" ? formatSeconds(entry.ms) : `${formatSeconds(entry.ms)} · ${failureSummary(entry.kind, entry.error)}`;
    // En corridas largas (más de 20 tests) los que pasan sin crear giro no se listan: cuentan en el total y quedan en el registro
    if (status === "passed" && !giro && this.total > 20) return;
    console.log(`${ICON[status]} ${entry.id} · ${tail}${giro ? ` · giro ${giro}` : ""}`);
  }

  onEnd(result: FullResult): void {
    const counts: Record<TestStatus, number> = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
    for (const e of this.entries) counts[e.status]++;
    const giros = [...new Set(this.entries.map((e) => e.giro).filter((g): g is string => !!g))];
    const ms = Date.now() - this.start.getTime();
    const id = this.start.toISOString().replace(/[:.]/g, "-").slice(0, 19);

    const verdict = result.status === "passed" ? "" : result.status === "interrupted" ? " · INTERRUMPIDA" : result.status === "timedout" ? " · TIEMPO AGOTADO" : "";
    console.log(`■ ${counts.passed} ok · ${counts.failed} fallidos · ${counts.flaky} intermitentes · ${counts.skipped} omitidos · ${formatSeconds(ms)}${verdict}`);
    if (giros.length) console.log(`Giros creados (${giros.length}): ${giros.join(" ")}`);
    if (this.entries.length) console.log(`Detalle: npm run logs -- ${id}`);

    const meta = (this.config.metadata ?? {}) as Record<string, string | undefined>;
    const entry: RunEntry = {
      id,
      run: meta.run ?? id,
      start: this.start.toISOString(),
      ms,
      command: process.env.RUN_COMMAND ?? process.env.TASK_COMMAND ?? "playwright test (directo)",
      ...(meta.task ? { task: meta.task } : {}),
      ...(meta.front ? { front: meta.front } : {}),
      ...(meta.baseUrl ? { baseUrl: meta.baseUrl } : {}),
      counts,
      giros,
      tests: this.entries,
    };
    try {
      if (this.entries.length) appendRun(entry);
    } catch (error) {
      console.error(`No se pudo escribir el registro de ejecuciones: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
