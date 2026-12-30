package app.slipledger.android.data

/** Uploads one parsed transaction and keeps the local dedup list, log and pending queue in step. */
object TransactionUploader {

    fun upload(
        store: SyncStore,
        payload: ParsedTransactionPayload,
        source: String,
        queueIfUnsent: Boolean
    ): SyncUploadResult {
        val result = SlipLedgerApi.postTransaction(store.getApiBaseUrl(), payload)
        when (result) {
            is SyncUploadResult.Created -> {
                markSynced(store, payload)
                store.appendSyncLog(
                    SyncLogEntry(
                        id = result.id,
                        source = source,
                        type = payload.type,
                        amount = payload.amount,
                        note = payload.note,
                        category = payload.category,
                        timestampMs = payload.eventTimestampMs
                    )
                )
            }
            SyncUploadResult.Duplicate -> markSynced(store, payload)
            SyncUploadResult.AuthRequired -> if (queueIfUnsent) store.addPendingUpload(payload)
            is SyncUploadResult.Failure ->
                if (result.retryable && queueIfUnsent) store.addPendingUpload(payload)
        }
        return result
    }

    /** Sends everything waiting in the queue. Returns how many new transactions were created. */
    fun flushPending(store: SyncStore): Int {
        var created = 0
        for (payload in store.getPendingUploads()) {
            // The same transfer may have arrived from the other source in the meantime
            if (store.isRecentlySyncedTransfer(payload.type, payload.amount, payload.eventTimestampMs)) {
                store.removePendingUpload(payload.slipHash)
                continue
            }
            when (val result = upload(store, payload, SOURCE_PENDING, queueIfUnsent = false)) {
                is SyncUploadResult.Created -> {
                    created++
                    store.removePendingUpload(payload.slipHash)
                }
                SyncUploadResult.Duplicate -> store.removePendingUpload(payload.slipHash)
                SyncUploadResult.AuthRequired -> return created
                is SyncUploadResult.Failure -> {
                    if (result.retryable) return created
                    store.removePendingUpload(payload.slipHash)
                }
            }
        }
        return created
    }

    private fun markSynced(store: SyncStore, payload: ParsedTransactionPayload) {
        store.recordSyncedTransfer(
            type = payload.type,
            amount = payload.amount,
            timestampMs = payload.eventTimestampMs,
            hash = payload.slipHash
        )
    }

    const val SOURCE_NOTIFICATION = "notification"
    const val SOURCE_SLIP = "slip"
    const val SOURCE_PENDING = "pending"
}
