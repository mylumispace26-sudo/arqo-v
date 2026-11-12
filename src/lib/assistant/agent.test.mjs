import assert from "node:assert/strict";
import test from "node:test";
import { callClaude, ClaudeError, extractText, resolveClaudeModel, DEFAULT_CLAUDE_MODEL } from "./claude-client.ts";
import { answerWithClaude, AgentLimitError, maxToolCalls } from "./agent.ts";
import { assistantTools } from "./tools.ts";

const deps = { call: callClaude, runTool: runAssistantTool, tools: assistantTools };
import { runAssistantTool, sumByCurrency, countBy } from "./tools.ts";

// قاعدة بيانات وهمية للاختبار: تُرجع الصفوف المحددة لكل جدول، وتسجّل أي كتابة تحاول الأداة تنفيذها.
function fakeSupabase(tables, writes = []) {
  return {
    from(table) {
      const rows = tables[table] ?? [];
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        gte() { return builder; },
        lte() { return builder; },
        is() { return builder; },
        not() { return builder; },
        or() { return builder; },
        order() { return builder; },
        limit() { return builder; },
        insert() { writes.push(table); return builder; },
        update() { writes.push(table); return builder; },
        delete() { writes.push(table); return builder; },
        then(resolve) { return Promise.resolve({ data: rows, error: null }).then(resolve); },
      };
      return builder;
    },
  };
}

const orgId = "11111111-2222-4333-8444-555555555555";

test("resolves the model name and falls back to the default for odd values", () => {
  assert.equal(resolveClaudeModel("claude-sonnet-5-5"), "claude-sonnet-5-5");
  assert.equal(resolveClaudeModel(""), DEFAULT_CLAUDE_MODEL);
  assert.equal(resolveClaudeModel("gpt-4; drop table"), DEFAULT_CLAUDE_MODEL);
});

test("sends the key only in the header and hides it from errors", async () => {
  const secret = "sk-ant-test-SECRET-VALUE";
  let seenHeaders;
  const fetchImpl = async (_url, init) => {
    seenHeaders = init.headers;
    return new Response(JSON.stringify({ error: { message: "bad" } }), { status: 401 });
  };
  await assert.rejects(
    callClaude({ apiKey: secret, model: DEFAULT_CLAUDE_MODEL, system: "s", messages: [], tools: [], maxTokens: 10, fetchImpl }),
    (error) => {
      assert.ok(error instanceof ClaudeError);
      assert.equal(error.status, 401);
      assert.ok(!error.message.includes(secret));
      return true;
    },
  );
  assert.equal(seenHeaders["x-api-key"], secret);
});

test("a network failure does not expose internal details", async () => {
  const fetchImpl = async () => { throw new Error("getaddrinfo ENOTFOUND internal.example"); };
  await assert.rejects(
    callClaude({ apiKey: "k", model: DEFAULT_CLAUDE_MODEL, system: "s", messages: [], tools: [], maxTokens: 10, fetchImpl }),
    (error) => error instanceof ClaudeError && !error.message.includes("internal.example"),
  );
});

test("runs a tool the model asks for, then returns the final text with sources", async () => {
  const quotes = [
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", quote_number: "QT-1", status: "sent", issue_date: "2026-11-01", grand_total: 115, currency_code: "SAR" },
  ];
  let call = 0;
  const fetchImpl = async (_url, init) => {
    call += 1;
    const body = JSON.parse(init.body);
    if (call === 1) {
      assert.ok(body.tools.some((tool) => tool.name === "quotes_overview"));
      return new Response(JSON.stringify({
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "t1", name: "quotes_overview", input: {} }],
      }));
    }
    // الرسالة الثانية تحمل نتيجة الأداة.
    const toolResult = body.messages.at(-1).content[0];
    assert.equal(toolResult.type, "tool_result");
    assert.match(toolResult.content, /"count":1/);
    return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: "لديك عرض واحد بقيمة 115 ريال." }] }));
  };
  const result = await answerWithClaude({ deps,
    question: "كم عرض عندي؟",
    apiKey: "k",
    model: DEFAULT_CLAUDE_MODEL,
    context: { supabase: fakeSupabase({ quotes }), organizationId: orgId },
    fetchImpl,
  });
  assert.equal(result.content, "لديك عرض واحد بقيمة 115 ريال.");
  assert.equal(result.toolCalls, 1);
  assert.deepEqual(result.sources, [{ label: "عرض QT-1", href: "/quotes/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]);
});

test("stops when the model asks for more tool calls than allowed", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    stop_reason: "tool_use",
    content: Array.from({ length: maxToolCalls + 1 }, (_, index) => ({ type: "tool_use", id: `t${index}`, name: "products_overview", input: {} })),
  }));
  await assert.rejects(
    answerWithClaude({ deps, question: "q", apiKey: "k", model: DEFAULT_CLAUDE_MODEL, context: { supabase: fakeSupabase({}), organizationId: orgId }, fetchImpl }),
    AgentLimitError,
  );
});

