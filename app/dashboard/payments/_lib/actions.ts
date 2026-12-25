"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { assertPreviewCanGenerate } from "@/app/dashboard/payments/_lib/billing";
import {
  loadBillingPreview,
  loadClubFinanceContext,
} from "@/app/dashboard/payments/_lib/data";
import {
  getPaymentsAdminClient,
  isMissingPaymentsSchema,
} from "@/app/dashboard/payments/_lib/db";
import {
  MEMBERSHIP_PAYMENTS_PREPARED_MESSAGE,
  MEMBERSHIP_PAYMENTS_SCHEMA_MESSAGE,
  readMembershipPaymentsWritesEnabled,
} from "@/app/dashboard/payments/_lib/gate";
import { parseDecimalToMinor, parsePercentToBps } from "@/app/dashboard/payments/_lib/money";
import {
  BILLING_FREQUENCIES,
  OVERRIDE_KINDS,
  type BillingFrequency,
} from "@/app/dashboard/payments/_lib/pricing";
import { parseVatRateToBps, type VatTreatment } from "@/app/dashboard/payments/_lib/vat";

export type PaymentsActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string };

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function requirePaymentsWrite() {
  const access = await requireClubManager();
  if (!access.clubId) {
    return { ok: false as const, message: "No club is assigned to this account." };
  }
  if (!readMembershipPaymentsWritesEnabled()) {
    return { ok: false as const, message: MEMBERSHIP_PAYMENTS_PREPARED_MESSAGE };
  }

  const supabase = getPaymentsAdminClient();
  const { data, error } = await supabase.rpc("membership_payments_schema_ready");
  if (error || data !== true) {
    return { ok: false as const, message: MEMBERSHIP_PAYMENTS_SCHEMA_MESSAGE };
  }

  const writes = await supabase.rpc("membership_payments_writes_enabled");
  if (writes.error || writes.data !== true) {
    return { ok: false as const, message: MEMBERSHIP_PAYMENTS_PREPARED_MESSAGE };
  }

  return { ok: true as const, access, clubId: access.clubId, supabase };
}

async function audit(
  supabase: ReturnType<typeof getPaymentsAdminClient>,
  clubId: string,
  actorId: string,
  action: string,
  entityType: string,
  entityId?: string
) {
  await supabase.from("membership_financial_audit").insert({
    club_id: clubId,
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_id: entityId ?? null,
  });
}

function dayBefore(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function revalidatePayments() {
  revalidatePath("/dashboard/payments");
  revalidatePath("/dashboard/groups");
  revalidatePath("/dashboard/members");
  revalidatePath("/dashboard/parents");
}

export async function saveClubFinancialSettingsAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const classification = text(formData, "classification");
  const currency = text(formData, "currency").toUpperCase();
  const timezone = text(formData, "timezone") || "UTC";
  if (classification !== "amateur" && classification !== "professional") {
    return { ok: false, message: "Select amateur or professional." };
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, message: "Enter a 3-letter currency code." };
  }

  const { error } = await gate.supabase.from("club_financial_settings").upsert({
    club_id: gate.clubId,
    classification,
    default_currency: currency,
    timezone,
    locale: text(formData, "locale") || "en",
    confirmed: text(formData, "confirmed") === "yes",
    updated_by: gate.access.user.id,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    return {
      ok: false,
      message: isMissingPaymentsSchema(error)
        ? MEMBERSHIP_PAYMENTS_SCHEMA_MESSAGE
        : "Unable to save club financial settings.",
    };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "save_club_financial_settings",
    "club_financial_settings",
    gate.clubId
  );
  revalidatePayments();
  return { ok: true, message: "Club financial settings saved." };
}

