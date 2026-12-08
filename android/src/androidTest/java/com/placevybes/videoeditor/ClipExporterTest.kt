package com.placevybes.videoeditor

import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ClipExporterTest {
  @Test fun exportsAPlayableTrimAndPreservesTheOriginal() = runBlocking {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val context = instrumentation.targetContext
    val source = File.createTempFile("editor-source", ".mp4", context.cacheDir)
    try {
      val bytes = instrumentation.context.assets.open("color-bars.mp4").use { it.readBytes() }
      source.writeBytes(bytes)
      val output = ClipExporter(context).export(Uri.fromFile(source), ClipRange(500, 1750))
      val result = File(checkNotNull(Uri.parse(output.uri).path))
      try {
        assertTrue(output.size > 0)
        assertTrue(abs(output.durationMs - 1250) <= 100)
        assertArrayEquals(bytes, source.readBytes())
        val retriever = MediaMetadataRetriever()
        try {
          retriever.setDataSource(context, Uri.parse(output.uri))
          val frame = retriever.getFrameAtTime(500_000, MediaMetadataRetriever.OPTION_CLOSEST)
          assertNotNull(frame)
          frame?.recycle()
        } finally {
          retriever.release()
        }
      } finally {
        result.delete()
      }
    } finally {
      source.delete()
    }
  }
}
