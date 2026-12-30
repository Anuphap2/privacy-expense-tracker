package app.slipledger.android.service

import android.app.Notification
import android.content.Intent
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import app.slipledger.android.SlipLedgerApp
import app.slipledger.android.data.SlipLedgerApi
import app.slipledger.android.data.SyncLogEntry
import app.slipledger.android.data.SyncStore
import app.slipledger.android.data.SyncUploadResult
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
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val body = if (!bigText.isNullOrBlank()) bigText else text
        val postedAtMs = if (sbn.postTime > 0L) sbn.postTime else System.currentTimeMillis()

        val payload = BankNotificationParser.parseNotification(
            packageName = pkg,
            title = title,
            body = body,
            postedAtMs = postedAtMs
        ) ?: return

        serviceScope.launch {
            if (store.isRecentlySyncedTransfer(payload.type, payload.amount, payload.eventTimestampMs)) {
                return@launch
            }

            val apiBaseUrl = store.getApiBaseUrl()
            when (val res = SlipLedgerApi.postTransaction(apiBaseUrl, payload)) {
                is SyncUploadResult.Created -> {
                    store.recordSyncedTransfer(
                        type = payload.type,
                        amount = payload.amount,
                        timestampMs = payload.eventTimestampMs,
                        hash = payload.slipHash
                    )
                    store.appendSyncLog(
                        SyncLogEntry(
                            id = res.id,
                            source = "notification",
                            type = payload.type,
                            amount = payload.amount,
                            note = payload.note,
                            category = payload.category,
                            timestampMs = payload.eventTimestampMs
                        )
                    )
                    applicationContext.sendBroadcast(
                        Intent(SlipLedgerApp.ACTION_TRANSACTION_SYNCED)
                            .setPackage(applicationContext.packageName)
                    )
                }
                SyncUploadResult.Duplicate -> {
                    store.recordSyncedTransfer(
                        type = payload.type,
                        amount = payload.amount,
                        timestampMs = payload.eventTimestampMs,
                        hash = payload.slipHash
                    )
                }
                is SyncUploadResult.Failure -> {
                    // Fail silently without draining battery on tight retry loops
                }
            }
        }
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }
}
