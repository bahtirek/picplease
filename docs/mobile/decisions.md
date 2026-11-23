# Mobile: decisions

| Decision | Value |
|---|---|
| Platforms | Native iOS (Swift, SwiftUI) and native Android (Kotlin, Jetpack Compose). Reason: reliable background upload. React Native was rejected. |
| Build order | One platform first, then port. iOS first (owner decision, 2026-11-18), because its background limits are tighter. |
| Architecture | MVVM. Each screen has a view and a view model. Both platforms use the same logical file names, so this brief describes both. |
| App identifier | iOS `app.picplease.ios`, Android `app.picplease` (owner decision 2026-11-18; iOS changed 2026-11-21 because Apple reported `app.picplease` as not available to team 44NBW3DS2Q). iOS test bundle `app.picplease.ios.tests`. App-link appID `44NBW3DS2Q.app.picplease.ios`. Hard to change after publishing. |
| Domains | Links `https://picplease.app/s/{session}#{secret}` (secret in the fragment, owner decision 2026-11-19). API and WebSocket `https://api.picplease.app`. |
| API client | Hand-written `ApiClient` and hand-written Codable models that mirror backend/openapi.json (owner decision, 2026-11-18: no generator). |
| Live connection | Plain WebSocket, no Socket.IO |
| Offline | No connection, no help: the helper's shutter is disabled offline. Uploads already handed to the OS survive drops. |
| Downloads | The requester downloads only while the app is open. A push brings them back. No background downloads in v1. |
| Remove (iOS) | Add-only photo access at the first save. Full access is requested the first time Remove is tapped. |
| iOS force-quit | Accepted: swiping the app away on iOS cancels background uploads. No warning text. |
| Limits | 5 in flight, 4032 pixel longest edge (full resolution for a 12 MP photo; raised from 2560 on 2026-11-22, owner; Android captures at about 12 MP), JPEG quality 0.8 (raised from 1920 and 0.7 on 2026-11-21, owner: quality looked low), 5 MB maximum (kept; over it, quality 0.5 then 0.35). The server sends the real limits in the create and claim responses. |
| Minimum OS versions | iOS 17 (owner decision, 2026-11-18). Android 10, API 29 (owner decision, 2026-11-21: MediaStore saves without a storage permission). |
| iOS project | `ios/PicPlease.xcodeproj` (thin app target `PicPlease` + app-hosted test target `PicPleaseTests`, folder-synced groups) and the local Swift package `ios/PicPleaseKit` (library `PicPleaseCore`; requester and helper targets later). No third-party dependencies; ask before adding one. Swift 6 language mode, Swift Testing, Xcode 26. Formatting with the swift-format bundled in Xcode (`ios/.swift-format`). iPhone only, portrait. |
| iOS environments | Debug builds use the local backend (`http://localhost:3000`, `ws://localhost:3000/ws`); release uses api.picplease.app. Staging has no server yet and points at local. |
| Android libraries | Owner decision 2026-11-21 (minimal set): AndroidX/Jetpack (Compose, Material 3, Activity, Lifecycle, Core, Fragment, WorkManager, CameraX), kotlinx serialization and coroutines, OkHttp for the WebSocket only (REST uses `HttpURLConnection`), Firebase Messaging for FCM, ZXing for QR scanning. Tests: JUnit 4, kotlinx-coroutines-test, Robolectric, androidx.test core. Versions in `android/gradle/libs.versions.toml`. Ask before adding anything else. |
| Android app links | Verified app links for `https://picplease.app/s/*`. Until a release key exists, assetlinks.json lists the debug signing key of the owner's Mac (release builds are debug-signed); the release or Play signing fingerprint replaces it before Google Play (owner decision, 2026-11-22). |
| Android project | `android/` single module `app`, package `app.picplease` with `app/`, `core/`, `requester/` and `helper/`. Gradle 9.9.2 wrapper, AGP 9.5.2, Kotlin 2.4.21, compileSdk 37.1, targetSdk 36, minSdk 29, Java 17. Stores and view models expose `StateFlow` and run on one main-thread scope; tests drive them on the coroutine test scheduler. Portrait. Firebase is applied only when `android/app/google-services.json` exists; without it push is off. |
| Android environments | Debug builds use the local backend at `http://localhost:3000` through `adb reverse tcp:3000 tcp:3000` (emulator and USB phone alike); cleartext is allowed only for localhost and only in debug. Release uses api.picplease.app. |
