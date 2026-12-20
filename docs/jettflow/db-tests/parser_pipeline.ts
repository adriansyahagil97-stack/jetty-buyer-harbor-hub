// Parser + database integration test (Tahap 1). Runs on a THROW-AWAY local PostgreSQL only.
// TEST DATA ONLY: every message is synthetic and marked [UJI]; none is a real WhatsApp message.
//
// Each message goes through the real code path of the app: runIntake (src/lib/intake/pipeline.ts)
// with the rule reader, the look-alike barge guard and a store that calls the same database
// functions as the browser (submit_incoming_message, apply_message_extraction, ACTIVE activities).
// Then the database is checked: no event from an ETA or a plan, no berthing number used by a false
// A/S, no duplicate activity or event, every message kept, reprocessing changes nothing, reviews
// carry the right reason, and the Daily Activity Report is built from the stored events only.
//
// Usage (from the repository root, database built as in README.md with 0004 and 0005):
//   bun docs/jettflow/db-tests/parser_pipeline.ts <database>
// Connection: PGHOST / PGPORT / PGUSER (defaults: /var/tmp/jf_pg_test, 5433, postgres).
import { spawnSync } from "node:child_process";

import { buildDailyReport } from "../../../src/lib/daily-report";
import type { ActivityEvent } from "../../../src/lib/activities";
import { runIntake, type IntakeStore } from "../../../src/lib/intake/pipeline";
import { rulesReader } from "../../../src/lib/intake/rules-reader";
import type { InboundMessage, IntakeResult } from "../../../src/lib/intake/types";

const DB = process.argv[2];
if (!DB) throw new Error("usage: bun docs/jettflow/db-tests/parser_pipeline.ts <database>");
const BASE = [
  "-h", process.env.PGHOST ?? "/var/tmp/jf_pg_test",
  "-p", process.env.PGPORT ?? "5433",
  "-U", process.env.PGUSER ?? "postgres",
  "-d", DB, "-X", "-At", "-q", "-v", "ON_ERROR_STOP=1",
]; // prettier-ignore
const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const AS_ADMIN = `set role authenticated; set request.jwt.claim.sub = '${ADMIN}';\n`;

