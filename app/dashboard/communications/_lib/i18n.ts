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
    "Prepare club email templates, drafts, and delivery history. Sending stays disabled until activation.",
  language: "Language",
  english: "English",
  croatian: "Croatian",
  tabCompose: "Compose",
  tabSent: "Sent",
  tabDrafts: "Drafts",
  tabTemplates: "Templates",
  composeTitle: "Compose",
  composeBody:
    "Compose a club email, choose recipients, and save a draft. No emails will be sent in this phase.",
  sentTitle: "Sent",
  sentBody:
    "Campaigns appear here after a confirmed send. No production messages have been sent from Communications.",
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
  startCompose: "Start composing",
  startBlank: "Start blank",
  startFromTemplate: "Start from template",
  pickTemplateTitle: "Choose a template",
  pickTemplateHelp:
    "Select a club template, then use it to start a new composition. The original template is not changed.",
  useTemplateCompose: "Use template",
  backToCompose: "Back to Compose",
  selectTemplate: "Select",
  errorSelectTemplate: "Select a template before continuing.",
  errorNavigate: "The next screen could not be opened. Try again.",
  openCompose: "Open in Compose",
  replyMode: "Reply mode",
  replyEnabled: "Reply-enabled",
  noReply: "No-reply",
  replyReadyHelp:
    "Reply-enabled sending will require a confirmed club Reply-To address. Sending stays disabled in this phase.",
  replyNotReady:
    "Reply-enabled mode is selected, but this club does not yet have a confirmed Reply-To address.",
  templateSelect: "Template",
  templateNone: "Blank composition",
  applyTemplate: "Copy template into this draft",
  recipients: "Recipients",
  searchMembers: "Search members",
  searchParents: "Search parents and guardians",
  searchCoaches: "Search coaches",
  searchGroups: "Filter groups",
  searchPrograms: "Filter programs",
  includeGuardians: "Include guardians linked to selected members",
  selectedCount: "Selected",
  select: "Select",
  remove: "Remove",
  recipientName: "Recipient name",
  previewFor: "Preview for",
  duplicateNoSecondSend:
    "This row is a duplicate of an eligible address. No second email will be sent.",
  resolveRecipients: "Review recipients",
  recipientPreview: "Recipient preview",
  emailPreviewReady: "Email preview is ready.",
  recipientPreviewReady: "Recipient preview is ready.",
  noSendPhase: "Sending stays disabled until a separate activation approval.",
  confirmSending: "Confirm sending",
  sendingDisabled:
    "Delivery is implemented but remains disabled. Confirming send will not queue or send email.",
  sentEmpty: "No sent campaigns yet.",
  sender: "Sender",
  sentCount: "Sent",
  deliveredCount: "Delivered",
  failedCount: "Failed",
  bouncedCount: "Bounced",
  recipientCount: "Recipients",
  inspectCampaign: "Inspect campaign",
  inspectMessage: "Inspect message",
  deliveryTimeline: "Delivery timeline",
  exactSentContent: "Exact sent content",
  providerStatus: "Provider status",
  attachmentMetadata: "Attachments",
  errorSchemaE4:
    "Delivery history needs the Communications E4 database update. It has not been applied.",
  errorSendingDisabled: "Sending is disabled.",
  totalSelected: "Total selected entities",
  uniqueEligible: "Unique eligible email addresses",
  excludedRecipients: "Excluded recipients",
  sharedAddresses: "Shared-address deduplication",
  relatedMembers: "Related members",
  inspectRecipient: "Inspect",
  classificationEligible: "Eligible",
  classificationMissing: "Missing email",
  classificationInvalid: "Invalid email",
  classificationDuplicate: "Duplicate",
  classificationSuppressed: "Suppressed",
  classificationUnsubscribed: "Unsubscribed",
  classificationPreference: "Preference or consent",
  personalizationPreview: "Personalization preview",
  neutralFallback:
    "This address is linked to more than one member, so member names use a neutral fallback.",
  saveDraft: "Save draft",
  prepareCampaign: "Prepare campaign",
  campaignPrepared: "Campaign prepared in draft state. Nothing was queued or sent.",
  errorInvalidSelection: "Recipient selection must use club records, not typed email addresses.",
  errorCrossClub: "One or more selected recipients are not available in the current club.",
  errorSchemaE3:
    "Compose and recipient selection need the Communications E3 database update. It has not been applied.",
  members: "Members",
  parents: "Parents and guardians",
  coaches: "Coaches",
  groups: "Groups",
  programs: "Programs",
  e4dSendTitle: "E4D controlled delivery",
  e4dSendHelp:
    "Send the existing authorised test email to vesna@gkaura.com once. General sending stays disabled.",
  e4dSendButton: "Send E4D Test Email",
  e4dSendConfirm:
    "This sends the existing queued E4D test email once. It will not retry.",
  e4dResultAccepted:
    "Accepted: the provider accepted the message. Delivery is not confirmed yet.",
  e4dResultDelivered: "Delivered: the delivery webhook confirmed receipt.",
  e4dResultBlocked: "Blocked: the E4D test email was not sent.",
  e4dResultUnknown:
    "Outcome unknown: do not retry. Check Sent history before any later action.",
  e4dResultGatesOpen:
    "The send window may still be open. Do not retry. Reload this page to close the database gates.",
};

