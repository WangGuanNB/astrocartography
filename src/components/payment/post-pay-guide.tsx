"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export const POST_PAY_RETURN_KEY = "astrocarto_post_pay_return";
export const HOME_INLINE_SNAPSHOT_KEY = "astrocarto_home_inline_snapshot_v1";
const POST_PAY_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const EXCLUDED_RETURN_SEGMENTS = [
  "/pricing",
  "/my-orders",
  "/my-credits",
  "/pay-success",
  "/auth/",
];

export function isBareHomePath(path: string | null | undefined): boolean {
  if (!path || typeof path !== "string") return false;
  const withoutHash = path.split("#")[0] || "/";
  if (withoutHash === "/") return true;
  return /^\/[a-z]{2}(?:-[A-Z]{2})?\/?$/.test(withoutHash);
}

export function isValidInternalCalculatorPath(path: string | null | undefined): path is string {
  if (!path || typeof path !== "string") return false;
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  return !EXCLUDED_RETURN_SEGMENTS.some((seg) => path.includes(seg));
}

function appendOpenChatParam(chartPath: string): string {
  if (!chartPath.includes("/chart?")) return chartPath;
  if (chartPath.includes("openChat=")) return chartPath;
  return `${chartPath}&openChat=1`;
}

function readSavedHomeChartPath(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(HOME_INLINE_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      inlineChartPath?: string;
      ts?: number;
    };
    if (
      parsed?.inlineChartPath &&
      typeof parsed.ts === "number" &&
      Date.now() - parsed.ts <= SNAPSHOT_TTL_MS &&
      isValidInternalCalculatorPath(parsed.inlineChartPath)
    ) {
      return appendOpenChatParam(parsed.inlineChartPath);
    }
    return null;
  } catch {
    return null;
  }
}

export function readSavedPostPayReturnUrl(): string | null {
  try {
    if (typeof window === "undefined") return null;
    let candidate: string | null = null;
    const rawLocal = window.localStorage.getItem(POST_PAY_RETURN_KEY);
    if (rawLocal) {
      try {
        const parsed = JSON.parse(rawLocal) as { url?: string; ts?: number };
        if (
          parsed?.url &&
          typeof parsed.ts === "number" &&
          Date.now() - parsed.ts <= POST_PAY_TTL_MS &&
          isValidInternalCalculatorPath(parsed.url)
        ) {
          candidate = parsed.url;
        }
      } catch {
        if (isValidInternalCalculatorPath(rawLocal)) {
          candidate = rawLocal;
        }
      }
    }
    if (!candidate) {
      const savedSession = window.sessionStorage.getItem(POST_PAY_RETURN_KEY);
      if (isValidInternalCalculatorPath(savedSession)) {
        candidate = savedSession;
      }
    }

    // Never treat a bare homepage ("/") without chart data as a "saved chart":
    // upgrade to the saved inline map's /chart?... URL if present, otherwise null.
    if (!candidate || isBareHomePath(candidate)) {
      return readSavedHomeChartPath();
    }
    return candidate;
  } catch {
    return null;
  }
}

function writeReturnPath(path: string): void {
  const payload = JSON.stringify({ url: path, ts: Date.now() });
  try {
    window.localStorage.setItem(POST_PAY_RETURN_KEY, payload);
  } catch {
    // fallback to sessionStorage if localStorage is restricted
  }
  try {
    window.sessionStorage.setItem(POST_PAY_RETURN_KEY, path);
  } catch {
    // ignore storage errors so checkout never fails
  }
}

export function saveExplicitPostPayReturnUrl(path: string): void {
  try {
    if (typeof window === "undefined") return;
    if (isValidInternalCalculatorPath(path) && !isBareHomePath(path)) {
      writeReturnPath(path);
    }
  } catch {
    // Ignore storage errors
  }
}

