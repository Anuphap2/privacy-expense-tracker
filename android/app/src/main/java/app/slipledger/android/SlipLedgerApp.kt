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
                CHANNEL_AUTO_SYNC_V2,
                "ผลการจดสลิปอัตโนมัติ",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "แจ้งเตือนเมื่อ DogSearch จดยอดจากแจ้งเตือนธนาคารหรือสลิปสำเร็จ หรือยังส่งไม่สำเร็จ"
                setShowBadge(true)
            }
            manager.createNotificationChannel(syncChannel)
        }
    }

    companion object {
        const val CHANNEL_AUTO_SYNC = "slipledger_auto_sync"
        const val CHANNEL_AUTO_SYNC_V2 = "slipledger_auto_sync_v2"
        const val ACTION_TRANSACTION_SYNCED = "app.slipledger.android.TRANSACTION_SYNCED"
    }
}
