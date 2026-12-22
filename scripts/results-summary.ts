/**
 * Resumen compacto de la última ejecución (test-results/results.json): totales, tests fallidos con su
 * clasificación y rutas de evidencia, y los giros creados. Es la entrada para analizar fallos sin abrir el reporte.
 *
 *   npm run results:summary              fallidos (2 líneas cada uno) + giros creados
 *   npm run results:summary -- --detalle error completo y toda la evidencia de cada fallo
 *   npm run results:summary -- --json    salida JSON
 * El historial de ejecuciones y su detalle: `npm run logs`.
 */
import { RESULTS_FILE, collectRows, readReport, rel } from "./results-reader";
import { failureSummary } from "../utils/helpers/runLog.helper";

function main(): void {
  const report = readReport();
  if (!report) {
    console.error(`No hay ${rel(RESULTS_FILE)}. Ejecuta primero: npm test (o npx playwright test ...).`);
    process.exitCode = 1;
    return;
  }
  const rows = collectRows(report);
  const failed = rows.filter((r) => r.status === "unexpected" || r.status === "flaky");
  const giros = rows.filter((r) => r.notes.giro).map((r) => `${r.notes.giro} (${r.title})`);

  if (process.argv.includes("--json")) return console.log(JSON.stringify({ stats: report.stats, failed, giros }));

  const { expected, unexpected, skipped, flaky } = report.stats;
  console.log(`Resultado: ${expected} ok · ${unexpected} fallidos · ${flaky} intermitentes · ${skipped} omitidos · ${Math.round(report.stats.duration / 1000)} s`);
  const detail = process.argv.includes("--detalle");
  for (const r of failed) {
    if (detail) {
      console.log(`\n✖ ${r.title}\n  ${r.file} · ${r.status} · ${Math.round(r.durationMs / 1000)} s`);
      if (r.notes["failure-kind"]) console.log(`  tipo: ${r.notes["failure-kind"]}`);
      if (r.notes.giro) console.log(`  giro: ${r.notes.giro}`);
      if (r.error) console.log(`  error: ${r.error.slice(0, 300)}`);
      for (const a of r.artifacts) console.log(`  evidencia: ${a}`);
      continue;
    }
    // Resumido: causa en una línea (la clasificación si existe; si no, el error) y dónde está la evidencia
    console.log(`✖ ${r.notes.scenario ?? r.title} · ${Math.round(r.durationMs / 1000)} s · ${failureSummary(r.notes["failure-kind"], r.error)}${r.notes.giro ? ` · giro ${r.notes.giro}` : ""}${r.artifacts[0] ? ` · ${r.artifacts[0]}` : ""}`);
  }
  if (giros.length) console.log(`Giros creados en staging (${giros.length}): ${giros.join(" · ")}`);
}

main();
