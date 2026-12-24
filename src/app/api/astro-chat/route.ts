import {
  streamText,
} from "ai";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { respErr } from "@/lib/resp";
import {
  formatChartContext,
  formatNatalContext,
  formatRisingSignContext,
  formatSynastryContext,
  getSystemPrompt,
  getSynastrySystemPrompt,
  type NatalPayloadForAI,
  type RisingSignPayloadForAI,
  type SynastryPayloadForAI,
} from "@/lib/astro-format";
import { getUserUuid } from "@/services/user";
import { getUserCredits, decreaseCredits, CreditsTransType } from "@/services/credit";
import { getAIChatCreditCost } from "@/services/config";
import {
  countRecentGuestTrialsByIpHash,
  recordAiChatEvent,
} from "@/models/ai-chat-event";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { resolveChatLanguage } from "@/lib/chat-language";
import { chatCitiesSchema, formatSelectedCityEvidence, type ChatCity } from "@/lib/chat-city-context";

const ASTRO_CHAT_MODEL =
  process.env.DEEPSEEK_ASTRO_CHAT_MODEL ||
  process.env.ASTRO_CHAT_MODEL ||
  "deepseek-v4-flash";
const GUEST_TRIAL_COOKIE_NAME = "ac_guest_trial";
const GUEST_TRIAL_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days
const GUEST_TRIAL_IP_DAILY_LIMIT = 2;

function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "";
}

async function hashGuestIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(`astrocarto-guest:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `guest:${hex}`;
}

function hasGuestTrialCookie(req: Request): boolean {
  const cookieHeader = req.headers.get("cookie") || "";
  return cookieHeader
    .split(";")
    .some((part) => part.trim().startsWith(`${GUEST_TRIAL_COOKIE_NAME}=1`));
}

function buildGuestTrialSetCookie(req: Request): string {
  const isHttps = req.url.startsWith("https://");
  return `${GUEST_TRIAL_COOKIE_NAME}=1; Path=/; Max-Age=${GUEST_TRIAL_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${isHttps ? "; Secure" : ""}`;
}
const CITY_COMPARISON_REPORT_CREDIT_COST = 50;
const RISING_SIGN_DEEP_REPORT_CREDIT_COST = 50;
const SYNASTRY_DEEP_REPORT_CREDIT_COST = 50;
const NATAL_DEEP_REPORT_CREDIT_COST = 50;
// Paid city-comparison reports can justify a longer reasoning pass. Standard
// chat must produce visible text promptly, so it uses the streaming path below.
const THINKING_ATTEMPT_TIMEOUT_MS = 45_000;
const RECOVERY_ATTEMPT_TIMEOUT_MS = 20_000;
const STANDARD_CHAT_MAX_TOKENS = 4_800;
const STANDARD_CHAT_RECOVERY_MAX_TOKENS = 1_600;
const STANDARD_CHAT_STREAM_MAX_TOKENS = 2_200;
const STANDARD_CHAT_FIRST_TEXT_TIMEOUT_MS = 18_000;
const CITY_COMPARISON_REPORT_MAX_TOKENS = 5_200;
const CITY_COMPARISON_REPORT_RECOVERY_MAX_TOKENS = 2_400;
// The first answer keeps DeepSeek thinking enabled for quality. A failed or
// empty thinking attempt recovers with a concise non-thinking answer before
// moving to the independent Kie provider.
const DEEPSEEK_THINKING_ATTEMPT_ORDER = ["enabled", "disabled"] as const;
type DeepSeekThinkingMode = (typeof DEEPSEEK_THINKING_ATTEMPT_ORDER)[number];

function createDeepSeekForThinking(thinkingMode: DeepSeekThinkingMode) {
  return createDeepSeek({
    // DeepSeek V4 defaults to thinking. The SDK adapter does not expose this
    // vendor option, so pass it through its HTTP transport for each attempt.
    fetch: async (input, init) => {
      if (typeof init?.body !== "string") {
        return fetch(input, init);
      }

      try {
        const requestBody = JSON.parse(init.body) as Record<string, unknown>;
        return fetch(input, {
          ...init,
          body: JSON.stringify({
            ...requestBody,
            thinking: { type: thinkingMode },
          }),
        });
      } catch {
        return fetch(input, init);
      }
    },
  });
}

const deepseekWithThinking = createDeepSeekForThinking("enabled");
const deepseekWithoutThinking = createDeepSeekForThinking("disabled");

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type GeneratedAnswer = {
  text: string;
  provider: "deepseek" | "kie";
  model: string;
};

type AIStreamPart = {
  type: string;
  textDelta?: string;
  finishReason?: string;
  error?: unknown;
};

type StartedDeepSeekStream = {
  firstText: string;
  iterator: AsyncIterator<AIStreamPart>;
  result: ReturnType<typeof streamText>;
  timeout: ReturnType<typeof withTimeoutSignal>;
  startedAt: number;
  firstTextAt: number;
  trace: ChatTrace;
};

type ChatTrace = {
  id: string;
  requestType:
    | "standard"
    | "city_comparison_report"
    | "rising_sign_deep_report"
    | "synastry_deep_report"
    | "natal_deep_report"
    | "unknown";
  startedAt: number;
  userUuid?: string;
};

function getErrorKind(error: unknown) {
  const message = String(error || "").toLowerCase();
  if (message.includes("abort") || message.includes("timeout")) return "timeout";
  if (message.includes("auth") || message.includes("api key") || message.includes("unauthorized")) {
    return "authentication";
  }
  if (message.includes("empty response") || message.includes("without final text")) {
    return "empty_response";
  }
  if (message.includes("network") || message.includes("fetch failed")) return "network";
  return "provider_error";
}

function asTelemetryNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function scheduleAiChatTelemetry(
  trace: ChatTrace,
  event: string,
  fields: Record<string, unknown>,
) {
  const task = recordAiChatEvent({
    traceId: trace.id,
    userUuid: trace.userUuid,
    requestType: trace.requestType,
    event,
    provider: typeof fields.provider === "string" ? fields.provider : undefined,
    model: typeof fields.model === "string" ? fields.model : undefined,
    thinking: typeof fields.thinking === "string" ? fields.thinking : undefined,
    delivery: typeof fields.delivery === "string" ? fields.delivery : undefined,
    attempt: asTelemetryNumber(fields.attempt),
    creditCost: asTelemetryNumber(fields.creditCost),
    elapsedMs: Date.now() - trace.startedAt,
    firstTextLatencyMs: asTelemetryNumber(fields.firstTextLatencyMs),
    providerLatencyMs: asTelemetryNumber(fields.latencyMs),
    promptTokens: asTelemetryNumber(fields.promptTokens),
    completionTokens: asTelemetryNumber(fields.completionTokens),
    totalTokens: asTelemetryNumber(fields.totalTokens),
    textCharacters: asTelemetryNumber(fields.textCharacters),
    errorKind: fields.error ? getErrorKind(fields.error) : undefined,
  }).catch((error) => {
    // Telemetry must never make the paid chat path unavailable.
    console.warn("[Astro Chat] telemetry write skipped", getErrorSummary(error));
  });

  try {
    // Keep telemetry outside the response critical path in Workers. The same
    // promise still runs normally in local Next.js development.
    getCloudflareContext().ctx.waitUntil(task);
  } catch {
    void task;
  }
}

function logChatEvent(trace: ChatTrace, event: string, fields: Record<string, unknown> = {}) {
  const elapsedMs = Date.now() - trace.startedAt;
  console.info("[Astro Chat]", JSON.stringify({
    event,
    traceId: trace.id,
    requestType: trace.requestType,
    elapsedMs,
    ...fields,
  }));
  scheduleAiChatTelemetry(trace, event, fields);
}

function getErrorSummary(error: unknown) {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`.slice(0, 500);
  }

  return String(error).slice(0, 500);
}

