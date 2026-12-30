package app.slipledger.android.worker

import android.content.Context
import android.provider.MediaStore
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Battery-optimized always-on watcher for NEW images entering watched slip folders:
 * 1. Event-driven MediaStore ContentUriTrigger (0% CPU when idle; fires 2-10s after a bank saves a slip).
 * 2. Gentle 15-minute periodic safety net (metadata-only check, 0 MB OCR if no new image arrived).
 */
object SlipWorkScheduler {

    private const val UNIQUE_PERIODIC_WORK = "slipledger_periodic_folder_scan"
    private const val UNIQUE_CONTENT_TRIGGER_WORK = "slipledger_media_content_trigger"
    private const val UNIQUE_QUICK_CHECK_WORK = "slipledger_quick_new_check"
    const val UNIQUE_MANUAL_SCAN_WORK = "slipledger_manual_folder_scan"

    fun scheduleBackgroundWatch(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)

        val periodicConstraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val periodic = PeriodicWorkRequestBuilder<SlipFolderScanWorker>(15, TimeUnit.MINUTES)
            .setConstraints(periodicConstraints)
            .setInputData(workDataOf(SlipFolderScanWorker.KEY_MANUAL to false))
            .build()

        wm.enqueueUniquePeriodicWork(
            UNIQUE_PERIODIC_WORK,
            ExistingPeriodicWorkPolicy.UPDATE,
            periodic
        )

        armMediaContentTrigger(context)
    }

    fun armMediaContentTrigger(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)
        val triggerConstraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .addContentUriTrigger(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true)
            .setTriggerContentUpdateDelay(2, TimeUnit.SECONDS)
            .setTriggerContentMaxDelay(10, TimeUnit.SECONDS)
            .build()

        val triggerWork = OneTimeWorkRequestBuilder<SlipFolderScanWorker>()
            .setConstraints(triggerConstraints)
            .setInputData(
                workDataOf(
                    SlipFolderScanWorker.KEY_MANUAL to false,
                    SlipFolderScanWorker.KEY_REARM_TRIGGER to true
                )
            )
            .build()

        wm.enqueueUniqueWork(
            UNIQUE_CONTENT_TRIGGER_WORK,
            ExistingWorkPolicy.REPLACE,
            triggerWork
        )
    }

    /** Lightweight immediate check triggered by foreground ContentObserver or app resume. */
    fun enqueueQuickNewCheck(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = OneTimeWorkRequestBuilder<SlipFolderScanWorker>()
            .setConstraints(constraints)
            .setInputData(workDataOf(SlipFolderScanWorker.KEY_MANUAL to false))
            .build()

        wm.enqueueUniqueWork(
            UNIQUE_QUICK_CHECK_WORK,
            ExistingWorkPolicy.KEEP,
            request
        )
    }

    fun enqueueManualScan(context: Context, importCurrentMonth: Boolean = false): UUID {
        val wm = WorkManager.getInstance(context.applicationContext)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = OneTimeWorkRequestBuilder<SlipFolderScanWorker>()
            .setConstraints(constraints)
            .setInputData(
                workDataOf(
                    SlipFolderScanWorker.KEY_MANUAL to true,
                    SlipFolderScanWorker.KEY_IMPORT_CURRENT_MONTH to importCurrentMonth
                )
            )
            .build()

        wm.enqueueUniqueWork(
            UNIQUE_MANUAL_SCAN_WORK,
            ExistingWorkPolicy.REPLACE,
            request
        )
        return request.id
    }

    fun cancelBackgroundWatch(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)
        wm.cancelUniqueWork(UNIQUE_PERIODIC_WORK)
        wm.cancelUniqueWork(UNIQUE_CONTENT_TRIGGER_WORK)
        wm.cancelUniqueWork(UNIQUE_QUICK_CHECK_WORK)
    }
}
