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
class GlassesAdapter(
    private val activity: ComponentActivity,
    private val onStatus: (String) -> Unit,
    private val onFrame: (ByteArray) -> Unit,
    private val onPreview: (Bitmap?) -> Unit,
    private val onState: (State) -> Unit,
) : DefaultLifecycleObserver {
    enum class State { IDLE, CONNECTING, LIVE }

    private companion object {
        // DAT initialization belongs to the application, not each Activity recreation.
        var initialized = false
    }

    private class GlassesError(val detail: String) : Exception(detail)

    private var connection: Job? = null
    private var captureJob: Job? = null
    private var camera: Camera? = null
    private var closed = false
    private var foregroundOnly = false
    private var bluetoothAnswer: CompletableDeferred<Boolean>? = null
    private var cameraAnswer: CompletableDeferred<Boolean>? = null
    private val bluetooth = activity.registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted -> bluetoothAnswer?.complete(granted) }
    private val wearableCamera = activity.registerForActivityResult(
        Wearables.RequestPermissionContract()
    ) { result ->
        cameraAnswer?.complete(result.getOrDefault(PermissionStatus.Denied) == PermissionStatus.Granted)
    }

    init {
        activity.lifecycle.addObserver(this)
    }

    fun connect() {
        if (closed || connection?.isCompleted == false) return
        connection = activity.lifecycleScope.launch {
            try {
                onState(State.CONNECTING)
                authorize()
                activity.lifecycle.withResumed { foregroundOnly = true }
                stream()
            } catch (error: GlassesError) {
                onStatus(error.detail)
            } catch (_: TimeoutCancellationException) {
                onStatus("Connection timed out. Check Meta AI, wear your glasses and reconnect.")
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                onStatus("Could not connect. Check Bluetooth, Meta AI and the glasses firmware.")
            } finally {
                foregroundOnly = false
                captureJob?.cancel()
                camera = null
                bluetoothAnswer = null
                cameraAnswer = null
                onPreview(null)
                onState(State.IDLE)
            }
        }
    }

    private suspend fun authorize() {
        val permission = Manifest.permission.BLUETOOTH_CONNECT
        if (activity.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            val answer = CompletableDeferred<Boolean>()
            bluetoothAnswer = answer
            bluetooth.launch(permission)
            if (!answer.await()) throw GlassesError("Allow Nearby devices to connect to glasses.")
        }
        if (!initialized) {
            Wearables.initialize(activity.applicationContext).onFailure { error, _ ->
                throw GlassesError(error.description)
            }
            initialized = true
        }
        onStatus("Checking Meta AI registration…")
        val state = withTimeoutOrNull(12_000) {
            Wearables.registrationState.first {
                it != RegistrationState.UNAVAILABLE && it != RegistrationState.UNREGISTERING
            }
        } ?: throw GlassesError("Check that Meta AI is installed, updated and connected to your glasses.")
        if (state != RegistrationState.REGISTERED) {
            withTimeout(120_000) {
                val errors = launch(start = CoroutineStart.UNDISPATCHED) {
                    Wearables.registrationErrorStream.collect {
                        throw GlassesError(it.getLocalizedDescription(activity))
                    }
                }
                try {
                    onStatus("Finish registering Stark Vision in Meta AI.")
                    activity.lifecycle.withResumed {
                        if (Wearables.registrationState.value == RegistrationState.AVAILABLE) {
                            Wearables.startRegistration(activity)
                        }
                    }
                    var registering = state == RegistrationState.REGISTERING
                    Wearables.registrationState.first {
                        if (it == RegistrationState.REGISTERING) registering = true
                        if (registering && it == RegistrationState.AVAILABLE) {
                            throw GlassesError("Registration cancelled. Tap Glasses to try again.")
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
            onStatus("Allow glasses camera access in Meta AI.")
            val answer = CompletableDeferred<Boolean>()
            cameraAnswer = answer
            activity.lifecycle.withResumed { wearableCamera.launch(Permission.CAMERA) }
            if (!answer.await()) throw GlassesError("Glasses camera permission was not granted.")
        }
    }

    // Only the SDK's registration state can authorize the camera. Never trust URL contents.
    fun handleIntent(intent: Intent) {
        if (!closed && intent.action == Intent.ACTION_VIEW && intent.data?.scheme == "starkvision"
            && connection?.isActive == true && !foregroundOnly
        ) onStatus("Checking access with Meta AI…")
    }

    private suspend fun stream(): Unit = coroutineScope {
        onStatus("Waiting for your glasses…")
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
                    if (it == DeviceSessionError.DWA_OUT_OF_STU_RANGE) onStatus(message)
                    else throw GlassesError(message)
                }
            }
            launch(start = CoroutineStart.UNDISPATCHED) {
                session.state.collect { state ->
                    when (state) {
                        DeviceSessionState.PAUSED -> {
                            onPreview(null)
                            onStatus("Glasses paused. Put them on to resume.")
                        }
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
            camera = attached
            try {
                preview(attached)
            } finally {
                attached.stop()
            }
        } finally {
            session.stop()
        }
    }

    private suspend fun preview(attached: Camera): Unit = coroutineScope {
        val stream = attached.stream
        launch(start = CoroutineStart.UNDISPATCHED) {
            // The state flow initially replays STOPPED before the first start.
            var started = false
            stream.state.collect { state ->
                onState(if (state == StreamState.STREAMING) State.LIVE else State.CONNECTING)
                when (state) {
                    StreamState.STREAMING -> onStatus("Glasses live. Capture to select one photo.")
                    StreamState.PAUSED -> {
                        onPreview(null)
                        onStatus("Camera paused. Check your glasses.")
                    }
                    StreamState.CLOSED -> throw GlassesError("Camera closed. Connect again.")
                    StreamState.STOPPED -> if (started) throw GlassesError("Camera stopped. Connect again.")
                    else -> Unit
                }
                if (state != StreamState.STOPPED) started = true
            }
        }
        launch(start = CoroutineStart.UNDISPATCHED) {
            stream.errorStream.collect { error ->
                val message = error.getLocalizedDescription(activity)
                if (error == StreamError.CRITICAL_STREAM_ERROR) throw GlassesError(message)
                onStatus(message)
            }
        }
        launch(Dispatchers.Default) {
            stream.videoStream.collect { frame ->
                val bitmap = decodePreview(frame) ?: return@collect
                withContext(Dispatchers.Main.immediate) {
                    if (stream.state.value == StreamState.STREAMING) onPreview(bitmap)
                }
            }
        }
        stream.start().onFailure { error, _ -> throw GlassesError(error.getLocalizedDescription(activity)) }
        withTimeout(30_000) { stream.state.first { it == StreamState.STREAMING } }
        awaitCancellation()
    }

    fun capture() {
        if (closed || captureJob?.isActive == true) return
        val stream = camera?.stream
        if (stream == null || stream.state.value != StreamState.STREAMING) {
            onStatus("Connect your glasses and wait for the live preview.")
            return
        }
        captureJob = activity.lifecycleScope.launch {
            try {
                onStatus("Capturing photo…")
                val photo = withTimeout(20_000) {
                    stream.capturePhoto().fold(
                        onSuccess = { it },
                        onFailure = { error, _ -> throw GlassesError(error.getLocalizedDescription(activity)) },
                    )
                }
                val bytes = withContext(Dispatchers.Default) { photoJpeg(photo) }
                if (stream === camera?.stream && connection?.isActive == true) {
                    // The attachment replaces the live view. Never leave an invisible preview running.
                    stop()
                    onFrame(bytes)
                }
            } catch (_: TimeoutCancellationException) {
                onStatus("Photo capture timed out. Try again.")
            } catch (error: CancellationException) {
                throw error
            } catch (error: GlassesError) {
                onStatus(error.detail)
            } catch (_: Exception) {
                onStatus("Could not read the photo. Try capturing again.")
            }
        }
    }

    fun stop() {
        captureJob?.cancel()
        connection?.cancel()
        onPreview(null)
        if (!closed) onStatus("Glasses stopped.")
    }

    override fun onStop(owner: LifecycleOwner) {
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

// Uncompressed DAT frames are packed I420. YuvImage accepts NV21, which interleaves V and U.
private fun decodePreview(frame: VideoFrame): Bitmap? {
    if (frame.isCompressed || frame.isCodecConfig) return null
    val width = frame.width
    val height = frame.height
    if (width !in 2..1920 || height !in 2..1920 || width % 2 != 0 || height % 2 != 0) return null
    val pixels = width * height
    val source = frame.buffer.duplicate()
    if (source.remaining() != pixels * 3 / 2) return null
    val nv21 = ByteArray(source.remaining())
    source.get(nv21, 0, pixels)
    val u = source.position()
    val v = u + pixels / 4
    for (index in 0 until pixels / 4) {
        nv21[pixels + 2 * index] = source.get(v + index)
        nv21[pixels + 2 * index + 1] = source.get(u + index)
    }
    val output = ByteArrayOutputStream()
    val yuv = YuvImage(nv21, ImageFormat.NV21, width, height, null)
    if (!yuv.compressToJpeg(Rect(0, 0, width, height), 75, output)) return null
    val bytes = output.toByteArray()
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
}

private fun photoJpeg(photo: PhotoData): ByteArray {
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
    return output.toByteArray()
}
