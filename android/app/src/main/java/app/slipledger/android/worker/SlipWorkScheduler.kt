package app.slipledger.android.worker

import android.content.Context
import android.os.Build
import android.provider.MediaStore
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Battery-optimized always-on watcher for NEW images entering watched slip folders:
 * 1. Event-driven MediaStore ContentUriTrigger (0% CPU when idle; fires 0.5-3s after a bank saves a slip).
 * 2. Gentle 60-minute periodic safety net when battery is not low (metadata-only check, 0 MB OCR if no new image arrived).
 */
object SlipWorkScheduler {

    private const val UNIQUE_PERIODIC_WORK = "slipledger_periodic_folder_scan"
    private const val UNIQUE_CONTENT_TRIGGER_WORK = "slipledger_media_content_trigger"
    private const val UNIQUE_QUICK_CHECK_WORK = "slipledger_quick_new_check"
    private const val UNIQUE_PENDING_FLUSH_WORK = "slipledger_pending_flush"
    const val UNIQUE_MANUAL_SCAN_WORK = "slipledger_manual_folder_scan"

    fun scheduleBackgroundWatch(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)

        val periodicConstraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build()

        val periodic = PeriodicWorkRequestBuilder<SlipFolderScanWorker>(60, TimeUnit.MINUTES)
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
            .setTriggerContentUpdateDelay(500, TimeUnit.MILLISECONDS)
            .setTriggerContentMaxDelay(3, TimeUnit.SECONDS)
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

    /** Immediate check, started by the picture observer in SlipLedgerApp or when the app opens. */
    fun enqueueQuickNewCheck(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = OneTimeWorkRequestBuilder<SlipFolderScanWorker>()
            .setConstraints(constraints)
            .setInputData(workDataOf(SlipFolderScanWorker.KEY_MANUAL to false))
            .apply {
                // Before Android 12 an expedited job needs a permanent notification, so leave it a normal job there
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                }
            }
            .build()

        // Runs after a check already in progress, which may have listed the folder before this slip was saved
        wm.enqueueUniqueWork(
            UNIQUE_QUICK_CHECK_WORK,
            ExistingWorkPolicy.APPEND_OR_REPLACE,
            request
        )
    }

    /** Sends queued transactions as soon as the phone is online, even when no slip folder is watched. */
    fun enqueuePendingFlush(context: Context) {
        val request = OneTimeWorkRequestBuilder<SlipFolderScanWorker>()
            .setConstraints(
                Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            )
            .setInputData(workDataOf(SlipFolderScanWorker.KEY_FLUSH_ONLY to true))
            .setInitialDelay(15, TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()

        WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
            UNIQUE_PENDING_FLUSH_WORK,
            ExistingWorkPolicy.REPLACE,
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
