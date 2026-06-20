import type {
  PeruBcpCashBeneficiary,
  PeruYapeDepositBeneficiary,
} from "../types/beneficiary.types";

export const CLIENT_NAME = "Diana Paez";
export const CLIENT_COMPANY_NAME = "First Pay Finance Ltd";

export const PERU_BENEFICIARIES = {
  bcpCash: {
    name: "Goku Supersayayin",
    surname: "God",
  } satisfies PeruBcpCashBeneficiary,

  yapeDeposit: {
    name: "Jose Llontop",
    surname: "Vite",
    phone: "51902292319",
    purpose: "Test automatizado",
  } satisfies PeruYapeDepositBeneficiary,
} as const;
