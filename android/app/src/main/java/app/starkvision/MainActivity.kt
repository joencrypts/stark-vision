package app.starkvision

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import android.text.InputFilter
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    private val vault by lazy { Vault(this) }
    private val client = VisionClient()
    private val captureFile get() = File(cacheDir, "capture/phone.jpg")
    private val history = mutableListOf<Turn>()
    private var profile: Profile? = null
    private var photo: Photo? = null
    private var mode = Mode.ASK
    private var request: Job? = null
    private var decoding: Job? = null
    private var speaker: TextToSpeech? = null
    private var speechReady = false
    private lateinit var glasses: GlassesAdapter
    private lateinit var screen: ScrollView
    private lateinit var frame: ImageView
    private lateinit var empty: LinearLayout
    private lateinit var info: TextView
    private lateinit var prompt: EditText
    private lateinit var submit: Button
    private lateinit var remove: Button
    private lateinit var glassesTitle: TextView
    private lateinit var glassesDetail: TextView
    private lateinit var previewDetail: TextView
    private lateinit var connect: Button
    private lateinit var help: LinearLayout
    private lateinit var dictateButton: Button
    private lateinit var speak: CheckBox
    private var phase = GlassesPhase.IDLE
    private var imageSource = ""
    private lateinit var glassActions: LinearLayout
    private lateinit var captureFrame: Button
    private lateinit var answerBox: LinearLayout
    private lateinit var answer: TextView
    private val controls = mutableListOf<View>()
    private val modes = mutableListOf<Button>()

    private val audioDevices = object : AudioDeviceCallback() {
        override fun onAudioDevicesRemoved(devices: Array<out AudioDeviceInfo>) {
            if (devices.any { it.isSink }) {
                speaker?.stop()
                speak.isChecked = false
            }
        }
    }

    private val takePhoto = registerForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) loadPhoto("Phone camera", captureFile) { ImageDecoder.createSource(captureFile) }
        else captureFile.delete()
    }
    private val pickPhoto = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) loadPhoto("Imported photo") { ImageDecoder.createSource(contentResolver, uri) }
    }
    private val speech = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val words = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        if (result.resultCode == RESULT_OK && !words.isNullOrBlank()) {
            prompt.setText(words)
            prompt.setSelection(prompt.length())
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        profile = runCatching { vault.active() }.getOrNull()
        WindowCompat.setDecorFitsSystemWindows(window, false)
        render()
        glasses = GlassesAdapter(this, { image, action ->
            showPhoto(image, "Glasses photo")
            if (action == CaptureAction.SEND) sendOrCancel()
        }, ::preview) { next, detail ->
            phase = next
            glassesTitle.text = when (next) {
                GlassesPhase.CONNECTING -> "Connecting to Meta"
                GlassesPhase.FAILED -> "Glasses unavailable"
                GlassesPhase.PAUSED -> "Preview paused"
                GlassesPhase.STOPPING -> "Stopping preview"
                else -> "Meta glasses"
            }
            glassesDetail.text = detail
            if (photo == null) previewDetail.text = detail
            refresh()
        }
        getSystemService(AudioManager::class.java)?.registerAudioDeviceCallback(audioDevices, null)
        glasses.handleIntent(intent)
        speaker = TextToSpeech(this) { speechReady = it == TextToSpeech.SUCCESS }
        refresh()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        glasses.handleIntent(intent)
    }

    private fun render() {
        screen = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(ink)
            setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or
                    WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                val margin = maxOf(dp(18), (resources.displayMetrics.widthPixels - dp(600)) / 2)
                view.setPadding(margin + bars.left, bars.top, margin + bars.right, bars.bottom)
                insets
            }
        }
        val column = stack().apply {
            gravity = Gravity.TOP
            setPadding(0, dp(12), 0, dp(32))
        }
        screen.addView(column)
        val top = column.place(stack(true))
        top.place(ImageView(this).apply { setImageResource(R.drawable.mark) }, width = dp(34), height = dp(34))
        top.place(label("Stark Vision", 23, white, true), width = 0, weight = 1f, gap = 10)
        controls += top.place(action("Settings") { settings() }, width = wrap)

        val finder = column.place(Viewfinder(this).apply {
            background = shape(panel, 22)
            clipToOutline = true
            minimumHeight = dp(185)
        }, 16)
        empty = stack().apply {
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(18), dp(24), dp(18))
            place(ImageView(this@MainActivity).apply { setImageResource(R.drawable.glasses) },
                width = dp(116), height = dp(52))
            glassesTitle = place(label("Meta glasses", 20, white, true).apply {
                gravity = Gravity.CENTER
            }, 10)
            glassesDetail = place(label("Pair in Meta AI, then put on your glasses.", 14, muted).apply {
                gravity = Gravity.CENTER
                accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            }, 5)
        }
        finder.addView(empty, FrameLayout.LayoutParams(fill, wrap, Gravity.CENTER))
        frame = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            visibility = View.GONE
        }
        finder.addView(frame, fill, dp(284))
        previewDetail = column.place(label("", 13, mint).apply {
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }, 8)
        connect = column.place(action("Connect glasses", true) {
            speaker?.stop()
            glasses.connect()
        }, 12)
        controls += connect
        help = column.place(stack(true), 2)
        fun helpButton(title: String, click: () -> Unit) {
            controls += help.place(action(title, click = click).apply {
                subtle()
            }, width = 0, weight = 1f)
        }
        helpButton("Setup guide") { guide() }
        helpButton("Phone fallback") { fallback() }

        glassActions = column.place(stack(true), 10)
        captureFrame = glassActions.place(action("Capture frame", true) {
            glasses.capture(CaptureAction.REVIEW)
        }, width = 0, weight = 1f)
        glassActions.place(action("Stop preview") { glasses.stop() }, width = 0, weight = 1f, gap = 8)
        remove = column.place(action("Remove photo") { showPhoto(null) }, 10)

        val selectors = column.place(stack(true), 10)
        for (item in Mode.entries) {
            val button = action(item.label) {
                mode = item
                refresh()
            }.apply { setPadding(dp(2), dp(8), dp(2), dp(8)) }
            modes += selectors.place(button, width = 0, weight = if (item == Mode.ASK) 0.8f else 1.15f,
                gap = if (modes.isEmpty()) 0 else 5)
            controls += button
        }
        prompt = column.place(field("Ask a question").apply {
            setSingleLine(false)
            minLines = 2
            maxLines = 5
            gravity = Gravity.TOP or Gravity.START
            background = shape(panel)
            filters = arrayOf(InputFilter.LengthFilter(8000))
        }, 12)
        val row = column.place(stack(true), 12)
        dictateButton = row.place(action("Dictate") { dictate() }, width = dp(92))
        submit = row.place(action("Send", true) { sendOrCancel() }, width = 0, weight = 1f, gap = 10)
        info = column.place(label("", 13, muted).apply {
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }, 10)
        speak = column.place(CheckBox(this).apply {
            text = "Speak replies"
            setTextColor(white)
            textSize = 14f
            minHeight = dp(48)
            setOnClickListener {
                if (isChecked) {
                    isChecked = false
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle("Speak replies aloud?")
                        .setMessage("Select your glasses as Android’s media output first. Replies may play through the phone speaker if the audio route changes.")
                        .setNegativeButton("Cancel", null)
                        .setPositiveButton("Enable") { _, _ -> isChecked = true }.show()
                } else speaker?.stop()
            }
        }, 4, width = wrap)
        answerBox = column.place(stack().apply {
            background = shape(panel)
            setPadding(dp(16), dp(16), dp(16), dp(16))
            visibility = View.GONE
        }, 18)
        answerBox.place(label("Answer", 14, mint, true))
        answer = answerBox.place(label("", 18).apply { setTextIsSelectable(true) }, 8)
        val playback = answerBox.place(stack(true), 14)
        playback.place(action("Read aloud") { readAloud() }, width = 0, weight = 1f)
        playback.place(action("Stop") { speaker?.stop() }, width = wrap, gap = 6)
        playback.place(action("New chat") { resetChat() }, width = 0, weight = 1f, gap = 6)
        setContentView(screen)
    }

    private fun settings() {
        speaker?.stop()
        if (phase.active) glasses.stop()
        connections(vault, profile) {
            profile = it
            resetChat()
        }
    }

    private fun guide() {
        AlertDialog.Builder(this)
            .setTitle("Set up Meta glasses")
            .setMessage("1. Turn on Bluetooth, pair in Meta AI and update your glasses.\n\n" +
                "2. For a development build, verify your Meta developer account. In Meta AI, go to Settings → App Info and tap the app version five times to enable Developer Mode.\n\n" +
                "3. Put your glasses on. Tap Connect glasses and approve Nearby devices and camera access.\n\n" +
                "4. Capture one photo to review, then send it to the provider you chose in Settings.")
            .setNegativeButton("Close", null)
            .setNeutralButton("App settings") { _, _ ->
                launchExternal {
                    startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                }
            }
            .setPositiveButton("Open Meta AI") { _, _ ->
                launchExternal {
                    startActivity(packageManager.getLaunchIntentForPackage("com.facebook.stella")
                        ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.facebook.stella")))
                }
            }.show()
    }

    private fun fallback() {
        if (phase.active || photo != null) return
        AlertDialog.Builder(this)
            .setTitle("Use the phone for one photo")
            .setItems(arrayOf("Phone camera", "Choose a saved photo")) { _, choice ->
                if (choice == 0) camera() else launchExternal {
                    pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }
            }.setNegativeButton("Cancel", null).show()
    }

    private fun refresh() {
        val live = phase == GlassesPhase.LIVE
        val working = request != null || decoding != null || phase == GlassesPhase.CAPTURING ||
            phase == GlassesPhase.STOPPING
        val idle = photo == null && !phase.active
        connect.visibility = if (idle) View.VISIBLE else View.GONE
        connect.text = if (phase == GlassesPhase.FAILED) "Retry connection" else "Connect glasses"
        help.visibility = connect.visibility
        glassActions.visibility = if (phase.active) View.VISIBLE else View.GONE
        captureFrame.isEnabled = live
        captureFrame.alpha = if (live) 1f else 0.5f
        previewDetail.visibility = if (live || phase == GlassesPhase.CAPTURING || photo != null) {
            View.VISIBLE
        } else View.GONE
        if (photo != null) previewDetail.text = "$imageSource attached"
        dictateButton.isEnabled = !phase.active && !working
        dictateButton.alpha = if (dictateButton.isEnabled) 1f else 0.5f
        controls.forEach {
            it.isEnabled = !working
            it.alpha = if (working) 0.5f else 1f
        }
        prompt.isEnabled = !working
        remove.visibility = if (photo == null) View.GONE else View.VISIBLE
        remove.isEnabled = !working
        for ((index, button) in modes.withIndex()) {
            button.isSelected = mode.ordinal == index
            button.tint(button.isSelected)
        }
        prompt.hint = when (mode) {
            Mode.ASK -> "Ask about the photo or type a question"
            Mode.TRANSLATE -> "Target language (English by default)"
            else -> "Optional details to focus on"
        }
        submit.isEnabled = request != null || (!working && (!phase.active || (live && profile != null)))
        submit.alpha = if (submit.isEnabled) 1f else 0.5f
        submit.tint(photo != null || live || request != null)
        submit.text = when {
            request != null -> "Cancel"
            decoding != null -> "Preparing photo…"
            phase == GlassesPhase.CAPTURING -> "Capturing…"
            profile == null -> "Set up a provider"
            live -> "Capture & send to " + profile!!.provider.label
            else -> "Send to " + profile!!.provider.label
        }
        info.text = when {
            request != null -> "Waiting for an answer…"
            phase.active && profile == null -> "Capture a frame, then add your provider API key."
            profile == null -> "Use your own API key. Sending a request may incur charges."
            live -> "Capture & send shares one glasses photo with " + profile!!.host
            phase.active -> "Preview stays on your device."
            else -> (if (photo != null) "One photo and text" else "Text only") + " • " + profile!!.host
        }
    }

    private fun preview(bitmap: Bitmap?) {
        if (photo != null) return
        frame.visibility = if (bitmap == null) View.GONE else View.VISIBLE
        frame.setImageBitmap(bitmap)
        frame.contentDescription = if (bitmap == null) null else "Glasses preview, not attached"
        empty.visibility = if (bitmap == null) View.VISIBLE else View.GONE
    }

    private fun showPhoto(value: Photo?, source: String = "") {
        photo = value
        imageSource = source
        frame.visibility = if (value == null) View.GONE else View.VISIBLE
        frame.setImageBitmap(value?.bitmap)
        frame.contentDescription = if (value != null) "$source attached" else null
        empty.visibility = if (value == null) View.VISIBLE else View.GONE
        refresh()
    }

    private fun camera() {
        launchExternal {
            captureFile.parentFile?.mkdirs()
            captureFile.delete()
            val uri = FileProvider.getUriForFile(this, "$packageName.photos", captureFile)
            takePhoto.launch(uri)
        }
    }

    private fun launchExternal(block: () -> Unit) {
        try {
            block()
        } catch (_: Exception) {
            info.text = "This feature isn't available on this device."
        }
    }

    private fun loadPhoto(origin: String, file: File? = null, source: () -> ImageDecoder.Source) {
        if (request != null) return
        decoding?.cancel()
        decoding = lifecycleScope.launch {
            val result = try {
                withContext(Dispatchers.IO) { decodePhoto(source()) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            } finally {
                file?.delete()
            }
            decoding = null
            showPhoto(result, origin)
            if (result == null) info.text = "That image could not be opened. Try a different photo."
        }
        refresh()
    }

    private fun sendOrCancel() {
        if (request != null) {
            request?.cancel()
            request = null
            refresh()
            return
        }
        val current = profile ?: return settings()
        if (phase.active) {
            if (phase == GlassesPhase.LIVE) glasses.capture(CaptureAction.SEND)
            return
        }
        val question = prompt.text.toString().trim()
        val selected = mode
        val image = photo?.jpeg
        if (image == null && (question.isBlank() || selected != Mode.ASK)) {
            info.text = "Attach a photo or switch to Ask and type a question."
            return
        }
        speaker?.stop()
        val previous = history.toList()
        prompt.clearFocus()
        window.insetsController?.hide(WindowInsets.Type.ime())
        request = lifecycleScope.launch {
            val result = try {
                withContext(Dispatchers.IO) { client.ask(current, selected, question, image, previous) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                request = null
                refresh()
                info.text = (e as? VisionError)?.message ?: "Unable to send. Check your connection."
                return@launch
            }
            history += Turn(question.ifBlank { selected.prompt }, result.take(8000))
            if (history.size > 6) history.removeAt(0)
            request = null
            prompt.setText("")
            showPhoto(null)
            answer.text = result
            if (speak.isChecked && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) readAloud()
            answerBox.visibility = View.VISIBLE
            answer.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED)
            screen.post { screen.fullScroll(View.FOCUS_DOWN) }
        }
        refresh()
    }

    private fun resetChat() {
        request?.cancel()
        request = null
        speaker?.stop()
        history.clear()
        answer.text = ""
        answerBox.visibility = View.GONE
        refresh()
    }

    private fun dictate() {
        speaker?.stop()
        launchExternal {
            speech.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, "Ask Stark Vision"))
        }
    }

    private fun readAloud() {
        val engine = speaker
        if (!speechReady || engine == null) {
            Toast.makeText(this, "Set up a text-to-speech voice first.", Toast.LENGTH_SHORT).show()
            return
        }
        engine.stop()
        val media = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_NONE)
            .build()
        if (engine.setAudioAttributes(media) != TextToSpeech.SUCCESS) {
            speak.isChecked = false
            Toast.makeText(this, "Check your media output and voice settings.", Toast.LENGTH_SHORT).show()
            return
        }
        answer.text.toString().chunked(TextToSpeech.getMaxSpeechInputLength() - 1).forEachIndexed { index, text ->
            engine.speak(text, TextToSpeech.QUEUE_ADD, null, "answer-$index")
        }
    }

    override fun onStop() {
        speaker?.stop()
        super.onStop()
    }

    override fun onDestroy() {
        getSystemService(AudioManager::class.java)?.unregisterAudioDeviceCallback(audioDevices)
        glasses.close()
        speaker?.shutdown()
        if (isFinishing) captureFile.delete()
        super.onDestroy()
    }
}
