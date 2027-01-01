# libt17docquad.so: ncnn (static, reduced) + the JNI bridge for DocQuadNet-256.
cmake_minimum_required(VERSION 3.22)
project(t17docquad CXX)

macro(off name)
    set(${name} OFF CACHE BOOL "" FORCE)
endmacro()
foreach(o NCNN_SHARED_LIB NCNN_INSTALL_SDK NCNN_BUILD_TOOLS NCNN_BUILD_EXAMPLES NCNN_BUILD_BENCHMARK
        NCNN_BUILD_TESTS NCNN_PYTHON NCNN_C_API NCNN_VULKAN NCNN_BENCHMARK NCNN_PIXEL NCNN_PIXEL_ROTATE
        NCNN_PIXEL_AFFINE NCNN_PIXEL_DRAWING NCNN_SIMPLEOCV NCNN_INT8 NCNN_BF16 NCNN_AVX512 NCNN_AVXVNNI
        NCNN_AVXVNNIINT8 NCNN_AVXVNNIINT16 NCNN_AVXNECONVERT NCNN_XOP NCNN_FMA4 NCNN_ARM86SVE NCNN_ARM86SVE2
        NCNN_ARM86SVEBF16 NCNN_ARM86SVEI8MM NCNN_ARM86SVEF32MM NCNN_ARM84BF16 NCNN_ARM84I8MM)
    off(${o})
endforeach()

# only the layers of assets/docquad/docquadnet256.param, plus the ones ncnn adds by itself
set(T17_LAYERS Input Convolution ConvolutionDepthWise BinaryOp HardSigmoid HardSwish InnerProduct Interp
    Pooling Split Padding Crop Packing Cast Flatten ReLU Clip Reshape Sigmoid)
file(STRINGS "${NCNN_SOURCE_DIR}/src/CMakeLists.txt" _lines REGEX "^ncnn_add_layer\\(")
foreach(_line IN LISTS _lines)
    string(REGEX REPLACE "^ncnn_add_layer\\(([A-Za-z0-9_]+).*" "\\1" _layer "${_line}")
    string(TOLOWER "${_layer}" _lower)
    if(_layer IN_LIST T17_LAYERS)
        set(WITH_LAYER_${_lower} ON CACHE BOOL "" FORCE)
    else()
        set(WITH_LAYER_${_lower} OFF CACHE BOOL "" FORCE)
    endif()
endforeach()

add_subdirectory("${NCNN_SOURCE_DIR}" ncnn EXCLUDE_FROM_ALL)

add_library(t17docquad SHARED docquad_jni.cpp)
target_compile_options(t17docquad PRIVATE -fno-rtti -fno-exceptions -fvisibility=hidden -ffunction-sections -fdata-sections)
target_link_libraries(t17docquad PRIVATE ncnn android log)
target_link_options(t17docquad PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384)
