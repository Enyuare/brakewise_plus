package com.ati.braketreadtool.ui

import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import android.graphics.BitmapFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.material3.TextButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ati.braketreadtool.R
import com.ati.braketreadtool.camera.CameraState
import com.ati.braketreadtool.midi.ConnectionState
import com.ati.braketreadtool.protocol.ButtonMenuChoice
import com.ati.braketreadtool.protocol.ToolCamera
import com.ati.braketreadtool.ui.theme.Ati
import com.ati.braketreadtool.ui.theme.LocalStatusColors
import com.ati.braketreadtool.ui.theme.PlexMono
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt

/** The board camera streams 640x480; used to size the portrait panel. */
private const val CAMERA_ASPECT_RATIO = 4f / 3f

/**
 * Tablet screen in the ATI look (glass panels on a lit navy ground), for the
 * BrakeWise Plus tool: camera and live tread depth on the left; pictures,
 * camera, illumination and the raw event log on the right. This hardware has
 * no lasers, so there is no laser state or laser depth here.
 */
@Composable
fun ToolScreen(
    darkTheme: Boolean = true,
    onDarkThemeChange: (Boolean) -> Unit = {},
    viewModel: ToolViewModel = viewModel(),
) {
    val connectionState by viewModel.connectionState.collectAsState()
    val reading by viewModel.latestReading.collectAsState()
    val liveDepthMm by viewModel.liveDepthMm.collectAsState()
    val captureCount by viewModel.captureCount.collectAsState()
    val eventLog by viewModel.eventLog.collectAsState()
    val simulatorEnabled by viewModel.simulatorEnabled.collectAsState()
    val sourceName by viewModel.sourceName.collectAsState()
    val ledBrightness by viewModel.ledBrightness.collectAsState()
    val cameraState by viewModel.cameraState.collectAsState()
    val selectedCamera by viewModel.selectedCamera.collectAsState()
    val boardCameraActive by viewModel.boardCameraActive.collectAsState()
    val depthUnit by viewModel.depthUnit.collectAsState()
    val buttonMenuVisible by viewModel.buttonMenuVisible.collectAsState()
    val captures by viewModel.captures.collectAsState()
    val latestPicture = captures.firstOrNull { it.succeeded }?.filePath

    if (buttonMenuVisible) {
        ButtonMenuDialog(onChoice = viewModel::onButtonMenuChoice)
    }

    LitGround(Modifier.fillMaxSize()) {
        BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding().padding(20.dp)) {
            val sideBySide = maxWidth > maxHeight

            val header: @Composable () -> Unit = {
                Header(
                    connectionState = connectionState,
                    sourceName = sourceName,
                    simulatorEnabled = simulatorEnabled,
                    onSimulatorToggle = viewModel::setSimulatorEnabled,
                    darkTheme = darkTheme,
                    onDarkThemeChange = onDarkThemeChange,
                    unit = depthUnit,
                    onUnitChange = viewModel::setDepthUnit,
                    compact = !sideBySide,
                )
            }
            val camera: @Composable (Modifier) -> Unit = { modifier ->
                CameraPanel(
                    cameraState = cameraState,
                    selectedCamera = selectedCamera,
                    onSelectCamera = viewModel::selectCamera,
                    onSurfaceChange = viewModel::setPreviewSurface,
                    showTakePicture = boardCameraActive,
                    onTakePicture = viewModel::takePicture,
                    modifier = modifier,
                )
            }
            val depth: @Composable (Modifier) -> Unit = { modifier ->
                DepthReadout(
                    reading = reading,
                    liveDepthMm = liveDepthMm,
                    unit = depthUnit,
                    modifier = modifier,
                )
            }
            val tiles: @Composable () -> Unit = {
                Row(
                    Modifier.height(IntrinsicSize.Max),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    CaptureCounter(count = captureCount, latestPath = latestPicture, modifier = Modifier.weight(1f).fillMaxHeight())
                    CameraTile(
                        cameraState = cameraState,
                        selectedCamera = selectedCamera,
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                    )
                }
            }
            val log: @Composable (Modifier) -> Unit = { modifier ->
                EventLogPanel(entries = eventLog, onClear = viewModel::clearEventLog, modifier = modifier)
            }

            if (sideBySide) {
                Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    header()
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Column(
                            modifier = Modifier.weight(1.25f).fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            camera(Modifier.weight(1f).fillMaxWidth())
                            depth(Modifier.fillMaxWidth())
                        }
                        Column(
                            modifier = Modifier.weight(1f).fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            tiles()
                            IlluminationControl(
                                percent = ledBrightness,
                                onPercentChange = viewModel::setLedBrightness,
                                presets = true,
                            )
                            log(Modifier.weight(1f).fillMaxWidth())
                        }
                    }
                }
            } else {
                Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    header()
                    val streaming = cameraState as? CameraState.Streaming
                    val aspect = if (streaming != null && streaming.width > 0 && streaming.height > 0) {
                        streaming.width.toFloat() / streaming.height
                    } else {
                        CAMERA_ASPECT_RATIO
                    }
                    camera(Modifier.fillMaxWidth().aspectRatio(aspect))
                    Row(
                        Modifier.height(IntrinsicSize.Max),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        depth(Modifier.weight(1.3f).fillMaxHeight())
                        CaptureCounter(count = captureCount, latestPath = latestPicture, modifier = Modifier.weight(1f).fillMaxHeight())
                    }
                    IlluminationControl(
                        percent = ledBrightness,
                        onPercentChange = viewModel::setLedBrightness,
                        presets = true,
                    )
                    log(Modifier.weight(1f).fillMaxWidth())
                }
            }
        }
    }
}

