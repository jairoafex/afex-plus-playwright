import type {
  VenezuelaCbpayDepositBeneficiary,
  VenezuelaCbpayWalletBeneficiary,
} from "../types/beneficiary.types";
import type { AmountType, MethodPayment } from "../types/feelookup.types";
import type { GiroScenario, QuoteScenario } from "../types/scenario.types";
import { agent, base, randomAmount } from "./scenario-defaults";

/** Beneficiarios reales de las cuentas de prueba de Cbpay: única fuente; los escenarios de abajo los leen de aquí. */
export const VENEZUELA_BENEFICIARIES = {
  cbpayDeposit: {
    name: "Jorge",
    surname: "Garcia",
    identificationNumber: "V13543160",
    accountNumber: "01080160540200243359",
  } satisfies VenezuelaCbpayDepositBeneficiary,

  cbpayWallet: {
    name: "Jorge",
    surname: "Garcia",
    identificationNumber: "V13543160",
    phone: "4245025557",
    bankName: "BANCO PROVINCIAL",
  } satisfies VenezuelaCbpayWalletBeneficiary,
} as const;

export const PROMO_CODE = "GIROCLUB2";

const DEPOSIT = VENEZUELA_BENEFICIARIES.cbpayDeposit;
const WALLET = VENEZUELA_BENEFICIARIES.cbpayWallet;
/** Texto con el que se elige el banco en el selector (coincide con «BANCO PROVINCIAL»; es el que ya validó CP044). */
const WALLET_BANK_OPTION = "PROVINCIAL";

const BY_DEP = agent("BY", ["Cbpay", "Dep"], { inputs: { receiverIdCode: DEPOSIT.identificationNumber, receiverAccountNumber: DEPOSIT.accountNumber } });
const VE_WAL = agent("VE", ["Cbpay", "Wallet"], {
  selects: { receiverBankCode: WALLET_BANK_OPTION },
  inputs: { receiverIdCode: WALLET.identificationNumber, receiverAccountNumber: WALLET.phone },
});

/** Escenarios del cotizador de Venezuela (AGR-13030): Cbpay depósito y wallet. Los ejecuta scenarioFlow. */
const venezuela = { country: "Venezuela", method: "Depósito" as MethodPayment };

export const VENEZUELA_SCENARIOS: QuoteScenario[] = [
  {
    ...base, ...venezuela, ...BY_DEP,
    id: "CP010", name: "Cotización recibe VES",
    pruebasId: "C-Q10", esperado: "Monto a recibir exacto", expect: { receive: 30100 },
    amountType: "Recibir", amount: "30100", amountCurrency: "VES",
  },
  {
    ...base, ...venezuela, ...BY_DEP,
    id: "CP043", name: "Pago al beneficiario por depósito bancario",
    pruebasId: "C-B02", esperado: "Igual que C-B01; datos de cuenta obligatorios",
    amount: "36",
  },
  {
    ...base, ...venezuela, ...VE_WAL,
    id: "CP044", name: "Pago al beneficiario por wallet",
    pruebasId: "C-B03", esperado: "Igual que C-B01",
    amount: "37",
  },
];

/**
 * Giros base de Cbpay con monto de prueba sorteado (reproducible con SEED): cuatro variantes de cotización por forma de pago.
 * El título de cada test es el `name`; el id da el tag (`@ve-d01`) y la carpeta de evidencia.
 */
interface CbpayVariant {
  suffix: string;
  /** Texto del título: «cotizando monto a …». */
  quoting: string;
  amountType: AmountType;
  currency: "USD" | "VEF";
  includeFee: boolean;
  promocode?: string;
}

const CBPAY_VARIANTS: CbpayVariant[] = [
  { suffix: "01", quoting: "enviar en USD con tarifa", amountType: "Enviar", currency: "USD", includeFee: true },
  { suffix: "02", quoting: "enviar en USD sin tarifa", amountType: "Enviar", currency: "USD", includeFee: false },
  { suffix: "03", quoting: "recibir en VEF", amountType: "Recibir", currency: "VEF", includeFee: false },
  { suffix: "04", quoting: "enviar en USD con promocode", amountType: "Enviar", currency: "USD", includeFee: false, promocode: PROMO_CODE },
];

function cbpayGiros(prefix: string, label: "Depósito" | "Wallet", form: Pick<GiroScenario, "method" | "city" | "rowFilter" | "beneficiary" | "recipient">): GiroScenario[] {
  return CBPAY_VARIANTS.map((v): GiroScenario => {
    const id = `${prefix}${v.suffix}`;
    return {
      ...form,
      id,
      name: `Crear giro Cbpay ${label} cotizando monto a ${v.quoting} con nuevo beneficiario`,
      country: venezuela.country,
      amountType: v.amountType,
      amount: randomAmount(id, v.currency),
      includeFee: v.includeFee,
      ...(v.promocode ? { promocode: v.promocode } : {}),
      collectAction: "EXCHANGE",
    };
  });
}

/** Cbpay depósito: 4 giros (VE-D01…VE-D04). */
export const VENEZUELA_DEPOSITO: GiroScenario[] = cbpayGiros("VE-D", "Depósito", { method: "Depósito", rowFilter: BY_DEP.rowFilter, beneficiary: BY_DEP.beneficiary, recipient: { name: DEPOSIT.name, surname: DEPOSIT.surname } });

/** Cbpay wallet: 4 giros (VE-W01…VE-W04). Wallet no es una pestaña propia en Venezuela: se cotiza en «Todos» con ciudad y se elige la fila Cbpay Wallet. */
export const VENEZUELA_WALLET: GiroScenario[] = cbpayGiros("VE-W", "Wallet", { method: "Todos", city: "Caracas", rowFilter: VE_WAL.rowFilter, beneficiary: VE_WAL.beneficiary, recipient: { name: WALLET.name, surname: WALLET.surname } });
