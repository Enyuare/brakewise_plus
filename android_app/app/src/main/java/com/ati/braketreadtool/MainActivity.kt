package com.ati.braketreadtool

import android.graphics.Color
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import com.ati.braketreadtool.ui.ToolScreen
import com.ati.braketreadtool.ui.theme.ATIBrakeTreadToolTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // A tool screen that sits foregrounded for long stretches: keep it on,
        // which also stops OEM battery managers killing the process (and with
        // it the connection, log and captures). Only while in the foreground.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // Feature availability (midi/usb-host, required="false" in the manifest)
        // is detected by MidiToolConnection and shown as Unsupported in the UI.
        setContent {
            // Opens on the ATI navy look whatever the system theme; the light
            // variant is there for bright shop floors.
            var dark by rememberSaveable { mutableStateOf(true) }
            // Transparent bars over the app's own ground: their icons follow
            // the in-app theme, not the system one.
            LaunchedEffect(dark) {
                val bars = if (dark) {
                    SystemBarStyle.dark(Color.TRANSPARENT)
                } else {
                    SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
            }
            ATIBrakeTreadToolTheme(darkTheme = dark) {
                ToolScreen(
                    darkTheme = dark,
                    onDarkThemeChange = { dark = it },
                )
            }
        }
    }
}
