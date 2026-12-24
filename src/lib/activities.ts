import { addMinutes, formatWitaDateTime, formatWitaTime, parseWitaInput } from "@/lib/wita";

// ---------- event types ----------
export type EventType =
  | "ARV"
  | "AS"
  | "HCI_IDS"
  | "COMM"
  | "STOP_LOADING"
  | "CONTINUE_LOADING"
  | "COMP"
  | "FINAL_DRAFT"
  | "CSOF"
  | "CAST_OFF";

export const EVENT_LABELS: Record<EventType, string> = {
  ARV: "Arrival at Jetty (ARV)",
  AS: "Alongside (A/S)",
  HCI_IDS: "HCI & IDS",
  COMM: "Commenced Loading (COMM)",
  STOP_LOADING: "Stop Loading",
  CONTINUE_LOADING: "Continue Loading",
  COMP: "Completed Loading (COMP)",
  FINAL_DRAFT: "Final Draft",
  CSOF: "CSOF / Cast Off",
  CAST_OFF: "CSOF / Cast Off",
};

// ARV is created with the activity; CAST_OFF is the same event as CSOF and is never offered.
export const ADDABLE_EVENT_TYPES: readonly EventType[] = [
  "AS",
  "HCI_IDS",
  "COMM",
  "STOP_LOADING",
  "CONTINUE_LOADING",
  "COMP",
  "FINAL_DRAFT",
  "CSOF",
];
// Types that can occur once per activity (the database refuses a second one).
export const SINGLE_EVENT_TYPES: readonly EventType[] = [
  "AS",
  "HCI_IDS",
  "COMM",
  "COMP",
  "FINAL_DRAFT",
  "CSOF",
];

export type EventSource = "AI" | "MANUAL" | "AUTO";

export type ActivityEvent = {
  id: string;
  activity_id: string;
  event_type: EventType;
  occurred_at: string;
  source: EventSource;
  reason: string | null;
  gunung: number | null;
  source_text: string | null;
  // Time as reported or typed, before the 5-minute rounding (migration 0013); null for AUTO and older rows.
  source_occurred_at?: string | null;
};

export type ActivityStatus = "ACTIVE" | "COMPLETED" | "CANCELLED";
export const STATUS_LABELS: Record<ActivityStatus, string> = {
  ACTIVE: "Aktif",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
};

// CSOF and Cast Off are one operational event.
export function normalizeEventType(type: EventType): EventType {
  return type === "CAST_OFF" ? "CSOF" : type;
}

export function sortEvents<T extends { occurred_at: string; event_type: EventType }>(
  events: readonly T[],
): T[] {
  return [...events].sort(
    (a, b) =>
      new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime() ||
      a.event_type.localeCompare(b.event_type),
  );
}

export function findEvent<T extends { event_type: EventType }>(
  events: readonly T[],
  type: EventType,
): T | undefined {
  const wanted = normalizeEventType(type);
  return events.find((event) => normalizeEventType(event.event_type) === wanted);
}

// ---------- automatic times ----------
// HCI & IDS = A/S + 5 minutes; Commenced Loading = A/S + 10 minutes.
export const HCI_IDS_OFFSET_MINUTES = 5;
export const COMM_OFFSET_MINUTES = 10;

export function autoTimes(alongsideAt: string): { hciIds: string; comm: string } {
  return {
    hciIds: addMinutes(alongsideAt, HCI_IDS_OFFSET_MINUTES),
    comm: addMinutes(alongsideAt, COMM_OFFSET_MINUTES),
  };
}

// ---------- berthing code ----------
// BBA-12-27: company code, month (2 digits), sequence (at least 2 digits). Allocated by the database.
export function formatBerthingCode(companyCode: string, month: number, sequence: number): string {
  return `${companyCode}-${String(month).padStart(2, "0")}-${String(sequence).padStart(2, "0")}`;
}

export function parseBerthingCode(
  code: string,
): { company: string; month: number; sequence: number } | null {
  const match = /^\s*([A-Za-z]+)\s*-\s*(\d{1,2})\s*-\s*(\d+)\s*$/.exec(code);
  if (!match) return null;
  return {
    company: (match[1] ?? "").toUpperCase(),
    month: Number(match[2]),
    sequence: Number(match[3]),
  };
}

// ---------- stop / continue loading ----------
export type LoadingPause = {
  stopId: string;
  stopAt: string;
  reason: string;
  resumeId: string | null;
  resumeAt: string | null;
  gunung: number | null;
  downtimeMinutes: number | null;
  status: "ONGOING" | "RESOLVED";
};