/**
 * Prompt opened by the tool's button (CC 16 = 121): switch camera, take a
 * picture or record the tread depth. Dismissing it does nothing on the tool.
 */
@Composable
private fun ButtonMenuDialog(onChoice: (ButtonMenuChoice?) -> Unit) {
    AlertDialog(
        onDismissRequest = { onChoice(null) },
        title = { Text("Tool button") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("What do you want to do?")
                for (choice in ButtonMenuChoice.entries) {
                    Button(
                        onClick = { onChoice(choice) },
                        modifier = Modifier.fillMaxWidth().height(56.dp),
                    ) {
                        Text(choice.label, style = MaterialTheme.typography.titleMedium)
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = {
            TextButton(onClick = { onChoice(null) }) { Text("Cancel") }
        },
    )
}

/** Brand on the left; connection, unit, simulator and theme on the right. */
@Composable
private fun Header(
    connectionState: ConnectionState,
    sourceName: String,
    simulatorEnabled: Boolean,
    onSimulatorToggle: (Boolean) -> Unit,
    darkTheme: Boolean,
    onDarkThemeChange: (Boolean) -> Unit,
    unit: DepthUnit,
    onUnitChange: (DepthUnit) -> Unit,
    compact: Boolean,
) {
    val brand: @Composable () -> Unit = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Image(painterResource(R.drawable.ati_logo), contentDescription = "ATI", modifier = Modifier.height(48.dp))
            Column {
                Text(
                    "BrakeWise Plus",
                    style = MaterialTheme.typography.headlineSmall,
                    color = if (Ati.colors.isDark) Color.White else Ati.colors.ink,
                    maxLines = 1,
                )
                Caption("Tread depth and camera from the tool")
            }
        }
    }
    val settings: @Composable () -> Unit = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Segmented(
                options = DepthUnit.entries,
                selected = unit,
                onSelect = onUnitChange,
                label = { it.label },
                compact = true,
                modifier = Modifier.width(150.dp),
            )
            ToggleChip("Simulator", "sim", simulatorEnabled, onSimulatorToggle)
            ThemeButton(darkTheme, onDarkThemeChange)
        }
    }

    if (compact) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { brand() }
                settings()
            }
            ConnectionPill(connectionState, sourceName, Modifier.fillMaxWidth())
        }
    } else {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            brand()
            Spacer(Modifier.weight(1f))
            ConnectionPill(connectionState, sourceName, Modifier.widthIn(max = 460.dp))
            settings()
        }
    }
}

