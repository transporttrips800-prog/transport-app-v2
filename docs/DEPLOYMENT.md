# دليل النشر — Cloudflare Workers + D1

> **ملاحظة (2026-12-21):** الدليل المعتمد للنشر الحالي هو `docs\DEPLOYMENT_RUNBOOK_20261221.md` (يشمل البيانات المسوّاة وأعدادها الجديدة وملفات `db\production\`). هذا الملف محفوظ للسياق العام، وحُدّثت أعداد البيانات فيه. لا تستخدم `db\seed.sql` القديم؛ استخدم `db\production\seed_all.sql` (أو الملفين المنفصلين بالترتيب).

## المتطلبات

- حساب Cloudflare.
- Node.js 20 أو أحدث.
- Wrangler 4 (`npm install` يثبته محلياً).
- مستودع GitHub.
- النسخة النظيفة من البيانات محلياً (`data/clean_db.json`) — لا تُرفع إلى Git.

## 1. تجهيز المصدر

```powershell
cd "D:\Transport trips\app-v2"
npm install
npm run check
```

يجب أن تكون النتيجة `failures=0`.

## 2. إنشاء قاعدة D1

```powershell
npx wrangler login
npx wrangler d1 create transport-db
```

انسخ `database_id` من الناتج إلى `wrangler.jsonc` بدل:

```jsonc
"database_id": "REPLACE_WITH_D1_DATABASE_ID"
```

تحقق أن `name` في `wrangler.jsonc` هو `transport-db`.

## 3. إعداد السر

```powershell
npx wrangler secret put SESSION_SECRET
```

استخدم قيمة عشوائية طويلة (32 حرفاً أو أكثر). لا تضعها في Git.

## 4. تطبيق المخطط والبيانات

```powershell
npm run db:schema:remote
npm run db:seed:remote
```

تحقق:

```powershell
npx wrangler d1 execute transport-db --remote --command "SELECT COUNT(*) AS users FROM users;"
npx wrangler d1 execute transport-db --remote --command "SELECT COUNT(*) AS trips FROM trips;"
npx wrangler d1 execute transport-db --remote --command "SELECT COUNT(*) AS orders FROM orders;"
npx wrangler d1 execute transport-db --remote --command "SELECT COUNT(*) AS settings FROM settings;"
```

المتوقع بعد الاستيراد الحالي (المسوّى بتاريخ 2026-12-21): 13 مستخدمًا، 89 رحلة،
42 إذنًا، 43 سند استلام، 4 سندات حوافز، 5 مصروفات، 4 سجلات زيوت، 82 سجل اعتماد،
29 إعدادًا، و859 صف تدقيق. التفاصيل الكاملة في `docs\EXECUTION_NOTES_20261220.md`
و`docs\DEPLOYMENT_RUNBOOK_20261221.md`.

> `db\seed.sql` القديم لم يعد مستخدمًا. `db\production\seed_all.sql` هو seed الإنتاج
> المعتمد (أو `seed_reference.sql` ثم `seed_operations.sql` بالترتيب) بعد `db\schema.sql`.

## 5. النشر

```powershell
npm run deploy
```

أو:

```powershell
npx wrangler deploy
```

سيعطيك Wrangler رابطاً مثل:

```text
https://transport-db.<your-subdomain>.workers.dev
```

## 6. التحقق بعد النشر

1. افتح `/` — بوابة الموظفين.
2. افتح `/admin` — لوحة التحكم.
3. سجّل الدخول: `1` / `Transport-2026`.
4. غيّر كلمة المرور فوراً.
5. راجع `الإعدادات` و`العدادات` و`هوية الشركة` و`شريط الإعلانات` و`إعدادات الطباعة`.
6. راجع `قوالب واتساب` وتأكد من صلاحية التعديل للمدير فقط.
7. نفّذ `سلامة البيانات`.
8. أنشئ رحلة تجريبية ثم ألغِها.
9. اختبر توريداً جزئياً: أنشئ إذناً بمبلغ أقل من متبقي الرحلة، ثم استلمه جزئياً،
   وتأكد من تحديث حالة الإذن والرحلة، ثم أنشئ إذناً للمتبقي.
10. اختبر الطباعة: مستند فردي وقائمة طويلة، وتأكد من الشعار وحقوق النشر والاتجاه.
11. اختبر الواجهة على الجوال: فتح/إغلاق القائمة، طي الأقسام، وقوائم الإجراءات.
12. نزّل نسخة احتياطية.
13. راجع سجل التدقيق.

## 7. النطاق المخصص

من لوحة Cloudflare:

- Workers & Pages → المشروع → Settings → Domains & Routes.
- أضف `app.example.com` أو النطاق المطلوب.
- فعّل HTTPS.
- بعد ذلك أعد اختبار تسجيل الدخول؛ الكوكي سيكون `Secure` تلقائياً.

## 8. GitHub

```powershell
git init
git add .
git status
```

تأكد أن `data/`, `db/seed.sql`, `.dev.vars` غير مضافة. ثم:

```powershell
git commit -m "Transport app v2: Cloudflare Workers + D1"
git remote add origin <repo-url>
git push -u origin main
```

يمكن ربط GitHub بـ Cloudflare Workers Builds لاحقاً، مع إبقاء seed والبيانات خارج المستودع.

## 9. Firebase (اختياري)

إذا استُخدم Firebase Hosting للواجهة فقط:

- ارفع محتوى `public/`.
- اجعل الـAPI على نطاق Cloudflare.
- أضف CORS وضبط الكوكيز عبر النطاقات.
- هذا الخيار غير موصى به حالياً لأن same-origin أبسط وأأمن.

## 10. التراجع

- لا تحذف النشر القديم.
- إذا فشل الاختبار: أعد توجيه المستخدمين للرابط القديم.
- احتفظ بقاعدة D1 للتحليل.
- لا تنفذ تحويلاً نهائياً قبل قبول المستخدم.

## قائمة تحقق سريعة

- [ ] `SESSION_SECRET` مضبوط.
- [ ] `database_id` صحيح.
- [ ] schema وseed مطبقان على remote.
- [ ] الأعداد مطابقة: 13 مستخدمًا، 89 رحلة، 42 إذنًا، 43 سند استلام، 29 إعدادًا، 859 تدقيقًا.
- [ ] تسجيل الدخول يعمل.
- [ ] لوحة التحكم تعمل.
- [ ] فحص السلامة سليم.
- [ ] توريد جزئي واستلام جزئي مجربان.
- [ ] طباعة مستند وقائمة تعملان بالشعار وحقوق النشر.
- [ ] الواجهة متجاوبة على الجوال.
- [ ] نسخة احتياطية منزلة.
- [ ] كلمة مرور المدير مغيّرة.
- [ ] الرابط الحي موثق.
