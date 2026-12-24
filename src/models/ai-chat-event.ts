import { and, eq, gte, sql } from "drizzle-orm";
import { aiChatEvents } from "@/db/schema";
import { db } from "@/db";

export type AiChatEventInput = {
  traceId: string;
  userUuid?: string;
  requestType:
    | "standard"
    | "city_comparison_report"
    | "rising_sign_deep_report"
    | "synastry_deep_report"
    | "natal_deep_report"
    | "unknown";
  event: string;
  provider?: string;
  model?: string;
  thinking?: string;
  delivery?: string;
  attempt?: number;
  creditCost?: number;
  elapsedMs?: number;
  firstTextLatencyMs?: number;
  providerLatencyMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  textCharacters?: number;
  errorKind?: string;
};

// This intentionally contains no prompt, response, birth data, email, or raw
// provider error. Full conversations remain in the existing R2 session store.
export async function recordAiChatEvent(input: AiChatEventInput) {
  await db().insert(aiChatEvents).values({
    created_at: new Date(),
    trace_id: input.traceId,
    user_uuid: input.userUuid ?? null,
    request_type: input.requestType,
    event: input.event,
    provider: input.provider ?? null,
    model: input.model ?? null,
    thinking: input.thinking ?? null,
    delivery: input.delivery ?? null,
    attempt: input.attempt ?? null,
    credit_cost: input.creditCost ?? null,
    elapsed_ms: input.elapsedMs ?? null,
    first_text_latency_ms: input.firstTextLatencyMs ?? null,
    provider_latency_ms: input.providerLatencyMs ?? null,
    prompt_tokens: input.promptTokens ?? null,
    completion_tokens: input.completionTokens ?? null,
    total_tokens: input.totalTokens ?? null,
    text_characters: input.textCharacters ?? null,
    error_kind: input.errorKind ?? null,
  });
}

export async function countRecentGuestTrialsByIpHash(
  guestUserUuid: string,
  windowHours: number = 24,
): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - windowHours * 60 * 60 * 1000);
    const rows = await db()
      .select({ count: sql<number>`count(*)` })
      .from(aiChatEvents)
      .where(
        and(
          eq(aiChatEvents.user_uuid, guestUserUuid),
          eq(aiChatEvents.event, "request_completed"),
          gte(aiChatEvents.created_at, cutoff),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  } catch {
    // Fail open if telemetry DB is momentarily unreachable; HttpOnly cookie still gates repeat trials.
    return 0;
  }
}