export async function saveClubVatConfigurationAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const treatment = text(formData, "treatment") as VatTreatment;
  const confirmed = text(formData, "confirmed") === "yes";
  if (!confirmed) {
    return { ok: false, message: "Confirm the club VAT configuration before saving." };
  }

  let rateBps = 0;
  try {
    rateBps =
      treatment === "VAT_APPLICABLE" ? parseVatRateToBps(text(formData, "rate") || "0") : 0;
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid VAT rate." };
  }

  const differs = text(formData, "rate_differs") === "yes";
  if (differs && text(formData, "confirm_rate_override") !== "yes") {
    return {
      ok: false,
      message: "Confirm the VAT rate that differs from the country suggestion.",
    };
  }

  const previous = await gate.supabase
    .from("club_vat_configurations")
    .select("*")
    .eq("club_id", gate.clubId)
    .maybeSingle();

  const next = {
    club_id: gate.clubId,
    treatment,
    category: text(formData, "category") || null,
    rate_bps: rateBps,
    exemption_reason: text(formData, "exemption_reason") || null,
    price_includes_vat: text(formData, "price_includes_vat") === "yes",
    confirmed: true,
    effective_from: text(formData, "effective_from") || new Date().toISOString().slice(0, 10),
    version: (previous.data?.version ?? 0) + 1,
    updated_by: gate.access.user.id,
    updated_at: new Date().toISOString(),
  };

  const { error } = await gate.supabase.from("club_vat_configurations").upsert(next);
  if (error) {
    return { ok: false, message: "Unable to save VAT configuration." };
  }

  await gate.supabase.from("club_vat_configuration_history").insert({
    club_id: gate.clubId,
    previous_value: previous.data ?? null,
    new_value: next,
    actor_id: gate.access.user.id,
    effective_from: next.effective_from,
    change_reason: text(formData, "change_reason") || null,
  });
  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "save_vat_configuration",
    "club_vat_configurations",
    gate.clubId
  );
  revalidatePayments();
  return { ok: true, message: "VAT configuration saved. Historical charges were not recalculated." };
}

export async function saveGroupMembershipFeeAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const groupId = text(formData, "group_id");
  const { data: group } = await gate.supabase
    .from("groups")
    .select("id")
    .eq("id", groupId)
    .eq("club_id", gate.clubId)
    .maybeSingle();
  if (!group) {
    return { ok: false, message: "Group not found in this club." };
  }

  const currency = text(formData, "currency").toUpperCase();
  const frequency = text(formData, "frequency");
  const effectiveFrom = text(formData, "effective_from");
  const effectiveTo = text(formData, "effective_to") || null;
  if (!(BILLING_FREQUENCIES as readonly string[]).includes(frequency)) {
    return { ok: false, message: "Select a billing frequency." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    return { ok: false, message: "Enter an effective date." };
  }
  let amountMinor = 0;
  try {
    amountMinor = parseDecimalToMinor(text(formData, "amount"), currency);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid fee amount." };
  }
  if (amountMinor < 0) {
    return { ok: false, message: "Group membership fee cannot be negative." };
  }

  const { data: existingFees, error: existingError } = await gate.supabase
    .from("group_membership_fees")
    .select("id, effective_from, effective_to")
    .eq("club_id", gate.clubId)
    .eq("group_id", groupId)
    .eq("active", true);
  if (existingError) {
    return { ok: false, message: "Unable to load the current group fee." };
  }

  for (const fee of existingFees ?? []) {
    if (fee.effective_to && fee.effective_to < effectiveFrom) continue;
    if (fee.effective_from < effectiveFrom) {
      const { error: closeError } = await gate.supabase
        .from("group_membership_fees")
        .update({ effective_to: dayBefore(effectiveFrom) })
        .eq("id", fee.id)
        .eq("club_id", gate.clubId);
      if (closeError) {
        return { ok: false, message: "Unable to close the previous group fee." };
      }
    } else {
      const { error: deactivateError } = await gate.supabase
        .from("group_membership_fees")
        .update({ active: false })
        .eq("id", fee.id)
        .eq("club_id", gate.clubId);
      if (deactivateError) {
        return { ok: false, message: "Unable to replace the previous group fee." };
      }
    }
  }

  const { error } = await gate.supabase.from("group_membership_fees").insert({
    club_id: gate.clubId,
    group_id: groupId,
    amount_minor: amountMinor,
    currency,
    frequency,
    effective_from: effectiveFrom,
    effective_to: effectiveTo,
    active: text(formData, "active") !== "no",
    created_by: gate.access.user.id,
  });
  if (error) {
    return { ok: false, message: "Unable to save the group membership fee." };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "save_group_fee",
    "group_membership_fees",
    groupId
  );
  revalidatePayments();
  revalidatePath(`/dashboard/groups/${groupId}`);
  return { ok: true, message: "Group membership fee saved." };
}

export async function saveMemberFeeOverrideAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const memberId = Number(text(formData, "member_id"));
  const { data: member } = await gate.supabase
    .from("members")
    .select("id, first_name, last_name")
    .eq("id", memberId)
    .eq("club_id", gate.clubId)
    .maybeSingle();
  if (!member) {
    return { ok: false, message: "Member not found in this club." };
  }

  const kind = text(formData, "kind");
  if (!(OVERRIDE_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, message: "Select an override type." };
  }
  const currency = text(formData, "currency").toUpperCase() || null;
  const frequency = kind === "exemption" ? null : text(formData, "frequency") || null;
  let amountMinor: number | null = null;
  let percentBps: number | null = null;
  try {
    if (text(formData, "amount") && currency) {
      amountMinor = parseDecimalToMinor(text(formData, "amount"), currency);
    }
    if (text(formData, "percent")) {
      percentBps = parsePercentToBps(text(formData, "percent"));
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid override." };
  }
  if (amountMinor !== null && amountMinor < 0) {
    return { ok: false, message: "Override amount cannot be negative." };
  }
  if ((kind === "custom_fee" || kind === "explicit_fee") && (amountMinor === null || !currency || !frequency)) {
    return { ok: false, message: "Custom and explicit fees need an amount, currency, and frequency." };
  }
  if (kind === "fixed_discount" && amountMinor === null) {
    return { ok: false, message: "Enter a fixed discount amount." };
  }
  if (kind === "percent_discount" && percentBps === null) {
    return { ok: false, message: "Enter a discount percentage." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(formData, "effective_from"))) {
    return { ok: false, message: "Enter an effective date." };
  }

  const { data: previousOverride } = await gate.supabase
    .from("member_fee_overrides")
    .select("id")
    .eq("club_id", gate.clubId)
    .eq("member_id", memberId)
    .eq("active", true)
    .maybeSingle();

  const { error: deactivateError } = await gate.supabase
    .from("member_fee_overrides")
    .update({ active: false })
    .eq("club_id", gate.clubId)
    .eq("member_id", memberId)
    .eq("active", true);
  if (deactivateError) {
    return { ok: false, message: "Unable to replace the current override." };
  }

  const { error } = await gate.supabase.from("member_fee_overrides").insert({
    club_id: gate.clubId,
    member_id: memberId,
    member_name: `${member.first_name} ${member.last_name}`.trim(),
    kind,
    amount_minor: amountMinor,
    percent_bps: percentBps,
    currency,
    frequency,
    selected_group_id: text(formData, "selected_group_id") || null,
    effective_from: text(formData, "effective_from"),
    effective_to: text(formData, "effective_to") || null,
    reason: text(formData, "reason") || "Authorized override",
    active: true,
    created_by: gate.access.user.id,
  });
  if (error) {
    if (previousOverride?.id) {
      await gate.supabase
        .from("member_fee_overrides")
        .update({ active: true })
        .eq("id", previousOverride.id)
        .eq("club_id", gate.clubId);
    }
    return { ok: false, message: "Unable to save the member fee override." };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "save_member_override",
    "member_fee_overrides",
    String(memberId)
  );
  revalidatePayments();
  return { ok: true, message: "Member fee override saved." };
}

