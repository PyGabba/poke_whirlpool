package it.pokewhirlpool.reader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class OrderService : Service() {
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private lateinit var notifications: NotificationManager
    private val lock = Any()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        notifications = getSystemService(NotificationManager::class.java)
        notifications.createNotificationChannel(
            NotificationChannel(SERVICE, "Servizio", NotificationManager.IMPORTANCE_LOW))
        notifications.createNotificationChannel(
            NotificationChannel(ORDERS, "Nuovi ordini", NotificationManager.IMPORTANCE_HIGH))
        val ongoing = status("In ascolto degli ordini")
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(STATUS_ID, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(STATUS_ID, ongoing)
        }
        worker.scheduleWithFixedDelay({ poll() }, 0, 10, TimeUnit.SECONDS)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Api.stopped(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        val id = intent?.getStringExtra(EXTRA_ID)
        if (intent?.action == ACCEPT && id != null) worker.execute {
            try {
                Api.accept(this, id)
            } catch (e: Exception) {
                synchronized(lock) {
                    if (!Api.stopped(this)) notifications.notify(STATUS_ID, status("Accettazione non riuscita: ${e.message}"))
                }
                forget(id)   // la notifica dell'ordine torna con i suoi pulsanti
            }
            poll()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        worker.shutdownNow()
        if (Api.stopped(this)) synchronized(lock) {
            notifications.cancelAll()
            shown().edit().clear().apply()   // al riavvio gli ordini da verificare avvisano di nuovo
        }
        super.onDestroy()
    }

    private fun shown() = getSharedPreferences("shown", Context.MODE_PRIVATE)

    private fun forget(id: String) {
        shown().edit().remove(id).apply()
    }

    private fun poll() {
        if (Api.stopped(this)) return
        // Un errore non deve fermare il ciclo, né l'invio dei pagamenti bloccare la lettura ordini
        val sendError = runCatching { Api.flush(this) }.exceptionOrNull()
        val orders = runCatching { Api.orders(this) }
        // Fermato durante la richiesta: nessuna notifica deve ricomparire
        synchronized(lock) {
            if (Api.stopped(this)) return
            orders.onSuccess {
                update(it)
                notifications.notify(STATUS_ID, status(
                    if (sendError == null) "In ascolto degli ordini" else "Pagamenti in attesa di invio"))
            }.onFailure { notifications.notify(STATUS_ID, status("Non collegato: ${it.message}")) }
        }
    }

    private fun update(orders: List<JSONObject>) {
        val previous = shown().all
        val current = mutableMapOf<String, String>()
        for (order in orders) {
            val id = order.getString("id")
            val paid = order.optBoolean("paid")
            val status = order.optString("status")
            // Pagati e già archiviati, o rifiutati: non c'è più niente da fare
            if (status == "rejected" || (status == "done" && paid)) continue
            val state = if (!paid) "unpaid" else if (order.optBoolean("autoPaid")) "auto" else "paid"
            current[id] = state
            if (previous[id] != state) notifications.notify(id.hashCode(), orderNotification(order, id, state, id in previous))
        }
        (previous.keys - current.keys).forEach { notifications.cancel(it.hashCode()) }
        shown().edit().clear().apply { current.forEach { putString(it.key, it.value) } }.apply()
    }

    private fun orderNotification(order: JSONObject, id: String, state: String, update: Boolean): Notification {
        val method = if (order.optString("paymentMethod") == "paypal") "PayPal" else "Satispay"
        val result = when (state) {
            "auto" -> "✅ Accettato automaticamente"
            "paid" -> "✅ Pagato"
            else -> "Da verificare"
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), FLAGS)
        val builder = Notification.Builder(this, ORDERS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Ordine #${order.optInt("orderNumber")} · ${order.optString("customerName")}")
            .setContentText("€ ${order.optString("total")} · $method ${order.optString("payerName")} · $result")
            .setContentIntent(open)
            .setOnlyAlertOnce(update)
        if (state == "unpaid") {
            val accept = Intent(this, OrderService::class.java).setAction(ACCEPT)
                .setData(Uri.parse("order:$id")).putExtra(EXTRA_ID, id)
            // Il rifiuto passa dall'app, che chiede conferma: parte un'email al cliente
            val reject = Intent(this, MainActivity::class.java)
                .setData(Uri.parse("order:$id")).putExtra(EXTRA_ID, id)
            builder.addAction(action("Accetta", PendingIntent.getService(this, 0, accept, FLAGS)))
            builder.addAction(action("Rifiuta", PendingIntent.getActivity(this, 1, reject, FLAGS)))
        }
        return builder.build()
    }

    private fun action(label: String, intent: PendingIntent) =
        Notification.Action.Builder(null, label, intent).build()

    private fun status(text: String): Notification = Notification.Builder(this, SERVICE)
        .setSmallIcon(android.R.drawable.ic_popup_sync)
        .setContentTitle("Poke Reader")
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), FLAGS))
        .build()

    companion object {
        const val EXTRA_ID = "orderId"
        private const val ACCEPT = "accept"
        private const val SERVICE = "service"
        private const val ORDERS = "orders"
        private const val STATUS_ID = 1
        private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    }
}