export function savePostPayReturnUrl(): void {
  try {
    if (typeof window === "undefined") return;
    const current = `${window.location.pathname}${window.location.search || ""}`;
    if (isValidInternalCalculatorPath(current) && !isBareHomePath(current)) {
      writeReturnPath(current);
      return;
    }
    // If on "/" (homepage inline map) or "/pricing", keep any already-saved
    // specific chart/calculator URL (e.g. /chart?birthDate=...&openChat=1)
    const existingChartReturn = readSavedPostPayReturnUrl();
    if (existingChartReturn) {
      writeReturnPath(existingChartReturn);
      return;
    }
    if (document.referrer) {
      const refUrl = new URL(document.referrer);
      if (refUrl.origin === window.location.origin) {
        const refPath = `${refUrl.pathname}${refUrl.search || ""}`;
        if (isValidInternalCalculatorPath(refPath) && !isBareHomePath(refPath)) {
          writeReturnPath(refPath);
        }
      }
    }
  } catch {
    // Ignore storage errors (e.g. strict private browsing) so checkout never fails
  }
}

type GuideCopy = {
  title: string;
  description: string;
  returnToChart: string;
  openMap: string;
  quickLinksLabel: string;
  map: string;
  rising: string;
  natal: string;
  synastry: string;
  chatHistory: string;
};

const COPY: Record<string, GuideCopy> = {
  en: {
    title: "Your credits are active — ready to view your full reading",
    description:
      "Credits are used directly inside our map and calculators. Return to the tool you were using, enter your birth details, and click \"Unlock Deep Report\" or run AI city analysis to see your results on screen.",
    returnToChart: "Return to Your Chart & View Results",
    openMap: "Open Astrocartography Map",
    quickLinksLabel: "Or jump directly to:",
    map: "Astrocartography Map",
    rising: "Rising Sign Report",
    natal: "Natal Chart Report",
    synastry: "Synastry Report",
    chatHistory: "Saved AI Chats",
  },
  zh: {
    title: "积分已生效 — 现在即可查看完整星盘与地图解读",
    description:
      "积分直接在星图或计算器页面内使用。请返回您刚才使用的工具页，输入出生信息并点击「解锁深度报告」或「AI 城市解读」，结果会立即在页面中展示。",
    returnToChart: "返回刚才的星盘继续查看结果",
    openMap: "打开占星地图",
    quickLinksLabel: "或直接前往：",
    map: "占星地图",
    rising: "上升星座深度报告",
    natal: "本命盘深度报告",
    synastry: "合盘关系报告",
    chatHistory: "AI 解读历史记录",
  },
  es: {
    title: "Tus créditos están activos — ya puedes ver tu lectura completa",
    description:
      "Los créditos se usan directamente dentro del mapa y las calculadoras. Vuelve a la herramienta que estabas usando, introduce tus datos de nacimiento y pulsa «Unlock Deep Report» o el análisis con IA para ver tus resultados en pantalla.",
    returnToChart: "Volver a tu carta y ver resultados",
    openMap: "Abrir mapa de astrocartografía",
    quickLinksLabel: "O ir directamente a:",
    map: "Mapa Astrocartográfico",
    rising: "Informe de Ascendente",
    natal: "Informe de Carta Natal",
    synastry: "Informe de Sinastría",
    chatHistory: "Historial de Chat IA",
  },
  pt: {
    title: "Seus créditos estão ativos — veja sua leitura completa",
    description:
      "Os créditos são usados diretamente no mapa e nas calculadoras. Volte para a ferramenta que estava usando, insira seus dados de nascimento e clique para desbloquear o relatório profundo ou a análise com IA.",
    returnToChart: "Voltar ao seu mapa e ver resultados",
    openMap: "Abrir mapa de astrocartografia",
    quickLinksLabel: "Ou acesse diretamente:",
    map: "Mapa de Astrocartografia",
    rising: "Relatório de Ascendente",
    natal: "Relatório de Mapa Astral",
    synastry: "Relatório de Sinastria",
    chatHistory: "Histórico de Chat IA",
  },
  it: {
    title: "I tuoi crediti sono attivi — visualizza la tua lettura completa",
    description:
      "I crediti si usano direttamente nella mappa e nei calcolatori. Torna allo strumento che stavi usando, inserisci i dati di nascita e clicca per sbloccare il report approfondito o l'analisi AI.",
    returnToChart: "Torna alla tua carta e vedi i risultati",
    openMap: "Apri mappa di astrocartografia",
    quickLinksLabel: "Oppure vai direttamente a:",
    map: "Mappa Astrocartografica",
    rising: "Report Ascendente",
    natal: "Report Tema Natale",
    synastry: "Report Sinastria",
    chatHistory: "Cronologia Chat AI",
  },
  de: {
    title: "Ihre Credits sind aktiv — vollständige Deutung jetzt ansehen",
    description:
      "Credits werden direkt in der Karte und den Rechnern eingelöst. Kehren Sie zu Ihrem Rechner zurück, geben Sie Ihre Geburtsdaten ein und klicken Sie auf den Tiefenbericht oder die KI-Analyse, um Ihre Ergebnisse sofort zu sehen.",
    returnToChart: "Zurück zu Ihrem Horoskop & Ergebnissen",
    openMap: "Astrokartografie-Karte öffnen",
    quickLinksLabel: "Oder direkt öffnen:",
    map: "Astrokartografie-Karte",
    rising: "Aszendent-Bericht",
    natal: "Geburtshoroskop-Bericht",
    synastry: "Synastrie-Bericht",
    chatHistory: "Gespeicherte KI-Chats",
  },
};