const HR: typeof EN = {
  nav: "Komunikacije",
  emailing: "E-pošta",
  eyebrow: "Komunikacije",
  title: "E-pošta",
  description:
    "Pripremite predloške, skice i povijest isporuke. Slanje ostaje isključeno do aktivacije.",
  language: "Jezik",
  english: "Engleski",
  croatian: "Hrvatski",
  tabCompose: "Sastavi",
  tabSent: "Poslano",
  tabDrafts: "Skice",
  tabTemplates: "Predlošci",
  composeTitle: "Sastavi",
  composeBody:
    "Sastavite e-poštu kluba, odaberite primatelje i spremite skicu. U ovoj fazi e-poruke se ne šalju.",
  sentTitle: "Poslano",
  sentBody:
    "Kampanje se ovdje pojavljuju nakon potvrđenog slanja. Iz Komunikacija nije poslana nijedna produkcijska poruka.",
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
  startCompose: "Započni sastavljanje",
  startBlank: "Prazna poruka",
  startFromTemplate: "Kreni od predloška",
  pickTemplateTitle: "Odaberite predložak",
  pickTemplateHelp:
    "Odaberite predložak kluba i upotrijebite ga za novu poruku. Izvorni predložak se ne mijenja.",
  useTemplateCompose: "Upotrijebi predložak",
  backToCompose: "Natrag na Sastavi",
  selectTemplate: "Odaberi",
  errorSelectTemplate: "Odaberite predložak prije nastavka.",
  errorNavigate: "Sljedeći zaslon nije se mogao otvoriti. Pokušajte ponovno.",
  openCompose: "Otvori u Sastavi",
  replyMode: "Način odgovora",
  replyEnabled: "Odgovor omogućen",
  noReply: "Bez odgovora",
  replyReadyHelp:
    "Slanje s omogućenim odgovorom zahtijevat će potvrđenu Reply-To adresu kluba. Slanje ostaje isključeno u ovoj fazi.",
  replyNotReady:
    "Odabran je način s odgovorom, ali klub još nema potvrđenu Reply-To adresu.",
  templateSelect: "Predložak",
  templateNone: "Prazna poruka",
  applyTemplate: "Kopiraj predložak u ovu skicu",
  recipients: "Primatelji",
  searchMembers: "Pretraži članove",
  searchParents: "Pretraži roditelje i skrbnike",
  searchCoaches: "Pretraži trenere",
  searchGroups: "Filtriraj grupe",
  searchPrograms: "Filtriraj programe",
  includeGuardians: "Uključi skrbnike povezane s odabranim članovima",
  selectedCount: "Odabrano",
  select: "Odaberi",
  remove: "Ukloni",
  recipientName: "Ime primatelja",
  previewFor: "Pregled za",
  duplicateNoSecondSend:
    "Ovaj je redak duplikat podobne adrese. Druga e-poruka neće biti poslana.",
  resolveRecipients: "Pregledaj primatelje",
  recipientPreview: "Pregled primatelja",
  emailPreviewReady: "Pregled e-pošte je spreman.",
  recipientPreviewReady: "Pregled primatelja je spreman.",
  noSendPhase: "Slanje ostaje isključeno do zasebnog odobrenja aktivacije.",
  confirmSending: "Potvrdi slanje",
  sendingDisabled:
    "Isporuka je implementirana, ali ostaje isključena. Potvrda slanja neće staviti poruke u red niti ih poslati.",
  sentEmpty: "Još nema poslanih kampanja.",
  sender: "Pošiljatelj",
  sentCount: "Poslano",
  deliveredCount: "Isporučeno",
  failedCount: "Neuspjelo",
  bouncedCount: "Odbijeno",
  recipientCount: "Primatelji",
  inspectCampaign: "Pregledaj kampanju",
  inspectMessage: "Pregledaj poruku",
  deliveryTimeline: "Tijek isporuke",
  exactSentContent: "Točan poslani sadržaj",
  providerStatus: "Status pružatelja",
  attachmentMetadata: "Privici",
  errorSchemaE4:
    "Povijest isporuke zahtijeva ažuriranje baze za Komunikacije E4. Ono još nije primijenjeno.",
  errorSendingDisabled: "Slanje je isključeno.",
  totalSelected: "Ukupno odabranih zapisa",
  uniqueEligible: "Jedinstvene podobne adrese e-pošte",
  excludedRecipients: "Isključeni primatelji",
  sharedAddresses: "Uklanjanje dijeljenih adresa",
  relatedMembers: "Povezani članovi",
  inspectRecipient: "Pregledaj",
  classificationEligible: "Podobno",
  classificationMissing: "Nedostaje e-pošta",
  classificationInvalid: "Neispravna e-pošta",
  classificationDuplicate: "Duplikat",
  classificationSuppressed: "Potisnuto",
  classificationUnsubscribed: "Odjavljeno",
  classificationPreference: "Postavka ili privola",
  personalizationPreview: "Pregled personalizacije",
  neutralFallback:
    "Ova je adresa povezana s više članova, pa se za imena članova koristi neutralna zamjena.",
  saveDraft: "Spremi skicu",
  prepareCampaign: "Pripremi kampanju",
  campaignPrepared: "Kampanja je pripremljena u stanju skice. Ništa nije stavljeno u red niti poslano.",
  errorInvalidSelection: "Odabir primatelja mora koristiti zapise kluba, a ne upisane adrese e-pošte.",
  errorCrossClub: "Jedan ili više odabranih primatelja nisu dostupni u trenutačnom klubu.",
  errorSchemaE3:
    "Sastavljanje i odabir primatelja zahtijevaju ažuriranje baze za Komunikacije E3. Ono još nije primijenjeno.",
  members: "Članovi",
  parents: "Roditelji i skrbnici",
  coaches: "Treneri",
  groups: "Grupe",
  programs: "Programi",
  e4dSendTitle: "E4D kontrolirana isporuka",
  e4dSendHelp:
    "Pošaljite postojeću odobrenu testnu e-poruku na vesna@gkaura.com jednom. Opće slanje ostaje isključeno.",
  e4dSendButton: "Send E4D Test Email",
  e4dSendConfirm:
    "Ovo jednom šalje postojeću E4D testnu e-poruku iz reda. Ponovni pokušaj se ne radi.",
  e4dResultAccepted:
    "Prihvaćeno: pružatelj je prihvatio poruku. Isporuka još nije potvrđena.",
  e4dResultDelivered: "Isporučeno: webhook isporuke potvrdio je primitak.",
  e4dResultBlocked: "Blokirano: E4D testna e-poruka nije poslana.",
  e4dResultUnknown:
    "Ishod nepoznat: nemojte ponovno slati. Provjerite povijest poslanih poruka prije bilo kakve daljnje radnje.",
  e4dResultGatesOpen:
    "Prozor slanja možda je još otvoren. Nemojte ponovno slati. Osvježite ovu stranicu da se zatvore vrata baze.",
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
    case "schema_e3":
      return copy.errorSchemaE3;
    case "schema_e4":
      return copy.errorSchemaE4;
    case "sending_disabled":
      return copy.errorSendingDisabled;
    case "load_failed":
      return copy.errorLoad;
    case "no_club":
      return copy.noClub;
    case "invalid_selection":
      return copy.errorInvalidSelection;
    case "cross_club":
      return copy.errorCrossClub;
    case "branding_kept":
      return copy.warningBrandingKept;
    default:
      return copy.errorSave;
  }
}
