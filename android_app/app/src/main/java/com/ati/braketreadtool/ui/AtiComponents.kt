package com.ati.braketreadtool.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.ati.braketreadtool.ui.theme.Ati
import kotlin.math.max

// The ATI building blocks: a lit ground, glass panels on it, readings in
// darker wells inside the panels, and state drawn as shapes (dots, tiles,
// pills) before it is written as words. Mirrors the Weight Cutter operator
// app's styles.css so both tools feel like one product.

val PanelShape = RoundedCornerShape(22.dp)
val WellShape = RoundedCornerShape(16.dp)
val ControlShape = RoundedCornerShape(12.dp)

enum class Tone { NEUTRAL, OK, WARN, BAD, INFO }

@Composable
fun Tone.color(): Color = when (this) {
    Tone.NEUTRAL -> Ati.colors.ink2
    Tone.OK -> Ati.colors.ok
    Tone.WARN -> Ati.colors.warn
    Tone.BAD -> Ati.colors.bad
    Tone.INFO -> Ati.colors.highlight
}

/* ---------- icons ---------- */

// 24-unit stroke paths, the same set the Weight Cutter app draws with.
private val iconPaths = mapOf(
    "alert" to "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L14.7 3.9a2 2 0 00-3.4 0z",
    "info" to "M12 16v-4m0-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    "plug" to "M9 2v6m6-6v6M6 8h12v3a6 6 0 01-12 0V8zm6 9v5",
    "laser" to "M12 2v4m0 12v4M2 12h4m12 0h4M12 9a3 3 0 100 6 3 3 0 000-6z",
    "camera" to "M4 8h3l2-3h6l2 3h3v11H4zM12 10.5a3 3 0 100 6 3 3 0 000-6z",
    "sun" to "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
    "moon" to "M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z",
    "gauge" to "M4 18a8 8 0 1116 0M12 18l4-6",
    "ruler" to "M3 17L17 3l4 4L7 21zM7 13l2 2m1-5l2 2m1-5l2 2",
    "log" to "M4 6h16M4 12h16M4 18h10",
    "flip" to "M20 12a8 8 0 11-2.3-5.7M20 4v4h-4",
    "target" to "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z",
    "sim" to "M4 4h16v12H4zM8 20h8m-4-4v4M8 9l2 2-2 2m4 0h4",
    "bolt" to "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
)

private val iconCache = HashMap<String, ImageVector>()

private fun iconVector(name: String): ImageVector = iconCache.getOrPut(name) {
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).addPath(
        pathData = addPathNodes(iconPaths[name] ?: iconPaths.getValue("info")),
        stroke = SolidColor(Color.Black),
        strokeLineWidth = 1.8f,
        strokeLineCap = StrokeCap.Round,
        strokeLineJoin = StrokeJoin.Round,
    ).build()
}

@Composable
fun AtiIcon(name: String, modifier: Modifier = Modifier, size: Dp = 18.dp, tint: Color = LocalContentColor.current) {
    Icon(iconVector(name), contentDescription = null, modifier = modifier.size(size), tint = tint)
}

/* ---------- ground and panels ---------- */

/**
 * The ground is lit so the glass panels have something to sit in front of:
 * Dark Blue from the top left, a trace of CTA blue from the bottom right.
 */
@Composable
fun LitGround(modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val c = Ati.colors
    Box(
        modifier
            .background(Brush.verticalGradient(listOf(c.groundTop, c.ground)))
            .drawBehind {
                val r = max(size.width, size.height) * 0.75f
                drawRect(Brush.radialGradient(listOf(c.glowA, Color.Transparent), Offset.Zero, r))
                drawRect(
                    Brush.radialGradient(
                        listOf(c.glowB, Color.Transparent),
                        Offset(size.width, size.height),
                        r * 0.9f,
                    )
                )
            },
    ) {
        CompositionLocalProvider(LocalContentColor provides c.ink) { content() }
    }
}

/** The glass gradient every panel is filled with (127 degrees, as on ati-inc.co). */
@Composable
fun glassBrush(): Brush {
    val c = Ati.colors
    return Brush.linearGradient(listOf(c.panelA, c.panelB), Offset.Zero, Offset.Infinite)
}

/** Surface treatment shared by panels, stat tiles and the header pill. */
@Composable
fun Modifier.glass(shape: Shape = PanelShape, elevated: Boolean = true): Modifier {
    val c = Ati.colors
    return this
        .then(
            if (elevated) {
                Modifier.shadow(18.dp, shape, ambientColor = c.shadow, spotColor = c.shadow)
            } else {
                Modifier
            }
        )
        .clip(shape)
        .background(glassBrush())
        .border(1.dp, c.hairline, shape)
}

/**
 * A titled glass panel. [actions] sit at the right of the title row;
 * [contentPadding] is the inset of [content] below the header.
 */
