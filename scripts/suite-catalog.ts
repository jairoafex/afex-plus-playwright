/**
 * Consulta compacta de la suite maestra, leída de Playwright (`playwright test --list`): nunca queda
 * desactualizada y evita abrir los specs para saber qué existe.
 *
 *   npm run suite:find                          resumen por archivo y tags
 *   npm run suite:find -- peru efectivo         tests que contienen TODOS los términos (título, tags, archivo, anotaciones)
 *   npm run suite:find -- cbpay --limit 100     más resultados (por defecto 40)
 *   npm run suite:find -- giro --json           salida JSON
 *   npm run suite:find -- --flujos              mapa de flujos: destino · agente · envío · recaudación (tests y casos de cada uno)
 *   npm run suite:find -- --flujos --check      lo mismo, y sale con código 1 si algún test de giro no tiene exactamente un tag por dimensión
 *   npm run suite:find -- --flujos --json       el mapa en JSON
 *   npm run suite:find -- --menu                qué se puede ejecutar hoy, una línea por destino (para explicárselo a un usuario)
 */
import { execFileSync } from "child_process";
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";
import { paths } from "../utils/config/env";
import { FLOW_DIMENSIONS, type FlowDimension } from "../tests/data/flow-taxonomy";

interface Entry {
  file: string;
  line: number;
  group: string;
  title: string;
  tags: string[];
  notes: Record<string, string>;
}

/** Tag de un escenario del cotizador (@cp042): se muestra resumido para no inflar el resumen. */
const CASE_TAG = /^cp\d+[a-z]?$/;

