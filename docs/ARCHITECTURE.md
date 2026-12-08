# المعمارية — منصة رحلات الشاحنات v2

## الهدف

بناء نظام إدارة رحلات يعمل بسرعة وبدون Google Drive، مع الحفاظ على البيانات الحالية، وفصل واضح بين:

- بوابة الموظف اليومية.
- لوحة تحكم إدارية.
- واجهة API واحدة.
- قاعدة بيانات D1.

## المكوّنات

```text
المتصفح
  ├─ index.html  → بوابة الموظف
  ├─ admin.html  → لوحة التحكم
  └─ assets/js   → وحدات ES Modules بدون build
          │
          ▼  fetch /api
Cloudflare Worker (src/worker/index.js)
  ├─ router.js
  ├─ lib/       → db, auth, http, audit, trips, validate
  └─ routes/    → auth, dashboard, refs, trips, orders,
                   receipts, vouchers, reports, admin
          │
          ▼
Cloudflare D1 (SQLite)
```

### لماذا Worker + D1؟

- الـAPI والواجهة من نفس النطاق: لا CORS ولا إعداد كوكيز معقد.
- D1 قريبة من المستخدمين وتغني عن زمن Google Apps Script/Drive.
- Worker يقدّم الملفات الثابتة ويمنع الحاجة إلى خادم منفصل.
- يمكن ربط GitHub بالنشر التلقائي لاحقاً.

### لماذا بدون build step؟

- ملفات ES Modules تعمل مباشرة في المتصفح.
- نشر أسرع وتصحيح أسهل.
- لا حاجة إلى Node في الإنتاج.
- كل صفحة/مجال في ملف مستقل بدلاً من ملف HTML/Code.gs واحد ضخم.

## تدفق الطلب

1. المتصفح يطلب صفحة HTML من Worker.
2. `app.js` يطلب `/api/auth/me`.
3. عند النجاح يتم تركيب `shell` ثم تشغيل الراوتر الداخلي (`#/...`).
4. كل صفحة تطلب بياناتها من الـAPI.
5. الـAPI يتحقق من الجلسة والصلاحية، ثم يقرأ/يكتب في D1.
6. عمليات الكتابة تسجل في `audit`.

## المصادقة والجلسات

- كلمة المرور القديمة: SHA-256 مع `salt` المخزن في `users`.
- بعد أول دخول ناجح يتم ترقية التجزئة إلى PBKDF2-SHA256.
- الجلسة: توكن عشوائي 32 بايت، يُخزن في D1 كـ hash مع pepper من `SESSION_SECRET`.
- الكوكي: `HttpOnly`، `SameSite=Lax`، و`Secure` عند HTTPS.
- تغيير كلمة المرور ينهي جلسات المستخدم.
- لا يتم إرجاع `password_hash` أو `salt` في أي API عادي.

## الصلاحيات

- الصلاحيات تأتي من `levels.permissions` في البيانات القديمة.
- المدير يملك `*`.
- الصفحات الإدارية تتحقق من `isAdmin()` في الواجهة، والـAPI يتحقق مرة أخرى.
- أزرار الواجهة مثل الاعتماد والإلغاء والصرف تظهر حسب الصلاحية.

## المجالات والملفات

| المجال | الواجهة | الـAPI |
|---|---|---|
| المصادقة | `core/auth.js` | `routes/auth.js` |
| الرحلات | `pages/employee/trips.js` | `routes/trips.js` |
| أذون التوريد | `pages/employee/orders.js` | `routes/orders.js` |
| سندات الاستلام | `pages/employee/receipts.js` | `routes/receipts.js` |
| الحوافز | `pages/employee/vouchers.js` | `routes/vouchers.js` |
| التقارير | `pages/employee/reports.js` | `routes/reports.js` |
| الإدارة | `pages/admin/*` | `routes/admin.js` |

## قواعد الحساب الحالية

- `supply_amount`:
  - عميل خارجي: `amount - expenses`
  - عميل تابع: `0`
- `incentive_base = amount - expenses`
- `incentive_value = incentive_base * rate`
- `supervisor_incentive` و`manager_incentive` حسب `نسبة_المشرف` و`نسبة_المدير`.
- `net = amount - expenses - incentives`
- الرحلات القديمة لا تُعاد حساباتها عند العرض؛ القيم المخزنة هي المصدر.

> هذه القواعد مبسطة ومطابقة لعينات من البيانات القديمة. قواعد العمولة والخصومات المتقدمة تحتاج مرحلة مطابقة إضافية قبل الإغلاق الكامل للنظام القديم.

## الترقيم

- أذون التوريد: `1 + YYMM + تسلسل 3 أرقام`
- سندات الاستلام: `2 + YYMM + تسلسل 3 أرقام`
- سندات الحوافز: `3 + YYMM + تسلسل 3 أرقام`
- العدادات مخزنة في `counters` ويمكن إعادة بنائها من أعلى رقم فعلي.

## الاستضافة

### الخيار الحالي

Cloudflare Worker + Static Assets + D1.

### Firebase

يمكن استخدام Firebase Hosting للواجهة فقط، لكن يجب إبقاء الـAPI على Cloudflare. هذا يضيف CORS وإدارة كوكيز عبر النطاقات، لذلك لا يُنصح به إلا إذا كان هناك سبب قوي.

## حدود المرحلة الحالية

- لا طباعة مستندات متقدمة بعد.
- لا WhatsApp.
- لا كشوف عملاء/أرصدة تفصيلية.
- لا إدارة زيت/عداد/تعيينات.
- لا استيراد تفاصيل مصروفات من الواجهة.
- لا اختبارات آلية شاملة بعد.

هذه الحدود موثقة حتى لا يُعتبر النظام مكافئاً بالكامل للنظام القديم قبل اختبار القبول.
