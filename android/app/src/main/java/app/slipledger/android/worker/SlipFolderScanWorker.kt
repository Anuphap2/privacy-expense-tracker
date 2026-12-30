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
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
import app.slipledger.android.data.TransactionUploader
import app.slipledger.android.ocr.FilenameTimestampParser
import app.slipledger.android.ocr.OnDeviceSlipOcrSession
import app.slipledger.android.ocr.SlipTextParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
        val size: Long,
        val lastModifiedMs: Long
    )

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = SyncStore.getInstance(applicationContext)
        val isManual = inputData.getBoolean(KEY_MANUAL, false)
        val importCurrentMonth = inputData.getBoolean(KEY_IMPORT_CURRENT_MONTH, false)
        val rearmTrigger = inputData.getBoolean(KEY_REARM_TRIGGER, false)

        try {
            // Serialize manual, periodic, and MediaStore trigger workers so two scans never
            // OCR and upload the same slip folder simultaneously.
            scanMutex.withLock {
                runScanLocked(store, isManual, importCurrentMonth)
            }
        } finally {
            if (rearmTrigger && store.getWatchedFolders().isNotEmpty()) {
                SlipWorkScheduler.armMediaContentTrigger(applicationContext)
            }
        }
    }

    private suspend fun runScanLocked(
        store: SyncStore,
        isManual: Boolean,
        importCurrentMonth: Boolean
    ): Result {
        // Without a session every upload fails, so do not spend battery on OCR
        if (!SlipLedgerApi.hasSession(store)) {
            return Result.success(workDataOf(OUT_AUTH_REQUIRED to true))
        }
        val flushedCount = TransactionUploader.flushPending(applicationContext, store)
        if (flushedCount > 0) {
            notifySynced()
        }

        val folders = store.getWatchedFolders()
        if (folders.isEmpty()) {
            return Result.success()
        }

        val monthStartMs = FilenameTimestampParser.startOfMonthBangkokMs(SyncStore.currentBangkokMonth())
        // Normal auto-watch only reads NEW images arriving after watching started (or last wipe).
        // Explicit "นำเข้าสลิปเดือนนี้" reads all slips from the start of the current Bangkok month.
        val baselineMs = if (importCurrentMonth) {
            monthStartMs
        } else {
            store.getWatchBaselineMs().let { existing ->
                if (existing > 0L) existing else {
                    val now = System.currentTimeMillis()
                    if (folders.any { it.addedAtMs <= 0L }) {
                        store.setWatchBaselineMs(now)
                        now
                    } else {
                        0L
                    }
                }
            }
        }

        val seenKeys = store.getSeenFileKeys()
        val maxBatch = if (isManual || importCurrentMonth) MAX_MANUAL_BATCH else MAX_BACKGROUND_BATCH

        val rawCandidates = mutableListOf<CandidateDoc>()
        for (folder in folders) {
            val treeUri = runCatching { Uri.parse(folder.uriString) }.getOrNull() ?: continue
            val folderCutoffMs = if (importCurrentMonth) {
                monthStartMs
            } else {
                maxOf(folder.addedAtMs, baselineMs) - NEW_FILE_GRACE_MS
            }
            collectCandidatesFast(treeUri, folderCutoffMs, seenKeys, rawCandidates)
        }

        store.setLastScanTimestampMs(System.currentTimeMillis())

        if (rawCandidates.isEmpty()) {
            return Result.success(
                workDataOf(OUT_SCANNED to 0, OUT_CREATED to flushedCount, OUT_DUPLICATES to 0)
            )
        }

        // Deduplicate identical files discovered through overlapping watched folders
        val seenNameSize = HashSet<String>(rawCandidates.size)
        val candidates = rawCandidates
            .sortedByDescending { it.lastModifiedMs }
            .filter { doc -> seenNameSize.add("${doc.name.lowercase()}::${doc.size}") }

        val batch = candidates.take(maxBatch)

        var createdCount = 0
        var duplicateCount = 0
        var authRequired = false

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
                    store.markFilesSeen(listOf(doc.key))
                    continue
                }

                val parsed = SlipTextParser.parseSlipText(
                    rawText = ocrText,
                    fallbackTimestampMs = doc.lastModifiedMs
                )
                if (parsed == null) {
                    store.markFilesSeen(listOf(doc.key))
                    continue
                }

                // Cross-source dedup: skip if BankNotificationListenerService already saved this transfer
                if (store.isDuplicateTransfer(
                        TransactionUploader.SOURCE_SLIP,
                        parsed.type,
                        parsed.amount,
                        parsed.eventTimestampMs,
                        parsed.slipHash
                    )
                ) {
                    duplicateCount++
                    store.markFilesSeen(listOf(doc.key))
                    continue
                }

                val result = TransactionUploader.upload(
                    applicationContext,
                    store,
                    parsed,
                    TransactionUploader.SOURCE_SLIP,
                    queueIfUnsent = false
                )
                when (result) {
                    is SyncUploadResult.Created -> {
                        createdCount++
                        store.markFilesSeen(listOf(doc.key))
                    }
                    SyncUploadResult.Duplicate -> {
                        duplicateCount++
                        store.markFilesSeen(listOf(doc.key))
                    }
                    // Leave the file unseen so it is read again after signing in
                    SyncUploadResult.AuthRequired -> authRequired = true
                    is SyncUploadResult.Failure -> {
                        // Do NOT mark as seen if retryable network error, so next run retries cleanly
                        if (!result.retryable) {
                            store.markFilesSeen(listOf(doc.key))
                        }
                    }
                }
                if (authRequired) break
            }
        }

        if (createdCount > 0) {
            notifySynced()
        }

        return Result.success(
            workDataOf(
                OUT_SCANNED to batch.size,
                OUT_CREATED to createdCount + flushedCount,
                OUT_DUPLICATES to duplicateCount,
                OUT_AUTH_REQUIRED to authRequired
            )
        )
    }

    private fun notifySynced() {
        applicationContext.sendBroadcast(
            Intent(SlipLedgerApp.ACTION_TRANSACTION_SYNCED).setPackage(applicationContext.packageName)
        )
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
                            size = size,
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
        private val scanMutex = Mutex()

        const val KEY_MANUAL = "manual"
        const val KEY_IMPORT_CURRENT_MONTH = "import_current_month"
        const val KEY_REARM_TRIGGER = "rearm_trigger"
        const val PROGRESS_CURRENT = "progress_current"
        const val PROGRESS_TOTAL = "progress_total"
        const val PROGRESS_NAME = "progress_name"
        const val OUT_SCANNED = "out_scanned"
        const val OUT_CREATED = "out_created"
        const val OUT_DUPLICATES = "out_duplicates"
        const val OUT_AUTH_REQUIRED = "out_auth_required"

        private const val MAX_FOLDER_DEPTH = 2
        private const val MAX_BACKGROUND_BATCH = 12
        private const val MAX_MANUAL_BATCH = 100
        private const val NEW_FILE_GRACE_MS = 10_000L
    }
}
