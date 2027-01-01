package com.mosin.tinyasr

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.zip.GZIPInputStream

/**
 * The Android side of @mosinbalsing/tinyasr-react-native. Models are downloaded into the app's files folder (not the cache
 * folder, which the system can clear), unpacked, and loaded from disk. The microphone is read with AudioRecord at 16 kHz
 * mono and fed to TinyASR on a background thread; only JSON text events go up to JS.
 */
class TinyAsrModule(private val ctx: ReactApplicationContext) : NativeTinyAsrSpec(ctx) {
  override fun getName() = NAME

  private val worker = Executors.newSingleThreadExecutor() // TinyASR objects are not thread-safe
  private val models = HashMap<String, Long>() // model URL -> tinyasr_models
  @Volatile private var recording = false
  private var record: AudioRecord? = null
  private var session = 0L

  private val dir get() = File(ctx.filesDir, "tinyasr-models").apply { mkdirs() }
  private fun fileFor(url: String) = File(dir, url.substringAfterLast('/').removeSuffix(".gz"))

  /** Downloads and unpacks to a temporary file, then renames (INTEGRATION.md). */
  private fun fetch(url: String): File {
    val out = fileFor(url)
    if (out.exists()) return out
    val tmp = File(out.path + ".part")
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.instanceFollowRedirects = true
    conn.inputStream.use { raw ->
      val input = if (url.endsWith(".gz")) GZIPInputStream(raw, 1 shl 16) else raw
      tmp.outputStream().use { input.copyTo(it, 1 shl 16) }
    }
    if (!tmp.renameTo(out)) throw IllegalStateException("tinyasr: could not save ${out.name}")
    return out
  }

  private fun <T> run(promise: Promise, block: () -> T) = worker.execute {
    try { promise.resolve(block()) } catch (e: Throwable) { promise.reject("tinyasr", e.message, e) }
  }

  private fun modelsFor(url: String) = models[url] ?: throw IllegalStateException("tinyasr: call load() first")

  override fun load(modelUrl: String, vadUrl: String, paraUrl: String?, threads: Double, promise: Promise) = run(promise) {
    val m = models.getOrPut(modelUrl) {
      val asr = fetch(modelUrl); val vad = fetch(vadUrl); val para = paraUrl?.let { fetch(it) }
      try { Jni.load(asr.path, vad.path, para?.path, threads.toInt()) } catch (e: RuntimeException) { asr.delete(); throw e }
    }
    Arguments.fromList(Jni.languages(m).toList())
  }

  override fun isDownloaded(modelUrl: String, promise: Promise) = promise.resolve(fileFor(modelUrl).exists())

  override fun deleteModels(promise: Promise) = run(promise) {
    models.values.forEach { Jni.free(it) }; models.clear(); dir.deleteRecursively(); null
  }

  private fun emit(json: String) {
    if (json.length > 2) ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("TinyAsrEvents", json)
  }

  override fun start(modelUrl: String, language: String, beam: Double, promise: Promise) {
    if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      promise.reject("tinyasr", "Microphone permission not granted: ask for RECORD_AUDIO with PermissionsAndroid first"); return
    }
    run(promise) {
      if (recording) throw IllegalStateException("tinyasr: a recording is already running")
      session = Jni.sessionNew(modelsFor(modelUrl), language, beam.toInt())
      val min = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
      val rec = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT, maxOf(min, 640 * 4 * 4))
      record = rec; recording = true
      rec.startRecording()
      Thread {
        val buf = FloatArray(640) // 40 ms
        while (recording) {
          val n = rec.read(buf, 0, buf.size, AudioRecord.READ_BLOCKING)
          if (n > 0) { val chunk = buf.copyOf(n); worker.execute { if (session != 0L) emit(Jni.sessionPush(session, chunk, n)) } }
        }
      }.apply { name = "tinyasr-mic"; start() }
      Jni.sessionLang(session)
    }
  }

  private fun stopMic() {
    recording = false
    record?.run { try { stop() } catch (_: Exception) {}; release() }
    record = null
  }

  override fun stop(promise: Promise) {
    stopMic()
    run(promise) {
      if (session == 0L) return@run ""
      val lang = Jni.sessionLang(session)
      emit(Jni.sessionFinish(session))
      Jni.sessionFree(session); session = 0L
      lang
    }
  }

  override fun cancel() {
    stopMic()
    worker.execute { if (session != 0L) { Jni.sessionFree(session); session = 0L } }
  }

  override fun transcribeFile(modelUrl: String, uri: String, language: String, beam: Double, promise: Promise) = run(promise) {
    Jni.transcribe(modelsFor(modelUrl), language, beam.toInt(), AudioDecoder.decode16kMono(ctx, uri))
  }

  override fun transcribePcm(modelUrl: String, pcmBase64: String, language: String, beam: Double, promise: Promise) = run(promise) {
    val bytes = Base64.decode(pcmBase64, Base64.NO_WRAP)
    val pcm = FloatArray(bytes.size / 4).also { ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(it) }
    Jni.transcribe(modelsFor(modelUrl), language, beam.toInt(), pcm)
  }

  override fun detect(lidUrl: String, vadUrl: String, uri: String, candidates: String, promise: Promise) = run(promise) {
    val pcm = AudioDecoder.decode16kMono(ctx, uri, maxSeconds = 60)
    Jni.detect(fetch(lidUrl).readBytes(), fetch(vadUrl).readBytes(), pcm, candidates)
  }

  override fun addListener(eventName: String) {}
  override fun removeListeners(count: Double) {}

  override fun invalidate() {
    stopMic()
    worker.execute { if (session != 0L) Jni.sessionFree(session); models.values.forEach { Jni.free(it) }; models.clear() }
    worker.shutdown()
    super.invalidate()
  }

  companion object { const val NAME = "TinyAsr" }
}
