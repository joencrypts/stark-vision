package app.starkvision

import android.app.Activity
import android.app.Dialog
import android.graphics.drawable.ColorDrawable
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.ScrollView
import android.widget.Spinner

internal fun Activity.connections(vault: Vault, current: Profile?, apply: (Profile?) -> Unit) {
    val dialog = Dialog(this, android.R.style.Theme_Material_Dialog_NoActionBar)
    dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
    dialog.window?.apply {
        setBackgroundDrawable(ColorDrawable(panel))
        addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
    val column = stack().apply {
        setPadding(dp(20), dp(22), dp(20), dp(22))
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
    }
    column.place(label("Model settings", 23, white, true))
    column.place(label("Your question, attached photo and recent text go directly to the selected API. Usage may incur charges.", 14, muted), 8)
    column.place(label("Provider", 13, mint, true), 18)
    val choices = Provider.entries
    val chooser = column.place(Spinner(this).apply {
        adapter = ArrayAdapter(this@connections, android.R.layout.simple_spinner_dropdown_item, choices.map { it.label })
        setSelection(current?.provider?.ordinal ?: 0)
    }, height = dp(50))
    val destination = column.place(label("", 13, muted), 4)
    val endpoint = column.place(field("https://example.com/v1"), 8)
    column.place(label("Vision model ID", 13, mint, true), 16)
    val model = column.place(field("Model ID"), 6)
    column.place(label("API key", 13, mint, true), 16)
    val key = column.place(field("Enter your API key").apply {
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD or
            InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
    }, 6)
    key.imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
    key.setOnEditorActionListener { field, action, _ ->
        if (action != EditorInfo.IME_ACTION_DONE) return@setOnEditorActionListener false
        field.windowInsetsController?.hide(WindowInsets.Type.ime())
        true
    }
    val note = column.place(label("", 13, muted), 9)
    val warning = column.place(label("", 14, 0xFFFFBBAA.toInt()), 8)
    var saved: Profile? = null
    var selected = current?.provider ?: Provider.OPENAI

    val actions = column.place(stack(true), 8)
    actions.place(action("Cancel") { dialog.dismiss() }, width = 0, weight = 1f)
    actions.place(action("Save", true) {
        try {
            val profile = Profile.create(selected, model.text.toString(), endpoint.text.toString(),
                key.text.toString(), saved)
            vault.save(profile)
            apply(profile)
            dialog.dismiss()
        } catch (e: VisionError) {
            warning.text = e.message
        } catch (_: Exception) {
            warning.text = "Could not save with Android Keystore. Unlock this device and retry."
        }
    }, width = 0, weight = 1f, gap = 10)
    val forget = column.place(action("Remove saved connection") {
        vault.remove(selected)
        if (current?.provider == selected) apply(null)
        dialog.dismiss()
    }, 10)

    fun load(provider: Provider) {
        selected = provider
        warning.text = ""
        saved = try { vault.read(provider) } catch (_: Exception) {
            warning.text = "Saved details cannot be opened. Enter a new key to replace them."
            null
        }
        model.setText(saved?.model ?: provider.model)
        val custom = provider == Provider.CUSTOM
        destination.text = if (custom) "Only use a trusted HTTPS server. Enter its API root." else provider.root
        endpoint.visibility = if (custom) View.VISIBLE else View.GONE
        endpoint.setText(saved?.root ?: provider.root)
        key.setText("")
        key.hint = when {
            !saved?.key.isNullOrEmpty() -> "Saved • leave blank to keep"
            custom -> "Optional bearer token"
            else -> "Enter your API key"
        }
        note.text = "Protected by Android Keystore. Changing the API root clears the key."
        forget.visibility = if (saved != null || warning.text.isNotEmpty()) View.VISIBLE else View.GONE
    }
    endpoint.addTextChangedListener(object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
        override fun afterTextChanged(s: Editable?) {
            key.setText("")
            key.hint = "Optional bearer token"
        }
    })
    load(selected)
    chooser.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
        override fun onItemSelected(parent: AdapterView<*>, view: View?, position: Int, id: Long) {
            if (choices[position] != selected) load(choices[position])
        }
        override fun onNothingSelected(parent: AdapterView<*>) = Unit
    }
    dialog.setOnDismissListener { key.setText("") }
    val form = ScrollView(this).apply {
        addView(column)
        setOnApplyWindowInsetsListener { view, insets ->
            val keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom
            // A floating dialog can overlap only part of the keyboard. Give the
            // form enough scroll range to reach Save even on a short screen.
            view.setPadding(0, 0, 0, keyboard.coerceAtMost((view.height - key.height - actions.height).coerceAtLeast(0)))
            if (keyboard > 0 && key.hasFocus()) {
                post { scrollTo(0, (key.top - dp(36)).coerceAtLeast(0)) }
            }
            insets
        }
    }
    dialog.setContentView(form)
    @Suppress("DEPRECATION")
    dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    dialog.show()
    dialog.window?.setLayout(minOf(resources.displayMetrics.widthPixels - dp(24), dp(500)), wrap)
}
