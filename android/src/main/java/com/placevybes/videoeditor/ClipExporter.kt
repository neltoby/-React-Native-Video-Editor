package com.placevybes.videoeditor

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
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

private const val VIDEO_EDITOR_LOG_TAG = "PlaceVybesVideoEngine"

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

  fun hasAudioTrack(source: Uri): Boolean {
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(context, source)
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes"
    } catch (_: Throwable) {
      false
    } finally {
      retriever.release()
    }
  }

  suspend fun export(source: Uri, range: ClipRange): ExportedClip {
    val safeRange = withContext(Dispatchers.IO) { range.clampWithin(inspect(source)) }
    val item = MediaItem.Builder().setUri(source).setClippingConfiguration(
      MediaItem.ClippingConfiguration.Builder()
        .setStartPositionMs(safeRange.startMs).setEndPositionMs(safeRange.endMs).build(),
    ).build()
    val edited = EditedMediaItem.Builder(item).build()
    return try {
      exportToNewFile(requestedBitrate = 10_000_000) { transformer, outputPath -> transformer.start(edited, outputPath) }
    } catch (error: ExportException) {
      Log.w(VIDEO_EDITOR_LOG_TAG, "High-bitrate trim export failed (${error.errorCodeName}); retrying with default encoder settings", error)
      exportToNewFile(requestedBitrate = null) { transformer, outputPath -> transformer.start(edited, outputPath) }
    }
  }

  suspend fun exportComposition(composition: Composition, requestedBitrate: Int? = 10_000_000): ExportedClip =
    exportToNewFile(requestedBitrate) { transformer, outputPath -> transformer.start(composition, outputPath) }

  private suspend fun exportToNewFile(
    requestedBitrate: Int?,
    start: (Transformer, String) -> Unit,
  ): ExportedClip {
    val directory = File(context.cacheDir, "placevybes-video-editor")
    val id = UUID.randomUUID().toString()
    val scratch = File(directory, "$id.part.mp4")
    val output = File(directory, "$id.mp4")
    var delivered = false
    try {
      withContext(Dispatchers.IO) { check(directory.isDirectory || directory.mkdirs()) { "Could not prepare video storage." } }
      // No MP4 edit-list optimization: removed frames must not be in output.
      withContext(Dispatchers.Main.immediate) { render(scratch, requestedBitrate, start) }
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

  private suspend fun render(
    scratch: File,
    requestedBitrate: Int?,
    start: (Transformer, String) -> Unit,
  ): Unit = suspendCancellableCoroutine { continuation ->
    val encoderFactoryBuilder = DefaultEncoderFactory.Builder(context)
      .setEnableFallback(true)
    if (requestedBitrate != null) {
      encoderFactoryBuilder.setRequestedVideoEncoderSettings(
        VideoEncoderSettings.Builder()
          .setBitrate(requestedBitrate)
          .build(),
      )
    }
    val transformer = Transformer.Builder(context)
      .setEncoderFactory(encoderFactoryBuilder.build())
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          if (continuation.isActive) continuation.resume(Unit)
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          Log.e(
            VIDEO_EDITOR_LOG_TAG,
            "Transformer export error code=${exportException.errorCodeName} (${exportException.errorCode}): ${exportException.message}",
            exportException,
          )
          if (continuation.isActive) continuation.resumeWithException(exportException)
        }
      }).build()
    val main = Handler(Looper.getMainLooper())
    continuation.invokeOnCancellation { main.post { transformer.cancel() } }
    if (continuation.isActive) start(transformer, scratch.absolutePath)
  }
}