/** The link to the tool: a lamp, what state it is in, and over what. */
@Composable
private fun ConnectionPill(connectionState: ConnectionState, sourceName: String, modifier: Modifier = Modifier) {
    Row(
        modifier.glass(CircleShape).padding(start = 12.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        StatusDot(
            connectionState.indicatorColor(),
            pulse = connectionState is ConnectionState.ReceivingData,
        )
        Column(Modifier.weight(1f, fill = false)) {
            Text(
                connectionState.label(),
                style = MaterialTheme.typography.titleSmall,
                color = Ati.colors.ink,
                maxLines = 1,
            )
            Caption(connectionState.detail() ?: "No tool detected")
        }
        Pill(sourceName, tone = Tone.INFO)
    }
}

/** An on/off setting that reads as one control: label, icon and switch. */
@Composable
private fun ToggleChip(label: String, icon: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .glass(CircleShape, elevated = false)
            .clickable(role = Role.Switch) { onChange(!checked) }
            .padding(start = 14.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        AtiIcon(icon, size = 16.dp, tint = if (checked) Ati.colors.highlight else Ati.colors.dim)
        Text(label, style = MaterialTheme.typography.labelLarge, color = Ati.colors.ink)
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            colors = SwitchDefaults.colors(
                checkedTrackColor = Ati.colors.accent,
                checkedThumbColor = Color.White,
                checkedBorderColor = Ati.colors.accent,
                uncheckedTrackColor = Ati.colors.well,
                uncheckedThumbColor = Ati.colors.dim,
                uncheckedBorderColor = Ati.colors.line,
            ),
            modifier = Modifier.padding(vertical = 2.dp).size(width = 48.dp, height = 32.dp),
        )
    }
}

@Composable
private fun ThemeButton(darkTheme: Boolean, onDarkThemeChange: (Boolean) -> Unit) {
    Box(
        Modifier
            .size(44.dp)
            .glass(CircleShape, elevated = false)
            .clickable(role = Role.Switch) { onDarkThemeChange(!darkTheme) },
        contentAlignment = Alignment.Center,
    ) {
        // Shows what a tap switches to.
        AtiIcon(if (darkTheme) "sun" else "moon", size = 20.dp, tint = Ati.colors.highlight)
    }
}

/**
 * Live camera panel: the picture only, with the status chip, the Front/Side
 * switch and "Take picture" floating over it. The board camera source draws
 * each frame into the [SurfaceView] itself, filling the panel.
 */
