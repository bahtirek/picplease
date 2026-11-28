package app.picplease.requester

import android.content.Context
import android.content.SharedPreferences

/** Remembers a stop that has not been answered yet, so restore sends it again (docs/mobile/requester.md). */
interface StopPending {
    fun get(): String?
    fun set(sessionId: String)
    fun clear()
}

class InMemoryStopPending : StopPending {
    private var sessionId: String? = null
    override fun get() = sessionId
    override fun set(sessionId: String) {
        this.sessionId = sessionId
    }
    override fun clear() {
        sessionId = null
    }
}

/** Private SharedPreferences; holds only the session id, never a token. */
class PrefsStopPending(private val prefs: SharedPreferences) : StopPending {
    constructor(context: Context) : this(context.getSharedPreferences("requester", Context.MODE_PRIVATE))

    override fun get(): String? = prefs.getString(KEY, null)
    override fun set(sessionId: String) {
        prefs.edit().putString(KEY, sessionId).apply()
    }
    override fun clear() {
        prefs.edit().remove(KEY).apply()
    }

    private companion object {
        const val KEY = "stopPending"
    }
}
