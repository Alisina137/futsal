/**
 * Transactional verification/recovery email delivery.
 *
 * Uses Resend's HTTPS email API directly (no webhook adapter or SDK needed).
 * Keeps the existing internal webhook contract as an optional fallback so older
 * environments can migrate without an authentication outage.
 *
 * Never log codes, email addresses, API keys or response bodies in this module.
 */
export type EmailPurpose = "verify" | "reset";

export type EmailSenderConfig = {
  resendApiKey?: string | undefined;
  emailFrom?: string | undefined;
  webhookUrl?: string | undefined;
  webhookToken?: string | undefined;
};

export function createEmailCodeSender(
  config: EmailSenderConfig,
  sendRequest: typeof fetch = fetch,
): ((email: string, code: string, purpose: EmailPurpose) => Promise<void>) | undefined {
  const resendApiKey = config.resendApiKey?.trim();
  const sender = config.emailFrom?.trim();
  const webhookUrl = config.webhookUrl?.trim();

  if (resendApiKey) {
    if (!sender) throw new Error("Resend sender (EMAIL_FROM) is not configured.");

    return async (email, code, purpose) => {
      const subject = purpose === "verify" ? "Verify your Futsal email" : "Reset your Futsal credentials";
      const text = `Your Futsal ${purpose === "verify" ? "email verification" : "password recovery"} code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`;

      const response = await sendRequest("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: sender, to: [email], subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Email delivery provider failed.");
    };
  }

  if (webhookUrl) {
    return async (email, code, purpose) => {
      const response = await sendRequest(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.webhookToken ? { Authorization: `Bearer ${config.webhookToken}` } : {}),
        },
        body: JSON.stringify({
          to: email,
          subject: purpose === "verify" ? "Verify your Futsal email" : "Reset your Futsal credentials",
          message: `Your Futsal ${purpose === "verify" ? "email verification" : "password recovery"} code is ${code}. It expires in 10 minutes.`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Email delivery provider failed.");
    };
  }

  return undefined;
}
