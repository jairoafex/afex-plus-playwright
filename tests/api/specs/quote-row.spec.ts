import { test, expect } from "@playwright/test";
import { rowMatchesFilters } from "../../../utils/helpers/quoteRow.helper";

/** Selección de la fila de cotización (sin red): textos que debe y que no debe contener. */
test.describe("Fila de cotización: filtros", { tag: ["@api", "@quote-row"] }, () => {
  const deposito = "Afex Pay Depósito 3,50 USD 150,00 USD 563,00 PEN";
  const wallet = "Afex Pay Wallet 3,50 USD 150,00 USD 563,00 PEN";

  test("Exige todos los textos, sin distinguir mayúsculas ni tildes", () => {
    expect(rowMatchesFilters(deposito, ["afex pay", "DEPOSITO"])).toBe(true);
    expect(rowMatchesFilters(deposito, ["Afex Pay", "Wallet"])).toBe(false);
    expect(rowMatchesFilters(deposito, [])).toBe(true);
  });

  test("Un texto con «!» no debe aparecer en la fila", () => {
    expect(rowMatchesFilters(deposito, ["Afex Pay", "Depósito", "!Wallet"])).toBe(true);
    expect(rowMatchesFilters("Afex Pay Wallet Depósito", ["Afex Pay", "Depósito", "!Wallet"])).toBe(false);
    expect(rowMatchesFilters(wallet, ["Afex Pay", "Wallet", "!Depósito"])).toBe(true);
  });

  test("La exclusión también ignora mayúsculas y tildes", () => {
    expect(rowMatchesFilters("Banco WALLET", ["Banco", "!wallet"])).toBe(false);
    expect(rowMatchesFilters("Banco Depósito", ["Banco", "!DEPOSITO"])).toBe(false);
  });
});