// Pairs each Stop Loading with the next Continue Loading. Repeated pairs are normal.
export function deriveLoadingPauses(events: readonly ActivityEvent[]): LoadingPause[] {
  const pauses: LoadingPause[] = [];
  let open: LoadingPause | null = null;
  for (const event of sortEvents(events)) {
    if (event.event_type === "STOP_LOADING") {
      if (open) continue; // a second Stop while one is ongoing does not start another pause
      open = {
        stopId: event.id,
        stopAt: event.occurred_at,
        reason: event.reason ?? "",
        resumeId: null,
        resumeAt: null,
        gunung: null,
        downtimeMinutes: null,
        status: "ONGOING",
      };
      pauses.push(open);
    } else if (event.event_type === "CONTINUE_LOADING" && open) {
      open.resumeId = event.id;
      open.resumeAt = event.occurred_at;
      open.gunung = event.gunung;
      open.downtimeMinutes = Math.round(
        (new Date(event.occurred_at).getTime() - new Date(open.stopAt).getTime()) / 60_000,
      );
      open.status = "RESOLVED";
      open = null;
    }
  }
  return pauses;
}

// The Gunung of the latest Continue Loading that recorded one. JETTYFLOW only records it.
export function currentGunung(events: readonly ActivityEvent[]): number | null {
  const resumed = sortEvents(events).filter(
    (event) => event.event_type === "CONTINUE_LOADING" && event.gunung !== null,
  );
  return resumed.at(-1)?.gunung ?? null;
}

export function isLoadingStopped(events: readonly ActivityEvent[]): boolean {
  return deriveLoadingPauses(events).some((pause) => pause.status === "ONGOING");
}

