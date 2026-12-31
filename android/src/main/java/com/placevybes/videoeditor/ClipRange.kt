package com.placevybes.videoeditor

internal data class ClipRange(val startMs: Long, val endMs: Long) {
  fun requireWithin(durationMs: Long) {
    require(startMs >= 0 && endMs > startMs && endMs <= durationMs) {
      "Select a time range within the video."
    }
  }

  /**
   * Tolerates minor container/codec duration rounding (e.g. AAC priming between
   * JS Audio.Sound and Android MediaMetadataRetriever) while still rejecting
   * genuinely out-of-range edits.
   */
  fun clampWithin(durationMs: Long, toleranceMs: Long = 150L): ClipRange {
    require(startMs >= 0 && endMs > startMs && endMs <= durationMs + toleranceMs) {
      "Select a time range within the video."
    }
    val clampedEnd = minOf(endMs, durationMs)
    require(clampedEnd > startMs) { "Select a time range within the video." }
    return if (clampedEnd == endMs) this else copy(endMs = clampedEnd)
  }
}
