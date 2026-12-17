/**
 * Constantes de prueba compartidas para los specs de la API de remesas.
 */

export const API_BRANCH = {
  code: "ZB",
  id: "31",
} as const;

export const API_CUSTOMER = {
  corporateCode: "1481947",
  identification: "222311233",
  identificationType: "RUT",
  senderName: "DIANA  PAEZ",
} as const;

export const API_PERU_RECIPIENT = {
  phone: "987654321",
  cityCode: "LIM",
  countryAlpha2Code: "PE",
  countryDdi: 51,
  cityDdi: 1,
} as const;

export const KNOWN_TRANSFER_CODE = "ZB60079316";

/** Socio con el que se pide el access token de la API de remesas (junto con `API_BRANCH.id` como branchCode). */
export const REMITTANCE_PARTNER_CODE = "AFEX";

/** Cotización de remesas para el test que crea un giro hasta PRE-GIRO: Perú, retiro en BCP (el agente más simple: sin campos extra). */
export const API_REMITTANCE_QUOTE = {
  receiverCountry: "PE",
  receiverCity: "LIM",
  methodPayment: "PICKUP",
  originCurrency: "USD",
  includeFee: false,
  amountMin: 25,
  amountMax: 35,
  agentId: "BC",
} as const;

/** Firma del giro cuando .env no define API_USER_NAME: deja claro en staging que lo creó la automatización. */
export const API_DEFAULT_USER_NAME = "QA AUTOMATION";
