package app.starkvision

import java.nio.ByteBuffer
import org.junit.Assert.*
import org.junit.Test

class PreviewPixelsTest {
    @Test fun packsUAndVPlanesWithoutConsumingTheSdkBuffer() {
        val frame = ByteBuffer.allocateDirect(14)
            .put(byteArrayOf(99, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 21, 22, 99))
            .apply {
                position(1)
                limit(13)
            }
            .asReadOnlyBuffer()
        assertArrayEquals(
            byteArrayOf(1, 2, 3, 4, 5, 6, 7, 8, 21, 11, 22, 12),
            previewNv21(frame, 4, 2)
        )
        assertEquals(1, frame.position())
        assertEquals(13, frame.limit())
    }

    @Test fun rejectsShortMisalignedAndOversizeFrames() {
        val frame = ByteBuffer.allocate(6)
        assertNull(previewNv21(frame, 4, 2))
        assertNull(previewNv21(frame, 3, 2))
        assertNull(previewNv21(frame, 0, 0))
        assertNull(previewNv21(frame, Int.MAX_VALUE, Int.MAX_VALUE))
    }
}
