"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  getPostPayCopy,
  readSavedPostPayReturnUrl,
} from "@/components/payment/post-pay-guide";
import { trackEvent } from "@/lib/analytics";

interface PaymentSuccessProps {
  orderNo: string;
  productName?: string;
  amount?: number;
  currency?: string;
  credits?: number;
  locale?: string;
}

/**
 * 支付成功提示组件
 * 显示支付成功信息，优先引导用户返回刚才的计算器查看解锁结果，同时保留查看订单入口
 */
export default function PaymentSuccess({
  orderNo,
  productName,
  amount,
  currency = "USD",
  credits,
  locale = "en",
}: PaymentSuccessProps) {
  const t = useTranslations();
  const router = useRouter();
  const [returnUrl, setReturnUrl] = useState<string | null>(null);

  useEffect(() => {
    setReturnUrl(readSavedPostPayReturnUrl());
  }, []);

  useEffect(() => {
    if (!orderNo) return;
    try {
      const dedupeKey = `pvuv_pay_success_${orderNo}`;
      if (window.sessionStorage.getItem(dedupeKey)) return;
      window.sessionStorage.setItem(dedupeKey, "1");
      trackEvent("payment_success_viewed", {
        plan_name: productName || "Paid Plan",
        price: amount ? Number((amount / 100).toFixed(2)) : undefined,
        credits: credits || undefined,
      });
    } catch {
      // ignore storage errors
    }
  }, [orderNo, productName, amount, credits]);

  const copy = getPostPayCopy(locale);
  const localePrefix = locale && locale !== "en" ? `/${locale}` : "";
  const defaultGeneratorHref = `${localePrefix}/#generator`;
  const targetReturnHref =
    !returnUrl ||
    returnUrl === "/" ||
    returnUrl === `/${locale}` ||
    returnUrl === `/${locale}/`
      ? defaultGeneratorHref
      : returnUrl;

  const handleReturnToChart = () => {
    window.location.href = targetReturnHref;
  };

  const handleGoToOrders = () => {
    const ordersHref = `${localePrefix}/my-orders`;
    router.push(ordersHref);
  };

  const formatAmount = (amount: number, currency: string) => {
    const symbol = currency.toUpperCase() === "CNY" ? "¥" : "$";
    return `${symbol} ${(amount / 100).toFixed(2)}`;
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background to-muted p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="text-center space-y-4 pb-6">
          <div className="mx-auto w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/20 flex items-center justify-center">
            <CheckCircle2 className="w-10 h-10 text-green-600 dark:text-green-400" />
          </div>
          <CardTitle className="text-2xl font-bold">
            {t("payment.success.title") || "Payment Successful!"}
          </CardTitle>
          <CardDescription className="text-base">
            {t("payment.success.description") || "Your payment has been processed successfully"}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* 订单信息 */}
          <div className="space-y-3 bg-muted/50 rounded-lg p-4">
            {orderNo && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {t("my_orders.table.order_no") || "Order No"}:
                </span>
                <span className="text-sm font-mono font-medium">{orderNo}</span>
              </div>
            )}
            {productName && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {t("my_orders.table.product_name") || "Product Name"}:
                </span>
                <span className="text-sm font-medium">{productName}</span>
              </div>
            )}
            {amount && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {t("my_orders.table.amount") || "Amount"}:
                </span>
                <span className="text-sm font-medium">{formatAmount(amount, currency)}</span>
              </div>
            )}
            {credits && credits > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {t("my_credits.title") || "Credits"}:
                </span>
                <span className="text-sm font-medium text-green-600 dark:text-green-400">
                  +{credits}
                </span>
              </div>
            )}
          </div>

          {/* 提示信息 */}
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-1.5">
            <p className="text-sm font-medium text-blue-900 dark:text-blue-100 text-center">
              {t("payment.success.credits_added") || "Credits have been added to your account"}
            </p>
            <p className="text-xs text-blue-800/80 dark:text-blue-200/80 text-center leading-relaxed">
              {copy.description}
            </p>
          </div>

          {/* 兜底联系入口 */}
          <div className="text-center">
            <p className="text-xs text-muted-foreground">
              Credits not arrived after 5 minutes?{" "}
              <a
                href={`mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@astrocarto.org"}?subject=Payment%20Issue%20-%20Order%20${orderNo}&body=Hi%2C%20I%20completed%20payment%20but%20my%20credits%20have%20not%20arrived.%20Order%20No%3A%20${orderNo}`}
                className="text-primary underline underline-offset-2 hover:opacity-80 transition-opacity"
              >
                Contact support
              </a>
            </p>
          </div>

          {/* 操作按钮：主按钮返回计算器看结果，次按钮看订单 */}
          <div className="space-y-2.5">
            <Button
              onClick={handleReturnToChart}
              className="w-full"
              size="lg"
            >
              <Sparkles className="mr-2 w-4 h-4" />
              {returnUrl ? copy.returnToChart : copy.openMap}
              <ArrowRight className="ml-2 w-4 h-4" />
            </Button>

            <Button
              onClick={handleGoToOrders}
              variant="outline"
              className="w-full"
              size="default"
            >
              {t("payment.success.view_orders") || "View My Orders"}
            </Button>
          </div>

          {/* 快捷直达各计算器 */}
          <div className="border-t border-border pt-4">
            <p className="mb-2 text-center text-xs text-muted-foreground">
              {copy.quickLinksLabel}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
              <a
                href={defaultGeneratorHref}
                className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {copy.map}
              </a>
              <a
                href={`${localePrefix}/rising-sign-calculator`}
                className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {copy.rising}
              </a>
              <a
                href={`${localePrefix}/chart/natal-chart`}
                className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {copy.natal}
              </a>
              <a
                href={`${localePrefix}/synastry-chart-calculator`}
                className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {copy.synastry}
              </a>
              <a
                href={`${localePrefix}/ai-chat-history`}
                className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                {copy.chatHistory}
              </a>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

