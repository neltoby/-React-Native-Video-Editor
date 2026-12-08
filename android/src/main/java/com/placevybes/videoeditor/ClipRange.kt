package com.placevybes.videoeditor

internal data class ClipRange(val startMs: Long, val endMs: Long) {
  fun requireWithin(durationMs: Long) {
    require(startMs >= 0 && endMs > startMs && endMs <= durationMs) {
      "Select a time range within the video."
    }
  }
}
