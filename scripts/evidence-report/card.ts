import { apiPath } from "./format";
import type { Call, Json } from "./types";

/**
 * Cobro con tarjeta (Transbank / GetNet): el cargo por servicio en CLP lo informa el servicio de formas de recaudación
 * (`collect`, `displayData`) y se suma al total a recaudar. Con efectivo no hay cargo.
 */
export function cardCharge(calls: Call[]): { collectForm: string | undefined; isCard: boolean; cardType: string; charge: number } {
  const find = (re: RegExp) => calls.filter((c) => c.method === "POST" && re.test(apiPath(c.url))).sort((a, b) => a.seq - b.seq);
  const confirm = find(/\/proxy-remittance-v1\/confirm$/).filter((c) => c.status === 200).pop() ?? find(/\/proxy-remittance-v1\/confirm$/)[0];
  const collectForm: string | undefined = confirm?.requestBody?.collectForm;
  const isCard = collectForm === "TRANSBANK" || collectForm === "TARJETA";
  const cardType: string = confirm?.requestBody?.collectFormDetails?.find((d: Json) => d.id === "CARD_TYPE")?.value ?? "DEFAULT";
  const forms = find(/\/proxy-remittance-v1\/collect$/).filter((c) => c.status === 200).pop();
  const raw = forms?.responseBody?.data?.data?.collectForms
    ?.find((f: Json) => f.id === collectForm)
    ?.displayData?.find((d: Json) => d.id === cardType && /Cargo por Servicio/i.test(d.label))?.value;
  return { collectForm, isCard, cardType, charge: isCard ? Number(String(raw ?? "").replace(/[$.\s]/g, "")) : 0 };
}