export function getPostPayCopy(locale?: string): GuideCopy {
  const key = (locale || "en").toLowerCase().split("-")[0];
  return COPY[key] || COPY.en;
}

export default function PostPayGuide({
  locale = "en",
  hasPaidOrders,
}: {
  locale?: string;
  hasPaidOrders: boolean;
}) {
  const [returnUrl, setReturnUrl] = useState<string | null>(null);

  useEffect(() => {
    setReturnUrl(readSavedPostPayReturnUrl());
  }, []);

  if (!hasPaidOrders) {
    return null;
  }

  const copy = getPostPayCopy(locale);
  const localePrefix = locale && locale !== "en" ? `/${locale}` : "";
  const defaultHomeHref = `${localePrefix}/#generator`;
  const targetReturnHref =
    !returnUrl ||
    returnUrl === "/" ||
    returnUrl === `/${locale}` ||
    returnUrl === `/${locale}/`
      ? defaultHomeHref
      : returnUrl;

  return (
    <div className="mb-6 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-emerald-400">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <h4 className="text-base font-semibold text-foreground">
              {copy.title}
            </h4>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {copy.description}
          </p>
        </div>

        <div className="shrink-0">
          {returnUrl ? (
            <Button asChild size="default" className="w-full md:w-auto">
              <a href={targetReturnHref}>
                <Sparkles className="mr-1.5 h-4 w-4" />
                {copy.returnToChart}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </a>
            </Button>
          ) : (
            <Button asChild size="default" className="w-full md:w-auto">
              <a href={defaultHomeHref}>
                <Sparkles className="mr-1.5 h-4 w-4" />
                {copy.openMap}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </a>
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-emerald-500/20 pt-3 text-xs">
        <span className="text-muted-foreground">{copy.quickLinksLabel}</span>
        <Link
          href={"/" as any}
          className="rounded-md border border-border bg-background/60 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          {copy.map}
        </Link>
        <Link
          href={"/rising-sign-calculator" as any}
          className="rounded-md border border-border bg-background/60 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          {copy.rising}
        </Link>
        <Link
          href={"/chart/natal-chart" as any}
          className="rounded-md border border-border bg-background/60 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          {copy.natal}
        </Link>
        <Link
          href={"/synastry-chart-calculator" as any}
          className="rounded-md border border-border bg-background/60 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          {copy.synastry}
        </Link>
        <Link
          href={"/ai-chat-history" as any}
          className="rounded-md border border-border bg-background/60 px-2.5 py-1 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          {copy.chatHistory}
        </Link>
      </div>
    </div>
  );
}
