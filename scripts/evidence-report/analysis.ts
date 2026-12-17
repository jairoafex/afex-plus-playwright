/** Montos de la cadena cotización → creación → detalle y tabla de tarifas de un caso. */
import { parseEs, num, money, roundHalfEven, clean, apiPath } from "./format";
import { cardCharge as cardChargeOf } from "./card";
import type { QuoteScenario } from "../../tests/types/scenario.types";
import type { Json, Call, Snap, Check } from "./types";
import { QUOTE_LOOKUP_RE, quoteLookupData } from "./quoteLookup";

export interface Analysis {
  checks: Check[];
  facts: [string, string][];
  quoteTable: { origin: string; agent: string; method: string; fee: string; total: string; receive: string }[];
  quoteInfo: string;
  feesTable: { label: string; field: string; quote: number | null; created: number | null; detail: number | null; modal: number | null; modalTxt: string | null; clpCreated: number | null; clpDetail: number | null; ok: boolean | null }[];
  feesCur: string;
}

export function analyze(scenario: QuoteScenario, giroCode: string, calls: Call[], snaps: Snap[]): Analysis {
  const find = (re: RegExp, method = "POST") => calls.filter((c) => c.method === method && re.test(apiPath(c.url))).sort((a, b) => a.seq - b.seq);
  const feel = find(QUOTE_LOOKUP_RE).pop();
  const lookup = quoteLookupData(feel?.responseBody);
  // En montos altos el primer `create` responde 400 (exige Cumplimiento): el giro es el del `create` que respondió 200
  const create = find(/\/remittance\/create$/).find((c) => c.status === 200) ?? find(/\/remittance\/create$/)[0];
  // `collect` puede dar 504 y el front lo reintenta: vale el último que respondió 200 (ver verification.ts)
  const collects = find(/\/proxy-remittance-v1\/collect$/);
  const collect = collects.filter((c) => c.status === 200).pop() ?? collects[0];
  const confirm = find(/\/proxy-remittance-v1\/confirm$/)[0];
  const detailCall = find(/\/remittance\/[^/]+\/detail$/, "GET").pop();

  const quoteId = create?.requestBody?.quoteId;
  const quote = lookup?.quotes?.find((q: Json) => q.id === quoteId);
  const created = create?.responseBody?.data?.data;
  const det = detailCall?.responseBody?.data?.data;
  const col = det?.orderDetails?.collectionDetails?.[0];
  const collectQuote = collect?.responseBody?.data?.data?.quote;
  // Giro nacional (Chile): cotización de cobro CLP → CLP, sin dólares; los controles en USD no aplican
  const national = collectQuote?.fromCurrency === "CLP" && collectQuote?.toCurrency === "CLP";

  const payCur: string = feel?.requestBody?.originCurrency ?? "USD";
  const recCur: string = quote?.receive?.currency ?? "USD";
  const rate: number | undefined = quote?.transfer?.exchangeRate;
  /** Cotizaciones en CLP (envía CLP o «Monto a recibir» con recaudación en CLP): tarifa y total vienen en CLP. */
  const clpMode = payCur === "CLP";
  // Agente integrado (MoneyGram): la cotización trae solo `payment.amount` (en USD); el total en USD y en CLP se deriva con el TC
  const totalUSD = (quote?.payment?.amountUSD ?? (payCur === "USD" && typeof quote?.payment?.amount === "number" ? quote.payment.amount : undefined)) as number | undefined;

  const text = (stage: string) => snaps.find((s) => s.stage === stage)?.text ?? "";

  // Fila elegida en pantalla: Agente | Forma de pago | Tarifa | Monto a recaudar | Monto a recibir
  const cells = text("seleccion-agente").split(/\s*[\n\t]+\s*/).map((c) => c.trim()).filter(Boolean);
  // La fila termina siempre en Tarifa | Monto a recaudar | Monto a recibir; el agente puede tener varias palabras o una etiqueta
  // («Sugerido Afex · Afex Pay · Depósito»), así que se leen desde el final y no por posición
  const [uiFeeTxt, uiTotalTxt, uiReceiveTxt] = cells.slice(-3);
  const uiAgent = cells[0];
  const uiMethod = cells[cells.length - 4];
  const [uiFee, uiTotal, uiReceive] = [uiFeeTxt, uiTotalTxt, uiReceiveTxt].map(parseEs);

  const sum = text("resumen-transaccion");
  const sumRaw = (label: string) => sum.match(new RegExp(`${label}\\s+([A-Z]{3}\\s+[\\d.,]+)`))?.[1];
  const sumGet = (label: string) => parseEs(sum.match(new RegExp(`${label}\\s+[A-Z]{3}\\s+([\\d.,]+)`))?.[1]);
  // El modal «Recaudación exitosa» queda al final del texto: con tarjeta y en el efectivo mixto el texto capturado es toda la pantalla
  const modalFull = text("giro-creado");
  const modalAt = modalFull.lastIndexOf("Recaudación exitosa");
  const modal = modalAt >= 0 ? modalFull.slice(modalAt) : modalFull;
  // Filas del «Detalle de la recaudación» del modal (una por moneda cobrada): «Peso Chileno  $ 57.000 CLP»
  const modalRows = (modal.match(/Detalle de la recaudaci[oó]n\s+Monto\s+([\s\S]*?)(?=Comisi[oó]n agente|Boleta electr|$)/)?.[1] ?? "")
    .split("\n")
    .map((l) => l.match(/^\s*([^\t$]+?)\s*\t\s*\$\s*([\d.,]+)\s*([A-Z]{3})\s*$/))
    .filter((m): m is RegExpMatchArray => m !== null);
  const modalAgent = parseEs(modal.match(/Comisi[oó]n agente\s+\$\s*([\d.,]+)/)?.[1]);
  const modalMatriz = parseEs(modal.match(/Comisi[oó]n matriz\s+\$\s*([\d.,]+)/)?.[1]);
  const modalAgentTxt = modal.match(/Comisi[oó]n agente\s+(\$\s*[\d.,]+\s*[A-Z]{3})/)?.[1];
  const modalMatrizTxt = modal.match(/Comisi[oó]n matriz\s+(\$\s*[\d.,]+\s*[A-Z]{3})/)?.[1];
  const modalDoc = modal.match(/N[uú]mero de documento:\s*(\d+)/)?.[1];

  const checks: Check[] = [];
  const fmtV = (v: number | string | null | undefined, cur?: string) => (typeof v === "number" ? money(v, cur) : v === null || v === undefined ? "sin dato" : String(v));
  const eq = (group: string, name: string, expected: number | string | null | undefined, actual: number | string | null | undefined, o: { tol?: number; cur?: string; note?: string; review?: boolean; shown?: string } = {}) => {
    const { tol = 0.005, cur, note, review, shown } = o;
    const both = typeof expected === "number" && typeof actual === "number";
    const same = expected === null || expected === undefined || actual === null || actual === undefined ? false : both ? Math.abs((expected as number) - (actual as number)) <= tol : String(expected) === String(actual);
    checks.push({ group, name, expected: fmtV(expected, cur), actual: shown ?? fmtV(actual, cur), ok: same ? true : review ? null : false, note });
  };

  const fee: number | undefined = quote?.fees?.total;
  const total: number | undefined = quote?.payment?.amount;
  const totalCLP: number | undefined = quote?.payment?.amountCLP ?? (totalUSD !== undefined && rate ? roundHalfEven(totalUSD * rate) : undefined);
  // El `create` de MoneyGram no trae `collectionAmountUSD/CLP`: se deriva de giro + tarifa (menos el excedente, si lo hay)
  const createdUsd: number | undefined = created?.collectionAmountUSD ?? (created && Number.isFinite(Number(created.usdTransferAmount)) ? clean(Number(created.usdTransferAmount) + Number(created.collectedFee) - Number(created.promoCodeExcessUSD ?? 0)) : undefined);
  const createdClp: number | undefined = created?.collectionAmountCLP ?? (created && Number.isFinite(Number(created.clpTransferAmount)) ? clean(Number(created.clpTransferAmount) + Number(created.clpCollectedFee) - Number(created.promoCodeExcessCLP ?? 0)) : undefined);
  const receive: number | undefined = quote?.receive?.amount;

  const G1 = "Cotización: pantalla vs API";
  eq(G1, "Tarifa (tabla de cotizaciones)", fee, uiFee, { cur: payCur, shown: uiFeeTxt });
  eq(G1, "Monto a recaudar (tabla)", total, uiTotal, { cur: payCur, shown: uiTotalTxt });
  eq(G1, "Monto a recibir (tabla)", receive, uiReceive, { cur: recCur, shown: uiReceiveTxt });
  const G2 = "Resumen vs cotización";
  eq(G2, "Monto a recaudar", total, sumGet("Monto a recaudar"), { cur: payCur, shown: sumRaw("Monto a recaudar") });
  eq(G2, "Monto a recibir", receive, sumGet("Monto a recibir"), { cur: recCur, shown: sumRaw("Monto a recibir") });
  eq(G2, "Tarifa", fee, sumGet("Tarifa"), { cur: payCur, shown: sumRaw("Tarifa") });
  const G3 = "Giro creado (create) vs cotización";
  eq(G3, "Agente pagador", quote?.agent?.id, created?.payingAgent);
  eq(G3, "Recaudación en USD", totalUSD, createdUsd, { cur: "USD" });
  eq(G3, "Recaudación en CLP", totalCLP, createdClp, { cur: "CLP", tol: 0 });
  eq(G3, "Tarifa cobrada", fee, clpMode ? Number(created?.clpCollectedFee) : created?.collectedFee, { cur: payCur, tol: clpMode ? 0 : 0.005 });
  const G4 = "Cobro (collect) vs cotización";
  // Efectivo mixto (C-F03): `collect` muestra solo la parte vendida en CLP; la otra parte se cobra en USD en efectivo
  const orderLines: Json[] = det?.orderDetails?.collectionDetails ?? [];
  const mixedCashUsd = orderLines.length > 1 ? Number(orderLines.find((l) => l.collectedCurrency === "USD")?.collectedAmount) : NaN;
  const mixedSoldClp = orderLines.length > 1 ? Number(orderLines.find((l) => l.collectedCurrency === "CLP")?.collectedAmount) : NaN;
  const collectExpectUsd = Number.isFinite(mixedCashUsd) && totalUSD !== undefined ? clean(totalUSD - mixedCashUsd) : totalUSD;
  const collectExpectClp = Number.isFinite(mixedSoldClp) ? mixedSoldClp : totalCLP;
  const mixedNote = Number.isFinite(mixedCashUsd) ? "efectivo mixto: la pantalla muestra solo la parte vendida en CLP" : undefined;
  if (national) eq(G4, "Monto original (CLP, giro nacional)", totalCLP, collectQuote?.originalAmount, { cur: "CLP", tol: 0 });
  else eq(G4, "Monto original (USD)", collectExpectUsd, collectQuote?.originalAmount, { cur: "USD", note: mixedNote });
  eq(G4, "Monto convertido a CLP", collectExpectClp, collectQuote?.convertedAmount, { cur: "CLP", tol: 0, note: mixedNote });
  const G5 = "Detalle del giro vs create";
  if (det) {
  // Con agente integrado el giro no trae recaudación en USD/CLP (ni en el create ni en el detalle): esas dos filas no aplican
  if (created?.collectionAmountUSD !== null && created?.collectionAmountUSD !== undefined || det?.collectionAmountUSD !== null && det?.collectionAmountUSD !== undefined) {
    eq(G5, "Recaudación en USD", created?.collectionAmountUSD, det?.collectionAmountUSD, { cur: "USD" });
    eq(G5, "Recaudación en CLP", created?.collectionAmountCLP, det?.collectionAmountCLP, { cur: "CLP", tol: 0 });
  }
  eq(G5, "Tarifa cobrada (USD)", created?.collectedFee, det?.collectedFee, { cur: "USD" });
  if (modalDoc !== undefined) eq(G5, "Número de boleta (modal vs detalle)", modalDoc, det?.documentNumber);
  }

  // Excedente del descuento (p. ej. DESCUENTO5 > tarifa): se descuenta del total a recaudar (PRUEBAS.md C-P10: recaudado = giro − excedente)
  const excessPay: number = quote?.promocode?.excess ?? 0;
  // R10 (RULE_CHANGES): el excedente en CLP es el valor guardado en el giro, el que cierra giro + tarifa − excedente = recaudado;
  // puede diferir en ±1 de RB(USD × TC), así que no se compara con un valor propio.
  const storedExcessClp = Number(created?.promoCodeExcessCLP);
  const excessClp: number = Number.isFinite(storedExcessClp) ? storedExcessClp : clpMode ? excessPay : roundHalfEven(excessPay * (rate ?? 0));
  const G6 = "Comisiones y totales en CLP";
  if (quote?.fees) {
    const f = quote.fees;
    // Agente integrado (MoneyGram): la cotización no desglosa la tarifa (todas las partes en 0 con tarifa > 0); el reparto se comprueba en el giro creado
    const breakdown = [f.collector, f.parentCompany, f.payer, f.intermediary];
    if (!(f.total > 0 && breakdown.every((v) => v === 0))) {
      eq(G6, "Captador + matriz + pagador + intermediario = tarifa total", f.total, clean(f.collector + f.parentCompany + f.payer + f.intermediary), {
        cur: payCur,
        review: clpMode,
        note: clpMode ? "En cotizaciones en CLP cada parte viene redondeada por separado; una diferencia de 1 CLP se deja para revisar." : undefined,
      });
    }
    if (f.total === 0) {
      // Tarifa 0 con REPARTO_TARIFA = REGLA (PRUEBAS.md C-T01): la matriz absorbe los gastos (−(gastos + intermediario)), el captador queda en 0
      // y el reparto suma 0, por lo que la parte Afex informada es 0 aunque «captador + matriz» sea negativo.
      eq(G6, "Tarifa 0 (C-T01): comisión matriz = −(gastos + intermediario)", clean(-(f.payer + f.intermediary)), f.parentCompany, {
        cur: payCur,
        note: "Con tarifa 0 la matriz es negativa por regla: absorbe los gastos del pagador y del intermediario.",
      });
      eq(G6, "Tarifa 0 (C-T01): captador 0 y parte Afex 0", 0, clean(f.collector + f.afex), { cur: payCur });
    } else {
      eq(G6, "Captador + matriz = parte Afex", f.afex, clean(f.collector + f.parentCompany), {
        cur: payCur,
        review: true,
        note: "La parte Afex informada no siempre es captador + matriz; con tarifa distinta de 0 se deja para revisar.",
      });
    }
  }
  if (modalAgent !== null && !national) eq(G6, "Comisión agente (modal vs giro)", created?.usdCollectingAgentComission, modalAgent, { cur: "USD", shown: modalAgentTxt });
  if (modalMatriz !== null && !national) eq(G6, "Comisión matriz (modal vs giro)", created?.usdParentCompanyComission, modalMatriz, { cur: "USD", shown: modalMatrizTxt });
  if (created && clpMode && quote?.fees && totalCLP !== undefined) {
    const giroExp = clean(totalCLP - quote.fees.total + excessClp);
    eq(G6, `Giro en CLP del giro creado = giro cotizado (total − tarifa${excessClp ? " + excedente" : ""})`, giroExp, Number(created.clp), {
      cur: "CLP",
      tol: 0,
      note: excessClp ? "Con excedente, el total a recaudar es el giro más la tarifa menos el excedente guardado en el giro (R9, R10)." : undefined,
    });
  }
  if (created) {
    const totalExp = clean(Number(created.clp) + Number(created.clpCollectedFee) - excessClp);
    eq(G6, `Giro en CLP + tarifa en CLP${excessClp ? " − excedente" : ""} = total a recaudar en CLP`, createdClp, totalExp, {
      cur: "CLP",
      tol: 0,
      note: "Cierre del giro (RULE_CHANGES §3): exacto en USD y en CLP.",
    });
    const parts = clean(Number(created.clpCollectingAgentComission) + Number(created.clpParentCompanyComission) + Number(created.clpTransferFee) + Number(created.clpIntermediaryCommission));
    // MoneyGram informa el IVA aparte (`clpVat`): captador + matriz + pagador + intermediario + IVA = tarifa. Confirmado por el
    // desarrollador (2026-12-02): en los agentes integrados el IVA va aparte del reparto. En los giros estándar el IVA va dentro de las comisiones.
    const vatClp = Number(created.clpVat);
    const vatExplains = Number.isFinite(vatClp) && vatClp > 0 && Math.abs(Number(created.clpCollectedFee) - (parts + vatClp)) <= 1;
    const vatApart = scenario.agentCode === "MG" && vatExplains;
    const sumCheck = vatApart ? clean(parts + vatClp) : parts;
    eq(G6, vatApart ? "Suma de comisiones + IVA = tarifa en CLP (MoneyGram: el IVA va aparte del reparto)" : "Suma de comisiones en CLP = tarifa en CLP", Number(created.clpCollectedFee), sumCheck, {
      cur: "CLP",
      tol: 0,
      review: Math.abs(Number(created.clpCollectedFee) - sumCheck) <= 1 || vatExplains,
      note: `Captador ${num(Number(created.clpCollectingAgentComission))} + matriz ${num(Number(created.clpParentCompanyComission))} + pagador ${num(Number(created.clpTransferFee))} + intermediario ${num(Number(created.clpIntermediaryCommission))} = ${num(parts)} CLP. Reparto (R12): exacto; una diferencia de ±1 CLP queda por revisar y más de 1 es un defecto (RULE_CHANGES §3).${vatExplains ? (vatApart ? ` Con MoneyGram el IVA (${num(vatClp)} CLP) va aparte del reparto, según el desarrollador (2026-12-02): ${num(parts)} + ${num(vatClp)} = ${num(parts + vatClp)} CLP.` : ` El giro informa el IVA aparte (${num(vatClp)} CLP) y con él la suma cierra (${num(parts + vatClp)} CLP), pero el agente no es MoneyGram: se deja por revisar.`) : ""}`,
    });
    // Tarifa en CLP frente a RB(tarifa USD × TC): ±1 si se cotizó en USD; hasta ~11 CLP si se ingresó en CLP (R4, R5)
    const feeUsd = Number(created.collectedFee);
    if (Number.isFinite(feeUsd) && rate && !national) {
      const feeTol = clpMode ? Math.ceil(rate * 0.01) + 1 : 1;
      const feeRb = roundHalfEven(feeUsd * rate);
      eq(G6, "Tarifa en CLP ≈ RB(tarifa en USD × TC)", feeRb, Number(created.clpCollectedFee), {
        cur: "CLP",
        tol: feeTol,
        note: `${num(feeUsd)} USD × TC ${rate} = ${num(feeRb)} CLP; la diferencia es el residuo de redondeo (R4) o, al ingresar CLP, lo que no cabe en el giro a centavos (R5). Tolerancia ${clpMode ? "hasta " + feeTol + " CLP (monto ingresado en CLP)" : "±1 CLP (cotizado en USD)"}.`,
      });
    }
  }

  const G7 = "Forma de recaudación";
  const expectedCur: string = scenario.collectCurrency ?? "CLP";
  const action = confirm?.requestBody?.confirmAction;
  const actualCur: string | undefined = col?.collectedCurrency;
  // Efectivo mixto (C-F03): la orden registra un cobro en USD y otro en CLP
  const orderParts: Json[] = det?.orderDetails?.collectionDetails ?? [];
  const mixed = orderParts.length > 1;
  if (col && mixed) {
    const amountIn = (cur: string): number => Number(orderParts.find((p) => p.collectedCurrency === cur)?.collectedAmount);
    const [usd, clp] = [amountIn("USD"), amountIn("CLP")];
    const currencies = orderParts.map((p) => p.collectedCurrency).sort().join(" + ");
    checks.push({
      group: G7,
      name: "Cobro en dos monedas (efectivo mixto, C-F03)",
      expected: "CLP + USD",
      actual: currencies,
      ok: currencies === "CLP + USD",
      note: `Acción ${action ?? "?"} · forma ${confirm?.requestBody?.collectForm ?? "?"} · intercambio de moneda: ${det?.orderDetails?.hasCurrencyExchange ? "sí" : "no"}.`,
    });
    eq(G7, "Partes cobradas (USD × TC + CLP) = total a recaudar en CLP", totalCLP, clean((rate ?? NaN) * usd + clp), {
      cur: "CLP",
      tol: 1,
      note: `${num(usd)} USD en efectivo × TC ${num(rate ?? NaN)} + ${num(clp)} CLP vendidos; se tolera 1 CLP de redondeo.`,
    });
  } else {
    if (col) checks.push({
      group: G7,
      name: `Moneda cobrada (el Excel pide efectivo ${expectedCur})`,
      expected: expectedCur,
      actual: actualCur ?? "sin dato",
      ok: actualCur === expectedCur,
      note: `Acción ${action ?? "?"} · forma ${confirm?.requestBody?.collectForm ?? "?"} · intercambio de moneda: ${det?.orderDetails?.hasCurrencyExchange ? "sí" : "no"}.${actualCur !== expectedCur ? " Para cobrar en CLP corresponde «Vender y Registrar Giro» (EXCHANGE); «Registrar giro» (REGISTER) cobra en USD." : ""}`,
    });
    if (col) {
      const card = cardChargeOf(calls); // con tarjeta, la orden cobra el total + el cargo por servicio
      const exp = actualCur === "CLP" ? (totalCLP ?? NaN) + card.charge : totalUSD;
      eq(G7, `Monto cobrado en la orden (en la moneda cobrada)${card.isCard ? " = total + cargo de la tarjeta" : ""}`, exp, Number(col.collectedAmount), { cur: actualCur, tol: actualCur === "CLP" ? 0 : 0.005 });
    }
  }
  const codes = [collect?.requestBody?.transferCode, confirm?.requestBody?.transferCode, detailCall && apiPath(detailCall.url).match(/\/remittance\/([^/]+)\/detail$/)?.[1]];
  if (confirm && detailCall) eq("Códigos", "Código de giro: collect, confirm y detalle", giroCode, codes.every((c) => c === giroCode) ? giroCode : `no coinciden (${codes.join(" / ")})`);

  // Regla «Esperado» del caso según PRUEBAS.md §3
  if (scenario.regla === "total-giro-mas-tarifa" && rate && quote && created) {
    const G8 = `Regla del caso ${scenario.pruebasId ?? ""}: ${scenario.esperado ?? ""}`;
    const giroUsd: number = quote.transfer?.amountUSD;
    const tarifa: number = quote.fees?.total;
    const exact = clean((giroUsd + tarifa) * rate);
    eq(G8, "Total en USD = giro + tarifa", clean(giroUsd + tarifa), created.collectionAmountUSD, { cur: "USD" });
    eq(G8, `Total en CLP = (giro + tarifa) × TC ${rate}`, roundHalfEven(exact), created.collectionAmountCLP, {
      cur: "CLP",
      tol: 0,
      note: `(${num(giroUsd)} + ${num(tarifa)}) × ${rate} = ${num(exact)} CLP antes de redondear; PRUEBAS.md §2 define redondeo «mitad al par».`,
    });
  }

  // Reglas «Esperado» de PRUEBAS.md §3 que dependen de los datos del caso
  if (quote && created) {
    const E = scenario.expect ?? {};
    const GR = `Resultado esperado ${scenario.pruebasId ?? ""}: ${scenario.esperado ?? ""}`;
    const typed = Number(scenario.amount);
    const excess: number = quote.promocode?.excess ?? 0;
    // R6: monto ingresado en CLP, «Incluir tarifa» y tarifa 0 (COSTO01, DESCUENTO5 sin excedente)
    const r6 = scenario.amountType === "Enviar" && scenario.sendCurrency === "CLP" && scenario.includeFee && quote.fees?.total === 0 && excess === 0;
    if (E.receive !== undefined) eq(GR, "Monto a recibir exacto", E.receive, receive, { cur: recCur });
    if (E.collectedClp !== undefined && !r6) eq(GR, "Recaudado en CLP exacto", E.collectedClp, created.collectionAmountCLP, { cur: "CLP", tol: 0 });
    if (E.totalUsd !== undefined) eq(GR, "Total a recaudar en USD", E.totalUsd, created.collectionAmountUSD, { cur: "USD" });
    if (E.giroUsd !== undefined) eq(GR, "Giro en USD", E.giroUsd, quote.transfer?.amountUSD, { cur: "USD" });
    if (E.fee !== undefined) eq(GR, "Tarifa cobrada", E.fee, quote.fees?.total, { cur: "USD" });
    if (scenario.amountType === "Enviar" && Number.isFinite(typed)) {
      if (scenario.includeFee && excess === 0) {
        // Con «Incluir tarifa» el total a recaudar es el monto ingresado (R3); con tarifa 0 se cobra RB(giro USD × TC), hasta ~10 CLP menos (R6)
        if (r6) {
          const maxLess = Math.ceil((rate ?? 1) * 0.01);
          const less = typed - Number(created.collectionAmountCLP);
          checks.push({
            group: GR,
            name: "Tarifa 0 con monto ingresado en CLP (R6): se cobra RB(giro USD × TC), hasta ~10 CLP menos que lo ingresado",
            expected: `${money(typed, "CLP")} menos 0 a ${maxLess} CLP`,
            actual: `${money(created.collectionAmountCLP, "CLP")} (${less} CLP menos)`,
            ok: less >= 0 && less <= maxLess,
            note: `Giro USD ${num(quote.transfer?.amountUSD)} × TC ${rate} = ${num(roundHalfEven((quote.transfer?.amountUSD ?? 0) * (rate ?? 0)))} CLP. RULE_CHANGES R6 y §4: «se cobran 44.995 por 45.000 ingresados con tarifa 0» no es un defecto.`,
          });
        } else if (scenario.sendCurrency === "CLP") eq(GR, "Total con tarifa incluida = monto ingresado", typed, created.collectionAmountCLP, { cur: "CLP", tol: 0 });
        else eq(GR, "Total con tarifa incluida = monto ingresado", typed, created.collectionAmountUSD, { cur: "USD" });
      }
      if (!scenario.includeFee && scenario.sendCurrency !== "CLP") eq(GR, "Giro = monto ingresado", typed, quote.transfer?.amountUSD, { cur: "USD" });
    }
    if (scenario.regla === "recibe-giro-por-paridad" && quote.transfer?.parity) {
      eq(GR, `Monto a recibir = giro ${money(quote.transfer.amountUSD, "USD")} × paridad ${quote.transfer.parity}`, clean(quote.transfer.amountUSD * quote.transfer.parity), receive, { cur: recCur });
    }
    if (scenario.promo && quote.fees) {
      const suggested: number = quote.fees.suggested ?? quote.fees.total;
      const pv = scenario.promo.value;
      const rateP: number = quote.transfer?.exchangeRate ?? 1;
      const derived = scenario.promo.kind === "percent" && pv === undefined;
      // Porcentual sin valor conocido (GIROCLUB2): el descuento se toma de lo que informa la cotización
      const nominal: number =
        scenario.promo.kind === "percent"
          ? pv !== undefined
            ? clean((suggested * pv) / 100)
            : Number(quote.promocode?.nominalDiscount ?? quote.promocode?.discount ?? 0)
          : clpMode
            ? roundHalfEven((pv as number) * rateP)
            : (pv as number);
      const GP = `Promocode ${scenario.promocode ?? ""} (${scenario.promo.kind === "percent" ? (pv !== undefined ? pv + " % de la tarifa" : "porcentual; el % se toma de la cotización") : money(pv, "USD")})`;
      if (derived) {
        eq(GP, "Descuento porcentual aplicado: mayor que 0 y menor que la tarifa (≠ 100 %)", "Entre 0 y la tarifa", nominal > 0 && nominal < suggested ? "Entre 0 y la tarifa" : `${money(nominal, payCur)} sobre tarifa ${money(suggested, payCur)}`, {
          note: `Descuento informado ${money(nominal, payCur)} sobre tarifa ${money(suggested, payCur)} = ${num(clean((nominal / suggested) * 100))} %.`,
        });
      }
      // Tarifa = gastos + comisión intermediario + comisión captador + comisión matriz + ajuste de redondeo (definición del desarrollador).
      // En CLP el USD se redondea a centavos y la diferencia se cobra como tarifa afecta: como máximo 1 centavo de USD × TC.
      const base = clean(Math.max(0, suggested - nominal));
      const adjust = clean(quote.fees.total - base);
      const adjustMax = clpMode ? Math.ceil(rateP * 0.01) + 1 : 0; // RULE_CHANGES R5 y §3: hasta ~11 CLP con monto ingresado en CLP
      const adjustOk = clpMode ? Math.abs(adjust) <= adjustMax : Math.abs(adjust) <= 0.005;
      checks.push({
        group: GP,
        name: `Tarifa cobrada = tarifa ${money(suggested, payCur)} − descuento ${money(nominal, payCur)} (mínimo 0) + ajuste de redondeo`,
        expected: clpMode ? `${money(base, payCur)} ± ajuste de hasta ${num(adjustMax)} CLP` : money(base, payCur),
        actual: clpMode && adjust !== 0 ? `${money(quote.fees.total, payCur)} (ajuste ${num(adjust)} CLP)` : money(quote.fees.total, payCur),
        ok: adjustOk ? true : false,
        note: clpMode
          ? `Ajuste de redondeo = tarifa cobrada − (tarifa − descuento) = ${num(adjust)} CLP; el tope documentado (RULE_CHANGES R5 y §3) es de hasta ~11 CLP con monto ingresado en CLP (1 centavo de USD × TC ${num(rateP)} + 1 de redondeo = ${num(adjustMax)}); el documento no fija el signo.`
          : undefined,
      });
      eq(GP, "Excedente del descuento", clean(Math.max(0, nominal - suggested)), excess, {
        cur: payCur,
        tol: clpMode ? 1 : 0.005,
        note: "Si el descuento supera la tarifa, el excedente se descuenta del total a recaudar (R9). En CLP puede diferir en ±1 (R10); lo que se valida es el cierre del giro.",
      });
      if (scenario.amountType === "Enviar" && scenario.sendCurrency !== "CLP" && !scenario.includeFee && quote.transfer?.amountUSD !== undefined) {
        eq(GP, "Total a recaudar = giro + tarifa cobrada − excedente", clean(quote.transfer.amountUSD + quote.fees.total - excess), created.collectionAmountUSD, { cur: "USD" });
      }
    }
  }

  // Tabla de la cotización elegida: pantalla vs API
  const quoteTable = [
    // Texto literal de la tabla en pantalla, sin reformatear.
    { origin: "Pantalla (fila elegida)", agent: uiAgent ?? "—", method: uiMethod ?? "—", fee: uiFeeTxt ?? "—", total: uiTotalTxt ?? "—", receive: uiReceiveTxt ?? "—" },
    { origin: `API (quote #${quoteId ?? "?"})`, agent: quote?.agent?.name ?? "—", method: quote?.receive?.methodPayment ?? "—", fee: money(fee, payCur), total: money(total, payCur), receive: money(receive, recCur) },
  ];
  const quoteInfo = `Cotización #${quoteId ?? "?"} del feelookup ${lookup?.id ?? "—"} · agente ${quote?.agent?.id ?? "?"} · equivale a ${money(totalCLP, "CLP")} con TC ${rate ?? "?"}${quote?.transfer?.parity && quote.transfer.parity !== 1 ? ` · paridad ${quote.transfer.parity}` : ""}`;

  // Tabla de fees: cotización vs giro creado vs detalle vs modal
  const q = quote?.fees ?? {};
  const U = (usdK: string, clpK: string) => (o: Json) => (o ? Number(o[clpMode ? clpK : usdK]) : null);
  const sumU = (a1: string, a2: string, b1: string, b2: string) => (o: Json) => (o ? clean(Number(o[clpMode ? b1 : a1]) + Number(o[clpMode ? b2 : a2])) : null);
  const rows: { label: string; field: string; key: string; usd?: (o: Json) => number | null; clp?: (o: Json) => number | null; usdRef?: (o: Json) => number | null; modal?: number | null; modalTxt?: string }[] = [
    { label: "Afex (captador + matriz)", field: "calculado: captador + matriz", key: "afex", usd: sumU("usdCollectingAgentComission", "usdParentCompanyComission", "clpCollectingAgentComission", "clpParentCompanyComission"), clp: (o) => (o ? clean(Number(o.clpCollectingAgentComission) + Number(o.clpParentCompanyComission)) : null) },
    { label: "Agente captador (collector)", field: "usdCollectingAgentComission", key: "collector", usd: U("usdCollectingAgentComission", "clpCollectingAgentComission"), clp: (o) => (o ? Number(o.clpCollectingAgentComission) : null), usdRef: (o) => (o ? Number(o.usdCollectingAgentComission) : null), modal: modalAgent, modalTxt: modalAgentTxt },
    { label: "Matriz (parentCompany)", field: "usdParentCompanyComission", key: "parentCompany", usd: U("usdParentCompanyComission", "clpParentCompanyComission"), clp: (o) => (o ? Number(o.clpParentCompanyComission) : null), usdRef: (o) => (o ? Number(o.usdParentCompanyComission) : null), modal: modalMatriz, modalTxt: modalMatrizTxt },
    { label: "Agente pagador (payer)", field: "usdTransferFee", key: "payer", usd: U("usdTransferFee", "clpTransferFee"), clp: (o) => (o ? Number(o.clpTransferFee) : null) },
    { label: "Intermediario", field: "usdIntermediaryCommission", key: "intermediary", usd: U("usdIntermediaryCommission", "clpIntermediaryCommission"), clp: (o) => (o ? Number(o.clpIntermediaryCommission) : null) },
    { label: "Tarifa sugerida (suggested)", field: "—", key: "suggested" },
    { label: "Tarifa total (total)", field: "collectedFee", key: "total", usd: U("collectedFee", "clpCollectedFee"), clp: (o) => (o ? Number(o.clpCollectedFee) : null) },
  ];
  const feesTable = rows.map((r) => {
    const qv: number | null = q[r.key] ?? null;
    const cu = r.usd ? r.usd(created) : null;
    const du = r.usd ? r.usd(det) : null;
    const compared = [cu, du].filter((v) => v !== null) as number[];
    // El modal siempre muestra USD: se compara con el valor USD del giro, no con la cotización (que puede venir en CLP)
    const modalOk = r.modal === null || r.modal === undefined ? true : Math.abs(r.modal - (r.usdRef ? (r.usdRef(created) ?? NaN) : NaN)) <= 0.005;
    const ok = qv === null || compared.length === 0 ? null : compared.every((v) => Math.abs(v - qv) <= (clpMode ? 0 : 0.005)) && modalOk;
    return {
      label: r.label,
      field: r.field,
      quote: qv,
      created: cu,
      detail: du,
      modal: r.modal ?? null,
      modalTxt: r.modalTxt ?? null,
      clpCreated: r.clp ? r.clp(created) : null,
      clpDetail: r.clp ? r.clp(det) : null,
      ok,
    };
  });

  const facts: [string, string][] = [
    ["Forma de recaudación", `${confirm?.requestBody?.collectForm ?? "—"} · ${action ?? "—"}`],
    ["Cobrado según modal", modalRows.length ? modalRows.map((m) => `${m[1]}: ${m[2]} ${m[3]}`).join(" + ") : "—"],
    ["N° de negocio (ACW)", String(det?.orderDetails?.orderId ?? "—")],
    ["N° de boleta", String(det?.documentNumber ?? "—")],
    ["Tipo de cambio", String(rate ?? "—")],
    ["Total a recaudar", `${money(total, payCur)} · ${money(totalCLP, "CLP")}`],
  ];
  return { checks, facts, quoteTable, quoteInfo, feesTable, feesCur: payCur };
}
