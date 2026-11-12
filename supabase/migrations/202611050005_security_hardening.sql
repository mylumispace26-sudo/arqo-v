-- تقوية أمنية قبل الاختبار المحلي (انظر تقرير الإغلاق):
-- 1. save_quote_draft_with_images تتحقق من الصلاحية قبل فحص الصور (لا استكشاف لوجود الملفات دون صلاحية).
-- 2. record_audit_event بقائمة أحداث مسموحة، ومنفّذ وكيان من الشركة نفسها.
-- 3. سحب EXECUTE من PUBLIC وanon وauthenticated عن كل وظائف public، ثم منحه للدوال المستدعاة فقط.
-- الترتيب مهم: هذا الملف الأخير حتى لا تُعاد الامتيازات بعده. لا يُطبَّق تلقائيًا.

begin;

-- 1) الصور
create or replace function public.save_quote_draft_with_images(
  target_quote_id uuid,
  target_organization_id uuid,
  quote_data jsonb,
  item_data jsonb,
  target_document_language text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  item jsonb;
  item_index integer := 0;
  image_path_value text;
  saved_quote_id uuid;
  delivery_days_text text;
  delivery_days_value smallint;
begin
  if not public.has_permission(target_organization_id, case when target_quote_id is null then 'quotes.create' else 'quotes.edit' end) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if jsonb_typeof(item_data) <> 'array' or jsonb_array_length(item_data) < 1 then
    raise exception 'A quote must contain at least one item' using errcode = '22023';
  end if;

  delivery_days_text := nullif(btrim(coalesce(quote_data ->> 'delivery_days', '')), '');
  if delivery_days_text is not null then
    if delivery_days_text !~ '^[0-9]{1,3}$' or delivery_days_text::integer > 365 then
      raise exception 'مدة التوريد يجب أن تكون عدد أيام بين 0 و365.' using errcode = '22023';
    end if;
    delivery_days_value := delivery_days_text::smallint;
  end if;

  for item in select value from jsonb_array_elements(item_data)
  loop
    item_index := item_index + 1;
    image_path_value := nullif(btrim(coalesce(item ->> 'image_path', '')), '');

    if image_path_value is null then
      raise exception 'البند رقم % لا يحتوي صورة. كل بند يجب أن يملك صورة قبل الحفظ.', item_index
        using errcode = '22023';
    end if;
    if public.quote_item_image_organization_id(image_path_value) is distinct from target_organization_id then
      raise exception 'صورة البند رقم % لا تخص هذه الشركة.', item_index using errcode = '42501';
    end if;
    if not exists (
      select 1 from storage.objects stored_file
      where stored_file.bucket_id = 'quote-item-images'
        and stored_file.name = image_path_value
    ) then
      raise exception 'صورة البند رقم % غير موجودة في التخزين. أعد رفعها.', item_index using errcode = 'P0002';
    end if;
  end loop;

  saved_quote_id := public.save_quote_draft_with_language(
    target_quote_id,
    target_organization_id,
    quote_data,
    item_data,
    target_document_language
  );

  -- الدالة الأصلية تُرقّم البنود من 1، والمصفوفة تبدأ من 0، فنطابق position - 1.
  update public.quote_items quote_item
  set image_path = nullif(btrim(item_data -> (quote_item.position - 1) ->> 'image_path'), '')
  where quote_item.quote_id = saved_quote_id
    and quote_item.organization_id = target_organization_id;

  update public.quotes saved_quote
  set delivery_days = delivery_days_value
  where saved_quote.id = saved_quote_id
    and saved_quote.organization_id = target_organization_id;

  return saved_quote_id;
end;
$function$;

-- 2) سجل التدقيق
-- قائمة الأحداث التي يُسمح للعميل بتسجيلها. أي حدث آخر (فريق، شركة، صلاحيات، دعوات) يُكتب فقط من الوظائف الإدارية.
create or replace function public.record_audit_event(
  target_organization_id uuid,
  event_action text,
  event_entity_type text,
  event_entity_id text,
  event_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  allowed_actions constant text[] := array[
    'expense.created', 'expense.updated', 'expense.approved', 'expense.archived',
    'expense.payment_recorded', 'expense.attachment_added', 'expense.linked_invoice'
  ];
  target_entity_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  -- الهوية والشركة من الخادم فقط: المنفّذ هو auth.uid()، والعضوية النشطة شرط.
  if not public.is_org_member(target_organization_id) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if btrim(coalesce(event_action, '')) <> any (allowed_actions) then
    raise exception 'Audit action not allowed' using errcode = '42501';
  end if;

  if event_entity_type is distinct from 'expense' then
    raise exception 'Audit entity not allowed' using errcode = '42501';
  end if;

  -- الكيان يجب أن يكون مصروفًا من الشركة نفسها.
  if event_entity_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid audit entity' using errcode = '22023';
  end if;
  target_entity_id := event_entity_id::uuid;
  if not exists (
    select 1 from public.expenses expense
    where expense.id = target_entity_id
      and expense.organization_id = target_organization_id
  ) then
    raise exception 'Audit entity not found' using errcode = '42501';
  end if;

  if event_details is null
     or jsonb_typeof(event_details) <> 'object'
     or octet_length(event_details::text) > 4000 then
    raise exception 'Invalid audit details' using errcode = '22023';
  end if;

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, details)
  values (target_organization_id, current_user_id, btrim(event_action), 'expense', event_entity_id, event_details);
