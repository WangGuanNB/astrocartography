'use client';

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useChat } from 'ai/react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { MessageCircle, Send, Sparkles, Coins, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { User, type UserEntitlements } from '@/types/user';
import { useRouter } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import PricingModal from '@/components/pricing/pricing-modal';
import { Pricing as PricingType } from '@/types/blocks/pricing';
import { askAIEvents, authEvents, paymentEvents } from '@/lib/analytics';
import {
  consumePendingAiQuestion,
  savePendingAiQuestion,
} from '@/lib/pending-ai-question';
import { toast } from 'sonner';
import { type SynastryPayloadForAI } from '@/lib/astro-format';
import { resolveChatLanguage } from '@/lib/chat-language';
import type { ChatCity } from '@/lib/chat-city-context';
import ChatCitySelector from './city-selector';
import ChatMessageContent from './message-content';

interface AstroChatProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 当外部（例如城市快捷提问）传入问题时，自动填入并发送
  autoSendQuestion?: string | null;
  autoSendQuestionKey?: number;
  // Ask Other：仅覆盖输入框，不自动发送
  askOtherPrefillText?: string | null;
  askOtherPrefillKey?: number;
  askOtherRequestType?: 'city_comparison_report';
  chartData: {
    birthData: {
      date: string;
      time: string;
      location: string;
      latitude?: number;
      longitude?: number;
      timezone?: string;
    };
    planetLines: {
      planet: string;
      type: 'AS' | 'DS' | 'MC' | 'IC';
      coordinates: [number, number][];
      color: string;
    }[];
  };
  /** When set, API uses synastry context; planetLines may be empty. */
  synastryData?: SynastryPayloadForAI | null;
  user?: User | null;
  onRequireLogin?: () => void;
}

const FREE_QUESTIONS_LIMIT = 1; // 免费问题数量限制
const CITY_COMPARISON_REPORT_CREDIT_COST = 50;

