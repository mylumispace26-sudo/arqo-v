// عميل Claude API من الخادم فقط. لا يُستدعى من المتصفح، ولا يُطبع المفتاح في السجلات أو الأخطاء.

export const DEFAULT_CLAUDE_MODEL = "claude-haiku-4-5-20251001";
const endpoint = "https://api.anthropic.com/v1/messages";
const anthropicVersion = "2023-06-01";
const requestTimeoutMs = 25_000;

export type ClaudeTextBlock = { type: "text"; text: string; citations?: Array<{ type?: string; url?: string; title?: string }> };
export type ClaudeImageBlock = { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string } };
export type ClaudeToolUseBlock = { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
export type ClaudeToolResultBlock = { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
export type ClaudeServerToolBlock = { type: "server_tool_use"; id: string; name: string; input: Record<string, unknown> };
export type ClaudeWebSearchResultBlock = { type: "web_search_tool_result"; tool_use_id: string; content: unknown[] };
export type ClaudeContentBlock = ClaudeTextBlock | ClaudeImageBlock | ClaudeToolUseBlock | ClaudeToolResultBlock | ClaudeServerToolBlock | ClaudeWebSearchResultBlock;

export type ClaudeMessage = { role: "user" | "assistant"; content: string | ClaudeContentBlock[] };

export type ClaudeTool = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};
export type ClaudeServerTool = { type: "web_search_20250305"; name: "web_search"; max_uses: number };

export type ClaudeResponse = {
  stop_reason: string | null;
  content: ClaudeContentBlock[];
};

export class ClaudeError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = "ClaudeError";
    this.status = status;
  }
}

export type ClaudeRequest = {
  apiKey: string;
  model: string;
  system: string;
  messages: ClaudeMessage[];
  tools: Array<ClaudeTool | ClaudeServerTool>;
  maxTokens: number;
  fetchImpl?: typeof fetch;
};

export function resolveClaudeModel(value: string | undefined) {
  const model = (value ?? "").trim();
  // نموذج بصيغة معروفة فقط؛ أي قيمة غريبة تُستبدل بالافتراضي بدل إرسال طلب مكسور.
  return /^claude-[a-z0-9.-]{3,60}$/.test(model) ? model : DEFAULT_CLAUDE_MODEL;
}

export async function callClaude(request: ClaudeRequest): Promise<ClaudeResponse> {
  const doFetch = request.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": request.apiKey,
        "anthropic-version": anthropicVersion,
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxTokens,
        system: request.system,
        tools: request.tools,
        messages: request.messages,
      }),
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch {
    // لا نعرض تفاصيل الشبكة الخام، لأنها قد تحتوي عناوين أو تفاصيل داخلية.
    throw new ClaudeError("تعذر الوصول إلى خدمة Claude.", null);
  }

  if (!response.ok) {
    const message =
      response.status === 401
        ? "مفتاح Claude غير صالح أو منتهٍ."
        : response.status === 429
          ? "تجاوزت خدمة Claude حد الاستخدام المسموح مؤقتًا."
          : `خدمة Claude أعادت خطأ (${response.status}).`;
    throw new ClaudeError(message, response.status);
  }

  const body = (await response.json()) as { stop_reason?: string; content?: ClaudeContentBlock[] };
  return { stop_reason: body.stop_reason ?? null, content: Array.isArray(body.content) ? body.content : [] };
}

export function extractText(blocks: ClaudeContentBlock[]) {
  return blocks
    .filter((block): block is ClaudeTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}
