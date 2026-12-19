package id.jettyflow.penerima

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject

/**
 * Local queue in the app's private database. It holds only items already allowed by [NotificationFilter]
 * (test-group messages, gaps, heartbeats) until the server confirms them; then they are deleted.
 * `seen` keeps fingerprints (hashes, not text) for 8 days so a re-posted notification is not sent twice.
 */
class Store(context: Context) : SQLiteOpenHelper(context, "penerima.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("create table queue (id text primary key, json text not null, created_at integer not null, attempts integer not null default 0)")
        db.execSQL("create table seen (fp text primary key, created_at integer not null)")
        db.execSQL("create table group_state (norm text primary key, last_time integer not null)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    /** False when the queue is full; the caller reports a QUEUE_OVERFLOW gap. */
    @Synchronized
    fun enqueue(item: JSONObject): Boolean {
        val db = writableDatabase
        if (size() >= MAX_QUEUE) return false
        db.insertWithOnConflict(
            "queue",
            null,
            ContentValues().apply {
                put("id", item.getString("id"))
                put("json", item.toString())
                put("created_at", System.currentTimeMillis())
            },
            SQLiteDatabase.CONFLICT_IGNORE,
        )
        return true
    }

    /** True the first time a fingerprint is seen. */
    @Synchronized
    fun markSeen(fingerprint: String): Boolean {
        val db = writableDatabase
        db.delete("seen", "created_at < ?", arrayOf((System.currentTimeMillis() - SEEN_DAYS * 86_400_000L).toString()))
        val id = db.insertWithOnConflict(
            "seen",
            null,
            ContentValues().apply {
                put("fp", fingerprint)
                put("created_at", System.currentTimeMillis())
            },
            SQLiteDatabase.CONFLICT_IGNORE,
        )
        return id != -1L
    }

    @Synchronized
    fun peek(limit: Int): List<JSONObject> {
        val items = mutableListOf<JSONObject>()
        readableDatabase.rawQuery("select json from queue order by created_at limit ?", arrayOf(limit.toString())).use { cursor ->
            while (cursor.moveToNext()) items.add(JSONObject(cursor.getString(0)))
        }
        return items
    }

    @Synchronized
    fun remove(ids: Collection<String>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            ids.forEach { db.delete("queue", "id = ?", arrayOf(it)) }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun size(): Int = readableDatabase.rawQuery("select count(*) from queue", null).use { if (it.moveToFirst()) it.getInt(0) else 0 }

    @Synchronized
    fun lastTime(groupNorm: String): Long =
        readableDatabase.rawQuery("select last_time from group_state where norm = ?", arrayOf(groupNorm)).use {
            if (it.moveToFirst()) it.getLong(0) else 0L
        }

    @Synchronized
    fun setLastTime(groupNorm: String, time: Long) {
        writableDatabase.insertWithOnConflict(
            "group_state",
            null,
            ContentValues().apply {
                put("norm", groupNorm)
                put("last_time", time)
            },
            SQLiteDatabase.CONFLICT_REPLACE,
        )
    }

    /** Unpair: nothing of the queue or history stays on the phone. */
    @Synchronized
    fun clearAll() {
        val db = writableDatabase
        db.delete("queue", null, null)
        db.delete("seen", null, null)
        db.delete("group_state", null, null)
    }

    companion object {
        const val MAX_QUEUE = 2000
        private const val SEEN_DAYS = 8
    }
}
