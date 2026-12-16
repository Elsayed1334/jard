# جرد · JARD

تطبيق ويب + PWA لجرد المخزون والبضائع — عربي (RTL) وإنجليزي، مجاني بالكامل، ويعمل بدون إنترنت.

- الموقع: https://jard.itqan-ifrs.com
- الهوية: كحلي `#0B1F3A` · فيروزي `#14B8A6` · منت `#5EEAD4` · أبيض `#FFFFFF`

## الملفات
| ملف | وظيفته |
| --- | --- |
| `index.html` | هيكل الواجهة (شريط علوي، تنقل سفلي، حاويات) |
| `style.css` | نظام التصميم والهوية + أنماط الطباعة A4 |
| `app.js` | المنطق: الأصناف، الجلسات، العد، الفروقات، التقارير، الأدوار، السجل، المزامنة |
| `sheet.js` | CSV و Excel (xlsx) — توليد وقراءة بدون أي مكتبة خارجية |
| `auth.js` | الحساب الموحّد (Firebase REST على مشروع itqan-ifrs) — وثيقة `jard/{uid}` |
| `sw.js` | Service Worker (تخزين الهيكل للعمل أوفلاين) |
| `manifest.webmanifest` | بيانات PWA والأيقونات |

## التخزين
- كل البيانات محليًا في IndexedDB (أصناف، جلسات، بنود الجلسات، سجل تغييرات، إعدادات).
- مع حساب: نسخة كاملة على Firestore في `jard/{uid}`، ودمج حسب `upd` لكل عنصر (آخر تعديل بيفوز).

## Firestore rules المطلوبة
```
match /jard/{uid} {
  allow read, delete: if request.auth != null && request.auth.uid == uid;
  allow create, update: if request.auth != null && request.auth.uid == uid;
}
```
