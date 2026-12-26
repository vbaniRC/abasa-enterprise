import "server-only";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { buildBillingPreview } from "@/app/dashboard/payments/_lib/billing";
import { buildCurrencyDashboards } from "@/app/dashboard/payments/_lib/dashboard";
import {
  getPaymentsAdminClient,
  isMissingPaymentsSchema,
} from "@/app/dashboard/payments/_lib/db";
import {
  MEMBERSHIP_PAYMENTS_SCHEMA_MESSAGE,
} from "@/app/dashboard/payments/_lib/gate";
import type { BillingFrequency, FamilyDiscount, GroupFeeConfig, MemberOverride } from "@/app/dashboard/payments/_lib/pricing";
import { resolveMemberFeeDisplay } from "@/app/dashboard/payments/_lib/fee-display";
import { resolveMembershipPrice } from "@/app/dashboard/payments/_lib/pricing";
import {
  selectVatConfigurationForDate,
  suggestVatConfiguration,
  type ClubVatConfiguration,
  type VerifiedVatCatalogRow,
} from "@/app/dashboard/payments/_lib/vat";
import { billingPeriodBounds, type BillingScope } from "@/app/dashboard/payments/_lib/billing";

const PAGE_SIZE = 1000;

async function fetchAllRows<T>(
  loadPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await loadPage(from, from + PAGE_SIZE - 1);
    if (error) {
      throw new Error(error.message || "Unable to load membership payment data.");
    }
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

function mapVatRow(row: {
  treatment: ClubVatConfiguration["treatment"];
  category: string | null;
  rate_bps: number;
  exemption_reason: string | null;
  price_includes_vat: boolean;
  confirmed: boolean;
  effective_from: string;
  version: number;
}): ClubVatConfiguration {
  return {
    treatment: row.treatment,
    category: row.category,
    rateBps: row.rate_bps,
    exemptionReason: row.exemption_reason,
    priceIncludesVat: row.price_includes_vat,
    confirmed: row.confirmed,
    effectiveFrom: row.effective_from,
    version: row.version,
  };
}

function mapFamilyDiscount(row: {
  kind: FamilyDiscount["kind"];
  amount_minor: number | null;
  percent_bps: number | null;
  currency: string | null;
  effective_from: string;
  effective_to: string | null;
  reason: string;
  active: boolean;
}): FamilyDiscount {
  return {
    kind: row.kind,
    amountMinor: row.amount_minor === null ? null : Number(row.amount_minor),
    percentBps: row.percent_bps,
    currency: row.currency,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    reason: row.reason,
    active: row.active,
  };
}

export function isPaymentsFailure<T extends { ok: boolean }>(
  value: T
): value is Extract<T, { ok: false }> {
  return value.ok === false;
}

export async function requirePaymentsAccess() {
  const access = await requireClubManager();
  if (!access.clubId) {
    return { ok: false as const, message: "No club is assigned to this account.", access };
  }
  return { ok: true as const, access, clubId: access.clubId };
}

async function loadVatCatalog(): Promise<VerifiedVatCatalogRow[]> {
  const supabase = getPaymentsAdminClient();
  const { data, error } = await supabase
    .from("vat_reference_catalog")
    .select(
      "country_code, vat_category, suggested_rate_bps, effective_from, effective_to, source_reference, last_verified_on, validity_status"
    );
  if (error || !data) return [];
  return data.map((row) => ({
    countryCode: row.country_code,
    vatCategory: row.vat_category,
    suggestedRateBps: row.suggested_rate_bps,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    sourceReference: row.source_reference,
    lastVerifiedOn: row.last_verified_on,
    validityStatus: row.validity_status,
  }));
}

export async function loadClubFinanceContext() {
  const gate = await requirePaymentsAccess();
  if (gate.ok === false) {
    return { ok: false as const, message: gate.message, access: gate.access };
  }

  const supabase = getPaymentsAdminClient();
  const [{ data: club }, settingsResult, vatResult] = await Promise.all([
    supabase
      .from("club")
      .select("id, name, country, club_type")
      .eq("id", gate.clubId)
      .maybeSingle(),
    supabase
      .from("club_financial_settings")
      .select("*")
      .eq("club_id", gate.clubId)
      .maybeSingle(),
    supabase
      .from("club_vat_configurations")
      .select("*")
      .eq("club_id", gate.clubId)
      .maybeSingle(),
  ]);

  if (
    isMissingPaymentsSchema(settingsResult.error) ||
    isMissingPaymentsSchema(vatResult.error)
  ) {
    return {
      ok: false as const,
      message: MEMBERSHIP_PAYMENTS_SCHEMA_MESSAGE,
      access: gate.access,
    };
  }

  const catalog = await loadVatCatalog();
  const classification =
    settingsResult.data?.classification ?? club?.club_type ?? "amateur";
  const suggestion = suggestVatConfiguration({
    countryCode: club?.country ?? null,
    classification,
    catalog,
    onDate: new Date().toISOString().slice(0, 10),
  });

  const vat: ClubVatConfiguration | null = vatResult.data
    ? mapVatRow(vatResult.data)
    : null;

  return {
    ok: true as const,
    access: gate.access,
    clubId: gate.clubId,
    clubName: club?.name ?? "Club",
    country: club?.country ?? null,
    classification,
    settings: settingsResult.data,
    vat,
    suggestion,
    currency: settingsResult.data?.default_currency ?? "EUR",
    timezone: settingsResult.data?.timezone ?? "UTC",
    locale: settingsResult.data?.locale ?? "en",
  };
}

export async function loadGroupFees(clubId: string): Promise<GroupFeeConfig[]> {
  const supabase = getPaymentsAdminClient();
  let data: Array<{
    group_id: string;
    amount_minor: number;
    currency: string;
    frequency: GroupFeeConfig["frequency"];
    effective_from: string;
    effective_to: string | null;
    active: boolean;
    groups: { name?: string } | { name?: string }[] | null;
  }> = [];
  try {
    data = await fetchAllRows((from, to) =>
      supabase
        .from("group_membership_fees")
        .select("group_id, amount_minor, currency, frequency, effective_from, effective_to, active, groups(name)")
        .eq("club_id", clubId)
        .order("id")
        .range(from, to)
    );
  } catch {
    return [];
  }
  return data.map((row) => ({
    groupId: row.group_id,
    groupName:
      (Array.isArray(row.groups) ? row.groups[0]?.name : row.groups?.name) ??
      "Group",
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    frequency: row.frequency,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    active: row.active,
  }));
}

export async function loadPaymentsDashboard() {
  const context = await loadClubFinanceContext();
  if (context.ok === false) {
    return { ok: false as const, message: context.message, access: context.access };
  }

  const supabase = getPaymentsAdminClient();
  try {
  const [charges, payments] = await Promise.all([
    fetchAllRows<{
      currency: string;
      gross_amount_minor: number;
      allocated_minor: number;
      status: string;
      vat_amount_minor: number;
      member_name: string;
      member_id: number | null;
      due_on: string;
    }>((from, to) =>
      supabase
        .from("membership_charges")
        .select("currency, gross_amount_minor, allocated_minor, status, vat_amount_minor, member_name, member_id, due_on")
        .eq("club_id", context.clubId)
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<{
      currency: string;
      amount_minor: number;
      reversed: boolean;
      method: string;
      member_id: number | null;
    }>((from, to) =>
      supabase
        .from("membership_payments")
        .select("currency, amount_minor, reversed, method, member_id")
        .eq("club_id", context.clubId)
        .order("id")
        .range(from, to)
    ),
  ]);

  return {
    ...context,
    dashboards: buildCurrencyDashboards({
      charges: charges.map((row) => ({
        currency: row.currency,
        grossAmountMinor: Number(row.gross_amount_minor),
        allocatedMinor: Number(row.allocated_minor),
        status: row.status,
        dueOn: row.due_on,
        vatAmountMinor: Number(row.vat_amount_minor),
      })),
      payments: payments.map((row) => ({
        currency: row.currency,
        amountMinor: Number(row.amount_minor),
        reversed: Boolean(row.reversed),
      })),
    }),
    charges,
    payments,
  };
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "Unable to load the payments dashboard.",
      access: context.access,
    };
  }
}

export async function loadBillingSelectors() {
  const context = await loadClubFinanceContext();
  if (context.ok === false) {
    return { ok: false as const, message: context.message, access: context.access };
  }

  const supabase = getPaymentsAdminClient();
  try {
    const [members, groups] = await Promise.all([
      fetchAllRows<{ id: number; first_name: string; last_name: string; active: boolean | null }>(
        (from, to) =>
          supabase
            .from("members")
            .select("id, first_name, last_name, active")
            .eq("club_id", context.clubId)
            .order("last_name")
            .order("first_name")
            .range(from, to)
      ),
      fetchAllRows<{ id: string; name: string }>((from, to) =>
        supabase
          .from("groups")
          .select("id, name")
          .eq("club_id", context.clubId)
          .order("name")
          .range(from, to)
      ),
    ]);

    return {
      ...context,
      members: members.map((member) => ({
        id: member.id,
        firstName: member.first_name,
        lastName: member.last_name,
        active: member.active !== false,
      })),
      groups,
    };
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "Unable to load billing selectors.",
      access: context.access,
    };
  }
}

