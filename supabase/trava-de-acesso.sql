-- Trava de acesso do Treinador de Corrida.
-- Rodar uma vez no SQL Editor do Supabase, trocando SEU_EMAIL pelo e-mail da conta administradora.

create table if not exists public.tc_acesso (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  liberado boolean not null default false,
  admin boolean not null default false,
  valido_ate date,
  criado_em timestamptz not null default now(),
  liberado_em timestamptz
);
alter table public.tc_acesso enable row level security;

create or replace function public.tc_sou_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tc_acesso where user_id = (select auth.uid()) and admin);
$$;

create or replace function public.tc_tenho_acesso() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tc_acesso
    where user_id = (select auth.uid())
      and (admin or (liberado and (valido_ate is null or valido_ate >= current_date)))
  );
$$;

revoke execute on function public.tc_sou_admin() from public, anon;
revoke execute on function public.tc_tenho_acesso() from public, anon;
grant execute on function public.tc_sou_admin() to authenticated;
grant execute on function public.tc_tenho_acesso() to authenticated;

-- toda conta nova entra na lista como "aguardando"
create or replace function public.tc_nova_conta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tc_acesso (user_id, email) values (new.id, new.email)
  on conflict (user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists tc_nova_conta on auth.users;
create trigger tc_nova_conta after insert on auth.users
  for each row execute function public.tc_nova_conta();

-- contas que já existem ficam liberadas; a administradora é marcada pelo e-mail
insert into public.tc_acesso (user_id, email, liberado, liberado_em)
  select id, email, true, now() from auth.users
  on conflict (user_id) do nothing;
update public.tc_acesso set admin = true, liberado = true where email = 'SEU_EMAIL';

-- cada conta vê só a própria linha; a administradora vê e altera todas
drop policy if exists "ver o proprio acesso ou todos se admin" on public.tc_acesso;
create policy "ver o proprio acesso ou todos se admin" on public.tc_acesso
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tc_sou_admin()));
drop policy if exists "so admin altera acessos" on public.tc_acesso;
create policy "so admin altera acessos" on public.tc_acesso
  for update to authenticated
  using ((select public.tc_sou_admin()))
  with check ((select public.tc_sou_admin()));

-- os dados só podem ser lidos e gravados por contas liberadas
drop policy if exists "cada conta acessa so o proprio estado" on public.tc_estado;
drop policy if exists "dono com acesso liberado" on public.tc_estado;
create policy "dono com acesso liberado" on public.tc_estado
  for all to authenticated
  using ((select auth.uid()) = user_id and (select public.tc_tenho_acesso()))
  with check ((select auth.uid()) = user_id and (select public.tc_tenho_acesso()));

drop policy if exists "cada conta acessa so os proprios treinos" on public.tc_treinos;
drop policy if exists "dono com acesso liberado" on public.tc_treinos;
create policy "dono com acesso liberado" on public.tc_treinos
  for all to authenticated
  using ((select auth.uid()) = user_id and (select public.tc_tenho_acesso()))
  with check ((select auth.uid()) = user_id and (select public.tc_tenho_acesso()));
