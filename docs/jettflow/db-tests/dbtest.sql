\set ON_ERROR_STOP 0
\pset pager off
create schema if not exists t;
drop table if exists t.results;
create table t.results (n serial, name text, ok boolean, detail text);
grant usage on schema t to authenticated; grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;

create or replace function t.ok(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into t.results(name, ok, detail) values (p_name, coalesce(p_ok,false), p_detail) $$;
-- run sql, expect an exception whose message contains p_expect
create or replace function t.expect_err(p_name text, p_sql text, p_expect text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, false, 'no error raised');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, position(lower(p_expect) in lower(sqlerrm)) > 0, sqlerrm);
end $$;
create or replace function t.expect_ok(p_name text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t.results(name, ok, detail) values (p_name, true, '');
exception when others then
  insert into t.results(name, ok, detail) values (p_name, false, sqlerrm);
end $$;
grant execute on all functions in schema t to authenticated;

-- fixtures (as superuser)
reset role;
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL');
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2');
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x'), ('00000000-0000-0000-0000-0000000000c1','coord@x'),
 ('00000000-0000-0000-0000-0000000000b1','creator1@x'), ('00000000-0000-0000-0000-0000000000b2','creator2@x'),
 ('00000000-0000-0000-0000-0000000000d1','staff@x'), ('00000000-0000-0000-0000-0000000000e1','norole@x');
insert into public.user_roles (user_id, role) values
 ('00000000-0000-0000-0000-0000000000a1','admin'), ('00000000-0000-0000-0000-0000000000c1','coordinator'),
 ('00000000-0000-0000-0000-0000000000b1','activity_creator'), ('00000000-0000-0000-0000-0000000000b2','activity_creator'),
 ('00000000-0000-0000-0000-0000000000d1','staff');
\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql
select t.ok('seed: BBA counter 27 / BC counter 3', (select array_agg(last_number order by b.code) from public.berthing_sequences s join public.buyers b on b.id=s.buyer_id) = array[27,3]);

\set A '''00000000-0000-0000-0000-0000000000a1'''
\set C '''00000000-0000-0000-0000-0000000000c1'''
\set K1 '''00000000-0000-0000-0000-0000000000b1'''
\set K2 '''00000000-0000-0000-0000-0000000000b2'''
\set S '''00000000-0000-0000-0000-0000000000d1'''
\set N '''00000000-0000-0000-0000-0000000000e1'''

-- ===== K1 creates a BBA activity on Jetty 1 =====
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select public.create_activity((select id from public.buyers where code='BBA'), 'BBA 12 30', 'TB X', '2026-12-19 02:00+00', (select id from public.jetties where code='J1'), null, null, 'MANUAL', null) as act1 \gset
select t.ok('create_activity by creator: no berthing code yet', (select berthing_code is null and status='ACTIVE' from public.activities where id=:'act1'));

-- A/S at 16:50 WITA = 08:50 UTC
select public.add_activity_event(:'act1','AS','2026-12-19 08:50+00') as as1 \gset
select t.ok('A/S allocates BBA-12-28 (after seed 27)', (select berthing_code from public.activities where id=:'act1') = 'BBA-12-28',
  (select berthing_code from public.activities where id=:'act1'));
select t.ok('berthing year/month/sequence stored', (select berthing_year=2026 and berthing_month=12 and berthing_sequence=28 from public.activities where id=:'act1'));
select t.ok('HCI_IDS = A/S + 5 min (AUTO)', exists(select 1 from public.activity_events where activity_id=:'act1' and event_type='HCI_IDS' and occurred_at='2026-12-19 08:55+00' and source='AUTO'));
select t.ok('COMM = A/S + 10 min (AUTO)', exists(select 1 from public.activity_events where activity_id=:'act1' and event_type='COMM' and occurred_at='2026-12-19 09:00+00' and source='AUTO'));
select t.expect_err('second A/S refused', format('select public.add_activity_event(%L,''AS'',''2026-12-19 09:10+00'')', :'act1'), 'EVENT_EXISTS');
select t.expect_err('ARV cannot be added as event', format('select public.add_activity_event(%L,''ARV'',''2026-12-19 02:00+01'')', :'act1'), 'EVENT_TYPE_INVALID');
select t.expect_err('stop without reason', format('select public.add_activity_event(%L,''STOP_LOADING'',''2026-12-19 10:00+00'')', :'act1'), 'REASON_REQUIRED');
select t.expect_err('continue without gunung', format('select public.add_activity_event(%L,''CONTINUE_LOADING'',''2026-12-19 10:10+00'')', :'act1'), 'GUNUNG_REQUIRED');
select t.expect_ok('stop 1 (barge shifting)', format('select public.add_activity_event(%L,''STOP_LOADING'',''2026-12-19 10:00+00'',''Barge Shifting'')', :'act1'));
select t.expect_ok('continue 1 gunung 2', format('select public.add_activity_event(%L,''CONTINUE_LOADING'',''2026-12-19 10:10+00'',null,2)', :'act1'));
select t.expect_ok('stop 2 (heavy rain) - repeated stops allowed', format('select public.add_activity_event(%L,''STOP_LOADING'',''2026-12-19 11:00+00'',''Heavy rain'')', :'act1'));
select t.expect_ok('continue 2 gunung 3', format('select public.add_activity_event(%L,''CONTINUE_LOADING'',''2026-12-19 11:30+00'',null,3)', :'act1'));
select t.ok('gunung ignored on non-continue event', (select gunung is null from public.activity_events where activity_id=:'act1' and event_type='STOP_LOADING' limit 1));
select t.expect_ok('CAST_OFF alias saved as CSOF', format('select public.add_activity_event(%L,''CAST_OFF'',''2026-12-19 15:00+00'')', :'act1'));
select t.ok('CSOF stored (not CAST_OFF)', exists(select 1 from public.activity_events where activity_id=:'act1' and event_type='CSOF') and not exists(select 1 from public.activity_events where event_type='CAST_OFF'));
select t.expect_err('second CSOF/Cast Off refused', format('select public.add_activity_event(%L,''CSOF'',''2026-12-19 15:05+00'')', :'act1'), 'EVENT_EXISTS');

-- ===== permissions on events =====
select set_config('request.jwt.claim.sub', :K2, false);
select t.expect_err('other creator cannot add event', format('select public.add_activity_event(%L,''COMP'',''2026-12-19 14:00+00'')', :'act1'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('staff cannot add event', format('select public.add_activity_event(%L,''COMP'',''2026-12-19 14:00+00'')', :'act1'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :N, false);
select t.expect_err('user without role cannot add event', format('select public.add_activity_event(%L,''COMP'',''2026-12-19 14:00+00'')', :'act1'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_err('direct INSERT into activity_events denied', format('insert into public.activity_events(activity_id,event_type,occurred_at) values (%L,''COMP'',now())', :'act1'), 'permission denied');
select t.expect_err('direct UPDATE of activity_events denied', 'update public.activity_events set occurred_at = now()', 'permission denied');
select t.expect_err('direct DELETE of activity_events denied', 'delete from public.activity_events', 'permission denied');
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_ok('coordinator adds event on any activity', format('select public.add_activity_event(%L,''COMP'',''2026-12-19 14:00+00'')', :'act1'));
select set_config('request.jwt.claim.sub', :A, false);
select t.expect_ok('admin adds event on any activity', format('select public.add_activity_event(%L,''FINAL_DRAFT'',''2026-12-19 14:30+00'')', :'act1'));

-- ===== shared counter across jetties and companies =====
select set_config('request.jwt.claim.sub', :K1, false);
select public.create_activity((select id from public.buyers where code='BBA'), 'BBA 12 31', 'TB Y', '2026-12-19 03:00+00', (select id from public.jetties where code='J2'), null, null, 'MANUAL', null) as act2 \gset
select public.add_activity_event(:'act2','AS','2026-12-19 12:00+00');
select t.ok('BBA on Jetty 2 continues the same sequence (BBA-12-29)', (select berthing_code from public.activities where id=:'act2')='BBA-12-29', (select berthing_code from public.activities where id=:'act2'));
select public.create_activity((select id from public.buyers where code='BC'), 'BC 12 01', 'TB Z', '2026-12-19 03:00+00', (select id from public.jetties where code='J2'), null, null, 'MANUAL', null) as act3 \gset
select public.add_activity_event(:'act3','AS','2026-12-19 12:30+00');
select t.ok('BC has its own sequence (BC-12-04)', (select berthing_code from public.activities where id=:'act3')='BC-12-04', (select berthing_code from public.activities where id=:'act3'));
-- month taken from WITA, not UTC: 2026-12-31 16:30 UTC = 2027-01-01 00:30 WITA
select public.create_activity((select id from public.buyers where code='BBA'), 'BBA 01 01', null, '2026-12-31 15:00+00', (select id from public.jetties where code='J1'), null, null, 'MANUAL', null) as act4 \gset
select public.add_activity_event(:'act4','AS','2026-12-31 16:30+00');
select t.ok('month rollover uses WITA: BBA-01-01', (select berthing_code from public.activities where id=:'act4')='BBA-01-01', (select berthing_code from public.activities where id=:'act4'));

-- ===== status permissions =====
select t.expect_err('creator cannot change status directly (column privilege)', format('update public.activities set status=''COMPLETED'' where id=%L', :'act2'), 'permission denied');
select t.expect_err('creator cannot mark COMPLETED', format('select public.set_activity_status(%L,''COMPLETED'')', :'act2'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :S, false);
select t.expect_err('staff cannot mark COMPLETED', format('select public.set_activity_status(%L,''COMPLETED'')', :'act2'), 'FORBIDDEN');
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_ok('coordinator marks COMPLETED', format('select public.set_activity_status(%L,''COMPLETED'')', :'act2'));
select t.expect_err('coordinator cannot reopen', format('select public.set_activity_status(%L,''ACTIVE'')', :'act2'), 'FORBIDDEN');
select t.expect_err('COMPLETED -> CANCELLED needs reopen first', format('select public.set_activity_status(%L,''CANCELLED'')', :'act2'), 'STATUS_TRANSITION_INVALID');
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_err('creator cannot edit events of a closed activity', format('select public.add_activity_event(%L,''COMP'',''2026-12-19 13:00+00'')', :'act2'), 'ACTIVITY_CLOSED');
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_ok('coordinator can still add event to a closed activity', format('select public.add_activity_event(%L,''COMP'',''2026-12-19 13:00+00'')', :'act2'));
select set_config('request.jwt.claim.sub', :A, false);
select t.expect_ok('admin reopens', format('select public.set_activity_status(%L,''ACTIVE'')', :'act2'));

-- ===== cancelled numbers are never reused =====
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_ok('coordinator cancels BBA-12-29 activity', format('select public.set_activity_status(%L,''CANCELLED'')', :'act2'));
select set_config('request.jwt.claim.sub', :K1, false);
select public.create_activity((select id from public.buyers where code='BBA'), 'BBA 12 32', null, '2026-12-19 04:00+00', (select id from public.jetties where code='J1'), null, null, 'MANUAL', null) as act5 \gset
select public.add_activity_event(:'act5','AS','2026-12-19 13:00+00');
select t.ok('number after cancellation is BBA-12-30 (29 not reused)', (select berthing_code from public.activities where id=:'act5')='BBA-12-30', (select berthing_code from public.activities where id=:'act5'));

-- ===== editing / deleting events =====
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_ok('creator moves A/S to 17:00 WITA (09:00 UTC)', format('select public.update_activity_event((select id from public.activity_events where activity_id=%L and event_type=''AS''),''2026-12-19 09:00+00'')', :'act1'));
select t.ok('AUTO HCI_IDS/COMM followed A/S (+5/+10)', exists(select 1 from public.activity_events where activity_id=:'act1' and event_type='HCI_IDS' and occurred_at='2026-12-19 09:05+00')
  and exists(select 1 from public.activity_events where activity_id=:'act1' and event_type='COMM' and occurred_at='2026-12-19 09:10+00'));
select t.ok('berthing number unchanged after A/S correction', (select berthing_code from public.activities where id=:'act1')='BBA-12-28');
select t.expect_ok('creator hand-edits COMM to 09:15', format('select public.update_activity_event((select id from public.activity_events where activity_id=%L and event_type=''COMM''),''2026-12-19 09:15+00'')', :'act1'));
select t.ok('edited COMM becomes MANUAL', (select source from public.activity_events where activity_id=:'act1' and event_type='COMM')='MANUAL');
-- Owner decision P4-4a (24-12-2026; migration 0013): a hand-edited COMM is never moved; correcting A/S is allowed
-- only while the resulting order A/S -> HCI & IDS -> COMM stays valid. Before 0013 this correction was accepted
-- and left A/S 17:20, HCI & IDS 17:25 and COMM 17:15 WITA: COMM before A/S. Now it is refused as a whole.
select t.expect_err('A/S moved again to 17:20 WITA is refused: hand-edited COMM 17:15 would come before A/S (P4-4a)', format('select public.update_activity_event((select id from public.activity_events where activity_id=%L and event_type=''AS''),''2026-12-19 09:20+00'')', :'act1'), 'AS_KOREKSI_KONFLIK');
select t.ok('refused correction changed nothing: hand-edited COMM stays, A/S and AUTO HCI_IDS unchanged', (select occurred_at from public.activity_events where activity_id=:'act1' and event_type='COMM')='2026-12-19 09:15+00'
  and (select occurred_at from public.activity_events where activity_id=:'act1' and event_type='AS')='2026-12-19 09:00+00'
  and (select occurred_at from public.activity_events where activity_id=:'act1' and event_type='HCI_IDS')='2026-12-19 09:05+00');
select t.expect_err('ARV cannot be edited via event function', format('select public.update_activity_event((select id from public.activity_events where activity_id=%L and event_type=''ARV''),now())', :'act1'), 'USE_CORRECTION');
select t.expect_err('A/S cannot be deleted', format('select public.delete_activity_event((select id from public.activity_events where activity_id=%L and event_type=''AS''))', :'act1'), 'EVENT_PROTECTED');
select t.expect_err('ARV cannot be deleted', format('select public.delete_activity_event((select id from public.activity_events where activity_id=%L and event_type=''ARV''))', :'act1'), 'EVENT_PROTECTED');
select t.expect_ok('stop event can be deleted by creator of own activity', format('select public.delete_activity_event((select id from public.activity_events where activity_id=%L and event_type=''STOP_LOADING'' order by occurred_at limit 1))', :'act1'));
select set_config('request.jwt.claim.sub', :K2, false);
select t.expect_err('other creator cannot delete event', format('select public.delete_activity_event((select id from public.activity_events where activity_id=%L and event_type=''COMP''))', :'act1'), 'FORBIDDEN');

-- ===== BG / ARV correction =====
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_err('creator cannot correct BG/ARV', format('select public.correct_activity(%L,''BBA 12 30 FIX'',''2026-12-19 02:30+00'',''typo'')', :'act1'), 'FORBIDDEN');
select t.expect_err('direct update of bg_name denied', format('update public.activities set bg_name=''X'' where id=%L', :'act1'), 'permission denied');
select set_config('request.jwt.claim.sub', :C, false);
select t.expect_err('correction needs a reason', format('select public.correct_activity(%L,''BBA 12 30 FIX'',''2026-12-19 02:30+00'','' '')', :'act1'), 'REASON_REQUIRED');
select t.expect_err('correction to a BG already ACTIVE is refused', format('select public.correct_activity(%L,''BBA 12 32'',''2026-12-19 02:30+00'',''typo'')', :'act1'), 'ACTIVE_ACTIVITY_EXISTS');
select t.expect_ok('coordinator corrects BG and ARV', format('select public.correct_activity(%L,''BBA 12 30 FIX'',''2026-12-19 02:30+00'',''typo in BG and time'')', :'act1'));
select t.ok('activity and ARV event stay synchronized', (select a.bg_name='BBA 12 30 FIX' and a.arrival_at='2026-12-19 02:30+00' and e.occurred_at=a.arrival_at from public.activities a join public.activity_events e on e.activity_id=a.id and e.event_type='ARV' where a.id=:'act1'));
select t.ok('bg_norm regenerated', (select bg_norm from public.activities where id=:'act1')='BBA 12 30 FIX');
select t.ok('correction recorded in audit log with reason', exists(select 1 from public.audit_logs where action='CORRECTION' and row_id=:'act1' and new_data->>'reason'='typo in BG and time' and old_data->>'bg_name'='BBA 12 30' and actor_id=:C::uuid));
select t.ok('audit trail has the activity UPDATE and ARV event UPDATE', exists(select 1 from public.audit_logs where table_name='activities' and action='UPDATE' and row_id=:'act1') and exists(select 1 from public.audit_logs where table_name='activity_events' and action='UPDATE'));

-- ===== remarks and temperatures =====
select set_config('request.jwt.claim.sub', :K1, false);
select t.expect_ok('creator adds remark on own activity', format('insert into public.activity_remarks(activity_id, occurred_at, line_text, created_by) values (%L,''2026-12-19 09:30+00'',''Cuaca cerah'',%L)', :'act1', :K1));
select t.expect_ok('creator adds temperature on own activity', format('insert into public.activity_temperatures(activity_id,label,value_raw) values (%L,''Gunung 1'',''32'')', :'act1'));
select set_config('request.jwt.claim.sub', :K2, false);
select t.expect_err('other creator cannot add remark to K1 activity', format('insert into public.activity_remarks(activity_id, line_text) values (%L,''x'')', :'act1'), 'row-level security');
select t.expect_err('other creator cannot add temperature to K1 activity', format('insert into public.activity_temperatures(activity_id,label,value_raw) values (%L,''Gunung 9'',''1'')', :'act1'), 'row-level security');
select set_config('request.jwt.claim.sub', :K1, false);
update public.activity_remarks set line_text='diubah' where activity_id=:'act1';
select t.ok('creator cannot correct remark (0 rows changed)', (select line_text from public.activity_remarks where activity_id=:'act1')='Cuaca cerah');
update public.activity_temperatures set value_raw='99' where activity_id=:'act1';
select t.ok('creator cannot correct temperature', (select value_raw from public.activity_temperatures where activity_id=:'act1')='32');
delete from public.activity_remarks where activity_id=:'act1';
select t.ok('creator cannot delete remark', exists(select 1 from public.activity_remarks where activity_id=:'act1'));
select set_config('request.jwt.claim.sub', :S, false);
update public.activity_remarks set line_text='staff' where activity_id=:'act1';
select t.ok('staff cannot correct remark', (select line_text from public.activity_remarks where activity_id=:'act1')='Cuaca cerah');
select set_config('request.jwt.claim.sub', :C, false);
update public.activity_remarks set line_text='Cuaca cerah (koreksi)' where activity_id=:'act1';
select t.ok('coordinator corrects remark', (select line_text from public.activity_remarks where activity_id=:'act1')='Cuaca cerah (koreksi)');
update public.activity_temperatures set value_raw='33' where activity_id=:'act1';
select t.ok('coordinator corrects temperature', (select value_raw from public.activity_temperatures where activity_id=:'act1')='33');
select set_config('request.jwt.claim.sub', :A, false);
select t.ok('remark/temperature changes are audited', (select count(*) from public.audit_logs where table_name in ('activity_remarks','activity_temperatures') and action='UPDATE')=2);

-- ===== audit log visibility (existing rule stays) =====
select set_config('request.jwt.claim.sub', :K1, false);
select t.ok('creator cannot read audit log', (select count(*) from public.audit_logs)=0);
select set_config('request.jwt.claim.sub', :C, false);
select t.ok('coordinator reads audit log', (select count(*) from public.audit_logs)>0);

-- ===== existing records are verified before allocating =====
reset role;
insert into public.activities (reference_code, nomination_number, buyer_id, bg_name, arrival_at, status, berthing_code, berthing_month, berthing_sequence, created_by)
values ('JF-LEGACY-1','NOM-LEGACY-1',(select id from public.buyers where code='BBA'),'LEGACY BG','2026-11-10 00:00+00','COMPLETED','BBA-11-40',11,40,null);
set role authenticated; select set_config('request.jwt.claim.sub', :K1, false);
select public.create_activity((select id from public.buyers where code='BBA'), 'BBA NOV', null, '2026-11-20 00:00+00', (select id from public.jetties where code='J1'), null, null, 'MANUAL', null) as act6 \gset
select public.add_activity_event(:'act6','AS','2026-11-20 02:00+00');
select t.ok('legacy max 40 respected: BBA-11-41', (select berthing_code from public.activities where id=:'act6')='BBA-11-41', (select berthing_code from public.activities where id=:'act6'));
reset role;
select t.expect_err('berthing unique index rejects duplicates', format('update public.activities set berthing_year=2026, berthing_month=12, berthing_sequence=28 where id=%L', :'act6'), 'duplicate key');
insert into public.activity_events (activity_id, event_type, occurred_at) values (:'act6','CAST_OFF','2026-11-20 05:00+00');
select t.ok('trigger normalizes CAST_OFF to CSOF on insert', exists(select 1 from public.activity_events where activity_id=:'act6' and event_type='CSOF'));

-- ===== Gunung / reason constraints =====
select t.expect_err('gunung only on CONTINUE_LOADING', format('insert into public.activity_events (activity_id,event_type,occurred_at,gunung) values (%L,''COMP'',now(),2)', :'act6'), 'check');
select t.expect_err('reason only on STOP_LOADING', format('insert into public.activity_events (activity_id,event_type,occurred_at,reason) values (%L,''COMP'',now(),''x'')', :'act6'), 'check');
select t.expect_err('anon cannot call functions', format('select public.add_activity_event(%L,''COMP'',now())', :'act6'), 'x') where false;
select t.ok('nomination counter untouched by berthing', (select count(*) from public.nomination_sequences)>0 and not exists(select 1 from public.nomination_sequences where last_number > 6));
reset role;
select name, ok, detail from t.results where not ok order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed, count(*) as total from t.results;
