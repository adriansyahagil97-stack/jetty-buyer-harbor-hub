-- Tests for migration 0007 (Android receiver devices, Stage 0). Run on a throw-away database with 0000–0007 applied,
-- or 0000–0008. With 0008 (finding F-1) the expected results differ on purpose where its rules apply:
--   * a new device starts in shadow mode (REVIEW_ONLY) and AUTO is refused until an admin allows it;
--   * an arrival (ARV) read from a phone always goes to the Review Queue; a reviewer approves it.
-- The automatic path is unlocked here ONLY inside this throw-away database to test it; Preview stays locked.
-- All barge, tug and group names here are test data ("UJI ...", "[UJI] ...").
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
    'sender', 'UJI Operator', 'text', p_text, 'posted_at', t.now_ms() - 60000, 'truncated', false,
    -- Since Phase 3A the phone sends only messages that carry a WhatsApp group id; one stable id per title
    -- ("[UJI] JETTYFLOW" gets the id the pinning tests below use). An item can still override it.
    'group_key', case when lower(regexp_replace(trim(p_title), '\s+', ' ', 'g')) = '[uji] jettyflow' then '120363000000000001@g.us'
      else '120363' || lpad((abs(hashtext(lower(regexp_replace(trim(p_title), '\s+', ' ', 'g')))) % 1000000000000)::text, 12, '0') || '@g.us' end)
    || p_extra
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
-- g8: is the 0008 reading guard installed?
select to_regprocedure('public._reading_guard(public.incoming_messages,jsonb)') is not null as g8 \gset

-- A pasted test message that must survive deleting the device's test data.
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select public.submit_incoming_message(E'[UJI] BG UJI BG 90\n19-12-2026\n07:00 Arrival at Jetty', 'PASTE', 'OTHER', now() - interval '1 hour',
  null, null, true, null) as pasted \gset
select t.expect_err('browser cannot submit as channel ANDROID',
  $$select public.submit_incoming_message('x', 'ANDROID', 'OTHER', null, null, null, true, null)$$, 'CHANNEL_INVALID');

-- ===== registering a device: admin only =====
select t.expect_err('non-admin cannot register a device', $$select public.ingest_device_create('HP uji', 'AUTO')$$, 'FORBIDDEN');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('anonymous cannot register a device', $$select public.ingest_device_create('HP uji', 'AUTO')$$, 'permission denied');
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
-- No mode given: the migration's default (0007: AUTO, 0008: REVIEW_ONLY).
select public.ingest_device_create('HP uji 1') as created \gset
select (:'created'::jsonb ->> 'device_id') as dev \gset
select (:'created'::jsonb ->> 'pairing_code') as code \gset
reset role;
select t.ok('pairing code shown once, only its hash kept',
  :'code' ~ '^[A-Z2-9]{5}-[A-Z2-9]{5}$'
  and not exists (select 1 from public.ingest_pairing_codes where code_hash ilike '%' || replace(:'code', '-', '') || '%')
  and (select count(*) from public.ingest_pairing_codes where device_id = :'dev') = 1, :'code');
select t.ok('every device is a test device in Stage 0', (select is_test and status = 'PENDING' from public.ingest_devices where id = :'dev'));
select t.expect_err('a device cannot be made a non-test device', format('update public.ingest_devices set is_test = false where id = %L', :'dev'), 'check');

set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.expect_err('real (non-[UJI]) group refused for a test device',
  format('select public.ingest_device_add_group(%L, %L)', :'dev', 'Grup Operasional Jetty'), 'TEST_GROUP_REQUIRED');
select public.ingest_device_add_group(:'dev', '[UJI]  JETTYFLOW') as g1 \gset
select t.expect_err('same group twice refused', format('select public.ingest_device_add_group(%L, %L)', :'dev', '[uji] jettyflow'), 'GROUP_EXISTS');
select t.ok('admin sees the device and its group',
  (select count(*) from public.ingest_devices) = 1 and (select count(*) from public.ingest_device_groups where title = '[UJI] JETTYFLOW') = 1);
