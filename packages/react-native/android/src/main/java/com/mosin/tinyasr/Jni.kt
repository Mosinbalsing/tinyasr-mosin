package com.mosin.tinyasr

/** TinyASR's C API through src/main/cpp/tinyasr_jni.c. Every call blocks; call from one background thread. */
internal object Jni {
  init { System.loadLibrary("tinyasr_jni") }
  @JvmStatic external fun load(asrPath: String, vadPath: String, paraPath: String?, threads: Int): Long
  @JvmStatic external fun free(models: Long)
  @JvmStatic external fun languages(models: Long): Array<String>
  @JvmStatic external fun sessionNew(models: Long, lang: String, beam: Int): Long
  @JvmStatic external fun sessionLang(session: Long): String
  @JvmStatic external fun sessionPush(session: Long, pcm: FloatArray, n: Int): String
  @JvmStatic external fun sessionFinish(session: Long): String
  @JvmStatic external fun sessionFree(session: Long)
  @JvmStatic external fun transcribe(models: Long, lang: String, beam: Int, pcm: FloatArray): String
  @JvmStatic external fun detect(lid: ByteArray, vad: ByteArray, pcm: FloatArray, candidates: String): String?
}
