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
