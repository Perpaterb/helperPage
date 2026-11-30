-- HelperPage encrypted sync (US-016 to US-019).
--
-- Run once in the Supabase dashboard: SQL Editor, paste this file, Run.
-- Safe to run again: it only creates what is missing and replaces the functions.
--
-- What the server holds: for each vault, the SHA-256 hash of its write token,
-- and rows of encrypted data. Browsers encrypt before sending, with keys made
-- from the 12 word sync code, so nothing here can be read without the code.
-- The tables live in their own schema, which the Data API does not expose, and
-- row level security is on with no policies, so the only way in is the three
-- functions at the bottom.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists hp_sync;
revoke all on schema hp_sync from public;

create table if not exists hp_sync.vaults (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  write_hash bytea not null,
  created_at timestamptz not null default now()
);

create sequence if not exists hp_sync.rev_seq;

create table if not exists hp_sync.rows (
  vault_id text not null references hp_sync.vaults (id) on delete cascade,
  row_id text not null check (row_id ~ '^[0-9a-f]{64}$'),
  rev bigint not null,
  data text, -- base64 of IV and ciphertext; null marks a deleted row
  primary key (vault_id, row_id)
);
create index if not exists rows_vault_rev on hp_sync.rows (vault_id, rev);

alter table hp_sync.vaults enable row level security;
alter table hp_sync.rows enable row level security;
revoke all on all tables in schema hp_sync from public;
revoke all on all sequences in schema hp_sync from public;

-- Saves rows into a vault, creating the vault on its first save. Each row is
-- {id, base, data}: base is the revision the browser last saw for that row,
-- data the encrypted text, or null to delete it. A deleted row stays deleted:
-- a save based on a copy from before the delete is refused for that row.
-- Saves to one vault are serialised by locking its row, so revisions always
-- increase in the order saves are committed and a pull never misses one.
create or replace function public.hp_save(p_vault text, p_token text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash bytea;
  v_stored bytea;
  r jsonb;
  v_id text;
  v_data text;
  v_base bigint;
  v_rev bigint;
  v_old_rev bigint;
  v_old_gone boolean;
  v_bytes bigint;
  v_count bigint;
  v_out jsonb := '[]'::jsonb;
begin
  if p_vault is null or p_vault !~ '^[0-9a-f]{64}$' or p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'bad_request';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'bad_request';
  end if;
  v_hash := extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');

  select write_hash into v_stored from hp_sync.vaults where id = p_vault for update;
  if not found then
    insert into hp_sync.vaults (id, write_hash) values (p_vault, v_hash);
    perform 1 from hp_sync.vaults where id = p_vault for update;
  elsif v_stored <> v_hash then
    raise exception 'not_allowed';
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    v_id := r ->> 'id';
    if v_id is null or v_id !~ '^[0-9a-f]{64}$' then
      raise exception 'bad_request';
    end if;
    if jsonb_typeof(r -> 'data') not in ('string', 'null') then
      raise exception 'bad_request';
    end if;
    v_data := r ->> 'data';
    if v_data is not null and length(v_data) > 2097152 then
      raise exception 'row_too_big';
    end if;
    v_base := coalesce((r ->> 'base')::bigint, 0);

    select rev, data is null into v_old_rev, v_old_gone
      from hp_sync.rows where vault_id = p_vault and row_id = v_id;
    if found and v_old_gone and v_old_rev > v_base then
      v_out := v_out || jsonb_build_object('id', v_id, 'rev', v_old_rev, 'refused', true);
      continue;
    end if;

    v_rev := nextval('hp_sync.rev_seq');
    insert into hp_sync.rows (vault_id, row_id, rev, data) values (p_vault, v_id, v_rev, v_data)
      on conflict (vault_id, row_id) do update set rev = excluded.rev, data = excluded.data;
    v_out := v_out || jsonb_build_object('id', v_id, 'rev', v_rev);
  end loop;

  select coalesce(sum(length(data)), 0), count(*) into v_bytes, v_count
    from hp_sync.rows where vault_id = p_vault and data is not null;
  if v_bytes > 5 * 1024 * 1024 then
    raise exception 'vault_too_big'; -- undoes this whole save
  end if;
  if v_count > 5000 then
    raise exception 'too_many_rows';
  end if;

  return jsonb_build_object('rows', v_out);
end;
$$;

-- Rows of a vault changed after revision p_since, oldest first, up to 1000 at
-- a time ("more" says there are others). Deleted rows come back with null data.
create or replace function public.hp_pull(p_vault text, p_since bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_n int;
begin
  if p_vault is null or p_vault !~ '^[0-9a-f]{64}$' then
    raise exception 'bad_request';
  end if;
  if not exists (select 1 from hp_sync.vaults where id = p_vault) then
    return jsonb_build_object('exists', false);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', row_id, 'rev', rev, 'data', data) order by rev), '[]'::jsonb),
         count(*)
    into v_rows, v_n
    from (
      select row_id, rev, data from hp_sync.rows
       where vault_id = p_vault and rev > coalesce(p_since, 0)
       order by rev
       limit 1000
    ) changed;
  return jsonb_build_object('exists', true, 'rows', v_rows, 'more', v_n = 1000);
end;
$$;

-- Deletes a vault and all its rows. Needs the write token.
create or replace function public.hp_delete_vault(p_vault text, p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_vault is null or p_vault !~ '^[0-9a-f]{64}$' or p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'bad_request';
  end if;
  delete from hp_sync.vaults
   where id = p_vault and write_hash = extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
  if not found then
    if exists (select 1 from hp_sync.vaults where id = p_vault) then
      raise exception 'not_allowed';
    end if;
    return false;
  end if;
  return true;
end;
$$;

revoke all on function public.hp_save(text, text, jsonb) from public;
revoke all on function public.hp_pull(text, bigint) from public;
revoke all on function public.hp_delete_vault(text, text) from public;
grant execute on function public.hp_save(text, text, jsonb) to anon, authenticated;
grant execute on function public.hp_pull(text, bigint) to anon, authenticated;
grant execute on function public.hp_delete_vault(text, text) to anon, authenticated;
