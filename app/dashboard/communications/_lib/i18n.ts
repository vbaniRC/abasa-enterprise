export type CommunicationsLocale = "en" | "hr";

export function resolveCommunicationsLocale(
  locale?: string | null
): CommunicationsLocale {
  return locale?.toLowerCase().startsWith("hr") ? "hr" : "en";
}

const EN = {
  nav: "Communications",
  emailing: "Emailing",
  eyebrow: "Communications",
  title: "Emailing",
  description:
    "Prepare club email templates and drafts. Nothing is sent from this screen.",
  language: "Language",
  english: "English",
  croatian: "Croatian",
  tabCompose: "Compose",
  tabSent: "Sent",
  tabDrafts: "Drafts",
  tabTemplates: "Templates",
  composeTitle: "Compose",
  composeBody:
    "Recipient selection and sending belong to a later phase. Use Templates or Drafts to prepare content.",
  sentTitle: "Sent",
  sentBody:
    "Sent message history will appear here after delivery is introduced. No messages have been sent from Communications.",
  templatesTitle: "Templates",
  draftsTitle: "Drafts",
  search: "Search",
  searchTemplates: "Search templates",
  searchDrafts: "Search drafts",
  category: "Category",
  categoryAll: "All categories",
  operational: "Operational",
  financial: "Financial",
  marketing: "Marketing",
  name: "Template name",
  subject: "Subject",
  body: "Email body",
  branding: "Organization branding",
  brandingHelp:
    "Show this club’s logo, name, and official email in the preview.",
  updated: "Last updated",
  actions: "Actions",
  createTemplate: "Create template",
  createDraft: "Create draft",
  edit: "Edit",
  duplicate: "Duplicate",
  preview: "Preview",
  delete: "Delete",
  open: "Open",
  save: "Save",
  cancel: "Cancel",
  back: "Back to Emailing",
  loading: "Loading…",
  emptyTemplates: "No templates yet",
  emptyTemplatesHelp: "Create a template to reuse a standard club email.",
  emptyDrafts: "No drafts yet",
  emptyDraftsHelp: "Start a draft, or create one from a template.",
  noResults: "No matching records",
  errorLoad: "Communications could not be loaded. Refresh and try again.",
  errorSave: "The record could not be saved.",
  errorDelete: "The record could not be deleted.",
  errorForbidden: "You do not have permission to manage Communications.",
  errorNotFound: "This record is not available in the current club.",
  errorInvalidName: "Enter a template name of up to 120 characters.",
  errorInvalidSubject: "Enter a subject of up to 200 characters.",
  errorInvalidCategory: "Choose Operational, Financial, or Marketing.",
  errorTooLarge: "The email body is too large.",
  errorPlaceholder:
    "Use only the supported placeholders: club name, member name, and parent name.",
  errorUnsafeLink: "Links must use http, https, or mailto.",
  errorSchema:
    "Template and draft editing needs the Communications E2 database update. It has not been applied.",
  warningBrandingKept:
    "The record was saved, but organization branding stayed on because that choice could not be stored.",
  saved: "Saved.",
  deleted: "Deleted.",
  duplicated: "Template duplicated.",
  draftCreated: "Draft created.",
  deleteTemplateTitle: "Delete this template?",
  deleteTemplateBody:
    "The template will be removed. Existing drafts keep their own saved content. Communication history is not deleted.",
  deleteDraftTitle: "Delete this draft?",
  deleteDraftBody:
    "This unfinished draft will be removed. Sent history is not affected.",
  unsavedTitle: "Leave without saving?",
  unsavedBody: "You have unsaved changes. If you leave now, those changes will be lost.",
  stay: "Stay",
  leave: "Leave",
  previewTitle: "Email preview",
  previewSubject: "Subject",
  previewSample:
    "Member and parent names below are fictional sample values for preview only.",
  previewDesktop: "Desktop",
  previewMobile: "Mobile",
  previewNoSend: "Preview only. This does not send email.",
  footerSignature: "Official contact",
  useTemplate: "Create draft from template",
  untitledDraft: "Untitled draft",
  insertPlaceholder: "Insert placeholder",
  link: "Link",
  linkUrl: "Link address",
  applyLink: "Apply link",
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  heading: "Heading",
  paragraph: "Paragraph",
  orderedList: "Numbered list",
  unorderedList: "Bulleted list",
  alignLeft: "Align left",
  alignCenter: "Align center",
  alignRight: "Align right",
  fromTemplate: "From template",
  noClub: "Connect a club before using Communications.",
};