@Composable
private fun CameraPanel(
    cameraState: CameraState,
    selectedCamera: ToolCamera,
    onSelectCamera: (ToolCamera) -> Unit,
    onSurfaceChange: (Any?) -> Unit,
    showTakePicture: Boolean,
    onTakePicture: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val streaming = cameraState is CameraState.Streaming
    Box(modifier.fillMaxWidth().glass().padding(10.dp)) {
        Box(
            Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(4.dp))
                .background(if (streaming) Color.Black else Ati.colors.well),
            contentAlignment = Alignment.Center,
        ) {
            if (streaming) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        SurfaceView(ctx).apply {
                            holder.addCallback(object : SurfaceHolder.Callback {
                                override fun surfaceCreated(h: SurfaceHolder) = onSurfaceChange(h.surface)

                                override fun surfaceChanged(h: SurfaceHolder, f: Int, w: Int, hgt: Int) =
                                    onSurfaceChange(h.surface)

                                override fun surfaceDestroyed(h: SurfaceHolder) = onSurfaceChange(null)
                            })
                        }
                    },
                )
                ViewfinderBrackets(Modifier.matchParentSize())
            } else {
                EmptyState(
                    icon = "camera",
                    title = cameraState.title(),
                    detail = cameraState.hint(),
                )
            }

            OverlayChip(Modifier.align(Alignment.TopStart).padding(12.dp)) {
                StatusDot(cameraState.indicatorColor(), size = 8.dp, pulse = streaming)
                Text(
                    cameraState.shortLabel(),
                    style = MaterialTheme.typography.labelMedium,
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            CameraSwitch(
                selected = selectedCamera,
                onSelect = onSelectCamera,
                modifier = Modifier.align(Alignment.TopEnd).padding(12.dp),
            )
            if (showTakePicture) {
                OverlayChip(
                    Modifier.align(Alignment.BottomEnd).padding(12.dp),
                    onClick = onTakePicture,
                    prominent = true,
                ) {
                    AtiIcon("camera", size = 18.dp, tint = Color.White)
                    Text(
                        "Take picture",
                        style = MaterialTheme.typography.labelLarge,
                        color = Color.White,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

/**
 * Front/Side switch (ICD App -> Tool `B0 15 VV`) in the overlay style: a dark
 * pill with the selected camera on an accent thumb. Shows the camera the app
 * last asked for; the tool sends no acknowledgement.
 */
@Composable
private fun CameraSwitch(
    selected: ToolCamera,
    onSelect: (ToolCamera) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier
            .clip(CircleShape)
            .background(Color(0xB3020810))
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        ToolCamera.entries.forEach { camera ->
            val isSelected = camera == selected
            val bg by animateColorAsState(
                if (isSelected) Ati.colors.accent else Color.Transparent,
                label = "cameraSwitch",
            )
            Box(
                Modifier
                    .clip(CircleShape)
                    .background(bg)
                    .clickable(role = Role.Tab) { onSelect(camera) }
                    .padding(horizontal = 18.dp, vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (camera == ToolCamera.FRONT) "Front" else "Side",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (isSelected) Color.White else Color.White.copy(alpha = 0.75f),
                )
            }
        }
    }
}

/** A dark translucent chip for labels and buttons that sit over live video. */
@Composable
private fun OverlayChip(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    prominent: Boolean = false,
    content: @Composable () -> Unit,
) {
    Row(
        modifier
            .clip(CircleShape)
            .background(if (prominent) Ati.colors.accent else Color(0xB3020810))
            .let { if (onClick != null) it.clickable(role = Role.Button, onClick = onClick) else it }
            .padding(
                horizontal = if (prominent) 18.dp else 12.dp,
                vertical = if (prominent) 10.dp else 6.dp,
            ),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

/** Light Blue corner brackets: the frame's shape, drawn as an instrument would. */
@Composable
private fun ViewfinderBrackets(modifier: Modifier = Modifier) {
    val color = Ati.colors.highlight.copy(alpha = 0.8f)
    Canvas(modifier.padding(6.dp)) {
        val len = 28.dp.toPx()
        val w = 3.dp.toPx()
        val (r, b) = size.width to size.height
        fun corner(x: Float, y: Float, dx: Float, dy: Float) {
            drawLine(color, Offset(x, y), Offset(x + dx * len, y), w, StrokeCap.Round)
            drawLine(color, Offset(x, y), Offset(x, y + dy * len), w, StrokeCap.Round)
        }
        corner(0f, 0f, 1f, 1f)
        corner(r, 0f, -1f, 1f)
        corner(0f, b, 1f, -1f)
        corner(r, b, -1f, -1f)
    }
}

@Composable
private fun CameraState.indicatorColor(): Color = when (this) {
    CameraState.Disconnected -> Ati.colors.dim
    is CameraState.NeedsPermission, is CameraState.Opening -> Ati.colors.warn
    is CameraState.Streaming -> Ati.colors.ok
    is CameraState.Failed -> Ati.colors.bad
}

private fun CameraState.shortLabel(): String = when (this) {
    CameraState.Disconnected -> "No camera"
    is CameraState.NeedsPermission -> "Waiting for USB permission"
    is CameraState.Opening -> "Opening camera…"
    is CameraState.Streaming -> deviceName.removePrefix("BrakeWise board · ")
    is CameraState.Failed -> "Camera error"
}

private fun CameraState.title(): String = when (this) {
    CameraState.Disconnected -> "No camera"
    is CameraState.NeedsPermission -> "Waiting for USB permission"
    is CameraState.Opening -> "Opening camera…"
    is CameraState.Streaming -> ""
    is CameraState.Failed -> "Camera error"
}

private fun CameraState.hint(): String? = when (this) {
    CameraState.Disconnected -> "Connect the BrakeWise tool to the tablet's USB port"
    is CameraState.NeedsPermission -> "Allow access to $deviceName on the tablet"
    is CameraState.Opening -> deviceName
    is CameraState.Streaming -> null
    is CameraState.Failed -> reason
}

/** One reading in the stat style: caption, value, note, and an icon tile. */
@Composable
private fun StatTile(
    caption: String,
    icon: String,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    Row(
        modifier.glass().padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Caption(caption)
            content()
        }
        IconTile(icon)
    }
}

@Composable
private fun CaptureCounter(count: Int, latestPath: String?, modifier: Modifier = Modifier) {
    var thumb by remember { mutableStateOf<ImageBitmap?>(null) }
    var full by remember { mutableStateOf<ImageBitmap?>(null) }
    var showFull by remember { mutableStateOf(false) }

    LaunchedEffect(latestPath) {
        thumb = latestPath?.let { loadBitmap(it, maxSide = 320) }
    }

    StatTile(caption = "Pictures", icon = "camera", modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                RollingText(
                    "$count",
                    style = MaterialTheme.typography.headlineSmall.copy(fontFeatureSettings = "tnum"),
                    color = if (Ati.colors.isDark) Color.White else Ati.colors.ink,
                )
                Caption(if (thumb != null) "Latest — tap to open" else "Taken this session")
            }
            thumb?.let { bmp ->
                Image(
                    bitmap = bmp,
                    contentDescription = "Latest picture",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(width = 96.dp, height = 64.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { showFull = true },
                )
            }
        }
    }

    if (showFull && latestPath != null) {
        LaunchedEffect(latestPath) { full = loadBitmap(latestPath, maxSide = 2048) }
        Dialog(
            onDismissRequest = { showFull = false; full = null },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Color.Black)
                    .clickable { showFull = false; full = null },
                contentAlignment = Alignment.Center,
            ) {
                (full ?: thumb)?.let {
                    Image(it, contentDescription = "Latest picture", modifier = Modifier.fillMaxSize())
                }
                Text(
                    latestPath.substringAfterLast('/') + "  ·  tap to close",
                    color = Color.White,
                    modifier = Modifier.align(Alignment.BottomCenter).padding(16.dp),
                )
            }
        }
    }
}

/** Decodes [path] scaled down so its longer side is at most about [maxSide]. */
private suspend fun loadBitmap(path: String, maxSide: Int): ImageBitmap? = withContext(Dispatchers.IO) {
    runCatching {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
        BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample })
            ?.asImageBitmap()
    }.getOrNull()
}

