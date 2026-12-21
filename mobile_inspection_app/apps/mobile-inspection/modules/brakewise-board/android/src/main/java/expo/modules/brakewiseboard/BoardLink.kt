package expo.modules.brakewiseboard

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.util.Log
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface

/**
 * The BrakeWise Plus tool on its USB network (CDC-NCM): the tool is
 * `192.168.7.1` and hands the tablet an address by DHCP. Firmware 3.7.0+
 * talks UDP on port 5005 (`BoardUdp`, docs/BRAKEWISE_PLUS_INTERFACE.md).
 * Keep in step with `ios/Board.swift`.
 *
 * The tool's network has no internet, so Android never makes it the default
 * network: the module requests it (Android starts DHCP on a USB Ethernet link
 * only when an app asks for it) and binds the UDP socket to it. Ported from
 * the BrakeWise Plus prototype's `BoardCameraSource.kt`.
 */
internal object BoardLink {
  private const val TAG = "BrakeWiseBoard"

  @Volatile private var boardNetwork: Network? = null
  private var connectivity: ConnectivityManager? = null
  private val callbacks = mutableListOf<ConnectivityManager.NetworkCallback>()

  private class BoardNetworkCallback : ConnectivityManager.NetworkCallback() {
    override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
      if (linkProperties.linkAddresses.any { isBoardAddress(it.address) }) {
        if (boardNetwork != network) Log.i(TAG, "Board network ${linkProperties.interfaceName}")
        boardNetwork = network
      } else if (boardNetwork == network) {
        boardNetwork = null
      }
    }

    override fun onLost(network: Network) {
      if (boardNetwork == network) boardNetwork = null
    }
  }

  /** Requests the tool's network. Idempotent; the request lasts for the app's life. */
  @Synchronized
  fun start(context: Context) {
    if (connectivity != null) return
    val manager = context.applicationContext
      .getSystemService(ConnectivityManager::class.java) ?: return
    connectivity = manager
    // Ethernet on most devices; newer connectivity modules (e.g. an onn
    // Android 14 tablet) offer USB NCM links as TRANSPORT_USB.
    val transports = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      listOf(NetworkCapabilities.TRANSPORT_ETHERNET, NetworkCapabilities.TRANSPORT_USB)
    } else {
      listOf(NetworkCapabilities.TRANSPORT_ETHERNET)
    }
    for (transport in transports) {
      val request = NetworkRequest.Builder()
        .addTransportType(transport)
        .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        .build()
      val callback = BoardNetworkCallback()
      try {
        manager.requestNetwork(request, callback)
        callbacks += callback
      } catch (error: RuntimeException) {
        Log.w(TAG, "requestNetwork transport=$transport failed", error)
      }
    }
  }

  @Synchronized
  fun stop() {
    val manager = connectivity ?: return
    for (callback in callbacks) {
      try {
        manager.unregisterNetworkCallback(callback)
      } catch (error: IllegalArgumentException) {
        Log.w(TAG, "Network callback already unregistered", error)
      }
    }
    callbacks.clear()
    connectivity = null
    boardNetwork = null
  }

  /**
   * Whether the tablet has the tool's network. Sends nothing; nothing
   * contacts the tool until this is true.
   */
  fun isLinkUp(): Boolean = boardNetwork != null || hasBoardInterfaceAddress()

  // The UDP link (fw 3.7.0+) is in BoardUdp.kt.

  /** The tool's network, when Android offers it; sockets are bound to it. */
  fun network(): Network? = boardNetwork

  private fun hasBoardInterfaceAddress(): Boolean =
    try {
      NetworkInterface.getNetworkInterfaces()?.toList().orEmpty().any { networkInterface ->
        networkInterface.isUp &&
          networkInterface.inetAddresses.toList().any { isBoardAddress(it) }
      }
    } catch (error: java.net.SocketException) {
      Log.w(TAG, "Could not list network interfaces", error)
      false
    }

  private fun isBoardAddress(address: InetAddress): Boolean {
    if (address !is Inet4Address) return false
    val bytes = address.address
    return (bytes[0].toInt() and 0xFF) == 192 &&
      (bytes[1].toInt() and 0xFF) == 168 &&
      (bytes[2].toInt() and 0xFF) == 7
  }
}
