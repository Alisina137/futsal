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

export type EmailDeliveryEvent = {provider:"resend"|"webhook";purpose:EmailPurpose;outcome:"accepted"|"rejected"|"transport_failed"|"invalid_response";httpStatus?:number};
export type EmailSenderConfig = {
  onDeliveryEvent?: ((event:EmailDeliveryEvent)=>void) | undefined;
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
  const report = (event:EmailDeliveryEvent) => {
    try { config.onDeliveryEvent?.(event); } catch { /* Diagnostics cannot break authentication. */ }
  };
  async function sendSafely(provider:"resend"|"webhook",purpose:EmailPurpose,url:string,init:RequestInit) {
    let response:Response;
    try { response=await sendRequest(url,init); }
    catch { report({provider,purpose,outcome:"transport_failed"});throw new Error("Email delivery provider failed."); }
    if(!response.ok){
      report({provider,purpose,outcome:"rejected",httpStatus:response.status});
      throw new Error("Email delivery provider failed.");
    }
    if(provider==="resend"){
      const payload=await response.json().catch(()=>null) as {id?:unknown}|null;
      if(typeof payload?.id!=="string" || !payload.id.trim()){
        report({provider,purpose,outcome:"invalid_response",httpStatus:response.status});
        throw new Error("Email delivery provider failed.");
      }
    }
    report({provider,purpose,outcome:"accepted",httpStatus:response.status});
  }

  if (resendApiKey) {
    if (!sender) throw new Error("Resend sender (EMAIL_FROM) is not configured.");

    return async (email, code, purpose) => {
      const subject = purpose === "verify" ? "Verify your Futsal email" : "Reset your Futsal credentials";
      const text = `Your Futsal ${purpose === "verify" ? "email verification" : "password recovery"} code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`;

      await sendSafely("resend",purpose,"https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: sender, to: [email], subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
    };
  }

  if (webhookUrl) {
    return async (email, code, purpose) => {
      await sendSafely("webhook",purpose,webhookUrl, {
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
    };
  }

  return undefined;
}
