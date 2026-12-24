-- Tests for migration 0005 (message intake). Run on a throw-away database that has 0000–0005 applied;
-- they also pass with 0006–0008. All barge and tug names here are test data ("UJI ...").
-- Readings look like what the rule reader produces: no date unless the message writes one, and event
-- times before the message was sent (reports are sent after the event). Since 0008 the database
-- re-checks readings against the text, so hand-made readings that the reader never produces would be
-- stopped there instead of reaching the check a test is about.
\set ON_ERROR_STOP 0
\pset pager off
create schema if not exists t;
drop table if exists t.results;
create table t.results (n serial, name text, ok boolean, detail text);
grant usage on schema t to authenticated; grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;
create or replace function t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into t.results(name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail) $$;
create or replace function t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, sqlerrm);
end $$;
-- Store a message and apply items in one go, as the app does.
create or replace function t.ingest(p_text text, p_items jsonb, p_sent_at timestamptz default '2026-12-19 18:00+08') returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  v := public.submit_incoming_message(p_text, 'PASTE', 'OTHER', p_sent_at, 'UJI GRUP', 'UJI PENGIRIM', true, null);
  return t.full(public.apply_message_extraction((v ->> 'id')::uuid, 'test', p_items));
end $$;
create or replace function t.item(p_type text, p_time text, p_evidence text, p_extra jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('event_type', p_type, 'time', p_time, 'date', null, 'confidence', 'high', 'evidence', p_evidence) || p_extra
$$;
create or replace function t.status_of(p jsonb, i integer) returns text language sql as $$ select p -> 'items' -> i ->> 'status' $$;
create or replace function t.codes_of(p jsonb, i integer) returns text language sql as $$
  select coalesce(string_agg(r ->> 'code', ','), '') from jsonb_array_elements(coalesce(p -> 'items' -> i -> 'reasons', '[]')) r
$$;
-- Owner view of review_tasks, only for checking what was stored while signed in as an operator.
-- Since 0009 only admin and coordinator read review_tasks through RLS (see dbtest_review_rls.sql).
create or replace function t.review_tasks_all() returns setof public.review_tasks
language sql stable security definer set search_path = public as $$ select * from public.review_tasks $$;
-- The result the database stored for a message, read as the owner. Since 0010 the answer of
-- apply_message_extraction to an operator who is not a reviewer leaves out review details
-- (tested in dbtest_message_privacy.sql); these checks are about what the database decided.
create or replace function t.full(p jsonb) returns jsonb
language sql volatile security definer set search_path = public as $$
  select case when p ? 'message_id' then
    coalesce((select processing_result from public.incoming_messages where id = (p ->> 'message_id')::uuid), p)
    || case when p ? 'already_processed' then jsonb_build_object('already_processed', p -> 'already_processed') else '{}'::jsonb end
  else p end $$;
grant execute on all functions in schema t to authenticated;

reset role;
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL');
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2');
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x'), ('00000000-0000-0000-0000-0000000000b1','creator1@x'),
 ('00000000-0000-0000-0000-0000000000d1','staff@x');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1','admin'), ('00000000-0000-0000-0000-0000000000b1','activity_creator'),
 ('00000000-0000-0000-0000-0000000000d1','staff');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql

\set A '''00000000-0000-0000-0000-0000000000a1'''
\set K1 '''00000000-0000-0000-0000-0000000000b1'''
\set S '''00000000-0000-0000-0000-0000000000d1'''

-- ===== storing messages =====
set role authenticated; select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('staff cannot store a message', $$select public.submit_incoming_message('x')$$, 'FORBIDDEN');

select set_config('request.jwt.claim.sub', :K1, false);
select public.submit_incoming_message('[UJI] halo', 'PASTE', 'OTHER', '2026-12-19 08:00+08', 'UJI GRUP', null, true, null) as m1 \gset
select public.submit_incoming_message('[UJI] halo', 'PASTE', 'OTHER', '2026-12-19 08:00+08', 'UJI GRUP', null, true, null) as m1b \gset
select t.ok('stored once: second submit is a duplicate of the first',
  (:'m1'::jsonb ->> 'duplicate') = 'false' and (:'m1b'::jsonb ->> 'duplicate') = 'true' and (:'m1'::jsonb ->> 'id') = (:'m1b'::jsonb ->> 'id'));
select t.ok('test flag and labels kept', (select is_test and chat_label = 'UJI GRUP' and channel = 'PASTE' from public.incoming_messages where id = (:'m1'::jsonb ->> 'id')::uuid));
select t.expect_err('empty message refused', $$select public.submit_incoming_message('   ')$$, 'MESSAGE_EMPTY');
select t.expect_err('future send time refused', $$select public.submit_incoming_message('x', 'PASTE', 'OTHER', now() + interval '1 day')$$, 'SENT_AT_IN_FUTURE');
select t.expect_err('unknown channel refused', $$select public.submit_incoming_message('x', 'SMS')$$, 'CHANNEL_INVALID');
select public.submit_incoming_message('[UJI] wa', 'WHATSAPP', 'OTHER', '2026-12-19 08:01+08', null, null, true, 'wamid.UJI1') as w1 \gset
select public.submit_incoming_message('[UJI] wa lagi', 'WHATSAPP', 'OTHER', '2026-12-19 08:02+08', null, null, true, 'wamid.UJI1') as w2 \gset
select t.ok('same WhatsApp message id stored once', (:'w2'::jsonb ->> 'duplicate') = 'true' and (:'w1'::jsonb ->> 'id') = (:'w2'::jsonb ->> 'id'));

reset role;
select t.expect_err('original text cannot change', format('update public.incoming_messages set raw_text = %L where id = %L', 'diubah', :'m1'::jsonb ->> 'id'), 'MESSAGE_IMMUTABLE');
select t.expect_err('test flag cannot change', format('update public.incoming_messages set is_test = false where id = %L', :'m1'::jsonb ->> 'id'), 'MESSAGE_IMMUTABLE');
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);

