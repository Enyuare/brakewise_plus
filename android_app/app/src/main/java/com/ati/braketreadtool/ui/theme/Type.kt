package com.ati.braketreadtool.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import com.ati.braketreadtool.R

// One family, IBM Plex Sans, on a short ladder of sizes where each size means
// one thing wherever it appears (caption 12, body 14, title 16, reading 24,
// command 40), so the eye learns the screen once. Weight separates emphasis
// within a size. No tracked uppercase. Plex Mono is kept for raw traffic and
// for numbers that must not shift width as they change.

val PlexSans = FontFamily(
    Font(R.font.plex_sans_regular, FontWeight.Normal),
    Font(R.font.plex_sans_medium, FontWeight.Medium),
    Font(R.font.plex_sans_semibold, FontWeight.SemiBold),
    Font(R.font.plex_sans_bold, FontWeight.Bold),
)

val PlexMono = FontFamily(
    Font(R.font.plex_mono_regular, FontWeight.Normal),
    Font(R.font.plex_mono_semibold, FontWeight.SemiBold),
)

private fun plex(size: TextUnit, line: TextUnit, weight: FontWeight) = TextStyle(
    fontFamily = PlexSans,
    fontWeight = weight,
    fontSize = size,
    lineHeight = line,
    letterSpacing = 0.sp,
)

val Typography = Typography(
    displayLarge = plex(56.sp, 64.sp, FontWeight.SemiBold),
    displayMedium = plex(48.sp, 56.sp, FontWeight.SemiBold),
    displaySmall = plex(40.sp, 48.sp, FontWeight.SemiBold),
    headlineLarge = plex(40.sp, 48.sp, FontWeight.SemiBold),
    headlineMedium = plex(32.sp, 40.sp, FontWeight.SemiBold),
    headlineSmall = plex(24.sp, 30.sp, FontWeight.SemiBold),
    titleLarge = plex(20.sp, 26.sp, FontWeight.SemiBold),
    titleMedium = plex(16.sp, 22.sp, FontWeight.SemiBold),
    titleSmall = plex(14.sp, 20.sp, FontWeight.SemiBold),
    bodyLarge = plex(16.sp, 24.sp, FontWeight.Normal),
    bodyMedium = plex(14.sp, 21.sp, FontWeight.Normal),
    bodySmall = plex(12.sp, 18.sp, FontWeight.Normal),
    labelLarge = plex(14.sp, 20.sp, FontWeight.Medium),
    labelMedium = plex(12.sp, 16.sp, FontWeight.Medium),
    labelSmall = plex(11.sp, 16.sp, FontWeight.Medium),
)