select set_config('request.jwt.claim.sub', :K1, false);
select t.ok('non-admin sees no devices or groups', (select count(*) from public.ingest_devices) = 0 and (select count(*) from public.ingest_device_groups) = 0);
select t.expect_err('non-admin cannot read pairing codes', 'select count(*) from public.ingest_pairing_codes', 'permission denied');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.expect_err('anonymous cannot read secrets', 'select count(*) from public.ingest_device_secrets', 'permission denied');
select t.expect_err('anonymous cannot read devices', 'select count(*) from public.ingest_devices', 'permission denied');

-- ===== pairing (anonymous, with the code) =====
select t.ok('wrong code refused', (public.ingest_device_pair('AAAAA-BBBBB', '{}') ->> 'error') = 'CODE_INVALID');
select public.ingest_device_pair(lower(:'code'), '{"device_model":"UJI Pixel","app_version":"0.1.0","android_sdk":"34"}') as paired \gset
reset role;
insert into t.keys values ((:'paired'::jsonb ->> 'device_id')::uuid, :'paired'::jsonb ->> 'secret');
select t.ok('right code pairs the device and returns its secret once',
  (:'paired'::jsonb ->> 'ok')::boolean and (:'paired'::jsonb ->> 'device_id') = :'dev'
  and length(decode(:'paired'::jsonb ->> 'secret', 'base64')) = 32
  and (select status = 'ACTIVE' and device_model = 'UJI Pixel' from public.ingest_devices where id = :'dev'));
set role anon;
select t.ok('a used code cannot pair again', (public.ingest_device_pair(:'code', '{}') ->> 'error') = 'CODE_INVALID');

-- ===== signed requests =====
select t.ok('config: signed request returns the allowed groups',
  (select (public.ingest_device_config(:'dev'::uuid, v.ts, v.n, '{}', t.sig(:'dev', v.ts, v.n, '{}')) -> 'groups' -> 0 ->> 'title') = '[UJI] JETTYFLOW'
   from (select t.now_ms() ts, t.nonce() n) v));
select t.expect_err('config: wrong signature refused',
  format('select public.ingest_device_config(%L, %s, %L, %L, %L)', :'dev', t.now_ms(), t.nonce(), '{}', repeat('a', 64)), 'UNAUTHORIZED');
select t.expect_err('config: body changed after signing refused',
  (select format('select public.ingest_device_config(%L, %s, %L, %L, %L)', :'dev', v.ts, v.n, '{"x":1}', t.sig(:'dev', v.ts, v.n, '{}'))
   from (select t.now_ms() ts, t.nonce() n) v), 'UNAUTHORIZED');
select t.expect_err('config: request older than 5 minutes refused',
  (select format('select public.ingest_device_config(%L, %s, %L, %L, %L)', :'dev', v.ts, v.n, '{}', t.sig(:'dev', v.ts, v.n, '{}'))
   from (select t.now_ms() - 400000 ts, t.nonce() n) v), 'STALE_REQUEST');
select t.now_ms() as rts \gset
select t.nonce() as rn \gset
select public.ingest_device_config(:'dev'::uuid, :rts, :'rn', '{}', t.sig(:'dev', :rts, :'rn', '{}')) is not null as first_ok \gset
select t.expect_err('config: the same request sent twice refused',
  format('select public.ingest_device_config(%L, %s, %L, %L, %L)', :'dev', :rts, :'rn', '{}', t.sig(:'dev', :rts, :'rn', '{}')), 'REPLAYED_REQUEST');
select t.expect_err('config: unknown device refused',
  format('select public.ingest_device_config(%L, %s, %L, %L, %L)', gen_random_uuid(), t.now_ms(), t.nonce(), '{}', repeat('a', 64)), 'UNAUTHORIZED');