const fold = (text: string): string => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function listTests(): Entry[] {
  const raw = execFileSync("npx", ["playwright", "test", "--list", "--reporter=json", "--project=chromium", "--project=api"], {
    cwd: paths.root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const report = JSON.parse(raw.slice(raw.indexOf("{"))) as JSONReport;
  const entries: Entry[] = [];
  const walk = (suite: JSONReportSuite, trail: string[]): void => {
    for (const spec of suite.specs) {
      const test = spec.tests[0];
      entries.push({
        file: spec.file,
        line: spec.line,
        group: trail.join(" › "),
        title: spec.title,
        tags: spec.tags,
        notes: Object.fromEntries((test?.annotations ?? []).map((a) => [a.type, a.description ?? ""])),
      });
    }
    for (const child of suite.suites ?? []) walk(child, [...trail, child.title]);
  };
  for (const top of report.suites) walk(top, []);
  return entries;
}

function summary(entries: Entry[]): void {
  const byFile = new Map<string, Entry[]>();
  for (const e of entries) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
  console.log(`Suite maestra: ${entries.length} tests en ${byFile.size} archivos\n`);
  for (const [file, list] of byFile) {
    const tags = [...new Set(list.flatMap((e) => e.tags))].filter((t) => !CASE_TAG.test(t)).map((t) => `@${t}`).join(" ");
    console.log(`${file} · ${list.length} tests · ${tags}`);
  }
  const counts = new Map<string, number>();
  for (const t of entries.flatMap((e) => e.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const cases = [...counts.keys()].filter((t) => CASE_TAG.test(t)).length;
  console.log(`\nTags: ${[...counts].filter(([t]) => !CASE_TAG.test(t)).map(([t, n]) => `@${t}(${n})`).join(" ")}`);
  if (cases) console.log(`Un tag por escenario del cotizador: @cp001 … (${cases})`);
  console.log("\nBuscar: npm run suite:find -- <términos>  ·  Ejecutar por tags: npm run tags -- <tag> [<tag> …] [--list]");
}

// --- Mapa de flujos: destino · agente · envío · recaudación (vocabulario en tests/data/flow-taxonomy.ts) ---

const DIMENSIONS = Object.keys(FLOW_DIMENSIONS) as FlowDimension[];
const LABEL: Record<FlowDimension, string> = { destino: "Destino", agente: "Agente", envio: "Envío", recaudacion: "Recaudación" };

/** `giro`: crea un giro (exige las 4 dimensiones). `cotizador`: solo cotiza (exige el destino). Lo demás (API, login) no es un flujo de giro. */
function kindOf(e: Entry): "giro" | "cotizador" | undefined {
  if (!e.file.startsWith("ui/")) return undefined;
  if (e.tags.includes("giro")) return "giro";
  if (e.tags.includes("quote") || e.tags.includes("error-path")) return "cotizador";
  return undefined;
}

const dimensionTags = (e: Entry, dim: FlowDimension): string[] => [...new Set(e.tags)].filter((t) => (FLOW_DIMENSIONS[dim] as readonly string[]).includes(t));

const ENVIO_LABEL: Record<string, string> = { efectivo: "efectivo", deposito: "depósito", wallet: "wallet" };
const REC_LABEL: Record<string, string> = { "rec-efectivo": "efectivo", "rec-tbk-credito": "TBK crédito", "rec-tbk-debito": "TBK débito", "rec-getnet": "GetNet", "rec-transferencia": "transferencia" };

/** Menú para explicar qué se puede ejecutar: una línea por destino con sus agentes, formas de envío y recaudación. */
function menu(entries: Entry[]): void {
  const byDestino = new Map<string, { agents: Set<string>; envio: Set<string>; rec: Set<string>; tests: number }>();
  const quote = new Map<string, number>();
  for (const e of entries) {
    const kind = kindOf(e);
    if (!kind) continue;
    const dim = (d: FlowDimension): string | undefined => dimensionTags(e, d)[0];
    const destino = dim("destino");
    if (!destino) continue;
    if (kind === "cotizador") {
      quote.set(destino, (quote.get(destino) ?? 0) + 1);
      continue;
    }
    const row = byDestino.get(destino) ?? { agents: new Set(), envio: new Set(), rec: new Set(), tests: 0 };
    for (const [set, value] of [[row.agents, dim("agente")], [row.envio, dim("envio")], [row.rec, dim("recaudacion")]] as const) if (value) set.add(value);
    row.tests++;
    byDestino.set(destino, row);
  }
  const europe = [...byDestino].filter(([, r]) => r.agents.size === 1 && r.agents.has("terrapay"));
  console.log(`Giros reales (cada test crea un giro en staging; pedir confirmación), por destino: agentes · envío · recaudación · tests`);
  for (const [destino, r] of [...byDestino].sort().filter(([d]) => !europe.some(([e]) => e === d))) {
    console.log(`${destino}: ${[...r.agents].join(", ")} · ${[...r.envio].map((x) => ENVIO_LABEL[x] ?? x).join(", ")} · ${[...r.rec].map((x) => REC_LABEL[x] ?? x).join(", ")} · ${r.tests}`);
  }
  if (europe.length) console.log(`Europa (solo Terrapay, depósito, efectivo): ${europe.map(([d]) => d).sort().join(", ")} · ${europe.reduce((n, [, r]) => n + r.tests, 0)} tests`);
  console.log(`\nSolo cotizan (sin giros): ${[...quote].sort().map(([d, n]) => `${d}(${n})`).join(" ") || "—"}`);
  console.log("Cobertura completa (incluye lo manual y lo sin mapear): .context/app-context.md, «Cobertura de flujos»");
}

function flowMap(entries: Entry[], options: { check: boolean; json: boolean }): void {
  const rows = new Map<string, { dims: Record<FlowDimension, string>; tests: number; cases: string[] }>();
  const quoteByDestino = new Map<string, number>();
  const problems: string[] = [];

  for (const e of entries) {
    const kind = kindOf(e);
    if (!kind) continue;
    const found = Object.fromEntries(DIMENSIONS.map((d) => [d, dimensionTags(e, d)])) as Record<FlowDimension, string[]>;
    const required = kind === "giro" ? DIMENSIONS : (["destino"] as FlowDimension[]);
    const bad = required.filter((d) => found[d].length !== 1).map((d) => `${LABEL[d]}: ${found[d].length ? `varios (${found[d].join(", ")})` : "falta"}`);
    if (bad.length) {
      problems.push(`${e.file}:${e.line} | ${e.group ? `${e.group} › ` : ""}${e.title} | ${bad.join(" · ")}`);
      continue;
    }
    if (kind === "cotizador") {
      quoteByDestino.set(found.destino[0], (quoteByDestino.get(found.destino[0]) ?? 0) + 1);
      continue;
    }
    const dims = Object.fromEntries(DIMENSIONS.map((d) => [d, found[d][0]])) as Record<FlowDimension, string>;
    const key = DIMENSIONS.map((d) => dims[d]).join("|");
    const row = rows.get(key) ?? { dims, tests: 0, cases: [] };
    row.tests++;
    if (e.notes.scenario) row.cases.push(e.notes.scenario);
    rows.set(key, row);
  }

  const flows = [...rows.values()].sort((a, b) => DIMENSIONS.map((d) => a.dims[d].localeCompare(b.dims[d])).find((n) => n !== 0) ?? 0);
  if (options.check && !options.json) {
    // Modo verificación: una línea si está bien; si no, solo los tests sin estandarizar
    console.log(problems.length ? `Flujos sin estandarizar (${problems.length}): un tag por dimensión (destino, agente, envío, recaudación); vocabulario en tests/data/flow-taxonomy.ts\n${problems.join("\n")}` : `Flujos estandarizados: ${flows.length} combinaciones destino · agente · envío · recaudación.`);
  } else if (options.json) {
    console.log(JSON.stringify({ flujos: flows.map((f) => ({ ...f.dims, tests: f.tests, casos: f.cases })), cotizadores: Object.fromEntries(quoteByDestino), sinEstandarizar: problems }));
  } else {
    const total = flows.reduce((n, f) => n + f.tests, 0);
    console.log(`Flujos de giro (crean un giro real): ${flows.length} combinaciones, ${total} tests\n`);
    console.log(`| ${DIMENSIONS.map((d) => LABEL[d]).join(" | ")} | Tests | Casos |\n|${"---|".repeat(DIMENSIONS.length + 2)}`);
    for (const f of flows) console.log(`| ${DIMENSIONS.map((d) => f.dims[d]).join(" | ")} | ${f.tests} | ${f.cases.length ? f.cases.join(" ") : "—"} |`);
    console.log(`\nSolo cotizan (no crean giros), por destino: ${[...quoteByDestino].sort().map(([d, n]) => `${d}(${n})`).join(" ") || "—"}`);
    console.log(problems.length ? `\nSin estandarizar (${problems.length}):\n${problems.join("\n")}` : "\nTodos los tests de giro tienen un tag por dimensión.");
    console.log("\nCombinar: npm run tags -- <destino> <agente> <envío> <recaudación>  ·  vocabulario: tests/data/flow-taxonomy.ts");
  }
  if (options.check && problems.length) process.exit(1);
}

function main(): void {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const limitAt = args.indexOf("--limit");
  const limit = limitAt >= 0 ? Number(args[limitAt + 1]) : 40;
  const terms = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--limit").map(fold);

  const entries = listTests();
  if (args.includes("--menu")) return menu(entries);
  if (args.includes("--flujos")) return flowMap(entries, { check: args.includes("--check"), json });
  if (terms.length === 0) return summary(entries);

  const found = entries.filter((e) => {
    const haystack = fold(`${e.file} ${e.group} ${e.title} ${e.tags.join(" ")} ${Object.values(e.notes).join(" ")}`);
    return terms.every((t) => haystack.includes(t.replace(/^@/, "")));
  });
  if (json) return console.log(JSON.stringify(found.slice(0, limit)));

  console.log(`${found.length} de ${entries.length} tests coinciden con: ${terms.join(" + ")}`);
  for (const e of found.slice(0, limit)) {
    console.log(`${e.file}:${e.line} | ${e.tags.map((t) => `@${t}`).join(" ")} | ${e.group ? `${e.group} › ` : ""}${e.title}`);
  }
  if (found.length > limit) console.log(`… y ${found.length - limit} más (usa --limit ${found.length})`);
}

main();