export default function AstroChat({
  open,
  onOpenChange,
  autoSendQuestion,
  autoSendQuestionKey = 0,
  askOtherPrefillText,
  askOtherPrefillKey = 0,
  askOtherRequestType,
  chartData,
  synastryData,
  user,
  onRequireLogin
}: AstroChatProps) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const submissionInFlightRef = useRef(false);
  const lastAttemptedQuestionRef = useRef<{
    question: string;
    requestType: 'standard' | 'city_comparison_report';
  } | null>(null);
  const lastAutoSentKeyRef = useRef<number>(0);
  const lastAskOtherKeyRef = useRef<number>(0);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [creditCost, setCreditCost] = useState<number>(10); // 默认 10 积分
  const [pendingRequestType, setPendingRequestType] = useState<'standard' | 'city_comparison_report'>('standard');
  const requestTypeRef = useRef<'standard' | 'city_comparison_report'>('standard');
  const [userCredits, setUserCredits] = useState<number | null>(null); // 用户积分余额
  const [lastCredits, setLastCredits] = useState<number | null>(null); // 上次积分值，用于检测变化
  const [showPricingModal, setShowPricingModal] = useState(false);
  const [pricingPreferredProductId, setPricingPreferredProductId] = useState<string | undefined>(undefined);
  const [pricingData, setPricingData] = useState<PricingType | null>(null);
  const [showHistoryUpgradeDialog, setShowHistoryUpgradeDialog] = useState(false);
  const [showInsufficientCreditsDialog, setShowInsufficientCreditsDialog] = useState(false); // 积分不足提示框
  const [entitlements, setEntitlements] = useState<UserEntitlements | null>(null);
  const [followUpSuggestions, setFollowUpSuggestions] = useState<Record<string, string[]>>({}); // 存储每个消息的追问建议
  const [generatingFollowUp, setGeneratingFollowUp] = useState<Record<string, boolean>>({}); // 标记正在生成的追问建议
  const followUpAttemptedRef = useRef(new Set<string>());
  const [analysisElapsedSeconds, setAnalysisElapsedSeconds] = useState(0);
  const [selectedCities, setSelectedCities] = useState<ChatCity[]>([]);
  useEffect(() => {
    setSelectedCities([]);
  }, [chartData.birthData.date, chartData.birthData.time, chartData.birthData.location]);
  const t = useTranslations('astro_chat');
  const tHistory = useTranslations('ai_chat_history_page');
  const params = useParams();
  const router = useRouter();
  // 🔥 修复：使用 useParams() 获取 locale，与 locale/toggle.tsx 保持一致
  // 获取当前语言，如果没有locale参数则说明是默认语言（英文）
  const locale = (params.locale as string) || 'en';
  const requestLogin = useCallback(() => {
    if (lastAttemptedQuestionRef.current?.question) {
      savePendingAiQuestion(
        lastAttemptedQuestionRef.current.question,
        lastAttemptedQuestionRef.current.requestType
      );
    }
    authEvents.gateShown('ai_chat');
    onRequireLogin?.();
  }, [onRequireLogin]);
  
  const chartSessionKey = useMemo(
    () => `${chartData.birthData.location}|${synastryData ? 'syn' : 'map'}`,
    [chartData.birthData.location, synastryData]
  );

  const effectiveCreditCost =
    pendingRequestType === 'city_comparison_report'
      ? CITY_COMPARISON_REPORT_CREDIT_COST
      : creditCost;
  const sessionIdRef = useRef(
    typeof crypto !== 'undefined' ? crypto.randomUUID() : `session-${Date.now()}`
  );
  useEffect(() => {
    sessionIdRef.current = crypto.randomUUID();
  }, [chartSessionKey]);

  const suggestedQuestions = useMemo(() => {
    if (synastryData) {
      return [
        'What do our Sun–Moon and Venus–Mars aspects suggest about emotional and romantic chemistry?',
        'Where might we misunderstand each other based on Mercury and Moon aspects?',
        'How do Saturn aspects between us relate to commitment and long-term growth?',
      ];
    }
    return (t.raw('suggested_questions') as string[]) || [];
  }, [synastryData, t]);

  const analysisStatusKey = useMemo(() => {
    if (analysisElapsedSeconds >= 22) return 'analysis_status_preparing';
    if (analysisElapsedSeconds >= 13) return 'analysis_status_comparing';
    if (analysisElapsedSeconds >= 6) return 'analysis_status_connecting';
    return 'analysis_status_reading';
  }, [analysisElapsedSeconds]);

  // 🔍 调试日志：检查翻译是否正确获取
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      console.log('🔍 [AstroChat] Current locale:', locale);
      console.log('🔍 [AstroChat] Params locale:', params.locale);
      console.log('🔍 [AstroChat] Suggested questions:', suggestedQuestions);
      console.log('🔍 [AstroChat] Suggested questions length:', suggestedQuestions.length);
      console.log('🔍 [AstroChat] Welcome title:', t('welcome_title'));
      console.log('🔍 [AstroChat] Welcome subtitle:', t('welcome_subtitle'));
      console.log('🔍 [AstroChat] Raw suggested_questions:', t.raw('suggested_questions'));
    }
  }, [locale, params.locale, suggestedQuestions, t]);

  // 获取用户积分余额
  const fetchUserCredits = useCallback(async (): Promise<number | null> => {
    if (!user) return null;
    
    try {
      const response = await fetch('/api/get-user-credits/', {
        method: 'POST',
      });
      const data = await response.json();
      if (data.code === 0 && data.data) {
        const credits = data.data.left_credits || 0;
        // 检测积分变化（使用函数式更新避免依赖 lastCredits）
        setLastCredits(prev => {
          if (prev !== null && credits !== prev) {
            console.log('积分变化:', { old: prev, new: credits });
          }
          return credits;
        });
        setUserCredits(credits);
        if (data.data.entitlements) {
          setEntitlements(data.data.entitlements);
        } else {
          setEntitlements({
            canExportCurrentChat: false,
            canDownloadChart: false,
            canViewChatHistory: false,
          });
        }
        return credits;
      }
      return null;
    } catch (err) {
      console.error('Failed to fetch user credits:', err);
      return null;
    }
  }, [user]);

  // 获取定价数据
  const fetchPricingData = async () => {
    try {
      const response = await fetch(`/api/get-pricing?locale=${locale}&source=research`);
      const data = await response.json();
      if (data.success && data.pricing) {
        setPricingData(data.pricing);
      }
    } catch (err) {
      console.error('Failed to fetch pricing data:', err);
    }
  };

  const handleHistoryClick = useCallback(async () => {
    if (!user) {
      requestLogin();
      return;
    }

    if (entitlements?.canViewChatHistory) {
      router.push('/ai-chat-history');
      return;
    }

    // entitlements may be stale or not yet loaded; refresh once before gating.
    try {
      if (!entitlements) {
        const response = await fetch('/api/get-user-credits/', { method: 'POST' });
        const data = await response.json();
        if (data.code === 0 && data.data?.entitlements) {
          const latest = data.data.entitlements as UserEntitlements;
          setEntitlements(latest);
          if (latest.canViewChatHistory) {
            router.push('/ai-chat-history');
            return;
          }
        }
      }
    } catch {
      // keep fallback behavior below
    }

    setShowHistoryUpgradeDialog(true);
  }, [user, entitlements, requestLogin, router]);

  // 处理积分不足的情况（显示提示框而不是直接打开价格弹窗）
  const handleInsufficientCredits = useCallback(async () => {
    let currentCredits = userCredits;
    // 刷新积分（确保显示最新的积分值）
    if (user) {
      currentCredits = await fetchUserCredits();
    }
    // 显示积分不足提示框
    setShowInsufficientCreditsDialog(true);
    // 📊 埋点：积分不足（使用刷新后的积分值）
    askAIEvents.insufficientCredits(currentCredits || 0, effectiveCreditCost);
  }, [user, userCredits, effectiveCreditCost, fetchUserCredits]);

  // 🔥 自定义 fetch 函数：在发送请求前修改 body，确保 chartData 被正确传递
  // 🔥 修复类型错误：使用标准的 fetch 类型签名 (RequestInfo | URL, RequestInit?) => Promise<Response>
  const customFetch = useCallback(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    // 🔥 将 input 转换为字符串 URL（useChat 实际传递的是字符串）
    const url = typeof input === 'string' 
      ? input 
      : input instanceof URL 
        ? input.toString() 
        : input instanceof Request 
          ? input.url 
          : String(input);
    
    const options = init || {};
    
    // 🔥 关键修复：在发送请求前，动态构建完整的请求体
    let requestBody: any = {};
    
    // 如果 options.body 存在，先解析它（useChat 会传递 JSON 字符串）
    if (options.body) {
      try {
        requestBody = typeof options.body === 'string' 
          ? JSON.parse(options.body) 
          : options.body;
        console.log('📥 [Custom Fetch] 解析后的 requestBody:', {
          hasMessages: !!requestBody.messages,
          messagesLength: requestBody.messages?.length || 0,
          requestBodyKeys: Object.keys(requestBody),
        });
      } catch (e) {
        console.warn('⚠️ [Custom Fetch] 解析 body 失败:', e, '原始 body:', options.body);
      }
    } else {
      console.warn('⚠️ [Custom Fetch] options.body 为空');
    }
    
    // 🔥 动态计算 questionCount 和 remainingFreeQuestions
    // 注意：这里我们需要从 requestBody.messages 中计算，因为 messages 来自 useChat
    const messages = requestBody.messages || [];
    const currentUserMessageCount = messages.filter((msg: any) => msg.role === 'user').length;
    const currentRemainingFreeQuestions = user ? -1 : Math.max(0, FREE_QUESTIONS_LIMIT - currentUserMessageCount);
    
    // 🔥 确保 chartData 被正确传递
    if (!chartData) {
      console.error('❌ [Custom Fetch] chartData 为 undefined/null');
    } else {
      console.log('✅ [Custom Fetch] 准备发送 chartData:', {
        hasChartData: !!chartData,
        hasBirthData: !!chartData.birthData,
        hasPlanetLines: !!chartData.planetLines,
        planetLinesLength: chartData.planetLines?.length || 0,
      });
    }
    
    // 构建完整的请求体
    const finalBody = {
      ...requestBody,
      selectedCities: synastryData ? [] : selectedCities,
      chartData: chartData
        ? {
            birthData: chartData.birthData,
            planetLines: chartData.planetLines,
          }
        : { birthData: {}, planetLines: [] },
      synastryData: synastryData ?? undefined,
      questionCount: currentUserMessageCount,
      remainingFreeQuestions: currentRemainingFreeQuestions,
      userLocale: locale, // 🔥 新增：传递用户语言环境
      requestType: requestTypeRef.current,
    };
    
    // 创建新的请求选项，使用修改后的 body
    const modifiedOptions: RequestInit = {
      ...options,
      body: JSON.stringify(finalBody),
      headers: {
        ...options.headers,
        'Content-Type': 'application/json',
      },
    };
    
    // 发送修改后的请求
    const response = await fetch(url, modifiedOptions);
    const contentType = response.headers.get('content-type');
    
    // 🔥 关键修复：检查 Content-Type，如果是 JSON，先检查是否是错误响应
    // 因为 API 可能返回 200 OK 但内容是 JSON 错误（如 {"code": -1, "message": "..."}）
    if (contentType?.includes('application/json')) {
      // 读取响应体（克隆响应以避免消费原始流）
      const clonedResponse = response.clone();
      try {
        const errorData = await clonedResponse.json();
        
        // 检查是否是错误响应（包含 code 字段且 code !== 0）
        if (errorData && typeof errorData === 'object' && 'code' in errorData && errorData.code !== 0) {
          // 这是错误响应，抛出错误
          const error = new Error(errorData.message || JSON.stringify(errorData));
          (error as any).status = response.status;
          (error as any).data = errorData;
          (error as any).code = errorData.code;
          console.error('🚨 [Custom Fetch] 检测到 JSON 错误响应:', errorData);
          throw error;
        }
      } catch (e: any) {
        // 如果已经是我们抛出的错误，继续抛出
        if (e.data || e.code !== undefined) {
          throw e;
        }
        // 如果 JSON 解析失败，可能是正常的流式响应，继续处理
        console.warn('⚠️ [Custom Fetch] JSON 解析失败，可能是流式响应:', e);
      }
    }
    
    // 如果响应状态码不是 200，也检查是否为 JSON 错误
    if (!response.ok) {
      if (contentType?.includes('application/json')) {
        try {
          const errorData = await response.json();
          const error = new Error(errorData.message || JSON.stringify(errorData));
          (error as any).status = response.status;
          (error as any).data = errorData;
          (error as any).code = errorData.code;
          throw error;
        } catch (e: any) {
          if (e.data || e.code !== undefined) {
            throw e;
          }
        }
      }
    }
    
    // 如果是正常的流式响应，直接返回
    return response;
  }, [chartData, user, synastryData, locale, selectedCities]);
  
  // 🔥 使用 useChat，body 在 customFetch 中动态添加
  const { messages, input, handleInputChange, handleSubmit, isLoading, error, append, setMessages } = useChat({
    api: '/api/astro-chat/', // 🔥 添加尾部斜杠，避免 308 重定向导致的解析错误
    fetch: customFetch,
    // 不在这里设置 body，而是在 customFetch 中动态添加
    onFinish: async (message) => {
      submissionInFlightRef.current = false;
      // 当 AI 回答完成后，进行质量检查
      if (message.role === 'assistant') {
        // 🔥 回答质量检查：检查回答长度
        const answerLength = message.content.length;
        const isChinese = /[\u4e00-\u9fa5]/.test(message.content);
        const minLength = isChinese ? 200 : 150; // 中文200字，英文150词（近似用字符数）
        
        if (answerLength < minLength) {
          console.warn('⚠️ [AstroChat] AI 回答太短！', {
            length: answerLength,
            minLength,
            isChinese,
            content: message.content.substring(0, 100) + '...',
          });
        } else {
          console.log('✅ [AstroChat] AI 回答长度检查通过', {
            length: answerLength,
            minLength,
            isChinese,
          });
        }
        
        // 注意：追问建议的生成已移至 useEffect，确保 messages 更新后再生成
        setPendingRequestType('standard');
        requestTypeRef.current = 'standard';
      }
    },
    onError: async (error: any) => {
      submissionInFlightRef.current = false;
      console.error('🚨 [AstroChat] onError 被触发:', error);
      
      // 🔥 优先检查 error.data（来自自定义 fetch 的错误数据）
      if (error.data) {
        const errorData = error.data;
        console.log('📋 [AstroChat] 错误数据:', errorData);
        
        // 401: 需要登录
        if (errorData.code === 401 && errorData.type === 'auth_required') {
          requestLogin();
          return;
        }
        
        // 402: 积分不足
        if (errorData.code === 402 && errorData.type === 'insufficient_credits') {
          handleInsufficientCredits();
          return;
        }
        
        // 🔥 处理其他错误（如 code: -1, "Chart data is incomplete"）
        if (errorData.code === -1 || errorData.message) {
          // 显示用户友好的错误提示
          toast.error(errorData.message || '请求失败，请稍后重试');
          return;
        }
      }
      
      // 兼容旧格式：尝试从错误消息中解析 JSON
      const errorMessage = error.message || '';
      
      try {
        // 方法1: 尝试从错误消息中提取 JSON 对象
        // 匹配 { "code": ... } 格式
        const jsonMatch = errorMessage.match(/\{[^{}]*"code"[^{}]*\}/);
        if (jsonMatch) {
          try {
            const errorData = JSON.parse(jsonMatch[0]);
            
            // 401: 需要登录
            if (errorData.code === 401 && errorData.type === 'auth_required') {
              requestLogin();
              return;
            }
            
            // 402: 积分不足
            if (errorData.code === 402 && errorData.type === 'insufficient_credits') {
              handleInsufficientCredits();
              return;
            }
          } catch (e) {
            // JSON 解析失败，继续尝试其他方法
          }
        }
        
        // 方法2: 尝试提取完整的 JSON（可能跨多行）
        const fullJsonMatch = errorMessage.match(/\{[\s\S]*"code"[\s\S]*\}/);
        if (fullJsonMatch) {
          try {
            const errorData = JSON.parse(fullJsonMatch[0]);
            if (errorData.code === 401 && errorData.type === 'auth_required') {
              requestLogin();
              return;
            }
            if (errorData.code === 402 && errorData.type === 'insufficient_credits') {
              handleInsufficientCredits();
              return;
            }
          } catch (e) {
            // 解析失败，继续
          }
        }
      } catch (parseError) {
        // 解析失败，继续使用关键词匹配
      }
      
      // 通过关键词匹配识别错误类型（兼容旧格式）
      if (errorMessage.includes('auth_required') || 
          errorMessage.includes('Please sign in') ||
          errorMessage.includes('sign in first') ||
          errorMessage.includes('"code":401') ||
          errorMessage.includes('"code": 401')) {
        requestLogin();
        return;
      }
      
      if (errorMessage.includes('insufficient_credits') || 
          errorMessage.includes('积分不足') || 
          errorMessage.includes('Insufficient credits') ||
          errorMessage.includes('"code":402') ||
          errorMessage.includes('"code": 402')) {
        handleInsufficientCredits();
        return;
      }
      
      // 其他错误只在开发环境打印日志
      if (process.env.NODE_ENV === 'development') {
        console.error('Chat error:', error);
      }
    },
  });

  useEffect(() => {
    if (!isLoading) {
      setAnalysisElapsedSeconds(0);
      return;
    }

    const startedAt = Date.now();
    setAnalysisElapsedSeconds(0);
    const interval = window.setInterval(() => {
      setAnalysisElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1_000);

    return () => window.clearInterval(interval);
  }, [isLoading]);

  // 计算用户消息数量（只统计 role 为 'user' 的消息）
  const userMessageCount = useMemo(() => {
    return messages.filter(msg => msg.role === 'user').length;
  }, [messages]);

  // 下载聊天记录
  const handleDownloadChat = useCallback(async () => {
    if (messages.length === 0) {
      toast.error(t('no_messages'));
      return;
    }

    if (!user) {
      requestLogin();
      return;
    }

    if (!entitlements?.canExportCurrentChat) {
      toast.error(t('export_requires_paid'));
      await fetchPricingData();
      setPricingPreferredProductId('standard');
      setShowPricingModal(true);
      paymentEvents.pricingModalOpened('other');
      return;
    }

    try {
      // 格式化日期时间
      const now = new Date();
      const dateStr = now.toLocaleString(locale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      // 构建文件内容
      let content = 'Astro Chat Conversation\n';
      content += '='.repeat(50) + '\n\n';
      content += `Date: ${dateStr}\n`;
      content += synastryData
        ? `Synastry: ${chartData.birthData.location} + partner\n`
        : `Chart for: ${chartData.birthData.location}\n`;
      content += '\n' + '='.repeat(50) + '\n';
      content += 'Conversation\n';
      content += '='.repeat(50) + '\n\n';

      // 添加每条消息
      messages.forEach((message) => {
        const role = message.role === 'user' ? 'User' : 'AI';
        content += `[${role}]\n`;
        content += message.content + '\n';
        content += '\n';
      });

      // 创建 Blob 并下载
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const fileName = `astro-chat-${now.toISOString().slice(0, 19).replace(/:/g, '-')}.txt`;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast.success(t('download_success'));
    } catch (error) {
      console.error('Failed to download chat:', error);
      toast.error(t('download_failed'));
    }
  }, [
    messages,
    chartData,
    synastryData,
    locale,
    t,
    user,
    entitlements?.canExportCurrentChat,
    requestLogin,
  ]);

  // 📊 埋点：收到 AI 回复（监听消息变化）
  useEffect(() => {
    if (messages.length > 0 && !isLoading) {
      const lastMessage = messages[messages.length - 1];
      if (lastMessage.role === 'assistant') {
        askAIEvents.responseReceived(userMessageCount, lastMessage.content.length);
      }
    }
  }, [messages.length, isLoading, userMessageCount]);

  // 检查是否可以继续提问
  const canAskQuestion = useMemo(() => {
    // 如果已登录，可以无限提问
    if (user) {
      return true;
    }
    // 如果未登录，只能问免费问题数量
    return userMessageCount < FREE_QUESTIONS_LIMIT;
  }, [user, userMessageCount]);

  // 剩余免费问题数量
  const remainingFreeQuestions = useMemo(() => {
    if (user) return -1; // 已登录用户无限制
    return Math.max(0, FREE_QUESTIONS_LIMIT - userMessageCount);
  }, [user, userMessageCount]);

  // 自动滚动到底部
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // 🔥 使用 AI 生成追问建议（异步，多语言支持）
  const generateFollowUpWithAI = useCallback(async (userQuestion: string, aiResponse: string, messageId: string) => {
    // A failed follow-up is optional; remember the attempt so a re-render never
    // turns one provider outage into an unbounded request loop.
    if (followUpAttemptedRef.current.has(messageId) || generatingFollowUp[messageId] || followUpSuggestions[messageId]) {
      return;
    }

    followUpAttemptedRef.current.add(messageId);

    // 标记为正在生成
    setGeneratingFollowUp(prev => ({ ...prev, [messageId]: true }));

    try {
      // 检测用户问题的语言
      const answerIndex = messages.findIndex(message => message.id === messageId);
      const previousMessages = answerIndex >= 0 ? messages.slice(0, answerIndex) : [];
      const userLanguage = resolveChatLanguage(userQuestion, locale, previousMessages);
      
      // 调用 AI API 生成追问建议
      const response = await fetch('/api/generate-follow-up/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userQuestion,
          aiResponse,
          language: userLanguage,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
      }

      // 解析 JSON 响应
      const data = await response.json();
      
      if (!data.success || !data.text) {
        throw new Error('Failed to generate follow-up suggestions: ' + (data.error || 'Unknown error'));
      }

      // 从 AI 生成的文本中提取 A/B/C 格式的追问建议
      const aiGeneratedText = data.text; // 🔥 修复：定义 aiGeneratedText 变量
      const suggestions = extractFollowUpSuggestions(aiGeneratedText, userLanguage);

      if (suggestions.length > 0) {
        setFollowUpSuggestions(prev => ({
          ...prev,
          [messageId]: suggestions,
        }));
        console.log('✅ [AstroChat] AI 生成的追问建议:', suggestions);
      } else {
        console.warn('⚠️ [AstroChat] 未能从 AI 响应中提取追问建议:', aiGeneratedText);
      }
    } catch (error) {
      console.error('❌ [AstroChat] 生成追问建议失败:', error);
      // 生成失败时，可以使用降级方案（调用原来的硬编码方法）
      // 这里暂时不做降级，保持为空
    } finally {
      setGeneratingFollowUp(prev => {
        const newState = { ...prev };
        delete newState[messageId];
        return newState;
      });
    }
  }, [followUpSuggestions, generatingFollowUp, locale, messages]);

  // 🔥 从 AI 生成的文本中提取追问建议（支持 A/B/C 格式）
  const extractFollowUpSuggestions = useCallback((text: string, language: string): string[] => {
    const suggestions: string[] = [];
    
    // 清理文本（移除多余的空白字符）
    const cleanedText = text.trim();
    
    // 方法1：匹配 A. [内容] B. [内容] C. [内容] 格式（不区分大小写）
    const abcPattern = /([ABC])\.\s*([^\n]+?)(?=\s*(?:[ABC]\.|$))/gi;
    let match;
    
    while ((match = abcPattern.exec(cleanedText)) !== null) {
      const suggestion = match[2].trim();
      // 移除可能的引号或其他标点
      const cleanSuggestion = suggestion.replace(/^["'「」『』\[\]()]*|["'「」『』\[\]()]*$/g, '').trim();
      if (cleanSuggestion && cleanSuggestion.length > 3) {
        suggestions.push(cleanSuggestion);
      }
    }

    // 方法2：如果没找到 A/B/C 格式，尝试匹配数字格式 1. 2. 3.
    if (suggestions.length === 0) {
      const numPattern = /([123])\.\s*([^\n]+?)(?=\s*(?:[123]\.|$))/gi;
      while ((match = numPattern.exec(cleanedText)) !== null) {
        const suggestion = match[2].trim();
        const cleanSuggestion = suggestion.replace(/^["'「」『』\[\]()]*|["'「」『』\[\]()]*$/g, '').trim();
        if (cleanSuggestion && cleanSuggestion.length > 3) {
          suggestions.push(cleanSuggestion);
        }
      }
    }

    // 方法3：如果还没找到，尝试按行分割并查找包含问题的行
    if (suggestions.length === 0) {
      const lines = cleanedText.split('\n').filter(line => line.trim());
      for (const line of lines) {
        // 查找包含问号的行
        if (line.includes('?') || line.includes('？') || line.includes('¿') || line.includes('？')) {
          const suggestion = line.replace(/^[ABC123]\.\s*/, '').trim();
          const cleanSuggestion = suggestion.replace(/^["'「」『』\[\]()]*|["'「」『』\[\]()]*$/g, '').trim();
          if (cleanSuggestion && cleanSuggestion.length > 3 && suggestions.length < 3) {
            suggestions.push(cleanSuggestion);
          }
        }
      }
    }

    // 返回前 3 个（去重）
    const uniqueSuggestions = Array.from(new Set(suggestions));
    return uniqueSuggestions.slice(0, 3);
  }, []);

  // 🔥 监听 messages 变化，当有新的 assistant 消息时，使用 AI 生成追问建议
  // 这样可以确保第一次问问题时也能生成追问建议
  useEffect(() => {
    if (messages.length === 0 || isLoading) return;
    
    const lastMessage = messages[messages.length - 1];
    
    // 如果最后一条消息是 assistant 消息，且还没有生成追问建议
    if (lastMessage.role === 'assistant' && lastMessage.content && !followUpSuggestions[lastMessage.id] && !generatingFollowUp[lastMessage.id]) {
      // 找到对应的用户问题（最后一条用户消息）
      const userMessages = messages.filter(m => m.role === 'user');
      if (userMessages.length > 0) {
        const lastUserMessage = userMessages[userMessages.length - 1];
        // 🔥 使用 AI 异步生成追问建议
        generateFollowUpWithAI(lastUserMessage.content, lastMessage.content, lastMessage.id);
      }
    }
  }, [messages, isLoading, followUpSuggestions, generatingFollowUp, generateFollowUpWithAI]);


  // 获取积分消耗配置和用户积分
  useEffect(() => {
    if (open && user) {
      // 获取积分消耗配置
      fetch('/api/ai-chat-credit-cost/')
        .then(res => res.json())
        .then(data => {
          if (data.success && data.creditCost) {
            setCreditCost(data.creditCost);
          }
        })
        .catch(err => {
          console.error('Failed to fetch credit cost:', err);
        });
      
      // 获取用户积分余额
      fetchUserCredits();
    } else if (!user) {
      // 未登录用户清空积分显示
      setUserCredits(null);
      setLastCredits(null);
      setEntitlements(null);
    }
  }, [open, user, fetchUserCredits]);

  // 监听页面可见性变化，用户返回时刷新积分
  useEffect(() => {
    if (!user || !open) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && open) {
        // 用户返回页面，刷新积分（检测积分变化）
        fetchUserCredits();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, open, fetchUserCredits]);

  // 每次对话完成后刷新积分（检测到消息增加时）
  useEffect(() => {
    if (user && messages.length > 0 && !isLoading) {
      // 延迟一下，确保后端已经处理完积分扣除
      const timer = setTimeout(() => {
        fetchUserCredits();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [messages.length, isLoading, user, fetchUserCredits]);

  useEffect(() => {
    if (!open || !user) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant' || isLoading) return;

    const tmr = setTimeout(() => {
      void fetch('/api/ai-chat/sessions/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          chartData,
          synastryData: synastryData ?? undefined,
          messages: messages.map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          })),
        }),
      });
    }, 600);
    return () => clearTimeout(tmr);
  }, [
    messages,
    open,
    user,
    isLoading,
    chartData,
    synastryData,
  ]);

  // 处理表单提交
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // The UI state update for useChat is asynchronous. Keep an immediate ref
    // guard so Enter plus a click cannot create two charged requests.
    if (isLoading || submissionInFlightRef.current) {
      return;
    }
    submissionInFlightRef.current = true;
    
    // 检查是否可以提问
    const trimmedInput = input.trim();
    if (trimmedInput) {
      lastAttemptedQuestionRef.current = {
        question: trimmedInput,
        requestType: pendingRequestType,
      };
    }
    if (!canAskQuestion) {
      submissionInFlightRef.current = false;
      // 需要登录才能继续提问
      requestLogin();
      return;
    }
    
    // 🔥 检查用户积分是否足够（仅对已登录用户）
    if (user) {
      let currentCredits = userCredits;
      
      // 如果积分还没加载，先尝试获取
      if (currentCredits === null) {
        currentCredits = await fetchUserCredits();
      }
      
      // 如果获取到积分且积分不足，显示提示框
      if (currentCredits !== null && currentCredits < effectiveCreditCost) {
        submissionInFlightRef.current = false;
        setShowInsufficientCreditsDialog(true);
        // 📊 埋点：积分不足
        askAIEvents.insufficientCredits(currentCredits, effectiveCreditCost);
        return;
      }
      
      // 如果积分还是 null（网络问题），允许继续提交让后端检查
    }
    
    setShowSuggestions(false);
    
    // 📊 埋点：发送问题
    const nextQuestionNumber = userMessageCount + 1;
    const isFreeQuestion = !user && nextQuestionNumber <= FREE_QUESTIONS_LIMIT;
    askAIEvents.questionSent(
      nextQuestionNumber,
      isFreeQuestion,
      user ? 'logged_in' : 'guest'
    );
    
    requestTypeRef.current = pendingRequestType;
    try {
      handleSubmit(e);
    } catch (submitError) {
      submissionInFlightRef.current = false;
      throw submitError;
    }
    // 清空输入框后重新聚焦
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 100);
  };

  // 处理预设问题点击
  const handleSuggestedQuestionClick = async (question: string) => {
    if (isLoading || submissionInFlightRef.current) {
      return;
    }
    submissionInFlightRef.current = true;

    // 检查是否可以提问
    const trimmedQuestion = question.trim();
    if (trimmedQuestion) {
      lastAttemptedQuestionRef.current = {
        question: trimmedQuestion,
        requestType: 'standard',
      };
    }
    if (!canAskQuestion) {
      submissionInFlightRef.current = false;
      // 需要登录才能继续提问
      requestLogin();
      return;
    }
    
    // 🔥 检查用户积分是否足够（仅对已登录用户）
    if (user) {
      let currentCredits = userCredits;
      
      // 如果积分还没加载，先尝试获取
      if (currentCredits === null) {
        currentCredits = await fetchUserCredits();
      }
      
      // 如果获取到积分且积分不足，显示提示框
      if (currentCredits !== null && currentCredits < creditCost) {
        submissionInFlightRef.current = false;
        setShowInsufficientCreditsDialog(true);
        // 📊 埋点：积分不足
        askAIEvents.insufficientCredits(currentCredits, creditCost);
        return;
      }
      
      // 如果积分还是 null（网络问题），允许继续提交让后端检查
    }
    
    setShowSuggestions(false);
    
    // 📊 埋点：发送问题（预设问题）
    const nextQuestionNumber = userMessageCount + 1;
    const isFreeQuestion = !user && nextQuestionNumber <= FREE_QUESTIONS_LIMIT;
    askAIEvents.questionSent(
      nextQuestionNumber,
      isFreeQuestion,
      user ? 'logged_in' : 'guest'
    );
    
    requestTypeRef.current = 'standard';
    setPendingRequestType('standard');
    void append({
      role: 'user',
      content: question,
    }).catch((appendError) => {
      submissionInFlightRef.current = false;
      console.error('🚨 [AstroChat] 引导问题发送失败:', appendError);
    });
  };

  // 外部触发的自动提问：在对话打开时、且 key 发生变化时触发发送。
  useEffect(() => {
    if (!open) return;
    if (!autoSendQuestion) return;
    if (!autoSendQuestionKey || autoSendQuestionKey <= 0) return;
    if (lastAutoSentKeyRef.current === autoSendQuestionKey) return;

    lastAutoSentKeyRef.current = autoSendQuestionKey;
    handleSuggestedQuestionClick(autoSendQuestion);
  }, [open, autoSendQuestion, autoSendQuestionKey, handleSuggestedQuestionClick]);

  // 登录完成后自动接续发送登录前被 401 拦下的问题，避免用户登录后面对空白聊天框流失
  useEffect(() => {
    if (!open || !user || isLoading || submissionInFlightRef.current) {
      return;
    }
    if (messages.some((m) => m.role === 'assistant')) {
      return;
    }
    const pending = consumePendingAiQuestion();
    if (!pending) return;

    submissionInFlightRef.current = true;
    setShowSuggestions(false);
    const resumeCost =
      pending.requestType === 'city_comparison_report'
        ? CITY_COMPARISON_REPORT_CREDIT_COST
        : creditCost;

    void (async () => {
      try {
        let currentCredits = userCredits;
        if (currentCredits === null) {
          currentCredits = await fetchUserCredits();
        }
        if (currentCredits !== null && currentCredits < resumeCost) {
          submissionInFlightRef.current = false;
          setShowInsufficientCreditsDialog(true);
          askAIEvents.insufficientCredits(currentCredits, resumeCost);
          return;
        }
        requestTypeRef.current = pending.requestType;
        setPendingRequestType(pending.requestType);
        askAIEvents.questionSent(userMessageCount + 1, false, 'logged_in');
        // If the user logged in inline (without page reload), remove the failed 401 duplicate user bubble first
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === 'user' && last.content.trim() === pending.question) {
            return prev.slice(0, -1);
          }
          return prev;
        });
        await append({
          role: 'user',
          content: pending.question,
        });
      } catch {
        submissionInFlightRef.current = false;
      }
    })();
  }, [
    open,
    user,
    isLoading,
    messages,
    userCredits,
    creditCost,
    fetchUserCredits,
    userMessageCount,
    setMessages,
    append,
  ]);

  // Ask Other：在对话打开时、且 key 发生变化时覆盖输入框，不自动发送
  useEffect(() => {
    if (!open) return;
    if (!askOtherPrefillText) return;
    if (!askOtherPrefillKey || askOtherPrefillKey <= 0) return;
    if (lastAskOtherKeyRef.current === askOtherPrefillKey) return;

    lastAskOtherKeyRef.current = askOtherPrefillKey;

    // useChat 没有直接的 setInput，这里复用 handleInputChange 来覆盖 textarea 的 value
    const syntheticEvent = {
      target: {
        value: askOtherPrefillText,
      },
    };

    handleInputChange(syntheticEvent as any);
    setPendingRequestType(askOtherRequestType || 'standard');

    // 移动端 focus 可能触发浏览器自动滚动到输入框附近，导致欢迎区/建议区高度看起来变窄
    // 这里尝试用 preventScroll 保持当前滚动位置不被打断。
    setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      try {
        (el as any).focus?.({ preventScroll: true });
      } catch {
        el.focus();
      }
    }, 0);
  }, [open, askOtherPrefillText, askOtherPrefillKey, askOtherRequestType, handleInputChange]);

  // 聊天内容组件（复用）
  const chatContent = (
    <>
      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto px-4 py-4 pb-6" ref={scrollRef}>
        <div className="space-y-4">
            {messages.length === 0 && showSuggestions && (
              <div className="space-y-6 py-8">
                <div className="flex flex-col items-center gap-4">
                  <div className="size-16 rounded-full bg-gradient-to-br from-yellow-400 to-orange-500 flex items-center justify-center">
                    <Sparkles className="size-8 text-white" />
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-medium text-white mb-2">
                      {t('welcome_title')}
                    </p>
                    <p className="text-sm text-gray-400 flex items-center justify-center gap-1">
                      {t('welcome_subtitle')}
                      <Sparkles className="size-4 text-yellow-400" />
                    </p>
                  </div>
                </div>

                {/* 预设问题 */}
                <div className="space-y-2">
                  {suggestedQuestions.map((question, index) => (
                    <button
                      key={index}
                      onClick={() => handleSuggestedQuestionClick(question)}
                      className="w-full text-left px-4 py-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white text-sm transition-all hover:border-purple-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
                      disabled={!canAskQuestion}
                    >
                      "{question}"
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 聊天消息 */}
            {messages.map((message) => {
              const suggestions = followUpSuggestions[message.id] || [];
              return (
                <div key={message.id}>
                  <div
                    className={cn(
                      "flex gap-3",
                      message.role === 'user' ? 'justify-end' : 'justify-start'
                    )}
                  >
                    {message.role === 'assistant' && (
                      <div className="size-8 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center flex-shrink-0">
                        <Sparkles className="size-4 text-white" />
                      </div>
                    )}
                    <div
                      className={cn(
                        "min-w-0 max-w-[80%] rounded-2xl px-4 py-3",
                        message.role === 'user'
                          ? 'bg-purple-600 text-white'
                          : 'bg-white/10 text-gray-100 border border-white/10'
                      )}
                    >
                      {message.role === 'assistant'
                        ? <ChatMessageContent content={message.content} />
                        : <div className="whitespace-pre-wrap break-words">{message.content}</div>}
                    </div>
                    {message.role === 'user' && (
                      <div className="size-8 rounded-full bg-gray-700 flex items-center justify-center flex-shrink-0">
                        <MessageCircle className="size-4 text-white" />
                      </div>
                    )}
                  </div>
                  
                  {/* 追问建议按钮 - 只在 AI 回答后显示 */}
                  {message.role === 'assistant' && suggestions.length > 0 && !isLoading && (
                    <div className="mt-4 w-full min-w-0 sm:ml-11 sm:w-auto">
                      <div className="mb-2 px-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-purple-300">
                          {t('follow_up_title')}
                        </p>
                      </div>
                      <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
                        {suggestions.map((suggestion, index) => (
                          <Button
                            key={index}
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              void handleSuggestedQuestionClick(suggestion);
                              // 清除该消息的追问建议，避免重复显示
                              setFollowUpSuggestions(prev => {
                                const next = { ...prev };
                                delete next[message.id];
                                return next;
                              });
                            }}
                            className="h-auto min-h-9 w-full min-w-0 whitespace-normal break-words border-white/20 bg-white/5 px-3 py-2 text-left text-xs leading-5 text-gray-200 hover:bg-white/10 hover:text-white sm:h-8 sm:w-auto sm:whitespace-nowrap sm:py-1.5 sm:text-center sm:leading-normal"
                          >
                            {suggestion}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* 加载状态 */}
            {isLoading && (
              <div className="flex gap-3 justify-start">
                <div className="size-8 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center flex-shrink-0">
                  <Sparkles className="size-4 text-white" />
                </div>
                <div className="min-w-0 max-w-[calc(100%-2.75rem)] rounded-2xl border border-white/10 bg-white/10 px-3.5 py-3 sm:px-4">
                  <div className="flex flex-col gap-1.5">
                    <p className="text-xs font-medium leading-5 text-purple-200 animate-pulse">
                      {t(analysisStatusKey)}
                    </p>
                    <p className="text-[11px] leading-4 text-gray-400">
                      {t('analysis_wait_note')}
                    </p>
                    <div className="mt-0.5 flex gap-1" aria-label={t(analysisStatusKey)}>
                      <div className="size-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <div className="size-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <div className="size-2 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 错误提示 - 不显示 401/402 错误（这些是业务提示，不是错误） */}
            {error && (() => {
              const errorMessage = error.message || '';
              // 检查是否是业务提示错误（401/402），如果是则不显示
              const isBusinessPrompt = 
                errorMessage.includes('auth_required') ||
                errorMessage.includes('insufficient_credits') ||
                errorMessage.includes('Please sign in') ||
                errorMessage.includes('sign in first') ||
                errorMessage.includes('Insufficient credits') ||
                errorMessage.includes('积分不足');
              
              // 只显示真正的系统错误
              if (!isBusinessPrompt) {
                return (
                  <div className="bg-red-500/10 border border-red-500/50 text-red-400 rounded-lg px-4 py-3 text-sm">
                    {errorMessage || t('generic_error')}
                  </div>
                );
              }
              return null;
            })()}

            {/* 登录提示 - 当免费问题用完后显示 */}
            {/* 🔥 修复：恢复登录按钮显示，当未登录且免费问题用完后显示 */}
            {!user && userMessageCount >= FREE_QUESTIONS_LIMIT && (
              <div className="bg-gradient-to-r from-purple-500/20 to-pink-500/20 border border-purple-500/50 text-white rounded-lg px-4 py-4 text-sm">
                <div className="flex items-start gap-3">
                  <Sparkles className="size-5 text-purple-400 flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-medium mb-1">{t('continue_title')}</p>
                    <p className="text-gray-300 text-xs mb-3">
                      {t('continue_description')}
                    </p>
                    <Button
                      onClick={() => {
                        requestLogin();
                      }}
                      className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white text-xs"
                    >
                      {t('sign_in_continue')}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

      {/* 输入框 - 固定在底部 */}
      <form onSubmit={onSubmit} className="pt-4 border-t border-white/10 px-4 pb-4 bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 flex-shrink-0">
          {!synastryData && <ChatCitySelector cities={selectedCities} onChange={setSelectedCities} locale={locale} disabled={isLoading} />}
          {/* 未登录且免费问题用尽时的提示 */}
          {!user && !canAskQuestion && (
            <div className="mb-3 p-3 bg-yellow-500/10 border border-yellow-500/30 rounded-lg text-yellow-400 text-xs text-center">
              {t('sign_in_notice')}
            </div>
          )}
          {/* 已登录用户显示积分消耗说明 */}
          {user && (
            <div className="mb-3 flex items-center justify-center gap-2 p-2 bg-blue-500/10 border border-blue-500/30 rounded-lg text-blue-400 text-xs">
              <Coins className="size-3.5" />
              <span>
                {userCredits !== null && (
                  <span className="font-semibold">{t('credits_label', { credits: userCredits })} | </span>
                )}
                {effectiveCreditCost === 1 
                  ? t('credit_cost_notice_singular', { credits: effectiveCreditCost })
                  : t('credit_cost_notice', { credits: effectiveCreditCost })
                }
              </span>
            </div>
          )}
          <div className="flex gap-2">
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={handleInputChange}
              placeholder={
                !user && !canAskQuestion
                  ? t('sign_in_placeholder')
                  : t('question_placeholder')
              }
              className="min-h-[60px] max-h-[120px] resize-none bg-white/5 border-white/20 text-white placeholder:text-gray-500 focus:border-purple-500 focus:ring-purple-500 disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={isLoading || (!user && !canAskQuestion)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  onSubmit(e);
                }
              }}
            />
            <Button
              type="submit"
              disabled={isLoading || !input.trim() || (!user && !canAskQuestion)}
              className="bg-gradient-to-br from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white px-6 flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <div className="size-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Send className="size-5" />
              )}
            </Button>
          </div>
        </form>
    </>
  );

  // 桌面端使用 Dialog
  if (isDesktop) {
    return (
      <>
        <Dialog open={open} onOpenChange={onOpenChange}>
          <DialogContent className="max-w-2xl h-[80vh] flex flex-col bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 border border-white/10 backdrop-blur-xl">
            <DialogHeader className="pb-4 border-b border-white/10">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center">
                    <Sparkles className="size-5 text-white" />
                  </div>
                  <div>
                    <DialogTitle className="text-xl font-bold text-white">
                      Astro Chat
                    </DialogTitle>
                    <DialogDescription className="text-sm text-gray-400">
                      {t('header_subtitle')}
                    </DialogDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleHistoryClick()}
                    className="text-sm font-medium whitespace-nowrap rounded-full border border-purple-400/50 bg-purple-500/15 px-3.5 py-1.5 text-purple-100 hover:bg-purple-500/25 hover:text-white transition-colors"
                  >
                    {t('view_history')}
                  </button>
                  {messages.length > 0 && (
                    <Button
                      onClick={() => void handleDownloadChat()}
                      variant="outline"
                      size="sm"
                      className="border-white/20 text-white hover:bg-white/10"
                      title={t('download_chat')}
                    >
                      <Download className="size-4 mr-2" />
                      {t('download_chat')}
                    </Button>
                  )}
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-green-400">
                  <div className="size-2 rounded-full bg-green-400 animate-pulse" />
                  <span>
                    {synastryData
                      ? `Synastry · ${chartData.birthData.location} & partner`
                      : `Chart for: ${chartData.birthData.location}`}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {user && userCredits !== null && (
                    <div className="text-xs text-blue-400 bg-blue-400/10 px-3 py-1 rounded-full border border-blue-400/20">
                      {t('credits_label', { credits: userCredits })}
                    </div>
                  )}
                  {/* 暂时隐藏使用次数提醒 */}
                  {false && !user && (
                    <div className="text-xs text-yellow-400 bg-yellow-400/10 px-3 py-1 rounded-full border border-yellow-400/20">
                      {remainingFreeQuestions > 0 
                        ? `Free: ${remainingFreeQuestions} question${remainingFreeQuestions > 1 ? 's' : ''} left`
                        : 'Sign in to continue with credits'}
                    </div>
                  )}
                </div>
              </div>
              {/* 免责声明 - 标题栏下方 */}
              <div className="mt-3 pt-3 border-t border-white/5">
                <p className="text-xs text-gray-400 leading-relaxed text-center">
                  {t('disclaimer')}
                </p>
              </div>
            </DialogHeader>
            {chatContent}
          </DialogContent>
        </Dialog>

        {/* 价格弹窗 */}
        {pricingData && (
          <PricingModal
            open={showPricingModal}
            onOpenChange={setShowPricingModal}
            pricing={pricingData}
            preferredProductId={pricingPreferredProductId}
            onSuccess={() => {
              fetchUserCredits();
            }}
          />
        )}

        {/* History 升级提示弹窗 - 桌面端 */}
        <Dialog
          open={showHistoryUpgradeDialog}
          onOpenChange={setShowHistoryUpgradeDialog}
        >
          <DialogContent className="max-w-lg w-[calc(100%-2rem)] mx-4 bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 border border-white/10 backdrop-blur-xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="text-xl sm:text-2xl font-bold text-white">
                {tHistory('title')}
              </DialogTitle>
              <DialogDescription className="text-sm sm:text-base text-gray-300 mt-2 sm:mt-3 leading-relaxed">
                {tHistory('pro_required')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-end mt-6 sm:mt-8">
              <Button
                variant="outline"
                onClick={() => setShowHistoryUpgradeDialog(false)}
                className="border-white/20 text-white hover:bg-white/10 px-6 py-2.5 w-full sm:w-auto"
              >
                {tHistory('close')}
              </Button>
              <Button
                onClick={async () => {
                  setShowHistoryUpgradeDialog(false);
                  if (!pricingData) {
                    await fetchPricingData();
                  }
                  setPricingPreferredProductId('professional');
                  setShowPricingModal(true);
                  paymentEvents.pricingModalOpened('other');
                }}
                className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white px-6 py-2.5 w-full sm:w-auto"
              >
                {tHistory('view_plans')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* 积分不足提示框 - 桌面端和移动端都使用 Dialog，居中显示 */}
        <Dialog open={showInsufficientCreditsDialog} onOpenChange={setShowInsufficientCreditsDialog}>
          <DialogContent className="max-w-lg w-[calc(100%-2rem)] mx-4 bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 border border-white/10 backdrop-blur-xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="text-xl sm:text-2xl font-bold text-white">
                {t('insufficient_credits_title')}
              </DialogTitle>
              <DialogDescription className="text-sm sm:text-base text-gray-300 mt-2 sm:mt-3 leading-relaxed">
                {t('insufficient_credits_message')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-end mt-6 sm:mt-8">
              <Button
                variant="outline"
                onClick={() => setShowInsufficientCreditsDialog(false)}
                className="border-white/20 text-white hover:bg-white/10 px-6 py-2.5 w-full sm:w-auto"
              >
                {t('insufficient_credits_close')}
              </Button>
              <Button
                onClick={async () => {
                  setShowInsufficientCreditsDialog(false);
                  // 先获取定价数据（如果还没有）
                  if (!pricingData) {
                    await fetchPricingData();
                  }
                  // 打开价格弹窗，默认定位到 Standard（$9.9）
                  setPricingPreferredProductId('standard');
                  setShowPricingModal(true);
                  // 📊 埋点：打开价格弹窗（由积分不足触发）
                  paymentEvents.pricingModalOpened('insufficient_credits');
                }}
                className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white px-6 py-2.5 w-full sm:w-auto"
              >
                {t('insufficient_credits_upgrade')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  // 移动端使用 Drawer
  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="max-h-[85vh] bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 border-t border-white/10 backdrop-blur-xl flex flex-col">
          <DrawerHeader className="pb-3 border-b border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="size-8 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center">
                  <Sparkles className="size-4 text-white" />
                </div>
                <div>
                    <DrawerTitle className="text-lg font-bold text-white">
                    Astro Chat
                  </DrawerTitle>
                  <p className="text-xs text-gray-400">
                    {t('header_subtitle')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleHistoryClick()}
                  className="text-xs font-medium rounded-full border border-purple-400/50 bg-purple-500/15 px-2.5 py-1 text-purple-100 hover:bg-purple-500/25 hover:text-white transition-colors max-w-[104px] truncate"
                >
                  {t('view_history')}
                </button>
                {messages.length > 0 && (
                  <Button
                    onClick={() => void handleDownloadChat()}
                    variant="outline"
                    size="sm"
                    className="border-white/20 text-white hover:bg-white/10 text-xs px-2 py-1 h-auto"
                    title={t('download_chat')}
                  >
                    <Download className="size-3 mr-1" />
                    <span className="hidden sm:inline">{t('download_chat')}</span>
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-xs text-green-400">
                <div className="size-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="truncate max-w-[120px]">
                  {synastryData
                    ? `Synastry · ${chartData.birthData.location}`
                    : `Chart for: ${chartData.birthData.location}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {user && userCredits !== null && (
                  <div className="text-xs text-blue-400 bg-blue-400/10 px-2 py-0.5 rounded-full border border-blue-400/20">
                    {t('credits_label', { credits: userCredits })}
                  </div>
                )}
                {/* 暂时隐藏使用次数提醒 */}
                {false && !user && (
                  <div className="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded-full border border-yellow-400/20">
                    {remainingFreeQuestions > 0 
                      ? `Free: ${remainingFreeQuestions} left`
                      : 'Sign in'}
                  </div>
                )}
              </div>
            </div>
            {/* 免责声明 - 标题栏下方（移动端） */}
            <div className="mt-2 pt-2 border-t border-white/5">
              <p className="text-xs text-gray-400 leading-relaxed text-center">
                {t('disclaimer')}
              </p>
            </div>
          </DrawerHeader>
          <div className="flex-1 overflow-y-auto flex flex-col min-h-0">
            {chatContent}
          </div>
        </DrawerContent>
      </Drawer>

      {/* 价格弹窗 */}
      {pricingData && (
          <PricingModal
          open={showPricingModal}
          onOpenChange={setShowPricingModal}
          pricing={pricingData}
            preferredProductId={pricingPreferredProductId}
          onSuccess={() => {
            fetchUserCredits();
          }}
        />
      )}

        <Dialog
          open={showHistoryUpgradeDialog}
          onOpenChange={setShowHistoryUpgradeDialog}
        >
          <DialogContent className="max-w-lg w-[calc(100%-2rem)] mx-4 bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 border border-white/10 backdrop-blur-xl p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle className="text-xl sm:text-2xl font-bold text-white">
                {tHistory('title')}
              </DialogTitle>
              <DialogDescription className="text-sm sm:text-base text-gray-300 mt-2 sm:mt-3 leading-relaxed">
                {tHistory('pro_required')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-end mt-6 sm:mt-8">
              <Button
                variant="outline"
                onClick={() => setShowHistoryUpgradeDialog(false)}
                className="border-white/20 text-white hover:bg-white/10 px-6 py-2.5 w-full sm:w-auto"
              >
                {tHistory('close')}
              </Button>
              <Button
                onClick={async () => {
                  setShowHistoryUpgradeDialog(false);
                  if (!pricingData) {
                    await fetchPricingData();
                  }
                  setPricingPreferredProductId('professional');
                  setShowPricingModal(true);
                  paymentEvents.pricingModalOpened('other');
                }}
                className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white px-6 py-2.5 w-full sm:w-auto"
              >
                {tHistory('view_plans')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

      {/* 积分不足提示框 - 桌面端和移动端都使用 Dialog，居中显示 */}
      <Dialog open={showInsufficientCreditsDialog} onOpenChange={setShowInsufficientCreditsDialog}>
        <DialogContent className="max-w-lg w-[calc(100%-2rem)] mx-4 bg-gradient-to-br from-purple-900/20 via-gray-900/95 to-gray-900/95 border border-white/10 backdrop-blur-xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-xl sm:text-2xl font-bold text-white">
              {t('insufficient_credits_title')}
            </DialogTitle>
            <DialogDescription className="text-sm sm:text-base text-gray-300 mt-2 sm:mt-3 leading-relaxed">
              {t('insufficient_credits_message')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-end mt-6 sm:mt-8">
            <Button
              variant="outline"
              onClick={() => setShowInsufficientCreditsDialog(false)}
              className="border-white/20 text-white hover:bg-white/10 px-6 py-2.5 w-full sm:w-auto"
            >
              {t('insufficient_credits_close')}
            </Button>
            <Button
              onClick={async () => {
                setShowInsufficientCreditsDialog(false);
                // 先获取定价数据（如果还没有）
                if (!pricingData) {
                  await fetchPricingData();
                }
                // 打开价格弹窗，默认定位到 Standard（$9.9）
                setPricingPreferredProductId('standard');
                setShowPricingModal(true);
                // 📊 埋点：打开价格弹窗（由积分不足触发）
                paymentEvents.pricingModalOpened('insufficient_credits');
              }}
              className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white px-6 py-2.5 w-full sm:w-auto"
            >
              {t('insufficient_credits_upgrade')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
