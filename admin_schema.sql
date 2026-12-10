-- Admin app additions to the shared contract. Safe to run more than once.
-- 1) Extra columns / tables the admin app needs
alter table if exists app_devices add column if not exists status text not null default 'active';
alter table if exists app_devices add column if not exists reset_at timestamptz;
alter table if exists app_notices add column if not exists user_id uuid;

create table if not exists app_config (key text primary key, value jsonb not null default '{}'::jsonb, updated_at timestamptz default now());
create table if not exists app_tool_overrides (id bigserial primary key, tool_key text not null, scope text not null check (scope in ('user','device')), target text not null, enabled boolean not null, unique (tool_key, scope, target));
create table if not exists app_admins (email text primary key);
create table if not exists admin_audit (id bigserial primary key, admin_email text, action text, target text, at timestamptz default now());

-- 2) Who is an admin: a row in app_admins matching the signed-in Supabase Auth email
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email','')));
$$;

-- 3) Delete a user completely (profile + auth account); devices stay but are detached
create or replace function admin_delete_user(uid uuid) returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'not admin'; end if;
  update app_devices set user_id = null where user_id = uid;
  delete from toolbox_settings where user_id = uid;
  delete from app_tool_overrides where scope = 'user' and target = uid::text;
  delete from app_users where id = uid;
  delete from auth.users where id = uid;
end $$;

-- 4) RLS: admins get full access to every table; everyone may read public config
do $$
declare t text;
begin
  foreach t in array array['app_users','app_devices','toolbox_settings','toolbox_usage','app_tools','app_notices','app_releases','admin_audit','app_config','app_tool_overrides','app_admins'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using (is_admin()) with check (is_admin())', t);
  end loop;
  foreach t in array array['app_tools','app_config','app_releases'] loop
    execute format('drop policy if exists public_read on %I', t);
    execute format('create policy public_read on %I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- 5) Seed config and the first admin (change the email)
insert into app_config(key,value) values
 ('maintenance','{"on":false,"message":"التطبيق تحت الصيانة حاليًا."}'),
 ('update_policy','{"min_version":"1.0.0","force":false,"message":"يوجد تحديث جديد."}'),
 ('branding','{"app_name":"صندوق أدوات","tagline":"كل أدواتك في مكان واحد","primary":"#0f766e","accent":"#f59e0b","radius":16,"default_theme":"auto","welcome":"أهلاً بك"}'),
 ('defaults','{"paper":"A4","quality":80,"max_image_px":2048,"signup_required":false,"sync_enabled":true,"language":"ar"}'),
 ('flags','{"allow_signup":true,"show_notices":true,"collect_usage":true,"show_ads":false}')
on conflict (key) do nothing;
-- insert into app_admins(email) values ('YOUR_ADMIN_EMAIL');
