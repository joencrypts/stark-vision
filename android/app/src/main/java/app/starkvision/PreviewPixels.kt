package app.starkvision

import java.nio.ByteBuffer

// DAT supplies packed I420. YuvImage requires interleaved V and U after the luma plane.
// Respect a sliced buffer and leave its position untouched for other SDK consumers.
internal fun previewNv21(buffer: ByteBuffer, width: Int, height: Int): ByteArray? {
    if (width !in 2..1920 || height !in 2..1920 || width % 2 != 0 || height % 2 != 0) return null
    val pixels = width * height
    val source = buffer.duplicate()
    if (source.remaining() != pixels * 3 / 2) return null
    val nv21 = ByteArray(source.remaining())
    source.get(nv21, 0, pixels)
    val u = source.position()
    val v = u + pixels / 4
    for (index in 0 until pixels / 4) {
        nv21[pixels + 2 * index] = source.get(v + index)
        nv21[pixels + 2 * index + 1] = source.get(u + index)
    }
    return nv21
}