-- ===== ARV creates the activity through create_activity =====
select t.ingest(E'[UJI] JETTY 1\nBBA\nTB UJI TB 01\nBG UJI BG 01\n10:00 Arrival at Jetty\n19-12-2026',
  jsonb_build_array(t.item('ARV', '10:00', '10:00 Arrival at Jetty', '{"bg":"UJI BG 01","tb":"UJI TB 01","buyer":"BBA","jetty":"1","date":"2026-12-19"}'))) as r1 \gset
select t.ok('ARV applied', t.status_of(:'r1'::jsonb, 0) = 'APPLIED', :'r1');
select id as act from public.activities where bg_norm = 'UJI BG 01' \gset
select t.ok('activity created at 10:00 WITA on Jetty 1 for BBA', (select a.arrival_at = '2026-12-19 10:00+08' and j.number = 1 and b.code = 'BBA' and a.tb_name = 'UJI TB 01'
  from public.activities a join public.jetties j on j.id = a.current_jetty_id join public.buyers b on b.id = a.buyer_id where a.id = :'act'));
select t.ok('ARV event marked AI with its message', (select source = 'AI' and message_id = (:'r1'::jsonb ->> 'message_id')::uuid and source_text = '10:00 Arrival at Jetty'
  from public.activity_events where activity_id = :'act' and event_type = 'ARV'));
select t.ok('message linked to activity', exists (select 1 from public.activity_message_links where activity_id = :'act' and message_id = (:'r1'::jsonb ->> 'message_id')::uuid));
select t.ok('message status PROCESSED with stored result', (select processing_status = 'PROCESSED' and processing_outcome ->> 'applied' = '1' and t.full(:'r1'::jsonb) ->> 'applied' = '1' and reader = 'test' from public.incoming_messages where id = (:'r1'::jsonb ->> 'message_id')::uuid));
select t.ok('reading kept in ai_extractions', exists (select 1 from public.ai_extractions where message_id = (:'r1'::jsonb ->> 'message_id')::uuid and model = 'test'));
select public.apply_message_extraction((:'r1'::jsonb ->> 'message_id')::uuid, 'test', '[]') as r1b \gset
select t.ok('applying the same message again changes nothing', (:'r1b'::jsonb ->> 'already_processed') = 'true'
  and (select count(*) from public.activities where bg_norm = 'UJI BG 01') = 1 and (select count(*) from public.ai_extractions where message_id = (:'r1'::jsonb ->> 'message_id')::uuid) = 1);

