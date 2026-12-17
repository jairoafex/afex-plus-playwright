/**
 * Herramienta de exploración (proyecto `explore`, solo con `npm run explore`): NO es parte de la suite.
 * Recorre el flujo de un escenario existente (con campos cambiados) hasta una etapa y vuelca en
 * evidence/_discovery/<clave>-<etapa>.{json,jpg} lo que muestra la pantalla (formularios, botones, modales)
 * y las llamadas de red (<clave>-net.json). Sirve para mapear flujos nuevos antes de automatizarlos.
 *
 * Etapas (`upTo`): quote (hasta la tabla de cotizaciones) · summary (resumen, antes de crear el giro) ·
 * collect (pantalla de formas de recaudación con «Efectivo» elegido; al «Continuar» del resumen se crea un PRE-GIRO).
 * Esta herramienta nunca recauda: los giros se completan con los specs de la suite.
 *
 * Filtrar: npm run explore -- --grep "CP025"
 */
import { test } from "../fixtures";
import type { Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { CLIENT_NAME } from "../data/common.data";
import { SCENARIOS } from "../data/quote-scenarios";
import { paths } from "../../utils/config/env";
import { seededPerson } from "../../utils/helpers/seed.helper";
import type { GiroScenario } from "../types/scenario.types";

const OUT = path.join(paths.evidence, "_discovery");

interface Target {
  key: string;
  /** Escenario del que se parte (id de PRUEBAS.md, por ejemplo CP026). */
  base: string;
  override: Partial<GiroScenario>;
  upTo: "quote" | "summary" | "collect";
  /** En la etapa `collect`: no elige «Efectivo»; vuelca las formas de recaudación y la tarjeta GetNet (sin recaudar). */
  getnet?: boolean;
  /** En la etapa `collect`: transferencia bancaria. Recauda, abre el detalle y vuelca el menú «Transferencias» (sin validar la transferencia). */
  wire?: boolean;
  /** Sin giro nuevo: abre el menú «Transferencias» con un giro PRE-GIRO ya creado (lo lee de <clave>-giro.txt) y vuelca la pantalla. */
  nav?: boolean;
}

const TARGETS: Target[] = [
  // CP025: el cotizador no admite decimales en USD; en CLP entero se obtiene un USD con centavos (166.170 / 997 = 166,67)
  { key: "CP025-166170", base: "CP026", override: { sendCurrency: "CLP", amount: "166170" }, upTo: "quote" },
  // Montos altos (> 3.000 USD): el sistema pide campos de cumplimiento y/o origen de fondos
  { key: "ALTO-CO", base: "CP045b", override: { amount: "3500", includeFee: false, client: "168285930", rowFilter: ["Moneygram", "Efectivo"], beneficiary: {} }, upTo: "summary" },
  { key: "ALTO-BO", base: "CP045a", override: { amount: "3500", includeFee: false, client: "168285930", rowFilter: ["Moneygram", "Efectivo"], beneficiary: {} }, upTo: "summary" },
  // CP035: pantalla de recaudación en efectivo (ya automatizado: «Monto a recaudar» = parte vendida en CLP, el resto en USD)
  { key: "CP035-mixto", base: "CP036", override: {}, upTo: "collect" },
  // CP038: cómo se ofrece GetNet en la pantalla de recaudación (solo mapea; el pago exige la terminal)
  { key: "CP038-getnet", base: "CP036", override: {}, upTo: "collect", getnet: true },
  // C-F08: transferencia bancaria (a verificar): se recauda, queda PRE-GIRO y se valida en el menú «Transferencias»
  { key: "CP040-transferencia", base: "CP036", override: { amount: "18" }, upTo: "collect", wire: true },
  // Mapea el menú «Transferencias» con un PRE-GIRO existente (no crea giros)
  { key: "CP040-transferencia", base: "CP036", override: {}, upTo: "collect", nav: true },
];

/** Lo que muestra la pantalla ahora: títulos, botones, formularios, modales y texto. */
async function dumpScreen(page: Page, key: string, stage: string): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const data = await page.evaluate(() => {
    const visible = (e: Element) => !!(e as HTMLElement).offsetParent;
    const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
    return {
      url: location.href,
      headings: [...document.querySelectorAll("h1,h2,h3,h4")].filter(visible).map((e) => clean(e.textContent)),
      buttons: [...document.querySelectorAll("button")].filter(visible).map((b) => clean(b.textContent)).filter(Boolean),
      validation: [...document.querySelectorAll(".ant-form-item-explain-error, .ant-form-item-explain, .ant-message-notice, .ant-notification-notice")].filter(visible).map((e) => clean(e.textContent)),
      modals: [...document.querySelectorAll(".ant-modal-content")].filter(visible).map((m) => clean((m as HTMLElement).innerText).slice(0, 2000)),
      form: [...document.querySelectorAll(".ant-form-item")].filter(visible).map((e) => ({
        label: clean(e.querySelector("label")?.textContent) || null,
        required: !!e.querySelector("label.ant-form-item-required"),
        kind: e.querySelector(".ant-select") ? "select" : e.querySelector("textarea") ? "textarea" : "input",
        fields: [...e.querySelectorAll("input,textarea")].map((i) => ({
          id: i.id || null,
          name: i.getAttribute("name"),
          placeholder: i.getAttribute("placeholder"),
          type: i.getAttribute("type"),
        })),
      })),
      // Controles visibles (campos, radios, casillas) con valor y etiqueta: sirven para mapear pantallas sin `.ant-form-item`
      controls: [...document.querySelectorAll("input,textarea,select")].filter((i) => visible(i) || i.closest("label")).map((i) => {
        const el = i as HTMLInputElement;
        return {
          type: el.type,
          id: el.id || null,
          name: el.name || null,
          value: el.value,
          checked: el.checked,
          readOnly: el.readOnly,
          disabled: el.disabled,
          placeholder: el.placeholder || null,
          label: clean(el.closest("label")?.textContent) || null,
        };
      }),
      text: clean((document.querySelector("main") ?? document.body).textContent).slice(0, 2500),
      // Tablas visibles: encabezados y las primeras filas con lo que hay dentro de cada celda (campos, selectores, botones)
      tables: [...document.querySelectorAll("table")].filter(visible).slice(0, 3).map((tb) => ({
        headers: [...tb.querySelectorAll("thead th")].map((h) => clean(h.textContent)),
        rows: [...tb.querySelectorAll("tbody tr")].slice(0, 3).map((tr) => [...tr.querySelectorAll("td")].map((td) => ({
          text: clean(td.textContent).slice(0, 80),
          has: [td.querySelector("input") && "input", td.querySelector(".ant-select") && "select", td.querySelector(".ant-picker") && "picker", td.querySelector("button") && "button", td.querySelector("svg,img,.anticon") && "icono"].filter(Boolean),
          html: td.innerHTML.replace(/\s+/g, " ").slice(0, 260),
        }))),
      })),
    };
  });
  fs.writeFileSync(path.join(OUT, `${key}-${stage}.json`), JSON.stringify(data, null, 2));
  await page.screenshot({ path: path.join(OUT, `${key}-${stage}.jpg`), fullPage: true, type: "jpeg", quality: 70 });
}