test("tools never write, even when asked", async () => {
  const writes = [];
  const supabase = fakeSupabase({ quotes: [] }, writes);
  await runAssistantTool("quotes_overview", {}, { supabase, organizationId: orgId });
  assert.deepEqual(writes, []);
});

test("unknown tools are refused", async () => {
  const output = await runAssistantTool("delete_everything", {}, { supabase: fakeSupabase({}), organizationId: orgId });
  assert.equal(output.isError, true);
});

test("tool output never contains customer or supplier names or contact details", async () => {
  const customers = [{ id: "c1", name: "شركة سرية", is_active: true, created_at: "2026-11-01T10:00:00Z" }];
  const quotes = [{ id: "q1", quote_number: "QT-9", status: "draft", issue_date: "2026-11-01", grand_total: 10, currency_code: "SAR", customer_snapshot: { name: "شركة سرية", phone: "0500000000" } }];
  const supabase = fakeSupabase({ customers, quotes });
  const customerOutput = await runAssistantTool("customers_overview", {}, { supabase, organizationId: orgId });
  const quoteOutput = await runAssistantTool("quotes_overview", {}, { supabase, organizationId: orgId });
  for (const output of [customerOutput, quoteOutput]) {
    assert.ok(!output.content.includes("شركة سرية"));
    assert.ok(!output.content.includes("0500000000"));
  }
});

test("aggregates amounts per currency without float drift", () => {
  const totals = sumByCurrency([{ amount: 0.1, currency: "SAR" }, { amount: 0.2, currency: "SAR" }, { amount: 5, currency: "USD" }], "amount", "currency");
  assert.deepEqual(totals, { SAR: 0.3, USD: 5 });
  assert.deepEqual(countBy([{ s: "a" }, { s: "a" }, { s: "b" }], "s"), { a: 2, b: 1 });
});

test("extracts only text blocks", () => {
  assert.equal(extractText([{ type: "tool_use", id: "x", name: "n", input: {} }, { type: "text", text: "جواب" }]), "جواب");
});

// قاعدة الخصوصية: ما يُرسل إلى Anthropic (content) لا يحوي سجلات فردية ولا أسماء ولا معرّفات ولا روابط.
test("privacy: tool content sent to the model has no names, IDs, numbers, or links", async () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const secretName = "عميل سري الاسم";
  const secretPhone = "0511223344";
  const data = {
    quotes: [{ id, quote_number: "QT-SECRET-7", status: "sent", issue_date: "2026-11-01", grand_total: 50, currency_code: "SAR", customer_snapshot: { name: secretName, phone: secretPhone } }],
    sales_invoice_archive: [{ id, invoice_number: "INV-SECRET-9", issue_date: "2026-11-01", currency_code: "SAR", source_grand_total: 80, source_paid_total: 0, outstanding_total: 80, derived_status: "unpaid", customer_snapshot: { name: secretName } }],
    purchase_invoice_archive: [{ id, invoice_number: "PINV-SECRET-3", issue_date: "2026-11-01", currency_code: "SAR", source_grand_total: 30, source_paid_total: 30, outstanding_total: 0, derived_status: "paid", supplier_snapshot: { name: secretName } }],
    customers: [{ id, name: secretName, is_active: true, created_at: "2026-11-01T10:00:00Z" }],
    products: [{ id, name_ar: secretName, is_active: true }],
  };
  const supabase = fakeSupabase(data);
  const context = { supabase, organizationId: orgId };
  const names = ["quotes_overview", "sales_overview", "purchases_overview", "customers_overview", "products_overview"];
  for (const toolName of names) {
    const output = await runAssistantTool(toolName, {}, context);
    assert.ok(!output.content.includes(secretName), `${toolName} leaked a name`);
    assert.ok(!output.content.includes(secretPhone), `${toolName} leaked a phone`);
    assert.ok(!output.content.includes(id), `${toolName} leaked an ID`);
    assert.ok(!output.content.includes("SECRET"), `${toolName} leaked a record number`);
    assert.ok(!output.content.includes("href"), `${toolName} leaked a link`);
    assert.ok(!/"recent"/.test(output.content), `${toolName} sent individual records`);
  }
  // الروابط موجودة داخل البرنامج فقط.
  const sales = await runAssistantTool("sales_overview", {}, context);
  assert.deepEqual(sales.sources, [{ label: "فاتورة INV-SECRET-9", href: `/sales/${id}` }]);
});
