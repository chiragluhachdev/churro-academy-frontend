import { handleRazorpayWebhook } from "@/server/webhooks/razorpay";

/** Razorpay Dashboard → Settings → Webhooks points here: https://<your domain>/api/webhooks/razorpay */
export async function POST(request: Request) {
  const rawBody = Buffer.from(await request.arrayBuffer());
  const status = await handleRazorpayWebhook(rawBody, request.headers.get("x-razorpay-signature"));
  return status === 200 ? Response.json({ ok: true }) : new Response(null, { status });
}