-- ===== A/S goes through add_activity_event: berthing number and automatic times =====
select t.ingest(E'[UJI] BG UJI BG 01\n10:30 Alongside', jsonb_build_array(t.item('AS', '10:30', '10:30 Alongside', '{"bg":"UJI BG 01"}'))) as r2 \gset
select t.ok('A/S applied', t.status_of(:'r2'::jsonb, 0) = 'APPLIED', :'r2');
select t.ok('A/S allocates BBA-12-28 (after seed 27)', (select berthing_code = 'BBA-12-28' from public.activities where id = :'act'));
select t.ok('HCI & IDS 10:35 and COMM 10:40 calculated by the rules (AUTO)',
  (select count(*) from public.activity_events where activity_id = :'act' and source = 'AUTO'
    and ((event_type = 'HCI_IDS' and occurred_at = '2026-12-19 10:35+08') or (event_type = 'COMM' and occurred_at = '2026-12-19 10:40+08'))) = 2);
select t.ok('A/S event marked AI', (select source = 'AI' and message_id is not null from public.activity_events where activity_id = :'act' and event_type = 'AS'));

-- ===== duplicates and conflicts =====
select t.ingest(E'[UJI] UJI BG 01 sandar 10:30', jsonb_build_array(t.item('AS', '10:30', 'UJI BG 01 sandar 10:30', '{"bg":"UJI BG 01"}'))) as r3 \gset
select t.ok('same A/S again: DUPLICATE, linked as evidence', t.status_of(:'r3'::jsonb, 0) = 'DUPLICATE'
  and (select count(*) from public.activity_events where activity_id = :'act' and event_type = 'AS') = 1
  and exists (select 1 from public.activity_message_links where message_id = (:'r3'::jsonb ->> 'message_id')::uuid), :'r3');
select t.ingest(E'[UJI] UJI BG 01 alongside 11:00', jsonb_build_array(t.item('AS', '11:00', 'UJI BG 01 alongside 11:00', '{"bg":"UJI BG 01"}'))) as r4 \gset
select t.ok('different A/S time: REVIEW conflict, stored A/S unchanged', t.status_of(:'r4'::jsonb, 0) = 'REVIEW'
  and t.codes_of(:'r4'::jsonb, 0) = 'KONFLIK_DENGAN_DATA_TERSIMPAN'
  and (select occurred_at = '2026-12-19 10:30+08' from public.activity_events where activity_id = :'act' and event_type = 'AS'), :'r4');
select t.ok('conflict creates an OPEN review task with the proposal', (select status = 'OPEN' and activity_id = :'act' and proposed_item ->> 'time' = '11:00'
  from t.review_tasks_all() where message_id = (:'r4'::jsonb ->> 'message_id')::uuid));
select t.ok('message status NEEDS_REVIEW', (select processing_status = 'NEEDS_REVIEW' from public.incoming_messages where id = (:'r4'::jsonb ->> 'message_id')::uuid));
select t.ingest(E'[UJI] UJI BG 01 COMM 10:40', jsonb_build_array(t.item('COMM', '10:40', 'UJI BG 01 COMM 10:40', '{"bg":"UJI BG 01"}'))) as r5 \gset
-- Owner decision 24-12-2026 (migration 0014): an explicit report at the calculated time confirms it (AI, locked).
select t.ok('reported COMM equal to the calculated one: APPLIED as a confirmation, source AI, still one COMM',
  t.status_of(:'r5'::jsonb, 0) = 'APPLIED' and (select count(*) = 1 and bool_and(source = 'AI') from public.activity_events where activity_id = :'act' and event_type = 'COMM'), :'r5');

