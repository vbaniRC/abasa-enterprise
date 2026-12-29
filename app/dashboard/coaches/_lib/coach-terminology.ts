/**
 * C8 organization terminology.
 * Stable keys only. Display labels are resolved from explicit locale dictionaries.
 * Internal COACH role, tables, and authorization stay unchanged.
 */

export const COACH_TERMINOLOGY_KEYS = [
  "coach",
  "leader",
  "instructor",
  "mentor",
  "teacher",
  "trainer",
] as const;

export type CoachTerminologyKey = (typeof COACH_TERMINOLOGY_KEYS)[number];
export type CoachTerminologyLocale = "en" | "hr";
export const COACH_TERMINOLOGY_DEFAULT: CoachTerminologyKey = "coach";

export type CoachTerminologyForms = {
  key: CoachTerminologyKey;
  locale: CoachTerminologyLocale;
  singular: string;
  plural: string;
  singularLower: string;
  pluralLower: string;
  genitiveSingular: string;
  genitivePlural: string;
  accusativeSingular: string;
  accusativePlural: string;
  instrumentalPlural: string;
};

export type CoachTerminologyCopy = CoachTerminologyForms & {
  nav: string;
  add: string;
  edit: string;
  details: string;
  profileTitle: string;
  search: string;
  all: string;
  select: string;
  assigned: string;
  original: string;
  effective: string;
  substitute: string;
  assignSubstitute: string;
  availabilityTitle: string;
  licensesTitle: string;
  addLicense: string;
  qualification: string;
  compensationTitle: string;
  compensationPreviewTitle: string;
  compensationApprovalTitle: string;
  workHoursTitle: string;
  monthlyWorkHoursTitle: string;
  reviewTitle: string;
  reportsTitle: string;
  workHoursReport: string;
  compensationReport: string;
  compensationHistory: string;
  schedule: string;
  photograph: string;
  contact: string;
  management: string;
  emptyDirectory: string;
  noMatch: string;
  notFound: string;
  couldNotLoad: string;
  back: string;
  eyebrow: string;
  directoryReportTitle: string;
  directoryDocumentSuffix: string;
  totalCount: string;
  emptyExport: string;
  chooseForReport: string;
  overview: string;
  countLabel: string;
  deleteAction: string;
  actionsMenu: string;
};

type PhraseSet = Omit<CoachTerminologyCopy, keyof CoachTerminologyForms>;

const EN_FORMS: Record<CoachTerminologyKey, Omit<CoachTerminologyForms, "key" | "locale">> = {
  coach: {
    singular: "Coach",
    plural: "Coaches",
    singularLower: "coach",
    pluralLower: "coaches",
    genitiveSingular: "coach",
    genitivePlural: "coaches",
    accusativeSingular: "coach",
    accusativePlural: "coaches",
    instrumentalPlural: "coaches",
  },
  leader: {
    singular: "Leader",
    plural: "Leaders",
    singularLower: "leader",
    pluralLower: "leaders",
    genitiveSingular: "leader",
    genitivePlural: "leaders",
    accusativeSingular: "leader",
    accusativePlural: "leaders",
    instrumentalPlural: "leaders",
  },
  instructor: {
    singular: "Instructor",
    plural: "Instructors",
    singularLower: "instructor",
    pluralLower: "instructors",
    genitiveSingular: "instructor",
    genitivePlural: "instructors",
    accusativeSingular: "instructor",
    accusativePlural: "instructors",
    instrumentalPlural: "instructors",
  },
  mentor: {
    singular: "Mentor",
    plural: "Mentors",
    singularLower: "mentor",
    pluralLower: "mentors",
    genitiveSingular: "mentor",
    genitivePlural: "mentors",
    accusativeSingular: "mentor",
    accusativePlural: "mentors",
    instrumentalPlural: "mentors",
  },
  teacher: {
    singular: "Teacher",
    plural: "Teachers",
    singularLower: "teacher",
    pluralLower: "teachers",
    genitiveSingular: "teacher",
    genitivePlural: "teachers",
    accusativeSingular: "teacher",
    accusativePlural: "teachers",
    instrumentalPlural: "teachers",
  },
  trainer: {
    singular: "Trainer",
    plural: "Trainers",
    singularLower: "trainer",
    pluralLower: "trainers",
    genitiveSingular: "trainer",
    genitivePlural: "trainers",
    accusativeSingular: "trainer",
    accusativePlural: "trainers",
    instrumentalPlural: "trainers",
  },
};

