cmake_minimum_required(VERSION 3.22)
project(tinyasr_jni C)
# libtinyasr.a is TinyASR built with `cargo build --release --features c-api --target <rust target>`
set(TINYASR_ROOT ${CMAKE_CURRENT_SOURCE_DIR}/../../../../..)
add_library(tinyasr STATIC IMPORTED)
set_target_properties(tinyasr PROPERTIES IMPORTED_LOCATION ${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs-static/${ANDROID_ABI}/libtinyasr.a)
add_library(tinyasr_jni SHARED tinyasr_jni.c)
target_include_directories(tinyasr_jni PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/include)
target_link_libraries(tinyasr_jni tinyasr log m)
