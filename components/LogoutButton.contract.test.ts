import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const logoutButton = readFileSync(
  resolve("components/LogoutButton.tsx"),
  "utf8"
);
const sidebar = readFileSync(resolve("components/Sidebar.tsx"), "utf8");
const logoutRoute = readFileSync(
  resolve("app/api/auth/logout/route.ts"),
  "utf8"
);
const accessPage = readFileSync(
  resolve("app/dashboard/access/page.tsx"),
  "utf8"
);
const legacyLogoutPage = readFileSync(
  resolve("app/dashboard/logout/page.tsx"),
  "utf8"
);

pass("LogoutButton is a button that POSTs /api/auth/logout", () => {
  assert.match(logoutButton, /type="button"/);
  assert.match(logoutButton, /fetch\("\/api\/auth\/logout"/);
  assert.match(logoutButton, /method:\s*"POST"/);
  assert.match(logoutButton, /credentials:\s*"include"/);
  assert.doesNotMatch(logoutButton, /from "next\/link"/);
});

pass("LogoutButton redirects to /auth/login on success", () => {
  assert.match(logoutButton, /router\.push\("\/auth\/login"\)/);
  assert.match(logoutButton, /router\.refresh\(\)/);
});

pass("LogoutButton prevents double-submit and shows generic failure only", () => {
  assert.match(logoutButton, /disabled=\{pending\}/);
  assert.match(logoutButton, /if \(pending\)/);
  assert.match(logoutButton, /Unable to sign out\. Please try again\./);
  assert.doesNotMatch(logoutButton, /access_token|refresh_token|session\./i);
});

pass("LogoutButton closes mobile nav only after successful logout", () => {
  const clickFn = logoutButton.slice(logoutButton.indexOf("const handleClick"));
  const onNavigateIdx = clickFn.indexOf("onNavigate?.()");
  const pushIdx = clickFn.indexOf('router.push("/auth/login")');
  const failIdx = clickFn.indexOf("setError(GENERIC_ERROR)");
  assert.ok(onNavigateIdx >= 0 && pushIdx > onNavigateIdx);
  assert.ok(failIdx >= 0 && onNavigateIdx > failIdx);
});

pass("Sidebar logout no longer links to /auth/logout", () => {
  assert.match(sidebar, /from "@\/components\/LogoutButton"/);
  assert.match(sidebar, /item\.key === "logout"/);
  assert.match(sidebar, /<LogoutButton/);
  assert.doesNotMatch(sidebar, /href:\s*"\/auth\/logout"/);
  assert.doesNotMatch(sidebar, /href="\/auth\/logout"/);
});

pass("API logout route uses local signOut scope", () => {
  assert.match(
    logoutRoute,
    /signOut\(\{\s*scope:\s*"local"\s*\}\)/
  );
});

pass("access page Sign out no longer href=/auth/logout", () => {
  assert.match(accessPage, /from "@\/components\/LogoutButton"/);
  assert.match(accessPage, /<LogoutButton/);
  assert.doesNotMatch(accessPage, /href="\/auth\/logout"/);
  assert.doesNotMatch(accessPage, /href=\{?["']\/auth\/logout["']\}?/);
});

pass("legacy dashboard logout page posts API and targets /auth/login", () => {
  assert.match(legacyLogoutPage, /clearPasswordRecoveryAuthorization/);
  assert.match(legacyLogoutPage, /fetch\("\/api\/auth\/logout"/);
  assert.match(legacyLogoutPage, /method:\s*"POST"/);
  assert.match(legacyLogoutPage, /router\.push\("\/auth\/login"\)/);
  assert.doesNotMatch(legacyLogoutPage, /router\.push\("\/login"\)/);
});

console.log("All logout contract tests passed.");
