package com.placevybes.videoeditor

import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MediaTimelineExporterTest {
  @Test fun encodesPhotoAndVideoWithMixedAudio() = runBlocking {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val context = instrumentation.targetContext
    val directory = File(context.cacheDir, "timeline-fixture-${System.nanoTime()}").apply { check(mkdir()) }
    try {
      fun asset(name: String): String {
        val target = File(directory, name)
        instrumentation.context.assets.open(name).use { source -> target.outputStream().use { source.copyTo(it) } }
        return Uri.fromFile(target).toString()
      }
      val image = asset("red-photo.png")
      val video = asset("audio-in-video.mp4")
      val music = asset("device-audio.m4a")
      val encoded = """
        {"version":1,"durationMs":2000,"visuals":[
          {"uri":"$image","kind":"image","startMs":0,"endMs":1000,"originalGain":0},
          {"uri":"$video","kind":"video","startMs":250,"endMs":1250,"originalGain":0.4}
        ],"sounds":[
          {"uri":"$music","startMs":0,"endMs":1000,"atMs":250,"gain":0.7},
          {"uri":"$video","startMs":250,"endMs":750,"atMs":1250,"gain":0.5}
        ]}
      """.trimIndent()
      val result = MediaTimelineExporter(context).export(encoded)
      val rendered = Uri.parse(result.uri)
      val output = File(checkNotNull(rendered.path))
      val retriever = MediaMetadataRetriever()
      try {
        retriever.setDataSource(context, rendered)
        assertTrue(abs(result.durationMs - 2000) <= 100)
        assertEquals("yes", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))
        assertEquals("1080", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH))
        val frame = retriever.getFrameAtTime(500_000, MediaMetadataRetriever.OPTION_CLOSEST)
        assertNotNull(frame)
        frame?.recycle()
      } finally {
        retriever.release()
        output.delete()
      }
    } finally { directory.deleteRecursively() }
  }
}
