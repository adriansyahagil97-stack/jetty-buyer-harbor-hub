import { Check, Copy } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
import type { ActivityDetail } from "@/lib/activity-api";
import {
  SHIFT_OPTIONS,
  buildDailyReport,
  defaultReportDate,
  reportReadiness,
} from "@/lib/daily-report";
import { parseWitaInput, toWitaInputValue } from "@/lib/wita";

const NO_SHIFT = "none";

// The report is generated from the stored records every time; nobody retypes it.
// SHIFT and the Master Jetty name are not stored in the database yet, so they are typed here.
export function ReportPanel({ detail }: { detail: ActivityDetail }) {
  const { activity, events } = detail;
  const [shift, setShift] = useState<string>(NO_SHIFT);
  const [master, setMaster] = useState("");
  const [date, setDate] = useState(() =>
    toWitaInputValue(defaultReportDate(events, new Date().toISOString())).slice(0, 10),
  );
  const [copied, setCopied] = useState(false);
  const readiness = reportReadiness(events);

  const text = useMemo(
    () =>
      buildDailyReport({
        companyName: activity.buyer?.name ?? "",
        berthingCode: activity.berthing_code,
        jettyNumber: activity.jetty?.number ?? null,
        cob: detail.cob,
        reportDate: parseWitaInput(`${date}T12:00`) ?? new Date().toISOString(),
        shift: shift === NO_SHIFT ? null : shift,
        tbName: activity.tb_name,
        bgName: activity.bg_name,
        events,
        remarks: detail.remarks,
        temperatures: detail.temperatures,
        draft: detail.draft,
        masterJettyName: master.trim() === "" ? null : master.trim(),
      }),
    [activity, events, detail, shift, master, date],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Laporan disalin. Tempel ke WhatsApp.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Tidak dapat menyalin otomatis. Pilih teks lalu salin manual.");
    }
  };

  return (
    <div className="space-y-4">
      {readiness.ready ? (
        <Alert>
          <Check aria-hidden="true" />
          <AlertTitle>Laporan siap dikirim</AlertTitle>
          <AlertDescription>
            Linimasa lengkap dari ARV sampai CSOF. Periksa SHIFT dan Master Jetty, lalu salin.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <AlertTitle>Laporan sementara</AlertTitle>
          <AlertDescription>
            Belum tercatat: {readiness.missing.join(", ")}. Laporan terus diperbarui dari catatan
            yang tersimpan.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="rp-date">Tanggal laporan</Label>
          <Input id="rp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rp-shift">Shift</Label>
          <Select value={shift} onValueChange={setShift}>
            <SelectTrigger id="rp-shift">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_SHIFT}>Dikosongkan</SelectItem>
              {SHIFT_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rp-master">Nama Master Jetty</Label>
          <Input
            id="rp-master"
            value={master}
            onChange={(e) => setMaster(e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>
      <Textarea
        readOnly
        aria-label="Laporan Daily Activity"
        value={text}
        rows={Math.min(34, text.split("\n").length + 1)}
        className="font-mono text-sm"
      />
      <Button onClick={() => void copy()} className="min-h-11 w-full sm:w-auto">
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{" "}
        {copied ? "Tersalin" : "Salin untuk WhatsApp"}
      </Button>
    </div>
  );
}
