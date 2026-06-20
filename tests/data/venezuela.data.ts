import type {
  VenezuelaCbpayDepositBeneficiary,
  VenezuelaCbpayWalletBeneficiary,
} from "../types/beneficiary.types";

export const CLIENT_NAME = "Diana Paez";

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
