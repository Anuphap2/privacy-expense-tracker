package app.slipledger.android

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import app.slipledger.android.data.SyncStore
import app.slipledger.android.worker.SlipWorkScheduler

class SlipLedgerApp : Application() {

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()

        val store = SyncStore.getInstance(this)
        if (store.getWatchedFolders().isNotEmpty()) {
            store.setFolderWatchEnabled(true)
            SlipWorkScheduler.scheduleBackgroundWatch(this)
        }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java) ?: return
            val syncChannel = NotificationChannel(
                CHANNEL_AUTO_SYNC,
                "บันทึกอัตโนมัติ",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "แจ้งเตือนเงียบเมื่อบันทึกยอดจากแจ้งเตือนธนาคารหรือสลิปสำเร็จ"
                setShowBadge(false)
            }
            manager.createNotificationChannel(syncChannel)
        }
    }

    companion object {
        const val CHANNEL_AUTO_SYNC = "slipledger_auto_sync"
        const val ACTION_TRANSACTION_SYNCED = "app.slipledger.android.TRANSACTION_SYNCED"
    }
}
