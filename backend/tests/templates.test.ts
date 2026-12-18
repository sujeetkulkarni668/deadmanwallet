import { describe, expect, it } from "vitest";
import { renderEmail } from "../src/notifications/templates.js";
import type { NotificationKind } from "../src/notifications/planner.js";

const ALL: NotificationKind[] = [
  "CHECKIN_REMINDER", "WARNING_STARTED", "GRACE_STARTED", "GUARDIAN_REVIEW_STARTED", "FINAL_CHALLENGE_STARTED",
  "CHALLENGE_MIDPOINT", "CHALLENGE_FINAL_QUARTER", "CLAIMABLE", "EXECUTED", "CLAIMS_AVAILABLE",
];
const ctx = { vault: "0x1111111111111111111111111111111111111111", profile: "PRODUCTION" as const, appBaseUrl: "https://app.example/", role: "owner" as const };

describe("renderEmail", () => {
  it("every message states the limits of the protocol and links to the vault", () => {
    for (const kind of ALL) {
      const { subject, text } = renderEmail(kind, ctx);
      expect(subject.length).toBeGreaterThan(0);
      expect(text).toContain("not proof of death");
      expect(text).toContain("Never share your seed phrase");
      expect(text).toContain("https://app.example/vault/0x1111111111111111111111111111111111111111");
    }
  });

  it("marks demo vaults in the subject and body", () => {
    const { subject, text } = renderEmail("WARNING_STARTED", { ...ctx, profile: "DEMO" });
    expect(subject.startsWith("[DEMO] ")).toBe(true);
    expect(text).toContain("DEMO vault");
  });

  it("tells guardians they can only approve", () => {
    const { text } = renderEmail("GUARDIAN_REVIEW_STARTED", { ...ctx, role: "guardian" });
    expect(text).toContain("cannot move any assets");
  });

  it("warns about the finalization race and irreversibility", () => {
    expect(renderEmail("CHALLENGE_FINAL_QUARTER", ctx).text).toContain("cannot be undone");
    expect(renderEmail("CLAIMABLE", ctx).text).toContain("irreversible");
  });

  it("never asks for a seed phrase or private key", () => {
    for (const kind of ALL) {
      const text = renderEmail(kind, ctx).text.toLowerCase();
      expect(text).not.toMatch(/send (us )?your (seed|private)/);
      expect(text).not.toMatch(/enter your (seed|private)/);
    }
  });
});
