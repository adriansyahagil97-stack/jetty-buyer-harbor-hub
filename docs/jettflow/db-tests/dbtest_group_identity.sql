-- Tests for migration 0011 (group identity, Phase 3A finding T1). Run on a throw-away database with 0000–0011.
-- Every message item must carry a WhatsApp group id "<digits>@g.us"; names alone never identify a group.
-- All group names and texts here are test data ("[UJI] ...", "UJI-...", "RAHASIA-..." must never be stored).
\set ON_ERROR_STOP 0
\pset pager off
create schema if not exists t;
drop table if exists t.results;
create table t.results (n serial, name text, ok boolean, detail text);
grant usage on schema t to anon, authenticated; grant all on t.results to anon, authenticated;
grant usage on sequence t.results_n_seq to anon, authenticated;
create or replace function t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into t.results(name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail) $$;
create or replace function t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, sqlerrm);
end $$;
create table if not exists t.keys (device_id uuid primary key, secret text);
grant all on t.keys to anon, authenticated;
create or replace function t.now_ms() returns bigint language sql as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;
create or replace function t.nonce() returns text language sql as $$ select replace(gen_random_uuid()::text, '-', '') $$;
-- Signs like the phone does (security definer: the test roles need no access to the extensions schema).
create or replace function t.sig(p_dev uuid, p_ts bigint, p_nonce text, p_body text) returns text language sql security definer as $$
  select encode(extensions.hmac(convert_to(p_dev::text || E'\n' || p_ts::text || E'\n' || p_nonce || E'\n' || p_body, 'UTF8'),
    decode((select secret from t.keys where device_id = p_dev), 'base64'), 'sha256'), 'hex')
$$;
-- A signed push the way the phone sends it.
create or replace function t.push(p_dev uuid, p_items jsonb, p_readings jsonb default '{}'::jsonb) returns jsonb
language plpgsql as $$
declare v_ts bigint := t.now_ms(); v_nonce text := t.nonce(); v_body text := jsonb_build_object('v', 1, 'items', p_items)::text;
begin
  return public.ingest_device_push(p_dev, v_ts, v_nonce, v_body, t.sig(p_dev, v_ts, v_nonce, v_body), 'rules-v1', p_readings);
end $$;
create or replace function t.msg(p_id text, p_title text, p_text text, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('kind', 'message', 'id', p_id, 'app', 'com.whatsapp.w4b', 'group', true, 'group_title', p_title,
    'sender', 'UJI Operator', 'text', p_text, 'posted_at', t.now_ms() - 60000, 'truncated', false) || p_extra
$$;
create or replace function t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', null, 'confidence', 'high', 'evidence', p_evidence) || p_extra
$$;
create or replace function t.status_of(p jsonb, i integer) returns text language sql as $$ select p -> 'results' -> i ->> 'status' $$;
grant execute on all functions in schema t to anon, authenticated;

reset role;
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL');
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2');
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x'), ('00000000-0000-0000-0000-0000000000b1','creator1@x'),
 ('00000000-0000-0000-0000-0000000000a2','admin2@x');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1','admin'), ('00000000-0000-0000-0000-0000000000b1','activity_creator'),
 ('00000000-0000-0000-0000-0000000000a2','admin');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql

\set A '''00000000-0000-0000-0000-0000000000a1'''
\set A2 '''00000000-0000-0000-0000-0000000000a2'''
\set K1 '''00000000-0000-0000-0000-0000000000b1'''

-- ===== setup: one paired test device, two allowed [UJI] groups =====
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_create('HP uji identitas grup') as created \gset
select (:'created'::jsonb ->> 'device_id') as dev \gset
select (:'created'::jsonb ->> 'pairing_code') as code \gset
select public.ingest_device_add_group(:'dev', '[UJI] JETTYFLOW') as g1 \gset
select public.ingest_device_add_group(:'dev', '[UJI] KEDUA') as g2 \gset
set role anon; select set_config('request.jwt.claim.sub', '', false);
select public.ingest_device_pair(:'code', '{"device_model":"UJI Pixel","app_version":"0.2.0","android_sdk":"34"}') as paired \gset
reset role;
insert into t.keys values ((:'paired'::jsonb ->> 'device_id')::uuid, :'paired'::jsonb ->> 'secret');
\set K1 '''120363000000000001@g.us'''
\set K2 '''120363999999999999@g.us'''
\set K3 '''120363000000000003@g.us'''

-- 1. valid group id: stored, and the first id seen is pinned
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('v1', '[UJI] JETTYFLOW', 'UJI-ID-VALID siap', jsonb_build_object('group_key', :K1)))) as r1 \gset
reset role;
select t.ok('1. valid group id: stored and pinned', t.status_of(:'r1', 0) = 'PROCESSED'
  and exists (select 1 from public.incoming_messages where raw_text = 'UJI-ID-VALID siap')
  and (select group_key from public.ingest_device_groups where id = :'g1') = :K1, :'r1');
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('v2', '[uji]  jettyflow', 'UJI-ID-VALID-2 siap', jsonb_build_object('group_key', :K1)))) as r1b \gset
reset role;
select t.ok('1b. pinned id and the same name (case and spaces ignored): stored', t.status_of(:'r1b', 0) = 'PROCESSED', :'r1b');

