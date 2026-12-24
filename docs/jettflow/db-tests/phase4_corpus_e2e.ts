// Phase 4: classification, shadow mode, Review Queue, event processing, duplicates and access, end to end
// through the app's own Worker build (device path) and the browser intake path, on a throw-away local
// database only (0000–0010, optionally 0011). Never Preview: the URLs must be local. All data is "[UJI]" /
// "UJI ..." test data. The device stays in shadow mode (REVIEW_ONLY): AUTO is never unlocked here.
// Run like stage2_e2e.ts (see docs/jettflow/db-tests/README.md); the database must be fresh.
// Tahap 2 end-to-end test. Runs ONLY against a throw-away local stack (see README.md, "Tahap 2"):
//   PostgreSQL with 0000–0007  ->  PostgREST 12 (local JWT secret)  ->  /rest/v1 gateway  ->  the app's
//   own Worker build (wrangler dev) for /api/device/*, and supabase-js for the browser path.
// TEST DATA ONLY: every message carries [UJI] and JF-STAGE2-TEST; barges are JFTEST-*. Nothing here is a
// real WhatsApp message. The script refuses to run against a non-local address.
//
//   JF_API=http://127.0.0.1:8787 JF_REST=http://127.0.0.1:54321 JF_JWT_SECRET_FILE=... \
//   bun docs/jettflow/db-tests/stage2_e2e.ts <database> [evidence.json]
import { spawnSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { signDeviceRequest } from "../../../src/lib/device/protocol";
import { runIntake, supabaseIntakeStore } from "../../../src/lib/intake/pipeline";
import { rulesReader } from "../../../src/lib/intake/rules-reader";
import type { InboundMessage } from "../../../src/lib/intake/types";

const DB = process.argv[2];
const EVIDENCE_FILE = process.argv[3];
const API = process.env.JF_API ?? "http://127.0.0.1:8787";
const REST = process.env.JF_REST ?? "http://127.0.0.1:54321";
if (!DB)
  throw new Error(
    "usage: bun docs/jettflow/db-tests/phase4_corpus_e2e.ts <database> [evidence.json]",
  );
for (const url of [API, REST]) {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) throw new Error(`not local: ${url}`);
}
const SECRET = readFileSync(process.env.JF_JWT_SECRET_FILE ?? "", "utf8").trim();

// ---------- local JWTs ----------
const b64 = (value: string) => Buffer.from(value).toString("base64url");
function jwt(claims: Record<string, unknown>, secret = SECRET): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify({ iat: now, exp: now + 7200, ...claims }));
  return `${head}.${body}.${createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });
const USERS = {
  admin: "00000000-0000-0000-0000-00000000a001",
  coordinator: "00000000-0000-0000-0000-00000000c001",
  creator: "00000000-0000-0000-0000-00000000e001",
  staff: "00000000-0000-0000-0000-00000000f001",
} as const;
type Who = keyof typeof USERS | "anon";
function client(who: Who, token?: string): SupabaseClient {
  const bearer = token ?? (who === "anon" ? ANON : jwt({ role: "authenticated", sub: USERS[who] }));
  return createClient(REST, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${bearer}` } },
  });
}

