# دليل النشر الإنتاجي — 2026-12-21

هذا هو الدليل المعتمد لنشر تطبيق النقل على Cloudflare Workers + D1 بعد تسوية البيانات وإعادة بنائها.
يحل هذا الدليل محل `docs\DEPLOYMENT.md` عند أي تعارض.

## 0. الحالة الحالية (مهم)
- تم محليًا: تسوية البيانات، بناء قاعدة نظيفة، تبديل قاعدة live المحلية، اختبار API والواجهة، وتوليد ملفات seed الإنتاجية واختبارها على قاعدة جديدة.
- **لم يتم النشر الإنتاجي** ولم تُنشأ قاعدة D1 على Cloudflare.
- العائق الوحيد: `wrangler.jsonc` ما زال يحتوي على:
  ```jsonc
  "database_id": "REPLACE_WITH_D1_DATABASE_ID"
  ```
  ولا توجد جلسة تسجيل دخول Cloudflare جاهزة. الخطوات أدناه ينفذها صاحب الحساب.

## 1. المتطلبات
- حساب Cloudflare (يفضل حساب الشركة).
- Node.js 20 أو أحدث (تم الاختبار على Node 22.14.0).
- Wrangler 4 (مثبت في `node_modules` عبر `npm install`).
- صلاحية إنشاء Workers وD1.
- على جهاز التنفيذ الحالي قد لا يكون `node` على PATH. يمكن استخدام Node المحمول مؤقتًا:
  ```powershell
  $nodeDir = "C:\Users\FARID-PC\AppData\Local\Temp\opencode\node-v22.14.0"
  $env:Path = "$nodeDir;$env:Path"
  node --version
  npx wrangler --version
  ```
  على المدى الطويل ثبّت Node.js 20+ من الموقع الرسمي.

## 2. الملفات الحرجة (لا ترفعها إلى Git)
- النسخ الاحتياطية: `backups\20261221\live_before_rebuild.sqlite` و`backups\20261221\transport_reconciled.sqlite`.
- seed الإنتاج: `db\production\seed_reference.sql` و`db\production\seed_operations.sql` و`db\production\seed_all.sql`.
  تحتوي بيانات شخصية وتجزئات كلمات مرور؛ لذلك أُضيفت إلى `.gitignore`.