export async function generateMembershipChargesAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const frequency = text(formData, "frequency") as BillingFrequency;
  const anchorDate = text(formData, "anchor_date");
  const fingerprint = text(formData, "fingerprint");
  const loaded = await loadBillingPreview(frequency, anchorDate);
  if (loaded.ok === false) return { ok: false, message: loaded.message };

  try {
    assertPreviewCanGenerate(loaded.preview, fingerprint);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Preview rejected." };
  }

  const { data: period, error: periodError } = await gate.supabase
    .from("membership_billing_periods")
    .upsert(
      {
        club_id: gate.clubId,
        frequency,
        period_key: loaded.preview.periodKey,
        period_start: loaded.preview.periodStart,
        period_end: loaded.preview.periodEnd,
        timezone: loaded.timezone,
      },
      { onConflict: "club_id,frequency,period_key" }
    )
    .select("id")
    .maybeSingle();

  if (periodError || !period) {
    return { ok: false, message: "Unable to create the billing period." };
  }

  const vat = loaded.vat;
  if (!vat?.confirmed) {
    return { ok: false, message: "VAT configuration requires confirmation." };
  }

  const { data: existingCharges, error: existingChargeError } = await gate.supabase
    .from("membership_charges")
    .select("member_id")
    .eq("club_id", gate.clubId)
    .eq("billing_period_id", period.id)
    .neq("status", "CANCELLED");
  if (existingChargeError) {
    return { ok: false, message: "Unable to check existing charges." };
  }
  const alreadyCharged = new Set(
    (existingCharges ?? [])
      .map((row) => row.member_id)
      .filter((memberId): memberId is number => memberId !== null)
  );

  const rows = loaded.preview.lines
    .filter((line) => line.billable && !alreadyCharged.has(line.memberId))
    .map((line) => ({
      club_id: gate.clubId,
      billing_period_id: period.id,
      member_id: line.memberId,
      member_name: line.memberName,
      group_id: line.pricing.groupId,
      group_name: line.pricing.groupName,
      pricing_source: line.pricing.source,
      override_kind: line.pricing.source.includes("discount") || line.pricing.source.includes("fee")
        ? line.pricing.source
        : null,
      currency: line.pricing.currency,
      base_fee_minor: (line.pricing.amountMinor ?? 0) + line.pricing.discountMinor,
      discount_minor: line.pricing.discountMinor,
      net_amount_minor: line.netAmountMinor,
      vat_treatment: vat.treatment,
      vat_category: vat.category,
      vat_rate_bps: vat.rateBps,
      vat_amount_minor: line.vatAmountMinor,
      gross_amount_minor: line.grossAmountMinor,
      allocated_minor: 0,
      tax_configuration_version: vat.version,
      status: "OPEN",
      due_on: loaded.preview.periodEnd,
      created_by: gate.access.user.id,
    }));

  if (rows.length === 0) {
    return { ok: true, message: "Charges for this period already exist." };
  }

  const { error } = await gate.supabase.from("membership_charges").insert(rows);
  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        message: "Charge generation conflicted with another run. Review the period and try again.",
      };
    }
    return { ok: false, message: "Unable to generate charges." };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "generate_charges",
    "membership_billing_periods",
    period.id
  );
  revalidatePayments();
  return { ok: true, message: "Membership charges generated." };
}

export async function recordMembershipPaymentAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const memberId = Number(text(formData, "member_id"));
  const { data: member } = await gate.supabase
    .from("members")
    .select("id, first_name, last_name")
    .eq("id", memberId)
    .eq("club_id", gate.clubId)
    .maybeSingle();
  if (!member) {
    return { ok: false, message: "Member not found in this club." };
  }

  const currency = text(formData, "currency").toUpperCase();
  let amountMinor = 0;
  try {
    amountMinor = parseDecimalToMinor(text(formData, "amount"), currency);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid amount." };
  }

  if (amountMinor <= 0) {
    return { ok: false, message: "Payment amount must be greater than zero." };
  }

  const chargeId = text(formData, "charge_id") || null;
  const { data: paymentId, error } = await gate.supabase.rpc("record_membership_payment", {
    p_club_id: gate.clubId,
    p_member_id: memberId,
    p_member_name: `${member.first_name} ${member.last_name}`.trim(),
    p_amount_minor: amountMinor,
    p_currency: currency,
    p_paid_on: text(formData, "paid_on"),
    p_method: text(formData, "method"),
    p_external_reference: text(formData, "external_reference") || null,
    p_notes: text(formData, "notes") || null,
    p_charge_id: chargeId,
    p_actor_id: gate.access.user.id,
    p_today: new Date().toISOString().slice(0, 10),
  });

  if (error || !paymentId) {
    return {
      ok: false,
      message: error?.message || "Unable to record the payment.",
    };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "record_payment",
    "membership_payments",
    String(paymentId)
  );
  revalidatePayments();
  return { ok: true, message: "Payment recorded." };
}

