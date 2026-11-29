package it.pokewhirlpool.reader

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import kotlin.concurrent.thread

class PaymentListener : NotificationListenerService() {
    // Solo queste app: nessun'altra notifica viene letta o lascia il telefono
    private val methods = mapOf(
        "com.satispay.customer" to "satispay",
        "com.paypal.android.p2pmobile" to "paypal",
    )

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val method = methods[sbn.packageName] ?: return
        if (Api.stopped(applicationContext)) return
        val notification = sbn.notification
        if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val extras = notification.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
        if (title.isEmpty() && text.isEmpty()) return

        Api.enqueue(applicationContext, JSONObject()
            .put("method", method)
            .put("title", title.take(1000))
            .put("text", text.take(1000))
            .put("key", sbn.key.take(1000))
            .put("postedAt", if (notification.`when` > 0) notification.`when` else sbn.postTime))
        // Se non parte ora, OrderService riprova
        thread { runCatching { Api.flush(applicationContext) } }
    }
}
