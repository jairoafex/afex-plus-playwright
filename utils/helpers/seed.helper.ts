import { Faker, en } from "@faker-js/faker";
import { env } from "../config/env";

/**
 * Datos aleatorios reproducibles. Cada valor sale de (semilla de la corrida, ámbito): el mismo par da siempre el mismo valor,
 * sin importar el orden de ejecución ni el número de workers. El ámbito identifica para qué es el dato (p. ej. `VE-D01:monto`).
 * La semilla es `env.seed` (SEED, o el runId): se guarda en scenario.json para rastrear y repetir cada ejecución.
 */

/** FNV-1a de 32 bits: pasa un texto a un entero sin signo. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: generador pseudoaleatorio de [0, 1) a partir de un entero. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const scopeSeed = (scope: string, seed: string): number => hashSeed(`${seed}|${scope}`);

/** Entero reproducible en [min, max] para ese ámbito. */
export function seededInt(scope: string, min: number, max: number, seed: string = env.seed): number {
  return Math.floor(mulberry32(scopeSeed(scope, seed))() * (max - min + 1)) + min;
}

/** Solo letras ASCII: evita choques con las validaciones de los formularios. */
function asciiName(value: string, fallback: string): string {
  return value.normalize("NFD").replace(/[^A-Za-z]/g, "") || fallback;
}

/** Nombre y apellido reproducibles para ese ámbito: permiten repetir la ejecución sin que AFEX detecte un giro duplicado. */
export function seededPerson(scope: string, seed: string = env.seed): { name: string; surname: string } {
  const faker = new Faker({ locale: [en] });
  faker.seed(scopeSeed(scope, seed));
  return { name: asciiName(faker.person.firstName(), "Prueba"), surname: asciiName(faker.person.lastName(), "Automatizada") };
}
