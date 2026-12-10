package com.ati.braketreadtool.ui.theme

import androidx.compose.ui.graphics.Color

// ATI look and feel: DOC-1002 palette, with the deep navy ground ATI uses on
// ati-inc.co. Shared with the Weight Cutter operator app (tools/web in
// weight-cutter-roadkill) so the two tools read as one family.
//
// Light Blue is for highlights and interactive states; the CTA blue fills
// primary buttons. Semantic colors (ok / warn / bad) appear only for their
// meaning, so a saturated color on screen always says something.

// Brand
val AtiDarkBlue = Color(0xFF0F477B)
val AtiLightBlue = Color(0xFF00B1E8)
val AtiNavy = Color(0xFF083660)
val AtiCta = Color(0xFF0077C8)

// Dark (the ATI default): glass panels on a lit navy ground.
val NavyGroundTop = Color(0xFF06142A)
val NavyGround = Color(0xFF030A14)
val NavyPanelA = Color(0xE010263E) // rgb(16 38 62 / 88%)
val NavyPanelB = Color(0xB8081626) // rgb(8 22 38 / 72%)
val NavySurface = Color(0xFF0B1A2A)
val NavySurface2 = Color(0xFF0F2134)
val NavySurface3 = Color(0xFF16304A)
val NavyWell = Color(0xB8020810) // rgb(2 8 16 / 72%)
val NavyHairline = Color(0x17AAC8E6) // rgb(170 200 230 / 9%)
val NavyLine = Color(0xFF4A6888)
val NavyInk = Color(0xFFD8E8F5)
val NavyInk2 = Color(0xFFAFC4D8)
val NavyDim = Color(0xFF8FA6BD)

// Light: the same brand on a pale steel ground, for bright shop floors.
val SteelGroundTop = Color(0xFFEAF2FA)
val SteelGround = Color(0xFFF4F7FB)
val SteelPanelA = Color(0xFFFFFFFF)
val SteelPanelB = Color(0xF2F7FAFD)
val SteelSurface = Color(0xFFFFFFFF)
val SteelSurface2 = Color(0xFFEEF3F9)
val SteelSurface3 = Color(0xFFDCE6F0)
val SteelWell = Color(0xFFEDF2F8)
val SteelHairline = Color(0x1F0F477B)
val SteelLine = Color(0xFF8BA3BC)
val SteelInk = Color(0xFF0B2240)
val SteelInk2 = Color(0xFF2C4766)
val SteelDim = Color(0xFF55708C)

// Semantic
val OkGreen = Color(0xFF22C55E)
val OkGreenDeep = Color(0xFF15803D)
val WarnAmber = Color(0xFFF59E0B)
val WarnAmberDeep = Color(0xFFB45309)
val BadRed = Color(0xFFEF4444)
val BadRedInk = Color(0xFFF87171)
val BadRedFill = Color(0xFFB91C1C) // under white text: 6.5:1
val ReservedOrange = Color(0xFFFFB74D)
val ReservedOrangeDeep = Color(0xFF8A5A00)