-- 2. no group id: refused unstored, never matched by name, never pinned
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(
  t.msg('n1', '[UJI] JETTYFLOW', 'RAHASIA-TANPA-ID-1'),
  t.msg('n2', '[UJI] JETTYFLOW', 'RAHASIA-TANPA-ID-2', '{"group_key": null}'),
  t.msg('n3', '[UJI] JETTYFLOW', 'RAHASIA-TANPA-ID-3', '{"group_key": "  "}'),
  t.msg('n4', '[UJI] KEDUA', 'RAHASIA-TANPA-ID-4'))) as r2 \gset
reset role;
select t.ok('2. no group id (pinned or not yet pinned group): REJECTED_GROUP_ID_MISSING, nothing stored, nothing pinned',
  (select bool_and(e ->> 'status' = 'REJECTED_GROUP_ID_MISSING') and count(*) = 4 from jsonb_array_elements(:'r2'::jsonb -> 'results') e)
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-TANPA-ID%')
  and (select group_key from public.ingest_device_groups where id = :'g2') is null, :'r2');

-- 3. a different id for the pinned group
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('d1', '[UJI] JETTYFLOW', 'RAHASIA-ID-BEDA', jsonb_build_object('group_key', :K2)))) as r3 \gset
reset role;
select t.ok('3. different id for a pinned group: REJECTED_GROUP, not stored, pin unchanged', t.status_of(:'r3', 0) = 'REJECTED_GROUP'
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-ID-BEDA%')
  and (select group_key from public.ingest_device_groups where id = :'g1') = :K1, :'r3');

-- 4. same name, other id (another group renamed to the allowed name)
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('s1', '[UJI]  jettyflow', 'RAHASIA-NAMA-SAMA', jsonb_build_object('group_key', '120363555555555555@g.us')))) as r4 \gset
reset role;
select t.ok('4. same name but another id: REJECTED_GROUP, not stored', t.status_of(:'r4', 0) = 'REJECTED_GROUP'
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-NAMA-SAMA%'), :'r4');

-- 5. ids of a person
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(
  t.msg('p1', '[UJI] JETTYFLOW', 'RAHASIA-PRIBADI-1', '{"group_key": "6281234567890@s.whatsapp.net"}'),
  t.msg('p2', '[UJI] JETTYFLOW', 'RAHASIA-PRIBADI-2', '{"group_key": "123456789012345@lid"}'),
  t.msg('p3', '[UJI] KEDUA', 'RAHASIA-PRIBADI-3', '{"group_key": "6281234567890@c.us"}'))) as r5 \gset
reset role;
select t.ok('5. person ids: REJECTED_NOT_GROUP, nothing stored, nothing pinned',
  (select bool_and(e ->> 'status' = 'REJECTED_NOT_GROUP') and count(*) = 3 from jsonb_array_elements(:'r5'::jsonb -> 'results') e)
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-PRIBADI%')
  and (select group_key from public.ingest_device_groups where id = :'g2') is null, :'r5');

-- 6. broadcast list, Status, channel, look-alike
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(
  t.msg('b1', '[UJI] JETTYFLOW', 'RAHASIA-SIARAN-1', '{"group_key": "1234567890@broadcast"}'),
  t.msg('b2', '[UJI] JETTYFLOW', 'RAHASIA-SIARAN-2', '{"group_key": "status@broadcast"}'),
  t.msg('b3', '[UJI] JETTYFLOW', 'RAHASIA-SIARAN-3', '{"group_key": "120363000000000009@newsletter"}'),
  t.msg('b4', '[UJI] KEDUA', 'RAHASIA-SIARAN-4', '{"group_key": "120363000000000003@g.us.evil"}'),
  t.msg('b5', '[UJI] KEDUA', 'RAHASIA-SIARAN-5', '{"group_key": "120363000000000003@g.us\nx"}'))) as r6 \gset
reset role;
select t.ok('6. broadcast, Status, channel and look-alike ids: REJECTED_NOT_GROUP, nothing stored',
  (select bool_and(e ->> 'status' = 'REJECTED_NOT_GROUP') and count(*) = 5 from jsonb_array_elements(:'r6'::jsonb -> 'results') e)
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-SIARAN%')
  and (select group_key from public.ingest_device_groups where id = :'g2') is null, :'r6');

