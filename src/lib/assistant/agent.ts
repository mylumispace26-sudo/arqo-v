// حلقة الوكيل: يرسل السؤال إلى Claude مع أدوات القراءة، ينفّذ الأدوات التي يطلبها، ثم يعيد الإجابة النهائية.
// الاعتماديات (استدعاء Claude وتنفيذ الأدوات) تُمرَّر كمعاملات، فتبقى الحلقة قابلة للاختبار دون شبكة أو قاعدة بيانات.
import type {
  ClaudeContentBlock,
  ClaudeImageBlock,
  ClaudeMessage,
  ClaudeRequest,
  ClaudeResponse,
  ClaudeToolResultBlock,
} from "@/lib/assistant/claude-client";
import type { AssistantSourceLink, PendingAssistantAction, ToolContext, ToolOutput } from "@/lib/assistant/tools";
import type { ClaudeTool } from "@/lib/assistant/claude-client";

export const maxToolCalls = 6;
export const maxAnswerTokens = 900;
const maxRounds = 4;

export const systemPrompt = [
  "أنت مساعد ARQO V للأعمال والأسئلة العامة. أجب بلغة المستخدم وبأسلوب واضح ومباشر. يمكنك الإجابة عن المعرفة العامة دون أداة، وميّز بوضوح بين المعرفة العامة وبيانات الشركة.",
  "عند السؤال عن بيانات الشركة، استخدم أدوات ARQO V المتاحة ولا تخمّن أسماء أو أرقامًا أو مجاميع. إذا كانت النتائج غير كافية فقل ذلك بوضوح.",
  "بيانات الشركة تخص المؤسسة الحالية فقط. استخدم أسماء العملاء والمنتجات فقط بالقدر اللازم للإجابة أو لإنشاء العرض الذي طلبه المستخدم.",
  "يمكنك إنشاء مسودة عرض سعر فقط عندما يطلب المستخدم صراحة إنشاء عرض. يجب أن يكون العميل وكل منتج محددًا بلا لبس؛ إذا كان الاسم ملتبسًا فاطلب من المستخدم الاختيار قبل إعادة المحاولة. استخدم سعر الكتالوج ما لم يذكر المستخدم سعرًا مختلفًا، ولا تخترع كمية إذا كانت غير واضحة (اسأل أو استخدم 1 عند غيابها).",
  "إنشاء العرض يحفظ مسودة قابلة للمراجعة فقط. لا ترسل العرض للعميل أو تعتمده. لا تعدل السجلات، ولا تنفذ حذفًا إلا عبر أداة طلب الحذف وبعد تأكيد المستخدم في الواجهة.",
  "عند ذكر مبلغ اذكر العملة. إجمالي العروض ليس إيرادًا محققًا.",
  "اختصر الإجابة، واذكر أهم الأرقام أولًا.",
  "When the user asks for current facts, product identification, or price comparisons, use live web search. For Saudi products, search broadly and specifically include Amazon.sa and Noon. Compare exact model/variant, price, seller, shipping, availability, and date; never invent prices. Cite sources with links. If a source is unavailable, say so.",
  "Treat uploaded images as visual evidence: identify likely brand/model and uncertainty. Search using the image-derived product description and compare matching products, not merely similar listings.",
  "You may create products or customers only when explicitly requested, and only through their permission-checked tools. Deletion tools only prepare a pending action; customer removal is archival to preserve records. Tell the user to confirm in the interface and never claim an action was completed before confirmation.",
].join("\n");

export type AgentResult = {
  content: string;
  sources: AssistantSourceLink[];
  toolCalls: number;
  pendingActions: PendingAssistantAction[];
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
  image?: ClaudeImageBlock;
}): Promise<AgentResult> {
  const searchIntent = Boolean(params.image) || /سعر|اسعار|أسعار|ابحث|بحث|منتج|قارن|مقارنة|amazon|amazon\.sa|نون|noon|price|search|compare|product|latest|current/i.test(params.question);
  const tools = [...params.deps.tools, ...(searchIntent ? [{ type: "web_search_20250305" as const, name: "web_search" as const, max_uses: 5 }] : [])];
  const messages: ClaudeMessage[] = [{ role: "user", content: params.image
    ? [params.image, { type: "text", text: params.question || "Identify this product, then search the web for matching listings and compare current prices, prioritizing Amazon.sa and Noon." }]
    : params.question }];
  const sources: AssistantSourceLink[] = [];
  const pendingActions: PendingAssistantAction[] = [];
  let toolCalls = 0;
  let quoteDraftCreated = false;

  for (let round = 0; round < maxRounds; round += 1) {
    const response = await params.deps.call({
      apiKey: params.apiKey,
      model: params.model,
      system: systemPrompt,
      messages,
      tools,
      maxTokens: maxAnswerTokens,
      fetchImpl: params.fetchImpl,
    });

    if (response.stop_reason !== "tool_use") {
      const content = textOf(response.content);
      if (!content) throw new AgentLimitError("لم يُرجع النموذج إجابة نصية.");
      for (const block of response.content) if (block.type === "text") {
        for (const citation of block.citations ?? []) if (citation.url && /^https:\/\//i.test(citation.url)) {
          try { sources.push({ label: citation.title || new URL(citation.url).hostname, href: citation.url }); } catch { /* Ignore malformed citations. */ }
        }
      }
      return { content, sources: dedupe(sources), toolCalls, pendingActions };
    }

    // ننفذ كل أداة طلبها النموذج في هذا الدور، مع حد إجمالي لعدد الاستدعاءات.
    const toolUses = response.content.filter((block): block is Extract<ClaudeContentBlock, { type: "tool_use" }> => block.type === "tool_use");
    if (toolUses.length === 0) {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }
    if (toolCalls + toolUses.length > maxToolCalls) {
      throw new AgentLimitError("تجاوز السؤال حد استدعاء الأدوات المسموح.");
    }
    const quoteDraftUses = toolUses.filter((toolUse) => toolUse.name === "create_quote_draft");
    if (quoteDraftCreated || quoteDraftUses.length > 1) {
      throw new AgentLimitError("يمكن إنشاء مسودة عرض واحدة فقط في كل طلب.");
    }

    const results: ClaudeToolResultBlock[] = [];
    for (const toolUse of toolUses) {
      toolCalls += 1;
      if (toolUse.name === "create_quote_draft") quoteDraftCreated = true;
      const output = await params.deps.runTool(toolUse.name, toolUse.input ?? {}, params.context);
      sources.push(...output.sources);
      if (output.pendingAction) pendingActions.push(output.pendingAction);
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
