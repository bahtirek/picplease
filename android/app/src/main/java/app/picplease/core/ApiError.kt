package app.picplease.core

/** What screens react to. Never a raw status number (docs/mobile/core.md). */
enum class ApiError {
    /** No connection, timeout, DNS, TLS and similar transport failures. */
    NETWORK,
    /** 401 `UNAUTHORIZED`, or no stored token for the role the call needs. */
    UNAUTHORIZED,
    /** 404 `NOT_FOUND` (also a wrong pairing secret). */
    NOT_FOUND,
    /** 409 `ALREADY_CLAIMED`. */
    ALREADY_CLAIMED,
    /** 409 `SESSION_FINISHED`. */
    SESSION_FINISHED,
    /** 410 `SESSION_GONE`: revoked, expired or closed. */
    SESSION_GONE,
    /** 429 `UPLOAD_LIMIT_REACHED`: the in-flight limit is full. */
    UPLOAD_LIMIT_REACHED,
    /** 429 `RATE_LIMITED`, or any other 429. */
    RATE_LIMITED,
    /** 400 `INVALID_REQUEST`, and other 4xx answers. */
    INVALID_REQUEST,
    /** 5xx. */
    SERVER,
    /** A 2xx body that does not decode. */
    MALFORMED;

    companion object {
        /** Maps an error answer. The `code` wins; the status is the fallback when the body has none. */
        fun from(status: Int, body: String): ApiError {
            val code = runCatching { ApiJson.decodeFromString(ErrorBody.serializer(), body).code }.getOrNull()
            when (code) {
                "UNAUTHORIZED" -> return UNAUTHORIZED
                "NOT_FOUND" -> return NOT_FOUND
                "ALREADY_CLAIMED" -> return ALREADY_CLAIMED
                "SESSION_FINISHED" -> return SESSION_FINISHED
                "SESSION_GONE" -> return SESSION_GONE
                "UPLOAD_LIMIT_REACHED" -> return UPLOAD_LIMIT_REACHED
                "RATE_LIMITED" -> return RATE_LIMITED
                "INVALID_REQUEST" -> return INVALID_REQUEST
                "INTERNAL_ERROR" -> return SERVER
            }
            return when (status) {
                401 -> UNAUTHORIZED
                404 -> NOT_FOUND
                410 -> SESSION_GONE
                429 -> RATE_LIMITED
                in 400..499 -> INVALID_REQUEST
                else -> SERVER
            }
        }
    }
}

/** Thrown by `ApiClient`. Callers switch on `error`. */
class ApiException(val error: ApiError) : Exception(error.name)
