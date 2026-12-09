# منصة رحلات الشاحنات — الإصدار الجديد

إعادة بناء كاملة لتطبيق إدارة رحلات الشاحنات، بدون أي اعتماد على Google Drive أو Google Sheets.

## ما تم اختياره

| الطبقة | التقنية | الدور |
|---|---|---|
| المصدر | GitHub | إدارة الإصدارات والنشر |
| التشغيل | Cloudflare Workers | API وخدمة الواجهة من نفس النطاق |
| البيانات | Cloudflare D1 | قاعدة بيانات SQLite سريعة وقريبة من المستخدمين |
| الواجهة | HTML/CSS/JavaScript ES Modules | بدون خطوة بناء، مناسبة للنشر المباشر |
| البيانات القديمة | JSON → D1 | استيراد كامل من النسخة النظيفة |

> Firebase ليس مطلوباً لتشغيل النسخة الحالية. الواجهة ثابتة ويمكن استضافتها على Cloudflare Pages أو Firebase Hosting، لكن الـAPI وقاعدة البيانات يعملان على Cloudflare. الأفضل الإبقاء على نفس الأصل (same origin) لتجنب مشاكل CORS والكوكيز.

## المجلدات

```text
app-v2/
├─ public/                     # الواجهة الثابتة
│  ├─ index.html               # بوابة الموظفين
│  ├─ admin.html               # لوحة التحكم
│  ├─ print.html               # صفحة الطباعة المستقلة
│  └─ assets/
│     ├─ css/                  # base / app / admin / print
│     └─ js/
│        ├─ app.js             # نقطة التشغيل
│        ├─ print.js           # عرض وطباعة المستندات
│        ├─ core/              # api / auth / router / shell / state / ui / format / print / wa
│        └─ pages/
│           ├─ employee/       # dashboard / trips / orders / receipts / vouchers / reports / statements / profile
│           └─ admin/          # dashboard / users / settings / counters / audit / integrity / backup / whatsapp
├─ src/worker/
│  ├─ index.js                 # Worker entrypoint
│  ├─ router.js
│  ├─ lib/                     # db / auth / http / audit / trips / statements / validate
│  └─ routes/                  # auth / dashboard / refs / trips / orders / receipts / vouchers / reports / customers / wa / admin
├─ db/
│  ├─ schema.sql               # مخطط D1
│  └─ seed.sql                 # يولد من بيانات التصدير (غير مرفوع إلى Git)
├─ scripts/
│  └─ import_clean_db.py       # تحويل JSON القديم إلى seed.sql
├─ data/
│  └─ clean_db.json            # نسخة البيانات المحلية (غير مرفوعة إلى Git)
├─ docs/
└─ wrangler.jsonc
```

## التشغيل المحلي

المتطلبات: Node.js 20+، Python 3.11+.

```powershell
cd "D:\Transport trips\app-v2"
npm install
Copy-Item .dev.vars.example .dev.vars
# ضع قيمة عشوائية طويلة في SESSION_SECRET
npm run db:schema
npm run db:seed
npm run dev
```

يفتح Wrangler الواجهة على `http://127.0.0.1:8787`، والـAPI على نفس النطاق تحت `/api`.

### بيانات الدخول الأولية

- اسم الدخول: `1`
- كلمة المرور: `Transport-2026`

> غيّر كلمة المرور فوراً من صفحة الحساب، ثم غيّر بريد المدير من لوحة التحكم.

## استيراد البيانات القديمة

1. ضع تصدير النظام القديم في `data/clean_db.json`.
2. شغّل:

```powershell
python scripts/import_clean_db.py
```

3. سينتج `db/seed.sql` مع كل الجداول الأساسية: المستخدمون، الرحلات، الأذون، السندات، الحوافز، المصروفات، الإعدادات، التدقيق.

تحققنا محلياً من: `12` مستخدماً، `78` رحلة، `39` إذن توريد، `37` سند استلام، `4` سندات حوافز، `806` سجل تدقيق.

