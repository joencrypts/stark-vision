package app.starkvision

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

internal val ink = Color.rgb(13, 16, 17)
internal val panel = Color.rgb(21, 25, 26)
internal val edge = Color.rgb(48, 56, 57)
internal val mint = Color.rgb(156, 255, 213)
internal val white = Color.rgb(237, 241, 240)
internal val muted = Color.rgb(166, 176, 174)
internal const val fill = ViewGroup.LayoutParams.MATCH_PARENT
internal const val wrap = ViewGroup.LayoutParams.WRAP_CONTENT

internal fun Context.dp(size: Int) = (resources.displayMetrics.density * size).roundToInt()

internal fun Context.shape(color: Int, radius: Int = 14, stroke: Int = edge) =
    GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
        if (stroke != 0) setStroke(dp(1), stroke)
    }

internal fun Context.stack(horizontal: Boolean = false) = LinearLayout(this).apply {
    orientation = if (horizontal) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
    gravity = Gravity.CENTER_VERTICAL
}

internal fun <T : View> LinearLayout.place(
    item: T, top: Int = 0, width: Int = fill, height: Int = wrap,
    weight: Float = 0f, gap: Int = 0
): T {
    addView(item, LinearLayout.LayoutParams(width, height, weight).apply {
        topMargin = context.dp(top)
        marginStart = context.dp(gap)
    })
    return item
}

internal fun Context.label(value: String, size: Int = 14, color: Int = white, bold: Boolean = false) =
    TextView(this).apply {
        text = value
        textSize = size.toFloat()
        setTextColor(color)
        setLineSpacing(0f, 1.12f)
        if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    }

internal fun Button.tint(selected: Boolean) {
    setTextColor(if (selected) ink else white)
    val color = if (selected) mint else Color.rgb(28, 33, 34)
    val surface = context.shape(color, 12, if (selected) 0 else edge)
    background = RippleDrawable(android.content.res.ColorStateList.valueOf(0x33FFFFFF), surface, null)
}

internal fun Context.action(value: String, primary: Boolean = false, click: () -> Unit) =
    Button(this).apply {
        text = value
        textSize = 14f
        isAllCaps = false
        minWidth = 0
        minimumWidth = 0
        minHeight = dp(48)
        setPadding(dp(8), dp(9), dp(8), dp(9))
        letterSpacing = 0f
        stateListAnimator = null
        tint(primary)
        setOnClickListener { click() }
    }

internal fun Button.subtle() {
    setTextColor(muted)
    background = RippleDrawable(
        android.content.res.ColorStateList.valueOf(0x169CFFD5), null, context.shape(white, 12, 0)
    )
}

internal fun Context.field(placeholder: String) = EditText(this).apply {
    background = shape(ink, 12)
    textSize = 16f
    hint = placeholder
    isSaveEnabled = false
    setTextColor(white)
    setHintTextColor(muted)
    setPadding(dp(14), dp(14), dp(14), dp(14))
    setSingleLine()
}

internal class Viewfinder(context: Context) : FrameLayout(context) {
    private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        strokeWidth = context.dp(2).toFloat()
        color = mint
        strokeCap = Paint.Cap.ROUND
    }
    override fun dispatchDraw(canvas: Canvas) {
        super.dispatchDraw(canvas)
        val inset = context.dp(16).toFloat()
        val end = inset + context.dp(15)
        for (x in listOf(1f, -1f)) for (y in listOf(1f, -1f)) {
            canvas.save()
            canvas.scale(x, y, width / 2f, height / 2f)
            canvas.drawLine(inset, inset, end, inset, pen)
            canvas.drawLine(inset, inset, inset, end, pen)
            canvas.restore()
        }
    }
}