export function formatDowntime(minutes: number): string {
  if (minutes < 60) return `${minutes} menit`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} jam` : `${hours} jam ${rest} menit`;
}

// ---------- event form ----------
export type EventFormInput = {
  type: EventType;
  occurredAt: string; // datetime-local text, Berau time
  reason: string;
  gunung: string;
  sourceText: string;
};
export type EventFormErrors = Partial<Record<"type" | "occurredAt" | "reason" | "gunung", string>>;
export type EventFormValues = {
  type: EventType;
  occurredAt: string; // UTC ISO
  reason: string | null;
  gunung: number | null;
  sourceText: string | null;
};

export function parseEventForm(
  input: EventFormInput,
): { ok: true; values: EventFormValues } | { ok: false; errors: EventFormErrors } {
  const errors: EventFormErrors = {};
  const type = normalizeEventType(input.type);
  const occurredAt = parseWitaInput(input.occurredAt);
  const reason = input.reason.trim().replace(/\s+/g, " ");
  let gunung: number | null = null;

  if (!ADDABLE_EVENT_TYPES.includes(type) && type !== "ARV")
    errors.type = "Jenis event tidak dikenal.";
  if (!occurredAt) errors.occurredAt = "Waktu wajib diisi dengan tanggal dan jam yang benar.";
  if (type === "STOP_LOADING") {
    if (reason === "") errors.reason = "Alasan berhenti wajib diisi.";
    else if (reason.length > 200) errors.reason = "Alasan maksimal 200 karakter.";
  }
  if (type === "CONTINUE_LOADING") {
    const raw = input.gunung.trim();
    if (raw === "") errors.gunung = "Nomor Gunung wajib diisi saat loading dilanjutkan.";
    else if (!/^\d{1,2}$/.test(raw) || Number(raw) < 1)
      errors.gunung = "Nomor Gunung harus angka 1–99.";
    else gunung = Number(raw);
  }
  if (Object.keys(errors).length > 0 || !occurredAt) return { ok: false, errors };
  return {
    ok: true,
    values: {
      type,
      occurredAt,
      reason: type === "STOP_LOADING" ? reason : null,
      gunung,
      sourceText: input.sourceText.trim() === "" ? null : input.sourceText.trim(),
    },
  };
}

// Warnings never block saving: operations record what happened in the field.
export function eventWarnings(
  events: readonly ActivityEvent[],
  candidate: { type: EventType; occurredAt: string; ignoreId?: string },
): string[] {
  const others = events.filter((event) => event.id !== candidate.ignoreId);
  const warnings: string[] = [];
  const at = new Date(candidate.occurredAt).getTime();
  const arrival = findEvent(others, "ARV");
  if (arrival && at < new Date(arrival.occurred_at).getTime() && candidate.type !== "ARV")
    warnings.push("Waktu ini lebih awal dari waktu ARV.");
  if (at > Date.now() + 60 * 60_000) warnings.push("Waktu ini lebih dari 1 jam di masa depan.");
  const pauses = deriveLoadingPauses(others);
  const ongoing = pauses.some((pause) => pause.status === "ONGOING");
  if (candidate.type === "STOP_LOADING" && ongoing)
    warnings.push("Masih ada Stop Loading yang belum dilanjutkan.");
  if (candidate.type === "CONTINUE_LOADING" && !ongoing)
    warnings.push("Tidak ada Stop Loading yang sedang berjalan.");
  const alongside = findEvent(others, "AS");
  if (
    candidate.type !== "AS" &&
    candidate.type !== "ARV" &&
    candidate.type !== "HCI_IDS" &&
    !alongside
  )
    warnings.push("A/S belum dicatat.");
  return warnings;
}

// ---------- time rule (migration 0013, owner decision 24-12-2026) ----------
// Berau time (WITA). A/S is rounded UP to a multiple of 5 minutes (21:54 -> 21:55, 21:56 -> 22:00); every other
// event to the NEAREST multiple of 5 minutes (21:52 -> 21:50, 21:53 -> 21:55). Seconds are dropped first.
// WITA is UTC+8, so the 5-minute steps are the same in UTC. The database applies the same rule
// (_jf_round_time) and keeps the typed or reported time; this copy only shows the user what will be recorded.
export const TIME_STEP_MINUTES = 5;
export function roundEventTime(type: EventType | string, iso: string): string {
  const minutes = Math.floor(Date.parse(iso) / 60_000);
  const step =
    normalizeEventType(type as EventType) === "AS"
      ? Math.ceil(minutes / TIME_STEP_MINUTES) * TIME_STEP_MINUTES
      : Math.floor((minutes + 2) / TIME_STEP_MINUTES) * TIME_STEP_MINUTES;
  return new Date(step * 60_000).toISOString();
}

// "Dicatat sebagai 21:55 ..." when the typed time is not on a 5-minute step; null otherwise.
export function roundingNote(type: EventType, iso: string): string | null {
  const rounded = roundEventTime(type, iso);
  if (Date.parse(rounded) === Math.floor(Date.parse(iso) / 60_000) * 60_000) return null;
  return type === "AS"
    ? `Dicatat sebagai ${formatWitaDateTime(rounded)}: A/S selalu dibulatkan naik ke kelipatan 5 menit.`
    : `Dicatat sebagai ${formatWitaDateTime(rounded)}: dibulatkan ke kelipatan 5 menit terdekat.`;
}

// Saves the database refuses (migration 0013, rules BR-T-11 and BR-T-12). The same simulation as the database:
// the time is rounded, a corrected A/S recalculates HCI & IDS / COMM that are still AUTO, and the resulting
// order A/S -> HCI & IDS -> COMM must be valid. Shown before saving; the database still checks every save.
const SOURCE_WORDS: Record<EventSource, string> = {
  AI: "dari pesan",
  MANUAL: "manual",
  AUTO: "otomatis",
};
type Slot = { at: number; source: EventSource };
export function eventBlockers(
  events: readonly ActivityEvent[],
  candidate: { type: EventType; occurredAt: string; ignoreId?: string },
): string[] {
  const current = candidate.ignoreId
    ? events.find((event) => event.id === candidate.ignoreId)
    : undefined;
  const unchanged = current && Date.parse(current.occurred_at) === Date.parse(candidate.occurredAt);
  const at = unchanged
    ? Date.parse(candidate.occurredAt)
    : Date.parse(roundEventTime(candidate.type, candidate.occurredAt));
  const slot = (type: EventType): Slot | undefined => {
    const found = findEvent(events, type);
    return found ? { at: Date.parse(found.occurred_at), source: found.source } : undefined;
  };
  let alongside = slot("AS");
  let hciIds = slot("HCI_IDS");
  let comm = slot("COMM");
  const moved = current ? at !== Date.parse(current.occurred_at) : true;
  const self: Slot = {
    at,
    source: current ? (current.source === "AUTO" && moved ? "MANUAL" : current.source) : "MANUAL",
  };
  if (candidate.type === "AS") {
    alongside = self;
    if (!current && !hciIds) hciIds = { at: at + HCI_IDS_OFFSET_MINUTES * 60_000, source: "AUTO" };
    if (!current && !comm) comm = { at: at + COMM_OFFSET_MINUTES * 60_000, source: "AUTO" };
    if (current && moved) {
      if (hciIds?.source === "AUTO")
        hciIds = { at: at + HCI_IDS_OFFSET_MINUTES * 60_000, source: "AUTO" };
      if (comm?.source === "AUTO") comm = { at: at + COMM_OFFSET_MINUTES * 60_000, source: "AUTO" };
    }
  }
  if (candidate.type === "HCI_IDS") hciIds = self;
  if (candidate.type === "COMM") comm = self;
  if (!hciIds) return [];

  const word = (s: Slot, label: string) =>
    `${label} ${formatWitaTime(new Date(s.at).toISOString())} (${SOURCE_WORDS[s.source]})`;
  const problems: string[] = [];
  if (!alongside) problems.push("HCI & IDS hanya dapat dicatat sesudah A/S. Catat A/S lebih dulu.");
  else if (hciIds.at <= alongside.at)
    problems.push(
      `${word(hciIds, "HCI & IDS")} harus sesudah A/S (${formatWitaTime(new Date(alongside.at).toISOString())}). Urutannya A/S → HCI & IDS → COMM.`,
    );
  if (comm && comm.at <= hciIds.at)
    problems.push(`${word(hciIds, "HCI & IDS")} harus sebelum ${word(comm, "Commenced Loading")}.`);
  if (problems.length === 0) return [];
  if (candidate.type === "AS" && current)
    return [
      `Koreksi A/S tidak dapat disimpan: urutannya menjadi salah. ${problems.join(" ")} Periksa jam A/S, atau ubah kejadian manual/dari pesan itu lebih dulu.`,
    ];
  if (candidate.type === "AS")
    return [`A/S ini membuat urutan salah: ${problems.join(" ")} Periksa waktu COMM lebih dulu.`];
  return problems;
}

// When A/S is corrected: the HCI & IDS / COMM that are still AUTO and their new times (rounded A/S + 5 / + 10).
// Manual or message-reported ones are not moved and are not listed.
export function asCorrectionPreview(
  events: readonly ActivityEvent[],
  alongsideId: string,
  newAlongsideAt: string,
): { type: EventType; at: string }[] {
  const current = events.find((event) => event.id === alongsideId);
  if (!current || current.event_type !== "AS") return [];
  if (Date.parse(current.occurred_at) === Date.parse(newAlongsideAt)) return [];
  const rounded = roundEventTime("AS", newAlongsideAt);
  if (Date.parse(current.occurred_at) === Date.parse(rounded)) return [];
  const next = autoTimes(rounded);
  return events
    .filter(
      (event) =>
        event.source === "AUTO" && (event.event_type === "HCI_IDS" || event.event_type === "COMM"),
    )
    .map((event) => ({
      type: event.event_type,
      at: event.event_type === "HCI_IDS" ? next.hciIds : next.comm,
    }));
}

// ---------- creation form ----------
export type ActivityFormInput = {
  buyerId: string;
  jettyId: string;
  bgName: string;
  tbName: string;
  arrivalAt: string; // datetime-local text, Berau time
};
export type ActivityFormErrors = Partial<Record<keyof ActivityFormInput, string>>;
export type ActivityFormValues = {
  buyerId: string;
  jettyId: string;
  bgName: string;
  tbName: string | null;
  arrivalAt: string; // UTC ISO
};

export function parseActivityForm(
  input: ActivityFormInput,
): { ok: true; values: ActivityFormValues } | { ok: false; errors: ActivityFormErrors } {
  const errors: ActivityFormErrors = {};
  const bgName = input.bgName.trim().replace(/\s+/g, " ");
  const tbName = input.tbName.trim().replace(/\s+/g, " ");
  const arrivalAt = parseWitaInput(input.arrivalAt);

  if (input.buyerId === "") errors.buyerId = "Perusahaan wajib dipilih.";
  if (input.jettyId === "") errors.jettyId = "Jetty wajib dipilih.";
  if (bgName === "") errors.bgName = "Nama BG wajib diisi.";
  else if (bgName.length > 120) errors.bgName = "Nama BG maksimal 120 karakter.";
  if (tbName.length > 120) errors.tbName = "Nama TB maksimal 120 karakter.";
  if (!arrivalAt)
    errors.arrivalAt = "Waktu kedatangan wajib diisi dengan tanggal dan jam yang benar.";
  if (Object.keys(errors).length > 0 || !arrivalAt) return { ok: false, errors };
  return {
    ok: true,
    values: {
      buyerId: input.buyerId,
      jettyId: input.jettyId,
      bgName,
      tbName: tbName === "" ? null : tbName,
      arrivalAt,
    },
  };
}

// ---------- database error codes -> Indonesian ----------
const ERROR_MESSAGES: [string, string][] = [
  ["CORRECTION_REASON_REQUIRED", "Alasan koreksi wajib diisi."],
  ["REASON_REQUIRED", "Alasan berhenti wajib diisi."],
  ["GUNUNG_REQUIRED", "Nomor Gunung wajib diisi saat loading dilanjutkan (1–99)."],
  ["ACTIVE_ACTIVITY_EXISTS", "Tongkang (BG) ini sudah memiliki aktivitas yang masih aktif."],
  [
    "ACTIVITY_CLOSED",
    "Aktivitas sudah ditutup. Hanya Administrator atau Coordinator yang dapat mengubahnya.",
  ],
  ["ACTIVITY_NOT_FOUND", "Aktivitas tidak ditemukan."],
  ["EVENT_NOT_FOUND", "Event tidak ditemukan."],
  ["EVENT_EXISTS", "Event ini sudah tercatat. Ubah event yang ada."],
  // Migration 0013 (rules BR-T-11 and BR-T-12).
  [
    "HCI_IDS_SEBELUM_AS",
    "Ditolak: HCI & IDS hanya dapat dicatat sesudah A/S. Urutannya A/S → HCI & IDS → COMM. Tidak ada data yang berubah.",
  ],
  [
    "HCI_IDS_SESUDAH_COMM",
    "Ditolak: HCI & IDS harus sebelum Commenced Loading (COMM). Tidak ada data yang berubah.",
  ],
  [
    "AS_KOREKSI_KONFLIK",
    "Koreksi A/S ditolak: urutan A/S → HCI & IDS → COMM menjadi salah. HCI & IDS atau COMM yang dicatat manual atau dari pesan tidak digeser. Periksa jam A/S, atau ubah kejadian itu lebih dulu. Tidak ada data yang berubah.",
  ],
  [
    "AUTO_TIDAK_SESUAI_AS",
    "Ditolak: waktu HCI & IDS / COMM otomatis harus mengikuti A/S. Tidak ada data yang berubah.",
  ],
  ["EVENT_PROTECTED", "Event ARV dan A/S tidak dapat dihapus."],
  ["EVENT_TYPE_INVALID", "Jenis event tidak dikenal."],
  ["USE_CORRECTION", "Waktu ARV diubah lewat Koreksi BG / ARV."],
  ["TIME_REQUIRED", "Waktu wajib diisi."],
  ["BG_REQUIRED", "Nama BG wajib diisi."],
  ["ARRIVAL_REQUIRED", "Waktu kedatangan wajib diisi."],
  ["BUYER_INVALID", "Perusahaan tidak valid atau tidak aktif."],
  ["JETTY_INVALID", "Jetty tidak valid."],
  [
    "STATUS_TRANSITION_INVALID",
    "Aktivitas yang sudah ditutup harus dibuka kembali oleh Administrator lebih dulu.",
  ],
  ["STATUS_UNCHANGED", "Status aktivitas sudah demikian."],
  ["NOTHING_TO_CORRECT", "Tidak ada perubahan yang dikoreksi."],
  ["FORBIDDEN", "Anda tidak memiliki izin untuk tindakan ini."],
  ["duplicate key", "Data yang sama sudah ada (jenis dan waktu event yang sama)."],
  ["row-level security", "Anda tidak memiliki izin untuk tindakan ini."],
  ["permission denied", "Anda tidak memiliki izin untuk tindakan ini."],
];

export function activityErrorMessage(message: string): string {
  for (const [needle, text] of ERROR_MESSAGES) if (message.includes(needle)) return text;
  if (message.toLowerCase().includes("fetch"))
    return "Tidak dapat terhubung. Periksa koneksi internet Anda.";
  return "Terjadi kesalahan. Silakan coba lagi.";
}

// ---------- display ----------
export type EventLike = {
  event_type: EventType;
  occurred_at: string;
  reason?: string | null;
  gunung?: number | null;
};

// One readable line for an event: "Continue Loading · Gunung ke 2".
export function describeEvent(event: EventLike): string {
  const label = EVENT_LABELS[event.event_type];
  if (event.event_type === "STOP_LOADING" && event.reason) return `${label} · ${event.reason}`;
  if (event.event_type === "CONTINUE_LOADING" && event.gunung)
    return `${label} · Gunung ke ${event.gunung}`;
  return label;
}

export function lastEventText(events: readonly (EventLike & { id: string })[]): string {
  const last = sortEvents(events).at(-1);
  return last ? `${describeEvent(last)} · ${formatWitaDateTime(last.occurred_at)}` : "—";
}
