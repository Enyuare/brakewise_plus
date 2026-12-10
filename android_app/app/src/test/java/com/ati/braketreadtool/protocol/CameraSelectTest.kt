package com.ati.braketreadtool.protocol

import org.junit.Assert.assertEquals
import org.junit.Test

/** ICD App -> Tool: camera select, `B0 15 VV`, 0 = front, 1 = side. */
class CameraSelectTest {

    private fun wireBytes(camera: ToolCamera): String {
        val status = 0xB0 or ToolProtocol.TOOL_CHANNEL
        return "%02X %02X %02X".format(status, ToolCommands.CAMERA_SELECT_CC, camera.wireValue)
    }

    @Test
    fun `cc number is 21`() = assertEquals(21, ToolCommands.CAMERA_SELECT_CC)

    @Test
    fun `front encodes as B0 15 00`() = assertEquals("B0 15 00", wireBytes(ToolCamera.FRONT))

    @Test
    fun `side encodes as B0 15 01`() = assertEquals("B0 15 01", wireBytes(ToolCamera.SIDE))

    @Test
    fun `buttons are labeled front camera and side camera`() =
        assertEquals(listOf("Front camera", "Side camera"), ToolCamera.entries.map { it.label })

    @Test
    fun `only 0 and 1 are ever sent`() =
        assertEquals(setOf(0, 1), ToolCamera.entries.map { it.wireValue }.toSet())
}
