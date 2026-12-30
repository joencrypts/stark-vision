package app.starkvision

internal enum class CaptureAction { REVIEW, SEND }

/** A session can be streaming before the first usable preview arrives. */
internal enum class GlassesPhase {
    IDLE, CONNECTING, LIVE, PAUSED, CAPTURING, STOPPING, FAILED;

    val active get() = this != IDLE && this != FAILED
}

/** Kept on the main thread. A stopped or interrupted session cannot deliver a late still. */
internal class GlassesState(private val changed: (GlassesPhase, String) -> Unit) {
    private var action: CaptureAction? = null
    var phase = GlassesPhase.IDLE
        private set

    private fun update(next: GlassesPhase, detail: String) {
        if (next != GlassesPhase.CAPTURING) action = null
        phase = next
        changed(next, detail)
    }

    fun begin(): Boolean {
        if (phase.active) return false
        update(GlassesPhase.CONNECTING, "Checking access to your glasses…")
        return true
    }

    fun status(detail: String) {
        if (phase.active && phase != GlassesPhase.STOPPING) update(phase, detail)
    }

    fun preview(): Boolean {
        if (phase == GlassesPhase.CONNECTING || phase == GlassesPhase.PAUSED) {
            update(GlassesPhase.LIVE, "Live preview • Capture a photo to review before sending.")
        }
        return phase == GlassesPhase.LIVE || phase == GlassesPhase.CAPTURING
    }

    fun pause() {
        if (phase.active && phase != GlassesPhase.STOPPING) {
            update(GlassesPhase.PAUSED, "Put your glasses on and check the camera to resume.")
        }
    }

    fun capture(request: CaptureAction = CaptureAction.REVIEW): Boolean {
        if (phase != GlassesPhase.LIVE) return false
        action = request
        update(GlassesPhase.CAPTURING, "Capturing one photo…")
        return true
    }

    fun takeCapture(): CaptureAction? {
        val requested = action ?: return null
        stopping()
        return requested
    }

    fun captureError(detail: String) {
        if (phase == GlassesPhase.CAPTURING) update(GlassesPhase.LIVE, detail)
    }

    fun stopping() {
        if (phase.active) update(GlassesPhase.STOPPING, "Closing the glasses camera…")
    }

    fun finish(error: String?) {
        if (error == null || phase == GlassesPhase.STOPPING) {
            update(GlassesPhase.IDLE, "Preview stopped. Connect again when you’re ready.")
        } else {
            update(GlassesPhase.FAILED, error)
        }
    }
}
