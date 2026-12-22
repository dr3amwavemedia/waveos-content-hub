import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveAccountIdentity } from "../../src/lib/identity-display.ts";

const client = {
  firstName: "Maria",
  lastName: "Lopez",
  email: "maria@example.com",
  isStaff: false,
  workspaceName: "Organic Skin and Body Care",
  fallback: "WaveOS user",
};

test("a client with personal and business names is greeted by their personal name", () => {
  for (const businessNameOnly of [true, false]) {
    const identity = resolveAccountIdentity({ ...client, businessNameOnly });
    assert.equal(identity.displayName, "Maria Lopez");
    assert.equal(identity.greetingName, "Maria");
  }
});

test("the business name stays available only as a separate company label", () => {
  assert.equal(
    resolveAccountIdentity({ ...client, businessNameOnly: true }).companyLabel,
    "Organic Skin and Body Care",
  );
  assert.equal(resolveAccountIdentity({ ...client, businessNameOnly: false }).companyLabel, null);
});

test("a client without a personal name falls back to business, then email, then the generic label", () => {
  const unnamed = { ...client, firstName: null, lastName: "  " };
  const business = resolveAccountIdentity({ ...unnamed, businessNameOnly: true });
  assert.equal(business.displayName, "Organic Skin and Body Care");
  assert.equal(business.greetingName, "Organic Skin and Body Care");
  assert.equal(business.companyLabel, null);

  const email = resolveAccountIdentity({ ...unnamed, businessNameOnly: false });
  assert.equal(email.displayName, "maria@example.com");
  assert.equal(email.greetingName, null);

  const generic = resolveAccountIdentity({ ...unnamed, email: null, businessNameOnly: false });
  assert.equal(generic.displayName, "WaveOS user");
});

test("a multi-word or last-name-only profile still greets with a personal name", () => {
  assert.equal(
    resolveAccountIdentity({ ...client, firstName: " Mary Ann ", businessNameOnly: true })
      .greetingName,
    "Mary",
  );
  assert.equal(
    resolveAccountIdentity({ ...client, firstName: null, businessNameOnly: true }).greetingName,
    "Lopez",
  );
});

test("staff keep their own identity and never take a workspace name", () => {
  const staff = resolveAccountIdentity({
    firstName: "Jesse",
    lastName: "Hayes",
    email: "jessehayes@dwmsrq.com",
    isStaff: true,
    workspaceName: "Organic Skin and Body Care",
    businessNameOnly: true,
    fallback: "WaveOS user",
  });
  assert.deepEqual(staff, { displayName: "Jesse Hayes", greetingName: "Jesse", companyLabel: null });

  const unnamedStaff = resolveAccountIdentity({
    email: "jean@dwmsrq.com",
    isStaff: true,
    workspaceName: "Organic Skin and Body Care",
    businessNameOnly: true,
    fallback: "WaveOS user",
  });
  assert.equal(unnamedStaff.displayName, "jean@dwmsrq.com");
  assert.equal(unnamedStaff.greetingName, null);
});

test("desktop overview, mobile home and account navigation share the resolver", () => {
  for (const file of [
    "src/components/app/layer1-overview.tsx",
    "src/components/app/mobile-classic-home.tsx",
    "src/components/app/app-shell.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /resolveAccountIdentity\(/, file);
    assert.doesNotMatch(source, /businessNameOnly\s*\?\s*\(?activeWorkspace/, file);
  }
  // Workspace names are still read from the workspace itself, not rewritten.
  assert.match(readFileSync("src/hooks/use-waveos.ts", "utf8"), /name: w\.name,/);
  assert.match(
    readFileSync("src/routes/_authenticated/clients.tsx", "utf8"),
    /Show the business name as a company label in the client portal/,
  );
});
