package com.placevybes.videoeditor

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.Typeface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.audio.SpeedProvider
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Brightness
import androidx.media3.effect.CanvasOverlay
import androidx.media3.effect.Contrast
import androidx.media3.effect.HslAdjustment
import androidx.media3.effect.OverlayEffect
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
    val (width, height) = when (plan.optString("aspect", "9:16")) {
      "9:16" -> 1080 to 1920
      "4:5" -> 1080 to 1350
      "1:1" -> 1080 to 1080
      "16:9" -> 1920 to 1080
      else -> error("Choose a supported video aspect ratio.")
    }
    val enhance = plan.optBoolean("enhance", true)
    val visuals = plan.getJSONArray("visuals")
    val audio = plan.getJSONArray("sounds")
    require(plan.getInt("version") == 1 && duration in 1L..600_000L && visuals.length() in 1..32 && audio.length() <= 8) {
      "The video timeline is invalid."
    }
    val primary = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_VIDEO, C.TRACK_TYPE_AUDIO))
    var position = 0L
    for (index in 0 until visuals.length()) {
      val clip = visuals.getJSONObject(index)
      val uri = localUri(clip)
      val range = range(clip)
      val speed = clip.optDouble("speed", 1.0)
      require(speed in listOf(0.5, 1.0, 2.0) && (clip.getString("kind") == "video" || speed == 1.0)) { "Choose a supported recording speed." }
      val outputLength = ((range.endMs - range.startMs) / speed).toLong()
      require(outputLength in 1..(duration - position)) { "The edited video exceeds its timeline duration." }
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
      val videoEffects = buildList {
        add(Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT))
        if (enhance) {
          add(Brightness(0.03f))
          add(Contrast(0.08f))
          add(HslAdjustment.Builder().adjustSaturation(8f).build())
        }
      }
      val builder = EditedMediaItem.Builder(item).setFrameRate(30).setRemoveAudio(removeAudio)
        .setEffects(Effects(volume(gain(clip, "originalGain")), videoEffects))
      if (speed != 1.0) builder.setSpeed(object : SpeedProvider {
        override fun getSpeed(timeUs: Long): Float = speed.toFloat()
        override fun getNextSpeedChangeTimeUs(timeUs: Long): Long = C.TIME_UNSET
      })
      primary.addItem(builder.build())
      position += outputLength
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
    val composition = Composition.Builder(sequences).setTransmuxAudio(false).setTransmuxVideo(false)
    val captionList = plan.optJSONArray("captions")
    if (captionList != null && captionList.length() > 0) {
      require(captionList.length() <= 100) { "Too many captions." }
      var previousEnd = 0L
      val captions = List(captionList.length()) { index ->
        val cue = captionList.getJSONObject(index)
        val start = time(cue, "startMs")
        val end = time(cue, "endMs")
        val text = cue.getString("text")
        require(start >= previousEnd && end > start && end <= duration && text.isNotBlank() && text.length <= 160) {
          "Invalid caption range."
        }
        previousEnd = end
        TimelineCaption(start, end, text)
      }
      composition.setEffects(Effects(emptyList(), listOf(OverlayEffect(listOf(TimelineCaptionOverlay(captions))))))
    }
    return composition.build()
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

private data class TimelineCaption(val start: Long, val end: Long, val text: String)

@OptIn(UnstableApi::class)
private class TimelineCaptionOverlay(private val captions: List<TimelineCaption>) : CanvasOverlay(true) {
  private val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
  }
  private val background = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xd10a0a0a.toInt() }
  private var lastCue = -2
  private var lastWidth = 0
  private var lastHeight = 0

  override fun onDraw(canvas: Canvas, presentationTimeUs: Long) {
    val time = presentationTimeUs / 1000
    val search = captions.binarySearchBy(time) { it.start }
    val candidate = if (search >= 0) search else -search - 2
    val index = if (candidate >= 0 && time < captions[candidate].end) candidate else -1
    if (index == lastCue && lastWidth == canvas.width && lastHeight == canvas.height) return
    lastCue = index
    lastWidth = canvas.width
    lastHeight = canvas.height
    canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR)
    if (index < 0) return

    val font = minOf(canvas.width, canvas.height) * 0.052f
    paint.textSize = font
    val cue = captions[index].text
    val layout = StaticLayout.Builder.obtain(cue, 0, cue.length, paint, (canvas.width * 0.84f - font * 0.7f).toInt())
      .setAlignment(Layout.Alignment.ALIGN_CENTER).setMaxLines(2).setEllipsize(TextUtils.TruncateAt.END)
      .setIncludePad(false).build()
    val left = canvas.width * 0.08f
    val bottom = canvas.height * 0.88f
    val top = bottom - font * 3.55f
    canvas.drawRoundRect(left, top, canvas.width - left, bottom, font * 0.28f, font * 0.28f, background)
    canvas.save()
    canvas.translate(left + font * 0.35f, top + (bottom - top - layout.height) / 2)
    layout.draw(canvas)
    canvas.restore()
  }
}
