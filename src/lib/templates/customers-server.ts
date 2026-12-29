import type { getQuoteWorkspace } from "@/lib/quotes/server";
import type { TemplateCustomer } from "@/lib/templates/customer-list";

type WorkspaceSupabase = Awaited<ReturnType<typeof getQuoteWorkspace>>["supabase"];

// قائمة العملاء النشطين للشركة، لتعبئة حقل العميل في النماذج
export async function loadTemplateCustomers(supabase: WorkspaceSupabase, organizationId: string): Promise<TemplateCustomer[]> {
  const { data } = await supabase
    .from("customers")
    .select("id, name, phone, email, address, city")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .order("name")
    .limit(1000);
  return (data ?? []) as TemplateCustomer[];
}

// تحقق على الخادم أن اسم العميل موجود في قائمة العملاء. يعيد رسالة الخطأ أو null عند النجاح.
export async function assertListedCustomer(
  supabase: WorkspaceSupabase,
  organizationId: string,
  name: string,
): Promise<string | null> {
  const trimmed = name.trim();
  const { data, error } = await supabase
    .from("customers")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .eq("name", trimmed)
    .limit(1);
  if (error) return `تعذر التحقق من العميل: ${error.message}`;
  if (!data || data.length === 0) return "اختر العميل من قائمة العملاء. إن لم يكن موجودًا، أضفه أولًا من صفحة العملاء.";
  return null;
}
