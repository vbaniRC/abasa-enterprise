import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const listPage = readFileSync(
  resolve("app/dashboard/coaches/page.tsx"),
  "utf8"
);
const detailPage = readFileSync(
  resolve("app/dashboard/coaches/[id]/page.tsx"),
  "utf8"
);
const schedulePage = readFileSync(
  resolve("app/dashboard/coaches/[id]/schedule/page.tsx"),
  "utf8"
);
const gate = readFileSync(
  resolve("app/dashboard/coaches/layout.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("coaches list uses cookie-aware browser client", () => {
  assert.match(listPage, /from \"@\/utils\/supabase\/client\"/);
  assert.doesNotMatch(listPage, /from \"@\/lib\/supabaseClient\"/);
  assert.doesNotMatch(listPage, /SERVICE_ROLE|service_role|createClient<Database>\(\s*process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
});

pass("related coach pages use cookie-aware browser client", () => {
  for (const source of [detailPage, schedulePage]) {
    assert.match(source, /from \"@\/utils\/supabase\/client\"/);
    assert.doesNotMatch(source, /from \"@\/lib\/supabaseClient\"/);
  }
});

pass("list query omits oib and iban", () => {
  assert.match(
    listPage,
    /id, first_name, last_name, email, phone, active, cijena_po_satu, created_at, club_id/
  );
  assert.doesNotMatch(listPage, /\boib\b/);
  assert.doesNotMatch(listPage, /\biban\b/);
});

pass("query errors are not shown as empty lists", () => {
  assert.match(listPage, /Unable to load coaches/);
  assert.match(listPage, /loadError/);
  assert.match(listPage, /Loading coaches/);
  // Empty copy only when not loading and no error.
  assert.match(
    listPage,
    /!loading && !loadError && filtered\.length === 0/
  );
});

pass("manager route gate remains on coaches segment", () => {
  assert.match(gate, /ManagerOnlyGate/);
});

console.log("Coach list client tests complete.");
