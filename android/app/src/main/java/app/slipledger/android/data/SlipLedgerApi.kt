package app.slipledger.android.data

import android.webkit.CookieManager
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Single shared OkHttpClient across the entire app (avoids socket/thread pool leaks).
 * Privacy rule: sends ONLY JSON metadata/numbers, NEVER slip images.
 * Signs requests with the WebView session cookie, backed by SyncStore so background
 * NotificationListenerService and WorkManager still work reliably when the app is minimized.
 */
object SlipLedgerApi {

    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .connectionPool(ConnectionPool(2, 60, TimeUnit.SECONDS))
            .retryOnConnectionFailure(true)
            .build()
    }

    private const val SESSION_COOKIE = "expense_session"

    /** Last session the server answered 401 to, so we stop using it until the user signs in again. */
    @Volatile
    private var rejectedSession: String? = null

    internal fun findSessionCookie(cookieHeader: String?): String? =
        cookieHeader
            ?.split(';')
            ?.map { it.trim() }
            ?.firstOrNull { it.startsWith("$SESSION_COOKIE=") && it.length > SESSION_COOKIE.length + 1 }

    /** Reads the live WebView cookie (if available) and caches it in SyncStore for background use. */
    fun syncSessionFromWebView(store: SyncStore): String? {
        val baseUrl = store.getApiBaseUrl()
        val header = runCatching { CookieManager.getInstance().getCookie(baseUrl) }.getOrNull()
        val webCookie = findSessionCookie(header)
        if (webCookie != null && webCookie != rejectedSession) {
            store.saveSessionCookie(webCookie)
            return webCookie
        }
        return null
    }

    private fun currentSession(store: SyncStore): String? {
        val fromWeb = syncSessionFromWebView(store)
        if (fromWeb != null) return fromWeb
        return store.getSavedSessionCookie()?.takeIf { it != rejectedSession }
    }

    fun hasSession(store: SyncStore): Boolean = currentSession(store) != null

    fun postTransaction(
        store: SyncStore,
        payload: ParsedTransactionPayload,
        source: String
    ): SyncUploadResult {
        val baseUrl = store.getApiBaseUrl()
        val session = currentSession(store) ?: return SyncUploadResult.AuthRequired
        val apiSource = if (source == TransactionUploader.SOURCE_NOTIFICATION) "notification" else "slip"

        val bodyJson = JSONObject().apply {
            put("amount", payload.amount)
            put("type", payload.type)
            put("category", payload.category)
            put("note", payload.note)
            put("slip_hash", payload.slipHash)
            put("source", apiSource)
            put("transaction_date", payload.transactionDateIso)
        }

        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/transactions")
            .header("Accept", "application/json")
            .header("Cookie", session)
            .post(bodyJson.toString().toRequestBody(JSON_MEDIA))
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                when (response.code) {
                    200, 201 -> {
                        val id = try {
                            JSONObject(rawBody).optJSONObject("transaction")?.optString("id", "")
                                ?: ""
                        } catch (_: Exception) {
                            ""
                        }
                        SyncUploadResult.Created(id.ifBlank { payload.slipHash.take(12) })
                    }
                    409 -> SyncUploadResult.Duplicate
                    401 -> {
                        rejectedSession = session
                        store.clearSessionCookie()
                        SyncUploadResult.AuthRequired
                    }
                    408, 429 -> SyncUploadResult.Failure("HTTP ${response.code}", retryable = true)
                    in 400..499 -> SyncUploadResult.Failure("HTTP ${response.code}", retryable = false)
                    else -> SyncUploadResult.Failure("HTTP ${response.code}", retryable = true)
                }
            }
        } catch (e: IOException) {
            SyncUploadResult.Failure(e.message ?: "Network error", retryable = true)
        }
    }

    fun deleteAllTransactions(store: SyncStore): DeleteAllResult {
        val baseUrl = store.getApiBaseUrl()
        val session = currentSession(store) ?: return DeleteAllResult.AuthRequired

        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/transactions?confirm=all")
            .header("Accept", "application/json")
            .header("Cookie", session)
            .delete()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                when (response.code) {
                    200 -> {
                        val count = try {
                            JSONObject(rawBody).optInt("count", 0)
                        } catch (_: Exception) {
                            0
                        }
                        DeleteAllResult.Deleted(count)
                    }
                    401 -> {
                        rejectedSession = session
                        store.clearSessionCookie()
                        DeleteAllResult.AuthRequired
                    }
                    else -> DeleteAllResult.Failure("HTTP ${response.code}")
                }
            }
        } catch (e: IOException) {
            DeleteAllResult.Failure(e.message ?: "Network error")
        }
    }

    fun logout(store: SyncStore) {
        val baseUrl = store.getApiBaseUrl()
        val session = currentSession(store)
        if (session != null) {
            val request = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/auth/logout")
                .header("Accept", "application/json")
                .header("Cookie", session)
                .post("".toRequestBody(JSON_MEDIA))
                .build()
            runCatching { client.newCall(request).execute().close() }
        }
        store.clearSessionCookie()
        store.setAccountLabel(null)
        store.setAccountProvider(null)
        rejectedSession = null
    }

    /** Exchanges a 5-minute single-use OAuth handoff code from dogsearch://auth-callback for a session cookie. */
    fun exchangeAndroidAuthCode(store: SyncStore, code: String): String? {
        val baseUrl = store.getApiBaseUrl()
        val bodyJson = JSONObject().apply { put("code", code) }
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/auth/android-exchange")
            .header("Accept", "application/json")
            .post(bodyJson.toString().toRequestBody(JSON_MEDIA))
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val rawBody = response.body?.string().orEmpty()
                val obj = JSONObject(rawBody)
                val sessionCookie = obj.optString("sessionCookie", "").takeIf { it.isNotBlank() }
                    ?: return null
                val userObj = obj.optJSONObject("user")
                val label = userObj?.optString("email", "")?.takeIf { it.isNotBlank() }
                    ?: userObj?.optString("username", "")?.takeIf { it.isNotBlank() }?.let { "@$it" }
                    ?: userObj?.optString("name", "")?.takeIf { it.isNotBlank() }
                val provider = userObj?.optString("provider", "")?.takeIf { it.isNotBlank() }
                rejectedSession = null
                store.saveSessionCookie(sessionCookie)
                if (label != null) store.setAccountLabel(label)
                if (provider != null) store.setAccountProvider(provider)
                sessionCookie
            }
        } catch (_: Exception) {
            null
        }
    }

    /** Reads the currently signed-in account display label from /api/auth/me for Android Settings. */
    fun fetchAccountLabel(store: SyncStore): String? {
        val baseUrl = store.getApiBaseUrl()
        val session = currentSession(store) ?: return null
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/auth/me")
            .header("Accept", "application/json")
            .header("Cookie", session)
            .get()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val obj = JSONObject(response.body?.string().orEmpty())
                if (!obj.optBoolean("authenticated", false)) return null
                val userObj = obj.optJSONObject("user") ?: return null
                val label = userObj.optString("email", "").takeIf { it.isNotBlank() }
                    ?: userObj.optString("username", "").takeIf { it.isNotBlank() }?.let { "@$it" }
                    ?: userObj.optString("name", "").takeIf { it.isNotBlank() }
                val provider = userObj.optString("provider", "").takeIf { it.isNotBlank() }
                store.setAccountLabel(label)
                store.setAccountProvider(provider)
                label
            }
        } catch (_: Exception) {
            null
        }
    }

    /** Upgrades a 1-tap guest account to Username + Password so Android users can sync across devices. */
    fun upgradeGuestAccount(
        store: SyncStore,
        username: String,
        password: String
    ): Pair<Boolean, String> {
        val baseUrl = store.getApiBaseUrl()
        val session = currentSession(store) ?: return false to "กรุณาเข้าสู่ระบบก่อน"
        val bodyJson = JSONObject().apply {
            put("username", username.trim())
            put("password", password)
        }
        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/auth/upgrade")
            .header("Accept", "application/json")
            .header("Cookie", session)
            .post(bodyJson.toString().toRequestBody(JSON_MEDIA))
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                val obj = runCatching { JSONObject(rawBody) }.getOrNull()
                if (!response.isSuccessful) {
                    val msg = obj?.optString("error", "")?.takeIf { it.isNotBlank() }
                        ?: "บันทึกบัญชีไม่สำเร็จ (${response.code})"
                    return false to msg
                }
                val newCookie = response.headers("Set-Cookie")
                    .mapNotNull { findSessionCookie(it) }
                    .firstOrNull()
                if (newCookie != null) {
                    store.saveSessionCookie(newCookie)
                }
                val userObj = obj?.optJSONObject("user")
                val uname = userObj?.optString("username", "")?.takeIf { it.isNotBlank() }
                store.setAccountLabel(uname?.let { "@$it" } ?: username.trim())
                store.setAccountProvider("local")
                true to (newCookie ?: session)
            }
        } catch (e: IOException) {
            false to (e.message ?: "ต่ออินเทอร์เน็ตไม่ได้")
        }
    }

    /** Fetches today's budget + current month summary in one call for both Android widgets. */
    fun fetchWidgetSummary(store: SyncStore): WidgetSummarySnapshot? {
        val baseUrl = store.getApiBaseUrl()
        val session = currentSession(store) ?: return null

        val request = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/settings")
            .header("Accept", "application/json")
            .header("Cookie", session)
            .get()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                val rawBody = response.body?.string().orEmpty()
                when (response.code) {
                    200 -> {
                        val obj = JSONObject(rawBody)
                        obj.put("updated_at_ms", System.currentTimeMillis())
                        WidgetSummarySnapshot.fromJson(obj)
                    }
                    401 -> {
                        rejectedSession = session
                        store.clearSessionCookie()
                        null
                    }
                    else -> null
                }
            }
        } catch (_: Exception) {
            null
        }
    }
}