/** Which camera/lens is showing and at what resolution. */
@Composable
private fun CameraTile(
    cameraState: CameraState,
    selectedCamera: ToolCamera,
    modifier: Modifier = Modifier,
) {
    val streaming = cameraState as? CameraState.Streaming
    StatTile(caption = "Camera", icon = "target", modifier = modifier) {
        RollingText(
            if (selectedCamera == ToolCamera.FRONT) "Front" else "Side",
            style = MaterialTheme.typography.headlineSmall,
            color = if (streaming != null) {
                if (Ati.colors.isDark) Color.White else Ati.colors.ink
            } else {
                Ati.colors.dim
            },
        )
        Caption(
            if (streaming != null) "Live" else "Not streaming",
        )
    }
}

/**
 * Illumination LED control (ICD App -> Tool `B0 11 VV`). The slider position
 * is local so dragging stays smooth; the ViewModel only hears whole-percent
 * changes. [presets] adds one-tap levels for gloved hands.
 */
@Composable
private fun IlluminationControl(
    percent: Int,
    onPercentChange: (Int) -> Unit,
    presets: Boolean,
    modifier: Modifier = Modifier,
) {
    val c = Ati.colors
    GlassPanel(
        modifier = modifier.fillMaxWidth(),
        title = "Illumination",
        icon = "sun",
        actions = {
            Text(
                "$percent%",
                style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"),
                color = if (c.isDark) Color.White else c.ink,
                modifier = Modifier.padding(end = 8.dp),
            )
        },
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 14.dp),
    ) {
        var dragging by remember { mutableStateOf(percent.toFloat()) }
        LaunchedEffect(percent) { dragging = percent.toFloat() }
        Slider(
            value = dragging,
            onValueChange = {
                dragging = it
                val rounded = it.roundToInt()
                if (rounded != percent) onPercentChange(rounded)
            },
            valueRange = 0f..100f,
            colors = SliderDefaults.colors(
                thumbColor = c.highlight,
                activeTrackColor = c.highlight,
                inactiveTrackColor = c.surface3,
                activeTickColor = Color.Transparent,
                inactiveTickColor = Color.Transparent,
            ),
        )
        if (presets) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(0, 25, 50, 75, 100).forEach { level ->
                    AtiButton(
                        onClick = { onPercentChange(level) },
                        style = if (level == percent) AtiButtonStyle.PRIMARY else AtiButtonStyle.GHOST,
                        small = true,
                        modifier = Modifier.weight(1f),
                    ) { Text(if (level == 0) "Off" else "$level%") }
                }
            }
        }
    }
}