-- ===== Stop / Continue Loading =====
select t.ingest(E'[UJI] JETTY 1\nUJI BG 01\n12:00 Stop Loading Hujan Deras\n12:45 Continue Loading Gunung ke 4\n13:00 Stop Loading',
  jsonb_build_array(
    t.item('STOP_LOADING', '12:00', '12:00 Stop Loading Hujan Deras', '{"bg":"UJI BG 01","reason":"Hujan Deras","jetty":"1"}'),
    t.item('CONTINUE_LOADING', '12:45', '12:45 Continue Loading Gunung ke 4', '{"bg":"UJI BG 01","gunung":4,"jetty":"1"}'),
    t.item('STOP_LOADING', '13:00', '13:00 Stop Loading', '{"bg":"UJI BG 01","jetty":"1"}'))) as r6 \gset
select t.ok('stop with reason applied', t.status_of(:'r6'::jsonb, 0) = 'APPLIED', :'r6');
select t.ok('continue with Gunung 4 applied', t.status_of(:'r6'::jsonb, 1) = 'APPLIED'
  and exists (select 1 from public.activity_events where activity_id = :'act' and event_type = 'CONTINUE_LOADING' and gunung = 4));
select t.ok('stop without reason: REVIEW (rules require a reason)', t.status_of(:'r6'::jsonb, 2) = 'REVIEW' and t.codes_of(:'r6'::jsonb, 2) = 'ALASAN_STOP_TIDAK_ADA', :'r6');
select t.ok('partly applied message: applied items stay, status NEEDS_REVIEW', (:'r6'::jsonb ->> 'applied') = '2' and (:'r6'::jsonb ->> 'status') = 'NEEDS_REVIEW');
select t.ingest(E'[UJI] UJI BG 01 12:00 Stop Loading Hujan Deras', jsonb_build_array(t.item('STOP_LOADING', '12:00', '12:00 Stop Loading Hujan Deras', '{"bg":"UJI BG 01","reason":"Hujan Deras"}'))) as r7 \gset
select t.ok('same stop again: DUPLICATE', t.status_of(:'r7'::jsonb, 0) = 'DUPLICATE'
  and (select count(*) from public.activity_events where activity_id = :'act' and event_type = 'STOP_LOADING') = 1, :'r7');
select t.ingest(E'[UJI] UJI BG 01 12:00 Stop Loading Conveyor', jsonb_build_array(t.item('STOP_LOADING', '12:00', '12:00 Stop Loading Conveyor', '{"bg":"UJI BG 01","reason":"Conveyor"}'))) as r8 \gset
select t.ok('stop at same minute with another reason: REVIEW conflict', t.status_of(:'r8'::jsonb, 0) = 'REVIEW' and t.codes_of(:'r8'::jsonb, 0) = 'KONFLIK_DENGAN_DATA_TERSIMPAN', :'r8');
select t.ingest(E'[UJI] UJI BG 01 13:30 Continue Loading', jsonb_build_array(t.item('CONTINUE_LOADING', '13:30', '13:30 Continue Loading', '{"bg":"UJI BG 01"}'))) as r9 \gset
select t.ok('continue without Gunung: REVIEW', t.status_of(:'r9'::jsonb, 0) = 'REVIEW' and t.codes_of(:'r9'::jsonb, 0) = 'GUNUNG_TIDAK_ADA', :'r9');

-- ===== nothing is invented =====
select t.ingest(E'[UJI] 14:00 Completed Loading', jsonb_build_array(t.item('COMP', '14:00', '14:00 Completed Loading', '{"bg":"UJI BG 01"}'))) as r10 \gset
select t.ok('barge name not in the message: REVIEW, no event', t.status_of(:'r10'::jsonb, 0) = 'REVIEW' and t.codes_of(:'r10'::jsonb, 0) like '%NILAI_TIDAK_ADA_DI_PESAN%'
  and not exists (select 1 from public.activity_events where activity_id = :'act' and event_type = 'COMP'), :'r10');
