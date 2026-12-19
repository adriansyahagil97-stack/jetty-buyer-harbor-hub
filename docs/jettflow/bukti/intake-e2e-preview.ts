/* eslint-disable @typescript-eslint/no-explicit-any */
// End-to-end proof on the PREVIEW database (zlwlfngsjnwqhcwslggn). TEST DATA ONLY ([UJI], UJI BG 02).
// Runs the app's own runIntake + rules reader; every database call executes as the owner's preview
// account (role authenticated + JWT sub), so the same permission rules apply as in the browser.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runIntake, type IntakeStore } from "../../../src/lib/intake/pipeline";
import { rulesReader } from "../../../src/lib/intake/rules-reader";
import { SAMPLE_MESSAGES } from "../../../src/lib/intake/sample-messages";
import { buildDailyReport } from "../../../src/lib/daily-report";

// Usage (from the repository root): OWNER_UID=<preview admin user id> bun run docs/jettflow/bukti/intake-e2e-preview.ts
// The Supabase Management API key is added to the request by the session's network proxy; it is
// never stored in this file. Set REPORT_ONLY=1 to skip sending messages and only print the results.
const OWNER = process.env["OWNER_UID"] ?? "";
if (!/^[0-9a-f-]{36}$/.test(OWNER))
  throw new Error("Set OWNER_UID to the preview admin's user id.");
const WORK = mkdtempSync(join(tmpdir(), "jf-e2e-"));
const PROJECT = "zlwlfngsjnwqhcwslggn";

function sql(query: string, asOwner = true): any[] {
  const body = asOwner
    ? `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${OWNER}","role":"authenticated"}', true); ${query}`
    : query;
  writeFileSync(`${WORK}/q.json`, JSON.stringify({ query: body }));
  const out = spawnSync("curl", [
    "-sS",
    "--max-time",
    "120",
    "-X",
    "POST",
    `https://api.supabase.com/v1/projects/${PROJECT}/database/query`,
    "-H",
    "Content-Type: application/json",
    "--data-binary",
    `@${WORK}/q.json`,
  ]);
  const text = out.stdout.toString();
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error(text);
  return parsed;
}
const lit = (value: string | null) => (value === null ? "null" : `$jfq$${value}$jfq$`);

const store: IntakeStore = {
  async submit(m) {
    const [row] = sql(
      `select public.submit_incoming_message(p_raw_text => ${lit(m.text)}, p_channel => ${lit(m.channel)}, p_source_type => ${lit(m.sourceType)}, p_sent_at => ${lit(m.sentAt)}::timestamptz, p_chat_label => ${lit(m.chatLabel)}, p_sender_label => ${lit(m.senderLabel)}, p_is_test => ${m.isTest}, p_external_id => ${lit(m.externalId)}) as r`,
    );
    return row.r;
  },
  async apply(id, reader, items) {
    const [row] = sql(
      `select public.apply_message_extraction(${lit(id)}::uuid, ${lit(reader)}, ${lit(JSON.stringify(items))}::jsonb) as r`,
    );
    return row.r;
  },
  async markFailed(id, error) {
    sql(
      `update public.incoming_messages set processing_status = 'FAILED', processing_error = ${lit(error)} where id = ${lit(id)}::uuid`,
    );
  },
};

const SENT: Record<string, string> = {
  arrival: "2026-12-19T08:05:00+08:00",
  alongside: "2026-12-19T08:35:00+08:00",
  "alongside-again": "2026-12-19T08:41:00+08:00",
  "stop-continue": "2026-12-19T10:55:00+08:00",
  "no-barge": "2026-12-19T11:35:00+08:00",
  conflict: "2026-12-19T12:00:00+08:00",
  finish: "2026-12-19T14:35:00+08:00",
};
const wita = (iso: string | null | undefined) =>
  iso
    ? new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ")
    : "-";

const messages = SAMPLE_MESSAGES.map((s) => ({
  key: s.key,
  text: s.text.replaceAll("UJI BG 01", "UJI BG 02").replaceAll("UJI TB 01", "UJI TB 02"),
}));
// The same message pasted twice (identical text and send time) must not be read or recorded again.
messages.splice(2, 0, { key: "alongside", text: messages[1]!.text });

