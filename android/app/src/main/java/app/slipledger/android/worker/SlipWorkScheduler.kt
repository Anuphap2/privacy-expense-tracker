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
 * Battery-optimized scheduler:
 * 1. Event-driven MediaStore ContentUriTrigger (0% CPU when idle; fires 5-30s after a bank saves a slip).
 * 2. Gentle 1-hour periodic safety net with requiresBatteryNotLow=true and CONNECTED network constraint.
 */
object SlipWorkScheduler {

    private const val UNIQUE_PERIODIC_WORK = "slipledger_periodic_folder_scan"
    private const val UNIQUE_CONTENT_TRIGGER_WORK = "slipledger_media_content_trigger"
    const val UNIQUE_MANUAL_SCAN_WORK = "slipledger_manual_folder_scan"

    fun scheduleBackgroundWatch(context: Context) {
        val wm = WorkManager.getInstance(context.applicationContext)

        val periodicConstraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build()

        val periodic = PeriodicWorkRequestBuilder<SlipFolderScanWorker>(1, TimeUnit.HOURS)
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
            .setTriggerContentUpdateDelay(5, TimeUnit.SECONDS)
            .setTriggerContentMaxDelay(30, TimeUnit.SECONDS)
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

    fun enqueueManualScan(context: Context): UUID {
        val wm = WorkManager.getInstance(context.applicationContext)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = OneTimeWorkRequestBuilder<SlipFolderScanWorker>()
            .setConstraints(constraints)
            .setInputData(workDataOf(SlipFolderScanWorker.KEY_MANUAL to true))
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
    }
}
