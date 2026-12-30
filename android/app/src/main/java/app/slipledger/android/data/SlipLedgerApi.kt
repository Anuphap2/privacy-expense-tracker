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
 * Signs requests with the session the user opened on the web tab.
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

    private fun currentSession(baseUrl: String): String? {
        val header = runCatching { CookieManager.getInstance().getCookie(baseUrl) }.getOrNull()
        return findSessionCookie(header)?.takeIf { it != rejectedSession }
    }

    fun hasSession(baseUrl: String): Boolean = currentSession(baseUrl) != null

    fun postTransaction(
        baseUrl: String,
        payload: ParsedTransactionPayload
    ): SyncUploadResult {
        val session = currentSession(baseUrl) ?: return SyncUploadResult.AuthRequired

        val bodyJson = JSONObject().apply {
            put("amount", payload.amount)
            put("type", payload.type)
            put("category", payload.category)
            put("note", payload.note)
            put("slip_hash", payload.slipHash)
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

    fun deleteAllTransactions(baseUrl: String): DeleteAllResult {
        val session = currentSession(baseUrl) ?: return DeleteAllResult.AuthRequired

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
                        DeleteAllResult.AuthRequired
                    }
                    else -> DeleteAllResult.Failure("HTTP ${response.code}")
                }
            }
        } catch (e: IOException) {
            DeleteAllResult.Failure(e.message ?: "Network error")
        }
    }

    fun logout(baseUrl: String) {
        val session = currentSession(baseUrl)
        if (session != null) {
            val request = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/auth/logout")
                .header("Accept", "application/json")
                .header("Cookie", session)
                .post("".toRequestBody(JSON_MEDIA))
                .build()
            runCatching { client.newCall(request).execute().close() }
        }
        rejectedSession = null
    }
}
