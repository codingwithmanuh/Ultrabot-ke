# Ultimate Bot — Android WebView App

Native Android WebView wrapper configured for Ultimate Bot's Telegram-style mobile UI, 2-second offline DOM storage autosave, PDF/code file uploads (`Train AI`), pull-to-refresh, and native WhatsApp (`wa.me`) link handoff.

## Build APK / AAB

1. Open `apps/android-webview` in **Android Studio** (or use Gradle CLI).
2. Set your deployed Vercel URL in `gradle.properties` or pass it as a Gradle property:
   ```bash
   ./gradlew assembleRelease -PULTIMATE_BOT_URL=https://your-app.vercel.app
   ```
3. Or build a debug APK for direct phone testing:
   ```bash
   ./gradlew assembleDebug -PULTIMATE_BOT_URL=https://your-app.vercel.app
   ```
4. Output APK appears under `app/build/outputs/apk/`.