-- ===== privacy: private chats and other groups are never stored =====
select t.push(:'dev'::uuid, jsonb_build_array(
  t.msg('p1', 'Budi (pribadi)', 'RAHASIA-PRIBADI-1 jam 08:00 Arrival', '{"group": false}'),
  t.msg('p2', 'Ibu', 'RAHASIA-PRIBADI-2', '{"group": null}'),
  t.msg('p3', 'Grup Operasional Jetty', 'RAHASIA-GRUP-LAIN-1 08:00 Alongside'),
  t.msg('p4', '[UJI] GRUP LAIN', 'RAHASIA-GRUP-LAIN-2'))) as priv \gset
reset role;
select t.ok('private chat items rejected', t.status_of(:'priv', 0) = 'REJECTED_NOT_GROUP' and t.status_of(:'priv', 1) = 'REJECTED_NOT_GROUP', :'priv');
select t.ok('groups not on the allow-list rejected', t.status_of(:'priv', 2) = 'REJECTED_GROUP' and t.status_of(:'priv', 3) = 'REJECTED_GROUP');
select t.ok('rejected text stored nowhere (messages, device events, audit, extractions, reviews)',
  not exists (select 1 from public.incoming_messages where raw_text like '%RAHASIA%' or chat_label in ('Budi (pribadi)', 'Ibu', 'Grup Operasional Jetty'))
  and not exists (select 1 from public.ingest_device_events where detail::text like '%RAHASIA%' or detail::text like '%Budi%' or detail::text like '%Operasional%')
  and not exists (select 1 from public.audit_logs where coalesce(new_data::text, '') || coalesce(old_data::text, '') like '%RAHASIA%')
  and not exists (select 1 from public.ai_extractions where payload::text like '%RAHASIA%')
  and not exists (select 1 from public.review_tasks where coalesce(proposed_item::text, '') like '%RAHASIA%'));
select t.ok('only a counter of rejected items is kept',
  (select detail = '{"invalid": 0, "not_group": 2, "not_allowed_group": 2}'::jsonb from public.ingest_device_events where device_id = :'dev' and kind = 'REJECTED'));

\if :g8
-- ===== 0008: shadow mode by default, AUTO locked until an admin allows it =====
reset role;
select t.ok('0008: a new device starts in shadow mode (REVIEW_ONLY)', (select apply_mode = 'REVIEW_ONLY' from public.ingest_devices where id = :'dev'));
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.expect_err('0008: even an admin cannot switch to AUTO while it is locked', format('select public.ingest_device_set_mode(%L, %L)', :'dev', 'AUTO'), 'AUTO_MODE_LOCKED');
select t.expect_err('0008: nor register a device in AUTO', $$select public.ingest_device_create('HP uji x', 'AUTO')$$, 'AUTO_MODE_LOCKED');
-- Test-only unlock, to test the automatic path below in this throw-away database.
update public.app_settings set value = jsonb_set(value, '{allowed}', 'true') where key = 'device_auto_mode';
select public.ingest_device_set_mode(:'dev', 'AUTO');
reset role;
select t.ok('0008: unlock is recorded in the audit log with the admin', exists (select 1 from public.audit_logs
  where table_name = 'app_settings' and action = 'UPDATE' and actor_id = :A::uuid and new_data -> 'value' ->> 'allowed' = 'true'));
\endif

-- ===== an allowed group message is recorded through the normal rules =====
set role anon;
select t.push(:'dev'::uuid,
  jsonb_build_array(t.msg('m1', '[UJI] JETTYFLOW', E'[UJI] JETTY 1\nBBA\nTB UJI TB 71\nBG UJI BG 71\n19-12-2026\n08:00 Arrival at Jetty',
    '{"group_key":"120363000000000001@g.us"}')),
  jsonb_build_object('m1', jsonb_build_array(jsonb_build_object('event_type','ARV','time','08:00','date','2026-12-19','bg','UJI BG 71',
    'tb','UJI TB 71','buyer','BBA','jetty','1','confidence','high','evidence','08:00 Arrival at Jetty')))) as m1 \gset