export async function loadBillingPreview(
  frequency: BillingFrequency,
  anchorDate: string,
  scope: BillingScope
) {
  const context = await loadClubFinanceContext();
  if (context.ok === false) {
    return { ok: false as const, message: context.message, access: context.access };
  }

  const supabase = getPaymentsAdminClient();
  try {
  const periodStart = billingPeriodBounds(frequency, anchorDate).periodStart;
  const [members, overrides, groupFees, familyDiscounts, historyRows] = await Promise.all([
    fetchAllRows<{ id: number; first_name: string; last_name: string; active: boolean | null }>(
      (from, to) =>
        supabase
          .from("members")
          .select("id, first_name, last_name, active")
          .eq("club_id", context.clubId)
          .order("id")
          .range(from, to)
    ),
    fetchAllRows<Record<string, unknown>>((from, to) =>
      supabase
        .from("member_fee_overrides")
        .select("*")
        .eq("club_id", context.clubId)
        .eq("active", true)
        .order("id")
        .range(from, to)
    ),
    loadGroupFees(context.clubId),
    fetchAllRows<{
      parent_id: number;
      kind: FamilyDiscount["kind"];
      amount_minor: number | null;
      percent_bps: number | null;
      currency: string | null;
      effective_from: string;
      effective_to: string | null;
      reason: string;
      active: boolean;
    }>((from, to) =>
      supabase
        .from("family_fee_discounts")
        .select("*")
        .eq("club_id", context.clubId)
        .eq("active", true)
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<{ new_value: Record<string, unknown> | null }>((from, to) =>
      supabase
        .from("club_vat_configuration_history")
        .select("id, new_value")
        .eq("club_id", context.clubId)
        .order("id")
        .range(from, to)
    ),
  ]);

  const memberIds = members.map((member) => member.id);
  const links: Array<{ member_id: number; group_id: string }> = [];
  const parentLinks: Array<{ member_id: number; parent_id: number }> = [];
  for (let index = 0; index < memberIds.length; index += 100) {
    const chunk = memberIds.slice(index, index + 100);
    if (chunk.length === 0) continue;
    links.push(
      ...(await fetchAllRows<{ member_id: number; group_id: string }>((from, to) =>
        supabase
          .from("members_groups")
          .select("member_id, group_id")
          .in("member_id", chunk)
          .order("member_id")
          .order("group_id")
          .range(from, to)
      ))
    );
    parentLinks.push(
      ...(await fetchAllRows<{ member_id: number; parent_id: number }>((from, to) =>
        supabase
          .from("members_parents")
          .select("member_id, parent_id")
          .in("member_id", chunk)
          .order("member_id")
          .order("parent_id")
          .range(from, to)
      ))
    );
  }

  const groupsByMember = new Map<number, string[]>();
  for (const link of links) {
    const current = groupsByMember.get(link.member_id) ?? [];
    current.push(link.group_id);
    groupsByMember.set(link.member_id, current);
  }

  const discountByParent = new Map<number, FamilyDiscount>();
  for (const row of familyDiscounts) {
    discountByParent.set(row.parent_id, mapFamilyDiscount(row));
  }
  const discountsByMember = new Map<number, FamilyDiscount[]>();
  for (const link of parentLinks) {
    const discount = discountByParent.get(link.parent_id);
    if (!discount) continue;
    if (discount.effectiveFrom > periodStart) continue;
    if (discount.effectiveTo && discount.effectiveTo < periodStart) continue;
    const current = discountsByMember.get(link.member_id) ?? [];
    current.push(discount);
    discountsByMember.set(link.member_id, current);
  }

  const history = historyRows
    .map((row) => row.new_value)
    .filter((value): value is Record<string, unknown> => Boolean(value))
    .map((value) =>
      mapVatRow({
        treatment: value.treatment as ClubVatConfiguration["treatment"],
        category: (value.category as string | null) ?? null,
        rate_bps: Number(value.rate_bps ?? 0),
        exemption_reason: (value.exemption_reason as string | null) ?? null,
        price_includes_vat: Boolean(value.price_includes_vat),
        confirmed: Boolean(value.confirmed),
        effective_from: String(value.effective_from ?? ""),
        version: Number(value.version ?? 0),
      })
    );
  const vat = selectVatConfigurationForDate(context.vat, history, periodStart);

  let scopedMembers = members;
  let resolvedScope = scope;
  if (scope.kind === "individual") {
    const selected = members.find((member) => member.id === scope.memberId);
    if (!selected) {
      return {
        ok: false as const,
        message: "Member not found in this club.",
        access: context.access,
      };
    }
    if (selected.active === false) {
      return {
        ok: false as const,
        message: "Inactive members cannot be charged.",
        access: context.access,
      };
    }
    scopedMembers = [selected];
    resolvedScope = {
      ...scope,
      label: `${selected.first_name} ${selected.last_name}`.trim(),
    };
  } else if (scope.kind === "group") {
    const { data: group, error: groupError } = await supabase
      .from("groups")
      .select("id, name")
      .eq("id", scope.groupId)
      .eq("club_id", context.clubId)
      .maybeSingle();
    if (groupError || !group) {
      return {
        ok: false as const,
        message: "Group not found in this club.",
        access: context.access,
      };
    }
    const groupMemberIds = new Set(
      links.filter((link) => link.group_id === group.id).map((link) => link.member_id)
    );
    scopedMembers = members.filter((member) => groupMemberIds.has(member.id));
    resolvedScope = { ...scope, label: group.name };
  }

  const overrideByMember = new Map<number, MemberOverride>();
  for (const row of overrides as Array<{
    member_id: number;
    kind: MemberOverride["kind"];
    amount_minor: number | null;
    percent_bps: number | null;
    currency: string | null;
    frequency: MemberOverride["frequency"];
    selected_group_id: string | null;
    effective_from: string;
    effective_to: string | null;
    reason: string;
    active: boolean;
  }>) {
    overrideByMember.set(row.member_id, {
      kind: row.kind,
      amountMinor: row.amount_minor === null ? null : Number(row.amount_minor),
      percentBps: row.percent_bps,
      currency: row.currency,
      frequency: row.frequency,
      selectedGroupId: row.selected_group_id,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      reason: row.reason,
      active: row.active,
    });
  }

  const preview = buildBillingPreview({
    clubId: context.clubId,
    frequency,
    anchorDate,
    scope: resolvedScope,
    members: scopedMembers.map((member) => {
      const discounts = discountsByMember.get(member.id) ?? [];
      return {
        memberId: member.id,
        firstName: member.first_name,
        lastName: member.last_name,
        active: member.active !== false,
        groupIds: groupsByMember.get(member.id) ?? [],
        override: overrideByMember.get(member.id) ?? null,
        familyDiscount: discounts.length === 1 ? discounts[0] : null,
        familyDiscountConflict: discounts.length > 1,
      };
    }),
    groupFees,
    vat,
    suggestion: context.suggestion,
  });

  return { ...context, vat, preview };
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "Unable to load the billing preview.",
      access: context.access,
    };
  }
}

