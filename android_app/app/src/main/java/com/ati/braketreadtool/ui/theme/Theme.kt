package com.ati.braketreadtool.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * The ATI tokens the custom components draw with. Material's scheme has no
 * slot for a lit ground, a glass panel's two gradient stops or a reading
 * well, so they live here; the Material scheme below is derived from the same
 * values so stock components (the calibration dialogs) match.
 */
@Immutable
data class AtiColors(
    val isDark: Boolean,
    val groundTop: Color,
    val ground: Color,
    val glowA: Color,
    val glowB: Color,
    val panelA: Color,
    val panelB: Color,
    val surface2: Color,
    val surface3: Color,
    val well: Color,
    val hairline: Color,
    val line: Color,
    val ink: Color,
    val ink2: Color,
    val dim: Color,
    /** Filled primary buttons (ATI CTA blue); white text sits on it at AA. */
    val accent: Color,
    /** Highlights, interactive text and focus (ATI Light Blue). */
    val highlight: Color,
    val ok: Color,
    val warn: Color,
    val bad: Color,
    val badFill: Color,
    val reserved: Color,
    val shadow: Color,
)

private val DarkAti = AtiColors(
    isDark = true,
    groundTop = NavyGroundTop,
    ground = NavyGround,
    glowA = AtiDarkBlue.copy(alpha = 0.55f),
    glowB = AtiCta.copy(alpha = 0.28f),
    panelA = NavyPanelA,
    panelB = NavyPanelB,
    surface2 = NavySurface2,
    surface3 = NavySurface3,
    well = NavyWell,
    hairline = NavyHairline,
    line = NavyLine,
    ink = NavyInk,
    ink2 = NavyInk2,
    dim = NavyDim,
    accent = AtiCta,
    highlight = AtiLightBlue,
    ok = OkGreen,
    warn = WarnAmber,
    bad = BadRedInk,
    badFill = BadRedFill,
    reserved = ReservedOrange,
    shadow = Color.Black.copy(alpha = 0.35f),
)

private val LightAti = AtiColors(
    isDark = false,
    groundTop = SteelGroundTop,
    ground = SteelGround,
    glowA = AtiLightBlue.copy(alpha = 0.16f),
    glowB = AtiCta.copy(alpha = 0.10f),
    panelA = SteelPanelA,
    panelB = SteelPanelB,
    surface2 = SteelSurface2,
    surface3 = SteelSurface3,
    well = SteelWell,
    hairline = SteelHairline,
    line = SteelLine,
    ink = SteelInk,
    ink2 = SteelInk2,
    dim = SteelDim,
    accent = AtiCta,
    highlight = AtiCta,
    ok = OkGreenDeep,
    warn = WarnAmberDeep,
    bad = BadRedFill,
    badFill = BadRedFill,
    reserved = ReservedOrangeDeep,
    shadow = AtiDarkBlue.copy(alpha = 0.14f),
)

val LocalAtiColors = staticCompositionLocalOf { DarkAti }

/** Shorthand for the ATI tokens: `Ati.colors.highlight`. */
object Ati {
    val colors: AtiColors
        @Composable get() = LocalAtiColors.current
}

private val AtiDarkScheme = darkColorScheme(
    // Light Blue, not the CTA blue, because TextButtons, sliders and switches
    // draw text and thumbs in `primary`, and CTA blue on navy is only 3.7:1.
    primary = AtiLightBlue,
    onPrimary = Color(0xFF03182C),
    primaryContainer = AtiDarkBlue,
    onPrimaryContainer = Color.White,
    secondary = AtiCta,
    onSecondary = Color.White,
    secondaryContainer = NavySurface3,
    onSecondaryContainer = NavyInk,
    tertiary = AtiLightBlue,
    background = NavyGround,
    onBackground = NavyInk,
    surface = NavySurface,
    onSurface = NavyInk,
    surfaceVariant = NavySurface2,
    onSurfaceVariant = NavyInk2,
    surfaceTint = NavySurface,
    surfaceContainerLowest = NavyGround,
    surfaceContainerLow = NavySurface,
    surfaceContainer = NavySurface,
    surfaceContainerHigh = NavySurface2,
    surfaceContainerHighest = NavySurface3,
    // `outline` doubles as the dim caption color throughout the dialogs.
    outline = NavyDim,
    outlineVariant = Color(0xFF1E3550),
    error = BadRedInk,
    onError = Color(0xFF03182C),
    scrim = Color(0xCC010409),
)

private val AtiLightScheme = lightColorScheme(
    primary = AtiCta,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD6ECFA),
    onPrimaryContainer = AtiNavy,
    secondary = AtiDarkBlue,
    onSecondary = Color.White,
    secondaryContainer = SteelSurface3,
    onSecondaryContainer = SteelInk,
    tertiary = AtiCta,
    background = SteelGround,
    onBackground = SteelInk,
    surface = SteelSurface,
    onSurface = SteelInk,
    surfaceVariant = SteelSurface2,
    onSurfaceVariant = SteelInk2,
    surfaceTint = SteelSurface,
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color.White,
    surfaceContainer = SteelSurface2,
    surfaceContainerHigh = Color.White,
    surfaceContainerHighest = SteelSurface2,
    outline = SteelDim,
    outlineVariant = SteelSurface3,
    error = BadRedFill,
    onError = Color.White,
)

// DOC-1002 5: rounded rectangles, a large radius on panels and a smaller one
// on controls.
private val AtiShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

/**
 * Semantic indicator colors. They live outside the Material scheme because
 * their meaning is fixed by the tool (red lasers, green receiving) while their
 * luminance has to flip with the theme to stay legible.
 */
data class StatusColors(
    val receiving: Color,
    val portOpen: Color,
    val detected: Color,
    val lasersOn: Color,
    val reserved: Color,
)

private fun AtiColors.status() = StatusColors(
    receiving = ok,
    portOpen = highlight,
    detected = warn,
    lasersOn = bad,
    reserved = reserved,
)

val LocalStatusColors = staticCompositionLocalOf { DarkAti.status() }

@Composable
fun ATIBrakeTreadToolTheme(
    darkTheme: Boolean = true,
    content: @Composable () -> Unit
) {
    // No dynamic color: this is an instrument, and wallpaper-derived schemes
    // tint the surfaces the indicators sit on, making red/green status hard to
    // pick out at a glance.
    val ati = if (darkTheme) DarkAti else LightAti
    CompositionLocalProvider(
        LocalAtiColors provides ati,
        LocalStatusColors provides ati.status(),
    ) {
        MaterialTheme(
            colorScheme = if (darkTheme) AtiDarkScheme else AtiLightScheme,
            typography = Typography,
            shapes = AtiShapes,
            content = content
        )
    }
}
