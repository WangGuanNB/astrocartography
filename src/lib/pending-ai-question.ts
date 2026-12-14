const PENDING_AI_QUESTION_KEY = "astrocarto_pending_ai_question_v1";
const PENDING_AI_QUESTION_TTL_MS = 15 * 60 * 1000; // 15 minutes

export type PendingAiRequestType = "standard" | "city_comparison_report";

export interface PendingAiQuestion {
  question: string;
  requestType: PendingAiRequestType;
  ts: number;
}

export function savePendingAiQuestion(
  question: string,
  requestType: PendingAiRequestType = "standard"
): void {
  try {
    if (typeof window === "undefined") return;
    const trimmed = question.trim();
    if (!trimmed) return;
    const payload: PendingAiQuestion = {
      question: trimmed,
      requestType,
      ts: Date.now(),
    };
    window.localStorage.setItem(PENDING_AI_QUESTION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors in private browsing
  }
}

function readPendingAiQuestion(): PendingAiQuestion | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(PENDING_AI_QUESTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingAiQuestion>;
    if (
      !parsed?.question ||
      typeof parsed.ts !== "number" ||
      Date.now() - parsed.ts > PENDING_AI_QUESTION_TTL_MS
    ) {
      window.localStorage.removeItem(PENDING_AI_QUESTION_KEY);
      return null;
    }
    return {
      question: parsed.question,
      requestType:
        parsed.requestType === "city_comparison_report"
          ? "city_comparison_report"
          : "standard",
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

export function hasPendingAiQuestion(): boolean {
  return Boolean(readPendingAiQuestion());
}

export function consumePendingAiQuestion(): PendingAiQuestion | null {
  const item = readPendingAiQuestion();
  if (!item) return null;
  try {
    window.localStorage.removeItem(PENDING_AI_QUESTION_KEY);
  } catch {
    // Ignore storage errors
  }
  return item;
}