/** Big tabular figures, so a changing reading doesn't jitter sideways. */
@Composable
private fun readingStyle() = MaterialTheme.typography.displaySmall.copy(fontFeatureSettings = "tnum")

/** "12.25 mm" -> ("12.25", "mm"); "15.5/32" -> ("15.5", "/32"). */
private fun splitUnit(formatted: String): Pair<String, String> = when {
    formatted.endsWith(" mm") -> formatted.removeSuffix(" mm") to "mm"
    formatted.endsWith("/32") -> formatted.removeSuffix("/32") to "/32"
    else -> formatted to ""
}

private fun DepthUnit.suffix() = if (this == DepthUnit.MM) "mm" else "/32"

/** A value with its unit set smaller beside it. */
@Composable
private fun ReadingValue(value: String, unit: String, color: Color) {
    Row(verticalAlignment = Alignment.Bottom) {
        Text(value, style = readingStyle(), color = color, maxLines = 1)
        if (unit.isNotEmpty()) {
            Text(
                unit,
                style = MaterialTheme.typography.titleMedium,
                color = Ati.colors.dim,
                modifier = Modifier.padding(start = 6.dp, bottom = 7.dp),
            )
        }
    }
}

/**
 * Tread depth: the live value the tool streams (how far the probe is pushed
 * in, 0.00 at rest, ~20 updates a second); otherwise the last measurement
 * event from tools that only send those.
 */
@Composable
private fun DepthReadout(
    reading: LatestReading,
    liveDepthMm: Double?,
    unit: DepthUnit,
    modifier: Modifier = Modifier,
) {
    val c = Ati.colors
    val valueColor = if (c.isDark) Color.White else c.ink
    GlassPanel(
        modifier = modifier,
        title = "Tread depth",
        sub = "Reported by the tool's encoder",
        icon = "gauge",
        actions = {
            if (liveDepthMm != null) {
                Pill(
                    "Live",
                    tone = Tone.OK,
                    leading = { StatusDot(Tone.OK.color(), size = 6.dp, pulse = true, glow = false) },
                )
            }
        },
        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 14.dp),
    ) {
        Well(Modifier.fillMaxWidth()) {
            when {
                liveDepthMm != null -> {
                    val (value, suffix) = splitUnit(unit.format(liveDepthMm, precise = false))
                    ReadingValue(value, suffix, valueColor)
                    Caption("Probe pushed in")
                }
                reading is LatestReading.Valid -> {
                    val (value, suffix) = splitUnit(unit.formatQuantized(reading.depthMm))
                    ReadingValue(value, suffix, valueColor)
                    Caption("Latest measurement")
                }
                reading is LatestReading.Invalid -> {
                    ReadingValue("Invalid", "", c.bad)
                    Caption("The tool flagged this measurement invalid")
                }
                else -> {
                    ReadingValue("--.--", unit.suffix(), c.dim)
                    Caption("Waiting for a reading")
                }
            }
        }
    }
}