@Composable
fun GlassPanel(
    modifier: Modifier = Modifier,
    title: String? = null,
    sub: String? = null,
    icon: String? = null,
    actions: @Composable RowScope.() -> Unit = {},
    contentPadding: PaddingValues = PaddingValues(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 20.dp),
    fillHeight: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.glass()) {
        if (title != null) {
            Row(
                Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (icon != null) AtiIcon(icon, size = 18.dp, tint = Ati.colors.highlight)
                Column(Modifier.weight(1f)) {
                    Text(
                        title,
                        style = MaterialTheme.typography.titleMedium,
                        color = if (Ati.colors.isDark) Color.White else Ati.colors.ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (sub != null) {
                        Text(
                            sub,
                            style = MaterialTheme.typography.bodySmall,
                            color = Ati.colors.dim,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                actions()
            }
        }
        // fillHeight lets content stretch (a well or a list) when the panel is
        // given a height; off, the panel wraps its content.
        Column(
            (if (fillHeight) Modifier.weight(1f) else Modifier).padding(contentPadding),
            content = content,
        )
    }
}

/** A reading in a dark inset, the way the ATI tools hold their numbers. */
@Composable
fun Well(
    modifier: Modifier = Modifier,
    padding: PaddingValues = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.clip(WellShape).background(Ati.colors.well).padding(padding), content = content)
}

/** "What a value is" text: the 12 sp caption in the dim ink. */
@Composable
fun Caption(text: String, modifier: Modifier = Modifier, color: Color = Ati.colors.dim, maxLines: Int = 1) {
    Text(
        text,
        modifier = modifier,
        style = MaterialTheme.typography.labelMedium,
        color = color,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
    )
}

/* ---------- state shapes ---------- */

/**
 * A status lamp: a dot with a soft halo in its own color. [pulse] breathes
 * the halo, for states that mean "live traffic right now".
 */
@Composable
fun StatusDot(color: Color, modifier: Modifier = Modifier, size: Dp = 10.dp, pulse: Boolean = false, glow: Boolean = true) {
    val dot = size
    val animated by animateColorAsState(color, tween(300), label = "dot")
    val breathe = if (pulse) {
        val t = rememberInfiniteTransition(label = "pulse")
        t.animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(1400, easing = FastOutSlowInEasing), RepeatMode.Reverse),
            label = "breathe",
        ).value
    } else {
        0f
    }
    Canvas(modifier.size(dot * 2.2f)) {
        val r = dot.toPx() / 2
        if (glow) {
            drawCircle(animated.copy(alpha = 0.16f + 0.14f * breathe), radius = r + 3.dp.toPx() + 3.dp.toPx() * breathe)
            drawCircle(Brush.radialGradient(listOf(animated.copy(alpha = 0.5f), Color.Transparent), center, r * 2.2f), r * 2.2f)
        }
        drawCircle(animated, radius = r)
    }
}

@Composable
fun Pill(
    text: String,
    modifier: Modifier = Modifier,
    tone: Tone = Tone.NEUTRAL,
    leading: (@Composable () -> Unit)? = null,
) {
    val fg = tone.color()
    val bg by animateColorAsState(
        if (tone == Tone.NEUTRAL) Ati.colors.dim.copy(alpha = 0.14f) else fg.copy(alpha = 0.14f),
        tween(300),
        label = "pill",
    )
    Row(
        modifier.clip(CircleShape).background(bg).padding(horizontal = 12.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        leading?.invoke()
        Text(text, style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = fg, maxLines = 1)
    }
}

/** Solid brand blue tile holding an icon; the state lives in the value beside it. */
@Composable
fun IconTile(icon: String, modifier: Modifier = Modifier, fill: Color = Ati.colors.accent, size: Dp = 44.dp) {
    val animated by animateColorAsState(fill, tween(300), label = "tile")
    Box(
        modifier
            .shadow(10.dp, ControlShape, ambientColor = animated, spotColor = animated)
            .clip(ControlShape)
            .background(animated)
            .size(size),
        contentAlignment = Alignment.Center,
    ) {
        AtiIcon(icon, size = size * 0.45f, tint = Color.White)
    }
}

/* ---------- controls ---------- */

enum class AtiButtonStyle { PRIMARY, GHOST, DANGER, QUIET }

/**
 * The ATI button. Primary is CTA blue with white text, ghost is a 3:1 edge on
 * the panel, quiet is text in Light Blue. Every style eases down slightly while
 * pressed, which is most of what makes the screen feel responsive to a glove.
 */
@Composable
fun AtiButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    style: AtiButtonStyle = AtiButtonStyle.GHOST,
    enabled: Boolean = true,
    small: Boolean = false,
    shape: Shape = ControlShape,
    content: @Composable RowScope.() -> Unit,
) {
    val c = Ati.colors
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        if (pressed && enabled) 0.95f else 1f,
        spring(dampingRatio = 0.6f, stiffness = 900f),
        label = "press",
    )
    val (bg, fg, edge) = when (style) {
        AtiButtonStyle.PRIMARY -> Triple(c.accent, Color.White, c.accent)
        AtiButtonStyle.DANGER -> Triple(c.badFill, Color.White, c.badFill)
        AtiButtonStyle.GHOST -> Triple(Color.Transparent, c.ink, c.line)
        AtiButtonStyle.QUIET -> Triple(Color.Transparent, c.highlight, Color.Transparent)
    }
    val filled = style == AtiButtonStyle.PRIMARY || style == AtiButtonStyle.DANGER
    Row(
        modifier
            .scale(scale)
            .alpha(if (enabled) 1f else 0.4f)
            .then(
                if (filled && enabled) {
                    Modifier.shadow(8.dp, shape, ambientColor = bg, spotColor = bg)
                } else {
                    Modifier
                }
            )
            .clip(shape)
            .background(bg)
            .border(1.dp, edge, shape)
            .clickable(
                interactionSource = interaction,
                indication = ripple(color = if (filled) Color.White else c.highlight),
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(
                horizontal = if (small) 12.dp else 18.dp,
                vertical = if (small) 6.dp else 10.dp,
            ),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        CompositionLocalProvider(LocalContentColor provides fg) {
            androidx.compose.material3.ProvideTextStyle(
                MaterialTheme.typography.labelLarge.copy(
                    fontWeight = if (filled) FontWeight.SemiBold else FontWeight.Medium,
                ),
            ) { content() }
        }
    }
}

