"use client";

import {
  CalendarRange,
  Check,
  Loader,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PricingItem, Pricing as PricingType } from "@/types/blocks/pricing";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useEffect, useId, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Icon from "@/components/icon";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useAppContext } from "@/contexts/app";
import { usePayment } from "@/hooks/usePayment";
import { authEvents, paymentEvents } from "@/lib/analytics";
import { usePricingItemTracking } from "./pricing-item-card";
import { PaymentMethodSelector } from "@/components/payment/PaymentMethodSelector";

function PricingPlanCard({
  item,
  isLoading,
  productId,
  onCheckout,
  onSwitchGroup,
  showSubscriptionLink,
  isPreferred,
  isInModal = false,
}: {
  item: PricingItem;
  isLoading: boolean;
  productId: string | null;
  onCheckout: (item: PricingItem) => void;
  onSwitchGroup?: (groupName: string) => void;
  showSubscriptionLink?: boolean;
  isPreferred?: boolean;
  isInModal?: boolean;
}) {
  usePricingItemTracking(item);
  const isSubscriptionPlan = item.group === "subscription";
  // One-time: only `is_featured` drives the strong stroke so Recommended stays unique.
  // Subscription / preferredProductId can still highlight Plus cards.
  const isHighlighted = isSubscriptionPlan
    ? Boolean(item.is_featured || isPreferred)
    : Boolean(item.is_featured);
  const estimatedReadings =
    !isSubscriptionPlan && item.credits && item.credits >= 10
      ? Math.floor(item.credits / 10)
      : null;

  return (
    <div
      data-product-id={item.product_id}
      data-preferred-plan={isPreferred ? "true" : undefined}
      className={`relative h-full overflow-hidden rounded-xl ${
        isInModal ? "p-3.5 md:p-5" : "p-4 md:p-5"
      } transition-all ${
        isSubscriptionPlan
          ? isHighlighted
            ? "border border-violet-400/60 bg-gradient-to-b from-violet-500/[0.14] via-card to-card text-card-foreground shadow-[0_20px_60px_-32px_rgba(168,85,247,0.8)] ring-1 ring-violet-400/20"
            : "border border-violet-400/25 bg-gradient-to-b from-violet-500/[0.06] via-card to-card text-card-foreground"
          : isHighlighted
            ? "border-2 border-primary bg-card text-card-foreground shadow-[0_0_0_1px_hsl(var(--primary)/0.25)]"
            : "border border-border/50 bg-card/80 text-card-foreground"
      }`}
    >
      {isSubscriptionPlan && isHighlighted ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-300 via-fuchsia-400 to-violet-500" />
      ) : null}
      <div className={`flex h-full flex-col justify-between ${isInModal ? "gap-2.5 md:gap-4" : "gap-3 md:gap-4"}`}>
        <div>
          {item.eyebrow && (
            <p className={`${isInModal ? "hidden md:block " : ""}mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-violet-500 dark:text-violet-300`}>
              {item.eyebrow}
            </p>
          )}
          <div className={`flex items-center gap-2 ${isInModal ? "mb-1.5 md:mb-3" : "mb-2 md:mb-3"}`}>
            {item.title && (
              <h3 className={`${isInModal ? "text-base md:text-xl" : "text-lg md:text-xl"} font-semibold`}>{item.title}</h3>
            )}
            <div className="flex-1"></div>
            {item.label && (
              <Badge
                variant="outline"
                className={
                  isSubscriptionPlan
                    ? "border-violet-400/50 bg-violet-500/15 px-1.5 text-violet-700 dark:text-violet-200 text-xs"
                    : "border-primary bg-primary px-1.5 text-primary-foreground text-[11px] md:text-xs"
                }
              >
                {item.label}
              </Badge>
            )}
          </div>
          <div className={`flex items-baseline gap-2 ${isInModal ? "mb-1.5 md:mb-3" : "mb-2 md:mb-3"}`}>
            {item.original_price && (
              <span className={`${isInModal ? "text-base md:text-xl" : "text-lg md:text-xl"} text-muted-foreground font-semibold line-through`}>
                {item.original_price}
              </span>
            )}
            {item.price && (
              <span className={`${isInModal ? "text-2xl md:text-5xl" : "text-3xl md:text-5xl"} font-semibold`}>
                {item.price}
              </span>
            )}
            {item.unit && (
              <span className="block text-sm md:text-base font-semibold">
                {item.unit}
              </span>
            )}
            {isInModal && estimatedReadings && (
              <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary md:hidden">
                ~{estimatedReadings} AI readings
              </span>
            )}
          </div>
          {item.price_summary && (
            <p className="text-xs md:text-sm text-muted-foreground mb-2 md:mb-3">
              {item.price_summary}
            </p>
          )}
          {item.description && (
            <p className={`${isInModal ? "hidden md:block " : ""}text-sm md:text-base text-muted-foreground mb-2 md:mb-0`}>
              {item.description}
            </p>
          )}
          {item.features_title && (
            <p className={`${isInModal ? "hidden md:block " : ""}mb-2 md:mb-2 mt-3 md:mt-4 font-semibold text-sm md:text-base`}>
              {item.features_title}
            </p>
          )}
          {item.features && (
            <ul className={`flex flex-col ${isInModal ? "gap-1 md:gap-2" : "gap-1.5 md:gap-2"}`}>
              {item.features.map((feature, fi) => (
                <li
                  className={`${isInModal && fi >= 3 ? "hidden md:flex " : "flex "}gap-2 text-[12px] leading-snug md:text-base`}
                  key={`feature-${fi}`}
                >
                  <Check
                    className={`mt-0.5 md:mt-1 size-3 md:size-4 shrink-0 ${
                      isSubscriptionPlan
                        ? "text-emerald-500"
                        : "text-current"
                    }`}
                  />
                  <span className="min-w-0 break-words">{feature}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-1.5 md:gap-2">
          {item.button && item.amount > 0 && (
            <Button
              className={`w-full flex items-center justify-center gap-2 font-semibold text-sm md:text-base h-10 md:h-11 ${
                isSubscriptionPlan
                  ? "border-0 bg-gradient-to-r from-amber-300 via-fuchsia-400 to-violet-600 text-slate-950 shadow-md hover:brightness-105"
                  : ""
              }`}
              disabled={isLoading}
              onClick={() => {
                if (isLoading) return;
                paymentEvents.buyButtonClicked(
                  item.title || "Unknown Plan",
                  item.amount / 100,
                  item.product_id
                );
                onCheckout(item);
              }}
            >
              {(!isLoading || (isLoading && productId !== item.product_id)) && (
                <p>{item.button.title}</p>
              )}
              {isLoading && productId === item.product_id && (
                <p>{item.button.title}</p>
              )}
              {isLoading && productId === item.product_id && (
                <Loader className="mr-2 h-4 w-4 animate-spin" />
              )}
              {item.button.icon && (
                <Icon name={item.button.icon} className="size-4" />
              )}
            </Button>
          )}
          {item.tip && (
            <p className={`${isInModal ? "hidden md:block " : ""}text-muted-foreground text-xs md:text-sm mt-1 md:mt-2`}>
              {item.tip}
            </p>
          )}
          {item.billing_note && (
            <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
              <span>{item.billing_note}</span>
            </p>
          )}
          {showSubscriptionLink &&
            item.switch_group &&
            item.switch_group_label &&
            onSwitchGroup && (
              <button
                type="button"
                className="text-left text-xs text-primary/75 hover:text-primary transition-colors mt-0.5"
                onClick={() => onSwitchGroup(item.switch_group!)}
              >
                {item.switch_group_label}
              </button>
            )}
        </div>
      </div>
    </div>
  );
}

export default function Pricing({
  pricing,
  isInModal = false,
  preferredProductId,
}: {
  pricing: PricingType;
  isInModal?: boolean;
  preferredProductId?: string;
}) {
  const { user, setShowSignModal } = useAppContext();

  const {
    handleCheckout: handlePaymentCheckout,
    handlePaymentMethodSelect,
    isLoading,
    productId,
    showPaymentSelector,
    setShowPaymentSelector,
  } = usePayment();

  const tabsId = useId();
  const isSubscriptionEnabled =
    process.env.NEXT_PUBLIC_SUBSCRIPTION_ENABLED === "true";

  const availableGroups = useMemo(
    () =>
      (pricing.groups || []).filter(
        (g) => isSubscriptionEnabled || g.name !== "subscription"
      ),
    [pricing.groups, isSubscriptionEnabled]
  );

  const groupNamesKey =
    availableGroups.map((g) => g.name).filter(Boolean).join("|") ?? "";

  const [group, setGroup] = useState(() => {
    const preferredGroup = pricing.items?.find(
      (item) => item.product_id === preferredProductId
    )?.group;
    if (
      preferredGroup &&
      (isSubscriptionEnabled || preferredGroup !== "subscription")
    ) {
      return preferredGroup;
    }
    return (
      availableGroups[0]?.name ??
      pricing.items?.find(
        (item) => isSubscriptionEnabled || item.group !== "subscription"
      )?.group ??
      ""
    );
  });

  // Only resync when available tabs change and current selection is invalid.
  // Do NOT reset to groups[0] on every new array reference — that blocks
  // switching to "subscription".
  useEffect(() => {
    const names = groupNamesKey.split("|").filter(Boolean);
    if (names.length && !names.includes(group)) {
      setGroup(names[0] ?? "");
    }
  }, [groupNamesKey, group]);

  // Apply preferred tab only when the preferred SKU changes — do not depend on
  // `group`, or clicking Subscription / One-Time gets immediately reset.
  useEffect(() => {
    if (!preferredProductId) return;
    const preferredGroup = pricing.items?.find(
      (item) => item.product_id === preferredProductId
    )?.group;
    if (
      preferredGroup &&
      (isSubscriptionEnabled || preferredGroup !== "subscription")
    ) {
      setGroup(preferredGroup);
    }
  }, [preferredProductId, pricing.items, isSubscriptionEnabled]);

  const activeGroup = availableGroups.find((g) => g.name === group);

  const sortedItems = useMemo(() => {
    if (!pricing.items) return [];
    return [...pricing.items].sort((a, b) => {
      if (preferredProductId) {
        if (a.product_id === preferredProductId && b.product_id !== preferredProductId)
          return -1;
        if (b.product_id === preferredProductId && a.product_id !== preferredProductId)
          return 1;
      }
      if (a.amount > 0 && b.amount === 0) return -1;
      if (a.amount === 0 && b.amount > 0) return 1;
      return 0;
    });
  }, [pricing.items, preferredProductId]);

  const visibleItems = useMemo(
    () =>
      sortedItems.filter((item) => {
        if (!isSubscriptionEnabled && item.group === "subscription") return false;
        if (item.group && item.group !== group) return false;
        // Paywall users already used the free trial; keep the free card off the modal.
        if (isInModal && (!item.amount || item.amount <= 0)) return false;
        return true;
      }),
    [sortedItems, group, isInModal, isSubscriptionEnabled]
  );

  const showSubscriptionLink = useMemo(
    () =>
      Boolean(
        isSubscriptionEnabled &&
          availableGroups.some((g) => g.name === "subscription") &&
          pricing.items?.some((i) => i.group === "subscription")
      ),
    [isSubscriptionEnabled, availableGroups, pricing.items]
  );

  // Mobile-first grid: 1 col on small screens, 2 cols on tablet, 3 cols on desktop
  // For 3+ items on mobile, we still show 1 column to avoid cramped cards.
  const gridColsClass =
    visibleItems.length >= 3
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
      : visibleItems.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-1";

  if (pricing.disabled) {
    return null;
  }

  const handleCheckout = async (item: PricingItem, cn_pay: boolean = false) => {
    try {
      // 检查用户登录状态
      if (!user) {
        authEvents.gateShown("pricing");
        setShowSignModal(true);
        return;
      }

      // 使用统一的支付处理函数（会自动显示支付方式选择器或直接支付）
      const result = await handlePaymentCheckout(item, cn_pay);

      if (result?.needAuth) {
        authEvents.gateShown("pricing");
        setShowSignModal(true);
        return;
      }

      if (result?.showingSelector) {
        // 正在显示支付方式选择器，等待用户选择
        return;
      }

      if (result && !result.success) {
        // 错误信息已经在 hook 中通过 toast 显示
        return;
      }
    } catch (e) {
      console.log("checkout failed: ", e);
      toast.error("checkout failed");
    }
  };

  return (
    <section
      id={pricing.name}
      className={isInModal ? "py-0" : "pb-6 pt-24 md:pb-8 md:pt-28"}
    >
      <div className={isInModal ? "w-full" : "container"}>
        {/* 🔥 在弹窗中不显示标题和描述（已在 DialogHeader 中显示） */}
        {!isInModal && (
          <div className="mx-auto mb-4 max-w-5xl text-center md:mb-6">
            <h2 className="mb-2 text-xl font-semibold leading-tight px-2 sm:text-2xl md:mb-3 md:text-4xl lg:text-5xl">
              {pricing.title}
            </h2>
            <p className="text-sm md:text-base text-muted-foreground px-2 lg:text-lg">
              {pricing.description}
            </p>
            {/* 免责声明 */}
            {pricing.disclaimer && (
              <p className="mt-3 md:mt-4 text-xs md:text-sm text-muted-foreground leading-relaxed px-2" dangerouslySetInnerHTML={{ __html: pricing.disclaimer }} />
            )}
          </div>
        )}
        <div className="w-full flex flex-col items-center gap-2">
          {availableGroups.length > 1 && (
            <div
              className={`flex h-10 md:h-12 items-center rounded-md bg-muted p-1 text-base md:text-lg ${
                isInModal ? "mb-2 md:mb-4" : "mb-4 md:mb-6"
              }`}
            >
              <RadioGroup
                value={group}
                className="h-full grid grid-cols-2"
                onValueChange={(value) => {
                  if (value) setGroup(value);
                }}
              >
                {availableGroups.map((item) => {
                  const name = item.name || "";
                  const radioId = `${tabsId}-${name}`;
                  const selected = group === name;
                  const isSubscriptionTab = name === "subscription";
                  return (
                    <div
                      key={name || radioId}
                      className={`h-full rounded-md transition-all ${
                        selected
                          ? "bg-white"
                          : isSubscriptionTab
                            ? "border border-primary/55 bg-primary/5"
                            : ""
                      }`}
                    >
                      <RadioGroupItem
                        value={name}
                        id={radioId}
                        className="peer sr-only"
                      />
                      <Label
                        htmlFor={radioId}
                        onClick={() => {
                          if (name) setGroup(name);
                        }}
                        className={`flex h-full cursor-pointer items-center justify-center gap-1 px-2.5 md:px-7 font-semibold text-sm md:text-base ${
                          selected
                            ? "text-primary"
                            : isSubscriptionTab
                              ? "text-foreground"
                              : "text-muted-foreground"
                        }`}
                      >
                        {item.title}
                        {item.label && (
                          <Badge
                            variant="outline"
                            className="border-primary bg-primary px-1 md:px-1.5 text-primary-foreground text-[10px] md:text-xs leading-none whitespace-nowrap"
                          >
                            {item.label}
                          </Badge>
                        )}
                      </Label>
                    </div>
                  );
                })}
              </RadioGroup>
            </div>
          )}
          {/* 弹窗内不展示 Plus 大说明卡（与套餐卡重复）；独立定价页保留 */}
          {group === "subscription" &&
          !isInModal &&
          (activeGroup?.headline || activeGroup?.description) ? (
            <div className="mb-2 w-full rounded-2xl border border-violet-400/25 bg-gradient-to-r from-violet-500/[0.10] via-fuchsia-500/[0.05] to-amber-400/[0.08] p-3 md:p-5">
              <div className="flex items-start gap-2 md:gap-3">
                <div className="rounded-lg md:rounded-xl bg-violet-500/15 p-2 text-violet-600 dark:text-violet-300">
                  <Sparkles className="size-4 md:size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-violet-500 dark:text-violet-300">
                    Plus
                  </p>
                  {activeGroup.headline && (
                    <h3 className="mt-0.5 text-base font-semibold md:mt-1 md:text-xl">
                      {activeGroup.headline}
                    </h3>
                  )}
                  {activeGroup.description && (
                    <p className="mt-0.5 max-w-3xl text-xs leading-snug text-muted-foreground md:mt-1 md:text-base md:leading-relaxed">
                      {activeGroup.description}
                    </p>
                  )}
                </div>
              </div>
              {activeGroup.highlights?.length ? (
                <div className="mt-2 flex gap-2 overflow-x-auto md:mt-4 md:grid md:grid-cols-3 md:overflow-visible [&>*]:shrink-0 md:[&>*]:shrink">
                  {activeGroup.highlights.map((highlight, index) => {
                    const HighlightIcon =
                      [MapPin, CalendarRange, Sparkles][index] ?? Check;
                    return (
                      <div
                        key={`${highlight}-${index}`}
                        className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/55 px-3 py-2 text-sm font-medium whitespace-nowrap md:whitespace-normal md:py-2.5"
                      >
                        <HighlightIcon className="size-4 shrink-0 text-violet-500" />
                        <span>{highlight}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : activeGroup?.description ? (
            <p
              className={`text-muted-foreground text-center max-w-xl mb-2 ${
                isInModal ? "hidden md:block text-sm" : "text-sm"
              }`}
            >
              {activeGroup.description}
            </p>
          ) : null}
          <div
            className={`w-full mt-0 grid items-stretch ${
              isInModal ? "gap-2.5 md:gap-4" : "gap-3 md:gap-4"
            } ${gridColsClass}`}
          >
            {visibleItems.map((item) => (
              <PricingPlanCard
                key={item.product_id}
                item={item}
                isLoading={isLoading}
                productId={productId}
                onCheckout={(plan) => handleCheckout(plan)}
                onSwitchGroup={setGroup}
                showSubscriptionLink={showSubscriptionLink}
                isPreferred={item.product_id === preferredProductId}
                isInModal={isInModal}
              />
            ))}
          </div>
        </div>
      </div>

      {/* 支付方式选择对话框 */}
      <PaymentMethodSelector
        open={showPaymentSelector}
        onOpenChange={setShowPaymentSelector}
        onSelect={handlePaymentMethodSelect}
      />
    </section>
  );
}
