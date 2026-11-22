package app.picplease.core

/** Endpoints, timeouts, backoff, grace and fallback limits for one environment. */
data class AppConfig(
    val environment: Environment,
    /** API base, no trailing slash. REST calls go to `apiBaseUrl/<path>`. */
    val apiBaseUrl: String,
    /** WebSocket endpoint (`/ws`). */
    val realtimeUrl: String,
    /** Host of pairing links (`https://picplease.app/s/{session}#{secret}`; the secret is the fragment). */
    val linkHost: String = "picplease.app",
    val requestTimeoutMillis: Int = 15_000,
    /** Realtime reconnect backoff: first and largest delay, in seconds. */
    val reconnectMinDelaySeconds: Double = 1.0,
    val reconnectMaxDelaySeconds: Double = 30.0,
    /** How often the WebSocket pings; a missing pong drops the connection. */
    val pingIntervalSeconds: Long = 25,
    /** Grace the helper sends with Finish when the app goes to the background. */
    val finishGraceSeconds: Int = 30,
    /** Used until the server sends the real limits in the create or claim response. */
    val fallbackLimits: SessionLimits = SessionLimits.FALLBACK,
    /** Client-side image limits (not sent by the server). */
    val maxImageEdgePixels: Int = 2560,
    val jpegQuality: Int = 80,
) {
    enum class Environment {
        /** Local backend on port 3000, reached through `adb reverse tcp:3000 tcp:3000`. */
        DEBUG,
        /** Not set up yet: no staging server exists. Points at the local backend until it does. */
        STAGING,
        RELEASE,
    }

    companion object {
        fun make(environment: Environment): AppConfig = when (environment) {
            Environment.DEBUG, Environment.STAGING ->
                AppConfig(environment, "http://localhost:3000", "ws://localhost:3000/ws")
            Environment.RELEASE ->
                AppConfig(environment, "https://api.picplease.app", "wss://api.picplease.app/ws")
        }
    }
}
