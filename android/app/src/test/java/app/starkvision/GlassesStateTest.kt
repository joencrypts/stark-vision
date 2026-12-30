package app.starkvision

import org.junit.Assert.*
import org.junit.Test

class GlassesStateTest {
    private val changes = mutableListOf<Pair<GlassesPhase, String>>()
    private val state = GlassesState { phase, detail -> changes += phase to detail }

    @Test fun noCaptureUntilFirstPreviewAndNoDuplicateShots() {
        assertFalse(state.capture())
        assertTrue(state.begin())
        assertFalse(state.begin())
        assertFalse(state.capture())
        assertTrue(state.preview())
        assertTrue(state.capture())
        assertFalse(state.capture())
        assertTrue(state.preview())
        assertEquals(GlassesPhase.CAPTURING, state.phase)
        state.captureError("Try again")
        assertEquals(GlassesPhase.LIVE to "Try again", changes.last())
        assertTrue(state.capture())
    }

    @Test fun pauseInvalidatesPendingCaptureUntilAnotherFrame() {
        state.begin()
        state.preview()
        state.capture()
        state.pause()
        state.captureError("Late error")
        assertEquals(GlassesPhase.PAUSED, state.phase)
        assertFalse(state.capture())
        state.preview()
        assertTrue(state.capture())
    }

    @Test fun teardownIgnoresLateCallbacksAndRetainsNoActiveSession() {
        state.begin()
        state.preview()
        state.capture()
        state.stopping()
        assertFalse(state.begin())
        assertFalse(state.preview())
        state.pause()
        state.captureError("Late error")
        state.finish("Disconnected")
        state.status("Late callback")
        assertEquals(GlassesPhase.IDLE, changes.last().first)
        assertFalse(state.preview())
        assertFalse(state.capture())
        assertTrue(state.begin())
    }

    @Test fun quickSendAppliesOnlyToTheRequestedStill() {
        state.begin()
        state.preview()
        assertTrue(state.capture(CaptureAction.SEND))
        assertFalse(state.capture())
        assertEquals(CaptureAction.SEND, state.takeCapture())
        assertNull(state.takeCapture())
        state.finish(null)
        state.begin()
        state.preview()
        assertTrue(state.capture())
        assertEquals(CaptureAction.REVIEW, state.takeCapture())
    }

    @Test fun interruptionsDoNotCarryOverConsent() {
        for (interrupt in listOf<() -> Unit>(
            { state.pause() }, { state.captureError("Timed out") }, { state.stopping() },
            { state.finish("Disconnected") }
        )) {
            state.begin()
            state.preview()
            state.capture(CaptureAction.SEND)
            interrupt()
            assertNull(state.takeCapture())
            state.finish(null)
        }
    }

    @Test fun failedPermissionOrDisconnectAllowsExplicitRetry() {
        state.begin()
        state.finish("Access denied")
        assertEquals(GlassesPhase.FAILED to "Access denied", changes.last())
        assertFalse(state.phase.active)
        assertFalse(state.preview())
        assertTrue(state.begin())
        state.preview()
        state.finish("Disconnected")
        assertFalse(state.phase.active)
        assertFalse(state.capture())
        assertTrue(state.begin())
        assertFalse(state.capture())
    }
}