function normalizeModelText(value: string, options: { trim?: boolean } = {}) {
  const shouldTrim = options.trim !== false;
  const original = shouldTrim ? value.trim() : value;
  const hadHtml = /<\/?[a-z][^>]*>/i.test(original);

  if (!hadHtml) {
    return { text: original, hadHtml: false };
  }

  // Model output is displayed as text, not HTML. Normalize the occasional
  // HTML-formatted provider response before it reaches the chat or history.
  const text = original
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|section|article|h[1-6]|li|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n");

  return { text: shouldTrim ? text.trim() : text, hadHtml: true };
}

function withTimeoutSignal(timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  return {
    signal: controller.signal,
    dispose: () => clearTimeout(timeout),
  };
}

async function generateWithDeepSeek(
  messages: ChatMessage[],
  maxTokens: number,
  timeoutMs: number,
  trace: ChatTrace,
  attempt: number,
  thinkingMode: DeepSeekThinkingMode,
) {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error("DEEPSEEK_API_KEY not configured");
  }

  const timeout = withTimeoutSignal(timeoutMs);
  const startedAt = Date.now();
  let firstTextAt: number | null = null;
  let reasoningCharacters = 0;
  let finishReason: string | null = null;

  try {
    logChatEvent(trace, "provider_started", {
      provider: "deepseek",
      model: ASTRO_CHAT_MODEL,
      attempt,
      thinking: thinkingMode,
      maxTokens,
      timeoutMs,
    });

    const result = streamText({
      model: (thinkingMode === "enabled" ? deepseekWithThinking : deepseekWithoutThinking)(ASTRO_CHAT_MODEL),
      messages,
      maxTokens,
      // DeepSeek ignores temperature in thinking mode. Set it only for the
      // concise recovery request where the option is supported.
      ...(thinkingMode === "disabled" ? { temperature: 0.5 } : {}),
      maxRetries: 0,
      abortSignal: timeout.signal,
    });
    let text = "";

    for await (const part of result.fullStream) {
      if (part.type === "text-delta") {
        if (firstTextAt === null) {
          firstTextAt = Date.now();
        }
        text += part.textDelta;
      } else if (part.type === "reasoning") {
        reasoningCharacters += part.textDelta.length;
      } else if (part.type === "step-finish" || part.type === "finish") {
        finishReason = part.finishReason;
      } else if (part.type === "error") {
        throw part.error;
      }
    }

    const [usage, response, warnings] = await Promise.all([
      result.usage,
      result.response,
      result.warnings,
    ]);

    const normalized = normalizeModelText(text);

    logChatEvent(trace, normalized.text ? "provider_completed" : "provider_empty", {
      provider: "deepseek",
      model: response.modelId || ASTRO_CHAT_MODEL,
      providerResponseId: response.id,
      attempt,
      thinking: thinkingMode,
      timeoutMs,
      finishReason,
      latencyMs: Date.now() - startedAt,
      firstTextLatencyMs: firstTextAt === null ? null : firstTextAt - startedAt,
      textCharacters: normalized.text.length,
      htmlNormalized: normalized.hadHtml,
      reasoningCharacters,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      warningCount: warnings?.length || 0,
    });

    if (!normalized.text) {
      throw new Error(`DeepSeek returned an empty response (finish_reason=${finishReason || "unknown"})`);
    }

    return normalized.text;
  } catch (error) {
    logChatEvent(trace, "provider_failed", {
      provider: "deepseek",
      model: ASTRO_CHAT_MODEL,
      attempt,
      thinking: thinkingMode,
      timeoutMs,
      latencyMs: Date.now() - startedAt,
      error: getErrorSummary(error),
    });
    throw error;
  } finally {
    timeout.dispose();
  }
}

