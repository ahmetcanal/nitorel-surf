# Nitorel Surf for Android

A small native browser (Kotlin, Android System WebView). It's an early version: one page, an address bar, back/forward/reload, sharing and downloads. Nitorel capture (Dump/Marks) is not in yet.

## Build

Requires JDK 17+ and the Android SDK (platform 36). Point Gradle at the SDK with `ANDROID_HOME` or `local.properties` (`sdk.dir=...`).

```bash
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The debug build installs as `com.nitorel.surf.debug` next to a release build.

## Behavior

- Opens `http`/`https` links from other apps, and "Share → Nitorel Surf" opens a shared link (or searches the shared text).
- Other schemes (`mailto:`, `tel:`, `intent:`) go to the matching app; `intent:` links can't name a specific component. `javascript:`, `file:`, `content:` and `data:` navigations are blocked.
- No file or content access from pages, no mixed content, Safe Browsing on, third-party cookies off. Camera, microphone and location requests are refused.
