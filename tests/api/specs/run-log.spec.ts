import { test, expect } from "@playwright/test";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { paths } from "../../../utils/config/env";
import { appendRun, consecutivePasses, flakyCandidates, readRuns, type RunEntry, type TestEntry, type TestStatus } from "../../../utils/helpers/runLog.helper";
import { flowTemplates, planPromotion, rewriteImports } from "../../../scripts/task";

const FILE = "tasks/QA-UNIT/specs/demo.spec.ts";

const test_ = (id: string, status: TestStatus, file = FILE): TestEntry => ({ id, file, status, ms: 1000 });
const run = (n: number, ...tests: TestEntry[]): RunEntry => ({
  id: `2026-01-01T00-00-0${n}`,
  run: `r${n}`,
  start: "2026-01-01T00:00:00.000Z",
  ms: 1000,
  command: "npm run tags -- demo",
  counts: { passed: 0, failed: 0, flaky: 0, skipped: 0 },
  giros: [],
  tests,
});

/** Registro de ejecuciones y flujos por tarea (sin red): la estabilidad que exige `promote` sale de aquí. */
test.describe("Registro de ejecuciones", { tag: ["@api", "@run-log"] }, () => {
  test("Las pasadas verdes consecutivas se cortan en el primer fallo y las omitidas no cuentan", () => {
    const runs = [run(1, test_("A", "passed")), run(2, test_("A", "failed")), run(3, test_("A", "passed")), run(4, test_("A", "skipped")), run(5, test_("A", "passed"))];
    expect(consecutivePasses(runs, FILE, "A")).toBe(2);
    expect(consecutivePasses(runs, FILE, "no-existe")).toBe(0);
    expect(consecutivePasses([run(1, test_("A", "flaky"))], FILE, "A")).toBe(0);
  });

  test("Candidatos a inestables: solo tests con resultados mixtos; los omitidos se ignoran", () => {
    const runs = [
      run(1, test_("estable", "passed"), test_("roto", "failed"), test_("mixto", "passed"), test_("omitido", "skipped")),
      run(2, test_("estable", "passed"), test_("roto", "failed"), test_("mixto", "failed"), test_("omitido", "passed")),
      run(3, test_("intermitente", "flaky")),
    ];
    const ids = flakyCandidates(runs).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["mixto", "intermitente"]));
    expect(ids).not.toContain("estable");
    expect(ids).not.toContain("roto");
    expect(ids).not.toContain("omitido");
  });

  test("La lectura del registro ignora una línea dañada y respeta el orden", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "runlog-")), "ejecuciones.jsonl");
    appendRun(run(1, test_("A", "passed")), file);
    fs.appendFileSync(file, '{"id": "corrida interrumpida\n');
    appendRun(run(2, test_("A", "failed")), file);
    expect(readRuns(file).map((r) => r.run)).toEqual(["r1", "r2"]);
    expect(readRuns(path.join(os.tmpdir(), "no-existe", "x.jsonl"))).toEqual([]);
  });

  test("Al promover, los imports del borrador apuntan a tests/ y no queda ninguna ruta de la tarea", () => {
    for (const kind of ["giro", "quote"] as const) {
      const { spec, data } = flowTemplates("QA-UNIT", "demo", kind);
      const movedSpec = rewriteImports(spec, "demo", "spec");
      const movedData = rewriteImports(data, "demo", "data");
      expect(movedSpec).toContain('"../../fixtures"');
      expect(movedSpec).toContain('"../../data/demo.data"');
      expect(movedData).toContain('"../types/');
      for (const src of [movedSpec, movedData]) expect(src).not.toContain("../../../tests/");
    }
  });

  test("Promover exige definir los TODO y pasadas verdes consecutivas de cada test del spec", () => {
    const id = `QA-UNIT-${process.pid}`;
    const dir = path.join(paths.taskDir(id), "specs");
    const spec = `tasks/${id}/specs/qa-unit-demo.spec.ts`;
    fs.mkdirSync(dir, { recursive: true });
    try {
      const { spec: specSrc, data: dataSrc } = flowTemplates(id, "qa-unit-demo", "quote");
      fs.writeFileSync(path.join(dir, "qa-unit-demo.spec.ts"), specSrc);
      fs.writeFileSync(path.join(dir, "qa-unit-demo.data.ts"), dataSrc);

      expect(planPromotion(id, "qa-unit-demo", 2, []).problems.join("\n")).toMatch(/TODO por definir/);

      fs.writeFileSync(path.join(dir, "qa-unit-demo.spec.ts"), specSrc.replace(/TODO/g, "ok"));
      fs.writeFileSync(path.join(dir, "qa-unit-demo.data.ts"), dataSrc.replace(/TODO/g, "ok"));

      expect(planPromotion(id, "qa-unit-demo", 2, []).problems.join("\n")).toMatch(/Sin ejecuciones registradas/);

      const oneGreen = [run(1, test_("x", "failed", spec)), run(2, test_("x", "passed", spec))];
      expect(planPromotion(id, "qa-unit-demo", 2, oneGreen).problems.join("\n")).toMatch(/x: 1 de 2 pasadas/);

      const twoGreen = [...oneGreen, run(3, test_("x", "passed", spec))];
      const plan = planPromotion(id, "qa-unit-demo", 2, twoGreen);
      expect(plan.problems).toEqual([]);
      expect(plan.passes).toEqual({ x: 2 });
      expect(plan.files.map((f) => path.relative(paths.root, f.to))).toEqual(["tests/ui/specs/qa-unit-demo.spec.ts", "tests/data/qa-unit-demo.data.ts"]);

      // Un test renombrado en el borrador no cuenta: solo importan los de la última ejecución del spec
      const renamed = [run(1, test_("viejo", "failed", spec)), run(2, test_("x", "passed", spec)), run(3, test_("x", "passed", spec))];
      expect(planPromotion(id, "qa-unit-demo", 2, renamed).problems).toEqual([]);
    } finally {
      fs.rmSync(paths.taskDir(id), { recursive: true, force: true });
    }
  });
});
