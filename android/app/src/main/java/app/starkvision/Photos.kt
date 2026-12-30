package app.starkvision

import android.graphics.Bitmap
import android.graphics.ImageDecoder
import java.io.ByteArrayOutputStream

internal class Photo(val bitmap: Bitmap, val jpeg: ByteArray)

internal fun decodePhoto(source: ImageDecoder.Source): Photo {
    val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
        val width = info.size.width
        val height = info.size.height
        val factor = minOf(1.0, 1536.0 / maxOf(width, height))
        decoder.setTargetSize(maxOf(1, (width * factor).toInt()), maxOf(1, (height * factor).toInt()))
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    }
    // A fresh encode strips location tags and other source-file metadata.
    val jpeg = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.JPEG, 88, jpeg))
    return Photo(bitmap, jpeg.toByteArray())
}
