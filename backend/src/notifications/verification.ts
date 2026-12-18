export function renderVerificationEmail(appBaseUrl: string, token: string): { subject: string; text: string } {
  const link = `${appBaseUrl.replace(/\/$/, "")}/settings?verify=${encodeURIComponent(token)}`;
  return {
    subject: "Confirm your e-mail for DeadMan's Wallet notifications",
    text:
      `Open this link while signed in with the same wallet to confirm this address:\n${link}\n\n` +
      "The link expires in one hour. If you did not request it, ignore this message; no notifications will be sent to this address until it is confirmed.",
  };
}