-- 7. a group that is not registered, with a valid id
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('u1', '[UJI] GRUP LAIN', 'RAHASIA-BELUM-TERDAFTAR', jsonb_build_object('group_key', :K2)))) as r7 \gset
reset role;
select t.ok('7. unregistered group: REJECTED_GROUP, not stored, its title kept nowhere', t.status_of(:'r7', 0) = 'REJECTED_GROUP'
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-BELUM%')
  and not exists (select 1 from public.ingest_device_events where detail::text like '%GRUP LAIN%')
  and not exists (select 1 from public.ingest_device_groups where group_key = :K2), :'r7');

-- 8. the pinned group renamed in WhatsApp (same id, new name)
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('r1', '[UJI] JETTYFLOW BARU', 'RAHASIA-GANTI-NAMA', jsonb_build_object('group_key', :K1)))) as r8 \gset
reset role;
select t.ok('8. renamed group: REJECTED_GROUP_RENAMED, not stored, reported with the registered name only',
  t.status_of(:'r8', 0) = 'REJECTED_GROUP_RENAMED'
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-GANTI-NAMA%')
  and exists (select 1 from public.ingest_device_events where device_id = :'dev' and kind = 'GAP'
              and detail ->> 'reason' = 'GROUP_RENAMED' and detail ->> 'group_title' = '[UJI] JETTYFLOW')
  and not exists (select 1 from public.ingest_device_events where detail::text like '%JETTYFLOW BARU%'), :'r8');
-- 8b. an id pinned to one allowed group, sent under the name of another allowed group
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('r2', '[UJI] KEDUA', 'RAHASIA-ID-GRUP-LAIN', jsonb_build_object('group_key', :K1)))) as r8b \gset
reset role;
select t.ok('8b. id of one allowed group under the name of another: REJECTED_GROUP_RENAMED, KEDUA stays unpinned',
  t.status_of(:'r8b', 0) = 'REJECTED_GROUP_RENAMED'
  and not exists (select 1 from public.incoming_messages where raw_text like 'RAHASIA-ID-GRUP-LAIN%')
  and (select group_key from public.ingest_device_groups where id = :'g2') is null, :'r8b');
-- 8c. the administrator registers the new name (old entry removed): accepted and pinned again
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_remove_group(:'g1') is not null as removed \gset
select public.ingest_device_add_group(:'dev', '[UJI] JETTYFLOW BARU') as g1b \gset
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('r3', '[UJI] JETTYFLOW BARU', 'UJI-NAMA-BARU siap', jsonb_build_object('group_key', :K1)))) as r8c \gset
reset role;
select t.ok('8c. after the admin registers the new name: stored and pinned', t.status_of(:'r8c', 0) = 'PROCESSED'
  and (select group_key from public.ingest_device_groups where id = :'g1b') = :K1, :'r8c');

-- reports and counters
select t.ok('rejections are counted without text or title',
  (select sum((detail ->> 'group_id_missing')::int) = 4 and sum((detail ->> 'renamed')::int) = 2
     and sum((detail ->> 'not_group')::int) = 8 and sum((detail ->> 'not_allowed_group')::int) = 3
   from public.ingest_device_events where device_id = :'dev' and kind = 'REJECTED')
  and not exists (select 1 from public.ingest_device_events where detail::text like '%RAHASIA%'));
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(
  jsonb_build_object('kind', 'gap', 'id', 'g-1', 'reason', 'GROUP_ID_MISSING', 'group_title', '[UJI] KEDUA', 'at', t.now_ms()),
  jsonb_build_object('kind', 'gap', 'id', 'g-2', 'reason', 'GROUP_RENAMED', 'group_title', '[UJI] GRUP LAIN', 'at', t.now_ms()),
  jsonb_build_object('kind', 'heartbeat', 'id', 'h-1', 'at', t.now_ms(), 'stats',
    '{"dropped_other_profile": 1, "dropped_no_group_id": 2, "dropped_renamed": 3, "secret": "x"}'::jsonb))) as rg \gset
reset role;
select t.ok('new gap reasons kept; a title is kept only for an allowed group',
  exists (select 1 from public.ingest_device_events where device_id = :'dev' and detail ->> 'reason' = 'GROUP_ID_MISSING' and detail ->> 'group_title' = '[UJI] KEDUA')
  and exists (select 1 from public.ingest_device_events where device_id = :'dev' and detail ->> 'reason' = 'GROUP_RENAMED' and detail ->> 'group_title' is null)
  and not exists (select 1 from public.ingest_device_events where detail::text like '%GRUP LAIN%'), :'rg');
select t.ok('new phone counters accepted, unknown keys dropped',
  (select last_heartbeat ->> 'dropped_no_group_id' = '2' and last_heartbeat ->> 'dropped_renamed' = '3'
     and last_heartbeat ->> 'dropped_other_profile' = '1' and not (last_heartbeat ? 'secret') from public.ingest_devices where id = :'dev'));

select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
