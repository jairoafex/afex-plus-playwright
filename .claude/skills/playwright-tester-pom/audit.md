# Criterios de auditoría — usar solo al auditar specs/POMs

Reporte denso: `peru.spec.ts: ❌S3 (test "…") ⚠️S7` · `beneficiaryPage: ❌P4` · `Hallazgos: n | Críticos: n | Advertencias: n`. Preguntar antes de corregir; primero ❌ y luego ⚠️.

| # | Spec |
|---|---|
| S1 | Métodos llamados existen en el POM con firma exacta |
| S2 | Datos del beneficiario vienen de `tests/data/` |
| S3 | Todo flujo completo verifica `/ZB\d\w+/` (`GIRO_CODE_PATTERN`) |
| S4 | Efectivo → `collectCash("EXCHANGE")` (salvo excepción documentada) |
| S5 | Sin `page.pause()` ni `waitForTimeout` |
| S6 | Cada `page.route()` tiene `page.unroute()` |
| S7 | `test.setTimeout` solo en `test()` y solo si difiere del global |
| S8 | Un archivo por país, describes anidados por método |
| S9 | Describes y tests en español |
| S10 | Métodos `expect*` usan `expect()` real |
| S11 | Importa `test` de `tests/fixtures`; sin `goto`/`beforeEach` de arranque |
| S12 | Tiene tags (`@giro`/`@quote`, país, agente) |

| # | POM |
|---|---|
| P1 | Orden de locators: getByRole → getByTestId → getByLabel → getByText → css → xpath |
| P2 | Selects vía `antSelect.selectByText()` |
| P3 | Modales vía `afexModal` |
| P4 | `waitFor` usa `TEST_TIMEOUTS` (nada hardcodeado) |
| P5 | Métodos async con return type explícito |
| P6 | Locators `private readonly` |
