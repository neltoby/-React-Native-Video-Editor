package com.placevybes.videoeditor

import android.net.Uri
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class PlaceVybesVideoEngineModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PlaceVybesVideoEngine")
    Function("supportsTimelineAspectRatio") { true }
    Function("supportsTimelineSpeed") { true }
    Function("supportsTimelineCaptions") { true }
    Function("supportsDirectTimelinePreview") { true }
    Function("supportsPhotoAudioPreview") { true }
    View(StudioTimelinePlayerView::class) {
      Events("onProgress", "onFailure")
      Prop("plan") { view: StudioTimelinePlayerView, plan: String -> view.prepare(plan) }
      Prop("transport") { view: StudioTimelinePlayerView, transport: String -> view.setTransport(transport) }
    }

    AsyncFunction("inspectClipAsync") Coroutine { uri: String ->
      mapOf("durationMs" to withContext(Dispatchers.IO) { exporter().inspect(Uri.parse(uri)).toDouble() })
    }

    AsyncFunction("exportTrimAsync") Coroutine { uri: String, startMs: Double, endMs: Double ->
      require(startMs.isFinite() && endMs.isFinite() && startMs == startMs.toLong().toDouble() && endMs == endMs.toLong().toDouble()) {
        "Select a valid video range."
      }
      val clip = exporter().export(Uri.parse(uri), ClipRange(startMs.toLong(), endMs.toLong()))
      result(clip)
    }

    AsyncFunction("exportTimelineAsync") Coroutine { encoded: String ->
      result(MediaTimelineExporter(context()).export(encoded))
    }
  }

  private fun exporter() = ClipExporter(context())
  private fun context() = checkNotNull(appContext.reactContext).applicationContext
  private fun result(clip: ExportedClip) =
    mapOf("uri" to clip.uri, "size" to clip.size.toDouble(), "durationMs" to clip.durationMs.toDouble(), "mimeType" to "video/mp4")
}