const HR_FORMS: Record<CoachTerminologyKey, Omit<CoachTerminologyForms, "key" | "locale">> = {
  coach: {
    singular: "Trener",
    plural: "Treneri",
    singularLower: "trener",
    pluralLower: "treneri",
    genitiveSingular: "trenera",
    genitivePlural: "trenera",
    accusativeSingular: "trenera",
    accusativePlural: "trenere",
    instrumentalPlural: "trenerima",
  },
  leader: {
    singular: "Voditelj",
    plural: "Voditelji",
    singularLower: "voditelj",
    pluralLower: "voditelji",
    genitiveSingular: "voditelja",
    genitivePlural: "voditelja",
    accusativeSingular: "voditelja",
    accusativePlural: "voditelje",
    instrumentalPlural: "voditeljima",
  },
  instructor: {
    singular: "Instruktor",
    plural: "Instruktori",
    singularLower: "instruktor",
    pluralLower: "instruktori",
    genitiveSingular: "instruktora",
    genitivePlural: "instruktora",
    accusativeSingular: "instruktora",
    accusativePlural: "instruktore",
    instrumentalPlural: "instruktorima",
  },
  mentor: {
    singular: "Mentor",
    plural: "Mentori",
    singularLower: "mentor",
    pluralLower: "mentori",
    genitiveSingular: "mentora",
    genitivePlural: "mentora",
    accusativeSingular: "mentora",
    accusativePlural: "mentore",
    instrumentalPlural: "mentorima",
  },
  teacher: {
    singular: "Učitelj",
    plural: "Učitelji",
    singularLower: "učitelj",
    pluralLower: "učitelji",
    genitiveSingular: "učitelja",
    genitivePlural: "učitelja",
    accusativeSingular: "učitelja",
    accusativePlural: "učitelje",
    instrumentalPlural: "učiteljima",
  },
  trainer: {
    singular: "Trener",
    plural: "Treneri",
    singularLower: "trener",
    pluralLower: "treneri",
    genitiveSingular: "trenera",
    genitivePlural: "trenera",
    accusativeSingular: "trenera",
    accusativePlural: "trenere",
    instrumentalPlural: "trenerima",
  },
};

function englishPhrases(forms: Omit<CoachTerminologyForms, "key" | "locale">): PhraseSet {
  return {
    nav: forms.plural,
    add: `Add ${forms.singular}`,
    edit: `Edit ${forms.singular}`,
    details: `${forms.singular} Details`,
    profileTitle: `${forms.singular} profile`,
    search: `Search ${forms.plural}`,
    all: `All ${forms.pluralLower}`,
    select: `Select ${forms.singular}`,
    assigned: `Assigned ${forms.plural}`,
    original: `Original ${forms.singular}`,
    effective: `Effective ${forms.singular}`,
    substitute: `Substitute ${forms.singular}`,
    assignSubstitute: `Assign Substitute ${forms.singular}`,
    availabilityTitle: `${forms.singular} Availability`,
    licensesTitle: `${forms.singular} Licenses`,
    addLicense: `Add ${forms.singular} License`,
    qualification: `${forms.singular} Qualification`,
    compensationTitle: `${forms.singular} Compensation`,
    compensationPreviewTitle: `${forms.singular} Compensation Preview`,
    compensationApprovalTitle: `${forms.singular} Compensation Approval`,
    workHoursTitle: `${forms.singular} Work Hours`,
    monthlyWorkHoursTitle: `Monthly ${forms.singular} Hours`,
    reviewTitle: `${forms.singular} Review`,
    reportsTitle: `${forms.plural} & Staff Reports`,
    workHoursReport: `${forms.singular} Work Hours Report`,
    compensationReport: `${forms.singular} Compensation Report`,
    compensationHistory: `${forms.singular} Compensation History`,
    schedule: `${forms.singular} Schedule`,
    photograph: `${forms.singular} photograph`,
    contact: `${forms.singular} contact`,
    management: `${forms.singular} management`,
    emptyDirectory: `No ${forms.pluralLower} in this club.`,
    noMatch: `No matching ${forms.pluralLower}.`,
    notFound: `${forms.singular} was not found.`,
    couldNotLoad: `${forms.plural} could not be loaded.`,
    back: `Back to ${forms.pluralLower}`,
    eyebrow: `${forms.plural} & Staff`,
    directoryReportTitle: `${forms.plural.toUpperCase()} DIRECTORY`,
    directoryDocumentSuffix: `${forms.pluralLower} directory`,
    totalCount: `Total ${forms.plural}`,
    emptyExport: `No ${forms.pluralLower} match the current filters.`,
    chooseForReport: `Select a ${forms.singularLower} for the individual work-hours report.`,
    overview: `${forms.singular} overview`,
    countLabel: forms.plural,
    deleteAction: `Delete ${forms.singular}`,
    actionsMenu: `${forms.plural} actions`,
  };
}

