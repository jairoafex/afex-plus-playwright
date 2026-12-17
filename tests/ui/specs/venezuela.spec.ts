import { test } from "../../fixtures";
import { giroOptions, scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";
import { VENEZUELA_DEPOSITO, VENEZUELA_SCENARIOS, VENEZUELA_WALLET } from "../../data/venezuela.data";

test.describe("Venezuela — Cbpay envíos", { tag: ["@venezuela", "@cbpay", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático (p. ej. con CI=1) crearía otro.
  test.describe.configure({ retries: 0 });

  // Depósito: giros con y sin tarifa, monto a enviar y monto a recibir (datos: VENEZUELA_DEPOSITO).
  test.describe("Depósito", { tag: "@deposito" }, () => {
    for (const sc of VENEZUELA_DEPOSITO) {
      test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
        await scenarioFlow.run(sc);
      });
    }
  });

  // Wallet: Venezuela no expone «Wallet» como pestaña de filtro; el escenario cotiza en «Todos» con ciudad
  // y elige la fila Cbpay Wallet de la tabla de agentes (datos: VENEZUELA_WALLET).
  test.describe("Wallet", { tag: "@wallet" }, () => {
    for (const sc of VENEZUELA_WALLET) {
      test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
        await scenarioFlow.run(sc);
      });
    }
  });
});

// Cotizador y cadena de montos (AGR-13030): cotización → resumen → recaudación → giro → detalle.
test.describe("Venezuela — cotizador y cadena de montos", { tag: ["@venezuela", "@cotizador", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of VENEZUELA_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