export async function loadMemberPayments(memberId: number) {
  const context = await loadClubFinanceContext();
  if (context.ok === false) {
    return { ok: false as const, message: context.message, access: context.access };
  }

  const supabase = getPaymentsAdminClient();
  const { data: member } = await supabase
    .from("members")
    .select("id, first_name, last_name, active, club_id")
    .eq("id", memberId)
    .eq("club_id", context.clubId)
    .maybeSingle();

  if (!member) {
    return { ok: false as const, message: "Member not found in this club.", access: context.access };
  }

  const [{ data: links }, { data: parentLinks }, { data: override }, { data: charges }, { data: payments }, groupFees] =
    await Promise.all([
      supabase.from("members_groups").select("group_id").eq("member_id", memberId),
      supabase.from("members_parents").select("parent_id").eq("member_id", memberId),
      supabase
        .from("member_fee_overrides")
        .select("*")
        .eq("club_id", context.clubId)
        .eq("member_id", memberId)
        .eq("active", true)
        .maybeSingle(),
      supabase
        .from("membership_charges")
        .select("*")
        .eq("club_id", context.clubId)
        .eq("member_id", memberId)
        .order("created_at", { ascending: false }),
      supabase
        .from("membership_payments")
        .select("*")
        .eq("club_id", context.clubId)
        .eq("member_id", memberId)
        .order("created_at", { ascending: false }),
      loadGroupFees(context.clubId),
    ]);

  const mappedOverride: MemberOverride | null = override
    ? {
        kind: override.kind,
        amountMinor: override.amount_minor === null ? null : Number(override.amount_minor),
        percentBps: override.percent_bps,
        currency: override.currency,
        frequency: override.frequency,
        selectedGroupId: override.selected_group_id,
        effectiveFrom: override.effective_from,
        effectiveTo: override.effective_to,
        reason: override.reason,
        active: override.active,
      }
    : null;

  const parentIds = (parentLinks ?? []).map((link) => link.parent_id);
  const { data: familyRows } = parentIds.length
    ? await supabase
        .from("family_fee_discounts")
        .select("*")
        .eq("club_id", context.clubId)
        .eq("active", true)
        .in("parent_id", parentIds)
    : { data: [] };
  const familyDiscounts = (familyRows ?? []).map((row) => mapFamilyDiscount(row));
  const feeDisplay = resolveMemberFeeDisplay({
    now: new Date(),
    timeZone: context.timezone,
    memberGroupIds: (links ?? []).map((link) => link.group_id),
    groupFees,
    override: mappedOverride,
    familyDiscounts,
    vat: context.vat,
  });

  return {
    ...context,
    member,
    pricing: feeDisplay.current,
    feeDisplay,
    override: mappedOverride,
    charges: charges ?? [],
    payments: payments ?? [],
  };
}