export async function reverseMembershipPaymentAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const paymentId = text(formData, "payment_id");
  const reason = text(formData, "reason");
  if (!reason) {
    return { ok: false, message: "A correction reason is required." };
  }

  const { data: payment } = await gate.supabase
    .from("membership_payments")
    .select("*")
    .eq("id", paymentId)
    .eq("club_id", gate.clubId)
    .maybeSingle();
  if (!payment) {
    return { ok: false, message: "Payment not found in this club." };
  }

  const { error } = await gate.supabase.rpc("reverse_membership_payment", {
    p_club_id: gate.clubId,
    p_payment_id: paymentId,
    p_reason: reason,
    p_actor_id: gate.access.user.id,
    p_today: new Date().toISOString().slice(0, 10),
  });
  if (error) {
    return { ok: false, message: error.message || "Unable to reverse the payment." };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "reverse_payment",
    "membership_payments",
    paymentId
  );
  revalidatePayments();
  return { ok: true, message: "Payment reversed. The original record was preserved." };
}

export async function saveFamilyDiscountAction(
  formData: FormData
): Promise<PaymentsActionResult> {
  const gate = await requirePaymentsWrite();
  if (!gate.ok) return { ok: false, message: gate.message };

  const parentId = Number(text(formData, "parent_id"));
  const { data: parent } = await gate.supabase
    .from("parents")
    .select("id, first_name, last_name")
    .eq("id", parentId)
    .eq("club_id", gate.clubId)
    .maybeSingle();
  if (!parent) {
    return { ok: false, message: "Parent not found in this club." };
  }

  const kind = text(formData, "kind");
  if (kind !== "percent_discount" && kind !== "fixed_discount") {
    return { ok: false, message: "Select a family discount type." };
  }
  const currency = text(formData, "currency").toUpperCase() || null;
  let amountMinor: number | null = null;
  let percentBps: number | null = null;
  try {
    if (text(formData, "amount") && currency) {
      amountMinor = parseDecimalToMinor(text(formData, "amount"), currency);
    }
    if (text(formData, "percent")) {
      percentBps = parsePercentToBps(text(formData, "percent"));
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid family discount." };
  }
  if (amountMinor !== null && amountMinor < 0) {
    return { ok: false, message: "Family discount cannot be negative." };
  }
  if (kind === "fixed_discount" && amountMinor === null) {
    return { ok: false, message: "Enter a fixed family discount." };
  }
  if (kind === "percent_discount" && percentBps === null) {
    return { ok: false, message: "Enter a family discount percentage." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(formData, "effective_from"))) {
    return { ok: false, message: "Enter an effective date." };
  }

  const { data: previousDiscount } = await gate.supabase
    .from("family_fee_discounts")
    .select("id")
    .eq("club_id", gate.clubId)
    .eq("parent_id", parentId)
    .eq("active", true)
    .maybeSingle();

  const { error: deactivateError } = await gate.supabase
    .from("family_fee_discounts")
    .update({ active: false })
    .eq("club_id", gate.clubId)
    .eq("parent_id", parentId)
    .eq("active", true);
  if (deactivateError) {
    return { ok: false, message: "Unable to replace the current family discount." };
  }

  const { error } = await gate.supabase.from("family_fee_discounts").insert({
    club_id: gate.clubId,
    parent_id: parentId,
    parent_name: `${parent.first_name} ${parent.last_name}`.trim(),
    kind,
    amount_minor: amountMinor,
    percent_bps: percentBps,
    currency,
    effective_from: text(formData, "effective_from"),
    effective_to: text(formData, "effective_to") || null,
    reason: text(formData, "reason") || "Authorized family discount",
    active: true,
    created_by: gate.access.user.id,
  });
  if (error) {
    if (previousDiscount?.id) {
      await gate.supabase
        .from("family_fee_discounts")
        .update({ active: true })
        .eq("id", previousDiscount.id)
        .eq("club_id", gate.clubId);
    }
    return { ok: false, message: "Unable to save the family discount." };
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "save_family_discount",
    "family_fee_discounts",
    String(parentId)
  );
  revalidatePayments();
  return { ok: true, message: "Family discount saved." };
}

export async function loadPaymentsContextAction() {
  await requireClubManager();
  return loadClubFinanceContext();
}