reset role;
\if :g8
-- 0008: an arrival from a phone never opens an activity by itself; a reviewer approves it.
select t.ok('0008: ARV from the phone goes to review, no activity opened', t.status_of(:'m1', 0) = 'NEEDS_REVIEW'
  and not exists (select 1 from public.activities where bg_norm = 'UJI BG 71')
  and exists (select 1 from public.review_tasks where message_id = (:'m1'::jsonb -> 'results' -> 0 ->> 'message_id')::uuid
              and reasons @> '[{"code":"ARV_DARI_HP_PERLU_REVIEW"}]' and status = 'OPEN'), :'m1');
select id as arv_task from public.review_tasks where message_id = (:'m1'::jsonb -> 'results' -> 0 ->> 'message_id')::uuid \gset
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.resolve_review_task(:'arv_task', 'APPROVE') as approved \gset
reset role;
select id as act from public.activities where bg_norm = 'UJI BG 71' \gset
select t.ok('0008: approved by the admin: activity opened from the reviewed ARV', :'act' <> '' and (:'approved'::jsonb ->> 'ok')::boolean is not false, :'approved');
\else
select id as act from public.activities where bg_norm = 'UJI BG 71' \gset
select t.ok('allowed group message recorded: ARV applied', t.status_of(:'m1', 0) = 'PROCESSED' and :'act' <> '', :'m1');
\endif
select t.ok('stored as evidence: channel ANDROID, device, test flag, group, sender, real send time, recorded on behalf of the admin',
  (select channel = 'ANDROID' and device_id = :'dev' and is_test and chat_label = '[UJI] JETTYFLOW' and sender_label = 'UJI Operator'
     and source_type = 'GROUP' and submitted_by = :A::uuid and sent_at between now() - interval '2 minutes' and now()
   from public.incoming_messages where id = (:'m1'::jsonb -> 'results' -> 0 ->> 'message_id')::uuid));
select t.ok('ARV event comes from the message; audit names the admin',
  (select source = 'AI' and message_id = (:'m1'::jsonb -> 'results' -> 0 ->> 'message_id')::uuid from public.activity_events where activity_id = :'act' and event_type = 'ARV')
  and exists (select 1 from public.audit_logs where table_name = 'activities' and row_id = :'act' and action = 'INSERT' and actor_id = :A::uuid));
select t.ok('first group key seen is pinned', (select group_key = '120363000000000001@g.us' from public.ingest_device_groups where id = :'g1'));

set role anon;
select t.push(:'dev'::uuid,
  jsonb_build_array(t.msg('m1', '[UJI] JETTYFLOW', E'[UJI] JETTY 1\nBBA\nTB UJI TB 71\nBG UJI BG 71\n19-12-2026\n08:00 Arrival at Jetty',
    '{"group_key":"120363000000000001@g.us"}'))) as again \gset
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('k1', '[UJI] JETTYFLOW', 'RAHASIA-GANTI-NAMA 09:00 Alongside',
  '{"group_key":"120363999999999999@g.us"}'))) as renamed \gset
reset role;
select t.ok('the same notification sent again is a duplicate, stored once', t.status_of(:'again', 0) = 'DUPLICATE'
  and (select count(*) from public.incoming_messages where raw_text like '%BG UJI BG 71%') = 1, :'again');
select t.ok('another group renamed to an allowed title is refused', t.status_of(:'renamed', 0) = 'REJECTED_GROUP'
  and not exists (select 1 from public.incoming_messages where raw_text like '%RAHASIA-GANTI-NAMA%'));

