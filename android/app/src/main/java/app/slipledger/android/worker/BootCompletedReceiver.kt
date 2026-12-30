package app.slipledger.android.worker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import app.slipledger.android.data.SyncStore

class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val store = SyncStore.getInstance(context)
        if (store.getWatchedFolders().isNotEmpty()) {
            store.setFolderWatchEnabled(true)
            SlipWorkScheduler.scheduleBackgroundWatch(context)
        }
    }
}
