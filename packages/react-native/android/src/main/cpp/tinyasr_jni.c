// JNI bridge to TinyASR's C API (include/tinyasr.h). Pointers go to Kotlin as longs. Each call blocks: Kotlin calls
// these on its own recognition thread.
#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include "tinyasr.h"
#include "tinylid.h"

static jstring js(JNIEnv *env, const char *s) { return s ? (*env)->NewStringUTF(env, s) : NULL; }

static void throw_err(JNIEnv *env, const char *what, const char *err) {
  char msg[640];
  snprintf(msg, sizeof msg, "%s: %s", what, err && *err ? err : "failed");
  (*env)->ThrowNew(env, (*env)->FindClass(env, "java/lang/RuntimeException"), msg);
}

JNIEXPORT jlong JNICALL Java_com_mosin_tinyasr_Jni_load(JNIEnv *env, jclass c, jstring asr, jstring vad, jstring para, jint threads) {
  const char *a = (*env)->GetStringUTFChars(env, asr, NULL), *v = (*env)->GetStringUTFChars(env, vad, NULL);
  char err[512] = {0};
  tinyasr_models *m = tinyasr_load_file(a, v, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, asr, a);
  (*env)->ReleaseStringUTFChars(env, vad, v);
  if (!m) { throw_err(env, "tinyasr_load", err); return 0; }
  if (para) {
    const char *p = (*env)->GetStringUTFChars(env, para, NULL);
    tinyasr_set_para_file(m, p, err, sizeof err);
    (*env)->ReleaseStringUTFChars(env, para, p);
  }
  tinyasr_set_threads(m, (uint32_t)threads);
  return (jlong)(intptr_t)m;
}

JNIEXPORT void JNICALL Java_com_mosin_tinyasr_Jni_free(JNIEnv *env, jclass c, jlong m) { tinyasr_free((tinyasr_models *)(intptr_t)m); }

JNIEXPORT jobjectArray JNICALL Java_com_mosin_tinyasr_Jni_languages(JNIEnv *env, jclass c, jlong mp) {
  tinyasr_models *m = (tinyasr_models *)(intptr_t)mp;
  uint32_t n = tinyasr_lang_count(m);
  jobjectArray out = (*env)->NewObjectArray(env, n, (*env)->FindClass(env, "java/lang/String"), NULL);
  for (uint32_t i = 0; i < n; i++) (*env)->SetObjectArrayElement(env, out, i, js(env, tinyasr_lang(m, i)));
  return out;
}

JNIEXPORT jlong JNICALL Java_com_mosin_tinyasr_Jni_sessionNew(JNIEnv *env, jclass c, jlong m, jstring lang, jint beam) {
  const char *l = (*env)->GetStringUTFChars(env, lang, NULL);
  char err[512] = {0};
  tinyasr_session *s = tinyasr_session_new((tinyasr_models *)(intptr_t)m, l, NULL, (uint32_t)beam, 0, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, lang, l);
  if (!s) throw_err(env, "tinyasr_session_new", err);
  return (jlong)(intptr_t)s;
}

JNIEXPORT jstring JNICALL Java_com_mosin_tinyasr_Jni_sessionLang(JNIEnv *env, jclass c, jlong s) {
  return js(env, tinyasr_session_lang((tinyasr_session *)(intptr_t)s));
}

JNIEXPORT jstring JNICALL Java_com_mosin_tinyasr_Jni_sessionPush(JNIEnv *env, jclass c, jlong s, jfloatArray pcm, jint n) {
  jfloat *p = (*env)->GetFloatArrayElements(env, pcm, NULL);
  const char *r = tinyasr_session_push((tinyasr_session *)(intptr_t)s, p, (size_t)n);
  (*env)->ReleaseFloatArrayElements(env, pcm, p, JNI_ABORT);
  return js(env, r);
}

JNIEXPORT jstring JNICALL Java_com_mosin_tinyasr_Jni_sessionFinish(JNIEnv *env, jclass c, jlong s) {
  return js(env, tinyasr_session_finish((tinyasr_session *)(intptr_t)s));
}

