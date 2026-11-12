// حلقة الوكيل: يرسل السؤال إلى Claude مع أدوات القراءة، ينفّذ الأدوات التي يطلبها، ثم يعيد الإجابة النهائية.
// الاعتماديات (استدعاء Claude وتنفيذ الأدوات) تُمرَّر كمعاملات، فتبقى الحلقة قابلة للاختبار دون شبكة أو قاعدة بيانات.
import type {
  ClaudeContentBlock,
  ClaudeMessage,
  ClaudeRequest,
  ClaudeResponse,
  ClaudeToolResultBlock,
} from "@/lib/assistant/claude-client";
import type { AssistantSourceLink, ToolContext, ToolOutput } from "@/lib/assistant/tools";
import type { ClaudeTool } from "@/lib/assistant/claude-client";

export const maxToolCalls = 6;
export const maxAnswerTokens = 900;
const maxRounds = 4;

export const systemPrompt = [
  "أنت مساعد تحليلي داخل منصة ARQO V لإدارة الأعمال، وتجيب باللغة العربية الفصحى المبسطة.",
  "أجب فقط من نتائج الأدوات. إن لم تكفِ النتائج قل ذلك بوضوح ولا تخمّن أرقامًا.",
  "لا تستنتج أسماء عملاء أو موردين؛ البيانات المتاحة لك إجماليات وعدّادات وأرقام سجلات فقط.",
  "لا تنفذ أي عملية إنشاء أو تعديل أو حذف، ولا تقترحها كأنها تمّت. أنت للقراءة فقط.",
  "عند ذكر مبلغ اذكر العملة. إجمالي العروض ليس إيرادًا محققًا.",
  "اختصر الإجابة، واذكر أهم الأرقام أولًا.",
].join("\n");

export type AgentResult = {
  content: string;
  sources: AssistantSourceLink[];
  toolCalls: number;
};

export class AgentLimitError extends Error {}

export type AgentDependencies = {
  call: (request: ClaudeRequest) => Promise<ClaudeResponse>;
  runTool: (name: string, input: Record<string, unknown>, context: ToolContext) => Promise<ToolOutput>;
  tools: ClaudeTool[];
};

export async function answerWithClaude(params: {
  question: string;
  apiKey: string;
  model: string;
  context: ToolContext;
  deps: AgentDependencies;
  fetchImpl?: typeof fetch;
}): Promise<AgentResult> {
  const messages: ClaudeMessage[] = [{ role: "user", content: params.question }];
  const sources: AssistantSourceLink[] = [];
  let toolCalls = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    const response = await params.deps.call({
      apiKey: params.apiKey,
      model: params.model,
      system: systemPrompt,
      messages,
      tools: params.deps.tools,
      maxTokens: maxAnswerTokens,
      fetchImpl: params.fetchImpl,
    });

    if (response.stop_reason !== "tool_use") {
      const content = textOf(response.content);
      if (!content) throw new AgentLimitError("لم يُرجع النموذج إجابة نصية.");
      return { content, sources: dedupe(sources), toolCalls };
    }

    // ننفذ كل أداة طلبها النموذج في هذا الدور، مع حد إجمالي لعدد الاستدعاءات.
    const toolUses = response.content.filter((block): block is Extract<ClaudeContentBlock, { type: "tool_use" }> => block.type === "tool_use");
    if (toolCalls + toolUses.length > maxToolCalls) {
      throw new AgentLimitError("تجاوز السؤال حد استدعاء الأدوات المسموح.");
    }

    const results: ClaudeToolResultBlock[] = [];
    for (const toolUse of toolUses) {
      toolCalls += 1;
      const output = await params.deps.runTool(toolUse.name, toolUse.input ?? {}, params.context);
      sources.push(...output.sources);
      results.push({ type: "tool_result", tool_use_id: toolUse.id, content: output.content, is_error: output.isError });
    }

    messages.push({ role: "assistant", content: response.content });
    messages.push({ role: "user", content: results });
  }

  throw new AgentLimitError("تجاوزت المحادثة عدد الجولات المسموح.");
}

function textOf(blocks: ClaudeContentBlock[]) {
  return blocks
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n")
    .trim();
}

function dedupe(sources: AssistantSourceLink[]) {
  const seen = new Set<string>();
  return sources.filter((source) => {
    if (seen.has(source.href)) return false;
    seen.add(source.href);
    return true;
  });
}