- `.dev.vars` يحتوي سر التطوير المحلي؛ لا يُرفع إلى Git.
- `docs\reconciliation_20261221.xlsx` و`.csv` و`docs\verification\` تحتوي بيانات/سجلات تشغيل؛ أُضيفت إلى `.gitignore`.
- `docs\EXECUTION_NOTES_20261220.md` يوثق كل قرارات البيانات والفروقات.

## 3. فحص المصدر قبل النشر
```powershell
cd "D:\Transport trips\app-v2"
npm install
npm run check
```
المتوقع: `failures=0`. (تم التحقق: 75 ملفًا، 0 أخطاء.)
إذا لم يعمل `npm` في بيئة Node المحمولة المؤقتة، يمكن تشغيل الفحص مباشرة:
```powershell
node scripts\check-js.mjs
```

## 4. تسجيل الدخول وإنشاء D1
```powershell
npx wrangler login
npx wrangler whoami
npx wrangler d1 create transport-db
```
انسخ قيمة `database_id` من ناتج الأمر وعدّل `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "transport-db",
    "database_id": "ضع-معرف-قاعدة-D1-هنا"
  }
]
```

تحقق:
```powershell
npx wrangler d1 list
```
يجب أن يظهر اسم `transport-db` بالمعرف الجديد. اسم العامل (Worker) في `wrangler.jsonc` هو `transport-app-v2`.

> إن كانت هناك قاعدة D1 إنتاجية سابقة بنفس الاسم وتريد الاحتفاظ ببياناتها، صدّرها أولًا:
> ```powershell
> New-Item -ItemType Directory -Force -Path "backups\20261221" | Out-Null
> npx wrangler d1 export transport-db --remote --output=backups\20261221\remote_before_seed.sql
> ```
> لا تستخدم بيانات الإنتاج الحالية إن كانت قديمة قبل التسوية إلا بعد أخذ نسخة احتياطية.

## 5. تطبيق المخطط والبيانات
الطريقة الموصى بها لقاعدة جديدة (ملف واحد):
```powershell
npx wrangler d1 execute transport-db --remote --file=db/schema.sql
npx wrangler d1 execute transport-db --remote --file=db/production/seed_all.sql
```

أو باستخدام سكربتات `package.json`:
```powershell
npm run db:schema:remote
npm run db:seed:remote
```

الطريقة المنفصلة (لازم بالترتيب: المرجعية ثم التشغيلية):
```powershell
npx wrangler d1 execute transport-db --remote --file=db/schema.sql
npx wrangler d1 execute transport-db --remote --file=db/production/seed_reference.sql
npx wrangler d1 execute transport-db --remote --file=db/production/seed_operations.sql
```

تحذيرات:
- **لا تستخدم `db\seed.sql` القديم** ولا أوامر تعتمد عليه؛ تم تحديث سكربتات `db:seed` و`db:seed:remote` في `package.json` لتشير إلى `db\production\seed_all.sql`.
- `seed_reference.sql` يحذف كل الجداول ثم يعيد الجداول المرجعية فقط؛ لا تشغّله بعد `seed_operations.sql` وإلا ستفقد بيانات الرحلات.
- `seed_all.sql` يحذف كل البيانات ثم يعيد إدخالها (بما فيها المستخدمون والتدقيق)؛ استخدمه على قاعدة جديدة أو عند إعادة تهيئة كاملة.
- الملفات لا تحتوي أوامر `BEGIN/COMMIT` لضمان توافق التنفيذ مع D1 عن بُعد. في حال فشل تنفيذ جزئي، أعد تشغيل seed من بدايته (سيبدأ بالحذف ثم الإدخال).

## 6. التحقق من البيانات على D1 قبل النشر
قبل أي تسجيل دخول (حتى تبقى الجلسات = 0 والتدقيق = 859):
```powershell
npx wrangler d1 execute transport-db --remote --command "SELECT (SELECT COUNT(*) FROM trips) AS trips, (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM receipts) AS receipts, (SELECT COUNT(*) FROM vouchers) AS vouchers, (SELECT COUNT(*) FROM expenses) AS expenses, (SELECT COUNT(*) FROM oil) AS oil, (SELECT COUNT(*) FROM approval_log) AS approval_log, (SELECT COUNT(*) FROM counters) AS counters, (SELECT COUNT(*) FROM sessions) AS sessions, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM audit) AS audit;"
```
المتوقع: `89, 42, 43, 4, 5, 4, 82, 7, 0, 13, 859`.

```powershell
npx wrangler d1 execute transport-db --remote --command "SELECT substr(date,1,7) AS month, COUNT(*) AS trips, SUM(amount) AS amount, SUM(expenses) AS expenses, SUM(incentive_value) AS incentives, SUM(net_amount) AS net FROM trips GROUP BY 1 ORDER BY 1;"
```
المتوقع:
- `2026-10`: 35 رحلة، 111050، 1600، 7405، 102045.
- `2026-11`: 32 رحلة، 88000، 650، 6010، 81340.
- `2026-12`: 22 رحلة، 54800، 100، 4200، 50500.

```powershell
npx wrangler d1 execute transport-db --remote --command "PRAGMA foreign_key_check;"
```
المتوقع: لا نتائج (0 مخالفات).

## 7. النشر وإعداد السر
```powershell
npx wrangler deploy
```
سيسجّل Wrangler رابطًا مثل:
```text
https://transport-app-v2.<your-subdomain>.workers.dev
```
لا تشارك الرابط بعد؛ أكمل الخطوات التالية أولًا.

أنشئ سرًا عشوائيًا طويلًا (48 بايت مثلًا):
```powershell
$bytes = New-Object byte[] 48
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes)
```
انسخ الناتج ثم:
```powershell
npx wrangler secret put SESSION_SECRET
```
الصق السر عند الطلب. إذا رفض الأمر بسبب عدم وجود Worker (نادر بعد النشر)، نفّذه بعد النشر ثم أعد `npx wrangler deploy`.

تحقق من وجود السر:
```powershell
npx wrangler secret list
```
يجب أن يظهر `SESSION_SECRET`. يمكن أيضًا ضبطه من لوحة Cloudflare:
Workers & Pages → `transport-app-v2` → Settings → Variables and Secrets → Add → Secret.

## 8. التحقق بعد النشر
1. افتح `https://<رابط-العامل>/` — بوابة الموظفين.
2. افتح `https://<رابط-العامل>/admin` — لوحة التحكم.
3. سجّل الدخول بالحساب الإداري المؤقت:
   - المستخدم: `1`
   - كلمة المرور: `Transport-2026`
   ثم بحساب المبرمج `farid` (كلمة المرور المؤقتة الموثقة لديك). **غيّر كلمتي المرور فورًا**، وراجع بقية المستخدمين (13 مستخدمًا) لتغيير أي كلمات مرور افتراضية/مؤقتة.