select t.ingest(E'[UJI] UJI BG 01 selesai', jsonb_build_array(t.item('COMP', '14:00', '14:00 Completed Loading', '{"bg":"UJI BG 01"}'))) as r11 \gset
select t.ok('evidence not in the message: REVIEW', t.codes_of(:'r11'::jsonb, 0) like '%BUKTI_TIDAK_ADA_DI_PESAN%', :'r11');
select t.ingest(E'[UJI] UJI BG 01 kayaknya comp 14:00', jsonb_build_array(t.item('COMP', '14:00', 'UJI BG 01 kayaknya comp 14:00', '{"bg":"UJI BG 01","confidence":"low"}'))) as r12 \gset
select t.ok('low confidence: REVIEW', t.codes_of(:'r12'::jsonb, 0) = 'KEYAKINAN_RENDAH', :'r12');
select t.ingest(E'[UJI] UJI BG 01 jam 13:20 gangguan', jsonb_build_array(t.item('UNKNOWN', '13:20', 'UJI BG 01 jam 13:20 gangguan', '{"bg":"UJI BG 01"}'))) as r13 \gset
select t.ok('unknown kind of event: REVIEW', t.codes_of(:'r13'::jsonb, 0) = 'JENIS_KEJADIAN_TIDAK_DIKENAL', :'r13');
select t.ingest(E'[UJI] apa kabar', '[]'::jsonb) as r14 \gset
select t.ok('message with nothing read: REVIEW', (:'r14'::jsonb ->> 'status') = 'NEEDS_REVIEW' and (:'r14'::jsonb -> 'items' -> 0 -> 'reasons' -> 0 ->> 'code') = 'TIDAK_ADA_KEJADIAN_TERBACA', :'r14');

-- ===== dates are never guessed =====
select t.ingest(E'[UJI] UJI BG 01 15:00 Completed Loading', jsonb_build_array(t.item('COMP', '15:00', 'UJI BG 01 15:00 Completed Loading', '{"bg":"UJI BG 01","date":null}')), '2026-12-19 14:00+08') as r15 \gset
-- 0005 reports TANGGAL_TIDAK_PASTI; with 0008 the guard stops it one step earlier (WAKTU_SESUDAH_PESAN).
select t.ok('no date and time later than the message: REVIEW, day not guessed', t.status_of(:'r15'::jsonb, 0) = 'REVIEW'
  and t.codes_of(:'r15'::jsonb, 0) in ('TANGGAL_TIDAK_PASTI', 'WAKTU_SESUDAH_PESAN')
  and not exists (select 1 from public.activity_events where activity_id = :'act' and event_type = 'COMP' and occurred_at = '2026-12-19 15:00+08'), :'r15');
select t.ingest(E'[UJI] UJI BG 01 13:50 Completed Loading', jsonb_build_array(t.item('COMP', '13:50', 'UJI BG 01 13:50 Completed Loading', '{"bg":"UJI BG 01","date":null}')), '2026-12-19 14:00+08') as r16 \gset
select t.ok('no date and time before the message: same day as the message', t.status_of(:'r16'::jsonb, 0) = 'APPLIED'
  and exists (select 1 from public.activity_events where activity_id = :'act' and event_type = 'COMP' and occurred_at = '2026-12-19 13:50+08'), :'r16');
select t.ingest(E'[UJI] UJI BG 01 09:00 Final Draft', jsonb_build_array(t.item('FINAL_DRAFT', '09:00', 'UJI BG 01 09:00 Final Draft', '{"bg":"UJI BG 01"}'))) as r17 \gset
select t.ok('event before ARV: REVIEW', t.codes_of(:'r17'::jsonb, 0) = 'WAKTU_SEBELUM_ARV', :'r17');
select t.ingest(E'[UJI] UJI BG 01 99:99 csof', jsonb_build_array(t.item('CSOF', '99:99', 'UJI BG 01 99:99 csof', '{"bg":"UJI BG 01"}'))) as r18 \gset
select t.ok('impossible time: REVIEW', t.codes_of(:'r18'::jsonb, 0) = 'JAM_TIDAK_ADA', :'r18');

