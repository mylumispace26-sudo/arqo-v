"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { assistantModeBadge, type AssistantMode } from "@/lib/assistant/mode";

type Source = { label: string; href: string };
type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
  created_at: string;
  // مصدر الإجابة كما يعيده الخادم في هذه الاستجابة. الرسائل المحفوظة القديمة لا تحمله.
  mode?: AssistantMode;
};
type Conversation = { id: string; title: string; updated_at: string };

const arabicSuggestions = [
  "كم عدد عروض الأسعار التي أنشأنا هذا الشهر؟",
  "ما الفواتير غير المدفوعة من المبيعات؟",
  "من العملاء الأكثر تعاملًا؟",
  "ما المنتجات الأكثر ظهورًا في المستندات؟",
];
const englishSuggestions = [
  "How many quotations did we create this month?",
  "Which sales invoices are still unpaid?",
  "Which customers have the most activity?",
  "Which products appear most often in documents?",
];

function isEnglishText(value: string) {
  return /[a-z]/i.test(value) && !/[\u0600-\u06ff]/.test(value);
}

export function SmartAssistant({
  conversations,
  initialConversationId,
  initialMessages,
}: {
  conversations: Conversation[];
  initialConversationId: string | null;
  initialMessages: Message[];
}) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState(initialConversationId);
  const [history, setHistory] = useState(conversations);
  const [messages, setMessages] = useState(initialMessages);
  const [englishUi, setEnglishUi] = useState(() => {
    const lastQuestion = [...initialMessages].reverse().find((item) => item.role === "user");
    return lastQuestion ? isEnglishText(lastQuestion.content) : false;
  });
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const pendingCounterRef = useRef(0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  function startNewConversation() {
    setConversationId(null);
    setMessages([]);
    setError("");
    setNotice("");
    setQuestion("");
    setEnglishUi(false);
    router.replace("/assistant", { scroll: false });
  }

  function openConversation(conversation: Conversation) {
    setError("");
    setNotice("");
    router.push(`/assistant?conversation=${encodeURIComponent(conversation.id)}`);
  }

  async function sendQuestion(value = question) {
    const text = value.trim();
    if (!text || pending) return;
    setEnglishUi(isEnglishText(text));
    setPending(true);
    setError("");
    setNotice("");
    setQuestion("");
    const temporary: Message = {
      id: `pending-${++pendingCounterRef.current}`,
      role: "user",
      content: text,
      sources: [],
      created_at: new Date().toISOString(),
    };
    setMessages((current) => [...current, temporary]);
    try {
      const response = await fetch("/api/assistant/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: text, conversationId }),
      });
      const result = await response.json() as {
        error?: string;
        conversationId?: string;
        messages?: Message[];
        persistenceAvailable?: boolean;
      };
      if (!response.ok) throw new Error(result.error || "تعذر تجهيز الإجابة.");
      if (!result.messages) throw new Error("استجابة المساعد غير مكتملة.");
      setMessages((current) => [
        ...current.filter((item) => item.id !== temporary.id),
        ...result.messages!,
      ]);
      if (!result.persistenceAvailable) {
        setConversationId(null);
        setNotice(englishUi
          ? "This answer is temporary and won't appear in conversation history until the assistant database migration is applied."
          : "هذه الإجابة مؤقتة ولن تظهر في سجل المحادثات حتى تطبيق ترحيل قاعدة بيانات المساعد.");
        return;
      }
      const savedConversationId = result.conversationId;
      if (!savedConversationId) throw new Error("استجابة المساعد غير مكتملة.");
      setConversationId(savedConversationId);
      const existing = history.some((item) => item.id === savedConversationId);
      const conversation = {
          id: savedConversationId,
          title: text.slice(0, 120),
          updated_at: new Date().toISOString(),
      };
      setHistory((current) => [
        conversation,
        ...current.filter((item) => item.id !== conversation.id),
      ].slice(0, 30));
      if (!existing) router.replace(`/assistant?conversation=${encodeURIComponent(savedConversationId)}`, { scroll: false });
    } catch (caught) {
      setMessages((current) => current.filter((item) => item.id !== temporary.id));
      setQuestion(text);
      setError(caught instanceof Error ? caught.message : "تعذر إرسال السؤال.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      className="assistant-workspace"
      aria-label={englishUi ? "Smart assistant chat" : "محادثة المساعد الذكي"}
      dir={englishUi ? "ltr" : "rtl"}
    >
      <aside className="assistant-history">
        <button className="button assistant-new-chat" onClick={startNewConversation} type="button">
          <span aria-hidden="true">＋</span> {englishUi ? "New chat" : "محادثة جديدة"}
        </button>
        <p className="eyebrow">{englishUi ? "Previous conversations" : "محادثاتك السابقة"}</p>
        {history.length ? (
          <nav aria-label="المحادثات السابقة" className="assistant-history-list">
            {history.map((item) => (
              <button
                aria-current={item.id === conversationId ? "page" : undefined}
                className={`assistant-history-item${item.id === conversationId ? " active" : ""}`}
                key={item.id}
                onClick={() => openConversation(item)}
                type="button"
              >
                <strong>{item.title}</strong>
                <small>{new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(item.updated_at))}</small>
              </button>
            ))}
          </nav>
        ) : (
          <p className="assistant-history-empty">
            {englishUi ? "Your conversations will appear here after your first question." : "ستظهر محادثاتك هنا بعد أول سؤال."}
          </p>
        )}
      </aside>

      <div className="assistant-chat">
        <div className="assistant-chat-context">
          <span className="assistant-large-icon" aria-hidden="true">✳</span>
          <div>
            <strong>{englishUi ? "Analysis of your company data" : "تحليل خاص ببيانات شركتك"}</strong>
            <span>{englishUi ? "Answers use saved records; nothing is changed." : "الإجابات من السجلات المحفوظة؛ لا يتم تعديلها."}</span>
          </div>
        </div>
        <div aria-live="polite" className={`assistant-messages${messages.length ? " has-messages" : ""}`}>
          {messages.length ? messages.map((message) => (
            <article className={`assistant-message ${message.role}`} key={message.id}>
              <div className="assistant-message-label">
                {message.role === "user" ? englishUi ? "You" : "أنت" : "ARQO"}
                {message.role === "assistant" && (() => {
                  const badge = assistantModeBadge(message.mode, englishUi);
                  return badge ? (
                    <span className={`assistant-mode-badge tone-${badge.tone}`} title={badge.title}>
                      {badge.label}
                    </span>
                  ) : null;
                })()}
              </div>
              <p dir="auto">{message.content}</p>
              {message.sources.length > 0 && (
                <div className="assistant-sources">
                  <span>{englishUi ? "Sources" : "المصادر"}</span>
                  {message.sources.map((source) => (
                    <Link href={source.href} key={`${message.id}-${source.href}`}>{source.label}</Link>
                  ))}
                </div>
              )}
            </article>
          )) : (
            <div className="assistant-empty">
              <span className="assistant-large-icon" aria-hidden="true">✳</span>
              <h3>{englishUi ? "How can I help?" : "كيف أقدر أساعدك؟"}</h3>
              <p>
                {englishUi
                  ? "I analyze quotations, imported invoices, products, and customers from your company records."
                  : "أحلل عروض الأسعار والفواتير المستوردة والمنتجات والعملاء من سجلات شركتك."}
              </p>
              <div className="assistant-suggestions">
                {(englishUi ? englishSuggestions : arabicSuggestions).map((item) => (
                  <button key={item} onClick={() => void sendQuestion(item)} type="button">{item}</button>
                ))}
              </div>
            </div>
          )}
          {pending && (
            <div className="assistant-thinking" role="status">
              <span className="assistant-thinking-dot" />
              {englishUi ? "Analyzing company records and preparing an answer…" : "جارٍ تحليل سجلات الشركة وتجهيز الإجابة…"}
            </div>
          )}
          <div ref={endRef} />
        </div>
        <form
          className="assistant-input"
          onSubmit={(event) => {
            event.preventDefault();
            void sendQuestion();
          }}
        >
          <label className="sr-only" htmlFor="assistant-question">
            {englishUi ? "Ask the assistant" : "اكتب سؤالك للمساعد"}
          </label>
          <textarea
            dir="auto"
            id="assistant-question"
            maxLength={2000}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void sendQuestion();
              }
            }}
            placeholder={englishUi
              ? "Ask about sales, quotations, products, or customers…"
              : "اسأل عن مبيعاتك، عروضك، منتجاتك أو عملائك…"}
            rows={2}
            value={question}
          />
          <button aria-label={englishUi ? "Send question" : "إرسال السؤال"} disabled={!question.trim() || pending} type="submit">
            ↑
          </button>
        </form>
        {error && <p className="assistant-error" role="alert">{error}</p>}
        {notice && <p className="assistant-safety-note" role="status">{notice}</p>}
        <p className="assistant-safety-note">
          {englishUi
            ? "Read-only analysis. The assistant does not create documents or change your data."
            : "المساعد للقراءة والتحليل فقط. لا ينشئ مستندًا أو يغيّر بياناتك."}
        </p>
      </div>
    </section>
  );
}
