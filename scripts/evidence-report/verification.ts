/** Verificaciones V1–V9 de PRUEBAS.md §2, comprobante (plantilla) y DTE (XML) de un caso. */
import { parseEs, num, money, roundHalfEven, clean, apiPath } from "./format";
import { cardCharge as cardChargeOf } from "./card";
import type { Json, Call, Snap } from "./types";
import { QUOTE_LOOKUP_RE, quoteLookupData } from "./quoteLookup";

export interface VItem { ok: boolean | null; text: string }
export interface VCheck { id: string; title: string; status: "OK" | "NOK" | "REVISAR" | "MANUAL" | "SIN_DATOS"; items: VItem[]; note?: string }
export interface Receipt {
  folio?: string; negocio?: string; giroCode?: string;
  lines: { qty: number | null; price: number | null; desc: string; total: number | null }[];
  montoTotal: number | null; noFacturable: number | null; valorOperacion: number | null; iva: number | null;
}
export interface Dte {
  folio?: string; neto: number | null; exento: number | null; iva: number | null; total: number | null;
  lines: { n: string; kind: string; desc: string; qty: number | null; price: number | null; amount: number | null }[];
  nf: number | null; periodo: number | null; tedMnt: number | null;
}

/** Plantilla de impresión del comprobante (JSON anidado como texto) → montos. */
export function parseReceipt(tpl: unknown): Receipt | null {
  if (typeof tpl !== "string") return null;
  let obj: Json = tpl;
  try { while (typeof obj === "string") obj = JSON.parse(obj); } catch { return null; }
  const t: string[] = (obj?.commands ?? []).map((c: Json) => c.textcontent).filter((x: unknown) => typeof x === "string" && (x as string).trim());
  const r: Receipt = { lines: [], montoTotal: null, noFacturable: null, valorOperacion: null, iva: null };
  const dec = (v: string | undefined) => (v === undefined ? null : parseEs(v));
  for (let i = 0; i < t.length; i++) {
    const m = t[i].match(/^(\S+)tab\(\)(\S+)tab\(\)(.+?)\s*$/);
    if (m && /^[\d.,]+$/.test(m[1]) && /^[\d.,]+$/.test(m[2])) {
      const tot = t.slice(i + 1, i + 4).find((x) => /^\$\s*[\d.]+$/.test(x.trim()));
      r.lines.push({ qty: dec(m[1]), price: dec(m[2]), desc: m[3].replace(/\s+/g, " ").trim(), total: dec(tot) });
    }
    r.folio ??= t[i].match(/^N°\s*(\d+)$/)?.[1];
    r.negocio ??= t[i].match(/N° Negocio:\s*tab\(\)(\d+)/)?.[1];
    r.giroCode ??= t[i].match(/C[oó]digo Giro:\s*(\w+)/)?.[1];
    const mt = t[i].match(/Monto Total:\s*tab\(\)\$\s*([\d.]+)/); if (mt) r.montoTotal = dec(mt[1]);
    const nf = t[i].match(/Monto No Facturable:\s*tab\(\)\$\s*([\d.]+)/); if (nf) r.noFacturable = dec(nf[1]);
    const vo = t[i].match(/Valor Operaci[oó]n:\s*tab\(\)\$\s*([\d.]+)/); if (vo) r.valorOperacion = dec(vo[1]);
    const iv = t[i].match(/IVA de esta boleta es:\s*\$\s*([\d.]+)/); if (iv) r.iva = dec(iv[1]);
  }
  return r;
}

/** XML del DTE → totales y líneas (IndExe 1 = exento, 2 = no facturable, sin marca = afecta). */
export function parseDte(xml: unknown): Dte | null {
  if (typeof xml !== "string") return null;
  const tag = (src: string, t: string) => src.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1];
  const n = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));
  const lines = xml.split("<Detalle>").slice(1).map((d) => {
    const ind = tag(d, "IndExe");
    return {
      n: tag(d, "NroLinDet") ?? "",
      kind: ind === "2" ? "No facturable" : ind === "1" ? "Exento" : "Afecta",
      desc: tag(d, "NmbItem") ?? "",
      qty: n(tag(d, "QtyItem")),
      price: n(tag(d, "PrcItem")),
      amount: n(tag(d, "MontoItem")),
    };
  });
  return { folio: tag(xml, "Folio"), neto: n(tag(xml, "MntNeto")), exento: n(tag(xml, "MntExe")), iva: n(tag(xml, "IVA")), total: n(tag(xml, "MntTotal")), lines, nf: n(tag(xml, "MontoNF")), periodo: n(tag(xml, "MontoPeriodo")), tedMnt: n(xml.match(/<MNT>(\d+)<\/MNT>/)?.[1]) };
}

/**
 * Transferencia bancaria: lo que el test dejó anotado al aceptar la transferencia en «Transferencias» (SVT):
 * «Transferencia aceptada por 19442 CLP (ID de cartola 49591). …».
 */
export function parseWire(observations: string[] | undefined): { transferredClp: number; cartola: string } | null {
  const m = (observations ?? []).map((o) => o.match(/Transferencia aceptada por (\d+) CLP \(ID de cartola (\d+)\)/)).find(Boolean);
  return m ? { transferredClp: Number(m[1]), cartola: m[2] } : null;
}

