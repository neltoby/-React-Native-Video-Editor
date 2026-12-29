package com.placevybes.videoeditor

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

internal data class ExportedClip(val uri: String, val size: Long, val durationMs: Long)

@OptIn(UnstableApi::class)
internal class ClipExporter(private val context: Context) {
  fun inspect(source: Uri): Long {
    require(source.scheme == "file" || source.scheme == "content") { "Open a local video file." }
    if (source.scheme == "file") require(source.path?.let { File(it).isFile } == true) { "Open a local video file." }
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, source)
      require(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes") {
        "This file does not contain a video track."
      }
      return retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
        ?.toLongOrNull()?.takeIf { it > 0 } ?: error("Could not read the video duration.")
    } finally {
      retriever.release()
    }
  }

  suspend fun export(source: Uri, range: ClipRange): ExportedClip {
    withContext(Dispatchers.IO) { range.requireWithin(inspect(source)) }
    val item = MediaItem.Builder().setUri(source).setClippingConfiguration(
      MediaItem.ClippingConfiguration.Builder()
        .setStartPositionMs(range.startMs).setEndPositionMs(range.endMs).build(),
    ).build()
    val edited = EditedMediaItem.Builder(item).build()
    return exportToNewFile { transformer, outputPath -> transformer.start(edited, outputPath) }
  }

  suspend fun exportComposition(composition: Composition): ExportedClip =
    exportToNewFile { transformer, outputPath -> transformer.start(composition, outputPath) }

  private suspend fun exportToNewFile(start: (Transformer, String) -> Unit): ExportedClip {
    val directory = File(context.cacheDir, "placevybes-video-editor")
    val id = UUID.randomUUID().toString()
    val scratch = File(directory, "$id.part.mp4")
    val output = File(directory, "$id.mp4")
    var delivered = false
    try {
      withContext(Dispatchers.IO) { check(directory.isDirectory || directory.mkdirs()) { "Could not prepare video storage." } }
      // No MP4 edit-list optimization: removed frames must not be in output.
      withContext(Dispatchers.Main.immediate) { render(scratch, start) }
      val clip = withContext(Dispatchers.IO) {
        val durationMs = inspect(Uri.fromFile(scratch))
        val size = scratch.length()
        check(size > 0 && scratch.renameTo(output)) { "The editor did not produce a playable video." }
        ExportedClip(Uri.fromFile(output).toString(), size, durationMs)
      }
      delivered = true
      return clip
    } finally {
      withContext(NonCancellable + Dispatchers.IO) {
        scratch.delete()
        if (!delivered) output.delete()
      }
    }
  }

  private suspend fun render(scratch: File, start: (Transformer, String) -> Unit): Unit = suspendCancellableCoroutine { continuation ->
    val encoderFactory = DefaultEncoderFactory.Builder(context)
      .setRequestedVideoEncoderSettings(
        VideoEncoderSettings.Builder()
          .setBitrate(10_000_000)
          .build(),
      )
      .setEnableFallback(true)
      .build()
    val transformer = Transformer.Builder(context)
      .setEncoderFactory(encoderFactory)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          if (continuation.isActive) continuation.resume(Unit)
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          if (continuation.isActive) continuation.resumeWithException(exportException)
        }
      }).build()
    val main = Handler(Looper.getMainLooper())
    continuation.invokeOnCancellation { main.post { transformer.cancel() } }
    if (continuation.isActive) start(transformer, scratch.absolutePath)
  }
}
