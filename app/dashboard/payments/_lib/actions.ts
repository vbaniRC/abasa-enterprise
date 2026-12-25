"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { allocatePayment } from "@/app/dashboard/payments/_lib/allocation";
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
import type { BillingFrequency } from "@/app/dashboard/payments/_lib/pricing";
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
  let amountMinor = 0;
  try {
    amountMinor = parseDecimalToMinor(text(formData, "amount"), currency);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Invalid fee amount." };
  }

  const { error } = await gate.supabase.from("group_membership_fees").insert({
    club_id: gate.clubId,
    group_id: groupId,
    amount_minor: amountMinor,
    currency,
    frequency: text(formData, "frequency"),
    effective_from: text(formData, "effective_from"),
    effective_to: text(formData, "effective_to") || null,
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

  await gate.supabase
    .from("member_fee_overrides")
    .update({ active: false })
    .eq("club_id", gate.clubId)
    .eq("member_id", memberId)
    .eq("active", true);

  const kind = text(formData, "kind");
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
    return { ok: false, message: error instanceof Error ? error.message : "Invalid override." };
  }

  const { error } = await gate.supabase.from("member_fee_overrides").insert({
    club_id: gate.clubId,
    member_id: memberId,
    member_name: `${member.first_name} ${member.last_name}`.trim(),
    kind,
    amount_minor: amountMinor,
    percent_bps: percentBps,
    currency,
    frequency: text(formData, "frequency") || null,
    selected_group_id: text(formData, "selected_group_id") || null,
    effective_from: text(formData, "effective_from"),
    effective_to: text(formData, "effective_to") || null,
    reason: text(formData, "reason") || "Authorized override",
    active: true,
    created_by: gate.access.user.id,
  });
  if (error) {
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

  const rows = loaded.preview.lines
    .filter((line) => line.billable)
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

  const { error } = await gate.supabase.from("membership_charges").insert(rows);
  if (error) {
    if (error.code === "23505") {
      return { ok: true, message: "Charges for this period already exist." };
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

  const { data: payment, error } = await gate.supabase
    .from("membership_payments")
    .insert({
      club_id: gate.clubId,
      member_id: memberId,
      member_name: `${member.first_name} ${member.last_name}`.trim(),
      amount_minor: amountMinor,
      allocated_minor: 0,
      currency,
      paid_on: text(formData, "paid_on"),
      method: text(formData, "method"),
      external_reference: text(formData, "external_reference") || null,
      notes: text(formData, "notes") || null,
      provider: "manual",
      recorded_by: gate.access.user.id,
    })
    .select("id")
    .maybeSingle();

  if (error || !payment) {
    return { ok: false, message: "Unable to record the payment." };
  }

  const chargeId = text(formData, "charge_id");
  if (chargeId) {
    const { data: charge } = await gate.supabase
      .from("membership_charges")
      .select("*")
      .eq("id", chargeId)
      .eq("club_id", gate.clubId)
      .maybeSingle();
    if (!charge) {
      return { ok: false, message: "Charge not found in this club." };
    }

    try {
      const allocation = allocatePayment({
        paymentAmountMinor: amountMinor,
        paymentCurrency: currency,
        alreadyAllocatedMinor: 0,
        charges: [
          {
            chargeId: charge.id,
            currency: charge.currency,
            grossAmountMinor: Number(charge.gross_amount_minor),
            allocatedMinor: Number(charge.allocated_minor),
            status: charge.status,
            dueOn: charge.due_on,
          },
        ],
        requests: [
          {
            chargeId: charge.id,
            amountMinor: Math.min(
              amountMinor,
              Number(charge.gross_amount_minor) - Number(charge.allocated_minor)
            ),
          },
        ],
        today: new Date().toISOString().slice(0, 10),
      });

      const applied = allocation.allocations[0]?.amountMinor ?? 0;
      if (applied > 0) {
        await gate.supabase.from("membership_payment_allocations").insert({
          club_id: gate.clubId,
          payment_id: payment.id,
          charge_id: charge.id,
          amount_minor: applied,
          created_by: gate.access.user.id,
        });
        const updated = allocation.updatedCharges[0];
        await gate.supabase
          .from("membership_charges")
          .update({
            allocated_minor: updated.allocatedMinor,
            status: updated.status,
          })
          .eq("id", charge.id)
          .eq("club_id", gate.clubId);
        await gate.supabase
          .from("membership_payments")
          .update({ allocated_minor: applied })
          .eq("id", payment.id)
          .eq("club_id", gate.clubId);
      }
    } catch (allocationError) {
      return {
        ok: false,
        message:
          allocationError instanceof Error
            ? allocationError.message
            : "Payment recorded, but allocation failed.",
      };
    }
  }

  await audit(
    gate.supabase,
    gate.clubId,
    gate.access.user.id,
    "record_payment",
    "membership_payments",
    payment.id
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

  await gate.supabase.from("membership_financial_corrections").insert({
    club_id: gate.clubId,
    payment_id: paymentId,
    kind: "reversal",
    amount_minor: payment.amount_minor,
    currency: payment.currency,
    reason,
    actor_id: gate.access.user.id,
  });
  await gate.supabase
    .from("membership_payments")
    .update({ reversed: true })
    .eq("id", paymentId)
    .eq("club_id", gate.clubId);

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

  await gate.supabase
    .from("family_fee_discounts")
    .update({ active: false })
    .eq("club_id", gate.clubId)
    .eq("parent_id", parentId)
    .eq("active", true);

  const currency = text(formData, "currency").toUpperCase() || null;
  const { error } = await gate.supabase.from("family_fee_discounts").insert({
    club_id: gate.clubId,
    parent_id: parentId,
    parent_name: `${parent.first_name} ${parent.last_name}`.trim(),
    kind: text(formData, "kind"),
    amount_minor:
      text(formData, "amount") && currency
        ? parseDecimalToMinor(text(formData, "amount"), currency)
        : null,
    percent_bps: text(formData, "percent")
      ? parsePercentToBps(text(formData, "percent"))
      : null,
    currency,
    effective_from: text(formData, "effective_from"),
    effective_to: text(formData, "effective_to") || null,
    reason: text(formData, "reason") || "Authorized family discount",
    active: true,
    created_by: gate.access.user.id,
  });
  if (error) {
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