-- ===== matching =====
select t.ingest(E'[UJI] UJI BG 99 15:00 Cast Off', jsonb_build_array(t.item('CSOF', '15:00', 'UJI BG 99 15:00 Cast Off', '{"bg":"UJI BG 99"}'))) as r19 \gset
select t.ok('unknown barge: REVIEW, nothing created', t.codes_of(:'r19'::jsonb, 0) = 'AKTIVITAS_TIDAK_DITEMUKAN' and not exists (select 1 from public.activities where bg_norm = 'UJI BG 99'), :'r19');
select t.ingest(E'[UJI] TB UJI TB 77 BG UJI BG 01 13:55 Final Draft', jsonb_build_array(t.item('FINAL_DRAFT', '13:55', '13:55 Final Draft', '{"bg":"UJI BG 01","tb":"UJI TB 77"}'))) as r20 \gset
select t.ok('different tug: REVIEW', t.codes_of(:'r20'::jsonb, 0) = 'TB_BERBEDA', :'r20');
select t.ingest(E'[UJI] JETTY 1\n14:05 Final Draft', jsonb_build_array(t.item('FINAL_DRAFT', '14:05', '14:05 Final Draft', '{"jetty":"1"}'))) as r21 \gset
select t.ok('no barge named: REVIEW with the jetty''s activity as candidate', t.codes_of(:'r21'::jsonb, 0) = 'TONGKANG_TIDAK_DISEBUT'
  and (select :'act' = any(candidate_activity_ids) from t.review_tasks_all() where message_id = (:'r21'::jsonb ->> 'message_id')::uuid), :'r21');
select t.ingest(E'[UJI] JETTY 2 UJI BG 01 14:05 Final Draft', jsonb_build_array(t.item('FINAL_DRAFT', '14:05', '14:05 Final Draft', '{"bg":"UJI BG 01","jetty":"2"}'))) as r22 \gset
select t.ok('different jetty: REVIEW (no automatic move)', t.codes_of(:'r22'::jsonb, 0) = 'JETTY_BERBEDA', :'r22');
-- The jetty is written so that the company check is the one tested (since 0008 an ARV without a jetty
-- is stopped before it, reason JETTY_TIDAK_DISEBUT).
select t.ingest(E'[UJI] JETTY 1 BG UJI BG 02 Arrival 11:00', jsonb_build_array(t.item('ARV', '11:00', 'Arrival 11:00', '{"bg":"UJI BG 02","jetty":"1"}'))) as r23 \gset
select t.ok('ARV without company: REVIEW', t.codes_of(:'r23'::jsonb, 0) = 'PERUSAHAAN_TIDAK_DISEBUT', :'r23');
select t.ingest(E'[UJI] JETTY 1 BERAU BG UJI BG 02 Arrival 11:00', jsonb_build_array(t.item('ARV', '11:00', 'Arrival 11:00', '{"bg":"UJI BG 02","buyer":"BERAU","jetty":"1"}'))) as r24 \gset
select t.ok('company name matching two companies: REVIEW', t.codes_of(:'r24'::jsonb, 0) = 'PERUSAHAAN_AMBIGU', :'r24');
select t.ingest(E'[UJI] BERAU COAL BG UJI BG 02 J2 Arrival 11:00', jsonb_build_array(t.item('ARV', '11:00', 'Arrival 11:00', '{"bg":"UJI BG 02","buyer":"BERAU COAL","jetty":"J2"}'))) as r25 \gset
select t.ok('company by name and jetty by code: activity created for BC on Jetty 2', t.status_of(:'r25'::jsonb, 0) = 'APPLIED'
  and exists (select 1 from public.activities a join public.buyers b on b.id = a.buyer_id join public.jetties j on j.id = a.current_jetty_id where a.bg_norm = 'UJI BG 02' and b.code = 'BC' and j.number = 2), :'r25');

