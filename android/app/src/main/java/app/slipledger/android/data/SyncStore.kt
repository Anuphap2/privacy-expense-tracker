package app.slipledger.android.data

import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.abs

/**
 * Lightweight, bounded SharedPreferences store.
 * - Uses applicationContext only (never leaks an Activity).
 * - Caps seen file keys (5,000), dedup fingerprints (120), and sync logs (20) so RAM/disk never grows unbounded.
 */
class SyncStore private constructor(context: Context) {

    private val appContext: Context = context.applicationContext

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    @Synchronized
    fun getApiBaseUrl(): String {
        val raw = prefs.getString(KEY_API_BASE_URL, DEFAULT_API_BASE_URL)
            ?.trim()
            ?.trimEnd('/')
        return if (!raw.isNullOrEmpty() && raw.startsWith("https://")) raw else DEFAULT_API_BASE_URL
    }

    @Synchronized
    fun setApiBaseUrl(url: String) {
        val normalized = url.trim().trimEnd('/')
        if (normalized.startsWith("https://")) {
            prefs.edit().putString(KEY_API_BASE_URL, normalized).apply()
        }
    }

    @Synchronized
    fun isDarkTheme(): Boolean =
        prefs.getBoolean(KEY_DARK_THEME, isSystemDark())

    private fun isSystemDark(): Boolean =
        (appContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES

    @Synchronized
    fun setDarkTheme(dark: Boolean) {
        prefs.edit().putBoolean(KEY_DARK_THEME, dark).apply()
    }

    /** True when the web page last seen here draws the bottom bar itself, so the native one stays hidden. */
    @Synchronized
    fun hasWebNavigation(): Boolean = prefs.getBoolean(KEY_WEB_NAVIGATION, true)

    @Synchronized
    fun setWebNavigation(present: Boolean) {
        prefs.edit().putBoolean(KEY_WEB_NAVIGATION, present).apply()
    }

    @Synchronized
    fun isNotificationAutoSyncEnabled(): Boolean =
        prefs.getBoolean(KEY_NOTIF_ENABLED, true)

    @Synchronized
    fun setNotificationAutoSyncEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_NOTIF_ENABLED, enabled).apply()
    }

    @Synchronized
    fun isFolderWatchEnabled(): Boolean =
        prefs.getBoolean(KEY_FOLDER_ENABLED, true)

    @Synchronized
    fun setFolderWatchEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_FOLDER_ENABLED, enabled).apply()
    }

    @Synchronized
    fun getSinceMonth(): String {
        val saved = prefs.getString(KEY_SINCE_MONTH, null)
        if (saved != null && MONTH_REGEX.matches(saved)) {
            return saved
        }
        return currentBangkokMonth()
    }

    @Synchronized
    fun setSinceMonth(monthValue: String) {
        if (MONTH_REGEX.matches(monthValue)) {
            prefs.edit().putString(KEY_SINCE_MONTH, monthValue).apply()
        }
    }

    @Synchronized
    fun getWatchedFolders(): List<WatchedFolderItem> {
        val raw = prefs.getString(KEY_WATCHED_FOLDERS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList(arr.length()) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val uri = obj.optString("uri", "")
                    val name = obj.optString("name", "")
                    if (uri.isNotEmpty()) {
                        add(
                            WatchedFolderItem(
                                uriString = uri,
                                displayName = name.ifBlank { "โฟลเดอร์สลิป" },
                                addedAtMs = obj.optLong("addedAtMs", 0L)
                            )
                        )
                    }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    @Synchronized
    fun addWatchedFolder(item: WatchedFolderItem) {
        val existing = getWatchedFolders().filterNot { it.uriString == item.uriString }
        val updated = existing + item
        saveWatchedFolders(updated)
    }

    @Synchronized
    fun removeWatchedFolder(uriString: String) {
        val updated = getWatchedFolders().filterNot { it.uriString == uriString }
        saveWatchedFolders(updated)
    }

    private fun saveWatchedFolders(items: List<WatchedFolderItem>) {
        val arr = JSONArray()
        for (item in items) {
            arr.put(
                JSONObject().apply {
                    put("uri", item.uriString)
                    put("name", item.displayName)
                    put("addedAtMs", item.addedAtMs)
                }
            )
        }
        prefs.edit().putString(KEY_WATCHED_FOLDERS, arr.toString()).apply()
    }

    @Synchronized
    fun getSeenFileKeys(): MutableSet<String> {
        val raw = prefs.getString(KEY_SEEN_FILES, null) ?: return LinkedHashSet()
        return try {
            val arr = JSONArray(raw)
            val set = LinkedHashSet<String>(arr.length())
            for (i in 0 until arr.length()) {
                val key = arr.optString(i, "")
                if (key.isNotEmpty()) set.add(key)
            }
            set
        } catch (_: Exception) {
            LinkedHashSet()
        }
    }

    @Synchronized
    fun markFilesSeen(keys: Collection<String>) {
        if (keys.isEmpty()) return
        val merged = getSeenFileKeys()
        for (k in keys) {
            merged.remove(k)
            merged.add(k)
        }
        val list = if (merged.size > MAX_SEEN_FILES) {
            merged.toList().takeLast(MAX_SEEN_FILES)
        } else {
            merged.toList()
        }
        val arr = JSONArray()
        for (k in list) arr.put(k)
        prefs.edit().putString(KEY_SEEN_FILES, arr.toString()).apply()
    }

    @Synchronized
    fun clearSeenFilesForRescan() {
        prefs.edit().remove(KEY_SEEN_FILES).apply()
    }

    /**
     * Clears seen files, dedup fingerprints, pending queue, and sync logs while keeping folders and settings.
     * Also advances watchBaselineMs to now so old pre-existing slips in watched folders are NOT re-imported.
     */
    @Synchronized
    fun clearAllLocalSyncState() {
        prefs.edit()
            .remove(KEY_SEEN_FILES)
            .remove(KEY_RECENT_FINGERPRINTS)
            .remove(KEY_PENDING_UPLOADS)
            .remove(KEY_SYNC_LOGS)
            .remove(KEY_LAST_SCAN_MS)
            .putLong(KEY_WATCH_BASELINE_MS, System.currentTimeMillis())
            .apply()
    }

    @Synchronized
    fun getWatchBaselineMs(): Long = prefs.getLong(KEY_WATCH_BASELINE_MS, 0L)

    @Synchronized
    fun setWatchBaselineMs(ts: Long) {
        prefs.edit().putLong(KEY_WATCH_BASELINE_MS, ts).apply()
    }

    /**
     * Source-aware deduplication:
     * - Same source (e.g. notification vs notification): only treats exact hash or <=5s re-post as duplicate,
     *   so rapid consecutive transfers of the exact same amount from the same account are ALWAYS recorded.
     * - Cross-source (notification <-> slip): deduplicates matching type + amount within +/-3 minutes.
     */
    @Synchronized
    fun isDuplicateTransfer(
        source: String,
        type: String,
        amount: Double,
        timestampMs: Long,
        hash: String
    ): Boolean {
        val items = loadRecentFingerprints()
        val cents = kotlin.math.round(amount * 100.0).toLong()
        val normalizedSource = normalizeSource(source)
        return items.any { fp ->
            if (fp.hash.isNotEmpty() && fp.hash == hash) return@any true
            if (fp.type != type || fp.amountCents != cents) return@any false
            val delta = abs(fp.timestampMs - timestampMs)
            val fpSource = normalizeSource(fp.source)
            if (fpSource == normalizedSource) {
                delta <= SAME_SOURCE_DEDUP_WINDOW_MS
            } else {
                delta <= CROSS_SOURCE_DEDUP_WINDOW_MS
            }
        }
    }

    @Synchronized
    fun recordSyncedTransfer(
        type: String,
        amount: Double,
        timestampMs: Long,
        hash: String,
        source: String = "slip"
    ) {
        val cents = kotlin.math.round(amount * 100.0).toLong()
        val normalizedSource = normalizeSource(source)
        val current = loadRecentFingerprints().toMutableList()
        if (current.none { it.hash == hash }) {
            current.add(
                TxFingerprint(
                    type = type,
                    amountCents = cents,
                    timestampMs = timestampMs,
                    hash = hash,
                    source = normalizedSource
                )
            )
        }
        val trimmed = if (current.size > MAX_FINGERPRINTS) {
            current.takeLast(MAX_FINGERPRINTS)
        } else {
            current
        }
        val arr = JSONArray()
        for (fp in trimmed) {
            arr.put(
                JSONObject().apply {
                    put("type", fp.type)
                    put("cents", fp.amountCents)
                    put("ts", fp.timestampMs)
                    put("hash", fp.hash)
                    put("source", fp.source)
                }
            )
        }
        prefs.edit().putString(KEY_RECENT_FINGERPRINTS, arr.toString()).apply()
    }

    private fun normalizeSource(source: String): String =
        if (source == "notification") "notification" else "slip"

    private data class TxFingerprint(
        val type: String,
        val amountCents: Long,
        val timestampMs: Long,
        val hash: String,
        val source: String
    )

    private fun loadRecentFingerprints(): List<TxFingerprint> {
        val raw = prefs.getString(KEY_RECENT_FINGERPRINTS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList(arr.length()) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(
                        TxFingerprint(
                            type = obj.optString("type", "expense"),
                            amountCents = obj.optLong("cents", 0L),
                            timestampMs = obj.optLong("ts", 0L),
                            hash = obj.optString("hash", ""),
                            source = obj.optString("source", "slip")
                        )
                    )
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    @Synchronized
    fun getSyncLogs(): List<SyncLogEntry> {
        val raw = prefs.getString(KEY_SYNC_LOGS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList(arr.length()) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(
                        SyncLogEntry(
                            id = obj.optString("id", ""),
                            source = obj.optString("source", "slip"),
                            type = obj.optString("type", "expense"),
                            amount = obj.optDouble("amount", 0.0),
                            note = obj.optString("note", ""),
                            category = obj.optString("category", "ทั่วไป"),
                            timestampMs = obj.optLong("ts", 0L)
                        )
                    )
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    @Synchronized
    fun appendSyncLog(entry: SyncLogEntry) {
        val updated = (listOf(entry) + getSyncLogs()).take(MAX_SYNC_LOGS)
        val arr = JSONArray()
        for (item in updated) {
            arr.put(
                JSONObject().apply {
                    put("id", item.id)
                    put("source", item.source)
                    put("type", item.type)
                    put("amount", item.amount)
                    put("note", item.note)
                    put("category", item.category)
                    put("ts", item.timestampMs)
                }
            )
        }
        prefs.edit()
            .putString(KEY_SYNC_LOGS, arr.toString())
            .putLong(KEY_LAST_SYNC_MS, System.currentTimeMillis())
            .apply()
    }

    /** Transactions read on the device that still have to reach the server (signed out or offline). */
    @Synchronized
    fun getPendingUploads(): List<ParsedTransactionPayload> {
        val raw = prefs.getString(KEY_PENDING_UPLOADS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                arr.optJSONObject(i)?.let { ParsedTransactionPayload.fromJson(it) }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    @Synchronized
    fun addPendingUpload(payload: ParsedTransactionPayload) {
        val updated = getPendingUploads().filterNot { it.slipHash == payload.slipHash } + payload
        savePendingUploads(updated.takeLast(MAX_PENDING_UPLOADS))
    }

    @Synchronized
    fun removePendingUpload(slipHash: String) {
        savePendingUploads(getPendingUploads().filterNot { it.slipHash == slipHash })
    }

    private fun savePendingUploads(items: List<ParsedTransactionPayload>) {
        val arr = JSONArray()
        for (item in items) arr.put(item.toJson())
        prefs.edit().putString(KEY_PENDING_UPLOADS, arr.toString()).apply()
    }

    @Synchronized
    fun getLastSyncTimestampMs(): Long = prefs.getLong(KEY_LAST_SYNC_MS, 0L)

    @Synchronized
    fun getLastScanTimestampMs(): Long = prefs.getLong(KEY_LAST_SCAN_MS, 0L)

    @Synchronized
    fun setLastScanTimestampMs(ts: Long) {
        prefs.edit().putLong(KEY_LAST_SCAN_MS, ts).apply()
    }

    /** Fallback session cookie so background NotificationListener & WorkManager work even when WebView is killed. */
    @Synchronized
    fun getSavedSessionCookie(): String? = prefs.getString(KEY_SAVED_SESSION, null)?.takeIf { it.isNotBlank() }

    @Synchronized
    fun saveSessionCookie(cookie: String) {
        if (cookie.isNotBlank()) {
            prefs.edit().putString(KEY_SAVED_SESSION, cookie).apply()
        }
    }

    @Synchronized
    fun clearSessionCookie() {
        prefs.edit().remove(KEY_SAVED_SESSION).apply()
    }

    @Synchronized
    fun getAccountLabel(): String? = prefs.getString(KEY_ACCOUNT_LABEL, null)?.takeIf { it.isNotBlank() }

    @Synchronized
    fun setAccountLabel(label: String?) {
        if (label.isNullOrBlank()) {
            prefs.edit().remove(KEY_ACCOUNT_LABEL).apply()
        } else {
            prefs.edit().putString(KEY_ACCOUNT_LABEL, label.trim()).apply()
        }
    }

    @Synchronized
    fun getAccountProvider(): String? = prefs.getString(KEY_ACCOUNT_PROVIDER, null)?.takeIf { it.isNotBlank() }

    @Synchronized
    fun setAccountProvider(provider: String?) {
        if (provider.isNullOrBlank()) {
            prefs.edit().remove(KEY_ACCOUNT_PROVIDER).apply()
        } else {
            prefs.edit().putString(KEY_ACCOUNT_PROVIDER, provider.trim()).apply()
        }
    }

    @Synchronized
    fun isWebAutoSaveEnabled(): Boolean = prefs.getBoolean(KEY_WEB_AUTO_SAVE, true)

    @Synchronized
    fun setWebAutoSaveEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_WEB_AUTO_SAVE, enabled).apply()
    }

    @Synchronized
    fun saveWidgetSummary(snapshot: WidgetSummarySnapshot) {
        prefs.edit().putString(KEY_WIDGET_SUMMARY, snapshot.toJson().toString()).apply()
    }

    @Synchronized
    fun getWidgetSummary(): WidgetSummarySnapshot? {
        val raw = prefs.getString(KEY_WIDGET_SUMMARY, null) ?: return null
        return runCatching { WidgetSummarySnapshot.fromJson(JSONObject(raw)) }.getOrNull()
    }

    @Synchronized
    fun clearWidgetSummary() {
        prefs.edit().remove(KEY_WIDGET_SUMMARY).apply()
    }

    companion object {
        const val DEFAULT_API_BASE_URL = "https://privacy-expense-tracker.syncspace-api.workers.dev"
        private const val PREFS_NAME = "slipledger_sync_prefs_v1"
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val KEY_DARK_THEME = "dark_theme"
        private const val KEY_WEB_NAVIGATION = "web_navigation"
        private const val KEY_NOTIF_ENABLED = "notif_auto_sync"
        private const val KEY_FOLDER_ENABLED = "folder_watch_enabled"
        private const val KEY_SINCE_MONTH = "since_month"
        private const val KEY_WATCHED_FOLDERS = "watched_folders"
        private const val KEY_SEEN_FILES = "seen_file_keys"
        private const val KEY_RECENT_FINGERPRINTS = "recent_tx_fingerprints"
        private const val KEY_SYNC_LOGS = "sync_logs"
        private const val KEY_PENDING_UPLOADS = "pending_uploads"
        private const val KEY_LAST_SYNC_MS = "last_sync_ms"
        private const val KEY_LAST_SCAN_MS = "last_scan_ms"
        private const val KEY_WATCH_BASELINE_MS = "watch_baseline_ms"
        private const val KEY_SAVED_SESSION = "saved_session_cookie"
        private const val KEY_ACCOUNT_LABEL = "account_label"
        private const val KEY_ACCOUNT_PROVIDER = "account_provider"
        private const val KEY_WEB_AUTO_SAVE = "web_auto_save"
        private const val KEY_WIDGET_SUMMARY = "widget_summary_snapshot"

        private const val MAX_SEEN_FILES = 5_000
        private const val MAX_FINGERPRINTS = 120
        private const val MAX_SYNC_LOGS = 20
        private const val MAX_PENDING_UPLOADS = 200
        private const val SAME_SOURCE_DEDUP_WINDOW_MS = 5 * 1000L
        private const val CROSS_SOURCE_DEDUP_WINDOW_MS = 3 * 60 * 1000L

        private val MONTH_REGEX = Regex("^\\d{4}-\\d{2}$")
        private val BANGKOK_ZONE = ZoneId.of("Asia/Bangkok")
        private val MONTH_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM").withZone(BANGKOK_ZONE)

        @Volatile
        private var instance: SyncStore? = null

        fun getInstance(context: Context): SyncStore {
            return instance ?: synchronized(this) {
                instance ?: SyncStore(context).also { instance = it }
            }
        }

        fun currentBangkokMonth(nowMs: Long = System.currentTimeMillis()): String {
            return MONTH_FORMATTER.format(Instant.ofEpochMilli(nowMs))
        }
    }
}
