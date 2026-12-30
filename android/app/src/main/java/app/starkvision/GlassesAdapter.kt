package app.starkvision

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.YuvImage
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.exifinterface.media.ExifInterface
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.withResumed
import com.meta.wearable.dat.camera.Camera
import com.meta.wearable.dat.camera.addCamera
import com.meta.wearable.dat.camera.types.PhotoData
import com.meta.wearable.dat.camera.types.StreamConfiguration
import com.meta.wearable.dat.camera.types.StreamError
import com.meta.wearable.dat.camera.types.StreamState
import com.meta.wearable.dat.camera.types.VideoFrame
import com.meta.wearable.dat.camera.types.VideoQuality
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.selectors.AutoDeviceSelector
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.core.types.Permission
import com.meta.wearable.dat.core.types.PermissionStatus
import com.meta.wearable.dat.core.types.RegistrationState
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull

/** One foreground session. Only an explicit capture sends a JPEG to the app. */
internal class GlassesAdapter(
    private val activity: ComponentActivity,
    private val onFrame: (Photo, CaptureAction) -> Unit,
    private val onPreview: (Bitmap?) -> Unit,
    onState: (GlassesPhase, String) -> Unit,
) : DefaultLifecycleObserver {
    private val state = GlassesState(onState)
    private var pending: Pair<Photo, CaptureAction>? = null

    private companion object {
        // DAT initialization belongs to the application, not each Activity recreation.
        var initialized = false
    }

    private class GlassesError(val detail: String) : Exception(detail)

    private var connection: Job? = null
    private var captureJob: Job? = null
    private var camera: Camera? = null
    private var activeSession: DeviceSession? = null
    private var closed = false
    private var foregroundOnly = false
    private var bluetoothAnswer: CompletableDeferred<Boolean>? = null
    private var cameraAnswer: CompletableDeferred<Unit>? = null
    private val bluetooth = activity.registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted -> bluetoothAnswer?.complete(granted) }
    private val wearableCamera = activity.registerForActivityResult(
        Wearables.RequestPermissionContract()
    ) { result ->
        val answer = cameraAnswer ?: return@registerForActivityResult
        result.onSuccess {
            if (it == PermissionStatus.Granted) answer.complete(Unit)
            else answer.completeExceptionally(GlassesError("Allow glasses camera access in Meta AI and retry."))
        }.onFailure { error, _ ->
            answer.completeExceptionally(GlassesError(error.getLocalizedDescription(activity)))
        }
    }

    init {
        activity.lifecycle.addObserver(this)
    }

    fun connect() {
        if (closed || connection?.isCompleted == false || !state.begin()) return
        connection = activity.lifecycleScope.launch {
            var failure: String? = null
            try {
                withTimeout(180_000) {
                    authorize()
                    activity.lifecycle.withResumed { foregroundOnly = true }
                }
                stream()
            } catch (error: GlassesError) {
                failure = error.detail
            } catch (_: TimeoutCancellationException) {
                failure = "Connection timed out. Wear your glasses and check Meta AI."
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                failure = "Check Bluetooth, Meta AI and the glasses firmware."
            } finally {
                foregroundOnly = false
                captureJob?.cancel()
                camera = null
                activeSession = null
                bluetoothAnswer = null
                cameraAnswer = null
                onPreview(null)
                val captured = pending
                pending = null
                state.finish(failure)
                if (captured != null && !closed && failure == null &&
                    activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
                ) onFrame(captured.first, captured.second)
            }
        }
    }

    private suspend fun authorize() {
        val permission = Manifest.permission.BLUETOOTH_CONNECT
        if (activity.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            val answer = CompletableDeferred<Boolean>()
            bluetoothAnswer = answer
            state.status("Allow Nearby devices to find your glasses.")
            bluetooth.launch(permission)
            if (!answer.await()) throw GlassesError("Enable Nearby devices for Stark Vision in Android settings.")
        }
        if (!initialized) {
            Wearables.initialize(activity.applicationContext).onFailure { error, _ ->
                throw GlassesError(error.description)
            }
            initialized = true
        }
        state.status("Checking Meta AI registration…")
        val registration = withTimeoutOrNull(12_000) {
            Wearables.registrationState.first {
                it != RegistrationState.UNAVAILABLE && it != RegistrationState.UNREGISTERING
            }
        } ?: throw GlassesError("Check that Meta AI is installed, updated and connected to your glasses.")
        if (registration != RegistrationState.REGISTERED) {
            withTimeout(120_000) {
                val errors = launch(start = CoroutineStart.UNDISPATCHED) {
                    Wearables.registrationErrorStream.collect {
                        throw GlassesError(it.getLocalizedDescription(activity))
                    }
                }
                try {
                    state.status("Finish registering Stark Vision in Meta AI.")
                    activity.lifecycle.withResumed {
                        if (Wearables.registrationState.value == RegistrationState.AVAILABLE) {
                            Wearables.startRegistration(activity)
                        }
                    }
                    var registering = registration == RegistrationState.REGISTERING
                    Wearables.registrationState.first {
                        if (it == RegistrationState.REGISTERING) registering = true
                        if (registering && it == RegistrationState.AVAILABLE) {
                            throw GlassesError("Registration cancelled. Retry when you’re ready.")
                        }
                        it == RegistrationState.REGISTERED
                    }
                } finally {
                    errors.cancel()
                }
            }
        }

        val status = withTimeout(15_000) { Wearables.checkPermissionStatus(Permission.CAMERA) }.fold(
            onSuccess = { it },
            onFailure = { error, _ -> throw GlassesError(error.description) },
        )
        if (status != PermissionStatus.Granted) {
            state.status("Allow glasses camera access in Meta AI.")
            val answer = CompletableDeferred<Unit>()
            cameraAnswer = answer
            activity.lifecycle.withResumed { wearableCamera.launch(Permission.CAMERA) }
            answer.await()
        }
    }

    // Only the SDK's registration state can authorize the camera. Never trust URL contents.
    fun handleIntent(intent: Intent) {
        if (!closed && intent.action == Intent.ACTION_VIEW && intent.data?.scheme == "starkvision"
            && connection?.isActive == true && !foregroundOnly
        ) state.status("Checking access with Meta AI…")
    }

    private suspend fun stream(): Unit = coroutineScope {
        state.status("Waiting for your glasses…")
        val selector = AutoDeviceSelector()
        withTimeout(30_000) { selector.activeDeviceFlow().first { it != null } }
        val session = Wearables.createSession(selector).fold(
            onSuccess = { it },
            onFailure = { error, _ -> throw GlassesError(error.getLocalizedDescription(activity)) },
        )
        try {
            launch(start = CoroutineStart.UNDISPATCHED) {
                Wearables.registrationState.collect {
                    if (it != RegistrationState.REGISTERED) throw GlassesError("Reconnect in Meta AI.")
                }
            }
            launch(start = CoroutineStart.UNDISPATCHED) {
                session.errors.collect {
                    // This compatibility advisory still allows a session on the paired device.
                    val message = it.getLocalizedDescription(activity)
                    if (it == DeviceSessionError.DWA_OUT_OF_STU_RANGE) state.status(message)
                    else throw GlassesError(message)
                }
            }
            launch(start = CoroutineStart.UNDISPATCHED) {
                session.state.collect { sessionState ->
                    when (sessionState) {
                        DeviceSessionState.PAUSED -> pauseCapture()
                        DeviceSessionState.STOPPED -> throw GlassesError("Glasses disconnected. Connect again.")
                        else -> Unit
                    }
                }
            }
            session.start()
            withTimeout(30_000) { session.state.first { it == DeviceSessionState.STARTED } }
            val configuration = StreamConfiguration(
                videoQuality = VideoQuality.LOW,
                frameRate = 7,
                compressVideo = false,
            )
            val attached = session.addCamera(configuration).fold(
                onSuccess = { it },
                onFailure = { error, _ -> throw GlassesError(error.getLocalizedDescription(activity)) },
            )
            activeSession = session
            camera = attached
            try {
                preview(session, attached)
            } finally {
                attached.stop()
            }
        } finally {
            session.stop()
        }
    }

    private fun pauseCapture() {
        captureJob?.cancel()
        state.pause()
        onPreview(null)
    }

    private suspend fun preview(session: DeviceSession, attached: Camera): Unit = coroutineScope {
        val stream = attached.stream
        val firstPreview = CompletableDeferred<Unit>()
        launch(start = CoroutineStart.UNDISPATCHED) {
            // The state flow initially replays STOPPED before the first start.
            var started = false
            stream.state.collect { current ->
                when (current) {
                    StreamState.PAUSED -> pauseCapture()
                    StreamState.CLOSED -> throw GlassesError("Camera closed. Connect again.")
                    StreamState.STOPPED -> if (started) throw GlassesError("Camera stopped. Connect again.")
                    else -> Unit
                }
                if (current != StreamState.STOPPED) started = true
            }
        }
        launch(start = CoroutineStart.UNDISPATCHED) {
            stream.errorStream.collect { error ->
                val message = error.getLocalizedDescription(activity)
                if (error == StreamError.CRITICAL_STREAM_ERROR) throw GlassesError(message)
                state.status(message)
            }
        }
        launch(Dispatchers.Default) {
            stream.videoStream.collect { frame ->
                val bitmap = decodePreview(frame) ?: return@collect
                withContext(Dispatchers.Main.immediate) {
                    if (stream.state.value == StreamState.STREAMING &&
                        session.state.value == DeviceSessionState.STARTED && state.preview()
                    ) {
                        onPreview(bitmap)
                        firstPreview.complete(Unit)
                    }
                }
            }
        }
        stream.start().onFailure { error, _ -> throw GlassesError(error.getLocalizedDescription(activity)) }
        withTimeout(30_000) { firstPreview.await() }
        awaitCancellation()
    }

    fun capture(action: CaptureAction) {
        if (closed || captureJob?.isActive == true) return
        val stream = camera?.stream
        if (stream == null || stream.state.value != StreamState.STREAMING ||
            activeSession?.state?.value != DeviceSessionState.STARTED
        ) {
            state.status("Connect your glasses and wait for the live preview.")
            return
        }
        if (!state.capture(action)) return
        captureJob = activity.lifecycleScope.launch {
            try {
                val photo = withTimeout(20_000) {
                    stream.capturePhoto().fold(
                        onSuccess = { it },
                        onFailure = { error, _ -> throw GlassesError(error.getLocalizedDescription(activity)) },
                    )
                }
                val image = withContext(Dispatchers.Default) { photoJpeg(photo) }
                if (stream === camera?.stream && connection?.isActive == true &&
                    activeSession?.state?.value == DeviceSessionState.STARTED &&
                    stream.state.value == StreamState.STREAMING
                ) {
                    // Finish SDK teardown before attaching or sending one still.
                    val requested = state.takeCapture() ?: return@launch
                    pending = image to requested
                    connection?.cancel()
                } else pauseCapture()
            } catch (_: TimeoutCancellationException) {
                state.captureError("Photo capture timed out. Try again.")
            } catch (error: CancellationException) {
                throw error
            } catch (error: GlassesError) {
                state.captureError(error.detail)
            } catch (_: Exception) {
                state.captureError("Could not read the photo. Try capturing again.")
            }
        }
    }

    fun stop() {
        pending = null
        state.stopping()
        captureJob?.cancel()
        connection?.cancel()
        onPreview(null)
    }

    override fun onPause(owner: LifecycleOwner) {
        // Registration and permission prompts temporarily switch to Meta AI.
        if (foregroundOnly) stop()
    }

    override fun onDestroy(owner: LifecycleOwner) = close()

    fun close() {
        if (closed) return
        closed = true
        stop()
        activity.lifecycle.removeObserver(this)
    }
}

