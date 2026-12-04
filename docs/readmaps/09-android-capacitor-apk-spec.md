# 09. Android 8.0+ Capacitor APK & GitHub Actions Pipeline

**Applies To**: Android 8.0+ Native APK via Capacitor 6  
**1-to-1 Source Targets**: `capacitor.config.json`, `android/variables.gradle`, `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `.github/workflows/build-android-apk.yml`

---

## 1. Capacitor 6 & Android SDK Configuration (1-to-1 Specs)

### 1.1 `capacitor.config.json`
- `appId`: `"com.lokalstudio.app"`
- `appName`: `"Lokal Studio"`
- `webDir`: `"dist"`
- `server`: `{ "androidScheme": "http", "cleartext": true }` — ensures `http://localhost` origin inside Android WebView so cleartext loopback probes (`http://127.0.0.1:11434`, `:1234`, `:8080`, `:8000` for Termux/Ollama/llama.cpp on-device) are never blocked by mixed-content restrictions.
- `android`: `{ "allowMixedContent": true, "captureInput": true, "webContentsDebuggingEnabled": false }`.

### 1.2 Gradle & SDK Targets (`android/variables.gradle` & `android/app/build.gradle`)
- `minSdkVersion`: **`26`** (Android 8.0 Oreo — widens hardware WebView compatibility & 64-bit WebAssembly stability).
- `compileSdkVersion`: **`34`**
- `targetSdkVersion`: **`34`**
- `applicationId`: `"com.lokalstudio.app"`
- `versionCode`: `1`, `versionName`: `"1.0"`
- Dependencies: `androidx.appcompat:1.6.1`, `androidx.core:core-splashscreen:1.0.1`, `androidx.webkit:1.9.0`, `:capacitor-android`.
- **Writable Debug Keystore Binding**:
  ```groovy
  signingConfigs {
      debug {
          if (System.getenv("ANDROID_USER_HOME")) {
              storeFile file("${System.getenv('ANDROID_USER_HOME')}/debug.keystore")
              storePassword "android"
              keyAlias "androiddebugkey"
              keyPassword "android"
          }
      }
  }
  ```

### 1.3 `AndroidManifest.xml` & WebView Ergonomics
- `android:hardwareAccelerated="true"` (mandatory for WebGL/WebGPU canvas & smooth scrolling).
- `android:usesCleartextTraffic="true"` + `@xml/network_security_config` (allows local LAN/loopback LLM endpoints alongside HTTPS).
- `android:windowSoftInputMode="adjustResize"` (resizes WebView cleanly when the Android soft keyboard opens inside Chat Studio & Terminal).
- `android:launchMode="singleTask"` + `configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"`.
- Permissions: `android.permission.INTERNET`, `android.permission.ACCESS_NETWORK_STATE`.
- **Back Button Integration (`src/App.tsx`)**: Listens to `window.Capacitor?.Plugins?.App?.addListener('backButton', ...)`: closes `QuickModelSelectorModal` → closes mobile drawer → navigates back to `'campaign'` → calls `exitApp()`.

---

## 2. Asset Hygiene & Build Scripts (`package.json` & `vite.config.ts`)

| Command | Execution Pipeline |
| --- | --- |
| `npm run build` | `vite build` → compiles `es2022` chunks into `dist/`, copies `src/assets`, strips `dist/assets/aistudio` (removes ~2.8 MB of unused screenshot media) |
| `npm run apk:sync` | `npm run build && npx cap sync android` → copies `dist/` into `android/app/src/main/assets/public/` |
| `npm run apk:build` | `npm run apk:sync && cd android && ./gradlew assembleDebug` → outputs `android/app/build/outputs/apk/debug/app-debug.apk` |

---

## 3. GitHub Actions Automated APK Build & Release (`.github/workflows/build-android-apk.yml`)

Triggered on `push` (`main`, `master`), `pull_request`, and manual `workflow_dispatch`:
1. **Checkout & Toolchain**: `actions/checkout@v7`, `actions/setup-node@v7` (`node-version: '22'`), `actions/setup-java@v5` (`temurin` JDK `17`).
2. **Writable Runner Temp Keystore & SDK Setup**:
   - Redirects `ANDROID_USER_HOME`, `XDG_CONFIG_HOME`, `GRADLE_USER_HOME` into `$RUNNER_TEMP` (prevents permission failures on read-only `$HOME/.android` on shared runners).
   - Writes `android/local.properties` (`sdk.dir=$ANDROID_HOME`), verifies `platforms;android-34` & `build-tools;34.0.0`, and generates RSA 2048 `debug.keystore` via `keytool` if missing.
3. **Verify & Package**:
   - `npm install --legacy-peer-deps`
   - `npm run lint` (`tsc --noEmit` quality gate before bundling)
   - `npm run build && npx cap sync android`
   - `./gradlew assembleDebug --no-daemon --stacktrace` → copies APK to `LokalStudio-Android8.apk`.
4. **Distribution**:
   - Uploads `LokalStudio-Android8-debug-apk` via `actions/upload-artifact@v7` (`if-no-files-found: error`).
   - Publishes/overwrites `LokalStudio-Android8.apk` on GitHub Releases tag `latest-apk` via `softprops/action-gh-release@v3`.

---

## 4. Higher-Spec v2 Upgrades (Android Native & Distribution)

1. **Signed Release APK + Play Store AAB**: Parameterize `RELEASE_KEYSTORE_BASE64`, `KEY_ALIAS`, and passwords via GitHub Secrets to generate ProGuard-minified (`minifyEnabled true`, `shrinkResources true`) `app-release.apk` and `.aab`.
2. **Native C++ JNI `llama.cpp` Capacitor Plugin**: Run 1B–8B quantized GGUFs (`Q4_K_M`, `Q1_0_g128` Bonsai) natively with ARM NEON / OpenCL / Vulkan acceleration outside Chromium WebView's ~1.5–2 GB JS heap cap.
3. **Capacitor Filesystem & Share Plugins**: Replace `<a download>` blobs on Android with `@capacitor/filesystem` (`Directory.Documents/LokalStudio/`) + `@capacitor/share` for native Android OS "Open With / Share" sheets.
4. **Foreground Download Service**: Keep multi-hundred-MB HuggingFace model downloads alive with a persistent Android notification bar when the user switches apps.
