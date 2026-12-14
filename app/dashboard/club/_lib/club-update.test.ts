import assert from "node:assert/strict";

import {
  clubCoreUpdateSchema,
  clubInformationFromUpdateRow,
  clubInformationUpdateSchema,
  coreUpdateToRow,
  informationUpdateToRow,
  toClubInformationData,
} from "@/app/dashboard/club/_lib/club-update";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("clubCoreUpdateSchema accepts edit-page fields", () => {
  const parsed = clubCoreUpdateSchema.parse({
    name: "NK Abasa",
    address: "Ulica 1",
    city: "Zagreb",
    country: "Croatia",
    phone: "+385",
    email: "club@example.com",
  });

  assert.equal(parsed.name, "NK Abasa");
  assert.deepEqual(coreUpdateToRow(parsed), {
    name: "NK Abasa",
    adresa_sjedista: "Ulica 1",
    city: "Zagreb",
    country: "Croatia",
    sluzbeni_telefon: "+385",
    sluzbeni_email: "club@example.com",
  });
});

pass("clubInformationUpdateSchema normalizes IBAN and validates OIB", () => {
  const parsed = clubInformationUpdateSchema.parse({
    name: "NK Abasa",
    address: "",
    city: "",
    country: "",
    phone: "",
    email: "",
    club_type: "amateur",
    category: "",
    membership_type: "",
    rental_type: "",
    oib: "12345678901",
    mbs: "",
    banka: "Zaba",
    iban: "hr12 3456 7890 1234 5678 9",
  });

  assert.equal(parsed.iban, "HR1234567890123456789");
  assert.equal(parsed.oib, "12345678901");
  assert.equal(parsed.address, null);

  const row = informationUpdateToRow(parsed);
  assert.equal(row.iban, "HR1234567890123456789");
  assert.equal(row.adresa_sjedista, null);
  assert.equal(row.club_type, "amateur");
});

pass("clubInformationUpdateSchema rejects invalid OIB and IBAN", () => {
  const badOib = clubInformationUpdateSchema.safeParse({
    name: "Club",
    address: "",
    city: "",
    country: "",
    phone: "",
    email: "",
    club_type: "",
    category: "",
    membership_type: "",
    rental_type: "",
    oib: "123",
    mbs: "",
    banka: "",
    iban: "",
  });
  assert.equal(badOib.success, false);

  const badIban = clubInformationUpdateSchema.safeParse({
    name: "Club",
    address: "",
    city: "",
    country: "",
    phone: "",
    email: "",
    club_type: "",
    category: "",
    membership_type: "",
    rental_type: "",
    oib: "",
    mbs: "",
    banka: "",
    iban: "not-an-iban",
  });
  assert.equal(badIban.success, false);
});

pass("toClubInformationData maps legacy Croatian column aliases", () => {
  const data = toClubInformationData({
    name: "Club",
    club_type: "amateur",
    adresa_sjedista: "Addr",
    city: "Zagreb",
    country: "HR",
    oib: null,
    iban: "HR00",
    banka: null,
    mbs: null,
    category: null,
    membership_type: null,
    rental_type: null,
    sluzbeni_email: "a@b.com",
    sluzbeni_telefon: "01",
    logo_url: null,
    created_at: "2026-01-01T00:00:00Z",
  });

  assert.equal(data.address, "Addr");
  assert.equal(data.email, "a@b.com");
  assert.equal(data.phone, "01");
  assert.equal(data.iban, "HR00");
});

pass("clubInformationFromUpdateRow does not keep stale contact aliases", () => {
  const row = informationUpdateToRow(
    clubInformationUpdateSchema.parse({
      name: "New Club",
      address: "New Address",
      city: "Split",
      country: "HR",
      phone: "091",
      email: "new@example.com",
      club_type: "amateur",
      category: "",
      membership_type: "",
      rental_type: "",
      oib: "",
      mbs: "",
      banka: "",
      iban: "",
    })
  );

  const data = clubInformationFromUpdateRow(row, {
    logo_url: "https://example.com/logo.png",
    created_at: "2026-01-01T00:00:00Z",
  });

  assert.equal(data.name, "New Club");
  assert.equal(data.address, "New Address");
  assert.equal(data.email, "new@example.com");
  assert.equal(data.phone, "091");
  assert.equal(data.logo_url, "https://example.com/logo.png");
});

console.log("Club update helper tests complete.");
