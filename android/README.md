# Nitorel Surf for Android

A small native browser (Kotlin, Android System WebView). It's an early version: tabs, an address bar, back/forward/reload, sharing, downloads and saving to Nitorel Dump and Marks.

## Build

Requires JDK 17+ and the Android SDK (platform 36). Point Gradle at the SDK with `ANDROID_HOME` or `local.properties` (`sdk.dir=...`).

```bash
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The debug build installs as `com.nitorel.surf.debug` next to a release build.

## Nitorel

The bookmark button saves the page to **Marks** (with an optional note) or sends a note to **Dump**. Selected page text also gets a "Send to Dump" item in the selection menu, and a long-press on a link offers "Save link to Marks".

Sign in at `nitorel.com/profil` in a Surf tab with the email code: requests run from a hidden `nitorel.com` page with the account's session cookie, as on desktop, and Surf stores no token. Google sign-in does not work inside an app WebView.

## Tabs

Links that open a new window open as a tab (only from a tap). Back closes such a tab and returns to the one that opened it. The open tabs are saved as you browse and restored on the next launch; a restored tab loads when you open it.

## Behavior

- Opens `http`/`https` links from other apps, and "Share → Nitorel Surf" opens a shared link (or searches the shared text).
- Other schemes (`mailto:`, `tel:`, `intent:`) go to the matching app; `intent:` links can't name a specific component. `javascript:`, `file:`, `content:` and `data:` navigations are blocked.
- No file or content access from pages, no mixed content, Safe Browsing on, third-party cookies off. Camera, microphone and location requests are refused.