function psql(query: string, vars: Record<string, string> = {}, asAdmin = true): string {
  const args = [...BASE];
  for (const [key, value] of Object.entries(vars)) args.push("-v", `${key}=${value}`);
  args.push("-f", "-");
  const run = spawnSync("psql", args, {
    input: (asAdmin ? AS_ADMIN : "") + query,
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(`psql failed: ${run.stderr}`);
  return run.stdout.trim();
}

// ---------- setup (as the database owner) ----------
psql(
  `insert into public.buyers (code, name) values ('BBA','PT. BERAU BARA ABADI'), ('BC','PT. BERAU COAL');
   insert into public.jetties (code, number, name) values ('J1',1,'JETTY 1'), ('J2',2,'JETTY 2');
   insert into auth.users (id, email) values ('${ADMIN}','admin@uji.local');
   insert into public.user_roles (user_id, role) values ('${ADMIN}','admin');
   \\i docs/jettflow/proposed-migrations/0004b_seed_december_2026_berthing.sql`,
  {},
  false,
);

// ---------- the store the browser uses, over psql ----------
const store: IntakeStore = {
  async submit(message) {
    return JSON.parse(
      psql(
        "select public.submit_incoming_message(:'txt', 'PASTE', 'GROUP', :'sent'::timestamptz, 'UJI GRUP', 'UJI OPERATOR', true, null);",
        { txt: message.text, sent: message.sentAt ?? "" },
      ),
    );
  },
  async apply(id, reader, items) {
    return JSON.parse(
      psql("select public.apply_message_extraction(:'id'::uuid, :'reader', :'items'::jsonb);", {
        id,
        reader,
        items: JSON.stringify(items),
      }),
    ) as IntakeResult;
  },
  async markFailed() {},
  async activeBargeNames() {
    return JSON.parse(
      psql(
        "select coalesce(json_agg(bg_name), '[]') from public.activities where status = 'ACTIVE';",
      ),
    ) as string[];
  },
};

// ---------- messages ----------
type Step = {
  id: string;
  sent: string; // WITA wall time
  text: string;
  expect: Array<"APPLIED" | "REVIEW" | "DUPLICATE"> | "SAME_MESSAGE";
  reason?: string; // a review reason code that must be present
};

const STEPS: Step[] = [
  { id: "ARV-31", sent: "2026-12-18 07:05", text: "[UJI] JETTY 1\nBBA\nTB UJI TB 31\nBG UJI BG 31\n18-12-2026\n07:00 Arrival at Jetty", expect: ["APPLIED"] },
  { id: "ARV-32", sent: "2026-12-18 08:00", text: "[UJI] JETTY 2\nBC\nTB UJI TB 32\nBG UJI BG 32\n18-12-2026\n07:55 Arrival at Jetty", expect: ["APPLIED"] },
  { id: "K05 belum sandar", sent: "2026-12-18 09:05", text: "[UJI] BG UJI BG 32\nBelum sandar 09:00, antre", expect: ["REVIEW"], reason: "KEYAKINAN_RENDAH" },
  { id: "K03 rencana sandar", sent: "2026-12-18 09:10", text: "[UJI] BG UJI BG 32\nRencana sandar 15:00", expect: ["REVIEW"], reason: "JENIS_KEJADIAN_TIDAK_DIKENAL" },
  { id: "K04 next alongside", sent: "2026-12-18 09:15", text: "[UJI] BG UJI BG 32\nNext alongside 15:00", expect: ["REVIEW"] },
  { id: "K01 ETA arrival", sent: "2026-12-18 09:20", text: "[UJI] JETTY 2 BC\nBG UJI BG 33\nETA arrival 18:00", expect: ["REVIEW"] },
  { id: "K02 perkiraan tiba", sent: "2026-12-18 09:25", text: "[UJI] JETTY 2 BC\nBG UJI BG 33\nPerkiraan tiba jam 18:00", expect: ["REVIEW"] },
  { id: "K13 anchorage", sent: "2026-12-18 09:30", text: "[UJI] JETTY 2 BC\nBG UJI BG 34\n18-12-2026\n05:00 Arrival at anchorage", expect: ["REVIEW"] },
  { id: "K14 muara", sent: "2026-12-18 09:35", text: "[UJI] JETTY 1 BBA\nBG UJI BG 35\n18-12-2026\n05:00 Tiba di muara", expect: ["REVIEW"] },
  { id: "K20 ARV tanpa jetty", sent: "2026-12-18 09:40", text: "[UJI] BBA\nBG UJI BG 36\n18-12-2026\n08:00 Arrival", expect: ["REVIEW"] },
  { id: "K07 BG31 look-alike", sent: "2026-12-18 09:45", text: "[UJI] JETTY 1 BBA\nBG UJI BG31\n18-12-2026\n09:40 Arrival", expect: ["REVIEW"] },
  { id: "K07 BG 031 look-alike", sent: "2026-12-18 09:50", text: "[UJI] JETTY 1 BBA\nBG UJI BG 031\n18-12-2026\n09:45 Arrival", expect: ["REVIEW"] },
  { id: "AS-31", sent: "2026-12-18 08:45", text: "[UJI]\n*JETTY 1*\n*BG UJI BG 31*\n*18-12-2026*\n08:30 Alongside", expect: ["APPLIED"] },
  { id: "K08 final draft angka", sent: "2026-12-18 10:05", text: "[UJI] BG UJI BG 31\nFinal Draft FWD 4.50 / MD 4.60", expect: ["REVIEW"], reason: "JAM_TIDAK_ADA" },
  { id: "STOP-31", sent: "2026-12-18 10:05", text: "[UJI] JETTY 1\nBG UJI BG 31\n18-12-2026\n10:00 Stop Loading Hujan", expect: ["APPLIED"] },
  { id: "K23 stop HUJAN huruf besar", sent: "2026-12-18 10:10", text: "[UJI] JETTY 1\nBG UJI BG 31\n18-12-2026\n10:00 Stop Loading HUJAN", expect: ["REVIEW"], reason: "KONFLIK_DENGAN_DATA_TERSIMPAN" },
  { id: "K21 continue tanpa gunung", sent: "2026-12-18 10:35", text: "[UJI] JETTY 1\nBG UJI BG 31\n18-12-2026\n10:30 Continue Loading", expect: ["REVIEW"], reason: "GUNUNG_TIDAK_ADA" },
  { id: "CONT-31 Gn 3", sent: "2026-12-18 10:45", text: "[UJI] JETTY 1\nBG UJI BG 31\n18-12-2026\n10:40 Continue Loading Gn 3", expect: ["APPLIED"] },
  { id: "K22 pesan duplikat", sent: "2026-12-18 10:45", text: "[UJI] JETTY 1\nBG UJI BG 31\n18-12-2026\n10:40 Continue Loading Gn 3", expect: "SAME_MESSAGE" },
  { id: "dikirim ulang dengan baris lain", sent: "2026-12-18 11:00", text: "[UJI] Ulang:\nJETTY 1\nBG UJI BG 31\n18-12-2026\n10:00 Stop Loading Hujan\n10:40 Continue Loading Gn 3", expect: ["DUPLICATE", "DUPLICATE"] },
  { id: "K09 jam 7.30 malam", sent: "2026-12-18 19:40", text: "[UJI] JETTY 2\nBG UJI BG 32\n18-12-2026\nAlongside jam 7.30 malam", expect: ["APPLIED"] },
  { id: "K24 jam tanpa pagi/malam", sent: "2026-12-18 20:00", text: "[UJI] JETTY 2\nBG UJI BG 32\n18-12-2026\nStop loading 8.10 hujan", expect: ["REVIEW"] },
  { id: "K06 ETA diproses terlambat", sent: "2026-12-18 20:00", text: "[UJI] BC\nJETTY 2\nBG UJI BG 33\nETA tiba 18-12-2026 18:00", expect: ["REVIEW"] },
  { id: "STOP-32 malam", sent: "2026-12-18 23:50", text: "[UJI] JETTY 2\nBG UJI BG 32\n18-12-2026\n23:45 Stop loading due to heavy rain", expect: ["APPLIED"] },
  { id: "CONT-32 lewat tengah malam", sent: "2026-12-19 00:20", text: "[UJI] JETTY 2\nBG UJI BG 32\n19-12-2026\n00:15 Continue loading gunung 2", expect: ["APPLIED"] },
  { id: "COMP + FINAL DRAFT 31", sent: "2026-12-18 12:30", text: "[UJI] JETTY 1\nBG UJI BG 31\n18-12-2026\n12:00 Completed Loading\n12:20 Final Draft FWD 4.50 / MD 4.60", expect: ["APPLIED", "APPLIED"] },
  { id: "K12 lepas sandar tanpa jetty", sent: "2026-12-18 13:05", text: "[UJI] BG UJI BG 31\n18-12-2026\n13:00 Lepas sandar", expect: ["REVIEW"] },
  { id: "CSOF-31 lepas sandar dari jetty", sent: "2026-12-18 13:15", text: "[UJI] BG UJI BG 31\n18-12-2026\n13:10 Lepas sandar dari Jetty 1", expect: ["APPLIED"] },
]; // prettier-ignore

const WITA = (wall: string) => new Date(`${wall.replace(" ", "T")}:00+08:00`).toISOString();

let passed = 0;
let failed = 0;
function ok(name: string, condition: boolean, detail = "") {
  if (condition) passed += 1;
  else failed += 1;
  console.log(
    `${condition ? "LULUS" : "GAGAL"} | ${name}${!condition && detail ? ` | ${detail}` : ""}`,
  );
}

const snapshotEvents = () =>
  psql(
    "select coalesce(md5(string_agg(id::text || event_type || occurred_at::text || coalesce(reason,'') || coalesce(gunung::text,''), ',' order by id)), '') from public.activity_events;",
  );

for (const step of STEPS) {
  const message: InboundMessage = {
    channel: "PASTE",
    text: step.text,
    sentAt: WITA(step.sent),
    sourceType: "GROUP",
    chatLabel: "UJI GRUP",
    senderLabel: "UJI OPERATOR",
    isTest: true,
    externalId: null,
  };
  const before = snapshotEvents();
  const result = await runIntake(store, rulesReader, message);
  const statuses = result.items.map((item) => item.status);
  if (step.expect === "SAME_MESSAGE") {
    ok(`${step.id}: dikenali sebagai pesan yang sama`, result.duplicate_message === true);
    ok(`${step.id}: kejadian tidak berubah`, snapshotEvents() === before);
    continue;
  }
  ok(
    `${step.id}: ${step.expect.join(",")}`,
    JSON.stringify(statuses) === JSON.stringify(step.expect),
    JSON.stringify(result.items),
  );
  if (step.reason) {
    const codes = result.items.flatMap((item) => (item.reasons ?? []).map((reason) => reason.code));
    ok(`${step.id}: alasan Review ${step.reason}`, codes.includes(step.reason), codes.join(","));
  }
  if (!statuses.includes("APPLIED")) {
    ok(`${step.id}: kejadian tersimpan tidak berubah`, snapshotEvents() === before);
  }
}

// Reprocessing every message again changes nothing.
const beforeReplay = snapshotEvents();
const countsBefore = psql(
  "select (select count(*) from public.activities) || '/' || (select count(*) from public.incoming_messages) || '/' || (select count(*) from public.review_tasks);",
);
for (const step of STEPS) {
  await runIntake(store, rulesReader, {
    channel: "PASTE",
    text: step.text,
    sentAt: WITA(step.sent),
    sourceType: "GROUP",
    chatLabel: "UJI GRUP",
    senderLabel: "UJI OPERATOR",
    isTest: true,
    externalId: null,
  });
}
ok("proses ulang semua pesan: kejadian tidak berubah", snapshotEvents() === beforeReplay);
ok(
  "proses ulang semua pesan: tidak ada aktivitas, pesan, atau Review baru",
  psql(
    "select (select count(*) from public.activities) || '/' || (select count(*) from public.incoming_messages) || '/' || (select count(*) from public.review_tasks);",
  ) === countsBefore,
);

// ---------- database state ----------
const check = (name: string, query: string) => {
  const value = psql(query);
  ok(name, value === "t", value);
};
check(
  "hanya dua aktivitas (UJI BG 31 dan UJI BG 32); tidak ada dari ETA, rencana, anchorage, muara, tanpa jetty, atau nama mirip",
  "select string_agg(bg_name, ',' order by bg_name) = 'UJI BG 31,UJI BG 32' from public.activities;",
);
check(
  "nomor sandar hanya untuk A/S yang benar: BBA-12-28 dan BC-12-04",
  "select string_agg(bg_name || '=' || berthing_code, ',' order by bg_name) = 'UJI BG 31=BBA-12-28,UJI BG 32=BC-12-04' from public.activities;",
);
check(
  "urutan sandar terpakai tepat satu per perusahaan",
  "select (select max(last_number) from public.berthing_sequences s join public.buyers b on b.id = s.buyer_id where b.code = 'BBA' and s.year = 2026 and s.month = 12) = 28 and (select max(last_number) from public.berthing_sequences s join public.buyers b on b.id = s.buyer_id where b.code = 'BC' and s.year = 2026 and s.month = 12) = 4;",
);
check(
  "tidak ada kejadian ganda",
  "select not exists (select 1 from public.activity_events group by activity_id, event_type, occurred_at having count(*) > 1);",
);
check(
  "satu Stop Loading 10:00 untuk UJI BG 31 (beda huruf besar tidak menggandakan)",
  "select count(*) = 1 from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_name = 'UJI BG 31' and e.event_type = 'STOP_LOADING';",
);
check(
  "HCI & IDS = A/S + 5 menit dan COMM = A/S + 10 menit (dibuat sistem)",
  "select bool_and(case e.event_type when 'HCI_IDS' then e.occurred_at = s.occurred_at + interval '5 minutes' when 'COMM' then e.occurred_at = s.occurred_at + interval '10 minutes' end) from public.activity_events e join public.activity_events s on s.activity_id = e.activity_id and s.event_type = 'AS' where e.event_type in ('HCI_IDS','COMM');",
);
check(
  "A/S UJI BG 32 tercatat 19:30 WITA (jam 7.30 malam)",
  "select to_char(e.occurred_at at time zone 'Asia/Makassar', 'DD-MM-YYYY HH24:MI') = '18-12-2026 19:30' from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_name = 'UJI BG 32' and e.event_type = 'AS';",
);
check(
  "Final Draft tercatat 12:20, bukan 04:50 dari angka draft",
  "select string_agg(to_char(e.occurred_at at time zone 'Asia/Makassar', 'HH24:MI'), ',') = '12:20' from public.activity_events e where e.event_type = 'FINAL_DRAFT';",
);
check(
  "setiap kejadian dari pesan punya pesan sumber dan kutipan yang ada di pesan itu",
  "select bool_and(e.message_id is not null and position(e.source_text in m.raw_text) > 0) from public.activity_events e left join public.incoming_messages m on m.id = e.message_id where e.source = 'AI';",
);
check(
  "setiap aktivitas punya pesan sumber ARV",
  "select bool_and(exists (select 1 from public.activity_events e where e.activity_id = a.id and e.event_type = 'ARV' and e.message_id is not null)) from public.activities a;",
);
check(
  `semua pesan tersimpan (${new Set(STEPS.map((step) => step.text)).size} pesan berbeda)`,
  `select count(*) = ${new Set(STEPS.map((step) => step.text)).size} from public.incoming_messages;`,
);
check(
  "setiap Review menyimpan pesan, alasan, dan usulan isinya",
  "select bool_and(message_id is not null and jsonb_array_length(reasons) > 0 and proposed_item ? 'evidence') from public.review_tasks;",
);
check(
  "tidak ada Gunung yang tidak tertulis di pesannya",
  "select bool_and(position(e.gunung::text in m.raw_text) > 0) from public.activity_events e join public.incoming_messages m on m.id = e.message_id where e.gunung is not null;",
);

// ---------- Daily Activity Report from the stored events ----------
const events = JSON.parse(
  psql(
    "select coalesce(json_agg(json_build_object('id', e.id, 'activity_id', e.activity_id, 'event_type', e.event_type, 'occurred_at', e.occurred_at, 'source', e.source, 'reason', e.reason, 'gunung', e.gunung, 'source_text', e.source_text) order by e.occurred_at), '[]') from public.activity_events e join public.activities a on a.id = e.activity_id where a.bg_name = 'UJI BG 32';",
  ),
) as ActivityEvent[];
const report = buildDailyReport({
  companyName: "PT. BERAU COAL",
  berthingCode: "BC-12-04",
  jettyNumber: 2,
  cob: null,
  reportDate: events[0]?.occurred_at ?? WITA("2026-12-18 00:00"),
  shift: null,
  tbName: "UJI TB 32",
  bgName: "UJI BG 32",
  events,
  remarks: [],
  temperatures: [],
  draft: null,
  masterJettyName: null,
});
console.log(
  "\n----- Daily Activity UJI BG 32 (dari kejadian tersimpan) -----\n" + report + "\n-----",
);
const remarkTimes = [...report.matchAll(/^(\d{2}:\d{2}) /gm)].map((m) => m[1] ?? "");
ok(
  "laporan: ARV 07:55 dan A/S 19:30",
  /ARV : 07:55 \/ 18-12-2026/.test(report) && /A\/S : 19:30 \/ 18-12-2026/.test(report),
);
ok(
  "laporan: Remark kronologis lewat tengah malam",
  JSON.stringify(remarkTimes) === JSON.stringify(["19:35", "23:45", "00:15"]),
  remarkTimes.join(","),
);
ok(
  "laporan: alasan Stop sesuai kalimat sumber",
  report.includes("23:45 Stop Loading due to heavy rain"),
);
ok(
  "laporan: Continue dengan Gunung dari pesan",
  report.includes("00:15 Continue Loading Gunung ke 2"),
);
ok(
  "laporan: tidak ada jam dari pesan rencana (15:00) atau Review (08:10)",
  !/15:00|08:10/.test(report),
);

console.log(`\n${passed}|${failed}|${passed + failed}`);
if (failed > 0) process.exit(1);