if (!process.env["REPORT_ONLY"]) {
  console.log("=== 1. PESAN MASUK -> HASIL (runIntake + rules-v1, database Preview) ===");
  for (const m of messages) {
    const outcome = await runIntake(store, rulesReader, {
      channel: "PASTE",
      text: m.text,
      sentAt: new Date(SENT[m.key]!).toISOString(),
      sourceType: "GROUP",
      chatLabel: "UJI GRUP BUKTI",
      senderLabel: null,
      isTest: true,
      externalId: null,
    });
    console.log(`\n[${m.key}] ${JSON.stringify(m.text.split("\n").slice(-2).join(" | "))}`);
    console.log(
      `  pesan ${outcome.message_id.slice(0, 8)}  duplikat-pesan=${outcome.duplicate_message}  status=${outcome.status}`,
    );
    for (const item of outcome.items)
      console.log(
        `  - ${item.status.padEnd(9)} ${String(item.event_type ?? "?").padEnd(16)} ${wita(item.occurred_at)}${item.reasons?.length ? "  alasan: " + item.reasons.map((r) => r.code + (r.detail ? `(${r.detail})` : "")).join(", ") : ""}`,
      );
  }
}
console.log("\n=== 2. ISI DATABASE SETELAHNYA ===");
const [act] = sql(
  `select a.id, a.bg_name, a.tb_name, a.status, a.berthing_code, a.reference_code, b.name buyer, j.number jetty
   from public.activities a join public.buyers b on b.id = a.buyer_id left join public.jetties j on j.id = a.current_jetty_id
   where a.bg_norm = public.norm_name('UJI BG 02') order by a.created_at desc limit 1`,
);
console.log("Aktivitas:", act);
const events = sql(
  `select e.id, e.activity_id, e.event_type, e.occurred_at, e.source, e.reason, e.gunung, e.source_text, left(m.raw_text, 20) as message_start
   from public.activity_events e left join public.incoming_messages m on m.id = e.message_id
   where e.activity_id = '${act.id}' order by e.occurred_at, e.event_type`,
);
console.log("\nEvent tersimpan (sumber AI = dari pesan, AUTO = dihitung aturan dari A/S):");
for (const e of events)
  console.log(
    `  ${wita(e.occurred_at)}  ${e.event_type.padEnd(16)} ${e.source.padEnd(6)} ${e.reason ?? ""}${e.gunung ? "Gunung " + e.gunung : ""}  bukti: ${JSON.stringify(e.source_text)}`,
  );
console.log(
  "\nPesan & bacaan:",
  sql(`select count(*) filter (where chat_label = 'UJI GRUP BUKTI') pesan, count(*) filter (where chat_label = 'UJI GRUP BUKTI' and is_test) pesan_uji,
         (select count(*) from public.ai_extractions x join public.incoming_messages m2 on m2.id = x.message_id where m2.chat_label = 'UJI GRUP BUKTI') hasil_baca_tersimpan,
         (select count(*) from public.activity_message_links l where l.activity_id = '${act.id}') pesan_terhubung_ke_aktivitas
       from public.incoming_messages`)[0],
);
console.log("\nReview Queue (dari pesan uji ini):");
for (const r of sql(
  `select r.status, r.reasons, r.proposed_item->>'event_type' t, r.proposed_item->>'evidence' ev, cardinality(r.candidate_activity_ids) kandidat
   from public.review_tasks r join public.incoming_messages m on m.id = r.message_id where m.chat_label = 'UJI GRUP BUKTI' order by r.created_at`,
))
  console.log(
    `  ${r.status} ${r.t}  "${r.ev}"  kandidat=${r.kandidat}  ${JSON.stringify(r.reasons)}`,
  );

console.log("\nPesan asli tidak bisa diubah:");
try {
  sql(
    `update public.incoming_messages set raw_text = 'diubah' where chat_label = 'UJI GRUP BUKTI'`,
    false,
  );
  console.log("  !! update berhasil (TIDAK diharapkan)");
} catch (error) {
  console.log("  ditolak:", String((error as Error).message).slice(0, 160));
}

console.log("\n=== 3. DAILY ACTIVITY REPORT (dibentuk dari event yang tersimpan) ===");
const remarks = sql(
  `select occurred_at, line_text, line_order from public.activity_remarks where activity_id = '${act.id}'`,
  false,
);
const temps = sql(
  `select label, value_raw from public.activity_temperatures where activity_id = '${act.id}'`,
  false,
);
console.log(
  buildDailyReport({
    companyName: act.buyer,
    berthingCode: act.berthing_code,
    jettyNumber: act.jetty,
    cob: null,
    reportDate: "2026-12-19T04:00:00.000Z",
    shift: null,
    tbName: act.tb_name,
    bgName: act.bg_name,
    events,
    remarks,
    temperatures: temps,
    draft: null,
    masterJettyName: null,
  }),
);