private fun decodePreview(frame: VideoFrame): Bitmap? {
    if (frame.isCompressed || frame.isCodecConfig) return null
    val width = frame.width
    val height = frame.height
    val nv21 = previewNv21(frame.buffer, width, height) ?: return null
    val output = ByteArrayOutputStream()
    val yuv = YuvImage(nv21, ImageFormat.NV21, width, height, null)
    if (!yuv.compressToJpeg(Rect(0, 0, width, height), 75, output)) return null
    val bytes = output.toByteArray()
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
}

private fun photoJpeg(photo: PhotoData): Photo {
    val transform = Matrix()
    val bitmap = when (photo) {
        is PhotoData.Bitmap -> photo.bitmap
        is PhotoData.HEIC -> {
            val buffer = photo.data.duplicate().apply { rewind() }
            val bytes = ByteArray(buffer.remaining())
            buffer.get(bytes)
            val exif = ExifInterface(ByteArrayInputStream(bytes))
            if (exif.isFlipped) transform.postScale(-1f, 1f)
            if (exif.rotationDegrees != 0) transform.postRotate(exif.rotationDegrees.toFloat())
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            options.inJustDecodeBounds = false
            while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize.coerceAtLeast(1) > 3200) {
                options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
            }
            requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options))
        }
    }
    val scale = (1536f / maxOf(bitmap.width, bitmap.height)).coerceAtMost(1f)
    transform.postScale(scale, scale)
    val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, transform, true)
    val output = ByteArrayOutputStream()
    check(upright.compress(Bitmap.CompressFormat.JPEG, 88, output))
    return Photo(upright, output.toByteArray())
}
