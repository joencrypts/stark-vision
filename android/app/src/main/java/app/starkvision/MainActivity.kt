package app.starkvision

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Bundle
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import android.text.InputFilter
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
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
import androidx.lifecycle.lifecycleScope
import java.io.File
import java.nio.ByteBuffer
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
    private lateinit var glassActions: LinearLayout
    private lateinit var captureFrame: Button
    private lateinit var answerBox: LinearLayout
    private lateinit var answer: TextView
    private val controls = mutableListOf<View>()
    private val modes = mutableListOf<Button>()

    private val takePhoto = registerForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) loadPhoto(captureFile) { ImageDecoder.createSource(captureFile) }
        else captureFile.delete()
    }
    private val pickPhoto = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) loadPhoto { ImageDecoder.createSource(contentResolver, uri) }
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
        glasses = GlassesAdapter(this, { info.text = it }, { data ->
            loadPhoto { ImageDecoder.createSource(ByteBuffer.wrap(data)) }
        }, ::preview) { state ->
            // Failed authorization, disconnect and cancellation must all restore text-only chat.
            glassActions.visibility = if (state == GlassesAdapter.State.IDLE) View.GONE else View.VISIBLE
            captureFrame.isEnabled = state == GlassesAdapter.State.LIVE
            captureFrame.alpha = if (captureFrame.isEnabled) 1f else 0.5f
        }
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

        val finder = column.place(FrameLayout(this).apply {
            background = shape(panel, 22)
            clipToOutline = true
        }, 16, height = dp(208))
        empty = stack().apply {
            gravity = Gravity.CENTER
            place(ImageView(this@MainActivity).apply { setImageResource(R.drawable.landscape) },
                width = dp(62), height = dp(52))
            place(label("What are you looking at?", 19, white, true), 12, width = wrap)
            place(label("Take a photo or choose one below.", 14, muted), 5, width = wrap)
        }
        finder.addView(empty, fill, fill)
        frame = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "Current photo"
        }
        finder.addView(frame, fill, fill)
        finder.addView(FocusMarks(this), fill, fill)
        remove = action("Remove") { showPhoto(null) }
        finder.addView(remove, FrameLayout.LayoutParams(wrap, wrap, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
            .apply { bottomMargin = dp(8) })

        val sources = column.place(stack(true), 10)
        fun source(row: LinearLayout, title: String, click: () -> Unit) {
            controls += row.place(action(title, click = click), width = 0, weight = 1f, gap = if (row.childCount == 0) 0 else 8)
        }
        source(sources, "Camera") { camera() }
        source(sources, "Photos") {
            stopPreview()
            launchExternal { pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
        }
        source(sources, "Glasses") {
            if (photo != null) {
                info.text = "Remove the attached photo to start a glasses preview."
            } else {
                glasses.connect()
            }
        }
        glassActions = column.place(stack(true), 8).apply { visibility = View.GONE }
        captureFrame = glassActions.place(action("Capture frame") { glasses.capture() }, width = 0, weight = 1f)
        glassActions.place(action("Stop preview") { stopPreview() }, width = 0, weight = 1f, gap = 8)

        val selectors = column.place(stack(true), 21)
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
        controls += row.place(action("Dictate") { dictate() }, width = dp(92))
        submit = row.place(action("Send", true) { sendOrCancel() }, width = 0, weight = 1f, gap = 10)
        info = column.place(label("", 13, muted).apply {
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }, 10)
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
        stopPreview()
        connections(vault, profile) {
            profile = it
            resetChat()
        }
    }

    private fun stopPreview() {
        if (glassActions.visibility == View.VISIBLE) {
            glassActions.visibility = View.GONE
            glasses.stop()
            refresh()
        }
    }

    private fun refresh() {
        val working = request != null || decoding != null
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
        submit.isEnabled = decoding == null
        submit.text = when {
            request != null -> "Cancel"
            decoding != null -> "Preparing photo…"
            profile == null -> "Set up a provider"
            else -> "Send to " + profile!!.provider.label
        }
        info.text = when {
            request != null -> "Waiting for an answer…"
            profile == null -> "Add your own API key. Nothing is sent until you tap Send."
            else -> (if (photo != null) "One photo and text" else "Text only") + " • " + profile!!.host
        }
    }

    private fun preview(bitmap: Bitmap?) {
        if (photo != null) return
        frame.setImageBitmap(bitmap)
        frame.contentDescription = if (bitmap == null) null else "Glasses preview, not attached"
        empty.visibility = if (bitmap == null) View.VISIBLE else View.GONE
    }

    private fun showPhoto(value: Photo?) {
        photo = value
        frame.setImageBitmap(value?.bitmap)
        frame.contentDescription = if (value != null) "Attached photo" else null
        empty.visibility = if (value == null) View.VISIBLE else View.GONE
        refresh()
    }

    private fun camera() {
        stopPreview()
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

    private fun loadPhoto(file: File? = null, source: () -> ImageDecoder.Source) {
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
            showPhoto(result)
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
        if (glassActions.visibility == View.VISIBLE) {
            info.text = "Capture a frame or stop the preview before sending."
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
        answer.text.toString().chunked(TextToSpeech.getMaxSpeechInputLength() - 1).forEachIndexed { index, text ->
            engine.speak(text, TextToSpeech.QUEUE_ADD, null, "answer-$index")
        }
    }

    override fun onStop() {
        speaker?.stop()
        super.onStop()
    }

    override fun onDestroy() {
        glasses.close()
        speaker?.shutdown()
        if (isFinishing) captureFile.delete()
        super.onDestroy()
    }
}