## النشر على Cloudflare

```powershell
npx wrangler login
npx wrangler d1 create transport-db
# انسخ database_id إلى wrangler.jsonc
npx wrangler secret put SESSION_SECRET
npx wrangler d1 execute transport-db --remote --file=db/schema.sql
npx wrangler d1 execute transport-db --remote --file=db/seed.sql
npx wrangler deploy
```

بعد النشر:

1. افتح رابط `workers.dev` أو النطاق المخصص.
2. سجّل الدخول بحساب المدير.
3. غيّر كلمة المرور.
4. راجع الإعدادات والعدادات.
5. نفّذ فحص سلامة البيانات.
6. صدّر نسخة احتياطية أولى من صفحة النسخ الاحتياطي.

## الأمان

- الجلسات مخزنة في D1 كـ hash، والكوكي `HttpOnly` و`SameSite=Lax` و`Secure` على HTTPS.
- كلمات المرور القديمة تعمل عبر SHA-256، ويتم ترقيتها إلى PBKDF2 بعد أول تسجيل دخول.
- `SESSION_SECRET` مطلوب في الإنتاج.
- لا ترفع `data/` أو `db/seed.sql` أو `.dev.vars` إلى GitHub؛ فهي تحتوي بيانات شخصية أو أسراراً.
- كل عمليات الكتابة تمر بفحص أصل الطلب و`X-Requested-With`.
- صلاحيات الأقسام مبنية على جدول `levels` الموجود في البيانات القديمة.

## الوضع الحالي

تم إنجاز الأساس الوظيفي والاختبار المحلي:

- تسجيل الدخول والجلسات وتغيير كلمة المرور.
- لوحة متابعة للشهر الحالي.
- الرحلات: عرض، إضافة، تعديل، اعتماد، إلغاء.
- أذون التوريد: عرض، إنشاء من رحلات معتمدة، إلغاء.
- سندات الاستلام: عرض وإنشاء.
- سندات الحوافز: عرض، إنشاء، صرف.
- التقارير: ملخص فترة وأداء السائقين.
- كشوف العملاء: حركة التوريد والاستلام والرصيد، مع فلترة زمنية.
- الطباعة: صفحة مستقلة لطباعة الرحلة، إذن التوريد، سند الاستلام، سند الحافز، وكشف العميل.
- واتساب: قوالب قابلة للتعديل من لوحة التحكم، معاينة، وفتح محادثة `wa.me` برقم محلي أو دولي.
- إدارة المستخدمين والإعدادات والعدادات.
- سجل التدقيق، فحص السلامة، إعادة بناء العدادات، تصدير نسخة JSON كاملة.

### ما سيأتي في المراحل التالية

- مطابقة أدق لقواعد العمولة والخصومات والأذون في النظام القديم.
- استيراد/إدارة تفاصيل المصروفات من الواجهة.
- إدارة الزيت والعدادات والتعيينات.
- اختبارات آلية موسعة، ثم النشر الفعلي والتحقق من الرابط الحي.

## التوثيق

- `docs/ARCHITECTURE.md` — المعمارية وتدفق الطلبات والصلاحيات.
- `docs/DATA_MODEL.md` — الجداول والعلاقات وقواعد السلامة.
- `docs/MIGRATION_PLAN.md` — خطة الترحيل ومعايير القبول والتراجع.
- `docs/DEPLOYMENT.md` — خطوات Cloudflare والنشر والتحقق.
- `docs/TESTING.md` — سجل الاختبارات المحلية وما تبقى.

## مبدأ الترقية

لا يتم إيقاف النظام القديم قبل:

1. نجاح اختبارات النسخة الجديدة محلياً.
2. نشرها والتحقق من الرابط الحي.
3. مقارنة أرقام الرحلات والأذون والسندات والحوافز.
4. أخذ نسخة احتياطية كاملة من النظام القديم.
5. إبلاغ المستخدمين وبدء فترة متابعة.