const HR: typeof EN = {
  nav: "Komunikacije",
  emailing: "E-pošta",
  eyebrow: "Komunikacije",
  title: "E-pošta",
  description:
    "Pripremite predloške i skice e-pošte kluba. S ovog zaslona ništa se ne šalje.",
  language: "Jezik",
  english: "Engleski",
  croatian: "Hrvatski",
  tabCompose: "Sastavi",
  tabSent: "Poslano",
  tabDrafts: "Skice",
  tabTemplates: "Predlošci",
  composeTitle: "Sastavi",
  composeBody:
    "Odabir primatelja i slanje pripadaju kasnijoj fazi. Za pripremu sadržaja koristite Predloške ili Skice.",
  sentTitle: "Poslano",
  sentBody:
    "Povijest poslanih poruka pojavit će se nakon uvođenja isporuke. Iz Komunikacija nije poslana nijedna poruka.",
  templatesTitle: "Predlošci",
  draftsTitle: "Skice",
  search: "Pretraži",
  searchTemplates: "Pretraži predloške",
  searchDrafts: "Pretraži skice",
  category: "Kategorija",
  categoryAll: "Sve kategorije",
  operational: "Operativno",
  financial: "Financijsko",
  marketing: "Marketinško",
  name: "Naziv predloška",
  subject: "Predmet",
  body: "Sadržaj e-pošte",
  branding: "Brendiranje organizacije",
  brandingHelp:
    "Prikaži logotip, naziv i službenu e-poštu ovog kluba u pregledu.",
  updated: "Zadnje ažuriranje",
  actions: "Radnje",
  createTemplate: "Novi predložak",
  createDraft: "Nova skica",
  edit: "Uredi",
  duplicate: "Dupliciraj",
  preview: "Pregled",
  delete: "Izbriši",
  open: "Otvori",
  save: "Spremi",
  cancel: "Odustani",
  back: "Natrag na e-poštu",
  loading: "Učitavanje…",
  emptyTemplates: "Još nema predložaka",
  emptyTemplatesHelp: "Izradite predložak za standardnu e-poštu kluba.",
  emptyDrafts: "Još nema skica",
  emptyDraftsHelp: "Započnite skicu ili je izradite iz predloška.",
  noResults: "Nema odgovarajućih zapisa",
  errorLoad: "Komunikacije se nisu mogle učitati. Osvježite stranicu i pokušajte ponovno.",
  errorSave: "Zapis se nije mogao spremiti.",
  errorDelete: "Zapis se nije mogao izbrisati.",
  errorForbidden: "Nemate dopuštenje za upravljanje Komunikacijama.",
  errorNotFound: "Ovaj zapis nije dostupan u trenutačnom klubu.",
  errorInvalidName: "Unesite naziv predloška do 120 znakova.",
  errorInvalidSubject: "Unesite predmet do 200 znakova.",
  errorInvalidCategory: "Odaberite Operativno, Financijsko ili Marketinško.",
  errorTooLarge: "Sadržaj e-pošte je prevelik.",
  errorPlaceholder:
    "Koristite samo podržane oznake: naziv kluba, ime člana i ime roditelja.",
  errorUnsafeLink: "Poveznice moraju koristiti http, https ili mailto.",
  errorSchema:
    "Uređivanje predložaka i skica zahtijeva ažuriranje baze za Komunikacije E2. Ono još nije primijenjeno.",
  warningBrandingKept:
    "Zapis je spremljen, ali brendiranje organizacije je ostalo uključeno jer se taj odabir nije mogao spremiti.",
  saved: "Spremljeno.",
  deleted: "Izbrisano.",
  duplicated: "Predložak je dupliciran.",
  draftCreated: "Skica je izrađena.",
  deleteTemplateTitle: "Izbrisati ovaj predložak?",
  deleteTemplateBody:
    "Predložak će biti uklonjen. Postojeće skice zadržavaju vlastiti spremljeni sadržaj. Povijest komunikacije se ne briše.",
  deleteDraftTitle: "Izbrisati ovu skicu?",
  deleteDraftBody:
    "Ova nedovršena skica bit će uklonjena. Povijest slanja nije zahvaćena.",
  unsavedTitle: "Napustiti bez spremanja?",
  unsavedBody: "Imate nespremljene izmjene. Ako sada odete, te će izmjene biti izgubljene.",
  stay: "Ostani",
  leave: "Napusti",
  previewTitle: "Pregled e-pošte",
  previewSubject: "Predmet",
  previewSample:
    "Imena članova i roditelja u nastavku izmišljeni su primjeri samo za pregled.",
  previewDesktop: "Računalo",
  previewMobile: "Mobitel",
  previewNoSend: "Samo pregled. Ovo ne šalje e-poštu.",
  footerSignature: "Službeni kontakt",
  useTemplate: "Izradi skicu iz predloška",
  untitledDraft: "Skica bez naslova",
  insertPlaceholder: "Umetni oznaku",
  link: "Poveznica",
  linkUrl: "Adresa poveznice",
  applyLink: "Primijeni poveznicu",
  bold: "Podebljano",
  italic: "Kurziv",
  underline: "Podcrtano",
  heading: "Naslov",
  paragraph: "Odlomak",
  orderedList: "Numerirani popis",
  unorderedList: "Popis s oznakama",
  alignLeft: "Poravnaj lijevo",
  alignCenter: "Poravnaj sredinu",
  alignRight: "Poravnaj desno",
  fromTemplate: "Iz predloška",
  noClub: "Povežite klub prije korištenja Komunikacija.",
};

export type CommunicationsCopy = typeof EN;

export function communicationsMessages(
  locale?: string | null
): CommunicationsCopy {
  return resolveCommunicationsLocale(locale) === "hr" ? HR : EN;
}

export function communicationsErrorMessage(
  code: string | undefined,
  locale?: string | null
) {
  const copy = communicationsMessages(locale);
  switch (code) {
    case "forbidden":
    case "unauthenticated":
      return copy.errorForbidden;
    case "not_found":
      return copy.errorNotFound;
    case "invalid_name":
    case "invalid":
      return copy.errorInvalidName;
    case "invalid_subject":
      return copy.errorInvalidSubject;
    case "invalid_category":
      return copy.errorInvalidCategory;
    case "too_large":
      return copy.errorTooLarge;
    case "unknown_placeholder":
      return copy.errorPlaceholder;
    case "schema":
      return copy.errorSchema;
    case "branding_kept":
      return copy.warningBrandingKept;
    default:
      return copy.errorSave;
  }
}
