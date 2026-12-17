import { test } from "../../fixtures";
import { giroOptions, scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";
import { PERU_DATOS_REALES, PERU_EFECTIVO, PERU_MONEYGRAM, PERU_SCENARIOS, PERU_YAPE } from "../../data/peru.data";

test.describe("Perú — envíos", { tag: ["@peru", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático (p. ej. con CI=1) crearía otro.
  test.describe.configure({ retries: 0 });

  // Efectivo: BCP con monto aleatorio en USD (datos: PERU_EFECTIVO).
  test.describe("Efectivo", { tag: ["@efectivo", "@bcp"] }, () => {
    for (const sc of PERU_EFECTIVO) {
      test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
        await scenarioFlow.run(sc);
      });
    }
  });

  // Efectivo con MoneyGram y monto bajo fijo (datos: PERU_MONEYGRAM).
  test.describe("MoneyGram", { tag: ["@efectivo", "@moneygram"] }, () => {
    for (const sc of PERU_MONEYGRAM) {
      test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
        await scenarioFlow.run(sc);
      });
    }
  });

  // Depósito / wallet: Yape con monto aleatorio en PEN (datos: PERU_YAPE).
  test.describe("Depósito / Wallet", { tag: ["@wallet", "@yape"] }, () => {
    for (const sc of PERU_YAPE) {
      test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
        await scenarioFlow.run(sc);
      });
    }
  });
});

// Giros con cuentas/teléfonos reales de prueba y monto fijo en PEN («Monto a Recibir»); datos: PERU_DATOS_REALES.
test.describe("Perú — envíos con datos reales", { tag: ["@peru", "@giro", "@datos-reales"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of PERU_DATOS_REALES) {
    test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});

// Cotizador y cadena de montos (AGR-13030): cotización → resumen → recaudación → giro → detalle.
test.describe("Perú — cotizador y cadena de montos", { tag: ["@peru", "@cotizador", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of PERU_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
