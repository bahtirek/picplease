package app.picplease.core

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.emitAll

/** Online or not. Stores and view models depend on this interface so tests can drive it. */
interface ConnectivityMonitoring {
    val isOnline: Boolean
    /** Current value first, then changes once they have held for the debounce time. */
    fun observe(): Flow<Boolean>
}

/** `NetworkCallback` on the default network. "Online" means validated internet; it does not prove the API is up. */
class ConnectivityMonitor(context: Context, private val debounceMillis: Long = 500) : ConnectivityMonitoring {
    private val manager = context.getSystemService(ConnectivityManager::class.java)
    private val online = MutableStateFlow(currentlyOnline())

    init {
        manager.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                online.value = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            }

            override fun onLost(network: Network) {
                online.value = false
            }
        })
    }

    override val isOnline: Boolean get() = online.value

    @OptIn(FlowPreview::class)
    override fun observe(): Flow<Boolean> = debounced(online, debounceMillis)

    private fun currentlyOnline(): Boolean {
        val caps = manager.getNetworkCapabilities(manager.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    companion object {
        /** The first value at once; later values only once they held for `millis`, and only when they changed. */
        @OptIn(FlowPreview::class)
        fun debounced(source: StateFlow<Boolean>, millis: Long): Flow<Boolean> = flow {
            val first = source.value
            emit(first)
            emitAll(source.drop(1).debounce(millis))
        }.distinctUntilChanged()
    }
}
