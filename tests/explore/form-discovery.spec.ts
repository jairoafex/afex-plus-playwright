/**
 * Herramienta de exploración (proyecto `explore`, solo con `npm run explore`): NO es parte de la suite.
 * Recorre el flujo hasta el formulario de «Nuevo Beneficiario» y vuelca sus campos, selectores y opciones
 * en evidence/_discovery/. Se detiene antes de «Continuar», por lo que no crea giros.
 * Úsala (rol Explorer) para conocer el formulario de un país/agente nuevo antes de automatizarlo.
 *
 * Agregar un destino: sumar una entrada a TARGETS. Filtrar: npm run explore -- --grep "EC-GY"
 */
import { test } from "../fixtures";
import type { Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { CLIENT_NAME } from "../data/common.data";
import { paths } from "../../utils/config/env";
import type { AmountType, MethodPayment } from "../types/feelookup.types";

const OUT = path.join(paths.evidence, "_discovery");

interface Target {
  key: string;
  country: string;
  city?: string;
  method: MethodPayment;
  amountType: AmountType;
  amount: string;
  includeFee?: boolean;
  promocode?: string;
  /** Texto(s) candidatos para elegir la fila del agente («parte1|parte2» = ambas partes en la fila). */
  agents: string[];
}

const TARGETS: Target[] = [
  { key: "EC-GY-efe", country: "Ecuador", city: "Guayaquil", method: "Todos", amountType: "Enviar", amount: "101", includeFee: true, agents: ["Guayaquil|Efectivo"] },
  { key: "EC-GY-dep", country: "Ecuador", city: "Guayaquil", method: "Todos", amountType: "Enviar", amount: "101", includeFee: true, agents: ["Guayaquil|Dep"] },
  { key: "EC-DC-efe", country: "Ecuador", city: "Quito", method: "Todos", amountType: "Enviar", amount: "24", agents: ["Delgado|Efectivo"] },
  { key: "BO-BG-efe", country: "Bolivia", city: "La paz", method: "Todos", amountType: "Recibir", amount: "334", agents: ["Ganadero|Efectivo"] },
  { key: "BO-BG-wal", country: "Bolivia", city: "La paz", method: "Todos", amountType: "Recibir", amount: "334", agents: ["Ganadero|Wallet"] },
  { key: "CO-FP", country: "Colombia", city: "Bogota", method: "Todos", amountType: "Recibir", amount: "251000", agents: ["Banco W", "Financiera", "Pagos"] },
  { key: "VE-BY-wal", country: "Venezuela", method: "Depósito", amountType: "Recibir", amount: "30100", agents: ["Cbpay|Wallet"] },
  { key: "PE-AP-dep", country: "Perú", method: "Depósito", amountType: "Recibir", amount: "563", agents: ["Afex Pay", "Afexpay"] },
  { key: "PE-AP-wal", country: "Perú", method: "Depósito", amountType: "Recibir", amount: "510", agents: ["Afex Pay|Wallet"] },
  { key: "PE-YP-wal", country: "Perú", method: "Depósito", amountType: "Recibir", amount: "510", agents: ["Yape"] },
  // Giros nacionales (C-N01 a C-N09): Chile, envía y recibe CLP; el agente es «Casa Matriz» (AF, «Afex Giro Matriz»)
  { key: "CL-AF", country: "Chile", city: "Santiago", method: "Todos", amountType: "Enviar", amount: "33000", agents: ["Casa Matriz", "Matriz", "Afex Giro"] },
];

interface FormItem {
  label: string | null;
  kind: "select" | "textarea" | "input";
  fields: { id: string | null; name: string | null; placeholder: string | null; type: string | null }[];
  options?: string[];
}

/** Campos del formulario visible: etiqueta, tipo, ids de los inputs. */
async function dumpForm(page: Page): Promise<FormItem[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll(".ant-form-item")].map((e) => ({
      label: e.querySelector("label")?.textContent?.trim() ?? null,
      kind: e.querySelector(".ant-select") ? ("select" as const) : e.querySelector("textarea") ? ("textarea" as const) : ("input" as const),
      fields: [...e.querySelectorAll("input,textarea")].map((i) => ({
        id: i.id || null,
        name: i.getAttribute("name"),
        placeholder: i.getAttribute("placeholder"),
        type: i.getAttribute("type"),
      })),
    }))
  );
}

/** Todas las filas de la tabla de cotizaciones (recorre la paginación). */
async function readQuoteRows(page: Page): Promise<string[]> {
  const rows: string[] = [];
  const next = page.locator(".ant-pagination-next button");
  do {
    rows.push(...(await page.locator("tbody.ant-table-tbody tr").allInnerTexts()).map((r) => r.replace(/\s+/g, " ").trim()));
    if ((await next.count()) === 0 || (await next.isDisabled())) break;
    await next.click();
  } while (rows.length < 500);
  return rows;
}

test.describe("Reconocimiento de formularios (sin crear giros)", { tag: "@explore" }, () => {
  for (const t of TARGETS) {
    test(`Beneficiario ${t.key}`, async ({ page, feelookupPage, beneficiaryPage }) => {
      test.setTimeout(240_000);
      fs.mkdirSync(OUT, { recursive: true });

      await feelookupPage.typeCountry(t.country);
      await feelookupPage.selectMethodPayment(t.method);
      if (t.city) await feelookupPage.typeCity(t.city);
      await feelookupPage.clickOnAmountType(t.amountType);
      if (t.amountType === "Enviar") await feelookupPage.typeAmountToSend(t.amount);
      else await feelookupPage.typeAmountToReceive(t.amount);
      if (t.includeFee) await feelookupPage.clickOnIncludeFee();
      if (t.promocode) await feelookupPage.typePromocode(t.promocode);
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();
      await feelookupPage.checkAgentQuotes();

      fs.writeFileSync(path.join(OUT, `${t.key}-cotizaciones.json`), JSON.stringify(await readQuoteRows(page), null, 2));
      await page.screenshot({ path: path.join(OUT, `${t.key}-cotizaciones.jpg`), fullPage: true, type: "jpeg", quality: 70 });

      // Vuelve a la página 1 y elige el primer agente candidato que exista
      const firstPageButton = page.locator(".ant-pagination-item-1");
      if (await firstPageButton.count()) await firstPageButton.click();
      let chosen = "";
      for (const candidate of t.agents) {
        try {
          chosen = await feelookupPage.selectQuoteRow(...candidate.split("|"));
          break;
        } catch {
          /* siguiente candidato */
        }
      }
      if (!chosen) throw new Error(`Ningún agente coincide: ${t.agents.join(", ")}`);
      await feelookupPage.clickOnBtnNext();
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await page.locator("#form_item_recipientNames").waitFor({ state: "visible" });
      await page.screenshot({ path: path.join(OUT, `${t.key}-beneficiario.jpg`), fullPage: true, type: "jpeg", quality: 70 });

      // Opciones de cada selector del formulario
      const form = await dumpForm(page);
      const selects = page.locator(".ant-form-item:has(.ant-select)");
      for (let i = 0; i < (await selects.count()); i++) {
        const item = selects.nth(i);
        const label = (await item.locator("label").first().innerText()).trim();
        const entry = form.find((x) => x.label === label && x.kind === "select");
        if (!entry) continue;
        await item.locator(".ant-select-selector").first().click();
        entry.options = (await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts()).slice(0, 25);
        await page.keyboard.press("Escape");
      }
      fs.writeFileSync(path.join(OUT, `${t.key}-beneficiario.json`), JSON.stringify({ chosen, form }, null, 2));
    });
  }
});
