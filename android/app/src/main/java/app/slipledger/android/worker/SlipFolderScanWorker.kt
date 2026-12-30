package app.slipledger.android.worker

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import app.slipledger.android.SlipLedgerApp
import app.slipledger.android.data.SlipLedgerApi
import app.slipledger.android.data.SyncLogEntry
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
import app.slipledger.android.ocr.FilenameTimestampParser
import app.slipledger.android.ocr.OnDeviceSlipOcrSession
import app.slipledger.android.ocr.SlipTextParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Battery-friendly background slip folder scanner:
 * - Queries DocumentsContract metadata ONLY (zero file stream opens for old/seen files).
 * - Filters strictly by chosen `sinceMonth` and `seenFileKeys` before opening TessBaseAPI.
 * - If 0 new slips are found, returns in milliseconds with 0 MB native OCR allocation.
 * - Releases TessBaseAPI native heap immediately in `use {}` when batch finishes.
 */
class SlipFolderScanWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    private data class CandidateDoc(
        val key: String,
        val uri: Uri,
        val name: String,
        val lastModifiedMs: Long
    )

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = SyncStore.getInstance(applicationContext)
        val isManual = inputData.getBoolean(KEY_MANUAL, false)
        val rearmTrigger = inputData.getBoolean(KEY_REARM_TRIGGER, false)

        try {
            if (!isManual && !store.isFolderWatchEnabled()) {
                return@withContext Result.success()
            }

            val folders = store.getWatchedFolders()
            if (folders.isEmpty()) {
                return@withContext Result.success()
            }

            val sinceMonth = store.getSinceMonth()
            val sinceMs = FilenameTimestampParser.startOfMonthBangkokMs(sinceMonth)
            val seenKeys = store.getSeenFileKeys()
            val maxBatch = if (isManual) MAX_MANUAL_BATCH else MAX_BACKGROUND_BATCH

            val candidates = mutableListOf<CandidateDoc>()
            for (folder in folders) {
                val treeUri = runCatching { Uri.parse(folder.uriString) }.getOrNull() ?: continue
                collectCandidatesFast(treeUri, sinceMs, seenKeys, candidates)
            }

            store.setLastScanTimestampMs(System.currentTimeMillis())

            if (candidates.isEmpty()) {
                return@withContext Result.success(
                    workDataOf(OUT_SCANNED to 0, OUT_CREATED to 0, OUT_DUPLICATES to 0)
                )
            }

            // Process newest slips first so recent expenses always appear immediately
            candidates.sortByDescending { it.lastModifiedMs }
            val batch = candidates.take(maxBatch)

            var createdCount = 0
            var duplicateCount = 0
            val newlySeenKeys = mutableListOf<String>()
            val apiBaseUrl = store.getApiBaseUrl()

            OnDeviceSlipOcrSession.open(applicationContext)?.use { ocrSession ->
                for ((index, doc) in batch.withIndex()) {
                    if (isStopped) break

                    setProgress(
                        workDataOf(
                            PROGRESS_CURRENT to (index + 1),
                            PROGRESS_TOTAL to batch.size,
                            PROGRESS_NAME to doc.name
                        )
                    )

                    val ocrText = ocrSession.readTextFromUri(applicationContext, doc.uri)
                    if (ocrText.isNullOrBlank()) {
                        newlySeenKeys.add(doc.key)
                        continue
                    }

                    val parsed = SlipTextParser.parseSlipText(
                        rawText = ocrText,
                        fallbackTimestampMs = doc.lastModifiedMs
                    )
                    if (parsed == null) {
                        newlySeenKeys.add(doc.key)
                        continue
                    }

                    // Cross-source dedup: skip if BankNotificationListenerService already saved this transfer
                    if (store.isRecentlySyncedTransfer(parsed.type, parsed.amount, parsed.eventTimestampMs)) {
                        duplicateCount++
                        newlySeenKeys.add(doc.key)
                        continue
                    }

                    when (val res = SlipLedgerApi.postTransaction(apiBaseUrl, parsed)) {
                        is SyncUploadResult.Created -> {
                            createdCount++
                            newlySeenKeys.add(doc.key)
                            store.recordSyncedTransfer(
                                type = parsed.type,
                                amount = parsed.amount,
                                timestampMs = parsed.eventTimestampMs,
                                hash = parsed.slipHash
                            )
                            store.appendSyncLog(
                                SyncLogEntry(
                                    id = res.id,
                                    source = "slip",
                                    type = parsed.type,
                                    amount = parsed.amount,
                                    note = parsed.note,
                                    category = parsed.category,
                                    timestampMs = parsed.eventTimestampMs
                                )
                            )
                        }
                        SyncUploadResult.Duplicate -> {
                            duplicateCount++
                            newlySeenKeys.add(doc.key)
                            store.recordSyncedTransfer(
                                type = parsed.type,
                                amount = parsed.amount,
                                timestampMs = parsed.eventTimestampMs,
                                hash = parsed.slipHash
                            )
                        }
                        is SyncUploadResult.Failure -> {
                            // Do NOT mark as seen if retryable network error, so next run retries cleanly
                            if (!res.retryable) {
                                newlySeenKeys.add(doc.key)
                            }
                        }
                    }
                }
            }

            if (newlySeenKeys.isNotEmpty()) {
                store.markFilesSeen(newlySeenKeys)
            }

            if (createdCount > 0) {
                applicationContext.sendBroadcast(
                    Intent(SlipLedgerApp.ACTION_TRANSACTION_SYNCED).setPackage(applicationContext.packageName)
                )
            }

            Result.success(
                workDataOf(
                    OUT_SCANNED to batch.size,
                    OUT_CREATED to createdCount,
                    OUT_DUPLICATES to duplicateCount
                )
            )
        } finally {
            if (rearmTrigger && store.isFolderWatchEnabled() && store.getWatchedFolders().isNotEmpty()) {
                SlipWorkScheduler.armMediaContentTrigger(applicationContext)
            }
        }
    }

    /**
     * Fast metadata-only DocumentsContract cursor walk (max depth 2).
     * Avoids slow DocumentFile.listFiles() per-file IPC overhead on 3,000+ file folders!
     */
    private fun collectCandidatesFast(
        treeUri: Uri,
        sinceMs: Long,
        seenKeys: Set<String>,
        out: MutableList<CandidateDoc>
    ) {
        val rootDocId = runCatching { DocumentsContract.getTreeDocumentId(treeUri) }.getOrNull() ?: return
        walkDirectory(treeUri, rootDocId, sinceMs, seenKeys, out, depth = 0)
    }

    private fun walkDirectory(
        treeUri: Uri,
        parentDocId: String,
        sinceMs: Long,
        seenKeys: Set<String>,
        out: MutableList<CandidateDoc>,
        depth: Int
    ) {
        if (depth > MAX_FOLDER_DEPTH) return
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
            DocumentsContract.Document.COLUMN_SIZE
        )

        val subDirs = mutableListOf<String>()
        try {
            applicationContext.contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
                val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                val modIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                val sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)

                while (cursor.moveToNext()) {
                    val docId = if (idIdx >= 0) cursor.getString(idIdx) else continue
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx).orEmpty() else continue
                    if (name.startsWith(".")) continue

                    val mime = if (mimeIdx >= 0) cursor.getString(mimeIdx).orEmpty() else ""
                    if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        if (depth < MAX_FOLDER_DEPTH) subDirs.add(docId)
                        continue
                    }

                    val isImg = mime.startsWith("image/") || FilenameTimestampParser.isSupportedImageName(name)
                    if (!isImg) continue

                    val size = if (sizeIdx >= 0) cursor.getLong(sizeIdx) else 1L
                    if (size == 0L) continue

                    val lastModified = if (modIdx >= 0) cursor.getLong(modIdx) else 0L
                    val filenameTs = FilenameTimestampParser.extractTimestampFromFilename(name)
                    val effectiveTs = when {
                        lastModified > 0L -> lastModified
                        filenameTs != null -> filenameTs
                        else -> System.currentTimeMillis()
                    }

                    // Strict start-month cutoff: skips thousands of old slips with zero disk I/O
                    if (effectiveTs < sinceMs) continue

                    val stableKey = "${parentDocId}::$name::$size"
                    if (seenKeys.contains(stableKey)) continue

                    val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
                    out.add(
                        CandidateDoc(
                            key = stableKey,
                            uri = docUri,
                            name = name,
                            lastModifiedMs = effectiveTs
                        )
                    )
                }
            }
        } catch (_: SecurityException) {
            // Folder permission revoked; skip cleanly without crashing
        } catch (_: Exception) {
            // Skip unreadable subtree
        }

        for (subId in subDirs) {
            walkDirectory(treeUri, subId, sinceMs, seenKeys, out, depth + 1)
        }
    }

    companion object {
        const val KEY_MANUAL = "manual"
        const val KEY_REARM_TRIGGER = "rearm_trigger"
        const val PROGRESS_CURRENT = "progress_current"
        const val PROGRESS_TOTAL = "progress_total"
        const val PROGRESS_NAME = "progress_name"
        const val OUT_SCANNED = "out_scanned"
        const val OUT_CREATED = "out_created"
        const val OUT_DUPLICATES = "out_duplicates"

        private const val MAX_FOLDER_DEPTH = 2
        private const val MAX_BACKGROUND_BATCH = 12
        private const val MAX_MANUAL_BATCH = 100
    }
}
