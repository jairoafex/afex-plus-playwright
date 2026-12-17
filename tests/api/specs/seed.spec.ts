import { test, expect } from "@playwright/test";
import { hashSeed, seededInt, seededPerson } from "../../../utils/helpers/seed.helper";

/** Datos aleatorios reproducibles (sin red): el mismo (semilla, ámbito) da siempre el mismo valor. */
test.describe("Datos aleatorios reproducibles", { tag: ["@api", "@seed"] }, () => {
  test("El mismo ámbito y semilla dan el mismo monto; otro ámbito u otra semilla dan otro", () => {
    expect(seededInt("VE-D01:monto", 20, 80, "corrida-1")).toBe(seededInt("VE-D01:monto", 20, 80, "corrida-1"));
    const values = new Set([
      seededInt("VE-D01:monto", 1, 1_000_000, "corrida-1"),
      seededInt("VE-D02:monto", 1, 1_000_000, "corrida-1"),
      seededInt("VE-D01:monto", 1, 1_000_000, "corrida-2"),
    ]);
    expect(values.size).toBe(3);
  });

  test("Los enteros respetan el rango, incluidos los extremos", () => {
    const seen = Array.from({ length: 300 }, (_, i) => seededInt(`ámbito-${i}`, 5, 8, "semilla"));
    expect(Math.min(...seen)).toBe(5);
    expect(Math.max(...seen)).toBe(8);
    expect(seededInt("x", 7, 7, "semilla")).toBe(7);
  });

  test("El resultado no depende del orden de las llamadas", () => {
    const first = [seededInt("a", 1, 1000, "s"), seededInt("b", 1, 1000, "s")];
    const second = [seededInt("b", 1, 1000, "s"), seededInt("a", 1, 1000, "s")].reverse();
    expect(second).toEqual(first);
  });

  test("La persona es reproducible, de solo letras ASCII y distinta por ámbito", () => {
    const a = seededPerson("VE-D01:beneficiario", "corrida-1");
    expect(seededPerson("VE-D01:beneficiario", "corrida-1")).toEqual(a);
    expect(a.name).toMatch(/^[A-Za-z]+$/);
    expect(a.surname).toMatch(/^[A-Za-z]+$/);
    expect(seededPerson("VE-D02:beneficiario", "corrida-1")).not.toEqual(a);
  });

  test("El hash es estable (no cambia entre versiones de Node)", () => {
    expect(hashSeed("")).toBe(0x811c9dc5);
    expect(hashSeed("a")).toBe(0xe40c292c);
  });
});
