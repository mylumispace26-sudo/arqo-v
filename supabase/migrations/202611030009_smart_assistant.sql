-- Consolidated legacy source: 202611010007_smart_assistant.sql
create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id, user_id)
);

create index assistant_conversations_user_updated_idx
  on public.assistant_conversations (organization_id, user_id, updated_at desc);

create table public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  organization_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(btrim(content)) between 1 and 10000),
  sources jsonb not null default '[]'::jsonb
    check (jsonb_typeof(sources) = 'array'),
  created_at timestamptz not null default now(),
  foreign key (conversation_id, organization_id, user_id)
    references public.assistant_conversations (id, organization_id, user_id)
    on delete cascade
);

create index assistant_messages_conversation_created_idx
  on public.assistant_messages (conversation_id, created_at);

alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

create policy "Users can view their assistant conversations"
  on public.assistant_conversations for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );

create policy "Users can create their assistant conversations"
  on public.assistant_conversations for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );

create policy "Users can update their assistant conversations"
  on public.assistant_conversations for update to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  )
  with check (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );

create policy "Users can delete their assistant conversations"
  on public.assistant_conversations for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );

create policy "Users can view their assistant messages"
  on public.assistant_messages for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );

create policy "Users can create their assistant messages"
  on public.assistant_messages for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
    and exists (
      select 1
      from public.assistant_conversations conversation
      where conversation.id = public.assistant_messages.conversation_id
        and conversation.organization_id = public.assistant_messages.organization_id
        and conversation.user_id = (select auth.uid())
    )
  );

create policy "Users can delete their assistant messages"
  on public.assistant_messages for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );
