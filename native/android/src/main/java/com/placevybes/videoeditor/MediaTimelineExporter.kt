package com.placevybes.videoeditor

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import kotlin.math.roundToLong

@OptIn(UnstableApi::class)
internal class MediaTimelineExporter(private val context: Context) {
  private val clips = ClipExporter(context)

  suspend fun export(encoded: String): ExportedClip = clips.exportComposition(withContext(Dispatchers.IO) { compile(encoded) })

  internal fun compile(encoded: String): Composition {
    require(encoded.length <= 65_536) { "The video timeline is too large." }
    val plan = JSONObject(encoded)
    val duration = time(plan, "durationMs")
    val visuals = plan.getJSONArray("visuals")
    val audio = plan.getJSONArray("sounds")
    require(plan.getInt("version") == 1 && duration in 1L..300_000L && visuals.length() in 1..32 && audio.length() <= 8) {
      "The video timeline is invalid."
    }
    val primary = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_VIDEO, C.TRACK_TYPE_AUDIO))
    var position = 0L
    for (index in 0 until visuals.length()) {
      val clip = visuals.getJSONObject(index)
      val uri = localUri(clip)
      val range = range(clip)
      require(range.endMs - range.startMs <= duration - position) { "The edited video exceeds its timeline duration." }
      val (item, removeAudio) = when (clip.getString("kind")) {
        "image" -> {
          require(range.startMs == 0L) { "Image holds must start at zero." }
          MediaItem.Builder().setUri(uri).setImageDurationMs(range.endMs).build() to false
        }
        "video" -> {
          range.requireWithin(clips.inspect(uri))
          clipped(uri, range) to (gain(clip, "originalGain") == 0f)
        }
        else -> error("Use a video or photo on the visual track.")
      }
      primary.addItem(EditedMediaItem.Builder(item).setFrameRate(30).setRemoveAudio(removeAudio)
        .setEffects(Effects(volume(gain(clip, "originalGain")), listOf(Presentation.createForWidthAndHeight(720, 1280, Presentation.LAYOUT_SCALE_TO_FIT))))
        .build())
      position += range.endMs - range.startMs
    }
    require(position == duration) { "The visual track must match the timeline duration." }
    val sequences = mutableListOf(primary.build())
    for (index in 0 until audio.length()) {
      val clip = audio.getJSONObject(index)
      val start = time(clip, "atMs")
      val range = range(clip)
      val volume = gain(clip, "gain")
      require(start in 0 until duration && range.endMs - range.startMs <= duration - start) { "Audio extends past the visual track." }
      if (volume == 0f) continue
      val uri = localUri(clip)
      range.requireWithin(audioDuration(uri))
      val sequence = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_AUDIO))
      if (start > 0) sequence.addGap(start * 1000)
      sequence.addItem(EditedMediaItem.Builder(clipped(uri, range)).setRemoveVideo(true)
        .setEffects(Effects(volume(volume), emptyList())).build())
      sequences.add(sequence.build())
    }
    return Composition.Builder(sequences).setTransmuxAudio(false).setTransmuxVideo(false).build()
  }

  private fun clipped(uri: Uri, range: ClipRange) = MediaItem.Builder().setUri(uri).setClippingConfiguration(
    MediaItem.ClippingConfiguration.Builder().setStartPositionMs(range.startMs).setEndPositionMs(range.endMs).build(),
  ).build()

  private fun audioDuration(uri: Uri): Long = MediaMetadataRetriever().let { retriever ->
    try {
      retriever.setDataSource(context, uri)
      require(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes") { "This source contains no audio." }
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
        ?.takeIf { it > 0 } ?: error("Could not read the audio duration.")
    } finally { retriever.release() }
  }

  private fun localUri(clip: JSONObject): Uri = Uri.parse(clip.getString("uri")).also {
    require(it.scheme == "file" || it.scheme == "content") { "Import media from a local file." }
  }

  private fun range(clip: JSONObject) = ClipRange(time(clip, "startMs"), time(clip, "endMs")).also {
    require(it.endMs > it.startMs) { "Select a non-empty media range." }
  }

  private fun time(clip: JSONObject, key: String): Long = clip.getDouble(key).let {
    require(it.isFinite() && it >= 0 && it <= 9_007_199_254_740_991.0 && it.roundToLong().toDouble() == it) { "Invalid media timestamp." }
    it.toLong()
  }

  private fun gain(clip: JSONObject, key: String): Float = clip.getDouble(key).let {
    require(it.isFinite() && it in 0.0..1.0) { "Invalid audio volume." }
    it.toFloat()
  }

  private fun volume(gain: Float): List<AudioProcessor> {
    if (gain == 1f) return emptyList()
    val processor = ChannelMixingAudioProcessor()
    (1..8).forEach { count -> processor.putChannelMixingMatrix(ChannelMixingMatrix.createForConstantGain(count, count).scaleBy(gain)) }
    return listOf(processor)
  }
}
