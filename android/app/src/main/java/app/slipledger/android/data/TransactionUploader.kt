package app.slipledger.android.data

import android.content.Context
import app.slipledger.android.service.SyncNotifier
import app.slipledger.android.widget.WidgetUpdater

/** Uploads one parsed transaction and keeps the local dedup list, log, notifications and pending queue in step. */
object TransactionUploader {

    private val uploadLock = Any()

    fun upload(
        context: Context,
        store: SyncStore,
        payload: ParsedTransactionPayload,
        source: String,
        queueIfUnsent: Boolean,
        notifyUser: Boolean = true
    ): SyncUploadResult = synchronized(uploadLock) {
        val dedupSource = if (source == SOURCE_NOTIFICATION) SOURCE_NOTIFICATION else SOURCE_SLIP
        // Serialized source-aware check: prevents notification + slip double-recording
        // while allowing rapid consecutive transfers from the same bank account.
        if (store.isDuplicateTransfer(dedupSource, payload.type, payload.amount, payload.eventTimestampMs, payload.slipHash)) {
            return@synchronized SyncUploadResult.Duplicate
        }

        val result = SlipLedgerApi.postTransaction(store, payload, dedupSource)
        when (result) {
            is SyncUploadResult.Created -> {
                markSynced(store, payload, dedupSource)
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
                if (notifyUser) {
                    SyncNotifier.notifyRecorded(context, payload, source)
                }
                WidgetUpdater.refreshAllAsync(context)
            }
            SyncUploadResult.Duplicate -> markSynced(store, payload, dedupSource)
            SyncUploadResult.AuthRequired -> {
                if (queueIfUnsent) store.addPendingUpload(payload)
                if (notifyUser) SyncNotifier.notifyAuthRequired(context, payload.amount)
            }
            is SyncUploadResult.Failure -> {
                if (result.retryable && queueIfUnsent) store.addPendingUpload(payload)
                if (notifyUser) SyncNotifier.notifyFailure(context, payload.amount, result.retryable, result.message)
            }
        }
        result
    }

    /** Sends everything waiting in the queue. Returns how many new transactions were created. */
    fun flushPending(context: Context, store: SyncStore): Int = synchronized(uploadLock) {
        var created = 0
        for (payload in store.getPendingUploads()) {
            when (val result = upload(context, store, payload, SOURCE_PENDING, queueIfUnsent = false, notifyUser = true)) {
                is SyncUploadResult.Created -> {
                    created++
                    store.removePendingUpload(payload.slipHash)
                }
                SyncUploadResult.Duplicate -> store.removePendingUpload(payload.slipHash)
                SyncUploadResult.AuthRequired -> return@synchronized created
                is SyncUploadResult.Failure -> {
                    if (result.retryable) return@synchronized created
                    store.removePendingUpload(payload.slipHash)
                }
            }
        }
        created
    }

    private fun markSynced(store: SyncStore, payload: ParsedTransactionPayload, source: String) {
        store.recordSyncedTransfer(
            type = payload.type,
            amount = payload.amount,
            timestampMs = payload.eventTimestampMs,
            hash = payload.slipHash,
            source = source
        )
    }

    const val SOURCE_NOTIFICATION = "notification"
    const val SOURCE_SLIP = "slip"
    const val SOURCE_PENDING = "pending"
}
