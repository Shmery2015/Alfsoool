
# بوابة المالية والمصروفات (v5)

الملفات الجاهزة للرفع على GitHub Pages:
- `index.html`
- `styles.css`
- `app.js`
- `firebase-sync.js` (مزامنة حقيقية مع Firebase Firestore + مستمع لحظي `onSnapshot` + معرّف `workspaceId`)

## خطوات الرفع والمزامنة
1. ارفع الملفات الأربعة إلى جذر مستودع GitHub وفعّل GitHub Pages من فرع `main`.
2. ادخل كـ **أدمن** (`أدمن` / `0506153778`)، الصق JSON إعدادات Firebase، حدّد `workspaceId` موحد للأدمن والموظفين، واضغط **اتصال ومزامنة Firebase**.
3. راجع قواعد Firestore في Firebase Console لتأمين القراءة والكتابة.
