import { describe, expect, it } from "vitest";
import { createEmailCodeSender } from "../src/modules/auth/email-delivery.js";

function fakeFetch(responseStatus = 200) {
  const calls: Array<{ url: string; options: RequestInit | undefined }> = [];
  const send: typeof fetch = async (input, options) => {
    calls.push({ url: String(input), options });
    return new Response(JSON.stringify({id:"test-provider-id"}), { status: responseStatus });
  };
  return { send, calls };
}

describe("Futsal Resend email delivery", () => {
  it("sends verification codes directly to the Resend HTTPS API", async () => {
    const { send, calls } = fakeFetch();
    const deliver = createEmailCodeSender({
      resendApiKey: "re_test-secret",
      emailFrom: "Futsal <verify@futsal.example>",
    }, send);
    expect(deliver).toBeDefined();

    await deliver!("player@example.com", "001234", "verify");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect(calls[0]!.options?.method).toBe("POST");
    expect(calls[0]!.options?.headers).toEqual({
      Authorization: "Bearer re_test-secret",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(calls[0]!.options?.body))).toEqual({
      from: "Futsal <verify@futsal.example>",
      to: ["player@example.com"],
      subject: "Verify your Futsal email",
      text: expect.stringContaining("001234"),
    });
    expect(calls[0]!.options?.signal).toBeTruthy();
    expect(JSON.stringify(JSON.parse(String(calls[0]!.options?.body)))).not.toContain("re_test-secret");
  });

  it("sends password-reset codes with a recovery subject and plaintext body", async () => {
    const { send, calls } = fakeFetch(201);
    const deliver = createEmailCodeSender({
      resendApiKey: "re_test-secret",
      emailFrom: "security@futsal.example",
    }, send);
    await deliver!("player@example.com", "987654", "reset");
    const body = JSON.parse(String(calls[0]!.options?.body));
    expect(body.subject).toBe("Reset your Futsal credentials");
    expect(body.text).toContain("987654");
    expect(body.text).toContain("10 minutes");
    expect(body.html).toBeUndefined();
  });

  it("reports a safe delivery failure when Resend rejects the request", async () => {
    const { send } = fakeFetch(403);
    const deliver = createEmailCodeSender({
      resendApiKey: "re_test-secret",
      emailFrom: "security@futsal.example",
    }, send);
    await expect(deliver!("player@example.com", "123456", "verify"))
      .rejects.toThrow("Email delivery provider failed.");
  });

  it("prefers Resend over a legacy webhook, and retains the legacy dispatcher", async () => {
    const { send, calls } = fakeFetch();
    const deliver = createEmailCodeSender({
      resendApiKey: "re_test-secret",
      emailFrom: "security@futsal.example",
      webhookUrl: "https://old-mailer.example/send",
    }, send);
    await deliver!("player@example.com", "123456", "verify");
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");

    const webhook = createEmailCodeSender({
      webhookUrl: "https://old-mailer.example/send",
      webhookToken: "legacy-secret",
    }, send);
    await webhook!("player@example.com", "123456", "reset");
    expect(calls[1]!.url).toBe("https://old-mailer.example/send");
    expect(calls[1]!.options?.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer legacy-secret",
    });
    expect(JSON.parse(String(calls[1]!.options?.body))).toEqual({
      to: "player@example.com",
      subject: "Reset your Futsal credentials",
      message: expect.stringContaining("123456"),
    });
  });

  it("does not enable email delivery without provider credentials", () => {
    expect(createEmailCodeSender({})).toBeUndefined();
    expect(() => createEmailCodeSender({ resendApiKey: "re_only" }))
      .toThrow("Resend sender (EMAIL_FROM) is not configured.");
  });
});

it("rejects malformed accepted responses and reports only privacy-safe delivery metadata",async()=>{
  const events:unknown[]=[];
  const sender=createEmailCodeSender({resendApiKey:"re_private",emailFrom:"test@example.com",onDeliveryEvent:event=>events.push(event)},
    async()=>new Response("{}",{status:200}));
  await expect(sender!("user@example.com","123456","verify")).rejects.toThrow("Email delivery provider failed.");
  expect(events).toEqual([{provider:"resend",purpose:"verify",outcome:"invalid_response",httpStatus:200}]);
  expect(JSON.stringify(events)).not.toMatch(/123456|user@example|re_private/);
});
