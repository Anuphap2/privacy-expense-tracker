package app.slipledger.android

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import app.slipledger.android.data.SyncStore
import app.slipledger.android.worker.SlipWorkScheduler

class SlipLedgerApp : Application() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val checkNewSlips = Runnable {
        if (SyncStore.getInstance(this).getWatchedFolders().isNotEmpty()) {
            SlipWorkScheduler.enqueueQuickNewCheck(this)
        }
    }

    /**
     * Sees a new picture right away for as long as the process lives. The bank notification listener keeps
     * it alive most of the time; the WorkManager trigger in SlipWorkScheduler covers the rest.
     */
    private val pictureObserver = object : ContentObserver(mainHandler) {
        override fun onChange(selfChange: Boolean) {
            mainHandler.removeCallbacks(checkNewSlips)
            mainHandler.postDelayed(checkNewSlips, NEW_PICTURE_DEBOUNCE_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()

        val store = SyncStore.getInstance(this)
        if (store.getWatchedFolders().isNotEmpty()) {
            store.setFolderWatchEnabled(true)
            SlipWorkScheduler.scheduleBackgroundWatch(this)
        }
        runCatching {
            contentResolver.registerContentObserver(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                true,
                pictureObserver
            )
        }
    }

    private fun createNotificationChannels() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        // Pops up on screen but stays silent, because the bank app has just made a sound for the same transfer
        val recorded = NotificationChannel(
            CHANNEL_RECORDED,
            "จดรายการแล้ว",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "เด้งบอกทันทีเมื่อจดยอดจากแจ้งเตือนธนาคารหรือสลิป"
            setSound(null, null)
            enableVibration(false)
        }
        val problems = NotificationChannel(
            CHANNEL_PROBLEMS,
            "รายการที่ยังไม่ได้จด",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "บอกเมื่อต้องเข้าสู่ระบบใหม่ หรือส่งไม่สำเร็จ"
        }
        manager.createNotificationChannels(listOf(recorded, problems))
        for (oldChannel in OLD_CHANNELS) manager.deleteNotificationChannel(oldChannel)
    }

    companion object {
        // Android ignores changes to an existing channel, so new settings need a new id
        const val CHANNEL_RECORDED = "slipledger_recorded_v3"
        const val CHANNEL_PROBLEMS = "slipledger_problems_v3"
        private val OLD_CHANNELS = listOf("slipledger_auto_sync", "slipledger_auto_sync_v2")

        const val ACTION_TRANSACTION_SYNCED = "app.slipledger.android.TRANSACTION_SYNCED"
        private const val NEW_PICTURE_DEBOUNCE_MS = 600L
    }
}
