# Keep Tesseract4Android JNI native bindings
-keep class com.googlecode.tesseract.android.** { *; }
-keep class com.googlecode.leptonica.android.** { *; }
-dontwarn com.googlecode.tesseract.android.**
-dontwarn com.googlecode.leptonica.android.**

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**

# Methods the web dashboard calls by name (WebAppBridge)
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