/**
 * Starts a standard chat response and waits only until DeepSeek has produced
 * the first final-text delta. Reasoning is deliberately disabled for this
 * path: it is not user-visible and can otherwise keep the chat blank for a
 * long time. Nothing is charged until the streamed answer finishes.
 */
async function startStandardDeepSeekStream(
  messages: ChatMessage[],
  trace: ChatTrace,
): Promise<StartedDeepSeekStream> {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error("DEEPSEEK_API_KEY not configured");
  }

  const timeout = withTimeoutSignal(STANDARD_CHAT_FIRST_TEXT_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    logChatEvent(trace, "provider_started", {
      provider: "deepseek",
      model: ASTRO_CHAT_MODEL,
      attempt: 1,
      thinking: "disabled",
      maxTokens: STANDARD_CHAT_STREAM_MAX_TOKENS,
      timeoutMs: STANDARD_CHAT_FIRST_TEXT_TIMEOUT_MS,
      delivery: "streaming",
    });

    const result = streamText({
      model: deepseekWithoutThinking(ASTRO_CHAT_MODEL),
      messages,
      maxTokens: STANDARD_CHAT_STREAM_MAX_TOKENS,
      temperature: 0.5,
      maxRetries: 0,
      abortSignal: timeout.signal,
    });
    const iterator = result.fullStream[Symbol.asyncIterator]() as AsyncIterator<AIStreamPart>;

    while (true) {
      const next = await iterator.next();
      if (next.done) {
        throw new Error("DeepSeek completed without final text");
      }

      const part = next.value;
      if (part.type === "error") {
        throw part.error || new Error("DeepSeek streaming request failed");
      }

      if (part.type === "text-delta" && part.textDelta) {
        const normalized = normalizeModelText(part.textDelta, { trim: false });
        if (normalized.text.trim()) {
          const firstTextAt = Date.now();
          // This timer protects the wait for the first visible token only.
          // Keeping it active would abort an otherwise healthy stream at 18s.
          timeout.dispose();
          logChatEvent(trace, "first_text_ready", {
            provider: "deepseek",
            model: ASTRO_CHAT_MODEL,
            thinking: "disabled",
            firstTextLatencyMs: firstTextAt - startedAt,
            textCharacters: normalized.text.length,
          });
          return {
            firstText: normalized.text,
            iterator,
            result,
            timeout,
            startedAt,
            firstTextAt,
            trace,
          };
        }
      }
    }
  } catch (error) {
    timeout.dispose();
    logChatEvent(trace, "provider_failed", {
      provider: "deepseek",
      model: ASTRO_CHAT_MODEL,
      attempt: 1,
      thinking: "disabled",
      timeoutMs: STANDARD_CHAT_FIRST_TEXT_TIMEOUT_MS,
      latencyMs: Date.now() - startedAt,
      error: getErrorSummary(error),
    });
    throw error;
  }
}

function createStandardStreamResponse(
  started: StartedDeepSeekStream,
  userUuid: string | null,
  creditCost: number,
  setCookieHeader?: string,
) {
  const encoder = new TextEncoder();
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendText = (text: string) => {
        const normalized = normalizeModelText(text, { trim: false });
        if (normalized.text) {
          controller.enqueue(encoder.encode(`0:${JSON.stringify(normalized.text)}\n`));
          return normalized.text.length;
        }
        return 0;
      };

      void (async () => {
        let textCharacters = sendText(started.firstText);
        let reasoningCharacters = 0;
        let finishReason: string | null = null;

        try {
          while (true) {
            const next = await started.iterator.next();
            if (next.done) break;

            const part = next.value;
            if (part.type === "error") {
              throw part.error || new Error("DeepSeek streaming request failed");
            }
            if (part.type === "text-delta" && part.textDelta) {
              textCharacters += sendText(part.textDelta);
            } else if (part.type === "reasoning" && part.textDelta) {
              reasoningCharacters += part.textDelta.length;
            } else if (part.type === "step-finish" || part.type === "finish") {
              finishReason = part.finishReason || finishReason;
            }
          }

          const [usage, response, warnings] = await Promise.all([
            started.result.usage,
            started.result.response,
            started.result.warnings,
          ]);

          // A complete response is the only point at which a standard-chat
          // credit is settled. An interrupted stream remains free to the user.
          // Guest first-question trials skip credit deduction.
          if (userUuid && creditCost > 0) {
            await decreaseCredits({
              user_uuid: userUuid,
              trans_type: CreditsTransType.AIChat,
              credits: creditCost,
            });
          }

          logChatEvent(started.trace, "provider_completed", {
            provider: "deepseek",
            model: response.modelId || ASTRO_CHAT_MODEL,
            thinking: "disabled",
            finishReason,
            latencyMs: Date.now() - started.startedAt,
            firstTextLatencyMs: started.firstTextAt - started.startedAt,
            textCharacters,
            reasoningCharacters,
            promptTokens: usage.promptTokens,
            completionTokens: usage.completionTokens,
            totalTokens: usage.totalTokens,
            warningCount: warnings?.length || 0,
          });
          if (userUuid && creditCost > 0) {
            logChatEvent(started.trace, "credits_settled", {
              creditCost,
              provider: "deepseek",
              model: response.modelId || ASTRO_CHAT_MODEL,
              textCharacters,
            });
          }
          logChatEvent(started.trace, "request_completed", {
            provider: "deepseek",
            model: response.modelId || ASTRO_CHAT_MODEL,
            textCharacters,
            delivery: "streaming",
          });
          controller.close();
        } catch (error) {
          logChatEvent(started.trace, "stream_failed_no_charge", {
            provider: "deepseek",
            model: ASTRO_CHAT_MODEL,
            latencyMs: Date.now() - started.startedAt,
            textCharacters,
            cancelled,
            error: getErrorSummary(error),
          });
          controller.error(error);
        } finally {
          started.timeout.dispose();
        }
      })();
    },
    async cancel(reason) {
      cancelled = true;
      started.timeout.dispose();
      await started.iterator.return?.(reason);
      logChatEvent(started.trace, "stream_cancelled_no_charge", {
        provider: "deepseek",
        model: ASTRO_CHAT_MODEL,
        reason: String(reason || "client_cancelled").slice(0, 200),
      });
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Vercel-AI-Data-Stream": "v1",
    "X-Astro-Chat-Provider": "deepseek",
    "X-Astro-Chat-Model": ASTRO_CHAT_MODEL,
    "X-Astro-Chat-Trace-Id": started.trace.id,
  };
  if (setCookieHeader) {
    headers["Set-Cookie"] = setCookieHeader;
  }

  return new Response(stream, { headers });
}

