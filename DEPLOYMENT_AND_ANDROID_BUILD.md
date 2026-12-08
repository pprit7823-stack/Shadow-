# SHADOW STRIKE: Battle Royale — Server & Android Build Guide
**Created by Pritam Dolui** · *Enter the Shadow. Rule the Battle.*

---

## 1. Dedicated Multiplayer Backend Architecture
`SHADOW STRIKE` runs an authoritative Node.js + Express + `ws` WebSocket server (`server.ts`) on port `3000`:
- **No fake online players**: Matchmaking queues (`SOLO`, `DUO`, `SQUAD`) and Custom Rooms only match real connected WebSocket clients. For solo exploration or practice, **Solo Drop (vs Aegis Drones)** clearly spawns automated tactical drones.
- **Server-authoritative validation**: Movement bounds/speeds, deterministic terrain & building AABB occlusion (`src/shared/islandData.ts`), atomic loot pickup, weapon fire rate/ammo/reload, safe-zone storm damage, and match outcomes are validated server-side.

### Deploying the Server (Cloud Run / VPS / Docker)
1. Install dependencies and build the client bundle:
   ```bash
   npm install
   npm run build
   ```
2. Run in production mode (serves `dist/` + WebSocket `/ws` on port `3000` or `$PORT`):
   ```bash
   NODE_ENV=production npm start
   ```
3. Ensure your reverse proxy / Cloud Run service enables **WebSockets** and session affinity if scaling horizontally (or use Redis pub/sub for multi-instance matchmaking).

---

## 2. Firebase Setup & Security
The app uses `firebase-applet-config.json` with:
- **Firebase Authentication**: Google Sign-In (`signInWithPopup`) + local Guest Operative fallback.
  - *Optional Anonymous Auth*: If you want Guest accounts backed by Firebase Anonymous Auth UIDs, enable **Anonymous** in **Firebase Console → Authentication → Sign-in method**.
- **Cloud Firestore**: Hardened rules in `firestore.rules` enforce PII isolation (`/users/{uid}/private/account` vs `/publicProfiles/{uid}`), immutable match records (`/matches/{matchId}`), and validated friend requests/friendships.
- **Firebase App Check**:
  - **Web**: Set `"recaptchaSiteKey"` in `firebase-applet-config.json` to your reCAPTCHA Enterprise site key from **Firebase Console → App Check**.
  - **Android**: `android/app/build.gradle` includes `firebase-appcheck-playintegrity`, initialized in `MainActivity.java` via `PlayIntegrityAppCheckProviderFactory` (never commit debug tokens).

---

## 3. Android APK Build Instructions
> **Environment Note**: This web/Node.js sandbox cannot execute Android SDK / Gradle builds to emit binary `.apk` files. All native Android source, Gradle, Manifest, Splash Screen, Adaptive Icon, ProGuard, and Firebase Play Integrity files are provided under `/android/` and `/capacitor.config.ts`.

### Prerequisites (Local Machine / CI)
- **JDK 17**
- **Android Studio / Android SDK 35** (`ANDROID_HOME` configured)
- Your `google-services.json` downloaded from Firebase Console placed at `android/app/google-services.json`.

### Step-by-Step Build
1. Build the production web bundle:
   ```bash
   npm run build
   ```
2. Update `android/app/src/main/res/values/strings.xml` with your deployed HTTPS/WSS server URL (or bundle `dist/` into `android/app/src/main/assets/public/` via `npx cap sync android`).
3. Build a **Debug APK**:
   ```bash
   cd android
   ./gradlew assembleDebug
   ```
   Output: `android/app/build/outputs/apk/debug/app-debug.apk`
4. Generate a release keystore (one-time) and build a **Signed Release APK**:
   ```bash
   keytool -genkey -v -keystore shadow-strike-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias shadowstrike
   export SHADOW_KEYSTORE_PATH=/absolute/path/to/shadow-strike-release.jks
   export SHADOW_KEYSTORE_PASSWORD=your_store_password
   export SHADOW_KEY_ALIAS=shadowstrike
   export SHADOW_KEY_PASSWORD=your_key_password
   cd android
   ./gradlew assembleRelease
   ```
   Output: `android/app/build/outputs/apk/release/app-release.apk`

### 6GB RAM Android Performance Optimizations
- Hardware-accelerated `WebView` (`LAYER_TYPE_HARDWARE` + `android:hardwareAccelerated="true"`).
- In-game **LOW / MEDIUM / HIGH / ULTRA** graphics presets dynamically cap `devicePixelRatio`, shadow map resolution, draw distance, and instanced foliage counts.
