import { randomBytes } from "node:crypto";

/** How long the pretend customer takes to "enter their PIN". Long enough to see the waiting screen, short enough not to bore. */
const APPROVAL_DELAY_MS = 4_000;

/**
 * Demo stand-in for Safaricom: accepts the prompt, then approves it a few seconds later through the same callback
 * code the real system uses. Nothing leaves this server.
 */
export function simulateStkPush(phone: string, amount: number) {
  const checkoutRequestId = `demo_${randomBytes(12).toString("hex")}`;
  const timer = setTimeout(() => void approve(checkoutRequestId, phone, amount), APPROVAL_DELAY_MS);
  timer.unref();
  return { success: true as const, checkoutRequestId };
}

async function approve(checkoutRequestId: string, phone: string, amount: number) {
  try {
    // Loaded late: the callback service itself depends on the M-Pesa integration that calls us.
    const { handleStkCallback } = await import("../features/public-booking/mpesa-callback.service.js");
    await handleStkCallback({
      Body: {
        stkCallback: {
          MerchantRequestID: "demo",
          CheckoutRequestID: checkoutRequestId,
          ResultCode: 0,
          ResultDesc: "Demo payment approved",
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: amount },
              { Name: "MpesaReceiptNumber", Value: `DM${randomBytes(4).toString("hex").toUpperCase()}` },
              { Name: "TransactionDate", Value: Number(new Date(Date.now() + 3 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 14)) },
              { Name: "PhoneNumber", Value: phone },
            ],
          },
        },
      },
    });
  } catch (error) {
    console.error("[demo] simulated payment failed", error);
  }
}
