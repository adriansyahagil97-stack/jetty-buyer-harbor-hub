package id.jettyflow.penerima

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** One screen: what the app does, pairing, the two Android switches, status and unpairing. */
class MainActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var status: TextView
    private lateinit var pairBox: LinearLayout
    private lateinit var pairedBox: LinearLayout
    private lateinit var codeInput: EditText
    private val refresh = object : Runnable {
        override fun run() {
            render()
            handler.postDelayed(this, 5_000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (16 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
        }
        root.addView(text("JETTYFLOW Penerima — UJI", 22f, bold = true))
        root.addView(
            text(
                "KHUSUS HP CADANGAN DAN GRUP [UJI]. Jangan pasang di HP operasional dan jangan izinkan grup " +
                    "operasional sebelum hasil uji disetujui dan ada izin tertulis perusahaan.",
                14f,
                bold = true,
            ).apply { setTextColor(0xFFB91C1C.toInt()) },
        )
        root.addView(
            text(
                "Yang dibaca: notifikasi WhatsApp Business. Yang dikirim ke JETTYFLOW: hanya pesan teks dari grup " +
                    "yang diizinkan Administrator (nama grup, nama pengirim seperti tampil di notifikasi, isi teks, " +
                    "jam kirim). Chat pribadi, grup lain dan aplikasi lain dibuang di HP tanpa disimpan atau dikirim; " +
                    "yang dicatat hanya jumlahnya.",
                14f,
            ),
        )

        pairBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        pairBox.addView(text("Kode pasangan dari halaman Perangkat Penerima:", 16f, bold = true))
        codeInput = EditText(this).apply {
            hint = "ABCDE-FGH23"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        }
        pairBox.addView(codeInput)
        pairBox.addView(button("Pasangkan") { pair() })
        root.addView(pairBox)

        pairedBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        pairedBox.addView(button("1. Buka pengaturan Akses notifikasi") { openNotificationAccess() })
        pairedBox.addView(button("2. Buka pengaturan penghemat baterai") { openBatterySettings() })
        pairedBox.addView(button("Kirim sekarang") { Sync.heartbeatAsync(this); toast("Dikirim di latar belakang") })
        pairedBox.addView(button("Muat ulang daftar grup") { Sync.refreshConfigAsync(this) { handler.post { render() } } })
        pairedBox.addView(button("Lepas pasangan (hapus kunci dan antrean dari HP)") { confirmUnpair() })
        root.addView(pairedBox)

        status = text("", 14f).apply { typeface = Typeface.MONOSPACE }
        root.addView(status)
        setContentView(ScrollView(this).apply { addView(root) })
    }

    override fun onResume() {
        super.onResume()
        handler.post(refresh)
    }

    override fun onPause() {
        handler.removeCallbacks(refresh)
        super.onPause()
    }

    private fun render() {
        val prefs = Prefs(this)
        pairBox.visibility = if (prefs.isPaired) View.GONE else View.VISIBLE
        pairedBox.visibility = if (prefs.isPaired) View.VISIBLE else View.GONE
        val yes = { ok: Boolean -> if (ok) "ya" else "TIDAK" }
        val lines = mutableListOf<String>()
        lines += "Dipasangkan: ${yes(prefs.isPaired)}"
        lines += "WhatsApp Business terpasang: ${yes(Sync.isWhatsAppBusinessInstalled(this))}"
        lines += "Akses notifikasi: ${yes(Sync.hasNotificationAccess(this))}"
        lines += "Penerima tersambung: ${yes(prefs.listenerConnected)}"
        lines += "Dikecualikan dari penghemat baterai: ${yes(Sync.ignoresBatteryOptimization(this))}"
        if (prefs.isPaired) {
            lines += "Cara mencatat: ${if (prefs.applyMode == "REVIEW_ONLY") "mode bayangan (semua ke Review)" else "otomatis"}"
            val groups = prefs.groups
            lines += "Grup diizinkan: " + if (groups.isEmpty()) "belum ada (tidak ada yang dikirim)" else ""
            groups.forEach { lines += "  • ${it.title}${if (it.groupKey != null) " (ID terkunci)" else ""}" }
            lines += "Antrean belum terkirim: ${Store(this).size()}"
            lines += "Pesan grup uji ditangkap: ${prefs.count("captured")}"
            lines += "Terkirim: ${prefs.count("sent_total")}"
            lines += "Dibuang di HP — chat pribadi: ${prefs.count("dropped_not_group")}, grup lain: ${prefs.count("dropped_not_allowed")}, " +
                "aplikasi lain: ${prefs.count("dropped_other_app")}, salinan WA Business lain: ${prefs.count("dropped_other_profile")}, " +
                "tanpa ID grup: ${prefs.count("dropped_no_group_id")}, grup berganti nama: ${prefs.count("dropped_renamed")}"
            lines += "Laporan kemungkinan pesan terlewat: ${prefs.count("gaps_reported")}"
            lines += "Terakhir terkirim: ${time(prefs.lastSentAt)}"
            lines += "Terakhir lapor status: ${time(prefs.lastHeartbeatAt)}"
        }
        if (prefs.lastError.isNotEmpty()) lines += "Kendala terakhir: ${errorText(prefs.lastError)}"
        status.text = lines.joinToString("\n")
    }

    private fun pair() {
        val code = Protocol.normalizePairingCode(codeInput.text.toString())
        if (code == null) {
            toast("Kode harus 10 huruf/angka, contoh ABCDE-FGH23")
            return
        }
        toast("Memasangkan…")
        Sync.pairAsync(this, code) { error ->
            handler.post {
                if (error == null) {
                    codeInput.setText("")
                    toast("Berhasil dipasangkan")
                    AlertDialog.Builder(this)
                        .setTitle("Langkah berikutnya")
                        .setMessage(
                            "1. Nyalakan Akses notifikasi untuk JETTYFLOW Penerima.\n" +
                                "2. Kecualikan aplikasi ini dari penghemat baterai.\n" +
                                "3. Di WhatsApp Business, jangan bisukan (mute) grup [UJI]; atur nada notifikasinya \"Tidak ada\" bila perlu senyap.",
                        )
                        .setPositiveButton("Mengerti", null)
                        .show()
                } else {
                    toast("Gagal: ${errorText(error)}")
                }
                render()
            }
        }
    }

    private fun openNotificationAccess() {
        AlertDialog.Builder(this)
            .setTitle("Izin Akses notifikasi")
            .setMessage(
                "Android akan menunjukkan semua notifikasi kepada aplikasi ini. Aplikasi hanya meneruskan pesan teks " +
                    "dari grup WhatsApp Business yang namanya diizinkan Administrator (diawali [UJI]). Semua notifikasi " +
                    "lain dibuang di HP tanpa disimpan atau dikirim.",
            )
            .setPositiveButton("Buka pengaturan") { _, _ -> startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
            .setNegativeButton("Batal", null)
            .show()
    }

    private fun openBatterySettings() {
        startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
    }

    private fun confirmUnpair() {
        AlertDialog.Builder(this)
            .setTitle("Lepas pasangan?")
            .setMessage("Kunci perangkat, daftar grup dan antrean yang belum terkirim dihapus dari HP ini.")
            .setPositiveButton("Lepas") { _, _ ->
                Sync.cancelAll(this)
                Store(this).clearAll()
                Prefs(this).clearPairing()
                render()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    private fun errorText(code: String): String = when (code) {
        "CODE_INVALID" -> "kode salah, sudah dipakai, atau kedaluwarsa (berlaku 10 menit)"
        "PAIRING_LOCKED" -> "terlalu banyak kode salah; coba lagi beberapa menit lagi"
        "UNAUTHORIZED" -> "akses perangkat dicabut atau kunci tidak berlaku. Antrean dan kunci sudah dihapus dari HP ini; minta kode pasangan baru bila perlu."
        "STALE_REQUEST" -> "jam HP berbeda jauh dari server"
        "RATE_LIMITED" -> "terlalu banyak pesan dalam satu jam; dikirim nanti"
        "FORBIDDEN" -> "Administrator pendaftar tidak lagi berwenang"
        "NETWORK" -> "tidak ada internet; dikirim otomatis saat tersambung"
        else -> code
    }

    private fun time(value: Long): String {
        if (value == 0L) return "belum pernah"
        val format = SimpleDateFormat("dd-MM-yyyy HH:mm", Locale.US)
        format.timeZone = TimeZone.getTimeZone("Asia/Makassar")
        return format.format(Date(value)) + " WITA"
    }

    private fun text(value: String, size: Float, bold: Boolean = false) = TextView(this).apply {
        text = value
        textSize = size
        if (bold) setTypeface(typeface, Typeface.BOLD)
        setPadding(0, 12, 0, 12)
    }

    private fun button(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setOnClickListener { action() }
    }

    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}
