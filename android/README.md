# غلاف الأندرويد (WebView) — جرد

مشروع بناء بسيط بدون Gradle: aapt2 + javac + d8 + apksigner.

- `AndroidManifest.xml` — الحزمة `com.elsayed1334.jard`، نسخة 1.1.1 (versionCode 5)، وintent filter للمخطط `jardapp://auth`.
- `src/com/elsayed1334/jard/MainActivity.java` — WebView + جسر `JardApp` و`Android`:
  - `JardApp.openGoogle(url)` بيفتح رابط جوجل في Chrome (أو المتصفح الافتراضي) — لأن جوجل بترفض OAuth جوه WebView.
  - صفحة الرجوع على الموقع بتحوّل لـ `jardapp://auth?id_token=…&nonce=…`، والتطبيق بيلتقط الـdeep link وينادي `window.__jardAppSignIn(token, nonce)` عشان يكمّل الجلسة.
  - `Android.saveFile` / `Android.printPage` لتصدير الملفات والطباعة.
- `build.sh` — بيحتاج Android SDK build-tools + `android.jar` (API 34) وJDK 17، ومفتاح التوقيع من خزنة الفريق (`APK signing key — jard`). الناتج: `build/jard-1.1.1.apk`.

خطوات البناء:
```bash
./build.sh
cp build/jard-1.1.1.apk ../download/jard-1.1.1.apk
```