-- ===== closed activity and permissions =====
reset role; select set_config('request.jwt.claim.sub', :A, false); set role authenticated;
select public.set_activity_status(:'act', 'COMPLETED');
select set_config('request.jwt.claim.sub', :K1, false);
select t.ingest(E'[UJI] UJI BG 01 16:00 CSOF', jsonb_build_array(t.item('CSOF', '16:00', 'UJI BG 01 16:00 CSOF', '{"bg":"UJI BG 01"}'))) as r26 \gset
select t.ok('message for a completed activity: REVIEW, no new activity', t.codes_of(:'r26'::jsonb, 0) = 'AKTIVITAS_SUDAH_DITUTUP'
  and (select count(*) from public.activities where bg_norm = 'UJI BG 01') = 1, :'r26');
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('staff cannot apply a reading', format('select public.apply_message_extraction(%L, %L, %L)', :'r26'::jsonb ->> 'message_id', 'test', '[]'), 'FORBIDDEN');
select t.expect_err('staff cannot reserve AI readings', 'select public.reserve_ai_reading()', 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_err('internal step not callable directly', 'select public._apply_extraction_item(null, now(), 0, ''{}'')', 'permission denied');
select t.expect_err('events still cannot be inserted directly', format('insert into public.activity_events (activity_id, event_type, occurred_at) values (%L, %L, now())', :'act', 'COMP'), 'permission denied');

-- ===== shared from WhatsApp (send time unknown) =====
select public.submit_incoming_message(E'[UJI] BG UJI BG 01\n15:00 Stop Loading hujan', 'SHARE', 'OTHER', null, null, null, true, null) as sh1 \gset
select public.submit_incoming_message(E'[UJI] BG UJI BG 01\n15:00 Stop Loading hujan', 'SHARE', 'OTHER', null, null, null, true, null) as sh2 \gset
select t.ok('shared message stored once with channel SHARE and no send time',
  (:'sh2'::jsonb ->> 'duplicate') = 'true' and (:'sh1'::jsonb ->> 'id') = (:'sh2'::jsonb ->> 'id')
  and (select channel = 'SHARE' and sent_at is null from public.incoming_messages where id = (:'sh1'::jsonb ->> 'id')::uuid));
select t.full(public.apply_message_extraction((:'sh1'::jsonb ->> 'id')::uuid, 'test',
  jsonb_build_array(t.item('STOP_LOADING', '15:00', '15:00 Stop Loading hujan', '{"bg":"UJI BG 01","reason":"hujan","date":null}')))) as sh3 \gset
select t.ok('no written date and no send time: review, the day is not guessed',
  t.status_of(:'sh3'::jsonb, 0) = 'REVIEW' and t.codes_of(:'sh3'::jsonb, 0) like '%TANGGAL_TIDAK_PASTI%', :'sh3');

-- ===== AI usage limits =====
select t.ok('AI reader off by default', public.reserve_ai_reading() = false);
reset role;
update public.app_settings set value = '{"enabled": true, "daily_call_limit": 2}' where key = 'ai_reader';
set role authenticated;
select t.ok('daily limit 2: first two readings allowed, third refused',
  public.reserve_ai_reading() and public.reserve_ai_reading() and not public.reserve_ai_reading());
select public.record_ai_usage(1200, 300);
reset role;
select t.ok('usage counted for today', (select calls = 2 and input_tokens = 1200 and output_tokens = 300 from public.ai_usage_daily));

-- ===== audit trail =====
select t.ok('AI events appear in the audit log', (select count(*) from public.audit_logs where table_name = 'activity_events' and actor_id = :K1::uuid) > 0);

reset role;
select n, name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) || '|' || count(*) filter (where not ok) || '|' || count(*) from t.results;
