import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachLicenseMessages = {
  title: string;
  description: string;
  navLabel: string;
  add: string;
  coach: string;
  license: string;
  issuer: string;
  type: string;
  issueDate: string;
  expirationDate: string;
  status: string;
  daysUntil: string;
  view: string;
  current: string;
  archived: string;
  all: string;
  total: string;
  active: string;
  expiringSoon: string;
  expired: string;
  noExpiration: string;
  empty: string;
  unavailable: string;
};

const EN: CoachLicenseMessages = {
  title: "Licenses",
  description:
    "Administrative license and qualification records. Status does not decide whether a coach may work.",
  navLabel: "Licenses",
  add: "Add License",
  coach: "Coach",
  license: "License",
  issuer: "Issuer",
  type: "License type",
  issueDate: "Issue date",
  expirationDate: "Expiration date",
  status: "Status",
  daysUntil: "Days until expiration",
  view: "View details",
  current: "Current",
  archived: "Archived",
  all: "All",
  total: "Total current licenses",
  active: "Active",
  expiringSoon: "Expiring Soon",
  expired: "Expired",
  noExpiration: "No Expiration",
  empty: "No licenses match these filters.",
  unavailable: "License records are being prepared and are not yet available.",
};

const HR: CoachLicenseMessages = {
  ...EN,
  title: "Licence",
  description:
    "Administrativni zapisi licenci i kvalifikacija. Status ne određuje smije li trener raditi.",
  navLabel: "Licence",
  add: "Dodaj licencu",
  coach: "Trener",
  license: "Licenca",
  issuer: "Izdavatelj",
  type: "Vrsta licence",
  issueDate: "Datum izdavanja",
  expirationDate: "Datum isteka",
  status: "Status",
  daysUntil: "Dana do isteka",
  view: "Prikaži detalje",
  current: "Aktualne",
  archived: "Arhivirane",
  all: "Sve",
  total: "Ukupno aktualnih licenci",
  active: "Aktivna",
  expiringSoon: "Uskoro istječe",
  expired: "Istekla",
  noExpiration: "Bez isteka",
  empty: "Nema licenci za ove filtre.",
  unavailable: "Evidencija licenci se priprema i još nije dostupna.",
};

export function coachLicenseMessages(
  locale: "en" | "hr" = "en",
  terminology?: string | null
) {
  const base = locale === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.licensesTitle,
    add: staff.addLicense,
    coach: staff.singular,
    description:
      locale === "hr"
        ? `Administrativni zapisi licenci i kvalifikacija. Status ne određuje smije li ${staff.singularLower} raditi.`
        : `Administrative license and qualification records. Status does not decide whether a ${staff.singularLower} may work.`,
  };
}