function extractTextValue(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        if (part && typeof part === "object") {
          const record = part as { text?: unknown; content?: unknown };
          return extractTextValue(record.text) || extractTextValue(record.content);
        }
        return "";
      })
      .join("")
      .trim();
  }

  return "";
}

async function generateWithKie(messages: ChatMessage[], maxTokens: number, trace: ChatTrace) {
  const apiKey = process.env.KIE_AI_API_KEY;
  if (!apiKey || process.env.KIE_AI_FALLBACK_ENABLED === "false") {
    return null;
  }

  const configuredModel = process.env.KIE_AI_FALLBACK_MODEL || "gemini-2.5-flash";
  // Gemini 2.5 Flash is verified against this Kie account. Retain an explicit
  // configured model as the first choice, then fail over if Kie rejects it.
  const models = process.env.KIE_AI_FALLBACK_URL
    ? [configuredModel]
    : [...new Set([configuredModel, "gemini-2.5-flash"])];
  let lastError: unknown;

  for (const model of models) {
    const endpoint =
      process.env.KIE_AI_FALLBACK_URL ||
      `https://api.kie.ai/${model}/v1/chat/completions`;
    const timeoutMs = maxTokens === CITY_COMPARISON_REPORT_RECOVERY_MAX_TOKENS
      ? THINKING_ATTEMPT_TIMEOUT_MS
      : RECOVERY_ATTEMPT_TIMEOUT_MS;
    const timeout = withTimeoutSignal(timeoutMs);
    const startedAt = Date.now();

    try {
      logChatEvent(trace, "provider_started", {
        provider: "kie",
        model,
        maxTokens,
        timeoutMs,
      });

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: timeout.signal,
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxTokens,
          temperature: 0.5,
          stream: false,
        }),
      });

      if (!response.ok) {
        throw new Error(`Kie fallback request failed with status ${response.status}`);
      }

      const rawPayload = await response.text();
      let payload: {
        code?: number;
        msg?: string;
        choices?: Array<{
          message?: { content?: unknown };
          delta?: { content?: unknown };
          text?: unknown;
        }>;
        output_text?: unknown;
        data?: { choices?: Array<{ message?: { content?: unknown } }> };
      } | null = null;

      try {
        payload = JSON.parse(rawPayload);
      } catch {
        // Some compatible endpoints return plain text for non-streaming requests.
        payload = null;
      }

      if (payload?.code && payload.code >= 400) {
        throw new Error(`Kie rejected ${model}: ${payload.msg || `code ${payload.code}`}`);
      }

      const choice = payload?.choices?.[0];
      const rawText =
        extractTextValue(choice?.message?.content) ||
        extractTextValue(choice?.delta?.content) ||
        extractTextValue(choice?.text) ||
        extractTextValue(payload?.output_text) ||
        extractTextValue(payload?.data?.choices?.[0]?.message?.content) ||
        (!payload ? rawPayload.trim() : "");

      const normalized = normalizeModelText(rawText);

      if (!normalized.text) {
        throw new Error(`Kie ${model} returned an empty response`);
      }

      logChatEvent(trace, "provider_completed", {
        provider: "kie",
        model,
        timeoutMs,
        latencyMs: Date.now() - startedAt,
        textCharacters: normalized.text.length,
        htmlNormalized: normalized.hadHtml,
      });

      return { text: normalized.text, model };
    } catch (error) {
      lastError = error;
      logChatEvent(trace, "provider_failed", {
        provider: "kie",
        model,
        timeoutMs,
        latencyMs: Date.now() - startedAt,
        error: getErrorSummary(error),
      });
    } finally {
      timeout.dispose();
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Kie fallback failed");
}

