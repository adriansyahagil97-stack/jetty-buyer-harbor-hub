import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/data-states";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  eventTypeLabel,
  firstLine,
  isNonOperational,
  MESSAGE_STATUS_LABELS,
  NON_OPERATIONAL_LABEL,
  OUTCOME_LABELS,
  resultSummary,
} from "@/lib/intake/display";
import { recentMessagesQuery, submitMessage } from "@/lib/intake/intake-api";
import type { IntakeOutcome } from "@/lib/intake/pipeline";
import { SAMPLE_MESSAGES } from "@/lib/intake/sample-messages";
import { shareFacts, takePendingShare, type ShareFacts } from "@/lib/intake/share";
import {
  MAX_MESSAGE_LENGTH,
  reasonLabel,
  SOURCE_TYPE_LABELS,
  SOURCE_TYPES,
  type ItemOutcome,
  type SourceType,
} from "@/lib/intake/types";
import {
  formatWitaDateTime,
  formatWitaTime,
  parseWitaInput,
  toWitaInputValue,
  WITA_LABEL,
} from "@/lib/wita";

const OUTCOME_TONES: Record<ItemOutcome["status"], StatusTone> = {
  APPLIED: "active",
  DUPLICATE: "inactive",
  REVIEW: "attention",
};

const MESSAGE_TONES: Record<string, StatusTone> = {
  PROCESSED: "active",
  NEEDS_REVIEW: "attention",
  FAILED: "danger",
};

