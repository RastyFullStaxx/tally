-- One row per account: the whole notebook, sealed on the phone before it leaves (src/sync/crypto.ts). The server learns
-- whose it is, how big it is and when it changed, and nothing about what's in it. See docs/adr/0008.

create table public.vaults (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- Goes up by one on every save. A phone may only replace the version it has read.
  version bigint not null default 1,
  -- The notebook's key, wrapped once per way of opening it: { "recovery": ... }. Useless without the code.
  slots jsonb not null check (octet_length(slots::text) <= 8000),
  -- The sealed notebook in base64. The limit is about 3 MB sealed, far past one person's lifetime of entries.
  body text not null check (octet_length(body) <= 4000000),
  updated_at timestamptz not null default now()
);

-- The version check. A phone saves with
--   PATCH /rest/v1/vaults?user_id=eq.<me>&version=eq.<the version it read>
-- which is one UPDATE with both in its WHERE. If another phone saved first, no row matches, the answer is an empty list,
-- and the phone reads and merges again. Two saves at the same moment wait for each other on the row, so only one can
-- match. The number is raised here and not by the phone, so no build can save without raising it.
create function public.next_vault_version() returns trigger language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end
$$;

-- Only the trigger runs it.
revoke execute on function public.next_vault_version() from public, anon, authenticated, service_role;

create trigger next_vault_version before update on public.vaults for each row execute function public.next_vault_version();

-- Who may touch the table at all. Some projects hand every new table to every role, so take it all back first.
-- Signed out: nothing. The secret key: nothing either, because no server of ours reads vaults.
revoke all on public.vaults from public, anon, authenticated, service_role;

-- Signed in: read, create and delete, and write only the two columns a phone owns. The account, the version and the
-- time are the database's, so a request that tries to set them is refused.
grant select, delete on public.vaults to authenticated;
grant insert (slots, body) on public.vaults to authenticated;
grant update (slots, body) on public.vaults to authenticated;

-- Which rows: only your own. With row security on, anything no policy allows is denied.
alter table public.vaults enable row level security;

-- Reading: your own copy. Updates and deletes need this too, because Postgres has to see a row to change it.
create policy "read your own vault" on public.vaults for select to authenticated
  using ((select auth.uid()) = user_id);

-- The first save. The account comes from the sign-in by default, and this refuses a row for anyone else.
create policy "create your own vault" on public.vaults for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Every save after that: `using` finds only your row, and `with check` keeps it yours afterwards.
create policy "save your own vault" on public.vaults for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- "Delete the copy in my account". Deleting the account itself removes the row too (`on delete cascade`).
create policy "delete your own vault" on public.vaults for delete to authenticated
  using ((select auth.uid()) = user_id);