-- A message with only a time: the date comes from the notification's send time.
set role anon;
select t.push(:'dev'::uuid,
  jsonb_build_array(t.msg('m2', '[UJI] JETTYFLOW', E'BG UJI BG 71\n08:30 Alongside',
    jsonb_build_object('posted_at', (extract(epoch from timestamptz '2026-12-19 08:40+08') * 1000)::bigint))),
  jsonb_build_object('m2', jsonb_build_array(t.item('AS', '08:30', '08:30 Alongside', '{"bg":"UJI BG 71"}')))) as m2 \gset
reset role;
select t.ok('time-only message dated from the send time: A/S applied with automatic HCI & IDS and COMM',
  t.status_of(:'m2', 0) = 'PROCESSED'
  and (select occurred_at = '2026-12-19 08:30+08' from public.activity_events where activity_id = :'act' and event_type = 'AS')
  and (select count(*) from public.activity_events where activity_id = :'act' and source = 'AUTO' and event_type in ('HCI_IDS', 'COMM')) = 2, :'m2');

-- A possibly cut message goes to review.
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('m3', '[UJI] JETTYFLOW', E'BG UJI BG 71\n19-12-2026\n10:00 Stop Loading hujan deras di area…',
  '{"truncated": true}')),
  jsonb_build_object('m3', jsonb_build_array(t.item('STOP_LOADING', '10:00', '10:00 Stop Loading hujan', '{"bg":"UJI BG 71","date":"2026-12-19","reason":"hujan"}')))) as m3 \gset
reset role;
select t.ok('possibly cut message: to review, nothing recorded', t.status_of(:'m3', 0) = 'NEEDS_REVIEW'
  and not exists (select 1 from public.activity_events where activity_id = :'act' and event_type = 'STOP_LOADING')
  and exists (select 1 from public.review_tasks where reasons @> '[{"code":"PESAN_MUNGKIN_TERPOTONG"}]' and proposed_item ->> 'event_type' = 'STOP_LOADING'), :'m3');

-- Group chatter with no time: kept as evidence, not sent to review.
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('c1', '[UJI] JETTYFLOW', 'siap, terima kasih'), t.msg('c2', '[UJI] JETTYFLOW', '📷 Foto')),
  jsonb_build_object('c1', '[]'::jsonb, 'c2', '[]'::jsonb)) as chat \gset
reset role;
select t.ok('chatter without a time: stored, processed, no review task',
  t.status_of(:'chat', 0) = 'PROCESSED' and t.status_of(:'chat', 1) = 'PROCESSED'
  and (select count(*) from public.incoming_messages m where m.raw_text in ('siap, terima kasih', '📷 Foto') and m.processing_status = 'PROCESSED'
       and not exists (select 1 from public.review_tasks r where r.message_id = m.id)) = 2, :'chat');

-- Shadow mode: everything to review.
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_set_mode(:'dev', 'REVIEW_ONLY');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.push(:'dev'::uuid, jsonb_build_array(t.msg('m4', '[UJI] JETTYFLOW', E'BG UJI BG 71\n19-12-2026\n11:00 Completed Loading')),
  jsonb_build_object('m4', jsonb_build_array(t.item('COMP', '11:00', '11:00 Completed Loading', '{"bg":"UJI BG 71","date":"2026-12-19"}')))) as m4 \gset
reset role;
select t.ok('shadow mode: to review with reason MODE_BAYANGAN, nothing recorded', t.status_of(:'m4', 0) = 'NEEDS_REVIEW'
  and not exists (select 1 from public.activity_events where activity_id = :'act' and event_type = 'COMP')
  and exists (select 1 from public.review_tasks where reasons @> '[{"code":"MODE_BAYANGAN"}]'), :'m4');
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_set_mode(:'dev', 'AUTO');