export function IntakePage({
  initialText,
  canOperate,
  canReview = false,
}: {
  initialText: string;
  canOperate: boolean;
  // Administrator or Coordinator: may see why an item waits for review and open the Review Queue.
  canReview?: boolean;
}) {
  const queryClient = useQueryClient();
  const recent = useQuery(recentMessagesQuery());
  const [text, setText] = useState(initialText);
  const [sentAt, setSentAt] = useState(toWitaInputValue(new Date()));
  const [sourceType, setSourceType] = useState<SourceType>("GROUP");
  const [chatLabel, setChatLabel] = useState("");
  const [senderLabel, setSenderLabel] = useState<string | null>(null);
  const [isTest, setIsTest] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IntakeOutcome | null>(null);
  const [shared, setShared] = useState<(ShareFacts & { text: string }) | null>(null);

  const submit = useMutation({
    mutationFn: submitMessage,
    onSuccess: async (outcome) => {
      setResult(outcome);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["intake"] }),
        queryClient.invalidateQueries({ queryKey: ["review"] }),
        queryClient.invalidateQueries({ queryKey: ["activities"] }),
        queryClient.invalidateQueries({ queryKey: ["activity"] }),
      ]);
      toast.success(
        outcome.duplicate_message
          ? "Pesan ini sudah pernah dimasukkan. Hasil sebelumnya ditampilkan."
          : "Pesan diproses.",
      );
    },
    onError: (err) => setError(err.message),
  });

  // A message shared from WhatsApp (via /share) goes through the same pipeline: stored as evidence,
  // read, recorded or sent to review. Nothing has to be typed or pasted, but it is only sent after one
  // tap on "Proses pesan ini": /share is a plain link, so any web page or chat link could open it with
  // text of its own choosing in a signed-in browser (security audit Tahap 3, T3-01).
  const [sharedSent, setSharedSent] = useState(false);
  const sendShared = (message: ShareFacts & { text: string }) => {
    setError(null);
    setResult(null);
    setSharedSent(true);
    submit.mutate({
      channel: "SHARE",
      text: message.text,
      sentAt: message.sentAt,
      sourceType: "OTHER",
      chatLabel: null,
      senderLabel: message.senderLabel,
      isTest: message.isTest,
      externalId: null,
    });
  };
  const shareTaken = useRef(false);
  useEffect(() => {
    if (shareTaken.current) return;
    shareTaken.current = true;
    const text = takePendingShare();
    if (!text) return;
    const message = { ...shareFacts(text, new Date()), text };
    setShared(message);
    if (!canOperate)
      setError("Pesan yang dibagikan tidak diproses: peran Anda hanya dapat melihat.");
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // WhatsApp has no "Bagikan" for a text message (only Salin), so the copied text is taken from the
  // clipboard with one tap. Nothing is processed until "Proses pesan": the send time stays visible and
  // editable, because a single copied message does not carry it.
  const pasteFromClipboard = async () => {
    setError(null);
    setResult(null);
    let copied = "";
    try {
      copied = (await navigator.clipboard.readText()).slice(0, MAX_MESSAGE_LENGTH);
    } catch {
      document.getElementById("intake-text")?.focus();
      setError("Tidak bisa membaca salinan otomatis. Tekan lama kotak pesan, lalu pilih Tempel.");
      return;
    }
    if (copied.trim() === "") {
      setError("Belum ada teks yang disalin. Di WhatsApp: tekan lama pesan, ketuk ⋮, lalu Salin.");
      return;
    }
    const facts = shareFacts(copied, new Date());
    setText(copied);
    setIsTest(facts.isTest);
    setSenderLabel(facts.senderLabel);
    setSentAt(toWitaInputValue(facts.sentAt ?? new Date()));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setResult(null);
    const sentIso = parseWitaInput(sentAt);
    if (text.trim() === "") return setError("Tempel isi pesan terlebih dahulu.");
    if (!sentIso) return setError("Isi waktu pesan dikirim dengan benar.");
    submit.mutate({
      channel: "PASTE",
      text,
      sentAt: sentIso,
      sourceType,
      chatLabel: chatLabel.trim() || null,
      senderLabel,
      isTest,
      externalId: null,
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        eyebrow="Operasional"
        title="Pesan Masuk"
        description="Tempel laporan dari grup atau operator. Sistem membaca pesan, mencatat kejadian yang jelas, dan mengirim yang meragukan ke Review Queue."
      />

      {shared ? (
        <SharedCard
          shared={shared}
          busy={submit.isPending}
          sent={sharedSent}
          failed={error !== null && result === null}
          onSend={canOperate ? () => sendShared(shared) : null}
        />
      ) : null}

      {canOperate ? (
        <form onSubmit={onSubmit} className="space-y-5 rounded-lg border bg-card p-4 sm:p-6">
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => void pasteFromClipboard()}
          >
            Tempel pesan dari WhatsApp
          </Button>
          <p className="-mt-3 text-xs text-muted-foreground">
            Di WhatsApp: tekan lama pesan, ketuk ⋮, pilih Salin. Lalu ketuk tombol di atas.
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="intake-text">Isi pesan</Label>
            <Textarea
              id="intake-text"
              rows={9}
              value={text}
              maxLength={MAX_MESSAGE_LENGTH}
              onChange={(event) => {
                setText(event.target.value);
                if (event.target.value === "") setSenderLabel(null);
              }}
              placeholder={"Contoh:\nJETTY 1\nBG ...\n19-12-2026\n08:30 Alongside"}
              className="font-mono text-sm"
            />
            <p className="text-xs text-muted-foreground">
              Pesan asli disimpan apa adanya sebagai bukti dan tidak dapat diubah.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="intake-sent">Waktu pesan dikirim ({WITA_LABEL})</Label>
              <Input
                id="intake-sent"
                type="datetime-local"
                value={sentAt}
                onChange={(event) => setSentAt(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Samakan dengan jam di bawah pesan WhatsApp. Dipakai bila pesan hanya menulis jam
                tanpa tanggal.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="intake-source">Sumber</Label>
              <Select
                value={sourceType}
                onValueChange={(value) => setSourceType(value as SourceType)}
              >
                <SelectTrigger id="intake-source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SOURCE_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {SOURCE_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="intake-chat">Nama grup / pengirim (opsional)</Label>
              <Input
                id="intake-chat"
                value={chatLabel}
                maxLength={120}
                onChange={(event) => setChatLabel(event.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="intake-test"
              checked={isTest}
              onCheckedChange={(checked) => setIsTest(checked === true)}
            />
            <Label htmlFor="intake-test">Pesan uji (data percobaan, bukan operasional nyata)</Label>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={submit.isPending} className="w-full sm:w-auto">
            {submit.isPending ? "Memproses…" : "Proses pesan"}
          </Button>

          <details className="rounded-md border bg-muted/40 p-3">
            <summary className="cursor-pointer text-sm font-medium">Contoh pesan uji</summary>
            <p className="mt-2 text-xs text-muted-foreground">
              Semua contoh diawali [UJI] dan memakai nama UJI BG 01 / UJI TB 01. Ini bukan data
              operasional nyata.
            </p>
            <ul className="mt-3 space-y-2">
              {SAMPLE_MESSAGES.map((sample) => (
                <li key={sample.key}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto w-full justify-start whitespace-normal py-2 text-left"
                    onClick={() => {
                      setText(sample.text);
                      setSenderLabel(null);
                      setIsTest(true);
                      setResult(null);
                      setError(null);
                    }}
                  >
                    <span>
                      <span className="font-medium">{sample.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        Harapan: {sample.expect}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        </form>
      ) : (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Peran Anda hanya dapat melihat pesan masuk. Memasukkan pesan butuh peran operator.
        </p>
      )}

      {result ? <ResultPanel result={result} canReview={canReview} /> : null}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Pesan terakhir</h2>
        {recent.isPending ? (
          <p className="text-sm text-muted-foreground">Memuat…</p>
        ) : recent.isError ? (
          <p className="text-sm text-destructive">{recent.error.message}</p>
        ) : recent.data.length === 0 ? (
          <EmptyState title="Belum ada pesan masuk" />
        ) : (
          <ul className="space-y-2">
            {recent.data.map((message) => (
              <li key={message.id} className="rounded-lg border bg-card px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  {isNonOperational(message.processing_status, message.processing_outcome) ? (
                    <StatusBadge tone="inactive">{NON_OPERATIONAL_LABEL}</StatusBadge>
                  ) : (
                    <StatusBadge tone={MESSAGE_TONES[message.processing_status] ?? "inactive"}>
                      {MESSAGE_STATUS_LABELS[message.processing_status] ??
                        message.processing_status}
                    </StatusBadge>
                  )}
                  {message.is_test ? <StatusBadge tone="inactive">UJI</StatusBadge> : null}
                  {message.channel === "ANDROID" ? (
                    <StatusBadge tone="inactive">HP Penerima</StatusBadge>
                  ) : null}
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatWitaDateTime(message.sent_at ?? message.received_at)}
                  </span>
                </div>
                <p className="mt-1 break-words text-sm">{firstLine(message.raw_text)}</p>
                <p className="text-xs text-muted-foreground">
                  {message.processing_outcome
                    ? resultSummary(message.processing_outcome)
                    : (message.processing_error ?? "")}
                  {message.chat_label ? ` · ${message.chat_label}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ResultPanel({ result, canReview }: { result: IntakeOutcome; canReview: boolean }) {
  return (
    <section aria-live="polite" className="space-y-3 rounded-lg border bg-card p-4 sm:p-6">
      <h2 className="font-display text-xl font-semibold">Hasil</h2>
      <p className="text-sm">
        {result.duplicate_message ? "Pesan ini sudah pernah dimasukkan. " : ""}
        {resultSummary(result)}
      </p>
      <ul className="space-y-2">
        {result.items.map((item, position) => (
          <li key={`${item.index ?? "x"}-${position}`} className="rounded-md border px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={OUTCOME_TONES[item.status]}>
                {OUTCOME_LABELS[item.status]}
              </StatusBadge>
              <span className="font-medium">{eventTypeLabel(item.event_type)}</span>
              {item.occurred_at ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {formatWitaDateTime(item.occurred_at)}
                </span>
              ) : null}
              {item.reported_at &&
              item.occurred_at &&
              Date.parse(item.reported_at) !== Date.parse(item.occurred_at) ? (
                <span className="text-xs text-muted-foreground">
                  (dilaporkan {formatWitaTime(item.reported_at)}, dibulatkan 5 menit)
                </span>
              ) : null}
              {item.replaced_auto_at ? (
                <span className="text-xs text-muted-foreground">
                  menggantikan waktu otomatis {formatWitaTime(item.replaced_auto_at)}
                </span>
              ) : null}
            </div>
            {canReview && item.reasons?.length ? (
              <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
                {item.reasons.map((reason, index) => (
                  <li key={`${reason.code}-${index}`}>{reasonLabel(reason)}</li>
                ))}
              </ul>
            ) : null}
            {!canReview && item.status === "REVIEW" ? (
              <p className="mt-1 text-sm text-muted-foreground">
                Menunggu pemeriksaan Administrator atau Coordinator.
              </p>
            ) : null}
            {item.activity_id ? (
              <Link
                to="/activities/$activityId"
                params={{ activityId: item.activity_id }}
                className="mt-1 inline-block text-sm text-primary underline-offset-4 hover:underline"
              >
                Buka aktivitas
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {canReview && result.reviews ? (
        <Link to="/review" className="text-sm text-primary underline-offset-4 hover:underline">
          Lihat Review Queue
        </Link>
      ) : null}
    </section>
  );
}

function SharedCard({
  shared,
  busy,
  sent,
  failed,
  onSend,
}: {
  shared: ShareFacts & { text: string };
  busy: boolean;
  sent: boolean;
  failed: boolean;
  onSend: (() => void) | null;
}) {
  return (
    <section className="space-y-3 rounded-lg border border-primary/40 bg-accent/40 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-xl font-semibold">Pesan dari Bagikan</h2>
        {shared.isTest ? <StatusBadge tone="inactive">UJI</StatusBadge> : null}
      </div>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background p-3 font-mono text-xs">
        {shared.text}
      </pre>
      <p className="text-sm text-muted-foreground">
        Waktu kirim:{" "}
        {shared.sentAt
          ? formatWitaDateTime(shared.sentAt)
          : "tidak diketahui (kejadian tanpa tanggal tertulis masuk Review Queue)"}
        {shared.senderLabel ? ` · Pengirim: ${shared.senderLabel}` : ""}
      </p>
      {busy ? <p className="text-sm">Menyimpan dan memproses…</p> : null}
      {!sent && onSend ? (
        <>
          <p className="text-sm">Periksa isinya. Pesan baru diproses setelah tombol ini ditekan.</p>
          <Button type="button" onClick={onSend}>
            Proses pesan ini
          </Button>
        </>
      ) : null}
      {sent && failed && onSend ? (
        <Button type="button" onClick={onSend}>
          Kirim ulang pesan ini
        </Button>
      ) : null}
    </section>
  );
}