export async function loadFamilyFinance(parentId: number) {
  const context = await loadClubFinanceContext();
  if (context.ok === false) {
    return { ok: false as const, message: context.message, access: context.access };
  }

  const supabase = getPaymentsAdminClient();
  const { data: parent } = await supabase
    .from("parents")
    .select("id, first_name, last_name, club_id")
    .eq("id", parentId)
    .eq("club_id", context.clubId)
    .maybeSingle();

  if (!parent) {
    return { ok: false as const, message: "Parent not found in this club.", access: context.access };
  }

  const { data: links } = await supabase
    .from("members_parents")
    .select("member_id")
    .eq("parent_id", parentId);

  const memberIds = (links ?? []).map((link) => link.member_id);
  const { data: members } = memberIds.length
    ? await supabase
        .from("members")
        .select("id, first_name, last_name")
        .eq("club_id", context.clubId)
        .in("id", memberIds)
    : { data: [] };

  const { data: charges } = memberIds.length
    ? await supabase
        .from("membership_charges")
        .select("*")
        .eq("club_id", context.clubId)
        .in("member_id", memberIds)
    : { data: [] };

  const { data: payments } = await supabase
    .from("membership_payments")
    .select("*")
    .eq("club_id", context.clubId)
    .eq("payer_parent_id", parentId);

  const { data: discount } = await supabase
    .from("family_fee_discounts")
    .select("*")
    .eq("club_id", context.clubId)
    .eq("parent_id", parentId)
    .eq("active", true)
    .maybeSingle();

  const familyDiscount: FamilyDiscount | null = discount
    ? {
        kind: discount.kind,
        amountMinor: discount.amount_minor === null ? null : Number(discount.amount_minor),
        percentBps: discount.percent_bps,
        currency: discount.currency,
        effectiveFrom: discount.effective_from,
        effectiveTo: discount.effective_to,
        reason: discount.reason,
        active: discount.active,
      }
    : null;

  return {
    ...context,
    parent,
    members: members ?? [],
    charges: charges ?? [],
    payments: payments ?? [],
    familyDiscount,
  };
}
