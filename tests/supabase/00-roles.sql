-- Roles a Supabase project already has, for the local test database.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role authenticator login noinherit password 'authenticator';
grant anon to authenticator;
grant authenticated to authenticator;
