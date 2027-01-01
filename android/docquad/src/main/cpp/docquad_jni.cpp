// JNI bridge: load DocQuadNet-256 (ncnn: graph from the APK assets, weights from a file), run one 256x256 RGB picture.
#include <android/asset_manager_jni.h>
#include <jni.h>

#include <cstring>

#include "net.h"

namespace {
constexpr int kIn = 256;
constexpr int kOut = 64;

ncnn::Net* net(jlong h) { return reinterpret_cast<ncnn::Net*>(h); }
}  // namespace

extern "C" JNIEXPORT jlong JNICALL
Java_vn_t17_scan_docquad_DocQuadNet_nativeLoad(JNIEnv* env, jclass, jobject assets, jstring param, jstring bin, jint threads) {
    AAssetManager* mgr = AAssetManager_fromJava(env, assets);
    if (!mgr) return 0;
    auto* n = new ncnn::Net();
    n->opt.num_threads = threads < 1 ? 1 : threads;
    n->opt.use_vulkan_compute = false;
    n->opt.lightmode = true;
    const char* p = env->GetStringUTFChars(param, nullptr);
    const char* b = env->GetStringUTFChars(bin, nullptr);
    int r1 = n->load_param(mgr, p);
    // weights: an absolute path is a downloaded file, anything else an asset
    int r2 = r1 != 0 ? -1 : (b[0] == '/' ? n->load_model(b) : n->load_model(mgr, b));
    env->ReleaseStringUTFChars(param, p);
    env->ReleaseStringUTFChars(bin, b);
    if (r1 != 0 || r2 != 0) { delete n; return 0; }
    return reinterpret_cast<jlong>(n);
}

// input: 3 x 256 x 256 floats (RGB 0..1, planar). Returns 4 x 64 x 64 corner logits then 64 x 64 mask logits.
extern "C" JNIEXPORT jfloatArray JNICALL
Java_vn_t17_scan_docquad_DocQuadNet_nativeRun(JNIEnv* env, jclass, jlong handle, jfloatArray input) {
    if (!handle || env->GetArrayLength(input) != 3 * kIn * kIn) return nullptr;
    ncnn::Mat in(kIn, kIn, 3);
    jfloat* src = env->GetFloatArrayElements(input, nullptr);
    for (int c = 0; c < 3; c++) std::memcpy(in.channel(c), src + c * kIn * kIn, sizeof(float) * kIn * kIn);
    env->ReleaseFloatArrayElements(input, src, JNI_ABORT);
    ncnn::Extractor ex = net(handle)->create_extractor();
    if (ex.input("in0", in) != 0) return nullptr;
    ncnn::Mat heat, mask;
    if (ex.extract("out0", heat) != 0 || ex.extract("out1", mask) != 0) return nullptr;
    if (heat.w != kOut || heat.h != kOut || heat.c != 4 || mask.w * mask.h * mask.c != kOut * kOut) return nullptr;
    const int n = kOut * kOut;
    jfloatArray out = env->NewFloatArray(5 * n);
    for (int c = 0; c < 4; c++) env->SetFloatArrayRegion(out, c * n, n, static_cast<const float*>(heat.channel(c)));
    env->SetFloatArrayRegion(out, 4 * n, n, static_cast<const float*>(mask.channel(0)));
    return out;
}

extern "C" JNIEXPORT void JNICALL
Java_vn_t17_scan_docquad_DocQuadNet_nativeFree(JNIEnv*, jclass, jlong handle) {
    delete net(handle);
}
