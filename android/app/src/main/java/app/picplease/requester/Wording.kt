package app.picplease.requester

import app.picplease.core.ApiError

/** docs/mobile/ui-wording.md. Strings marked proposed there are not final yet. */
object Wording {
    const val NOBODY_SCANNED = "Nobody scanned"
    const val TRY_AGAIN = "Try again"
    fun stopQuestion(text: StopSheetText) = when (text) {
        StopSheetText.STILL_UPLOADING ->
            "Stop the session? Pics are still uploading. You'll keep the ones already received."
        StopSheetText.SOME_RECEIVED -> "Stop the session? You'll keep the pics already received."
        StopSheetText.NONE_RECEIVED -> "Stop the session? No pics received yet."
    }
    const val STOP = "Stop"
    const val KEEP_WAITING = "Keep waiting"
    fun received(n: Int) = if (n == 1) "1 photo received" else "$n photos received"

    // Proposed
    const val SHOW_THIS_CODE = "Ask them to scan this code"
    const val CANCEL = "Cancel"
    const val WAITING_FOR_PHOTOS = "They're taking your photos…"
    const val OPEN_PHOTOS = "Open Photos"
    const val DONE = "Done"
    const val SAVED_IN_APP = "Photo access is off, so photos are kept in the app."
    const val VIEW_IN_APP = "View photos kept in the app"
    const val REMOVE = "Remove"
    const val REMOVE_FAILED = "Couldn't remove that photo."

    fun message(error: ApiError) = when (error) {
        ApiError.NETWORK -> "No connection. Check your internet and try again."
        ApiError.RATE_LIMITED -> "Too many tries. Wait a minute and try again."
        else -> "Something went wrong. Try again."
    }
}