-- Heartbeat and gap keep no content.
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.push(:'dev'::uuid, jsonb_build_array(
  jsonb_build_object('kind','heartbeat','id','h1','at',t.now_ms(),'stats',
    jsonb_build_object('app_version','0.1.0','queue_size',0,'listener_connected',true,'dropped_not_group',5,
      'last_text','RAHASIA-HEARTBEAT','contact','Budi')),
  jsonb_build_object('kind','gap','id','g1','reason','SUMMARY','group_title','Budi (pribadi)','count',4,'at',t.now_ms()),
  jsonb_build_object('kind','gap','id','g2','reason','SUMMARY','group_title','[UJI] JETTYFLOW','count',2,'at',t.now_ms()))) as hb \gset
reset role;
select t.ok('heartbeat keeps only whitelisted counters',
  (select last_heartbeat = '{"app_version":"0.1.0","queue_size":0,"listener_connected":true,"dropped_not_group":5}'::jsonb
   from public.ingest_devices where id = :'dev'), :'hb');
select t.ok('gap keeps a group title only when it is an allowed group',
  (select count(*) from public.ingest_device_events where device_id = :'dev' and kind = 'GAP' and detail ->> 'group_title' is null and detail ->> 'reason' = 'SUMMARY') = 1
  and (select count(*) from public.ingest_device_events where device_id = :'dev' and kind = 'GAP' and detail ->> 'group_title' = '[UJI] JETTYFLOW') = 1
  and not exists (select 1 from public.ingest_device_events where detail::text like '%RAHASIA%' or detail::text like '%Budi%'));

-- Bad input is refused without breaking the batch.
set role anon;
select t.push(:'dev'::uuid, jsonb_build_array(
  t.msg('b1', '[UJI] JETTYFLOW', ''),
  t.msg('b2', '[UJI] JETTYFLOW', 'x', '{"posted_at": "kemarin"}'),
  t.msg('b3', '[UJI] JETTYFLOW', 'x', jsonb_build_object('posted_at', t.now_ms() + 3600000)),
  jsonb_build_object('kind','lain','id','b4'))) as bad \gset
select t.expect_err('more than 25 items refused',
  format('select t.push(%L, (select jsonb_agg(t.msg(%L || i, %L, %L)) from generate_series(1, 26) i))', :'dev', 'x', '[UJI] JETTYFLOW', 'x'), 'BODY_INVALID');
reset role;
select t.ok('empty, undated and future messages and unknown kinds refused',
  t.status_of(:'bad', 0) = 'REJECTED_INVALID' and t.status_of(:'bad', 1) = 'REJECTED_INVALID'
  and t.status_of(:'bad', 2) = 'REJECTED_INVALID' and t.status_of(:'bad', 3) = 'REJECTED_INVALID', :'bad');

-- The admin who registered the device loses the operator role: the device stops.
delete from public.user_roles where user_id = :A2::uuid;
insert into public.user_roles (user_id, role) values (:A2::uuid, 'admin');
set role authenticated; select set_config('request.jwt.claim.sub', :A2, false);
select public.ingest_device_create('HP uji 2', 'AUTO') as created2 \gset
select (:'created2'::jsonb ->> 'device_id') as dev2 \gset
select public.ingest_device_add_group(:'dev2', '[UJI] KEDUA') as g2 \gset
set role anon; select set_config('request.jwt.claim.sub', '', false);
select public.ingest_device_pair(:'created2'::jsonb ->> 'pairing_code', '{}') as paired2 \gset
reset role;
insert into t.keys values ((:'paired2'::jsonb ->> 'device_id')::uuid, :'paired2'::jsonb ->> 'secret');
delete from public.user_roles where user_id = :A2::uuid;
set role anon;
select t.expect_err('device stops when its admin is no longer an operator',
  format('select t.push(%L, %L::jsonb)', :'dev2', jsonb_build_array(t.msg('z1', '[UJI] KEDUA', 'x'))), 'FORBIDDEN');
reset role;
insert into public.user_roles (user_id, role) values (:A2::uuid, 'admin');