async function generateReliableAnswer(
  messages: ChatMessage[],
  maxTokens: number,
  trace: ChatTrace,
): Promise<GeneratedAnswer> {
  let lastError: unknown;
  const isCityComparisonReport = maxTokens === CITY_COMPARISON_REPORT_MAX_TOKENS;

  for (const [index, thinkingMode] of DEEPSEEK_THINKING_ATTEMPT_ORDER.entries()) {
    const attempt = index + 1;
    const isRecoveryAttempt = thinkingMode === "disabled";
    const attemptMaxTokens = isRecoveryAttempt
      ? (isCityComparisonReport
        ? CITY_COMPARISON_REPORT_RECOVERY_MAX_TOKENS
        : STANDARD_CHAT_RECOVERY_MAX_TOKENS)
      : maxTokens;
    const attemptTimeoutMs = isRecoveryAttempt
      ? RECOVERY_ATTEMPT_TIMEOUT_MS
      : THINKING_ATTEMPT_TIMEOUT_MS;
    try {
      const text = await generateWithDeepSeek(
        messages,
        attemptMaxTokens,
        attemptTimeoutMs,
        trace,
        attempt,
        thinkingMode,
      );
      return { text, provider: "deepseek", model: ASTRO_CHAT_MODEL };
    } catch (error) {
      lastError = error;
      if (attempt < DEEPSEEK_THINKING_ATTEMPT_ORDER.length) {
        logChatEvent(trace, "provider_retry_scheduled", {
          provider: "deepseek",
          nextAttempt: attempt + 1,
          maxAttempts: DEEPSEEK_THINKING_ATTEMPT_ORDER.length,
          previousThinking: thinkingMode,
          nextThinking: DEEPSEEK_THINKING_ATTEMPT_ORDER[attempt],
          nextMaxTokens: DEEPSEEK_THINKING_ATTEMPT_ORDER[attempt] === "disabled"
            ? (isCityComparisonReport
              ? CITY_COMPARISON_REPORT_RECOVERY_MAX_TOKENS
              : STANDARD_CHAT_RECOVERY_MAX_TOKENS)
            : maxTokens,
          error: getErrorSummary(error),
        });
      }
    }
  }

  try {
    logChatEvent(trace, "fallback_started", {
      primaryProvider: "deepseek",
      fallbackProvider: "kie",
      fallbackMaxTokens: isCityComparisonReport
        ? CITY_COMPARISON_REPORT_RECOVERY_MAX_TOKENS
        : STANDARD_CHAT_RECOVERY_MAX_TOKENS,
    });
    const fallbackMaxTokens = isCityComparisonReport
      ? CITY_COMPARISON_REPORT_RECOVERY_MAX_TOKENS
      : STANDARD_CHAT_RECOVERY_MAX_TOKENS;
    const fallback = await generateWithKie(messages, fallbackMaxTokens, trace);
    if (fallback) {
      logChatEvent(trace, "fallback_recovered", {
        provider: "kie",
        model: fallback.model,
        textCharacters: fallback.text.length,
      });
      return { text: fallback.text, provider: "kie", model: fallback.model };
    }
  } catch (error) {
    lastError = error;
    logChatEvent(trace, "fallback_failed", {
      provider: "kie",
      error: getErrorSummary(error),
    });
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("No AI provider produced a response");
}

function createDataStreamResponse(
  answer: GeneratedAnswer,
  trace: ChatTrace,
  setCookieHeader?: string,
) {
  const encoder = new TextEncoder();
  const chunks = answer.text.match(/[\s\S]{1,180}/g) || [answer.text];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        // AI SDK data-stream text frame: preserves the existing useChat client contract.
        controller.enqueue(encoder.encode(`0:${JSON.stringify(chunk)}\n`));
      }
      controller.close();
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Vercel-AI-Data-Stream": "v1",
    "X-Astro-Chat-Provider": answer.provider,
    "X-Astro-Chat-Model": answer.model,
    "X-Astro-Chat-Trace-Id": trace.id,
  };
  if (setCookieHeader) {
    headers["Set-Cookie"] = setCookieHeader;
  }

  return new Response(stream, { headers });
}

async function settleChatCredits(
  userUuid: string | null,
  creditCost: number,
  answer: GeneratedAnswer,
  trace: ChatTrace,
) {
  if (!userUuid || creditCost <= 0) {
    return;
  }
  await decreaseCredits({
    user_uuid: userUuid,
    trans_type: CreditsTransType.AIChat,
    credits: creditCost,
  });
  logChatEvent(trace, "credits_settled", {
    creditCost,
    provider: answer.provider,
    model: answer.model,
    textCharacters: answer.text.length,
  });
}

interface ChatRequest {
  selectedCities?: ChatCity[];
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
  }>;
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
  /** When set, uses synastry context instead of map lines (planetLines may be empty). */
  synastryData?: SynastryPayloadForAI;
  /** When set with rising_sign_deep_report, uses natal rising-sign context (no map lines). */
  risingSignData?: RisingSignPayloadForAI;
  /** When set with natal_deep_report, uses full natal chart context (no map lines). */
  natalChartData?: NatalPayloadForAI;
  questionCount?: number; // 当前是第几个问题
  remainingFreeQuestions?: number; // 剩余免费问题数量
  userLocale?: string; // 🔥 新增：用户语言环境（用于优化 AI 回答）
  requestType?:
    | 'standard'
    | 'city_comparison_report'
    | 'rising_sign_deep_report'
    | 'synastry_deep_report'
    | 'natal_deep_report';
}