4. تحقق من الصفحات:
   - لوحة التحكم تعمل.
   - `/api/admin/integrity` يعيد `{"ok":true,"issues":[]}` (أو `issues` فارغة).
   - `/api/trips` يعيد `total: 89`.
   - `/api/reports/summary` للفترة 2026-10-01 إلى 2026-12-31 يعيد: 89 رحلة، مبلغ 253850، مصروفات 2350، حوافز 17615، صافي 233885.
   - `/api/vouchers` يعيد 4 سندات، `/api/orders` 42، `/api/receipts` 43، `/api/expenses` 5، `/api/oil` 4.
   - راجع رحلة 14 (صافي 2520)، 32 (صافي 4680 وتوريد 5200)، 33 (مورد جزئيًا 7000 وسند 22611004)، 75 (1000 جدة→المدينة)، 77 و78 (حافز يدوي 275).
5. اختبر الواجهة:
   - قائمة الحساب: المظهر، بوابة الإدارة، تسجيل الخروج.
   - البحث: Ctrl+K و`/` والأسهم وEnter وEsc، ونتائج الصفحات فقط.
   - الجوال: فتح/إغلاق القائمة الجانبية، طي الأقسام.
   - الطباعة: مستند فردي وقائمة طويلة (بالشعار والاتجاه).
6. اختبر دورة عمل بسيطة:
   - إنشاء رحلة تجريبية ثم إلغاؤها (لا تترك بيانات تجريبية).
   - توريد جزئي: إذن بمبلغ أقل من المتبقي، استلام جزئي، ثم ملاحظة تحديث الحالة.
   - إنشاء سند حافز ثم صرفه (إن كان مسموحًا).
7. بعد انتهاء الاختبارات سجّل الخروج لإبطال الجلسات التجريبية. لاحظ أن تسجيل الدخول يضيف صفوفًا إلى `audit` (وهذا طبيعي في الإنتاج).

## 9. النسخ الاحتياطي بعد النشر
```powershell
npx wrangler d1 export transport-db --remote --output=backups\20261221\remote_after_seed.sql
```
احتفظ بنسخة دورية من D1 (مثلًا أسبوعيًا) ومن `wrangler.jsonc`.

## 10. التراجع (Rollback)
### محليًا
- قاعدة live المحلية الحالية نظيفة ومطابقة لـ `backups\20261221\transport_reconciled.sqlite`.
- للرجوع إلى ما قبل التسوية (78 رحلة):
  ```powershell
  # أوقف خادم التطوير أولًا (Ctrl+C أو إنهاء عملية wrangler)
  $live = ".wrangler\state\v3\d1\miniflare-D1DatabaseObject\c6c9fe2e839a026d2bc28c3710008b8d91b43bb2bed7c7b18fa3ea4062dfb1a0.sqlite"
  Copy-Item "backups\20261221\live_before_rebuild.sqlite" $live -Force
  Remove-Item "$live-wal","$live-shm" -Force -ErrorAction SilentlyContinue
  npm run dev
  ```
- للرجوع إلى القاعدة المسوّاة النظيفة استخدم `transport_reconciled.sqlite` بدل `live_before_rebuild.sqlite`.

### إنتاجيًا
- لا تحذف النشر القديم قبل قبول المستخدم للنتائج.
- إذا فشل النشر الجديد: استخدم Cloudflare Dashboard → Workers & Pages → `transport-app-v2` → Deployments → Rollback، أو:
  ```powershell
  npx wrangler rollback
  ```
- إذا كانت البيانات سبب المشكلة: أوقف الحركة، صدّر D1 الحالية للتحليل، ثم أعد تطبيق `schema.sql` + `seed_all.sql` (أو استعد النسخة التي أخذتها قبل التطبيق) بعد التأكد.
- لا تستورد ملف تصدير فوق قاعدة فيها بيانات دون خطة؛ الأفضل اختبار الاستعادة على D1 جديدة أولًا.