/** Verificaciones comunes V1–V9 de PRUEBAS.md §2, con los datos que se pueden leer de la aplicación. */
export function verifyVs(giroCode: string, calls: Call[], snaps: Snap[], printed: Json | null = null, sendReceipt: Json | null = null, wire: { transferredClp: number; cartola: string } | null = null, giroInBd: boolean | null = null, acwCharge: number | null = null): { vs: VCheck[]; receipt: Receipt | null; dte: Dte | null; paid: string } {
  const find = (re: RegExp, method = "POST") => calls.filter((c) => c.method === method && re.test(apiPath(c.url))).sort((a, b) => a.seq - b.seq);
  const feel = find(QUOTE_LOOKUP_RE).pop();
  // En montos altos el primer `create` responde 400 (exige Cumplimiento): el giro es el del `create` que respondió 200
  const create = find(/\/remittance\/create$/).find((c) => c.status === 200) ?? find(/\/remittance\/create$/)[0];
  // `collect` puede dar 504 (CLL_REMITTANCE_TIMEOUT) y el front lo reintenta: vale el último que respondió 200, no el primero
  const collects = find(/\/proxy-remittance-v1\/collect$/);
  const collect = collects.filter((c) => c.status === 200).pop() ?? collects[0];
  const confirm = find(/\/proxy-remittance-v1\/confirm$/).filter((c) => c.status === 200).pop();
  const detailCall = find(/\/remittance\/[^/]+\/detail$/, "GET").pop();
  const quote = quoteLookupData(feel?.responseBody)?.quotes?.find((q: Json) => q.id === create?.requestBody?.quoteId);
  const created = create?.responseBody?.data?.data;
  const det = detailCall?.responseBody?.data?.data;
  const conf = confirm?.responseBody?.data?.data;
  const cq = collect?.responseBody?.data?.data?.quote;
  // Giro nacional (Chile, «Afex Giros Matriz»): la cotización de cobro es CLP → CLP, sin dólares; los controles en USD no aplican y se comparan en CLP
  const national = cq?.fromCurrency === "CLP" && cq?.toCurrency === "CLP";
  // Con tarjeta (Transbank / GetNet) el cobro lleva un cargo por servicio en CLP (ver card.ts)
  const { collectForm, isCard, cardType, charge: cardCharge } = cardChargeOf(calls);
  // Transferencia bancaria: el confirm no cobra; el giro queda PRE-GIRO hasta que se acepta la transferencia en SVT
  const isWire = collectForm === "WIRE_TRANSFER";
  const payCur: string = feel?.requestBody?.originCurrency ?? "USD";
  const recCur: string = quote?.receive?.currency ?? "USD";
  const text = (stage: string) => snaps.find((s) => s.stage === stage)?.text ?? "";
  const sum = text("resumen-transaccion");
  const sumVal = (label: string) => parseEs(sum.match(new RegExp(`${label}\\s+[A-Z]{3}\\s+([\\d.,]+)`))?.[1]);
  const modalFull = text("giro-creado");
  const modal = modalFull.includes("Recaudación exitosa") ? modalFull.slice(modalFull.lastIndexOf("Recaudación exitosa")) : modalFull; // con tarjeta el texto es toda la pantalla
  const modalNegocio = modal.match(/N[uú]mero de negocio:\s*(\d+)/)?.[1];
  const modalDoc = modal.match(/N[uú]mero de documento:\s*(\d+)/)?.[1];

  const receipt = parseReceipt(conf?.template);
  const dte = parseDte(conf?.xmldte);
  const total = quote?.payment?.amount as number | undefined;
  // Agente integrado (MoneyGram): la cotización trae solo `payment.amount` (USD); el total en USD y CLP se deriva con el TC
  const rateQ: number | undefined = quote?.transfer?.exchangeRate;
  const totalUSD = (quote?.payment?.amountUSD ?? (payCur === "USD" && typeof total === "number" ? total : undefined)) as number | undefined;
  const totalCLP = (quote?.payment?.amountCLP ?? (totalUSD !== undefined && rateQ ? roundHalfEven(totalUSD * rateQ) : undefined)) as number | undefined;
  const receive = quote?.receive?.amount as number | undefined;

  // Efectivo mixto (C-F03): la pantalla de recaudación (`collect`) muestra solo la parte vendida en CLP; el resto se cobra en USD en efectivo
  const mixedPaid: Json[] = conf?.collectionDetails ?? [];
  const mixedCashUsd = mixedPaid.length > 1 ? Number(mixedPaid.find((p) => p?.currency === "Dolar Americano" || p?.currency === "Dólar Americano")?.amount) : NaN;
  const mixedSoldClp = mixedPaid.length > 1 ? Number(mixedPaid.find((p) => p?.currency === "Peso Chileno")?.amount) : NaN;
  const collectExpectUsd = Number.isFinite(mixedCashUsd) && totalUSD !== undefined ? clean(totalUSD - mixedCashUsd) : totalUSD;
  const collectExpectClp = Number.isFinite(mixedSoldClp) ? mixedSoldClp : totalCLP;
  const collectLabel = (cur: string, whole: number | undefined, part: number | undefined): string =>
    part !== whole ? `parte vendida en CLP ${money(part, cur)} (de ${money(whole, cur)} cotizados; el resto se cobra en USD en efectivo)` : `cotización ${money(whole, cur)}`;

  const items = (): VItem[] => [];
  const add = (arr: VItem[], ok: boolean | null, text: string) => arr.push({ ok, text });
  const same = (a: unknown, b: unknown, tol = 0.005) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= tol : a !== undefined && a !== null && String(a) === String(b));
  const status = (it: VItem[]): "OK" | "NOK" | "REVISAR" => (it.length === 0 || it.some((x) => x.ok === false) ? "NOK" : it.some((x) => x.ok === null) ? "REVISAR" : "OK");

  // V1 — total a recaudar en pantalla = total de la cotización (USD y CLP)
  const v1 = items();
  add(v1, same(total, sumVal("Monto a recaudar")), `Resumen en pantalla ${money(sumVal("Monto a recaudar"), payCur)} = cotización ${money(total, payCur)}`);
  if (national) add(v1, same(totalCLP, cq?.originalAmount, 0), `Pantalla de recaudación (collect, giro nacional en CLP) ${money(cq?.originalAmount, "CLP")} = cotización ${money(totalCLP, "CLP")}`);
  else add(v1, same(collectExpectUsd, cq?.originalAmount), `Pantalla de recaudación (collect) ${money(cq?.originalAmount, "USD")} = ${collectLabel("USD", totalUSD, collectExpectUsd)}`);
  add(v1, same(collectExpectClp, cq?.convertedAmount, 0), `Pantalla de recaudación en CLP ${money(cq?.convertedAmount, "CLP")} = ${collectLabel("CLP", totalCLP, collectExpectClp)}`);
  // El `create` de MoneyGram no trae `collectionAmountUSD/CLP`: se deriva de giro + tarifa
  const createdUsd: number | undefined = created?.collectionAmountUSD ?? (created && Number.isFinite(Number(created.usdTransferAmount)) ? clean(Number(created.usdTransferAmount) + Number(created.collectedFee) - Number(created.promoCodeExcessUSD ?? 0)) : undefined);
  const createdClp: number | undefined = created?.collectionAmountCLP ?? (created && Number.isFinite(Number(created.clpTransferAmount)) ? clean(Number(created.clpTransferAmount) + Number(created.clpCollectedFee) - Number(created.promoCodeExcessCLP ?? 0)) : undefined);
  add(v1, same(totalCLP, createdClp, 0) && same(totalUSD, createdUsd), `Giro creado ${money(createdUsd, "USD")} · ${money(createdClp, "CLP")} = cotización`);

  // V2 — lo cobrado = V1 (efectivo: sin cargo de medio de pago)
  const v2 = items();
  const paid = conf?.collectionDetails?.[0];
  const curOf = (p: Json | undefined): string | undefined => (p?.currency === "Peso Chileno" ? "CLP" : p?.currency === "Dolar Americano" || p?.currency === "Dólar Americano" ? "USD" : undefined);
  const paidCur = curOf(paid);
  // Efectivo mixto (C-F03): una parte en USD en efectivo y otra vendida y cobrada en CLP (el confirm trae dos cobros)
  const paidParts: Json[] = conf?.collectionDetails ?? [];
  const mixed = paidParts.length > 1;
  const cashUsd = Number(paidParts.find((p) => curOf(p) === "USD")?.amount);
  const soldClp = Number(paidParts.find((p) => curOf(p) === "CLP")?.amount);
  const soldUsd = clean((totalUSD ?? NaN) - cashUsd);
  const rateC: number = cq?.exchangeRate ?? quote?.transfer?.exchangeRate;
  const detailParts: Json[] = det?.orderDetails?.collectionDetails ?? [];
  const expectedPaid = paidCur === "CLP" ? (totalCLP ?? NaN) + cardCharge : totalUSD;
  const col = det?.orderDetails?.collectionDetails?.[0];
  if (isWire && wire === null && giroInBd === true) {
    // El test no llegó a aceptar la transferencia (p. ej. «Transferencias» de SVT salió vacío), pero el giro está completo en ACW: se aceptó a mano. No es un NOK del giro: queda por revisar.
    add(v2, null, "La transferencia no la registró el test (no llegó a aceptarla en «Transferencias», SVT); el giro está completo en ACW, así que se aceptó por otra vía (a mano): por revisar");
    add(v2, null, `Monto transferido y ID de cartola de esa aceptación: sin registro del test; total cotizado ${money(totalCLP, "CLP")}`);
  } else if (isWire) {
    add(v2, wire !== null, "La transferencia se aceptó en «Transferencias» (SVT) con el aviso «Transacción actualizada» (el confirm no cobra: el giro queda PRE-GIRO hasta ese paso)");
    add(v2, same(totalCLP, wire?.transferredClp, 0), `Monto transferido y aceptado en SVT ${money(wire?.transferredClp, "CLP")} (ID de cartola ${wire?.cartola ?? "—"}) = total cotizado ${money(totalCLP, "CLP")}`);
  } else if (mixed) {
    const partsClp = clean(cashUsd * rateC + soldClp);
    const partsUsd = Math.round((cashUsd + soldClp / rateC) * 10_000) / 10_000;
    add(v2, same(totalCLP, partsClp, 1), `Cobrado (confirm): ${money(cashUsd, "USD")} en efectivo + ${money(soldClp, "CLP")} vendidos; ${money(cashUsd, "USD")} × TC ${num(rateC)} + ${money(soldClp, "CLP")} = ${money(partsClp, "CLP")} = total cotizado ${money(totalCLP, "CLP")} (±1 de redondeo)`);
    add(v2, same(totalUSD, partsUsd, 0.01), `En USD: ${money(cashUsd, "USD")} + ${money(soldClp, "CLP")} ÷ TC = ${money(partsUsd, "USD")} = total cotizado ${money(totalUSD, "USD")} (±0,01)`);
    const matches = detailParts.length === paidParts.length && paidParts.every((p) => detailParts.some((d) => d.collectedCurrency === curOf(p) && Number(d.collectedAmount) === Number(p.amount)));
    add(v2, matches, `Orden en el detalle: ${detailParts.map((d) => money(Number(d.collectedAmount), d.collectedCurrency)).join(" + ") || "sin cobros"} = cobrado en el confirm`);
  } else {
    add(v2, same(expectedPaid, paid?.amount, paidCur === "CLP" ? 0 : 0.005), `Cobrado (confirm) ${money(paid?.amount, paidCur)} = total cotizado${isCard ? " + cargo de la tarjeta" : ""} ${money(expectedPaid, paidCur)}`);
    add(v2, same(expectedPaid, Number(col?.collectedAmount), paidCur === "CLP" ? 0 : 0.005) && col?.collectedCurrency === paidCur, `Orden en el detalle ${money(Number(col?.collectedAmount), col?.collectedCurrency)} = cobrado`);
  }
  if (isCard) add(v2, Number.isFinite(cardCharge), `Cargo del medio de pago ${money(cardCharge, "CLP")} (${collectForm} · ${cardType}), informado por el servicio de formas de recaudación`);
  // R13: el cargo se calcula una vez sobre el CLP recaudado: crédito 2 % + IVA, débito 1 % + IVA (solo Transbank; GetNet no tiene regla documentada)
  if (collectForm === "TRANSBANK" && (cardType === "CREDIT" || cardType === "DEBIT")) {
    const pct = cardType === "CREDIT" ? 0.02 : 0.01;
    const chargeExp = roundHalfEven((totalCLP ?? NaN) * pct * 1.19);
    add(v2, same(chargeExp, cardCharge, 0), `Cargo ${money(cardCharge, "CLP")} = ${pct * 100} % + IVA de ${money(totalCLP, "CLP")} = ${money(chargeExp, "CLP")} (R13)`);
  }
  else add(v2, true, isWire ? "Cargo del medio de pago: 0 (transferencia bancaria: la pantalla de recaudación no informa cargo)" : "Cargo del medio de pago: 0 (efectivo, no aplica terminal)");

  // Giro y tarifa esperados en CLP: en cotizaciones en CLP salen de la cotización; en USD, de lo registrado en el giro
  const clpMode = payCur === "CLP";
  // Excedente del descuento (DESCUENTO5 > tarifa): la boleta factura lo recaudado, es decir, el giro menos el excedente (PRUEBAS.md C-P10)
  const excessPay: number = quote?.promocode?.excess ?? 0;
  // R10 (RULE_CHANGES): el excedente en CLP es el que guarda el giro (puede diferir en ±1 de RB(USD × TC)); no se compara con un valor propio
  const storedExcessClp = Number(created?.promoCodeExcessCLP);
  const excessClp = Number.isFinite(storedExcessClp) ? storedExcessClp : clpMode ? excessPay : roundHalfEven(excessPay * (quote?.transfer?.exchangeRate ?? 0));
  const excessUsd = clpMode ? Math.round((excessPay / (quote?.transfer?.exchangeRate || 1)) * 100) / 100 : excessPay;
  const giroClpExp = clpMode && totalCLP !== undefined && quote?.fees ? clean(totalCLP - quote.fees.total) : Number(created?.clp) - excessClp;
  const feeClpExp = clpMode && quote?.fees ? Number(quote.fees.total) : Number(created?.clpCollectedFee);
  const refTxt = clpMode ? "de la cotización" : "del giro creado";
  // «Registrar giro» (cobro en USD, sin venta de divisas): la boleta solo factura la tarifa
  const registerMode = confirm?.requestBody?.confirmAction === "REGISTER";
  // Con cobro mixto la boleta cubre solo la parte cobrada en CLP
  const opExp = (registerMode ? Number(created?.clpCollectedFee) : mixed ? soldClp : (totalCLP ?? NaN)) + cardCharge;

  // V3 — comprobante: mismo giro, tarifa, total y monto a recibir
  const v3 = items();
  if (receipt) {
    const giroLine = receipt.lines.find((l) => /^Envío Giro/i.test(l.desc));
    const feeLines = receipt.lines.filter((l) => /Gasto|Comisi/i.test(l.desc));
    const feeSum = feeLines.reduce((a, l) => a + (l.total ?? 0), 0);
    // Con agente integrado (MoneyGram) el comprobante lleva el N° de referencia / invoice del agente, no el código ZB
    const invoice = det?.invoice ?? det?.invoiceNumber;
    const codeIsInvoice = receipt.giroCode !== giroCode && invoice !== undefined && String(receipt.giroCode) === String(invoice);
    add(v3, receipt.giroCode === giroCode || codeIsInvoice, codeIsInvoice ? `Código de giro en el comprobante ${receipt.giroCode} = invoice del agente integrado en el detalle del giro (${giroCode})` : `Código de giro en el comprobante ${receipt.giroCode ?? "—"} = ${giroCode}`);
    if (mixed) add(v3, same(clean((quote?.transfer?.amountUSD ?? NaN) - cashUsd), giroLine?.qty) ? true : null, `Giro facturado ${num(giroLine?.qty ?? NaN)} USD (${money(giroLine?.total, "CLP")}) + giro cobrado en USD en efectivo ${money(cashUsd, "USD")} = giro cotizado ${money(quote?.transfer?.amountUSD, "USD")}`);
    else if (!registerMode) add(v3, same(giroClpExp, giroLine?.total, 0), `Línea «Envío Giro» ${money(giroLine?.total, "CLP")} = giro en CLP ${refTxt} ${money(giroClpExp, "CLP")}`);
    add(v3, same(feeClpExp, feeSum, 0), `Tarifa en el comprobante (${feeLines.map((l) => num(l.total ?? 0)).join(" + ")}) = ${money(feeSum, "CLP")} = tarifa ${refTxt} ${money(feeClpExp, "CLP")}`);
    add(v3, same(opExp, receipt.valorOperacion, 0), `Valor Operación ${money(receipt.valorOperacion, "CLP")} = ${registerMode ? "tarifa facturada (con cobro en USD solo se factura la tarifa)" : mixed ? "parte cobrada en CLP (la parte en USD en efectivo no se factura)" : "total cotizado"} ${money(opExp, "CLP")}`);
    if (!registerMode && !mixed) add(v3, same(clean((quote?.transfer?.amountUSD ?? NaN) - excessUsd), giroLine?.qty), `Cantidad facturada ${num(giroLine?.qty ?? NaN)} = giro cotizado ${money(quote?.transfer?.amountUSD, "USD")}${excessUsd ? ` − excedente ${money(excessUsd, "USD")}` : ""}`);
    // Comprobante de Envío impreso aportado por QA: monto, cargo y total en USD frente a la cotización y al giro creado
    if (sendReceipt) {
      const r = sendReceipt;
      add(v3, same(giroCode, r.codigo), `Comprobante de envío impreso: código ${r.codigo} = ${giroCode}`);
      add(v3, same(conf?.orderDetails?.referenceNumber, r.referencia), `Comprobante de envío impreso: N° de referencia ${r.referencia} = el del confirm ${conf?.orderDetails?.referenceNumber ?? "—"}`);
      add(v3, same(quote?.transfer?.amountUSD, r.monto), `Comprobante de envío impreso: Monto ${money(r.monto, "USD")} = giro cotizado ${money(quote?.transfer?.amountUSD, "USD")}`);
      add(v3, same(created?.collectedFee, r.cargo), `Comprobante de envío impreso: Cargo ${money(r.cargo, "USD")} = tarifa del giro ${money(created?.collectedFee, "USD")}`);
      add(v3, same(totalUSD, r.total), `Comprobante de envío impreso: Total ${money(r.total, "USD")} = total cotizado ${money(totalUSD, "USD")}`);
    }
    // Comprobante impreso aportado por QA (si existe): debe ser igual al del confirm y a lo recaudado
    if (printed) {
      const pAfecta = (printed.lineas ?? []).find((l: Json) => /Comisi[oó]n afecta/i.test(l.desc));
      const cAfecta = receipt.lines.find((l) => /Comisi[oó]n afecta/i.test(l.desc));
      add(v3, same(pAfecta?.total, cAfecta?.total, 0) ? true : null, `Impreso aportado: línea «Comisión afecta» ${money(pAfecta?.total, "CLP")}; en el confirm ${money(cAfecta?.total, "CLP")}`);
      add(v3, same(printed.montoTotal, receipt.montoTotal, 0) ? true : null, `Impreso aportado: Monto Total ${money(printed.montoTotal, "CLP")}; en el confirm ${money(receipt.montoTotal, "CLP")}`);
      add(v3, same(printed.valorOperacion, opExp, 0) ? true : null, `Impreso aportado: Valor Operación ${money(printed.valorOperacion, "CLP")}; recaudado y cotizado ${money(opExp, "CLP")}`);
    }
  } else if (national && feeClpExp === 0) add(v3, true, "Giro nacional con tarifa 0: no se emite comprobante (esperado; lo confirmó el desarrollador el 2026-12-04: el giro CLP no se factura y, sin tarifa, no hay boleta)");
  else add(v3, receipt === null && (!conf || national) ? null : false, conf ? `No se pudo leer la plantilla del comprobante en la respuesta del confirm${national ? " (giro nacional: ¿no se emite comprobante con tarifa 0?): por revisar" : ""}` : "El confirm no devolvió datos");

  // V4 — boleta (DTE)
  const v4 = items();
  if (dte && receipt) {
    const afecta = dte.lines.filter((l) => l.kind === "Afecta").reduce((a, l) => a + (l.amount ?? 0), 0);
    const noFact = dte.lines.filter((l) => l.kind !== "Afecta").reduce((a, l) => a + (l.amount ?? 0), 0);
    const gastoExento = dte.lines.filter((l) => l.kind !== "Afecta" && /Gasto/i.test(l.desc)).reduce((a, l) => a + (l.amount ?? 0), 0);
    const fee = feeClpExp + cardCharge; // con tarjeta, el cargo es parte de lo afecto (PRUEBAS.md C-D03)
    add(v4, same(receipt.valorOperacion, opExp, 0), `Total de la operación ${money(receipt.valorOperacion, "CLP")} = ${registerMode ? "tarifa facturada" : "recaudado"} ${money(opExp - cardCharge, "CLP")} + cargo ${money(cardCharge, "CLP")}`);
    add(v4, same(dte.total ?? 0, (dte.neto ?? 0) + (dte.iva ?? 0), 0), `DTE: neto ${money(dte.neto ?? 0, "CLP")} + IVA ${money(dte.iva ?? 0, "CLP")} = total ${money(dte.total ?? 0, "CLP")}`);
    const ivaExp = afecta - roundHalfEven(afecta / 1.19);
    add(v4, same(dte.iva ?? 0, ivaExp, 0), `IVA ${money(dte.iva ?? 0, "CLP")} = afecto ${money(afecta, "CLP")} − RB(afecto / 1,19) = ${money(ivaExp, "CLP")} (R11)`);
    const linesSum = dte.lines.reduce((a, l) => a + (l.amount ?? 0), 0);
    add(v4, same(opExp, linesSum, 0), `Suma de las líneas ${money(linesSum, "CLP")} = recaudado + cargo de tarjeta ${money(opExp, "CLP")}`);
    // R11: exento = mín(gastos + intermediario, tarifa), calculado en USD y convertido (RB); afecto = tarifa − exento. El residuo de redondeo lo absorbe
    // la comisión afecta o, si no hay afecto, el exento (R4). Si la boleta no cuadra con ninguna de las dos formas se deja por revisar (no tiene tolerancia propia).
    const tcR = quote?.transfer?.exchangeRate;
    if (!registerMode && created && tcR && Number.isFinite(Number(created.usdTransferFee))) {
      const gastosUsd = clean(Number(created.usdTransferFee) + Number(created.usdIntermediaryCommission || 0));
      const feeUsdG = Number(created.collectedFee);
      const exentoExp = roundHalfEven(Math.min(gastosUsd, feeUsdG) * tcR);
      const absorbed = afecta - cardCharge === 0 && same(feeClpExp, gastoExento, 0); // con tarjeta, el cargo también va en lo afecto (C-D03)
      add(v4, same(exentoExp, gastoExento, 0) || absorbed ? true : null, `Exento ${money(gastoExento, "CLP")} = RB(mín(gastos + intermediario ${money(gastosUsd, "USD")}, tarifa ${money(feeUsdG, "USD")}) × TC ${tcR}) = ${money(exentoExp, "CLP")}${absorbed && !same(exentoExp, gastoExento, 0) ? "; sin afecto, el residuo lo absorbe el exento (R4)" : ""} (R11)`);
    }
    add(v4, gastoExento <= fee, `Gasto exento ${money(gastoExento, "CLP")} ≤ tarifa ${money(fee, "CLP")}`);
    add(v4, same(fee, afecta + gastoExento, 0), `Afecta ${money(afecta, "CLP")} + gasto exento ${money(gastoExento, "CLP")} = tarifa ${money(fee, "CLP")}`);
    add(v4, same(receipt.valorOperacion, (dte.neto ?? 0) + (dte.iva ?? 0) + noFact, 0), `Neto + IVA + no facturable ${money(noFact, "CLP")} = ${money((dte.neto ?? 0) + (dte.iva ?? 0) + noFact, "CLP")} = total de la operación`);
    add(v4, dte.lines.every((l) => (l.amount ?? 0) >= 0), "Sin líneas con monto negativo");
    add(v4, same(receipt.valorOperacion, receipt.noFacturable !== null && receipt.montoTotal !== null ? receipt.noFacturable + receipt.montoTotal : NaN, 0), `Comprobante: no facturable ${money(receipt.noFacturable, "CLP")} + total facturable ${money(receipt.montoTotal, "CLP")} = valor operación`);
    // Aritmética por línea: RB(cantidad × precio) = monto, exacta (RULE_CHANGES §3)
    for (const l of dte.lines) {
      if (l.qty === null || l.price === null || l.amount === null) continue;
      const calc = roundHalfEven(l.qty * l.price);
      const label = l.desc.split(" /")[0];
      add(v4, calc === l.amount, `Línea ${l.n} «${label}»: ${num(l.qty)} × ${num(l.price)} = ${num(clean(l.qty * l.price))} CLP; monto ${money(l.amount, "CLP")}${calc === l.amount ? "" : ` (difiere de ${money(calc, "CLP")})`}`);
    }
    // Coherencia de IndExe, MntExe, MontoNF y MontoPeriodo
    const exSum = dte.lines.filter((l) => l.kind === "Exento").reduce((a, l) => a + (l.amount ?? 0), 0);
    add(v4, same(dte.exento ?? 0, exSum, 0), `MntExe ${money(dte.exento ?? 0, "CLP")} = suma de líneas exentas ${money(exSum, "CLP")}`);
    add(v4, same(dte.nf ?? 0, noFact, 0), `MontoNF ${money(dte.nf ?? 0, "CLP")} = suma de líneas no facturables ${money(noFact, "CLP")}`);
    if (dte.periodo !== null) add(v4, same(dte.periodo, receipt.valorOperacion, 0), `MontoPeriodo ${money(dte.periodo, "CLP")} = Valor Operación ${money(receipt.valorOperacion, "CLP")}`);
    // El monto firmado en el TED debe ser el total del documento
    if (dte.tedMnt !== null) add(v4, same(dte.tedMnt, dte.total ?? 0, 0) ? true : null, `TED: MNT ${money(dte.tedMnt, "CLP")} = MntTotal ${money(dte.total ?? 0, "CLP")}`);
  } else if (national && feeClpExp === 0) add(v4, true, "Giro nacional con tarifa 0: no se emite boleta (esperado; lo confirmó el desarrollador el 2026-12-04: el giro CLP no se factura y, sin tarifa, no hay boleta)");
  else add(v4, !conf || national ? null : false, conf ? `No se pudo leer el XML del DTE en la respuesta del confirm${national ? " (giro nacional: ¿no se emite boleta con tarifa 0?): por revisar" : ""}` : "El confirm no devolvió datos");

  // V5 — negocio ACW (por API; no se consultó AfexChangeWeb)
  const v5 = items();
  if (registerMode) {
    add(v5, true, "Sin venta de divisas: el cobro se registra en USD (no aplica el ingreso en CLP)");
    if (national) add(v5, same(totalCLP, Number(col?.collectedAmount), 0) && col?.collectedCurrency === "CLP", `Orden: cobrado ${money(Number(col?.collectedAmount), col?.collectedCurrency)} = total cotizado ${money(totalCLP, "CLP")} (giro nacional en CLP)`);
    else add(v5, same(totalUSD, Number(col?.collectedAmount)) && col?.collectedCurrency === "USD", `Orden: cobrado ${money(Number(col?.collectedAmount), col?.collectedCurrency)} = total cotizado ${money(totalUSD, "USD")}`);
  } else if (mixed) {
    add(v5, same(soldClp, conf?.exchangeDetails?.incomingAmount, 0), `Venta: ingresan ${money(conf?.exchangeDetails?.incomingAmount, "CLP")} = parte cobrada en CLP ${money(soldClp, "CLP")}`);
    add(v5, same(soldUsd, conf?.exchangeDetails?.outgoingAmount), `Venta: salen ${money(conf?.exchangeDetails?.outgoingAmount, "USD")} = total cotizado − USD en efectivo ${money(soldUsd, "USD")}`);
  } else {
    add(v5, same(totalCLP, conf?.exchangeDetails?.incomingAmount, 0), `Venta: ingresa ${money(conf?.exchangeDetails?.incomingAmount, "CLP")} = recaudado ${money(totalCLP, "CLP")}`);
    add(v5, same(totalUSD, conf?.exchangeDetails?.outgoingAmount), `Venta: sale ${money(conf?.exchangeDetails?.outgoingAmount, "USD")} = total cotizado ${money(totalUSD, "USD")}`);
  }
  add(v5, same(conf?.orderDetails?.transactionId, det?.orderDetails?.orderId) && same(conf?.orderDetails?.transactionId, modalNegocio), `N° de negocio ${conf?.orderDetails?.transactionId ?? "—"} igual en confirm, detalle y modal`);
  if (national && feeClpExp === 0 && !dte?.folio) add(v5, true, "Giro nacional con tarifa 0: no hay boleta, así que no hay folio que comparar (esperado; lo confirmó el desarrollador el 2026-12-04)");
  else add(v5, national && !dte?.folio ? null : same(conf?.orderDetails?.invoiceNumber, dte?.folio) && same(dte?.folio, modalDoc) && same(dte?.folio, det?.documentNumber), `Folio de boleta ${dte?.folio ?? "—"} igual en confirm, DTE, modal y detalle${national && !dte?.folio ? " (giro nacional sin boleta en el confirm: por revisar)" : ""}`);
  // El cargo de la tarjeta se compara con lo que ACW persistió (Negocio.vGiroMontos, export de QA); sin ese dato no se puede comprobar desde la aplicación
  if (isCard) {
    if (acwCharge === null) add(v5, null, `Cargo de la tarjeta ${money(cardCharge, "CLP")}: su registro en ACW no se puede comprobar desde la aplicación`);
    else add(v5, same(acwCharge, cardCharge, 0), `Cargo de la tarjeta: ACW registró ${money(acwCharge, "CLP")} = cobrado ${money(cardCharge, "CLP")}`);
  }
  else add(v5, true, "Cargo: 0 (efectivo)");

  // V7 — monto a recibir
  const v7 = items();
  const rcvDec = String(receive ?? "").split(".")[1]?.length ?? 0;
  const giroLine = receipt?.lines.find((l) => /^Envío Giro/i.test(l.desc));
  add(v7, same(receive, sum && sumVal("Monto a recibir")), `Resumen ${money(sumVal("Monto a recibir"), recCur)} = cotización ${money(receive, recCur)}`);
  if (receipt && !registerMode) {
    // Con excedente la boleta factura lo recaudado (giro − excedente): el monto a recibir se ve en el comprobante de envío impreso, que no se captura
    if (mixed && sendReceipt) add(v7, true, `Con cobro mixto la boleta factura ${num(giroLine?.qty ?? NaN)} USD del giro (el resto, ${money(cashUsd, "USD")}, se cobró en USD en efectivo); el monto a recibir se comprueba en el comprobante de envío impreso (abajo)`);
    else if (mixed) add(v7, null, `Con cobro mixto la boleta factura ${num(giroLine?.qty ?? NaN)} USD del giro (el resto, ${money(cashUsd, "USD")}, se cobró en USD en efectivo): comprobar «Monto a recibir» ${money(receive, recCur)} en el comprobante de envío impreso (no se captura)`);
    else if (excessUsd > 0) add(v7, true, `Con excedente (${money(excessUsd, "USD")}) la línea «Envío Giro» de la boleta muestra lo recaudado (${num(giroLine?.qty ?? NaN)}), no el monto a recibir ${money(receive, recCur)}; no se compara con la línea (R9, RULE_CHANGES §3). El monto a recibir se valida en pantalla; el comprobante impreso no se captura`);
    else if (receipt && !registerMode) add(v7, recCur !== (feel?.requestBody?.originCurrency ?? "USD") || same(receive, giroLine?.qty), `Comprobante: cantidad girada ${num(giroLine?.qty ?? NaN)} = monto a recibir ${money(receive, recCur)}`);
  }
  if (sendReceipt) add(v7, same(receive, sendReceipt.montoARecibir) && sendReceipt.monedaARecibir === recCur, `Comprobante de envío impreso: Monto a recibir ${money(sendReceipt.montoARecibir, sendReceipt.monedaARecibir)} = cotizado ${money(receive, recCur)}`);
  add(v7, rcvDec <= 2, `Escala de la moneda: ${rcvDec} decimales (máximo 2)`);

  // Indicio para V6: el reparto del giro (captador + matriz) frente a la comisión afecta que sale en la boleta
  const repartoClp = created ? Number(created.clpCollectingAgentComission) + Number(created.clpParentCompanyComission) : NaN;
  const afectaClp = receipt?.lines.filter((l) => /Comisi[oó]n afecta/i.test(l.desc)).reduce((a, l) => a + (l.total ?? 0), 0);
  const reparto =
    Number.isFinite(repartoClp) && afectaClp !== undefined
      ? repartoClp === afectaClp
        ? ` Indicio: captador + matriz (${num(repartoClp)} CLP) coincide con la comisión afecta de la boleta.`
        : ` Indicio a revisar: captador ${num(Number(created.clpCollectingAgentComission))} + matriz ${num(Number(created.clpParentCompanyComission))} = ${num(repartoClp)} CLP, y la comisión afecta de la boleta es ${num(afectaClp)} CLP (difieren en ${num(Math.abs(repartoClp - afectaClp))} CLP).`
      : "";
  const manual = (id: string, title: string, note: string): VCheck => ({ id, title, status: "MANUAL", items: [], note });
  const vs: VCheck[] = [
    { id: "V1", title: "El total a recaudar en pantalla es igual al total de la cotización (USD y CLP)", status: status(v1), items: v1 },
    { id: "V2", title: "Lo cobrado es igual a V1. Con tarjeta, terminal = V1 + cargo mostrado", status: status(v2), items: v2 },
    { id: "V3", title: "El comprobante muestra el mismo giro, tarifa, total y monto a recibir que la cotización", status: status(v3), items: v3, note: `Se leyó la plantilla de impresión que devuelve el confirm; no se comparó con el comprobante reimpreso.${sendReceipt ? " Se comparó además el Comprobante de Envío impreso aportado por QA (evidence/manual)." : ""}${sendReceipt && mixed ? " Observación: el comprobante impreso informa «Forma de pago: EFECTIVO» y los montos en USD, sin desglosar las partes en USD y CLP." : ""}` },
    { id: "V4", title: "Boleta (DTE): total = recaudado + cargo; exento ≤ tarifa; afecto e IVA según la tarifa; sin líneas negativas", status: status(v4), items: v4, note: "Se leyó el XML del DTE que devuelve el confirm; la aceptación en el SII (C-D06) no se verificó." },
    { id: "V5", title: "Negocio ACW: venta = recaudado CLP; cargo = cargo cobrado", status: status(v5), items: v5, note: isCard && acwCharge !== null ? "Según las respuestas de la API; el cargo de la tarjeta se comparó con lo que ACW persistió (Negocio.vGiroMontos, evidence/manual/bd)." : "Según las respuestas de la API; no se consultó AfexChangeWeb." },
    manual("V6", "El voucher contable (después del proceso por lotes) cuadra", `Requiere el proceso por lotes y acceso a contabilidad.${reparto}`),
    { id: "V7", title: "El monto a recibir del beneficiario es igual al cotizado, con la escala de la moneda (máximo 2 decimales)", status: status(v7), items: v7 },
    manual("V8", "El giro tiene sus montos persistidos (EsRespaldo = 0) y no aparece en API.GiroMontosValidacion", "Requiere consulta a BD Giros."),
    manual("V9", "Sin Warn de AGR-13030 en Datadog", "Requiere acceso a Datadog."),
  ];
  if (!conf) {
    for (const v of vs) {
      if (["V2", "V3", "V4", "V5"].includes(v.id)) {
        v.status = "SIN_DATOS";
        v.items = [];
        v.note = "El confirm no devolvió datos (falló o no respondió): no hay comprobante, DTE ni negocio que verificar.";
      }
    }
  }
  if (isWire) {
    for (const v of vs) {
      if (["V3", "V4", "V5"].includes(v.id)) {
        v.status = "MANUAL";
        v.items = [];
        v.note = "Con transferencia bancaria el confirm no devuelve comprobante, boleta ni negocio: se emiten cuando ACW confirma la recaudación, tras aceptar la transferencia en SVT, y la pantalla no los muestra. Se verifican en ACW / la BD.";
      }
      // Lo que se vio en la BD de ACW (evidence/manual/bd): si el giro no existe, la transferencia aceptada no completó el giro
      if (v.id === "V5" && giroInBd !== null) {
        v.status = giroInBd ? "OK" : "NOK";
        v.items = [{ ok: giroInBd, text: giroInBd ? "El giro existe en ACW (Negocio.giro)" : `El giro ${giroCode} no existe en ACW (Negocio.giro) tras aceptar la transferencia en SVT: sigue PRE-GIRO, sin negocio ni boleta (ambiente: SVT no devuelve el estado a ACW)` }];
        v.note = giroInBd ? "Según la consulta a la BD de ACW; la boleta y el comprobante no se leyeron." : "Según la consulta a la BD de ACW (evidence/manual/bd): la transferencia se aceptó en SVT con «Transacción actualizada», pero el giro no se completó. Según el desarrollador (2026-12-02) es de ambiente: SVT no devuelve el estado a ACW (también en la venta de divisas, desde el 21-10); no es un defecto de AGR-13030.";
      }
    }
  }
  return { vs, receipt, dte, paid: isWire && wire ? `${money(wire.transferredClp, "CLP")} (transferencia, SVT)` : mixed ? paidParts.map((p) => money(p.amount, curOf(p))).join(" + ") : paid ? money(paid.amount, paidCur) : "—" };
}