private val timeFormat = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)

/** Every event in and out, newest first, fixed width with a colored tag. */
@Composable
private fun EventLogPanel(
    entries: List<LogEntry>,
    onClear: () -> Unit,
    modifier: Modifier = Modifier,
) {
    GlassPanel(
        modifier = modifier,
        title = "Event log",
        sub = if (entries.isEmpty()) "Tool traffic, commands and camera changes" else "${entries.size} entries, newest first",
        icon = "log",
        actions = {
            AtiButton(
                onClick = onClear,
                style = AtiButtonStyle.QUIET,
                small = true,
                enabled = entries.isNotEmpty(),
            ) { Text("Clear") }
        },
        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 14.dp),
        fillHeight = true,
    ) {
        Well(Modifier.fillMaxWidth().weight(1f), padding = PaddingValues(vertical = 4.dp)) {
            if (entries.isEmpty()) {
                EmptyState("log", "No events yet", "Connect the tool or turn on the simulator")
            } else {
                LazyColumn {
                    items(entries) { entry -> LogLine(entry) }
                }
            }
        }
    }
}

@Composable
private fun LogLine(entry: LogEntry) {
    val c = Ati.colors
    val status = LocalStatusColors.current
    val (tag, tagColor) = when (entry.kind) {
        LogEntry.Kind.EVENT -> "EVT" to status.receiving
        LogEntry.Kind.RESERVED -> "RSV" to status.reserved
        LogEntry.Kind.UNEXPECTED -> "ERR" to c.bad
        LogEntry.Kind.CONNECTION -> "LINK" to c.highlight
        LogEntry.Kind.COMMAND -> "CMD" to status.portOpen
        LogEntry.Kind.CAMERA -> "CAM" to c.ink2
    }
    val mono = MaterialTheme.typography.bodySmall.copy(fontFamily = PlexMono)
    Row(
        Modifier
            .fillMaxWidth()
            .background(if (entry.kind == LogEntry.Kind.UNEXPECTED) c.bad.copy(alpha = 0.10f) else Color.Transparent)
            .padding(horizontal = 12.dp, vertical = 5.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(timeFormat.format(Date(entry.timeMillis)), style = mono, color = c.dim)
        Text(
            tag,
            style = mono.copy(fontWeight = FontWeight.SemiBold),
            color = tagColor,
            modifier = Modifier.width(34.dp),
        )
        Text(
            entry.text,
            style = mono,
            color = when (entry.kind) {
                LogEntry.Kind.RESERVED -> status.reserved
                LogEntry.Kind.UNEXPECTED -> c.bad
                else -> c.ink
            },
        )
    }
    HorizontalDivider(color = c.hairline, thickness = 1.dp)
}

private fun ConnectionState.label(): String = when (this) {
    is ConnectionState.Unsupported -> "Unsupported device"
    ConnectionState.Disconnected -> "Disconnected"
    is ConnectionState.DeviceDetected -> "Device detected"
    is ConnectionState.PortOpen -> "Connected (ports open)"
    is ConnectionState.ReceivingData -> "Receiving data"
}

private fun ConnectionState.detail(): String? = when (this) {
    is ConnectionState.Unsupported -> "$reason — USB tool cannot connect; simulator still available"
    ConnectionState.Disconnected -> null
    is ConnectionState.DeviceDetected -> deviceName
    is ConnectionState.PortOpen -> "$deviceName — $portInfo"
    is ConnectionState.ReceivingData -> "$deviceName — $portInfo"
}

@Composable
private fun ConnectionState.indicatorColor(): Color {
    val status = LocalStatusColors.current
    return when (this) {
        is ConnectionState.Unsupported -> MaterialTheme.colorScheme.error
        ConnectionState.Disconnected -> Ati.colors.dim
        is ConnectionState.DeviceDetected -> status.detected
        is ConnectionState.PortOpen -> status.portOpen
        is ConnectionState.ReceivingData -> status.receiving
    }
}
