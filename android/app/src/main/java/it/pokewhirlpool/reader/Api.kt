package it.pokewhirlpool.reader

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

object Api {
    const val DEFAULT_URL = "https://poke-whp.onrender.com"
    private const val MAX_QUEUE = 100
    private val queueLock = Any()
    private val sendLock = Any()

    fun prefs(context: Context) = context.getSharedPreferences("reader", Context.MODE_PRIVATE)
    fun url(context: Context) = prefs(context).getString("url", DEFAULT_URL)!!.trim().trimEnd('/')
    fun key(context: Context) = prefs(context).getString("key", "")!!.trim()
    // "Ferma servizio": resta fermo finché non lo si riavvia a mano
    fun stopped(context: Context) = prefs(context).getBoolean("stopped", false)
    fun setStopped(context: Context, value: Boolean) = prefs(context).edit().putBoolean("stopped", value).apply()

    /** Restituisce codice HTTP e corpo. Solo HTTPS: la chiave non viaggia mai in chiaro. */
    private fun call(context: Context, method: String, path: String, body: JSONObject? = null): Pair<Int, String> {
        val base = url(context)
        if (!base.startsWith("https://")) throw IOException("L'indirizzo deve iniziare con https://")
        val connection = URL(base + path).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Authorization", "Bearer ${key(context)}")
            connection.requestMethod = method   // PATCH: accettato da Android, non dalla JVM desktop
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = connection.responseCode
            val stream = if (code < 400) connection.inputStream else connection.errorStream
            return code to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            connection.disconnect()
        }
    }

    private fun check(response: Pair<Int, String>): String {
        if (response.first == 401) throw IOException("Chiave non valida")
        if (response.first !in 200..299) throw IOException("Errore del server (${response.first})")
        return response.second
    }

    fun orders(context: Context): List<JSONObject> {
        val array = JSONArray(check(call(context, "GET", "/api/orders")))
        return (0 until array.length()).map { array.getJSONObject(it) }
    }

    fun accept(context: Context, id: String) {
        check(call(context, "PATCH", "/api/orders/$id/paid"))
    }

    fun reject(context: Context, id: String) {
        check(call(context, "PATCH", "/api/orders/$id/reject", JSONObject().put("reason", "")))
    }

    private fun queue(context: Context): MutableList<String> {
        val array = JSONArray(prefs(context).getString("queue", "[]"))
        return MutableList(array.length()) { array.getString(it) }
    }

    private fun saveQueue(context: Context, items: List<String>) {
        prefs(context).edit().putString("queue", JSONArray(items).toString()).apply()
    }

    fun enqueue(context: Context, payment: JSONObject) = synchronized(queueLock) {
        saveQueue(context, (queue(context) + payment.toString()).takeLast(MAX_QUEUE))
    }

    /** Invia i pagamenti in coda; al primo errore si ferma e riprova al giro successivo. */
    fun flush(context: Context) = synchronized(sendLock) {
        while (true) {
            val next = synchronized(queueLock) { queue(context).firstOrNull() } ?: return@synchronized
            val code = call(context, "POST", "/api/payments", JSONObject(next)).first
            // 400: il server non lo accetterà mai, non va ritentato
            if (code !in 200..299 && code != 400) return@synchronized
            synchronized(queueLock) { saveQueue(context, queue(context).apply { remove(next) }) }
        }
    }
}