export async function POST(req: Request) {
  const trace: ChatTrace = {
    id: crypto.randomUUID(),
    requestType: "unknown",
    startedAt: Date.now(),
  };

  try {
    const body: ChatRequest = await req.json();
    const {
      messages,
      chartData,
      synastryData,
      risingSignData,
      natalChartData,
      questionCount,
      remainingFreeQuestions,
      userLocale,
      requestType = "standard",
    } = body;
    trace.requestType = requestType;

    const isRisingSignDeepReport = requestType === "rising_sign_deep_report";
    const isSynastryDeepReport = requestType === "synastry_deep_report";
    const isNatalDeepReport = requestType === "natal_deep_report";
    const selectedCitiesResult = chatCitiesSchema.safeParse(body.selectedCities ?? []);
    if (!selectedCitiesResult.success) {
      return Response.json({ message: 'Invalid selected cities' }, { status: 400 });
    }

    logChatEvent(trace, "request_received", {
      messageCount: messages?.length || 0,
      lastMessageCharacters: messages?.[messages.length - 1]?.content?.length || 0,
      hasChartData: Boolean(chartData),
      hasSynastryData: Boolean(synastryData),
      hasRisingSignData: Boolean(risingSignData),
      hasNatalChartData: Boolean(natalChartData),
      planetLineCount: chartData?.planetLines?.length || 0,
    });

    // 验证必需参数
    if (!messages || messages.length === 0) {
      return respErr("Messages cannot be empty");
    }

    // 获取最后一条用户消息
    const lastMessage = messages[messages.length - 1];
    if (lastMessage.role !== "user" || !lastMessage.content.trim()) {
      return respErr("Question cannot be empty");
    }

    if (isRisingSignDeepReport) {
      if (!risingSignData?.birthData || !risingSignData?.ascendant) {
        logChatEvent(trace, "request_rejected", { reason: "rising_sign_data_missing" });
        return respErr("Rising sign data is incomplete");
      }
      const rb = risingSignData.birthData;
      if (!rb.date || !rb.time || !rb.location) {
        logChatEvent(trace, "request_rejected", { reason: "rising_sign_birth_incomplete" });
        return respErr("Rising sign birth data is incomplete");
      }
      if (!risingSignData.bigThree || !risingSignData.angles || !Array.isArray(risingSignData.houses)) {
        logChatEvent(trace, "request_rejected", { reason: "rising_sign_structure_incomplete" });
        return respErr("Rising sign chart structure is incomplete");
      }
      logChatEvent(trace, "request_validated", { contextType: "rising_sign" });
    } else if (isNatalDeepReport) {
      if (!natalChartData?.birthData || !natalChartData?.ascendant) {
        logChatEvent(trace, "request_rejected", { reason: "natal_chart_data_missing" });
        return respErr("Natal chart data is incomplete");
      }
      const nb = natalChartData.birthData;
      if (!nb.date || !nb.time || !nb.location) {
        logChatEvent(trace, "request_rejected", { reason: "natal_chart_birth_incomplete" });
        return respErr("Natal chart birth data is incomplete");
      }
      if (
        !natalChartData.bigThree ||
        !natalChartData.angles ||
        !Array.isArray(natalChartData.houses) ||
        !Array.isArray(natalChartData.planets) ||
        !Array.isArray(natalChartData.natalAspects)
      ) {
        logChatEvent(trace, "request_rejected", { reason: "natal_chart_structure_incomplete" });
        return respErr("Natal chart structure is incomplete");
      }
      logChatEvent(trace, "request_validated", { contextType: "natal_deep_report" });
    } else if (isSynastryDeepReport) {
      if (!synastryData?.personA?.birthData || !synastryData?.personB?.birthData) {
        logChatEvent(trace, "request_rejected", { reason: "synastry_data_missing" });
        return respErr("Synastry data is incomplete");
      }
      if (!Array.isArray(synastryData.aspects)) {
        logChatEvent(trace, "request_rejected", { reason: "synastry_aspects_missing" });
        return respErr("Synastry aspects are missing");
      }
      const a = synastryData.personA.birthData;
      const b = synastryData.personB.birthData;
      if (!a.date || !a.time || !a.location || !b.date || !b.time || !b.location) {
        logChatEvent(trace, "request_rejected", { reason: "synastry_birth_incomplete" });
        return respErr("Synastry birth data is incomplete");
      }
      logChatEvent(trace, "request_validated", { contextType: "synastry_deep_report" });
    } else if (!chartData) {
      logChatEvent(trace, "request_rejected", { reason: "chart_data_missing" });
      return respErr("Chart data is incomplete");
    } else if (synastryData) {
      if (!synastryData.personA?.birthData || !synastryData.personB?.birthData) {
        return respErr("Synastry data is incomplete");
      }
      if (!Array.isArray(synastryData.aspects)) {
        return respErr("Synastry aspects are missing");
      }
      const a = synastryData.personA.birthData;
      const b = synastryData.personB.birthData;
      if (!a.date || !a.time || !a.location || !b.date || !b.time || !b.location) {
        return respErr("Synastry birth data is incomplete");
      }
      logChatEvent(trace, "request_validated", { contextType: "synastry" });
    } else {
      if (!chartData.birthData) {
        logChatEvent(trace, "request_rejected", { reason: "birth_data_missing" });
        return respErr("Chart data is incomplete");
      }

      if (!chartData.planetLines) {
        logChatEvent(trace, "request_rejected", { reason: "planet_lines_missing" });
        return respErr("Chart data is incomplete");
      }

      if (!chartData.birthData.date || !chartData.birthData.time || !chartData.birthData.location) {
        logChatEvent(trace, "request_rejected", {
          reason: "birth_data_incomplete",
          hasDate: !!chartData.birthData.date,
          hasTime: !!chartData.birthData.time,
          hasLocation: !!chartData.birthData.location,
        });
        return respErr("Chart data is incomplete");
      }

      if (!Array.isArray(chartData.planetLines) || chartData.planetLines.length === 0) {
        logChatEvent(trace, "request_rejected", {
          reason: "planet_lines_empty",
          isArray: Array.isArray(chartData.planetLines),
          length: chartData.planetLines?.length || 0,
        });
        return respErr("Chart data is incomplete");
      }

      const firstLine = chartData.planetLines[0];
      if (!firstLine || !firstLine.type) {
        logChatEvent(trace, "request_rejected", {
          reason: "planet_line_type_missing",
          hasType: !!firstLine?.type,
        });
        return respErr("Chart data is incomplete");
      }

      logChatEvent(trace, "request_validated", {
        contextType: "astrocartography",
        planetLineCount: chartData.planetLines.length,
      });
    }

    // 🔥 检查用户是否登录；未登录用户仅允许普通聊天的第 1 次免费试问（Cookie + IP 哈希双层防刷）
    const user_uuid = await getUserUuid();
    const userMessageCountInPayload = messages.filter((m) => m.role === "user").length;
    let isGuestTrial = false;
    let guestCookieHeader: string | undefined;

    if (!user_uuid) {
      const canConsiderGuestTrial =
        requestType === "standard" &&
        userMessageCountInPayload <= 1 &&
        !hasGuestTrialCookie(req);

      if (canConsiderGuestTrial) {
        const clientIp = extractClientIp(req);
        const guestTraceUserUuid = clientIp
          ? await hashGuestIp(clientIp)
          : "guest:unknown";
        const isLocalDevIp =
          !clientIp ||
          clientIp === "127.0.0.1" ||
          clientIp === "::1" ||
          clientIp === "::ffff:127.0.0.1";
        const recentGuestTrials = isLocalDevIp
          ? 0
          : await countRecentGuestTrialsByIpHash(guestTraceUserUuid, 24);

        if (recentGuestTrials < GUEST_TRIAL_IP_DAILY_LIMIT) {
          isGuestTrial = true;
          trace.userUuid = guestTraceUserUuid;
          guestCookieHeader = buildGuestTrialSetCookie(req);
          logChatEvent(trace, "guest_trial_granted", {
            recentGuestTrials,
          });
        } else {
          logChatEvent(trace, "request_rejected", {
            reason: "guest_trial_ip_limit",
            recentGuestTrials,
          });
        }
      }

      if (!isGuestTrial) {
        logChatEvent(trace, "request_rejected", { reason: "auth_required" });
        // 返回 401 状态码，添加 type 字段标识为需要登录
        return new Response(
          JSON.stringify({ 
            code: 401, 
            type: 'auth_required',
            message: "Please sign in to continue using Astro Chat" 
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
    } else {
      trace.userUuid = user_uuid;
    }

    // 🔥 获取 AI 消耗的积分数量：普通聊天读取配置，深度报告固定 50 credits，游客首问免费
    const creditCost = isGuestTrial
      ? 0
      : requestType === "city_comparison_report"
        ? CITY_COMPARISON_REPORT_CREDIT_COST
        : requestType === "rising_sign_deep_report"
          ? RISING_SIGN_DEEP_REPORT_CREDIT_COST
          : requestType === "synastry_deep_report"
            ? SYNASTRY_DEEP_REPORT_CREDIT_COST
            : requestType === "natal_deep_report"
              ? NATAL_DEEP_REPORT_CREDIT_COST
              : getAIChatCreditCost();
    
    // 🔥 检查用户积分余额（仅已登录用户）
    if (!isGuestTrial && user_uuid) {
      const userCredits = await getUserCredits(user_uuid);
      if (userCredits.left_credits < creditCost) {
        logChatEvent(trace, "request_rejected", {
          reason: "insufficient_credits",
          creditCost,
        });
        // 返回 402 状态码，添加 type 字段标识为积分不足
        return new Response(
          JSON.stringify({
            code: 402,
            type: 'insufficient_credits',
            message: `Insufficient credits. ${creditCost} credits required, current balance: ${userCredits.left_credits} credits`,
            creditCost,
            currentBalance: userCredits.left_credits,
          }),
          {
            status: 402,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    try {
      // 检测用户问题的语言
      const userLanguage = resolveChatLanguage(lastMessage.content, userLocale, messages.slice(0,-1));
      
      // 计算问题数量（如果未提供，从 messages 计算）
      const actualQuestionCount = questionCount ?? messages.filter(m => m.role === 'user').length;
      const actualRemainingFreeQuestions = remainingFreeQuestions ?? 0;
      
      const chartContext = isNatalDeepReport && natalChartData
        ? formatNatalContext(natalChartData)
        : isRisingSignDeepReport && risingSignData
          ? formatRisingSignContext(risingSignData)
          : (isSynastryDeepReport || synastryData) && synastryData
            ? formatSynastryContext(synastryData)
            : formatChartContext(chartData!);
      const selectedCityContext = requestType === 'standard' && !synastryData
        ? formatSelectedCityEvidence(selectedCitiesResult.data, chartData.planetLines)
        : '';

      const systemPrompt =
        isSynastryDeepReport || synastryData
          ? getSynastrySystemPrompt(
              userLanguage,
              actualQuestionCount,
              actualRemainingFreeQuestions,
              userLocale
            )
          : getSystemPrompt(userLanguage, actualQuestionCount, actualRemainingFreeQuestions, userLocale);

      const chartDataIntro = isNatalDeepReport
        ? userLanguage === "中文"
          ? "以下是用户的本命盘完整数据："
          : "Below is the user's full natal chart data:"
        : isRisingSignDeepReport
          ? userLanguage === "中文"
            ? "以下是用户的上升星座（本命盘骨架）数据："
            : "Below is the user's rising-sign / natal chart skeleton data:"
          : isSynastryDeepReport || synastryData
          ? userLanguage === "中文"
            ? "以下是双方的合盘（比较盘）数据："
            : "Below is the synastry (two-chart relationship) data:"
          : userLanguage === "中文"
            ? "以下是用户的星盘数据："
            : userLanguage === "英文"
              ? "Below is the user's astrocartography chart data:"
              : "Below is the user's astrocartography chart data:";

      const reportInstruction = requestType === "city_comparison_report"
        ? "The user is requesting a paid full city comparison report. Provide a structured, complete report with clear sections, but only interpret the supplied astrocartography evidence. Do not invent cities, exact predictions, or guarantees."
        : requestType === "rising_sign_deep_report"
          ? "The user is paying to unlock three short lines, not a long report. Reply with exactly 3 lines, one sentence each, no title, no bullets, no follow-up questions. Line 1: why their Sun, Moon, and Rising together mean they will not match a generic description of the rising sign. Line 2: how the modern chart ruler's sign and house change that rising sign. Line 3: how the tightest aspect to the Ascendant changes it, or say there is no tight aspect and the ruler is the modifier. Use only the supplied placements. Do not invent data or guarantees. Write in the same language as the user message."
          : requestType === "synastry_deep_report"
            ? "The user is requesting a paid personalized synastry deep report. Use ONLY the supplied synastry data (aspects, Big Three, natal house overlays, optional relocated overlays). Write a structured report with these sections: (1) Chemistry & attraction — Venus–Mars, Sun–Moon, and other headline aspects from the data. (2) Emotional needs & comfort — Moon themes, emotional snapshot label. (3) Communication & conflict style — Mercury aspects and patterns. (4) Long-term durability — Saturn and challenging aspects as growth edges, not fate. (5) Natal house overlays — especially houses 1, 5, 7, 8 highlights. (6) Growth edge — one constructive tension to work on together. (7) Shared city / relocation — ONLY if relocated overlay data is present in the payload; otherwise skip this section entirely. If birth time is missing for either person, flag Moon/angle topics as provisional. Balanced, non-fatalistic tone. No compatibility percentage or score. Be specific to supplied aspects/placements only. End with 2–3 natural follow-up questions."
            : requestType === "natal_deep_report"
              ? "The user is requesting a paid personalized natal chart deep report. Use ONLY the supplied natal data (whole-sign houses). Write a structured report with these sections: (1) Big Three synthesis — Sun, Moon, Rising interplay with houses. (2) Four angles (ASC/DSC/MC/IC) as life axes — career, relationships, home, identity. (3) Key natal aspects — headline aspects from the data; explain patterns, not fate. (4) Planets by house — strongest house clusters and what life areas they emphasize. (5) Chart ruler(s) — modern and traditional when supplied; sign, house, aspects. (6) Whole-sign house framework — how the 12 house signs frame life themes. (7) Location & astrocartography bridge — one paragraph on how this natal blueprint can be explored geographically (no invented city lines). If cusp-sensitivity is flagged, note birth-time uncertainty. Balanced, non-fatalistic tone. No generic horoscope fluff. Be specific to supplied degrees/placements/aspects only. End with 2–3 natural follow-up questions about career, relationships, or relocation."
              : "";
      
      const systemMessage = {
        role: 'system' as const,
        content: `${systemPrompt}\n\n${reportInstruction}\n\n${chartDataIntro}\n\n${chartContext}${selectedCityContext}`,
      };

      // 🔥 修复：构建完整的对话上下文（系统消息 + 所有用户消息，包括当前问题）
      // useChat 会将当前输入添加到 messages 的最后一条，我们必须包含它，否则 AI 看不到当前问题
      const conversationMessages = [
        systemMessage,
        ...messages, // ✅ 包含所有消息，包括当前用户问题（最后一条）
      ];

      const maxTokens =
        requestType === "city_comparison_report" ||
        requestType === "rising_sign_deep_report" ||
        requestType === "synastry_deep_report" ||
        requestType === "natal_deep_report"
          ? CITY_COMPARISON_REPORT_MAX_TOKENS
          : STANDARD_CHAT_MAX_TOKENS;

      logChatEvent(trace, "model_request_prepared", {
        messageCount: conversationMessages.length,
        systemContextCharacters: systemMessage.content.length,
        maxTokens,
        thinkingAttemptOrder: DEEPSEEK_THINKING_ATTEMPT_ORDER,
      });

      if (requestType === "standard") {
        try {
          const started = await startStandardDeepSeekStream(conversationMessages, trace);
          return createStandardStreamResponse(
            started,
            isGuestTrial ? null : user_uuid,
            creditCost,
            guestCookieHeader,
          );
        } catch (primaryError) {
          // A fallback is only attempted before any text reached the visitor.
          // Once a response is streaming, changing provider could show two
          // incompatible answers to one question.
          logChatEvent(trace, "fallback_started", {
            primaryProvider: "deepseek",
            fallbackProvider: "kie",
            reason: getErrorSummary(primaryError),
            fallbackMaxTokens: STANDARD_CHAT_RECOVERY_MAX_TOKENS,
          });
          const fallback = await generateWithKie(
            conversationMessages,
            STANDARD_CHAT_RECOVERY_MAX_TOKENS,
            trace,
          );

          if (!fallback) {
            throw primaryError;
          }

          const answer: GeneratedAnswer = {
            text: fallback.text,
            provider: "kie",
            model: fallback.model,
          };
          await settleChatCredits(isGuestTrial ? null : user_uuid, creditCost, answer, trace);
          logChatEvent(trace, "fallback_recovered", {
            provider: "kie",
            model: fallback.model,
            textCharacters: fallback.text.length,
          });
          logChatEvent(trace, "request_completed", {
            provider: "kie",
            model: fallback.model,
            textCharacters: fallback.text.length,
            delivery: "buffered_fallback",
          });
          return createDataStreamResponse(answer, trace, guestCookieHeader);
        }
      }

      // City-comparison reports remain on their existing complete-response
      // path. They use a different price and longer reasoning budget, so they
      // are intentionally isolated from the standard chat streaming change.
      const answer = await generateReliableAnswer(conversationMessages, maxTokens, trace);
      await settleChatCredits(user_uuid, creditCost, answer, trace);
      logChatEvent(trace, "request_completed", {
        provider: answer.provider,
        model: answer.model,
        textCharacters: answer.text.length,
        delivery: "buffered_report",
      });
      return createDataStreamResponse(answer, trace);
    } catch (aiError) {
      logChatEvent(trace, "request_failed_no_charge", {
        error: getErrorSummary(aiError),
      });
      return new Response(
        JSON.stringify({
          code: 503,
          type: "ai_temporarily_unavailable",
          message: "AI is temporarily unavailable. No credits were used; please try again shortly.",
          traceId: trace.id,
        }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json",
            "X-Astro-Chat-Trace-Id": trace.id,
          },
        },
      );
    }

  } catch (err) {
    logChatEvent(trace, "request_error", { error: getErrorSummary(err) });
    const errorMessage = err instanceof Error ? err.message : "AI chat service error";
    return respErr(errorMessage);
  }
}
