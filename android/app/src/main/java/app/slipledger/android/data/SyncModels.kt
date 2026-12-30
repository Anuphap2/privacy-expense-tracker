package app.slipledger.android.data

data class WatchedFolderItem(
    val uriString: String,
    val displayName: String,
    val addedAtMs: Long
)

data class SyncLogEntry(
    val id: String,
    val source: String, // "notification" | "slip"
    val type: String, // "expense" | "income"
    val amount: Double,
    val note: String,
    val category: String,
    val timestampMs: Long
)

data class ParsedTransactionPayload(
    val amount: Double,
    val type: String, // "expense" | "income"
    val category: String,
    val note: String,
    val slipHash: String,
    val transactionDateIso: String,
    val eventTimestampMs: Long
)

sealed class SyncUploadResult {
    data class Created(val id: String) : SyncUploadResult()
    data object Duplicate : SyncUploadResult()
    data class Failure(val message: String, val retryable: Boolean) : SyncUploadResult()
}
