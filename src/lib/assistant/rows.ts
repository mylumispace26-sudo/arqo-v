// صفوف رسائل المحادثة للإدراج الجماعي. كل صف يحمل كل الحقول، بما فيها sources،
// لأن الإدراج الجماعي يحوّل الحقل الغائب في صف إلى null فيفشل القيد.
export type MessageRowInput = {
  conversationId: string;
  organizationId: string;
  userId: string;
  question: string;
  answer: { content: string; sources: unknown[] };
};

export function messageRows(input: MessageRowInput) {
  const base = { conversation_id: input.conversationId, organization_id: input.organizationId, user_id: input.userId };
  return [
    { ...base, role: "user", content: input.question, sources: [] },
    { ...base, role: "assistant", content: input.answer.content, sources: input.answer.sources },
  ];
}
