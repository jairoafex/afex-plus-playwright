import { test } from "../fixtures";

/**
 * Diagnóstico de «Transferencias» (SVT) sin crear giros: abre plus-web, entra a /svt por el menú y registra durante 25 s lo que
 * pasa en el navegador (consola, errores de página, llamadas fallidas, scripts cargados). Sirve para entender por qué el
 * micro-frontend queda vacío en la sesión automática (HP11). Resultado: solo la salida de consola, no escribe evidencia.
 */
test.describe("Diagnóstico de SVT (sin crear giros)", { tag: "@explore" }, () => {
  test("svt-diagnostico", async ({ page }) => {
    test.setTimeout(120_000);
    const log: string[] = [];
    const scripts: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") log.push(`[consola ${m.type()}] ${m.text().slice(0, 300)}`);
    });
    page.on("pageerror", (e) => log.push(`[error de página] ${e.message.slice(0, 300)}`));
    page.on("requestfailed", (r) => log.push(`[petición fallida] ${r.method()} ${r.url().slice(0, 170)} · ${r.failure()?.errorText ?? ""}`));
    page.on("response", (r) => {
      if (r.status() >= 400) log.push(`[http ${r.status()}] ${r.request().method()} ${r.url().slice(0, 170)}`);
      if (r.request().resourceType() === "script") scripts.push(`${r.status()} ${r.url().slice(0, 150)}`);
    });

    await page.locator('a[href="/svt"]').first().click();
    await page.waitForURL(/\/svt/, { timeout: 30_000 });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- diagnóstico: se observa un período fijo, no una condición
    await page.waitForTimeout(25_000);

    const main = await page.locator("main").first().innerHTML().catch(() => "(sin <main>)");
    const pendientes = await page.getByText("Pendientes", { exact: true }).count();
    // eslint-disable-next-line no-console -- el resultado del diagnóstico es la salida de consola
    console.log(
      [`URL: ${page.url()}`, `«Pendientes» visibles: ${pendientes}`, `Largo del <main>: ${main.length}`, "--- scripts después de entrar a /svt ---", ...scripts.slice(-12), "--- consola y red ---", ...(log.length ? log : ["(sin errores registrados)"])].join("\n")
    );
  });
});
