package app.slipledger.android.data

import android.content.Context
import app.slipledger.android.service.SyncNotifier
import app.slipledger.android.widget.WidgetUpdater
import app.slipledger.android.worker.SlipWorkScheduler

/** Uploads parsed transactions and keeps the dedup list, log, notifications and pending queue in step. */
object TransactionUploader {

    /** Held for one transaction at a time, so a new bank alert never waits for a whole queue. */
    private val uploadLock = Any()
    private val flushLock = Any()

    /**
     * @param announce shows a notification for this transaction, first "saving" and then the result.
     * Turn it off for large batches and send one summary at the end instead.
     */
    fun upload(
        context: Context,
        store: SyncStore,
        payload: ParsedTransactionPayload,
        source: String,
        announce: Boolean = true
    ): SyncUploadResult {
        val dedupSource = if (source == SOURCE_NOTIFICATION) SOURCE_NOTIFICATION else SOURCE_SLIP
        if (isKnown(store, payload, dedupSource)) return SyncUploadResult.Duplicate

        val showSaving = announce && source != SOURCE_PENDING && SlipLedgerApi.hasSession(store)
        if (showSaving) SyncNotifier.notifySaving(context, payload)

        val result = synchronized(uploadLock) {
            // Checked again under the lock: the same transfer may just have arrived from the other source
            if (isKnown(store, payload, dedupSource)) {
                SyncUploadResult.Duplicate
            } else {
                SlipLedgerApi.postTransaction(store, payload, dedupSource).also {
                    if (it is SyncUploadResult.Created || it == SyncUploadResult.Duplicate) {
                        markSynced(store, payload, dedupSource)
                    }
                }
            }
        }

        when (result) {
            is SyncUploadResult.Created -> {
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
                if (announce) {
                    SyncNotifier.notifyRecorded(context, payload, source)
                    WidgetUpdater.refreshAllAsync(context)
                }
            }
            SyncUploadResult.Duplicate -> if (showSaving) SyncNotifier.cancel(context, payload)
            SyncUploadResult.AuthRequired -> if (source != SOURCE_PENDING) {
                store.addPendingUpload(payload)
                SyncNotifier.cancel(context, payload)
                SyncNotifier.notifyAuthRequired(context, store.getPendingUploads())
            }
            is SyncUploadResult.Failure -> when {
                !result.retryable -> SyncNotifier.notifyRejected(context, payload)
                // Queued ones were announced the first time, so failing again stays quiet
                source != SOURCE_PENDING -> {
                    store.addPendingUpload(payload)
                    if (announce) SyncNotifier.notifyQueued(context, payload)
                    SlipWorkScheduler.enqueuePendingFlush(context)
                }
            }
        }
        return result
    }

    /** Sends everything waiting in the queue. Returns how many new transactions were created. */
    fun flushPending(context: Context, store: SyncStore): Int = synchronized(flushLock) {
        val waiting = store.getPendingUploads()
        val announceEach = waiting.size <= MAX_SINGLE_NOTIFICATIONS
        val created = mutableListOf<ParsedTransactionPayload>()
        for (payload in waiting) {
            val result = upload(context, store, payload, SOURCE_PENDING, announce = announceEach)
            if (result is SyncUploadResult.Created) created.add(payload)
            val isStuck = result == SyncUploadResult.AuthRequired ||
                (result is SyncUploadResult.Failure && result.retryable)
            if (isStuck) break
            store.removePendingUpload(payload.slipHash)
            // It was announced as waiting, and it turns out to be saved already
            if (result == SyncUploadResult.Duplicate) SyncNotifier.cancel(context, payload)
        }
        if (!announceEach && created.isNotEmpty()) {
            for (payload in created) SyncNotifier.cancel(context, payload)
            SyncNotifier.notifyBatch(context, created)
            WidgetUpdater.refreshAllAsync(context)
        }
        if (store.getPendingUploads().isEmpty()) SyncNotifier.cancelWaiting(context)
        created.size
    }

    /**
     * Source-aware check: a bank alert and a slip for the same transfer count once, while quick
     * repeat transfers from the same source are all kept.
     */
    private fun isKnown(store: SyncStore, payload: ParsedTransactionPayload, source: String): Boolean =
        store.isDuplicateTransfer(source, payload.type, payload.amount, payload.eventTimestampMs, payload.slipHash)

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

    /** More than this at once is announced as one summary instead of a burst. */
    const val MAX_SINGLE_NOTIFICATIONS = 3
}