end;
$$;

-- 3) الامتيازات
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.accept_organization_invitation(text) to authenticated;
grant execute on function public.archive_quote(uuid, uuid, text) to authenticated;
grant execute on function public.can_write_quote_images(uuid) to authenticated;
grant execute on function public.cancel_organization_invitation(uuid, uuid) to authenticated;
grant execute on function public.change_quote_status(uuid, uuid, text) to authenticated;
grant execute on function public.create_organization_invitation(uuid, text, text, text, text, text[], text, timestamptz) to authenticated;
grant execute on function public.create_organization_profile(text, jsonb) to authenticated;
grant execute on function public.delete_quote(uuid, uuid, text) to authenticated;
grant execute on function public.delete_quote_draft(uuid, uuid) to authenticated;
grant execute on function public.expense_attachment_organization_id(text) to authenticated;
grant execute on function public.get_customer_transaction_summaries(uuid) to authenticated;
grant execute on function public.get_purchase_invoice_stats(uuid, date, date) to authenticated;
grant execute on function public.get_quote_stats(uuid) to authenticated;
grant execute on function public.get_sales_invoice_stats(uuid, date, date) to authenticated;
grant execute on function public.has_permission(uuid, text) to authenticated;
grant execute on function public.import_purchase_invoice_batch(uuid, text, text, jsonb) to authenticated;
grant execute on function public.import_sales_invoice_batch(uuid, text, text, jsonb) to authenticated;
grant execute on function public.invoice_document_organization_id(text) to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.product_image_organization_id(text) to authenticated;
grant execute on function public.quote_item_image_organization_id(text) to authenticated;
grant execute on function public.record_audit_event(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.save_quote_draft(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) to authenticated;
grant execute on function public.save_quote_draft_with_language(uuid, uuid, jsonb, jsonb, text) to authenticated;
grant execute on function public.set_organization_member_status(uuid, uuid, text) to authenticated;
grant execute on function public.team_permission_catalog() to authenticated;
grant execute on function public.team_role_for_template(text) to authenticated;
grant execute on function public.team_template_permissions(text) to authenticated;
grant execute on function public.unarchive_quote(uuid, uuid, text) to authenticated;
grant execute on function public.update_organization_bank_details(jsonb) to authenticated;
grant execute on function public.update_organization_member_access(uuid, uuid, text[], text) to authenticated;
grant execute on function public.update_organization_profile(jsonb) to authenticated;
grant execute on function public.update_own_profile(text, text, text) to authenticated;

commit;
