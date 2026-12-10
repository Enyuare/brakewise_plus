package com.ati.braketreadtool.ui

import java.util.Locale

/**
 * How a depth is shown to the technician.
 *
 * Tread depth is quoted in thirty-seconds of an inch across the US tyre
 * trade — wear bars, legal minimums and every published replacement figure
 * are all in 32nds — so a tool that only speaks millimeters forces a
 * conversion at exactly the moment someone is deciding whether a tyre passes.
 *
 * This is presentation only. Everything upstream — the wire protocol, the
 * encoder, the calibration record — stays in millimeters and counts, because
 * those are what the hardware actually measures and converting earlier would
 * mean carrying rounding into the stored calibration.
 */
enum class DepthUnit(val label: String) {
    MM("mm"),
    THIRTY_SECONDS("32nds"),
    ;

    /**
     * Formats [mm] for display.
     *
     * [precise] says whether the value came from the tool's full-resolution
     * SysEx report or from the 0.25 mm CC16 wire format, and it controls the
     * number of digits. Showing a quantized reading to three decimals would
     * claim precision the wire cannot carry.
     */
    fun format(mm: Double, precise: Boolean): String = when (this) {
        MM -> String.format(Locale.US, if (precise) "%.3f mm" else "%.2f mm", mm)
        THIRTY_SECONDS -> String.format(
            Locale.US,
            // One more decimal than mm looks like, because a 32nd is a
            // coarser unit: 0.01/32 is 0.0079 mm, still inside what the
            // encoder resolves (0.00195 mm), so the digit is real.
            if (precise) "%.2f/32" else "%.1f/32",
            toThirtySeconds(mm),
        )
    }

    /**
     * Formats [mm] snapped to [DISPLAY_STEP_MM], for the tread depth readout.
     *
     * The tool resolves about 0.002 mm and the sweep proved it repeatable to
     * 0.008 mm, so the precision is real -- but a tread depth is not quoted to
     * three decimals by anyone, and a readout that flickers through
     * 10.038 / 10.041 / 10.036 reads as instability rather than as precision.
     * Snapping to a quarter millimeter gives a number that holds still and
     * matches how the depth is written down.
     *
     * Only the display is snapped. The event log keeps the full value and the
     * raw counts, the calibration sweep fits unrounded counts, and the laser
     * estimate is formatted with [format] rather than this -- that card exists
     * to be compared against the tool, and rounding it would hide exactly the
     * disagreement it is there to show.
     */
    fun formatQuantized(mm: Double): String = when (this) {
        MM -> String.format(Locale.US, "%.2f mm", quantize(mm))
        THIRTY_SECONDS ->
            String.format(Locale.US, "%.1f/32", toThirtySeconds(quantize(mm)))
    }

    /** The unit shown when this one is toggled. */
    fun next(): DepthUnit = if (this == MM) THIRTY_SECONDS else MM

    companion object {
        /**
         * One thirty-second of an inch, in millimeters.
         *
         * Exact by definition: an inch is exactly 25.4 mm, so this is
         * 25.4 / 32 with no approximation involved.
         */
        const val MM_PER_THIRTY_SECOND = 25.4 / 32.0

        /**
         * Step the tread depth readout snaps to.
         *
         * Matches the granularity CC16 has always carried, so the number on
         * screen reads the same whether it came from the high-resolution
         * SysEx report or the legacy wire format -- but it is now a rounding
         * of a precise value rather than the precision limit it used to be.
         */
        const val DISPLAY_STEP_MM = 0.25

        fun quantize(mm: Double): Double =
            Math.round(mm / DISPLAY_STEP_MM) * DISPLAY_STEP_MM

        fun toThirtySeconds(mm: Double): Double = mm / MM_PER_THIRTY_SECOND

        fun fromName(name: String?): DepthUnit =
            entries.firstOrNull { it.name == name } ?: MM
    }
}