function croatianPhrases(forms: Omit<CoachTerminologyForms, "key" | "locale">): PhraseSet {
  return {
    nav: forms.plural,
    add: `Dodaj ${forms.accusativeSingular}`,
    edit: `Uredi ${forms.accusativeSingular}`,
    details: `Detalji ${forms.genitiveSingular}`,
    profileTitle: `Profil ${forms.genitiveSingular}`,
    search: `Pretraži ${forms.accusativePlural}`,
    all: `Svi ${forms.pluralLower}`,
    select: `Odaberite ${forms.accusativeSingular}`,
    assigned: `Dodijeljeni ${forms.pluralLower}`,
    original: `Izvorni ${forms.singularLower}`,
    effective: `Stvarni ${forms.singularLower}`,
    substitute: `Zamjenski ${forms.singularLower}`,
    assignSubstitute: `Dodijeli zamjenskog ${forms.accusativeSingular}`,
    availabilityTitle: `Dostupnost ${forms.genitiveSingular}`,
    licensesTitle: `Licence ${forms.genitivePlural}`,
    addLicense: `Dodaj licencu ${forms.genitiveSingular}`,
    qualification: `Kvalifikacija ${forms.genitiveSingular}`,
    compensationTitle: `Naknade ${forms.genitivePlural}`,
    compensationPreviewTitle: `Pregled naknade ${forms.genitivePlural}`,
    compensationApprovalTitle: `Odobrenje naknade ${forms.genitivePlural}`,
    workHoursTitle: `Radni sati ${forms.genitivePlural}`,
    monthlyWorkHoursTitle: `Mjesečni sati ${forms.genitivePlural}`,
    reviewTitle: `Pregled ${forms.genitivePlural}`,
    reportsTitle: `Izvještaji ${forms.genitivePlural} i osoblja`,
    workHoursReport: `Izvještaj o radnim satima ${forms.genitivePlural}`,
    compensationReport: `Izvještaj o naknadama ${forms.genitivePlural}`,
    compensationHistory: `Povijest naknada ${forms.genitivePlural}`,
    schedule: `Raspored ${forms.genitiveSingular}`,
    photograph: `Fotografija ${forms.genitiveSingular}`,
    contact: `Kontakt ${forms.genitiveSingular}`,
    management: `Upravljanje ${forms.instrumentalPlural}`,
    emptyDirectory: `Nema ${forms.genitivePlural} u ovom klubu.`,
    noMatch: `Nema odgovarajućih ${forms.genitivePlural}.`,
    notFound: `${forms.singular} nije pronađen.`,
    couldNotLoad: `${forms.plural} se nisu mogli učitati.`,
    back: `Natrag na ${forms.accusativePlural}`,
    eyebrow: `${forms.plural} i osoblje`,
    directoryReportTitle: `POPIS ${forms.genitivePlural.toUpperCase()}`,
    directoryDocumentSuffix: `popis ${forms.genitivePlural}`,
    totalCount: `Ukupno ${forms.genitivePlural}`,
    emptyExport: `Nema ${forms.genitivePlural} koji odgovaraju trenutačnim filtrima.`,
    chooseForReport: `Odaberite ${forms.accusativeSingular} za pojedinačni izvještaj radnih sati.`,
    overview: `Pregled ${forms.genitivePlural}`,
    countLabel: forms.plural,
    deleteAction: `Izbriši ${forms.accusativeSingular}`,
    actionsMenu: `Radnje za ${forms.accusativePlural}`,
  };
}

export function isCoachTerminologyKey(value: unknown): value is CoachTerminologyKey {
  return (
    typeof value === "string" &&
    (COACH_TERMINOLOGY_KEYS as readonly string[]).includes(value)
  );
}

export function normalizeCoachTerminology(
  value: unknown
): CoachTerminologyKey {
  if (typeof value !== "string") return COACH_TERMINOLOGY_DEFAULT;
  const normalized = value.trim().toLowerCase();
  return isCoachTerminologyKey(normalized)
    ? normalized
    : COACH_TERMINOLOGY_DEFAULT;
}

export function resolveCoachTerminologyLocale(
  locale?: string | null
): CoachTerminologyLocale {
  return locale === "hr" ? "hr" : "en";
}

export function resolveCoachTerminology(
  clubSetting?: string | null,
  locale?: string | null
): CoachTerminologyCopy {
  const key = normalizeCoachTerminology(clubSetting);
  const resolvedLocale = resolveCoachTerminologyLocale(locale);
  const forms = resolvedLocale === "hr" ? HR_FORMS[key] : EN_FORMS[key];
  const phrases =
    resolvedLocale === "hr" ? croatianPhrases(forms) : englishPhrases(forms);
  return {
    key,
    locale: resolvedLocale,
    ...forms,
    ...phrases,
  };
}

export function coachTerminologyPresetLabel(
  key: CoachTerminologyKey,
  locale?: string | null
): string {
  return resolveCoachTerminology(key, locale).singular;
}
