import "dotenv/config";
/**
 * Revisión de giros en el servicio de remesas (solo lectura, no crea ni modifica giros): consulta el detalle de cada giro de
 * la evidencia, lo compara con el que vio el front y agrega la revisión al historial de su service-detail.json. Sirve para ver
 * cómo avanzó un giro (CAPTACION → ENVIO…) y detectar campos que el servicio guarda distinto de lo que mostró la pantalla.
 *
 * Uso:
 *   npm run service:check -- --task AGR-13030                  todos los giros de tasks/AGR-13030/evidence
 *   npm run service:check -- --task AGR-13030 --run <corrida>  solo una corrida
 *   npm run service:check -- --giro ZB60083409                 un giro (con --task si su evidencia está en una tarea)
 *   npm run service:check -- --limit 5 --no-write              los 5 primeros, sin escribir en la evidencia
 *
 * Sin --task usa evidence/ (o tasks/<TASK>/evidence si TASK está definida). Requiere URL_REMITTANCE_API y API_BEARER_TOKEN en .env.
 * Código de salida: 1 si algún giro tiene diferencias fuera de los campos de avance; 2 si no se pudo consultar ninguno; 0 si no.
 */
import * as fs from "fs";
import * as path from "path";
import { request as playwrightRequest } from "@playwright/test";
import { paths, TASK_ID_PATTERN } from "../utils/config/env";
import { remittanceApiConfigured } from "../utils/helpers/remittanceApi.helper";
import { checkGiroInService, describeCheck } from "../utils/helpers/serviceCheck.helper";
import type { CapturedCall, ServiceCheckSummary } from "../tests/types/evidence.types";
import { loadRuns } from "./evidence-report/evidence-store";

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

interface Target {
  id: string;
  run: string;
  giro: string;
  dir?: string;
}

function readCalls(dir: string): CapturedCall[] | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "calls.json"), "utf8")) as CapturedCall[];
  } catch {
    return undefined;
  }
}

function targets(root: string): Target[] {
  const onlyRun = option("run");
  const onlyGiro = option("giro");
  const found: Target[] = [];
  if (fs.existsSync(root)) {
    for (const [id, runs] of loadRuns(root)) {
      for (const r of runs) {
        const giro = r.sc.giroCode || r.sc.createdGiro;
        if (!giro || (onlyRun && r.run !== onlyRun) || (onlyGiro && giro !== onlyGiro)) continue;
        found.push({ id, run: r.run, giro, dir: r.dir });
      }
    }
  }
  // Un giro pedido por código que no está en la evidencia: solo se consulta
  if (onlyGiro && !found.length) found.push({ id: "—", run: "—", giro: onlyGiro });
  const limit = Number(option("limit"));
  return Number.isFinite(limit) && limit > 0 ? found.slice(0, limit) : found;
}

async function main(): Promise<void> {
  if (!remittanceApiConfigured()) {
    console.error("Define URL_REMITTANCE_API y API_BEARER_TOKEN en .env para consultar el servicio de remesas.");
    process.exit(2);
  }
  const taskId = option("task");
  if (taskId !== undefined && !TASK_ID_PATTERN.test(taskId)) throw new Error(`--task inválida: «${taskId}»`);
  const root = taskId ? path.join(paths.taskDir(taskId), "evidence") : paths.runEvidence;
  const list = targets(root);
  if (!list.length) {
    console.log(`Sin giros en ${path.relative(paths.root, root)}${option("run") ? ` (corrida ${option("run")})` : ""}.`);
    return;
  }
  console.log(`Revisando ${list.length} giro(s) de ${path.relative(paths.root, root)} en el servicio de remesas (solo lectura)…\n`);

  const request = await playwrightRequest.newContext();
  const results: { target: Target; summary: ServiceCheckSummary }[] = [];
  try {
    for (const target of list) {
      const { summary } = await checkGiroInService(request, {
        giroCode: target.giro,
        dir: flag("no-write") ? undefined : target.dir,
        source: "recheck",
        calls: target.dir ? readCalls(target.dir) : undefined,
      });
      results.push({ target, summary });
      console.log(`${target.id.padEnd(8)} ${target.giro.padEnd(12)} ${describeCheck(summary)}`);
    }
  } finally {
    await request.dispose();
  }

  const count = (s: ServiceCheckSummary["status"]): number => results.filter((r) => r.summary.status === s).length;
  const states = new Map<string, number>();
  for (const r of results) if (r.summary.state) states.set(r.summary.state, (states.get(r.summary.state) ?? 0) + 1);
  console.log(`\n${results.length} giro(s): ${count("ok")} ok · ${count("diferencias")} con diferencias · ${count("no-disponible")} no disponibles`);
  console.log(`Estados en el servicio: ${[...states].map(([s, n]) => `${s} ${n}`).join(" · ") || "—"}`);
  process.exitCode = count("diferencias") ? 1 : count("no-disponible") === results.length ? 2 : 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
});
