-- This project does not grant table privileges to service_role by default.
-- service_role (SUPABASE_SECRET_KEY, server-only) bypasses RLS but still needs table privileges.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
