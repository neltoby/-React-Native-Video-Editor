package com.placevybes.videoeditor

import android.content.Context
import android.graphics.SurfaceTexture
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Surface
import android.view.TextureView
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.CompositionPlayer
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

private const val DIRECT_PREVIEW_LOG_TAG = "PlaceVybesDirectPreview"
private const val PROGRESS_INTERVAL_MS = 100L

@OptIn(UnstableApi::class)
class StudioTimelinePlayerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onProgress by EventDispatcher()
  private val onFailure by EventDispatcher()

  private val mainHandler = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val textureView = TextureView(context)

  private var player: CompositionPlayer? = null
  private var surface: Surface? = null
  private var surfaceWidth = 0
  private var surfaceHeight = 0
  private var prepareJob: Job? = null
  private var activePlan: String? = null
  private var pendingTransport: TransportCommand? = null
  private var lastAppliedCommandId: Int? = null
  private var isReady = false
  private var timelineDurationMs = 0L

  private data class TransportCommand(val id: Int, val playing: Boolean, val positionMs: Long?)

  private val progressTicker = object : Runnable {
    override fun run() {
      val activePlayer = player ?: return
      if (activePlayer.isPlaying) {
        val clamped = clampPosition(activePlayer.currentPosition)
        onProgress(mapOf("positionMs" to clamped.toDouble(), "playing" to true))
        mainHandler.postDelayed(this, PROGRESS_INTERVAL_MS)
      }
    }
  }

  private val playerListener = object : Player.Listener {
    override fun onPlaybackStateChanged(playbackState: Int) {
      val activePlayer = player ?: return
      when (playbackState) {
        Player.STATE_READY -> {
          isReady = true
          applyTransport()
        }
        Player.STATE_ENDED -> {
          stopProgressTicker()
          activePlayer.playWhenReady = false
          val endMs = if (timelineDurationMs > 0L) timelineDurationMs else activePlayer.currentPosition.coerceAtLeast(0L)
          onProgress(mapOf("positionMs" to endMs.toDouble(), "playing" to false))
        }
        else -> Unit
      }
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      val activePlayer = player ?: return
      val clamped = clampPosition(activePlayer.currentPosition)
      onProgress(mapOf("positionMs" to clamped.toDouble(), "playing" to isPlaying))
      if (isPlaying) startProgressTicker() else stopProgressTicker()
    }

    override fun onPlayerError(error: PlaybackException) {
      Log.e(
        DIRECT_PREVIEW_LOG_TAG,
        "CompositionPlayer failed (${error.errorCodeName}): ${error.message}",
        error,
      )
      stopProgressTicker()
      onFailure(emptyMap<String, Any>())
    }
  }

  init {
    textureView.layoutParams = FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.MATCH_PARENT,
      FrameLayout.LayoutParams.MATCH_PARENT,
    )
    textureView.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
      override fun onSurfaceTextureAvailable(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
        surface?.release()
        surface = Surface(surfaceTexture)
        surfaceWidth = width
        surfaceHeight = height
        attachSurfaceIfReady()
      }

      override fun onSurfaceTextureSizeChanged(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
        surfaceWidth = width
        surfaceHeight = height
        attachSurfaceIfReady()
      }

      override fun onSurfaceTextureDestroyed(surfaceTexture: SurfaceTexture): Boolean {
        val existingSurface = surface
        if (existingSurface != null) {
          runCatching { player?.clearVideoSurface(existingSurface) }
          existingSurface.release()
        }
        surface = null
        surfaceWidth = 0
        surfaceHeight = 0
        return true
      }

      override fun onSurfaceTextureUpdated(surfaceTexture: SurfaceTexture) = Unit
    }
    addView(textureView)
  }

  fun prepare(plan: String) {
    if (activePlan == plan) return
    activePlan = plan
    prepareJob?.cancel()
    lastAppliedCommandId = null
    isReady = false
    releasePlayer()

    val appCtx = context.applicationContext
    prepareJob = scope.launch {
      try {
        val parsedDuration = withContext(Dispatchers.IO) {
          JSONObject(plan).optDouble("durationMs", 0.0).toLong().coerceAtLeast(0L)
        }
        val composition = withContext(Dispatchers.IO) {
          MediaTimelineExporter(appCtx).compile(plan, highQuality = false)
        }
        timelineDurationMs = parsedDuration
        val audioAttributes = AudioAttributes.Builder()
          .setUsage(C.USAGE_MEDIA)
          .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
          .build()
        val nextPlayer = CompositionPlayer.Builder(appCtx)
          .setAudioAttributes(audioAttributes, true)
          .build()
        nextPlayer.addListener(playerListener)
        player = nextPlayer
        attachSurfaceIfReady()
        nextPlayer.setComposition(composition)
        nextPlayer.prepare()
      } catch (error: Throwable) {
        if (error is kotlinx.coroutines.CancellationException) throw error
        Log.e(DIRECT_PREVIEW_LOG_TAG, "Failed to prepare direct timeline preview: ${error.message}", error)
        onFailure(emptyMap<String, Any>())
      }
    }
  }

  fun setTransport(encoded: String) {
    val parsed = try {
      val json = JSONObject(encoded)
      val id = json.getInt("id")
      val playing = json.optBoolean("playing", false)
      val positionMs = if (json.has("positionMs") && !json.isNull("positionMs")) {
        json.getDouble("positionMs").toLong().coerceAtLeast(0L)
      } else {
        null
      }
      TransportCommand(id, playing, positionMs)
    } catch (_: Throwable) {
      null
    }
    pendingTransport = parsed
    applyTransport()
  }

  private fun applyTransport() {
    val activePlayer = player ?: return
    val command = pendingTransport ?: return
    if (!isReady || lastAppliedCommandId == command.id) return
    lastAppliedCommandId = command.id
    command.positionMs?.let { targetMs ->
      activePlayer.seekTo(clampPosition(targetMs))
    }
    val shouldPlay = command.playing && isAttachedToWindow
    activePlayer.playWhenReady = shouldPlay
    if (shouldPlay) startProgressTicker() else stopProgressTicker()
  }

  private fun attachSurfaceIfReady() {
    val activePlayer = player ?: return
    val activeSurface = surface ?: return
    if (!activeSurface.isValid || surfaceWidth <= 0 || surfaceHeight <= 0) return
    activePlayer.setVideoSurface(activeSurface, Size(surfaceWidth, surfaceHeight))
  }

  private fun clampPosition(positionMs: Long): Long {
    val nonNegative = positionMs.coerceAtLeast(0L)
    return if (timelineDurationMs > 0L) nonNegative.coerceAtMost(timelineDurationMs) else nonNegative
  }

  private fun startProgressTicker() {
    stopProgressTicker()
    mainHandler.postDelayed(progressTicker, PROGRESS_INTERVAL_MS)
  }

  private fun stopProgressTicker() {
    mainHandler.removeCallbacks(progressTicker)
  }

  private fun releasePlayer() {
    stopProgressTicker()
    player?.let { activePlayer ->
      activePlayer.removeListener(playerListener)
      surface?.let { activeSurface ->
        runCatching { activePlayer.clearVideoSurface(activeSurface) }
      }
      runCatching { activePlayer.release() }
    }
    player = null
    isReady = false
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    prepareJob?.cancel()
    prepareJob = null
    activePlan = null
    releasePlayer()
    surface?.release()
    surface = null
  }
}
