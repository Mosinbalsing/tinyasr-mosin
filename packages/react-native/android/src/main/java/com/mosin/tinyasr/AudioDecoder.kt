package com.mosin.tinyasr

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.nio.ByteOrder

/** Decodes an audio file (any format Android can play) to 16 kHz mono float with MediaExtractor and MediaCodec. */
internal object AudioDecoder {
  fun decode16kMono(ctx: Context, uri: String, maxSeconds: Int = Int.MAX_VALUE): FloatArray {
    val ex = MediaExtractor()
    ex.setDataSource(ctx, Uri.parse(uri), null)
    val track = (0 until ex.trackCount).first { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("audio/") }
    ex.selectTrack(track)
    val fmt = ex.getTrackFormat(track)
    val codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
    codec.configure(fmt, null, null, 0)
    codec.start()
    var rate = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    var channels = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val mono = ArrayList<Float>(1 shl 20)
    val info = MediaCodec.BufferInfo()
    var inputDone = false
    var outputDone = false
    while (!outputDone && mono.size / rate.toDouble() < maxSeconds) {
      if (!inputDone) {
        val i = codec.dequeueInputBuffer(10_000)
        if (i >= 0) {
          val n = ex.readSampleData(codec.getInputBuffer(i)!!, 0)
          if (n < 0) { codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inputDone = true }
          else { codec.queueInputBuffer(i, 0, n, ex.sampleTime, 0); ex.advance() }
        }
      }
      val o = codec.dequeueOutputBuffer(info, 10_000)
      if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        rate = codec.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        channels = codec.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      } else if (o >= 0) {
        val s = codec.getOutputBuffer(o)!!.order(ByteOrder.nativeOrder()).asShortBuffer() // 16-bit PCM output
        while (s.remaining() >= channels) {
          var sum = 0f
          repeat(channels) { sum += s.get() / 32768f }
          mono.add(sum / channels)
        }
        codec.releaseOutputBuffer(o, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
      }
    }
    codec.stop(); codec.release(); ex.release()
    return resample(mono, rate)
  }

  /** Linear resampling to 16 kHz. */
  private fun resample(x: List<Float>, rate: Int): FloatArray {
    if (rate == 16000) return x.toFloatArray()
    val r = rate / 16000.0
    val out = FloatArray((x.size / r).toInt())
    for (i in out.indices) {
      val t = i * r; val k = t.toInt(); val f = (t - k).toFloat()
      out[i] = if (k + 1 < x.size) x[k] + (x[k + 1] - x[k]) * f else x[x.size - 1]
    }
    return out
  }
}
