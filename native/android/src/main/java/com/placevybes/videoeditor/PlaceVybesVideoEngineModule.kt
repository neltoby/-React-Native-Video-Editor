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

    AsyncFunction("inspectClipAsync") Coroutine { uri: String ->
      mapOf("durationMs" to withContext(Dispatchers.IO) { exporter().inspect(Uri.parse(uri)).toDouble() })
    }

    AsyncFunction("exportTrimAsync") Coroutine { uri: String, startMs: Double, endMs: Double ->
      require(startMs.isFinite() && endMs.isFinite() && startMs == startMs.toLong().toDouble() && endMs == endMs.toLong().toDouble()) {
        "Select a valid video range."
      }
      val clip = exporter().export(Uri.parse(uri), ClipRange(startMs.toLong(), endMs.toLong()))
      mapOf("uri" to clip.uri, "size" to clip.size.toDouble(), "durationMs" to clip.durationMs.toDouble(), "mimeType" to "video/mp4")
    }
  }

  private fun exporter() = ClipExporter(checkNotNull(appContext.reactContext).applicationContext)
}
