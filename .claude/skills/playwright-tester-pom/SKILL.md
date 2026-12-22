---
name: playwright-tester-pom
description: Convenciones del repo Playwright de AFEX Plus (POM, fixtures, datos, Ant Design, timeouts, tags). Cargar al escribir, extender o reparar tests; no sirve para decidir qué ejecutar (eso es e2e-orchestrator).
---

# Convenciones — Playwright + POM (AFEX Plus)

Bajo demanda: `.context/app-context.md` (flujo de la app, servicios y endpoints, países, rangos de monto) · `.context/troubleshooting.md` (problemas de staging) · `audit.md` (en esta carpeta: criterios al auditar). Comandos y flujos: `README.md`.

## Estructura
```
tests/fixtures/     test + expect extendidos (pages, flows, evidence, app auto)
tests/ui/page/      POMs (leer solo el que se toca: `grep -n "async " <archivo>`)
tests/ui/flows/     collection.flow (recaudación con reintento seguro) · scenario.flow (giro dirigido por datos)
tests/ui/specs/     un spec por país (+ specs de regresión por ticket)
tests/api/specs/    API · tests/explore/ herramienta de exploración (no es suite)
tasks/<ID>/specs/   borradores de flujos de una tarea (local, fuera de git): `npm run task -- flow` los crea y `promote` los pasa a tests/
tests/data/         datos: common.data.ts (CLIENT_NAME, GIRO_CODE_PATTERN), <país>.data.ts, <ticket>.data.ts
tests/types/        tipos · utils/config/env.ts (env + rutas) · utils/constants/timeouts.ts · utils/helpers/
```

## Reglas
1. **Reutilizar primero.** `npm run suite:find -- <términos>` antes de crear; extender el POM existente, nunca duplicarlo.
2. **Un spec por país**, describes anidados por método/agente. Los giros dirigidos por datos (`QuoteScenario` en `tests/data/<país>.data.ts`) van en un `describe` del mismo spec con `scenarioFlow.run(sc)` y `scenarioOptions(sc)`; sin spec por ticket.
3. **Fixtures, no boilerplate.** `import { test, expect } from "../../fixtures"`; pedir solo las que se usan (`feelookupPage`, `beneficiaryPage`, `transferCollectionPage`, `transferDetailsPage`, `afexModal`, `collectionFlow`, `scenarioFlow`, `evidence`). La fixture automática `app` abre plus-web y omite el test si no responde: no hacer `goto` ni `beforeEach`.
4. **Datos solo en `tests/data/`**; nada hardcodeado en specs. Lo aleatorio es **reproducible**: `randomAmount(id, moneda)` en los datos y `seededInt`/`seededPerson` (`utils/helpers/seed.helper.ts`) en el código; nunca `Math.random` ni `faker` directo. La semilla (`SEED`, única por invocación) queda en `scenario.json`; el beneficiario real va en `recipient` del escenario.
5. **Ant Design solo vía helpers** (`antSelect.helper`, `afexModal.helper`). Selects con `selectByText`; tablas `div.ant-table-content tbody.ant-table-tbody`; radios: click en `label.ant-radio-wrapper`, verificar `input.ant-radio-input`.
6. **Timeouts solo desde `TEST_TIMEOUTS` / `COLLECT_POLICY`.** El timeout global es 240 s; `test.setTimeout` solo dentro de `test()` y solo si difiere.
7. **Aserción obligatoria** en flujo completo: `transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN)` o `ScenarioFlow.run`.
8. **Recaudación** siempre con `collectionFlow.collectCash("EXCHANGE" | "REGISTER")`; efectivo = EXCHANGE salvo excepción. Ya incluye el reintento ante timeout del confirm y, si el giro ya quedó recaudado y el front cerró la recaudación, la recuperación por «Buscar giros» (`tasks/AGR-13030/PRUEBAS.md` §1.4).
9. **Tags obligatorios** (filtrables con `npm run tags -- <tag> …`): `@giro` si crea un giro real · `@quote` si solo cotiza · **las 4 dimensiones del flujo, una de cada una** (vocabulario en `tests/data/flow-taxonomy.ts`; `npm run check` lo exige): destino (`@peru`, `@espana`…) · agente (`@bcp`, `@cbpay`, `@terrapay`…) · envío (`@efectivo`, `@deposito`, `@wallet`) · recaudación (`@rec-efectivo`, `@rec-tbk-credito`, `@rec-tbk-debito`, `@rec-getnet`, `@rec-transferencia`; los escenarios de datos la sacan de `collectForm`) · ticket (`@agr-13030`) · `@error-path` para caminos de error. Un test que solo cotiza lleva `@quote` y su destino.
10. **Reintentos**: todo describe `@giro` fija `test.describe.configure({ retries: 0 })` (otro intento crearía otro giro real; con `CI=1` los reintentos se activan). `getRetryAmount` solo tiene efecto en tests que sí reintentan (no `@giro`).
11. **Sin esperas arbitrarias** (`waitForTimeout`), sin `page.pause()`; cada `page.route()` con su `page.unroute()`.
12. **POM**: locators `private readonly` en orden getByRole → getByTestId → getByLabel → getByText → css → xpath; métodos `async` con return type; aserciones `expect*()` con `expect()` real.
13. Describes y tests en español: acción + agente + condición.
14. **Estabilidad (un test inestable no entra a la suite):** (a) esperas por condición — `expect` web-first y auto-espera; nunca tiempos fijos ni timeouts subidos para ocultar un problema; (b) datos reproducibles y un giro nuevo por ejecución (monto y beneficiario únicos), sin depender de otro test ni de su orden; (c) locators por rol, testid o label; (d) resultado esperado **observable y específico** (código de giro, monto, estado), no «no falla»; (e) fallos conocidos del ambiente (`confirm` de ~29 s, `collect` 504, folios CAF) los absorbe el flujo con su reintento seguro o se clasifican como `infraestructura`, nunca con reintentos ciegos (`@giro` = `retries: 0`); (f) **2 corridas verdes consecutivas** registradas (`npm run logs -- --task <ID>`; 3 en un `@quote`, que es gratis) y el test fuera de `npm run logs -- --inestables`; un `@giro` se repite solo con confirmación, porque cada corrida es un giro real.