// ---------- psql (database owner) for setup and evidence queries ----------
const PSQL = [
  "-h",
  process.env.PGHOST ?? "/var/tmp/jf_pg_test",
  "-p",
  process.env.PGPORT ?? "5433",
  "-U",
  process.env.PGUSER ?? "postgres",
  "-d",
  DB,
  "-X",
  "-At",
  "-q",
  "-v",
  "ON_ERROR_STOP=1",
];
function sql(query: string, vars: Record<string, string> = {}): string {
  const args = [...PSQL];
  for (const [key, value] of Object.entries(vars)) args.push("-v", `${key}=${value}`);
  args.push("-f", "-");
  const run = spawnSync("psql", args, { input: query, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`psql: ${run.stderr}`);
  return run.stdout.trim();
}
const sqlJson = <T>(query: string, vars: Record<string, string> = {}): T =>
  JSON.parse(sql(query, vars) || "null") as T;

// ---------- results ----------
let passed = 0;
let failed = 0;
const lines: string[] = [];
function ok(area: string, name: string, condition: boolean, detail: unknown = "") {
  if (condition) passed += 1;
  else failed += 1;
  const text = `${condition ? "LULUS" : "GAGAL"} | ${area} | ${name}${!condition && detail !== "" ? ` | ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`;
  lines.push(text);
  console.log(text);
}
const evidence: Record<string, unknown> = { started_at: new Date().toISOString() };

sql(`
insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL') on conflict do nothing;
insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2') on conflict do nothing;
insert into auth.users (id, email) values
  ('${USERS.admin}','admin@uji.local'), ('${USERS.coordinator}','koordinator@uji.local'),
  ('${USERS.creator}','pembuat@uji.local'), ('${USERS.staff}','staff@uji.local') on conflict do nothing;
insert into public.user_roles (user_id, role) values
  ('${USERS.admin}','admin'), ('${USERS.coordinator}','coordinator'),
  ('${USERS.creator}','activity_creator'), ('${USERS.staff}','staff') on conflict do nothing;
\\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql
`);

const count = (table: string, where = "true") =>
  Number(sql(`select count(*) from public.${table} where ${where};`));
const HAS_0011 =
  sql(
    "select position('REJECTED_GROUP_ID_MISSING' in pg_get_functiondef('public.ingest_device_push(uuid,bigint,text,text,text,text,jsonb)'::regprocedure)) > 0;",
  ) === "t";
evidence["migration_0011"] = HAS_0011;

// Yesterday in WITA, so no event time below lies in the future of the send time.
const witaYesterday = new Date(Date.now() + 8 * 3600_000 - 86_400_000);
const DD = String(witaYesterday.getUTCDate()).padStart(2, "0");
const MM = String(witaYesterday.getUTCMonth() + 1).padStart(2, "0");
const YYYY = String(witaYesterday.getUTCFullYear());
const D = `${DD}-${MM}-${YYYY}`;
const ISO = `${YYYY}-${MM}-${DD}`;

// ===================== A. Shadow mode through the real Worker (device path) =====================
const GROUP = "[UJI] JF-PHASE4";
const GROUP_KEY = "120363000000000044@g.us";
const admin = client("admin");
const created = await admin.rpc("ingest_device_create", { p_name: "[UJI] JF-PHASE4 HP" });
const deviceId = (created.data as { device_id: string }).device_id;
const pairingCode = (created.data as { pairing_code: string }).pairing_code;
await admin.rpc("ingest_device_add_group", { p_device_id: deviceId, p_title: GROUP });
const pairRes = await fetch(`${API}/api/device/pair`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    code: pairingCode,
    info: { device_model: "UJI", app_version: "phase4", android_sdk: "34" },
  }),
});
const pairJson = (await pairRes.json()) as { ok: boolean; secret?: string };
const deviceSecret = pairJson.secret ?? "";
ok(
  "perangkat",
  "A0: perangkat baru dipasangkan lewat Worker",
  pairRes.status === 200 && pairJson.ok,
);
ok(
  "review-queue",
  "A0: perangkat baru otomatis Mode Bayangan (REVIEW_ONLY)",
  sql(`select apply_mode from public.ingest_devices where id='${deviceId}';`) === "REVIEW_ONLY",
);
const autoTry = await admin.rpc("ingest_device_set_mode", {
  p_device_id: deviceId,
  p_apply_mode: "AUTO",
});
ok(
  "review-queue",
  "A0: Mode Otomatis tetap terkunci (AUTO_MODE_LOCKED)",
  !!autoTry.error && autoTry.error.message.includes("AUTO_MODE_LOCKED"),
  autoTry.error?.message,
);

async function push(
  items: unknown[],
  nonce = randomUUID().replace(/-/g, ""),
  ts = String(Date.now()),
) {
  const body = JSON.stringify({ v: 1, items });
  const signature = await signDeviceRequest(deviceSecret, deviceId, ts, nonce, body);
  const res = await fetch(`${API}/api/device/push`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-jf-device": deviceId,
      "x-jf-timestamp": ts,
      "x-jf-nonce": nonce,
      "x-jf-signature": signature,
    },
    body,
  });
  const json = (await res.json().catch(() => ({}))) as { results?: Array<Record<string, unknown>> };
  return { status: res.status, results: json.results ?? [], nonce, ts, body };
}
let seq = 0;
const item = (text: string, extra: Record<string, unknown> = {}) => ({
  kind: "message",
  id: `JF-PHASE4-${String(++seq).padStart(3, "0")}`,
  app: "com.whatsapp.w4b",
  group: true,
  group_title: GROUP,
  group_key: GROUP_KEY,
  sender: "UJI Operator",
  text,
  posted_at: Date.now() - 60_000,
  ...extra,
});

const H = `[UJI] BBA\nJETTY 1\nTB UJI TB 44\nBG UJI BG 44\n${D}\n`;
type Case = { cat: string; text: string };
const CORPUS: Case[] = [
  ...[
    "08:00 Arrival at Jetty",
    "08:30 Alongside",
    "08:35 HCI",
    "08:35 IDS",
    "08:40 Commenced Loading",
    "10:00 Stop Loading heavy rain",
    "10:30 Continue Loading gunung 5",
    "13:00 Completed Loading",
    "13:05 Final Draft",
    "14:00 CSOF",
    "14:00 Cast Off",
  ].map((t) => ({ cat: "operasional", text: H + t })),
  ...[
    "[UJI] TEST JETTYFLOW",
    "[UJI] Selamat pagi pak",
    "[UJI] Terima kasih banyak",
    "[UJI] ok siap",
    "[UJI] 📷 Foto",
  ].map((t) => ({ cat: "non-operasional", text: t })),
  ...["[UJI] Makan siang dulu 12:00", "[UJI] Besok jam 10.30 rapat di kantor"].map((t) => ({
    cat: "non-op-berjam",
    text: t,
  })),
  ...[
    "10:00 Stop Loading",
    "Alongside",
    "HCI",
    "08:30 alongside 08:45 comm",
    "Alongside?",
    "10:00 Heavy Rain",
    "10:00 Barge Shifting",
    "08:30 alongside jetty 1 jetty 2",
  ].map((t) => ({ cat: "ambigu", text: H + t })),
  ...[
    "ETA 14:00",
    "Rencana alongside 09:00",
    "Barge masih antre, sandar 09:00",
    "Akan dilakukan HCI 08:35",
    "Perkiraan selesai pukul 18:00",
    "Jadwal besok ARV 08:00",
    "Schedule alongside 09:00",
    "Expected arrival 10:00",
  ].map((t) => ({ cat: "rencana", text: H + t })),
];

const eventsBefore = count("activity_events");
const activitiesBefore = count("activities");
const results: Array<{ cat: string; text: string; status: string; message_id: string }> = [];
for (let i = 0; i < CORPUS.length; i += 10) {
  const batch = CORPUS.slice(i, i + 10);
  const res = await push(batch.map((c) => item(c.text)));
  batch.forEach((c, k) =>
    results.push({
      ...c,
      status: String(res.results[k]?.["status"] ?? `HTTP_${res.status}`),
      message_id: String(res.results[k]?.["message_id"] ?? ""),
    }),
  );
}
evidence["shadow_results"] = results.map((r) => ({
  cat: r.cat,
  last_line: r.text.split("\n").pop(),
  status: r.status,
}));
const reviewOf = (id: string) =>
  sqlJson<{ n: number; reasons: string[]; types: string[] }>(
    `select json_build_object('n', count(*), 'reasons', coalesce(json_agg(distinct r.value->>'code') filter (where r.value is not null), '[]'),
       'types', coalesce(json_agg(distinct t.proposed_item->>'event_type'), '[]'))
     from public.review_tasks t left join lateral jsonb_array_elements(t.reasons) r on true where t.message_id = '${id}';`,
  );
const byCat = (cat: string) => results.filter((r) => r.cat === cat);
const lastLine = (r: { text: string }) => r.text.split("\n").pop();

ok(
  "klasifikasi",
  "A1: semua pesan corpus diterima dan disimpan (tidak ada yang hilang)",
  results.every((r) => /^(PROCESSED|NEEDS_REVIEW)$/.test(r.status) && r.message_id.length === 36),
  results.filter((r) => !r.message_id),
);
for (const r of byCat("operasional")) {
  const rv = reviewOf(r.message_id);
  ok(
    "operasional",
    `A2 Mode Bayangan: "${lastLine(r)}" -> NEEDS_REVIEW, tidak langsung menjadi kejadian`,
    r.status === "NEEDS_REVIEW" && rv.n >= 1,
    { status: r.status, rv },
  );
}
for (const r of byCat("non-operasional")) {
  ok(
    "non-operasional",
    `A3: "${r.text}" -> PROCESSED tanpa kejadian dan tanpa Review`,
    r.status === "PROCESSED" &&
      reviewOf(r.message_id).n === 0 &&
      sql(
        `select processing_outcome->>'applied' || '/' || jsonb_array_length(processing_outcome->'items') from public.incoming_messages where id='${r.message_id}';`,
      ) === "0/0",
    r.status,
  );
}
for (const r of byCat("non-op-berjam")) {
  const rv = reviewOf(r.message_id);
  ok(
    "non-operasional",
    `A4: "${r.text}" (ada jam) -> bukan kejadian; ke Review sebagai tidak dikenal`,
    rv.types.every((t) => t === "UNKNOWN") && rv.n >= 1,
    rv,
  );
}
for (const r of byCat("ambigu")) {
  const rv = reviewOf(r.message_id);
  ok(
    "ambigu",
    `A5: "${lastLine(r)}" -> Review dengan alasan`,
    r.status === "NEEDS_REVIEW" && rv.n >= 1 && rv.reasons.length > 0,
    rv,
  );
}
for (const r of byCat("rencana")) {
  const rv = reviewOf(r.message_id);
  ok(
    "rencana",
    `A6: "${lastLine(r)}" -> tidak ditawarkan sebagai jenis kejadian (UNKNOWN)`,
    rv.n >= 1 && rv.types.every((t) => t === "UNKNOWN"),
    rv,
  );
}
ok(
  "review-queue",
  "A7: Mode Bayangan tidak membuat satu pun kejadian atau aktivitas",
  count("activity_events") === eventsBefore && count("activities") === activitiesBefore,
  {
    events: count("activity_events") - eventsBefore,
    activities: count("activities") - activitiesBefore,
  },
);
ok(
  "review-queue",
  "A8: setiap Review punya alasan dan kutipan bukti yang ada di pesan asli",
  sql(`select bool_and(jsonb_array_length(t.reasons) > 0 and position(t.proposed_item->>'evidence' in m.raw_text) > 0)
       from public.review_tasks t join public.incoming_messages m on m.id=t.message_id where m.device_id='${deviceId}';`) ===
    "t",
);
ok(
  "integritas",
  "A9: teks asli tersimpan persis seperti dikirim",
  results.every(
    (r) =>
      sqlJson<string>(
        `select to_json(raw_text) from public.incoming_messages where id='${r.message_id}';`,
      ) === r.text,
  ),
);
ok(
  "integritas",
  "A10: waktu terima terpisah dari waktu kirim/kejadian",
  sql(
    `select bool_and(sent_at is not null and received_at is not null and received_at >= sent_at) from public.incoming_messages where device_id='${deviceId}';`,
  ) === "t",
);

// Duplicates and replay
const dupText = CORPUS[1]!.text;
// The same words in the same chat sent in another minute are a new message (dedupe key = text, chat,
// minute sent). Fixed minutes, 4 minutes apart, so the result does not depend on how fast the run is.
const minuteMs = Math.floor(Date.now() / 60_000) * 60_000;
const twinText = "[UJI] Selamat sore pak (uji duplikasi Phase 4)";
const dup1 = await push([
  item(twinText, { id: "JF-PHASE4-TWIN-1", posted_at: minuteMs - 4 * 60_000 }),
  item(twinText, { id: "JF-PHASE4-TWIN-2", posted_at: minuteMs - 60_000 }),
]);
const fixedPosted = Date.now() - 180_000;
const d1 = await push([item(dupText + " ", { id: "JF-PHASE4-DUP-1", posted_at: fixedPosted })]);
const d2 = await push([item(dupText + " ", { id: "JF-PHASE4-DUP-1", posted_at: fixedPosted })]);
const d3 = await push([item(dupText + " ", { id: "JF-PHASE4-DUP-2", posted_at: fixedPosted })]);
ok(
  "duplikasi",
  "B1: item sama dikirim ulang -> DUPLICATE, disimpan sekali",
  d1.results[0]?.["status"] === "NEEDS_REVIEW" &&
    d2.results[0]?.["status"] === "DUPLICATE" &&
    d3.results[0]?.["status"] === "DUPLICATE" &&
    count("incoming_messages", `raw_text = ${"$q$" + dupText + " $q$"}`) === 1,
  [d1.results, d2.results, d3.results],
);
ok(
  "duplikasi",
  "B2: pesan sama tetapi waktu kirim berbeda tetap disimpan sebagai pesan sendiri",
  dup1.results.length === 2 &&
    dup1.results.every((r) => r["status"] === "PROCESSED") &&
    count("incoming_messages", `raw_text = '${twinText}'`) === 2,
  dup1.results,
);
const replay = await push([item("[UJI] replay 1")], "replaynonce0000000000000000000001");
const replay2 = await push([item("[UJI] replay 2")], "replaynonce0000000000000000000001");
ok(
  "keamanan",
  "B3: nonce dipakai ulang -> 409, tidak disimpan",
  replay.status === 200 &&
    replay2.status === 409 &&
    count("incoming_messages", "raw_text = '[UJI] replay 2'") === 0,
);
const stale = await push([item("[UJI] basi")], undefined, String(Date.now() - 10 * 60_000));
ok("keamanan", "B4: permintaan lebih dari 5 menit -> 401", stale.status === 401);
const forged = await fetch(`${API}/api/device/push`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-jf-device": deviceId,
    "x-jf-timestamp": String(Date.now()),
    "x-jf-nonce": randomUUID().replace(/-/g, ""),
    "x-jf-signature": "a".repeat(64),
  },
  body: JSON.stringify({ v: 1, items: [item("[UJI] palsu")] }),
});
ok(
  "keamanan",
  "B5: tanda tangan palsu -> 401, tidak disimpan",
  forged.status === 401 && count("incoming_messages", "raw_text = '[UJI] palsu'") === 0,
);
const priv = await push([item("[UJI] RAHASIA-PRIBADI 08:00 Arrival", { group: false })]);
ok(
  "keamanan",
  "B6: chat pribadi -> REJECTED_NOT_GROUP, tidak disimpan di mana pun",
  priv.results[0]?.["status"] === "REJECTED_NOT_GROUP" &&
    count("incoming_messages", "raw_text like '%RAHASIA-PRIBADI%'") === 0,
);

// Immutability of the original
const msgId = results[0]!.message_id;
const tamper = await client("admin")
  .from("incoming_messages")
  .update({ raw_text: "diubah" })
  .eq("id", msgId)
  .select("id");
ok(
  "integritas",
  "B7: teks asli tidak bisa diubah, juga oleh admin",
  (!!tamper.error || (tamper.data ?? []).length === 0) &&
    sqlJson<string>(
      `select to_json(raw_text) from public.incoming_messages where id='${msgId}';`,
    ) === results[0]!.text,
  tamper.error?.message,
);
const tamperSql = spawnSync(
  "psql",
  [...PSQL, "-c", `update public.incoming_messages set raw_text='x' where id='${msgId}'`],
  { encoding: "utf8" },
);
ok(
  "integritas",
  "B8: bahkan langsung di database (pemilik tabel) perubahan teks asli ditolak trigger",
  tamperSql.status !== 0,
  tamperSql.stderr.trim().slice(0, 120),
);

// ===================== C. Review Queue access by role =====================
for (const who of ["staff", "creator"] as const) {
  const rows = await client(who).from("review_tasks").select("id").limit(5);
  ok(
    "rls",
    `C1: ${who} tidak melihat Review Queue`,
    (rows.data ?? []).length === 0,
    rows.error?.message,
  );
  const pr = await client(who).from("incoming_messages").select("processing_result").limit(1);
  ok("rls", `C2: ${who} tidak bisa membaca processing_result`, !!pr.error, pr.error?.message);
}
const coordRows = await client("coordinator").from("review_tasks").select("id").limit(500);
ok("rls", "C3: koordinator melihat Review Queue", (coordRows.data ?? []).length > 0);
const anonRows = await client("anon").from("incoming_messages").select("id").limit(1);
ok(
  "rls",
  "C4: anonim tidak bisa membaca pesan",
  !!anonRows.error || (anonRows.data ?? []).length === 0,
);
const planTask = sql(
  `select t.id from public.review_tasks t join public.incoming_messages m on m.id=t.message_id where m.raw_text like '%Schedule alongside 09:00%' limit 1;`,
);
const planApprove = await client("coordinator").rpc("resolve_review_task", {
  p_task_id: planTask,
  p_decision: "APPROVE",
});
ok(
  "review-queue",
  "C5: Review rencana (Schedule) tidak bisa disetujui menjadi kejadian dengan satu ketukan",
  !!planApprove.error && count("activity_events") === eventsBefore,
  planApprove.error?.message,
);
for (const who of ["staff", "creator"] as const) {
  const r = await client(who).rpc("resolve_review_task", {
    p_task_id: planTask,
    p_decision: "REJECT",
    p_note: "uji akses",
  });
  ok("rls", `C6: ${who} tidak bisa memutuskan Review`, !!r.error, r.error?.message);
}
const reject = await client("coordinator").rpc("resolve_review_task", {
  p_task_id: planTask,
  p_decision: "REJECT",
  p_note: "Jadwal, bukan kejadian aktual (uji Phase 4)",
});
ok(
  "review-queue",
  "C7: koordinator menolak dengan alasan; jejak audit tersimpan",
  !reject.error && count("audit_logs", `table_name='review_tasks' and row_id='${planTask}'`) > 0,
  reject.error?.message,
);

// ===================== D. Event processing (browser intake path, coordinator) =====================
// The browser path applies "high" readings for operators; this is how pasted reports become events
// today. It shows the event rules on real data: derived times, Stop/Continue cycles, CSOF ≠ FINAL.
const BG = "UJI BG 45";
const H2 = `[UJI] BBA\nJETTY 2\nTB UJI TB 45\nBG ${BG}\n${D}\n`;
async function paste(text: string) {
  const message: InboundMessage = {
    channel: "PASTE",
    text,
    sentAt: new Date().toISOString(),
    sourceType: "GROUP",
    chatLabel: GROUP,
    senderLabel: "UJI Operator",
    isTest: true,
    externalId: null,
  };
  return runIntake(supabaseIntakeStore(client("coordinator")), rulesReader, message);
}
const act = () =>
  sqlJson<{ id: string; status: string; code: string | null } | null>(
    `select json_build_object('id', id, 'status', status, 'code', berthing_code) from public.activities where bg_name = '${BG}';`,
  );
const events = () =>
  sqlJson<
    Array<{ t: string; at: string; src: string; reason: string | null; gunung: number | null }>
  >(
    `select coalesce(json_agg(json_build_object('t', event_type, 'at', to_char(occurred_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI'),
     'src', source, 'reason', reason, 'gunung', gunung) order by e.occurred_at, e.created_at), '[]') from public.activity_events e
   join public.activities a on a.id = e.activity_id where a.bg_name = '${BG}';`,
  );
const at = (hhmm: string) => `${D} ${hhmm}`;

const e1 = await paste(H2 + "08:00 Arrival at Jetty");
ok(
  "event",
  "D1: ARV dari pesan membuat aktivitas",
  e1.items[0]?.status === "APPLIED" && act()?.status === "ACTIVE",
  e1.items,
);
const e2 = await paste(H2 + "08:30 Alongside");
const afterAs = events();
ok(
  "event",
  "D2: A/S 08:30 -> HCI & IDS 08:35 dan COMM 08:40 otomatis (sumber AUTO)",
  e2.items[0]?.status === "APPLIED" &&
    JSON.stringify(afterAs.map((e) => [e.t, e.at, e.src])) ===
      JSON.stringify([
        ["ARV", at("08:00"), "AI"],
        ["AS", at("08:30"), "AI"],
        ["HCI_IDS", at("08:35"), "AUTO"],
        ["COMM", at("08:40"), "AUTO"],
      ]),
  afterAs,
);
ok(
  "event",
  "D3: nomor sandar BBA dibuat saat A/S pertama",
  /^BBA-\d{2}-\d{2}$/.test(act()?.code ?? ""),
  act(),
);
// Owner decision 24-12-2026 (migration 0014): an explicit report at the AUTO time confirms it: the same row becomes
// AI (locked against A/S recalculation); never a second HCI & IDS. The same report again is a duplicate.
const e3 = await paste(H2 + "08:35 HCI");
ok(
  "event",
  "D4: HCI yang dilaporkan pada jam otomatis mengonfirmasinya (sumber AI), tidak membuat HCI & IDS kedua",
  events().filter((e) => e.t === "HCI_IDS").length === 1 &&
    e3.items[0]?.status === "APPLIED" &&
    events().find((e) => e.t === "HCI_IDS")?.src === "AI",
  e3.items,
);
const e3b = await paste(H2 + "08:35 HCI & IDS");
ok(
  "event",
  "D4b: laporan HCI & IDS yang sama lagi: DUPLICATE, tetap satu",
  events().filter((e) => e.t === "HCI_IDS").length === 1 && e3b.items[0]?.status === "DUPLICATE",
  e3b.items,
);
const e4 = await paste(
  H2 +
    "10:00 Stop Loading heavy rain\n10:30 Continue Loading gunung 5\n11:00 Stop loading due to barge shifting\n11:20 Continue loading gn 7\n12:00 Stop loading A2B cleaning\n12:15 Continue loading gunung 3",
);
const sc = events().filter((e) => e.t === "STOP_LOADING" || e.t === "CONTINUE_LOADING");
ok(
  "stop-continue",
  "D5: tiga siklus Stop/Continue tercatat terpisah, kronologis, alasan sesuai tulisan, Gunung sesuai pesan",
  e4.items.every((i) => i.status === "APPLIED") &&
    JSON.stringify(sc.map((e) => [e.t, e.at, e.reason, e.gunung])) ===
      JSON.stringify([
        ["STOP_LOADING", at("10:00"), "heavy rain", null],
        ["CONTINUE_LOADING", at("10:30"), null, 5],
        ["STOP_LOADING", at("11:00"), "due to barge shifting", null],
        ["CONTINUE_LOADING", at("11:20"), null, 7],
        ["STOP_LOADING", at("12:00"), "A2B cleaning", null],
        ["CONTINUE_LOADING", at("12:15"), null, 3],
      ]),
  { items: e4.items, sc },
);
const e5 = await paste(H2 + "12:30 Stop Loading");
ok(
  "stop-continue",
  "D6: Stop tanpa alasan -> Review (alasan tidak dikarang)",
  e5.items[0]?.status === "REVIEW" &&
    JSON.stringify(e5.items[0]?.reasons ?? []).includes("ALASAN_STOP_TIDAK_ADA"),
  e5.items,
);
const e6 = await paste(H2 + "12:45 Continue Loading");
ok(
  "stop-continue",
  "D7: Continue tanpa Gunung -> Review (Gunung tidak dikarang)",
  e6.items[0]?.status === "REVIEW" && JSON.stringify(e6.items[0]?.reasons ?? []).includes("GUNUNG"),
  e6.items,
);
ok(
  "stop-continue",
  "D8: siklus sebelumnya tidak tertimpa",
  events().filter((e) => e.t === "STOP_LOADING").length === 3,
);
const e7 = await paste(H2 + "13:00 Completed Loading");
ok("event", "D9: COMP tercatat", e7.items[0]?.status === "APPLIED");
const fdAuto = events().some((e) => e.t === "FINAL_DRAFT");
evidence["final_draft_auto_after_comp"] = fdAuto;
ok(
  "event",
  "D10 (temuan): Final Draft = COMP + 5 TIDAK dibuat otomatis (BR-T-03 belum diterapkan; dicatat, bukan diubah)",
  !fdAuto,
);
const e8 = await paste(H2 + "13:05 Final Draft");
ok("event", "D11: Final Draft dari pesan tercatat", e8.items[0]?.status === "APPLIED");
const e9 = await paste(H2 + "14:00 Cast Off");
ok(
  "event",
  "D12: Cast Off disimpan sebagai CSOF",
  e9.items[0]?.status === "APPLIED" && events().at(-1)?.t === "CSOF",
  e9.items,
);
ok(
  "event",
  "D13: CSOF tidak membuat aktivitas FINAL/Selesai (status tetap ACTIVE)",
  act()?.status === "ACTIVE",
  act(),
);
const e10 = await paste(H2 + "14:05 CSOF");
ok(
  "duplikasi",
  "D14: CSOF kedua tidak membuat kejadian ganda",
  events().filter((e) => e.t === "CSOF").length === 1 && e10.items[0]?.status !== "APPLIED",
  e10.items,
);
const e11 = await paste(H2 + "08:30 Alongside");
// A message sent again is recognised as the same message: the stored outcome is returned
// (already_processed), nothing is read or applied a second time.
const e11Dup = e11 as typeof e11 & { duplicate_message?: boolean };
ok(
  "duplikasi",
  "D15: pesan A/S yang sama dikirim ulang -> dikenali sebagai pesan ganda, tidak ada kejadian baru",
  e11Dup.duplicate_message === true &&
    e11.already_processed === true &&
    events().filter((e) => e.t === "AS").length === 1 &&
    count("incoming_messages", `raw_text = $q$${H2}08:30 Alongside$q$`) === 1,
  e11,
);
const e12 = await paste(
  H2 +
    "ETA 16:00 alongside\nRencana loading malam ini\nSchedule alongside 18:00\nExpected arrival 20:00",
);
ok(
  "rencana",
  "D16: ETA/rencana/jadwal untuk tongkang yang sama tidak menjadi kejadian (jalur browser)",
  e12.items.every((i) => i.status === "REVIEW") && events().length === 13,
  { items: e12.items, n: events().length },
);
const fin = events();
ok(
  "event",
  "D17: kronologi akhir lengkap dan berurutan (WITA)",
  JSON.stringify(fin.map((e) => e.t)) ===
    JSON.stringify([
      "ARV",
      "AS",
      "HCI_IDS",
      "COMM",
      "STOP_LOADING",
      "CONTINUE_LOADING",
      "STOP_LOADING",
      "CONTINUE_LOADING",
      "STOP_LOADING",
      "CONTINUE_LOADING",
      "COMP",
      "FINAL_DRAFT",
      "CSOF",
    ]),
  fin,
);
ok(
  "event",
  "D18: setiap kejadian dari pesan menunjuk pesan sumbernya; turunan otomatis tanpa pesan",
  sql(`select bool_and(case when e.source = 'AUTO' then true else e.message_id is not null end) from public.activity_events e
       join public.activities a on a.id=e.activity_id where a.bg_name='${BG}';`) === "t",
);
evidence["timeline"] = fin;

// ===================== E. Regression: old data untouched =====================
ok(
  "regresi",
  "E1: tidak ada aktivitas untuk tongkang dari corpus Mode Bayangan (UJI BG 44)",
  count("activities", "bg_name = 'UJI BG 44'") === 0,
);

console.log(`\n${passed}|${failed}|${passed + failed}`);
evidence["finished_at"] = new Date().toISOString();
evidence["summary"] = { passed, failed };
evidence["lines"] = lines;
if (EVIDENCE_FILE) writeFileSync(EVIDENCE_FILE, JSON.stringify(evidence, null, 2));
process.exit(failed === 0 ? 0 : 1);
