package expo.modules.brakewiseboard

/**
 * The tool's button and connection, from the UDP link's `TREAD` readings
 * (20 per second, `{"mm":…,"button":N,…}`; `button` counts the presses since
 * the tool started, each rise is one press).
 *
 * While this runs, the app's HELLO carries ` E`, so the tool leaves the press
 * to the app instead of switching the lens. It runs only while JS observes the
 * module's events, i.e. while the capture or tread depth screen is open. Keep
 * in step with `ios/BoardEventStream.swift`.
 */
internal class BoardEventStream(private val emit: (Map<String, Any>) -> Unit) {
  private var running = false

  @Synchronized
  fun start() {
    if (running) return
    running = true
    BoardUdp.eventSink = emit
    BoardUdp.acquire(events = true)
  }

  @Synchronized
  fun stop() {
    if (!running) return
    running = false
    BoardUdp.release(events = true)
  }
}