## Plantilla de spec
```ts
import { test } from "../../fixtures";
import { giroOptions } from "../../data/scenario-defaults";
import { PAIS_GIROS } from "../../data/<país>.data";

test.describe("País — envíos", { tag: ["@pais", "@giro"] }, () => {
  test.describe.configure({ retries: 0 });
  for (const sc of PAIS_GIROS) {
    test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
```
Un giro nuevo es un `GiroScenario` en `tests/data/<país>.data.ts` (`tests/types/scenario.types.ts`; modelo: `VENEZUELA_DEPOSITO`/`VENEZUELA_WALLET`), no un flujo escrito a mano en el spec. Si debe entrar al reporte de montos de AGR-13030, es un `QuoteScenario` con `scenarioOptions(sc)`. Venezuela y Perú ya van por datos (Perú aún sin validar con giro real); Terrapay conserva flujos a mano hasta migrarlo (P3). Campos del beneficiario por id de `feelookup/fields`: `inputs` (texto), `selects` (lista corta) y `searchSelects` (lista larga con buscador, p. ej. bancos); `rowFilter` admite `!texto` para excluir filas (`["Afex Pay", "Depósito", "!Wallet"]`).

## Agregar país o agente
1. Datos en `tests/data/<país>.data.ts` · 2. Extender `BeneficiaryPage` solo si faltan campos · 3. Test dentro del spec del país (o spec nuevo) con tags · 4. `npm run check` (tipos + lint + listado).

## Antes de cerrar
`npm run check`. Si falla un test: no subir timeouts ni tocar aserciones para ocultar un defecto → `e2e-test-healer`.
