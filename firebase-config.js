/* جرد — إعدادات Firebase (مشروع itqan-ifrs). منفصلة عن auth.js عشان تتبدل من مكان واحد.
   ملاحظة: مفتاح Firebase للويب مش سر — بيتبعت في كود أي صفحة، واللي بيحمي البيانات هو
   Firestore Rules (وثيقة jard/{uid} لصاحبها بس) + قيود HTTP referrer على المفتاح في Google Cloud. */
window.FIREBASE_CFG = {
  apiKey: "AIzaSyDMgFwNHLEght81AcSMFAnEQ4EqQHxz5u0",
  projectId: "itqan-ifrs",
  authDomain: "itqan-ifrs.firebaseapp.com"
};
