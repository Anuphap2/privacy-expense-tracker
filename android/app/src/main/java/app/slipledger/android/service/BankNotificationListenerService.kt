package app.slipledger.android.service

import android.app.Notification
import android.content.ComponentName
import android.content.Intent
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import app.slipledger.android.SlipLedgerApp
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
import app.slipledger.android.data.TransactionUploader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * 100% OS-event-driven Thai bank notification listener.
 * - Consumes 0% CPU when idle (no polling timers, no wake locks).
 * - Filters non-bank packages in O(1) before reading extras.
 * - Cancels its IO CoroutineScope in onDestroy() to guarantee zero memory/job leaks.
 */
class BankNotificationListenerService : NotificationListenerService() {

    private val serviceJob = SupervisorJob()
    private val serviceScope = CoroutineScope(serviceJob + Dispatchers.IO)

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return

        // Fast O(1) filter before allocating any notification text
        val pkg = sbn.packageName ?: return
        if (!BankNotificationParser.isSupportedBankPackage(pkg)) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val store = SyncStore.getInstance(applicationContext)
        if (!store.isNotificationAutoSyncEnabled()) return

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TITLE_BIG)?.toString()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotEmpty() } }
            ?.lastOrNull()
        val body = listOfNotNull(
            bigText?.trim()?.takeIf { it.isNotEmpty() },
            text?.trim()?.takeIf { it.isNotEmpty() },
            textLines
        ).distinct().joinToString("\n").ifBlank { null }
        val postedAtMs = if (sbn.postTime > 0L) sbn.postTime else System.currentTimeMillis()

        val payload = BankNotificationParser.parseNotification(
            packageName = pkg,
            title = title,
            body = body,
            postedAtMs = postedAtMs
        )
        if (payload == null) {
            Log.d(TAG, "Ignored non-transaction notification from $pkg")
            return
        }

        serviceScope.launch {
            // This transfer goes first; anything still waiting from earlier follows
            val result = TransactionUploader.upload(
                applicationContext,
                store,
                payload,
                TransactionUploader.SOURCE_NOTIFICATION
            )
            Log.i(TAG, "Processed notification from $pkg -> ${result::class.simpleName}")
            if (result is SyncUploadResult.Created) announceSync()
            if (result !is SyncUploadResult.Failure) sendWaiting(store)
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        serviceScope.launch { sendWaiting(SyncStore.getInstance(applicationContext)) }
    }

    private fun sendWaiting(store: SyncStore) {
        if (store.getPendingUploads().isEmpty()) return
        if (TransactionUploader.flushPending(applicationContext, store) > 0) announceSync()
    }

    private fun announceSync() {
        applicationContext.sendBroadcast(
            Intent(SlipLedgerApp.ACTION_TRANSACTION_SYNCED).setPackage(applicationContext.packageName)
        )
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        // Ask Android OS to rebind automatically if Samsung One UI drops the service in background
        runCatching {
            requestRebind(ComponentName(this, BankNotificationListenerService::class.java))
        }
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val TAG = "BankNotifListener"
    }
}
