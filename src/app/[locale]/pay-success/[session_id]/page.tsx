import { redirect } from "@/i18n/navigation";
import { getStripeClient } from "@/lib/stripe";
import { findOrderByOrderNo } from "@/models/order";
import { handleStripeCheckoutSession } from "@/services/stripe-subscription";
import PaymentSuccess from "@/components/payment/payment-success";

export default async function ({
  params,
}: {
  params: Promise<{ locale: string; session_id: string }>;
}) {
  let redirectLocale = "en";
  let orderNo = "";
  let productName: string | undefined;
  let amount: number | undefined;
  let currency = "USD";
  let credits: number | undefined;

  try {
    const { locale, session_id } = await params;
    if (locale) {
      redirectLocale = locale;
    }

    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.retrieve(session_id);

    await handleStripeCheckoutSession(session);

    orderNo = session.metadata?.order_no || "";
    const parsedCredits = session.metadata?.credits
      ? Number(session.metadata.credits)
      : undefined;

    productName = session.metadata?.product_name || undefined;
    amount = session.amount_total ?? undefined;
    currency = (session.currency || "USD").toUpperCase();
    credits =
      parsedCredits && !Number.isNaN(parsedCredits) ? parsedCredits : undefined;

    if (orderNo) {
      const order = await findOrderByOrderNo(orderNo).catch(() => undefined);
      if (order) {
        productName = order.product_name || productName;
        amount = order.amount ?? amount;
        currency = (order.currency || currency || "USD").toUpperCase();
        credits = order.credits ?? credits;
      }
    }
  } catch (e) {
    redirect({
      href: process.env.NEXT_PUBLIC_PAY_FAIL_URL || "/",
      locale: redirectLocale,
    });
  }

  return (
    <PaymentSuccess
      orderNo={orderNo}
      productName={productName}
      amount={amount}
      currency={currency}
      credits={credits}
      locale={redirectLocale}
    />
  );
}