## 11. تحذيرات وملاحظات بيانات يجب معرفتها
1. **الرحلات 73 و74 و75 و80** (القديمة 76، Excel فقط 4 ديسمبر، القديمة 77، Excel فقط 6 ديسمبر): حالتها «تم التوريد» حسب Excel لكن بلا أذونات/سندات استلام. ستظهر بلا سندات في التقارير. قرار إنشاء الوثائق أو تعديل الحالة متروك للمستخدم.
2. **رحلتا 77 و78** (القديمتان 79 و80): التوريد مكتمل حسب وثائق البرنامج (أذن 12612006 وسند 22612010) بينما Excel يسجل 0/جزئي. اعتمدنا وثائق البرنامج مع تسجيل الفرق.
3. **رحلات الشركة النهائية 6، 7، 27، 38، 53، 65**: الصافي = المبلغ (وليس 0 كما في Excel). هذا يرفع صافي التقرير عن صافي Excel بمقدار 10,700 (أكتوبر 3,400 + نوفمبر 7,300).
4. **سجل الاعتماد**: 82 صفًا بمعرفات أصلية وفجوات عند 21 و53، وبلا صفوف للرحلتين المضافتين من Excel.
5. **سجل التدقيق**: 859 صفًا تاريخية محفوظة كما هي، وقد تحتوي أرقام وثائق قديمة (`DO-000x` وغيرها). لا تعِد ترقيمها.
6. **سند الاستلام 22610001** (قديم 22610002) بتاريخ 15 أكتوبر مرتبط بطلب 12611001 بتاريخ 1 نوفمبر ورحلتي 24/25 (20 و21 أكتوبر) — ربط قديم أُبقي كما هو.
7. **أسماء الأماكن**: كتابة البرنامج محفوظة (جده/جدة، المدينه/المدينة، حايل/حائل، جبيل/الجبيل، الدام). فرق «الدام» مقابل «الدلم» في الرحلة 70 مسجل. توحيد القاموس يحتاج موافقة لأنه جدول مرجعي.
8. **الرحلة 34**: مورد جزئيًا (سند 4,000 من 7,000).
9. **الرحلة 66** (قديمة 69): توريد غير مكتمل مع وجود حافز 290 في سند الحافز 32612003.
10. **المصروفات/الزيوت**: 5 مصروفات و4 زيوت أُعيد ترقيمها حسب التاريخ.
11. **كلمات المرور**: غيّر كلمات المرور الافتراضية فورًا، ولا تشارك `.dev.vars` أو ملفات seed أو النسخ الاحتياطية.
12. **ملفات seed** تحتوي تجزئات كلمات مرور المستخدمين؛ تعامل معها كبيانات سرية.

## 12. قائمة تحقق نهائية
- [ ] `wrangler.jsonc` يحتوي `database_id` الصحيح (ليس `REPLACE_WITH_D1_DATABASE_ID`).
- [ ] `SESSION_SECRET` مضبوط كسر في Cloudflare.
- [ ] `db/schema.sql` مطبق على D1 البعيدة.
- [ ] `db/production/seed_all.sql` (أو reference ثم operations) مطبق بنجاح.
- [ ] الأعداد: 89 رحلة، 42 إذنًا، 43 سند استلام، 4 سندات حوافز، 5 مصروفات، 4 زيوت، 82 اعتمادًا، 13 مستخدمًا، 859 تدقيقًا، 0 جلسات قبل الدخول.
- [ ] `PRAGMA foreign_key_check` = 0، و`/api/admin/integrity` = 0 مشاكل.
- [ ] تم النشر وظهور الرابط.
- [ ] تم تغيير كلمة مرور المدير والمبرمج وبقية الحسابات المؤقتة.
- [ ] تم اختبار البحث/المظهر/الجوال/الطباعة/التوريد الجزئي.
- [ ] تم أخذ نسخة احتياطية `remote_after_seed.sql`.
- [ ] تم تسجيل الخروج من جلسات الاختبار.
- [ ] تم توثيق الرابط الحي ونتيجة الاختبار.

## 13. معلومات اتصال/مراجع سريعة
- دليل البيانات والقرارات: `docs\EXECUTION_NOTES_20261220.md`.
- ملف التسوية: `docs\reconciliation_20261221.xlsx`.
- سجلات الفحص: `docs\verification\`.
- النسخ الاحتياطية المحلية: `backups\20261221\`.
- مخطط قاعدة البيانات: `db\schema.sql`.
- seed الإنتاج: `db\production\seed_all.sql`.
