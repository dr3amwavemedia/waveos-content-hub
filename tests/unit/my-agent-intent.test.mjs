import assert from "node:assert/strict";
import test from "node:test";

import { campaignIntent } from "../../src/lib/my-agent-intent.ts";

test("existing campaign repair language never starts a new campaign", () => {
  for (const prompt of [
    "Check my previous campaign and fix it",
    "Make my last campaign better",
    "Review the campaign we created",
    "Improve my current campaign",
    "Continue that campaign",
  ]) {
    assert.equal(campaignIntent(prompt), "review_existing", prompt);
  }
});

test("only explicit creation language starts the new campaign builder", () => {
  assert.equal(campaignIntent("Create a new campaign"), "create_new");
  assert.equal(campaignIntent("Build me a social media campaign"), "create_new");
  assert.equal(campaignIntent("How are my campaigns doing?"), null);
  assert.equal(campaignIntent("Make this caption shorter"), null);
});

test("campaign goals do not route a new campaign into saved-campaign review", () => {
  for (const prompt of [
    "Create a new campaign to improve brand awareness",
    "Build a campaign to update customers about our sale",
    "I'd like to draft a social media campaign to improve sales",
  ]) {
    assert.equal(campaignIntent(prompt), "create_new", prompt);
  }
  assert.equal(campaignIntent("Review the new campaign"), "review_existing");
  assert.equal(campaignIntent("Don't create a new campaign"), null);
});