/** Drop-in for Material's filled Button, so dialogs get the ATI primary look. */
@Composable
fun AtiPrimaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable RowScope.() -> Unit,
) = AtiButton(onClick, modifier, AtiButtonStyle.PRIMARY, enabled, content = content)

/**
 * A choice between a few fixed options, all visible at once. The selected
 * thumb slides between them rather than jumping.
 */
@Composable
fun <T> Segmented(
    options: List<T>,
    selected: T,
    onSelect: (T) -> Unit,
    label: (T) -> String,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
) {
    val c = Ati.colors
    val index = options.indexOf(selected).coerceAtLeast(0)
    BoxWithConstraints(
        modifier
            .clip(if (compact) CircleShape else WellShape)
            .background(c.well)
            .padding(3.dp),
    ) {
        val w = maxWidth / options.size
        val x by animateDpAsState(w * index, spring(dampingRatio = 0.75f, stiffness = 500f), label = "thumb")
        Box(
            Modifier
                .offset(x = x)
                .width(w)
                .height(if (compact) 30.dp else 40.dp)
                .shadow(6.dp, if (compact) CircleShape else ControlShape, ambientColor = c.accent, spotColor = c.accent)
                .clip(if (compact) CircleShape else ControlShape)
                .background(c.accent),
        )
        Row(Modifier.fillMaxWidth()) {
            options.forEachIndexed { i, option ->
                val fg by animateColorAsState(if (i == index) Color.White else c.dim, tween(200), label = "seg")
                Box(
                    Modifier
                        .weight(1f)
                        .height(if (compact) 30.dp else 40.dp)
                        .clip(if (compact) CircleShape else ControlShape)
                        .clickable(role = Role.Tab) { onSelect(option) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label(option),
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = fg,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

/**
 * A value that rolls when it changes: the new text slides up as the old one
 * slides out. A reading that visibly moves on update is how a technician
 * knows a fresh capture landed, even when the number came out the same.
 */
@Composable
fun RollingText(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    color: Color = Color.Unspecified,
    rollKey: Any? = text,
) {
    AnimatedContent(
        targetState = rollKey to text,
        modifier = modifier,
        transitionSpec = {
            (slideInVertically(tween(260)) { it / 2 } + fadeIn(tween(260))) togetherWith
                (slideOutVertically(tween(200)) { -it / 2 } + fadeOut(tween(160)))
        },
        contentKey = { it.first },
        label = "roll",
    ) { (_, value) ->
        Text(value, style = style, color = color, maxLines = 1, softWrap = false)
    }
}

/** A thin rounded progress track, as in the Weight Cutter's meters. */
@Composable
fun Meter(fraction: Float, modifier: Modifier = Modifier, color: Color = Ati.colors.highlight) {
    val f by animateFloatAsState(fraction.coerceIn(0f, 1f), tween(300), label = "meter")
    Box(modifier.height(8.dp).fillMaxWidth().clip(CircleShape).background(Ati.colors.well)) {
        Box(
            Modifier
                .fillMaxHeight()
                .fillMaxWidth(f)
                .clip(CircleShape)
                .background(Brush.horizontalGradient(listOf(Ati.colors.accent, color))),
        )
    }
}

/** An empty state: a dim icon and a sentence, centered in a well. */
@Composable
fun EmptyState(icon: String, title: String, detail: String?, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
    ) {
        Box(
            Modifier.size(56.dp).clip(CircleShape).background(Ati.colors.highlight.copy(alpha = 0.10f)),
            contentAlignment = Alignment.Center,
        ) { AtiIcon(icon, size = 26.dp, tint = Ati.colors.highlight) }
        Text(title, style = MaterialTheme.typography.titleMedium, color = Ati.colors.ink)
        if (detail != null) Caption(detail, maxLines = 2)
    }
}
