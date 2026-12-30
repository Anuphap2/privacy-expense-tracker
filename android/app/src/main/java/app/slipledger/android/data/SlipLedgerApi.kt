package app.slipledger.android.data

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

    fun postTransaction(
        baseUrl: String,
        payload: ParsedTransactionPayload
    ): SyncUploadResult {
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
                    in 400..499 -> SyncUploadResult.Failure("HTTP ${response.code}", retryable = false)
                    else -> SyncUploadResult.Failure("HTTP ${response.code}", retryable = true)
                }
            }
        } catch (e: IOException) {
            SyncUploadResult.Failure(e.message ?: "Network error", retryable = true)
        }
    }
}