-- ===== revoke, then delete the test data =====
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select t.expect_err('test data cannot be deleted before revoking', format('select public.ingest_device_delete_test_data(%L)', :'dev'), 'REVOKE_FIRST');
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_err('non-admin cannot revoke', format('select public.ingest_device_revoke(%L)', :'dev'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_revoke(:'dev');
reset role;
select t.ok('revoked: secret deleted at once', (select status = 'REVOKED' from public.ingest_devices where id = :'dev')
  and not exists (select 1 from public.ingest_device_secrets where device_id = :'dev'));
set role anon;
select t.expect_err('revoked device cannot send', format('select t.push(%L, %L::jsonb)', :'dev', jsonb_build_array(t.msg('r1', '[UJI] JETTYFLOW', 'x'))), 'UNAUTHORIZED');

reset role;
select count(*) as msgs_before from public.incoming_messages where device_id is null \gset
select count(*) as acts_before from public.activities where id <> :'act' \gset
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
select public.ingest_device_delete_test_data(:'dev') as deleted \gset
reset role;
select t.ok('delete test data: device messages, its activity and everything recorded from them are gone',
  not exists (select 1 from public.incoming_messages where device_id = :'dev')
  and not exists (select 1 from public.activities where id = :'act')
  and not exists (select 1 from public.activity_events where activity_id = :'act')
  and not exists (select 1 from public.review_tasks r where r.proposed_item ->> 'evidence' like '%10:00 Stop Loading%'), :'deleted');
select t.ok('delete test data: other data untouched (pasted messages, other activities)',
  (select count(*) from public.incoming_messages where device_id is null) = :msgs_before
  and (select count(*) from public.activities) = :acts_before
  and exists (select 1 from public.incoming_messages where id = (:'pasted'::jsonb ->> 'id')::uuid));
select t.ok('delete test data: deletions recorded in the audit log and device history',
  exists (select 1 from public.audit_logs where table_name = 'activities' and row_id = :'act' and action = 'DELETE' and actor_id = :A::uuid)
  and exists (select 1 from public.ingest_device_events where device_id = :'dev' and kind = 'DATA_DELETED' and actor_id = :A::uuid)
  and (select test_data_deleted_at is not null from public.ingest_devices where id = :'dev'));

-- Brute force on pairing codes locks pairing.
set role anon;
select count(*) from (select public.ingest_device_pair('ZZZZZ-ZZZZ' || i, '{}') from generate_series(1, 35) i) x;
reset role;
select t.ok('pairing locked after many wrong codes', (public.ingest_device_pair('ZZZZZ-ZZZZZ', '{}') ->> 'error') = 'PAIRING_LOCKED');

\if :g8
-- ===== 0008: locking again stops every AUTO device at once =====
set role authenticated; select set_config('request.jwt.claim.sub', :A, false);
update public.app_settings set value = jsonb_set(value, '{allowed}', 'false') where key = 'device_auto_mode';
set role anon; select set_config('request.jwt.claim.sub', '', false);
select t.push(:'dev2'::uuid, jsonb_build_array(t.msg('lk1', '[UJI] KEDUA', E'BG UJI BG 72\n19-12-2026\n07:00 Completed Loading')),
  jsonb_build_object('lk1', jsonb_build_array(t.item('COMP', '07:00', '07:00 Completed Loading', '{"bg":"UJI BG 72","date":"2026-12-19"}')))) as lk \gset
reset role;
select t.ok('0008: locked again: an AUTO device only proposes (MODE_BAYANGAN_WAJIB), nothing recorded',
  t.status_of(:'lk', 0) = 'NEEDS_REVIEW'
  and exists (select 1 from public.review_tasks where reasons @> '[{"code":"MODE_BAYANGAN_WAJIB"}]'
              and message_id = (:'lk'::jsonb -> 'results' -> 0 ->> 'message_id')::uuid)
  and not exists (select 1 from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_norm = 'UJI BG 72'), :'lk');
\endif

select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