JNIEXPORT void JNICALL Java_com_mosin_tinyasr_Jni_sessionFree(JNIEnv *env, jclass c, jlong s) {
  tinyasr_session_free((tinyasr_session *)(intptr_t)s);
}

// Whole-recording pass over 16 kHz mono float audio; returns one JSON array of all words.
JNIEXPORT jstring JNICALL Java_com_mosin_tinyasr_Jni_transcribe(JNIEnv *env, jclass c, jlong m, jstring lang, jint beam, jfloatArray pcm) {
  const char *l = (*env)->GetStringUTFChars(env, lang, NULL);
  char err[512] = {0};
  tinyasr_file *f = tinyasr_file_new((tinyasr_models *)(intptr_t)m, l, (uint32_t)beam, err, sizeof err);
  (*env)->ReleaseStringUTFChars(env, lang, l);
  if (!f) { throw_err(env, "tinyasr_file_new", err); return NULL; }
  jsize n = (*env)->GetArrayLength(env, pcm);
  jfloat *p = (*env)->GetFloatArrayElements(env, pcm, NULL);
  size_t cap = 4096, len = 1;
  char *out = malloc(cap);
  out[0] = '[';
  const char *w;
  #define DRAIN() while ((w = tinyasr_file_next(f))) { size_t k = strlen(w); if (k <= 2) continue; \
    while (len + k + 2 > cap) { cap *= 2; out = realloc(out, cap); } \
    if (len > 1) out[len++] = ','; memcpy(out + len, w + 1, k - 2); len += k - 2; }
  const size_t step = 16000 * 10;
  for (size_t i = 0; i < (size_t)n; i += step) {
    size_t k = (size_t)n - i < step ? (size_t)n - i : step;
    tinyasr_file_push(f, p + i, k);
    DRAIN();
  }
  tinyasr_file_finish(f);
  DRAIN();
  #undef DRAIN
  (*env)->ReleaseFloatArrayElements(env, pcm, p, JNI_ABORT);
  tinyasr_file_free(f);
  out[len++] = ']';
  out[len] = 0;
  jstring r = js(env, out);
  free(out);
  return r;
}

JNIEXPORT jstring JNICALL Java_com_mosin_tinyasr_Jni_detect(JNIEnv *env, jclass c, jbyteArray lidBytes, jbyteArray vadBytes, jfloatArray pcm, jstring cand) {
  jsize ln = (*env)->GetArrayLength(env, lidBytes), vn = (*env)->GetArrayLength(env, vadBytes);
  jbyte *lb = (*env)->GetByteArrayElements(env, lidBytes, NULL), *vb = (*env)->GetByteArrayElements(env, vadBytes, NULL);
  TinylidModel *lid = tinylid_load((const uint8_t *)lb, (size_t)ln);
  if (lid) tinylid_set_vad(lid, (const uint8_t *)vb, (size_t)vn);
  (*env)->ReleaseByteArrayElements(env, lidBytes, lb, JNI_ABORT);
  (*env)->ReleaseByteArrayElements(env, vadBytes, vb, JNI_ABORT);
  if (!lid) { throw_err(env, "tinylid_load", NULL); return NULL; }
  jsize n = (*env)->GetArrayLength(env, pcm);
  jfloat *p = (*env)->GetFloatArrayElements(env, pcm, NULL);
  const char *cs = (*env)->GetStringUTFChars(env, cand, NULL);
  char lang[32] = {0};
  float prob = 0;
  int r = tinylid_detect(lid, p, (size_t)n, cs, lang, sizeof lang, &prob);
  (*env)->ReleaseStringUTFChars(env, cand, cs);
  (*env)->ReleaseFloatArrayElements(env, pcm, p, JNI_ABORT);
  tinylid_free(lid);
  if (r != 1) return NULL;
  char json[96];
  snprintf(json, sizeof json, "{\"language\":\"%s\",\"p\":%.4f}", lang, prob);
  return js(env, json);
}
