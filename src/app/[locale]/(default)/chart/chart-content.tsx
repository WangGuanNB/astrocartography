'use client';

import { useEffect, useState, Suspense, useRef, useCallback, useMemo } from 'react';
import { useSearchParams, useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  GitCompareArrows,
  Search,
  Share2,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import AstroChat from '@/components/astro-chat';
import { useAppContext } from '@/contexts/app';
import SignModal from '@/components/sign/modal';
import {
  askAIEvents,
  paymentEvents,
  researchFunnelEvents,
} from '@/lib/analytics';
import { hasPendingAiQuestion } from '@/lib/pending-ai-question';
import { useIsMobile } from '@/hooks/use-mobile';
import type { AstrocartographyMapHandle } from '@/components/astrocartography-map';
import type { MapCity } from '@/components/astrocartography-map/city-tools';
import { toast } from 'sonner';
import {
  applyBrandingFooterToPngDataUrl,
  withShareAttributionParams,
} from '@/lib/export-branding';
import PricingModal from '@/components/pricing/pricing-modal';
import { Pricing as PricingType } from '@/types/blocks/pricing';
import type { UserEntitlements } from '@/types/user';
import type { ResearchProject } from '@/types/research-project';

// 动态导入地图组件（避免 SSR 问题）
const AstrocartographyMap = dynamic(
  () => import('@/components/astrocartography-map'),
  { ssr: false }
);

interface ChartData {
  birthDate: string;
  birthTime: string;
  birthLocation: string;
  timezone: string;
}

interface PlanetLine {
  planet: string;
  type: 'AS' | 'DS' | 'MC' | 'IC';
  coordinates: [number, number][];
  color: string;
}

const MOBILE_COMPARE_NEW_KEY = 'astrocartography-mobile-compare-seen';
const AUTO_POPUP_DISMISSED_KEY = 'astro-chat-auto-popup-dismissed';

function parseCheckCityFromSearchParams(searchParams: URLSearchParams) {
  const open = searchParams.get('openCheckCity') === '1';
  const location = searchParams.get('checkCityLocation');
  const lat = searchParams.get('checkCityLat');
  const lng = searchParams.get('checkCityLng');
  if (!location || !lat || !lng) {
    return { open: false as const, city: undefined as MapCity | undefined };
  }
  const latitude = parseFloat(lat);
  const longitude = parseFloat(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { open: false as const, city: undefined as MapCity | undefined };
  }
  const parts = location.split(',').map((part) => part.trim());
  const city: MapCity = {
    name: parts[0] || location,
    country: parts.slice(1).join(', '),
    lat: latitude,
    lng: longitude,
    displayName: location,
  };
  return { open, city };
}

export default function ChartContent() {
  const searchParams = useSearchParams();
  const params = useParams();
  const locale = (params?.locale as string) || 'en';
  const t = useTranslations('astrocartographyGenerator');
  const isMobile = useIsMobile();
  const { user, setShowSignModal } = useAppContext();
  const mapExportRef = useRef<AstrocartographyMapHandle>(null);
  const researchEntryViewedRef = useRef(false);
  const [chartEntitlements, setChartEntitlements] =
    useState<UserEntitlements | null>(null);
  const [showChartPricingModal, setShowChartPricingModal] = useState(false);
  const [chartPricingData, setChartPricingData] = useState<PricingType | null>(null);
  const [chartData, setChartData] = useState<ChartData | null>(null);
  const [birthData, setBirthData] = useState<any>(null);
  const [planetLines, setPlanetLines] = useState<PlanetLine[]>([]);
  const [restoredProject, setRestoredProject] =
    useState<ResearchProject | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [autoSendQuestion, setAutoSendQuestion] = useState<string | null>(null);
  const [autoSendQuestionKey, setAutoSendQuestionKey] = useState(0);
  const [askOtherPrefillText, setAskOtherPrefillText] = useState<string | null>(null);
  const [askOtherPrefillKey, setAskOtherPrefillKey] = useState(0);
  const [askOtherRequestType, setAskOtherRequestType] = useState<'city_comparison_report' | undefined>(undefined);
  const [isToolbarExpanded, setIsToolbarExpanded] = useState(false); // 右上角工具栏折叠状态
  const [showMobileCompareNew, setShowMobileCompareNew] = useState(false);
  const [hasAutoPopped, setHasAutoPopped] = useState(false);
  const checkCityFromUrl = useMemo(
    () => parseCheckCityFromSearchParams(searchParams),
    [searchParams]
  );

  useEffect(() => {
    try {
      setShowMobileCompareNew(
        localStorage.getItem(MOBILE_COMPARE_NEW_KEY) !== 'true'
      );
    } catch {
      setShowMobileCompareNew(true);
    }
  }, []);

  useEffect(() => {
    if (searchParams.get('researchProject') === 'current') {
      setIsLoading(true);
      fetch('/api/research-project', { cache: 'no-store' })
        .then((response) => response.json())
        .then((result) => {
          const project = result.code === 0 ? result.data?.project : null;
          if (!project) {
            throw new Error(t('messages.errorGeneral.researchProjectMissing'));
          }

          setRestoredProject(project);
          const data = {
            birthDate: project.birthProfile.date,
            birthTime: project.birthProfile.time,
            birthLocation: project.birthProfile.location,
            timezone: project.birthProfile.timezone,
            latitude: project.birthProfile.latitude,
            longitude: project.birthProfile.longitude,
          };
          setChartData(data);
          return calculateChart(data);
        })
        .catch((projectError) => {
          setError(
            projectError instanceof Error
              ? projectError.message
              : t('messages.errorGeneral.researchProjectMissing')
          );
          setIsLoading(false);
        });
      return;
    }

    // 从 URL 参数获取出生信息
    const birthDate = searchParams.get('birthDate');
    const birthTime = searchParams.get('birthTime');
    const birthLocation = searchParams.get('birthLocation');
    const timezone = searchParams.get('timezone');
    const latitude = searchParams.get('latitude');
    const longitude = searchParams.get('longitude');

    if (birthDate && birthTime && birthLocation && timezone) {
      const data: any = { birthDate, birthTime, birthLocation, timezone };
      
      // 如果有坐标参数，添加坐标信息
      if (latitude && longitude) {
        data.latitude = parseFloat(latitude);
        data.longitude = parseFloat(longitude);
      }
      
      setChartData(data);
      calculateChart(data);
      
    } else {
      setError(t('messages.errorGeneral.missingInfo'));
      setIsLoading(false);
    }
  }, [searchParams]);

  const fetchChartPricing = useCallback(async () => {
    try {
      const response = await fetch(`/api/get-pricing?locale=${locale}&source=research`);
      const data = await response.json();
      if (data.success && data.pricing) {
        setChartPricingData(data.pricing);
      }
    } catch (err) {
      console.error('Failed to fetch pricing:', err);
    }
  }, [locale]);

  useEffect(() => {
    if (!user) {
      setChartEntitlements(null);
      return;
    }
    fetch('/api/get-user-credits', { method: 'POST' })
      .then((r) => r.json())
      .then((data) => {
        if (data.code === 0 && data.data?.entitlements) {
          setChartEntitlements(data.data.entitlements);
        } else {
          setChartEntitlements({
            canExportCurrentChat: false,
            canDownloadChart: false,
            canViewChatHistory: false,
          });
        }
      })
      .catch(() =>
        setChartEntitlements({
          canExportCurrentChat: false,
          canDownloadChart: false,
          canViewChatHistory: false,
        })
      );
  }, [user]);

  const calculateChart = async (data: ChartData) => {
    try {
      setIsLoading(true);
      
      // 调用后端 API 计算行星线
      const response = await fetch('/api/calculate-astrocartography', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      const result = await response.json();

      if (result.success) {
        setBirthData(result.data.birthData);
        setPlanetLines(result.data.planetLines);
      } else {
        throw new Error(result.error || t('messages.errorGeneral.calculationFailed'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('messages.errorGeneral.generationFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownload = async () => {
    if (!user) {
      setShowSignModal(true);
      return;
    }
    if (!chartEntitlements?.canDownloadChart) {
      toast.error(t('messages.errorGeneral.chartDownloadRequiresPaid'));
      await fetchChartPricing();
      setShowChartPricingModal(true);
      paymentEvents.pricingModalOpened('other');
      return;
    }
    const raw = await mapExportRef.current?.exportMapPng();
    if (!raw) {
      toast.error(t('messages.errorGeneral.downloadFailed'));
      return;
    }
    try {
      const dataUrl = await applyBrandingFooterToPngDataUrl(raw);
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `astrocartography-map-${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(t('messages.success.chartDownloaded'));
    } catch {
      toast.error(t('messages.errorGeneral.downloadFailed'));
    }
  };

  const handleShare = () => {
    const url = withShareAttributionParams(window.location.href, {
      source: 'share',
      medium: 'chart',
    });
    void navigator.clipboard.writeText(url);
    alert(t('messages.success.linkCopied'));
  };

  // 处理 AI 聊天按钮点击 - 直接打开聊天窗口，不验证登录
  const handleAskAIClick = () => {
    setAskOtherRequestType(undefined);
    setChatOpen(true);
    // 📊 埋点：手动打开 Ask AI 对话框
    askAIEvents.dialogOpened('manual');
  };

  const handleCityQuickAsk = (question: string) => {
    // 先打开对话框，再把问题通过 props 传给 AstroChat 自动发送
    setChatOpen(true);
    setAutoSendQuestion(question);
    setAskOtherPrefillText(null);
    setAskOtherRequestType(undefined);
    setAutoSendQuestionKey((prev) => prev + 1);
    // 复用同一个打开入口的埋点逻辑
    askAIEvents.dialogOpened('manual');
  };

  const handleAskOther = (
    prefillText: string,
    options?: { requestType?: 'city_comparison_report' }
  ) => {
    // 仅覆盖输入框，不自动提交（不消耗 credits）
    setChatOpen(true);
    setAutoSendQuestion(null);
    setAskOtherPrefillText(prefillText);
    setAskOtherRequestType(options?.requestType);
    setAskOtherPrefillKey((prev) => prev + 1);
    askAIEvents.dialogOpened('manual');
  };

  const handleChatOpenChange = (open: boolean) => {
    setChatOpen(open);
    if (!open) {
      setAutoSendQuestion(null);
      setAskOtherPrefillText(null);
      setAskOtherRequestType(undefined);
    }
    if (!open && hasAutoPopped) {
      try {
        localStorage.setItem(AUTO_POPUP_DISMISSED_KEY, 'true');
      } catch (e) {
        console.error('Failed to save auto-popup dismissal:', e);
      }
    }
  };

  // 地图加载完成后，根据用户状态延迟自动弹出 Ask AI（支付后带 openChat=1 返回时立即打开）
  useEffect(() => {
    if (
      !isLoading &&
      birthData &&
      planetLines.length > 0 &&
      !error &&
      !chatOpen &&
      !hasAutoPopped
    ) {
      const forceOpenChat =
        searchParams.get('openChat') === '1' ||
        (Boolean(user) && hasPendingAiQuestion());
      if (forceOpenChat) {
        setChatOpen(true);
        setHasAutoPopped(true);
        askAIEvents.dialogOpened('auto');
        return;
      }

      try {
        if (localStorage.getItem(AUTO_POPUP_DISMISSED_KEY) === 'true') {
          return;
        }
      } catch (e) {
        console.error('Failed to check auto-popup dismissal:', e);
      }

      const delay = user ? 1500 : 3000;
      const timer = setTimeout(() => {
        setChatOpen(true);
        setHasAutoPopped(true);
        askAIEvents.dialogOpened('auto');
      }, delay);

      return () => {
        clearTimeout(timer);
      };
    }
  }, [isLoading, birthData, planetLines, error, chatOpen, hasAutoPopped, user]);

  useEffect(() => {
    if (
      researchEntryViewedRef.current ||
      !chartData ||
      !birthData ||
      planetLines.length === 0
    ) {
      return;
    }
    researchEntryViewedRef.current = true;
    researchFunnelEvents.entryViewed('chart_map');
  }, [chartData, birthData, planetLines.length]);

  const openRelocationResearch = () => {
    researchFunnelEvents.entryClicked('chart_map');
    mapExportRef.current?.openCompareCities();
  };

  const handleMobileCompareClick = () => {
    setShowMobileCompareNew(false);
    try {
      localStorage.setItem(MOBILE_COMPARE_NEW_KEY, 'true');
    } catch {
      // Ignore storage failures; the feature remains usable.
    }
    openRelocationResearch();
  };

  // 防止 hydration 不匹配：只在客户端挂载后渲染内容
  const [mounted, setMounted] = useState(false);
  
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className="relative w-full h-screen overflow-hidden bg-black">
        <div className="w-full h-full flex items-center justify-center">
          <div className="size-16 animate-spin rounded-full border-4 border-purple-400 border-t-transparent" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-screen overflow-hidden bg-black pt-[72px] md:pt-20">
      {/* 主内容 - 全屏地图 (z-0) */}
      <div className="absolute inset-0 w-full h-full z-0 top-[72px] md:top-20">
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center bg-black">
            <div className="flex flex-col items-center justify-center">
              <div className="size-16 animate-spin rounded-full border-4 border-purple-400 border-t-transparent mb-4" />
              <p className="text-lg font-medium text-white">{t('messages.success.calculating')}</p>
              <p className="text-sm text-gray-400 mt-2">{t('messages.success.mayTakeMoment')}</p>
            </div>
          </div>
        ) : error ? (
          <div className="w-full h-full flex items-center justify-center bg-black">
            <div className="text-center">
              <p className="text-red-400 text-lg mb-4">⚠️ {error}</p>
              <Link href="/">
                <Button className="bg-purple-600 hover:bg-purple-700">
                  {t('messages.errorGeneral.returnToRegenerate')}
                </Button>
              </Link>
            </div>
          </div>
        ) : birthData && planetLines.length > 0 ? (
          <>
            {/* 全屏地图 */}
            <div className="absolute inset-0 w-full h-full">
              <AstrocartographyMap
                ref={mapExportRef}
                birthData={birthData}
                planetLines={planetLines}
                onCityQuickAsk={handleCityQuickAsk}
                onAskOther={handleAskOther}
                onRequireLogin={() => setShowSignModal(true)}
                maxCompareCities={user ? 3 : 2}
                cityToolsUserState={user ? 'signed_in' : 'anonymous'}
                initialCompareCities={restoredProject?.candidateCities}
                initialComparisonGoal={restoredProject?.goal}
                initialCurrentCity={restoredProject?.currentCity}
                initialPlanDate={restoredProject?.planDate}
                initialConstraints={restoredProject?.constraints}
                initiallyOpenCompare={Boolean(restoredProject)}
                initialCheckCity={checkCityFromUrl.city}
                initiallyOpenCheck={
                  checkCityFromUrl.open && Boolean(checkCityFromUrl.city)
                }
              />
            </div>

          </>
        ) : null}
      </div>

      {/* 移动端：右上角工具栏（可折叠，仅含工具类按钮） - 移除独立的面板展开按钮 */}
      {chartData && isMobile && (
        <div className="fixed top-[76px] right-3 z-[1100] flex flex-col items-end gap-2">
          <Button
            size="icon"
            variant="outline"
            onClick={() => setIsToolbarExpanded(!isToolbarExpanded)}
            className="h-10 w-10 rounded-full bg-black/80 border-white/30 text-white hover:bg-black/90"
          >
            {isToolbarExpanded ? (
              <ChevronUp className="size-4" />
            ) : (
              <ChevronDown className="size-4" />
            )}
          </Button>

          {isToolbarExpanded && (
            <div className="flex flex-col gap-2 animate-in slide-in-from-top-2 fade-in duration-200">
              {birthData && planetLines.length > 0 && (
                <>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-10 w-10 rounded-full bg-black/80 border-white/30 text-white hover:bg-black/90"
                    onClick={handleDownload}
                  >
                    <Download className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-10 w-10 rounded-full bg-black/80 border-white/30 text-white hover:bg-black/90"
                    onClick={handleShare}
                  >
                    <Share2 className="size-4" />
                  </Button>
                </>
              )}
              <Link href="/">
                <Button
                  size="icon"
                  variant="outline"
                  className="h-10 w-10 rounded-full bg-black/80 border-white/30 text-white hover:bg-black/90"
                >
                  <ArrowLeft className="size-4" />
                </Button>
              </Link>
            </div>
          )}
        </div>
      )}

      {/* ─── Ask AI 底部 CTA ────────────────────────────────────────────
          移动端：全宽底部栏（替换右下角小按钮）
          PC端：居中悬浮胶囊
      ──────────────────────────────────────────────────────────────── */}
      {chartData && birthData && planetLines.length > 0 && !chatOpen && (
        <div
          className={`fixed z-[1100] pointer-events-none
            bottom-16 left-3 right-3
            md:bottom-5 md:right-5 md:left-auto md:w-auto`}
        >
          {/* 移动端：三项核心操作，使用文字增强新功能感知 */}
          <div
            className="pointer-events-auto grid grid-cols-3 gap-2 rounded-2xl border border-white/15 bg-black/92 p-2 shadow-2xl backdrop-blur-md md:hidden"
          >
            <Button
              variant="outline"
              onClick={() => mapExportRef.current?.openCheckCity()}
              className="h-14 min-w-0 flex-col gap-1 rounded-xl border-white/15 bg-white/5 px-1 py-1.5 text-[11px] font-semibold text-white hover:bg-white/10"
            >
              <Search className="size-4 text-purple-300" />
              <span className="truncate">{t('messages.buttons.checkCity')}</span>
            </Button>
            <Button
              variant="outline"
              onClick={handleMobileCompareClick}
              className="relative h-14 min-w-0 flex-col gap-1 rounded-xl border-white/15 bg-white/5 px-1 py-1.5 text-[11px] font-semibold text-white hover:bg-white/10"
            >
              {showMobileCompareNew && (
                <span className="absolute -right-1 -top-1 rounded-full bg-amber-300 px-1.5 py-0.5 text-[8px] font-black uppercase leading-none text-black shadow">
                  {t('messages.buttons.new')}
                </span>
              )}
              <GitCompareArrows className="size-4 text-amber-300" />
              <span className="truncate">{t('messages.buttons.compareCities')}</span>
            </Button>
            <Button
              onClick={handleAskAIClick}
              className="h-14 min-w-0 flex-col gap-1 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-purple-600 px-1 py-1.5 text-[11px] font-bold text-white shadow-lg shadow-purple-500/30 hover:opacity-90"
            >
              <Sparkles className="size-4 text-yellow-200" />
              <span className="truncate">{t('messages.buttons.askAI')}</span>
            </Button>
          </div>

          {/* PC端：右下角悬浮胶囊 */}
          <div className="pointer-events-auto hidden md:flex items-center gap-3 bg-black/85 backdrop-blur-md rounded-full border border-white/15 px-5 py-2.5 shadow-2xl shadow-purple-500/25 hover:shadow-purple-500/40 transition-shadow">
            <span className="text-white/75 text-sm whitespace-nowrap">✨ Ask about your chart</span>
            <Button
              onClick={handleAskAIClick}
              className="h-9 px-5 rounded-full bg-gradient-to-r from-purple-600 via-pink-600 to-purple-600 hover:opacity-90 text-white font-bold text-sm shadow-md shadow-purple-500/40 transition-all"
            >
              Ask
            </Button>
          </div>
        </div>
      )}

      {/* 桌面端：右侧导航栏 */}
      {chartData && !isMobile && (
        <div className="absolute top-20 right-0 z-[1100] pointer-events-none w-auto">
            <div className="flex flex-col py-6 px-4 pointer-events-auto">
              {/* 标题和出生信息 */}
              <div className="mb-6 bg-black/80 backdrop-blur-md rounded-lg px-4 py-3 border border-white/20">
                <h1 className="text-sm md:text-base font-bold text-white mb-2">
                  Your Astrocartography Map
                </h1>
                <div className="text-gray-400 text-xs space-y-1">
                  <div className="flex items-center gap-1">
                    <span>📅</span>
                    <span>{chartData.birthDate}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span>📍</span>
                    <span className="truncate max-w-[150px]">{chartData.birthLocation}</span>
                  </div>
                </div>
              </div>

              {/* 所有操作按钮 - 垂直排列，每个按钮都有背景 */}
              <div className="flex flex-col gap-2">
                {/* 返回首页 */}
                <Link href="/">
                  <Button
                    className="w-full justify-start bg-black/80 backdrop-blur-md hover:bg-black/90 text-white border border-white/20"
                  >
                    <ArrowLeft className="size-4 mr-2" />
                    {t('messages.buttons.returnHome')}
                  </Button>
                </Link>

                {/* AI 聊天按钮已移至底部悬浮胶囊 */}

                {/* 下载按钮 */}
                {birthData && planetLines.length > 0 && (
                  <Button
                    onClick={handleDownload}
                    className="w-full justify-start bg-black/80 backdrop-blur-md hover:bg-black/90 text-white border border-white/20"
                  >
                    <Download className="size-4 mr-2" />
                    {t('messages.buttons.download')}
                  </Button>
                )}

                {/* 分享按钮 */}
                {birthData && planetLines.length > 0 && (
                  <Button
                    onClick={handleShare}
                    className="w-full justify-start bg-black/80 backdrop-blur-md hover:bg-black/90 text-white border border-white/20"
                  >
                    <Share2 className="size-4 mr-2" />
                    {t('messages.buttons.share')}
                  </Button>
                )}

                {/* 生成新星盘图 */}
                <Link href="/">
                  <Button
                    className="w-full justify-start bg-black/80 backdrop-blur-md hover:bg-black/90 text-white border border-white/20"
                  >
                    <Sparkles className="size-4 mr-2" />
                    {t('messages.buttons.newChart')}
                  </Button>
                </Link>

                <Button
                  onClick={() => mapExportRef.current?.openCheckCity()}
                  className="mt-2 w-full justify-start border border-white/20 bg-black/80 text-white backdrop-blur-md hover:bg-black/90"
                >
                  <Search className="mr-2 size-4 text-purple-300" />
                  {t('messages.buttons.checkCity')}
                </Button>
                <Button
                  onClick={openRelocationResearch}
                  variant="outline"
                  className="h-auto w-full justify-start whitespace-normal border-amber-200/20 bg-amber-200/[0.055] px-3 py-2.5 text-left text-white hover:bg-amber-200/[0.09] hover:text-white"
                >
                  <GitCompareArrows className="mr-2 size-4 shrink-0 text-amber-300" />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold">
                      {t('inlineResult.researchPromptTitle')}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-normal leading-snug text-white/50">
                      {t('inlineResult.researchPromptCompactDescription')}
                    </span>
                  </span>
                </Button>
              </div>
            </div>
          </div>
      )}

      {/* AI 聊天对话框 - 未登录用户可免费问一个问题 */}
      {birthData && planetLines.length > 0 && (
        <AstroChat
          open={chatOpen}
          onOpenChange={handleChatOpenChange}
          autoSendQuestion={autoSendQuestion}
          autoSendQuestionKey={autoSendQuestionKey}
          askOtherPrefillText={askOtherPrefillText}
          askOtherPrefillKey={askOtherPrefillKey}
          askOtherRequestType={askOtherRequestType}
          chartData={{
            birthData: {
              date: birthData.date,
              time: birthData.time,
              location: birthData.location,
              latitude: birthData.latitude,
              longitude: birthData.longitude,
              timezone: chartData?.timezone || 'UTC',
            },
            planetLines: planetLines,
          }}
          user={user}
          onRequireLogin={() => setShowSignModal(true)}
        />
      )}

      {chartPricingData && (
        <PricingModal
          open={showChartPricingModal}
          onOpenChange={setShowChartPricingModal}
          pricing={chartPricingData}
          onSuccess={() => {
            fetch('/api/get-user-credits', { method: 'POST' })
              .then((r) => r.json())
              .then((data) => {
                if (data.code === 0 && data.data?.entitlements) {
                  setChartEntitlements(data.data.entitlements);
                }
              });
          }}
        />
      )}

      {/* 登录弹窗 */}
      <SignModal />
    </div>
  );
}
