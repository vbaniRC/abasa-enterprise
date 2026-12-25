import { addMinor } from "@/app/dashboard/payments/_lib/money";

export type DashboardCharge = {
  currency: string;
  grossAmountMinor: number;
  allocatedMinor: number;
  status: string;
  dueOn?: string;
};

export type DashboardPayment = {
  currency: string;
  amountMinor: number;
  reversed: boolean;
};

export type CurrencyDashboard = {
  currency: string;
  totalChargedMinor: number;
  totalCollectedMinor: number;
  outstandingMinor: number;
  overdueMinor: number;
  collectionRateBps: number | null;
  vatMinor: number;
};

export function buildCurrencyDashboards(input: {
  charges: ReadonlyArray<DashboardCharge & { vatAmountMinor: number }>;
  payments: readonly DashboardPayment[];
  today?: string;
}): CurrencyDashboard[] {
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const currencies = new Set<string>();
  for (const charge of input.charges) currencies.add(charge.currency);
  for (const payment of input.payments) currencies.add(payment.currency);

  return Array.from(currencies).sort().map((currency) => {
    const charges = input.charges.filter(
      (charge) => charge.currency === currency && charge.status !== "CANCELLED"
    );
    const payments = input.payments.filter(
      (payment) => payment.currency === currency && !payment.reversed
    );

    let totalChargedMinor = 0;
    let outstandingMinor = 0;
    let overdueMinor = 0;
    let vatMinor = 0;
    for (const charge of charges) {
      totalChargedMinor = addMinor(totalChargedMinor, charge.grossAmountMinor);
      const outstanding = Math.max(
        0,
        charge.grossAmountMinor - charge.allocatedMinor
      );
      outstandingMinor = addMinor(outstandingMinor, outstanding);
      const overdue =
        charge.status === "OVERDUE" ||
        (outstanding > 0 &&
          charge.status !== "PAID" &&
          charge.status !== "DRAFT" &&
          Boolean(charge.dueOn) &&
          today > (charge.dueOn ?? ""));
      if (overdue) {
        overdueMinor = addMinor(overdueMinor, outstanding);
      }
      vatMinor = addMinor(vatMinor, charge.vatAmountMinor);
    }

    let totalCollectedMinor = 0;
    for (const payment of payments) {
      totalCollectedMinor = addMinor(totalCollectedMinor, payment.amountMinor);
    }

    const collectionRateBps =
      totalChargedMinor === 0
        ? null
        : Math.trunc((totalCollectedMinor * 10_000) / totalChargedMinor);

    return {
      currency,
      totalChargedMinor,
      totalCollectedMinor,
      outstandingMinor,
      overdueMinor,
      collectionRateBps,
      vatMinor,
    };
  });
}
