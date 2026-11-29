package it.pokewhirlpool.reader

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var status: TextView
    private lateinit var list: LinearLayout
    private lateinit var toggle: Button
    private var pendingReject: String? = null
    private val refresher = object : Runnable {
        override fun run() {
            load()
            handler.postDelayed(this, 10_000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (16 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad, pad, pad)
        }
        val url = field(root, "Indirizzo del sito", Api.url(this), InputType.TYPE_TEXT_VARIATION_URI)
        val key = field(root, "Chiave (ADMIN_KEY)", Api.key(this), InputType.TYPE_TEXT_VARIATION_PASSWORD)
        button(root, "Salva e avvia") {
            Api.prefs(this).edit()
                .putString("url", url.text.toString().trim())
                .putString("key", key.text.toString().trim())
                .apply()
            start()
        }
        toggle = button(root, "") {
            if (Api.stopped(this)) start() else confirmStop()
        }
        label()
        button(root, "Consenti lettura notifiche") {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
        button(root, "Disattiva risparmio batteria") {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        }
        status = TextView(this)
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(status)
        root.addView(list)
        setContentView(ScrollView(this).apply {
            fitsSystemWindows = true
            addView(root)
        })
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
        if (Api.key(this).isNotEmpty() && !Api.stopped(this)) startForegroundService(Intent(this, OrderService::class.java))
        pendingReject = intent.getStringExtra(OrderService.EXTRA_ID)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pendingReject = intent.getStringExtra(OrderService.EXTRA_ID)
    }

    override fun onResume() {
        super.onResume()
        handler.post(refresher)
    }

    override fun onPause() {
        handler.removeCallbacks(refresher)
        super.onPause()
    }

    private fun field(parent: LinearLayout, label: String, value: String, type: Int): EditText {
        val input = EditText(this).apply {
            id = View.generateViewId()
            inputType = InputType.TYPE_CLASS_TEXT or type
            setText(value)
        }
        parent.addView(TextView(this).apply {
            text = label
            labelFor = input.id
        })
        parent.addView(input)
        return input
    }

    private fun button(parent: LinearLayout, label: String, action: () -> Unit): Button {
        val button = Button(this).apply {
            text = label
            setOnClickListener { action() }
        }
        parent.addView(button)
        return button
    }

    private fun label() {
        toggle.text = if (Api.stopped(this)) "Avvia servizio" else "Ferma servizio"
    }

    private fun start() {
        Api.setStopped(this, false)
        startForegroundService(Intent(this, OrderService::class.java))
        label()
        load()
    }

    private fun confirmStop() {
        AlertDialog.Builder(this)
            .setTitle("Fermare il servizio?")
            .setMessage("Niente avvisi, lettura dei pagamenti né accettazione automatica finché non lo riavvii. Gli ordini non accettati non arrivano in cucina.")
            .setPositiveButton("Ferma") { _, _ ->
                Api.setStopped(this, true)
                stopService(Intent(this, OrderService::class.java))
                label()
                load()
            }
            .setNegativeButton("Annulla", null)
            .show()
    }

    private fun listening(): Boolean {
        val enabled = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: ""
        return enabled.split(':').any { ComponentName.unflattenFromString(it)?.packageName == packageName }
    }

    private fun load() {
        if (Api.stopped(this)) {
            status.text = "Servizio fermo."
            list.removeAllViews()
            return
        }
        if (Api.key(this).isEmpty()) {
            status.text = "Inserisci la chiave e salva."
            return
        }
        thread {
            val result = runCatching { Api.orders(this) }
            runOnUiThread { if (!isFinishing) show(result) }
        }
    }

    private fun show(result: Result<List<JSONObject>>) {
        if (Api.stopped(this)) return
        val access = if (listening()) "" else "⚠️ Lettura notifiche non consentita.\n"
        val orders = result.getOrElse {
            status.text = "${access}Non collegato: ${it.message}"
            return
        }
        val unpaid = orders.filter { !it.optBoolean("paid") && it.optString("status") != "rejected" }
        status.text = access + if (unpaid.isEmpty()) "Nessun ordine da verificare." else "Da verificare: ${unpaid.size}"
        list.removeAllViews()
        for (order in unpaid) {
            val id = order.getString("id")
            list.addView(TextView(this).apply {
                text = "\n${describe(order)}"
                textSize = 16f
            })
            button(list, "Accetta") { send { Api.accept(this, id) } }
            button(list, "Rifiuta") { confirmReject(order) }
        }
        pendingReject?.let { id ->
            pendingReject = null
            val order = orders.firstOrNull { it.getString("id") == id }
            if (order == null || order.optString("status") == "rejected") status.text = "L'ordine non è più da rifiutare."
            else confirmReject(order)
        }
    }

    private fun describe(order: JSONObject): String {
        val method = if (order.optString("paymentMethod") == "paypal") "PayPal" else "Satispay"
        return "Ordine #${order.optInt("orderNumber")} · ${order.optString("customerName")}\n" +
            "€ ${order.optString("total")} · $method: ${order.optString("payerName")}"
    }

    private fun confirmReject(order: JSONObject) {
        val paid = if (order.optBoolean("paid")) "\n\nATTENZIONE: risulta già pagato." else ""
        AlertDialog.Builder(this)
            .setTitle("Rifiutare l'ordine?")
            .setMessage("${describe(order)}\n\nPartirà l'email di rifiuto.$paid")
            .setPositiveButton("Rifiuta") { _, _ -> send { Api.reject(this, order.getString("id")) } }
            .setNegativeButton("Annulla", null)
            .show()
    }

    private fun send(action: () -> Unit) {
        thread {
            val error = runCatching(action).exceptionOrNull()
            runOnUiThread {
                if (error != null) status.text = "Non riuscito: ${error.message}"
                else load()
            }
        }
    }
}
