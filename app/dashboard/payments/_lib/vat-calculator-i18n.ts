import {
  resolvePaymentsApplicationLocale,
  type PaymentsExportLocale,
} from "@/app/dashboard/payments/_lib/i18n";
import type { VatCalculatorErrorCode } from "@/app/dashboard/payments/_lib/vat-calculator";
import type { VatTreatment } from "@/app/dashboard/payments/_lib/vat";

export type VatCalculatorMessages = {
  locale: PaymentsExportLocale;
  title: string;
  subtitle: string;
  simulationLabel: string;
  simulationExplanation: string;
  legalNotice: string;
  illustrativeRateNotice: string;
  membershipFee: string;
  currency: string;
  vatTreatment: string;
  vatRate: string;
  priceIncludesVat: string;
  optionalDiscount: string;
  discountValue: string;
  noDiscount: string;
  fixedDiscount: string;
  percentDiscount: string;
  resetExample: string;
  enteredFee: string;
  discountAmount: string;
  amountAfterDiscount: string;
  netAmount: string;
  vatAmount: string;
  grossAmount: string;
  comparisonTitle: string;
  vatAdded: string;
  vatIncluded: string;
  comparisonExplanation: string;
  comparisonNoDifference: string;
  treatments: Record<VatTreatment, string>;
  errors: Record<VatCalculatorErrorCode, string>;
};

const EN: VatCalculatorMessages = {
  locale: "en",
  title: "VAT Calculator / Preview",
  subtitle:
    "Simulate VAT calculations without changing your club's financial settings or creating charges.",
  simulationLabel: "SIMULATION ONLY",
  simulationExplanation:
    "These calculations are illustrative. No charges, payments, or club settings are changed.",
  legalNotice:
    "VAT treatment and applicable rates must be confirmed according to the club's legal and tax circumstances.",
  illustrativeRateNotice:
    "The default 25% rate is an illustrative example only. It is not automatically the legally correct rate for every membership fee.",
  membershipFee: "Membership fee",
  currency: "Currency",
  vatTreatment: "VAT treatment",
  vatRate: "VAT rate (%)",
  priceIncludesVat: "Price includes VAT",
  optionalDiscount: "Optional discount",
  discountValue: "Discount value",
  noDiscount: "No discount",
  fixedDiscount: "Fixed-amount discount",
  percentDiscount: "Percentage discount",
  resetExample: "Reset example",
  enteredFee: "Entered membership fee",
  discountAmount: "Discount amount",
  amountAfterDiscount: "Amount after discount",
  netAmount: "Net amount",
  vatAmount: "VAT amount",
  grossAmount: "Gross amount",
  comparisonTitle: "Side-by-side comparison",
  vatAdded: "VAT added to price",
  vatIncluded: "VAT included in price",
  comparisonExplanation:
    "VAT added to price treats the fee as a net amount and adds VAT on top. VAT included in price treats the fee as the final gross amount and extracts VAT from it.",
  comparisonNoDifference:
    "This VAT treatment does not add VAT, so exclusive and inclusive pricing produce the same amounts.",
  treatments: {
    VAT_APPLICABLE: "VAT applicable",
    VAT_EXEMPT: "VAT exempt",
    VAT_NOT_APPLICABLE: "VAT not applicable",
    ZERO_RATED: "Zero-rated",
  },
  errors: {
    invalid_fee: "Enter a valid membership fee with up to 2 decimal places.",
    negative_fee: "Membership fee cannot be negative.",
    invalid_rate: "Enter a VAT rate between 0 and 100 with up to 2 decimal places.",
    invalid_treatment: "Select a valid VAT treatment.",
    invalid_discount: "Enter a valid discount value.",
    negative_discount: "Discount cannot be negative.",
    invalid_currency: "Club currency is invalid.",
  },
};

const HR: VatCalculatorMessages = {
  locale: "hr",
  title: "Kalkulator / pregled PDV-a",
  subtitle:
    "Simulirajte izračun PDV-a bez izmjene financijskih postavki kluba i bez stvaranja zaduženja.",
  simulationLabel: "SAMO SIMULACIJA",
  simulationExplanation:
    "Ovi izračuni su ilustrativni. Ne mijenjaju se zaduženja, uplate ni postavke kluba.",
  legalNotice:
    "Porezni tretman i primjenjive stope moraju se potvrditi prema pravnim i poreznim okolnostima kluba.",
  illustrativeRateNotice:
    "Zadana stopa od 25% samo je ilustrativni primjer. Nije automatski zakonski ispravna stopa za svaku članarinu.",
  membershipFee: "Članarina",
  currency: "Valuta",
  vatTreatment: "Porezni tretman",
  vatRate: "Stopa PDV-a (%)",
  priceIncludesVat: "Cijena uključuje PDV",
  optionalDiscount: "Neobavezni popust",
  discountValue: "Vrijednost popusta",
  noDiscount: "Bez popusta",
  fixedDiscount: "Fiksni popust",
  percentDiscount: "Postotni popust",
  resetExample: "Vrati primjer",
  enteredFee: "Unesena članarina",
  discountAmount: "Iznos popusta",
  amountAfterDiscount: "Iznos nakon popusta",
  netAmount: "Neto iznos",
  vatAmount: "Iznos PDV-a",
  grossAmount: "Bruto iznos",
  comparisonTitle: "Usporedba modela",
  vatAdded: "PDV dodan na cijenu",
  vatIncluded: "PDV uključen u cijenu",
  comparisonExplanation:
    "PDV dodan na cijenu tretira članarinu kao neto iznos i dodaje PDV. PDV uključen u cijenu tretira članarinu kao konačni bruto iznos i izdvaja PDV iz nje.",
  comparisonNoDifference:
    "Ovaj porezni tretman ne dodaje PDV, pa isključivo i uključivo određivanje cijene daju iste iznose.",
  treatments: {
    VAT_APPLICABLE: "PDV se primjenjuje",
    VAT_EXEMPT: "Oslobođeno PDV-a",
    VAT_NOT_APPLICABLE: "PDV nije primjenjiv",
    ZERO_RATED: "Nulta stopa",
  },
  errors: {
    invalid_fee: "Unesite valjanu članarinu s najviše 2 decimalna mjesta.",
    negative_fee: "Članarina ne može biti negativna.",
    invalid_rate: "Unesite stopu PDV-a između 0 i 100 s najviše 2 decimalna mjesta.",
    invalid_treatment: "Odaberite valjani porezni tretman.",
    invalid_discount: "Unesite valjanu vrijednost popusta.",
    negative_discount: "Popust ne može biti negativan.",
    invalid_currency: "Valuta kluba nije valjana.",
  },
};

export function vatCalculatorMessages(
  locale?: string | null
): VatCalculatorMessages {
  return resolvePaymentsApplicationLocale(locale) === "hr" ? HR : EN;
}