test.describe("Exploración de flujos nuevos (nunca recauda; en las etapas collect y wire crea PRE-GIROS reales)", { tag: "@explore" }, () => {
  for (const t of TARGETS) {
    test(`${t.key}${t.nav ? " (menú)" : ""}`, async ({ page, feelookupPage, beneficiaryPage, transferCollectionPage, transferDetailsPage }) => {
      test.setTimeout(240_000);
      fs.mkdirSync(OUT, { recursive: true });
      const sc: GiroScenario = { ...SCENARIOS[t.base], ...t.override };

      // Llamadas de la API (xhr/fetch) con su estado y un extracto de la respuesta
      const net: { method: string; url: string; status: number; request?: string; response?: string }[] = [];
      page.on("response", (r) => {
        const type = r.request().resourceType();
        if (type !== "xhr" && type !== "fetch") return;
        void r
          .text()
          .then((body) => net.push({ method: r.request().method(), url: r.url(), status: r.status(), request: r.request().postData()?.slice(0, 800), response: body.slice(0, 1800) }))
          .catch(() => undefined);
      });

      if (t.nav) {
        const code = fs.readFileSync(path.join(OUT, `${t.key}-giro.txt`), "utf8").trim();
        const links = await page.evaluate(() =>
          [...document.querySelectorAll("a")].map((a) => ({ text: (a.textContent ?? "").replace(/\s+/g, " ").trim(), href: a.getAttribute("href"), visible: !!(a as HTMLElement).offsetParent })).filter((a) => a.text)
        );
        fs.writeFileSync(path.join(OUT, `${t.key}-nav.json`), JSON.stringify(links, null, 2));
        const href = links.find((l) => l.href === "/svt")?.href;
        if (!href) throw new Error("No hay un enlace «Transferencias» en el menú");
        await page.locator(`a[href="${href}"]`).first().click(); // navegación del front (sin recargar): una recarga pide volver a ingresar
        await page.waitForURL(/\/svt/, { timeout: 30_000 });
        await page.getByText("Pendientes", { exact: true }).first().waitFor({ state: "visible", timeout: 60_000 });
        await dumpScreen(page, t.key, "menu-inicial");
        await page.getByText("Pendientes", { exact: true }).first().click();
        await page.locator("tbody tr", { hasText: code }).first().waitFor({ state: "visible", timeout: 30_000 });
        await dumpScreen(page, t.key, "transferencias-pendientes");
        fs.writeFileSync(path.join(OUT, `${t.key}-fila.html`), (await page.locator("tbody tr", { hasText: code }).first().innerHTML()).replace(/\s+/g, " "));

        return;
      }

      let stage = "inicio";
      try {
        stage = "cotizacion";
        await feelookupPage.typeCountry(sc.country);
        await feelookupPage.selectMethodPayment(sc.method);
        if (sc.city) await feelookupPage.typeCity(sc.city);
        await feelookupPage.clickOnAmountType(sc.amountType);
        if (sc.amountType === "Enviar" && sc.sendCurrency) await feelookupPage.selectSendCurrency(sc.sendCurrency);
        if (sc.amountType === "Enviar") await feelookupPage.typeAmountToSend(sc.amount);
        else await feelookupPage.typeAmountToReceive(sc.amount);
        if (sc.includeFee) await feelookupPage.clickOnIncludeFee();
        if (sc.promocode) await feelookupPage.typePromocode(sc.promocode);
        await feelookupPage.clickOnSearchQuotations();
        await feelookupPage.typeClient(sc.client ?? CLIENT_NAME);
        await dumpScreen(page, t.key, "cliente-buscado");
        await feelookupPage.clickOnClientFound();
        await feelookupPage.clickOnClientNotPresent();
        await feelookupPage.checkAgentQuotes();
        await dumpScreen(page, t.key, "cotizacion");
        if (t.upTo === "quote") return;

        stage = "agente";
        await feelookupPage.selectQuoteRow(...sc.rowFilter);
        await feelookupPage.clickOnBtnNext();
        await dumpScreen(page, t.key, "tras-agente");

        stage = "beneficiario";
        await beneficiaryPage.checkBeneficiaryForm();
        await beneficiaryPage.clickOnRegisterNewBeneficiary();
        const person = seededPerson(`explore:${sc.id}:beneficiario`);
        await beneficiaryPage.fillById("recipientNames", person.name);
        await beneficiaryPage.fillById("recipientSurnames", person.surname);
        for (const [id, value] of Object.entries(sc.beneficiary.selects ?? {})) await beneficiaryPage.selectById(id, value);
        for (const [id, value] of Object.entries(sc.beneficiary.inputs ?? {})) await beneficiaryPage.fillById(id, value);
        await dumpScreen(page, t.key, "beneficiario");

        // Campos que el formulario exige además de los del escenario: elige la primera opción de cada selector
        // (guardando la lista completa) y marca las declaraciones.
        const options: Record<string, string[]> = {};
        const selects = page.locator(".ant-form-item:has(.ant-select)");
        for (let i = 0; i < (await selects.count()); i++) {
          const item = selects.nth(i);
          if ((await item.locator(".ant-select-selection-item").count()) > 0) continue; // ya tiene valor
          const id = (await item.locator("input").first().getAttribute("id")) ?? `select-${i}`;
          await item.locator(".ant-select-selector").first().click();
          const dropdown = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
          options[id] = (await dropdown.allInnerTexts()).slice(0, 40);
          await dropdown.first().click();
        }
        const unchecked = page.locator("input[type='checkbox']:not(:checked)");
        for (let i = (await unchecked.count()) - 1; i >= 0; i--) await unchecked.nth(i).check();
        fs.writeFileSync(path.join(OUT, `${t.key}-opciones.json`), JSON.stringify(options, null, 2));
        await dumpScreen(page, t.key, "beneficiario-completo");

        stage = "resumen";
        await beneficiaryPage.clickOnContinue();
        await page.locator(".summary-container").waitFor({ state: "visible", timeout: 20_000 }).catch(() => undefined);
        await dumpScreen(page, t.key, "tras-beneficiario");
        if (t.upTo === "summary") return;

        stage = "recaudacion";
        await beneficiaryPage.continueFromSummary();
        if (t.getnet) {
          await page.getByText("Transbank (TBK)", { exact: true }).first().waitFor({ state: "visible", timeout: 60_000 });
          await dumpScreen(page, t.key, "recaudacion-formas");
          const getnet = page.getByText(/getnet/i).first();
          await getnet.waitFor({ state: "visible", timeout: 15_000 });
          await getnet.click();
          await page.getByRole("heading", { name: "Recaudación por GetNet" }).waitFor({ state: "visible", timeout: 15_000 });
          await dumpScreen(page, t.key, "recaudacion-getnet");
          return;
        }
        if (t.wire) {
          const wire = page.getByText("Transferencia bancaria", { exact: true }).first();
          await wire.waitFor({ state: "visible", timeout: 60_000 });
          await wire.click();
          await page.getByText("Recaudación por transferencia").waitFor({ state: "visible", timeout: 15_000 });
          await dumpScreen(page, t.key, "transferencia-formulario");
          stage = "recaudar";
          await transferCollectionPage.clickOnCollectTransfer();
          await page.getByText("Información Bancaria", { exact: true }).waitFor({ state: "visible", timeout: 60_000 });
          await dumpScreen(page, t.key, "info-bancaria");
          await page.getByRole("button", { name: "Ir al detalle del giro" }).click();
          await transferDetailsPage.expectGiroCode(/^ZB\d{8}$/);
          const code = await transferDetailsPage.getTransferCode();
          fs.writeFileSync(path.join(OUT, `${t.key}-giro.txt`), code);
          await dumpScreen(page, t.key, "detalle-pre-giro");
          stage = "menu-transferencias";
          await page.getByText("Transferencias", { exact: true }).first().click();
          await page.getByRole("tab", { name: /Pendientes/ }).or(page.getByText("Pendientes", { exact: true })).first().click();
          const search = page.getByPlaceholder(/Nombre, RUT, código AFEX/i);
          await search.waitFor({ state: "visible", timeout: 30_000 });
          await search.fill(code);
          await page.locator("tbody tr", { hasText: code }).first().waitFor({ state: "visible", timeout: 30_000 });
          await dumpScreen(page, t.key, "transferencias-pendientes");
          const row = page.locator("tbody tr", { hasText: code }).first();
          fs.writeFileSync(path.join(OUT, `${t.key}-fila.html`), (await row.innerHTML()).replace(/\s+/g, " "));
          return;
        }
        await transferCollectionPage.chooseCashAction("EXCHANGE");
        await dumpScreen(page, t.key, "recaudacion-efectivo");
      } catch (error) {
        await dumpScreen(page, t.key, `error-en-${stage}`).catch(() => undefined);
        throw error;
      } finally {
        fs.writeFileSync(path.join(OUT, `${t.key}-net.json`), JSON.stringify(net, null, 2));
      }
    });
  }
});
