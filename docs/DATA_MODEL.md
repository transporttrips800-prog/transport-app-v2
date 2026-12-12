# نموذج البيانات — D1

## الجداول الأساسية

### users

| العمود | النوع | ملاحظات |
|---|---|---|
| id | INTEGER PK | معرف المستخدم |
| login | TEXT UNIQUE | اسم الدخول |
| name | TEXT | الاسم |
| email | TEXT | اختياري |
| phone | TEXT | اختياري |
| role | TEXT | المدير/محاسب/مشرف/سائق/... |
| manager_id | INTEGER | مدير مباشر |
| driver_id | INTEGER | ربط بسائق عند الحاجة |
| status | TEXT | نشط/موقوف |
| default_rate | REAL | نسبة افتراضية |
| password_hash | TEXT | SHA-256 أو PBKDF2 |
| salt | TEXT | ملح التجزئة |
| password_algo | TEXT | `sha256` أو `pbkdf2` |
| notes | TEXT | ملاحظات |
| created_at / updated_at | TEXT | توقيت |

### sessions

| العمود | النوع | ملاحظات |
|---|---|---|
| id | TEXT PK | معرف جلسة |
| user_id | INTEGER FK | المستخدم |
| token_hash | TEXT UNIQUE | hash التوكن + pepper |
| created_at / expires_at | TEXT | صلاحية |
| ip / user_agent | TEXT | تتبع |

### levels

| العمود | النوع | ملاحظات |
|---|---|---|
| name | TEXT PK | اسم المستوى |
| permissions | TEXT | قائمة صلاحيات مفصولة بفواصل |
| description | TEXT | وصف |

### drivers / trucks / customers

- `drivers`: الاسم، الجوال، المشرف، ملاحظات.
- `trucks`: اللوحة، النوع، الحالة، ملاحظات.
- `customers`: الاسم، الجذر، نوع الحساب، ملاحظات.
- `customer_roots`: التصنيف الأعلى للعميل.

### trips

الجدول المحوري. أهم الأعمدة:

- `id`, `trip_no`, `date`, `year`
- `driver_id`, `truck_id`, `customer_id`
- `from_place`, `to_place`, `client_type`
- `amount`, `expenses`, `supply_amount`, `net_amount`
- `incentive_type`, `incentive_rate`, `incentive_value`
- `supervisor_incentive`, `manager_incentive`
- `trip_status`, `approval_status`, `supply_status`, `incentive_status`, `close_status`
- `order_no`, `receipt_no`, `voucher_no`
- `approved_by`, `approval_date`, `canceled_by`, `cancel_reason`, `cancel_date`
- `fixed_rate`, `fixed_manager_rate`, `fixed_supervisor_rate`, `fixed_client_type`
- `created_by`, `created_at`, `updated_at`, `notes`

### expenses

| العمود | النوع |
|---|---|
| id | INTEGER PK |
| trip_id | INTEGER FK |
| category | TEXT |
| amount | REAL |
| payment_method | TEXT |
| affects_incentive | INTEGER 0/1 |
| deduct_from_customer | INTEGER 0/1 |
| borne_by | TEXT |
| scope | TEXT |
| truck_id / driver_id | INTEGER |
| date / reference | TEXT |
| notes | TEXT |
| created_by / created_at | TEXT |

### orders

| العمود | النوع |
|---|---|
| order_no | TEXT PK |
| date | TEXT |
| accountant | TEXT |
| total | REAL |
| discount | REAL |
| status | TEXT |
| trip_count | INTEGER |
| notes | TEXT |
| created_by / created_at / updated_at | TEXT |

### order_trips

| العمود | النوع |
|---|---|
| order_no | TEXT FK |
| trip_id | INTEGER FK |
| supplied_amount | REAL |
| discount | REAL |

المفتاح المركب: `(order_no, trip_id)`.

`supplied_amount` هو المبلغ المخصص للرحلة داخل الإذن. قد يكون كلياً
(يساوي المتبقي من `trips.supply_amount`) أو جزئياً. يمكن أن ترتبط الرحلة
بأكثر من إذن على مراحل، لذلك لا يُعتمد على `trips.order_no` وحده؛
التفاصيل تُقرأ من `order_trips`.

### receipts

| العمود | النوع |
|---|---|
| receipt_no | TEXT PK |
| date | TEXT |
| order_no | TEXT |
| amount | REAL |
| office_fee | REAL |
| payment_method | TEXT |
| recipient | TEXT |
| notes | TEXT |
| created_by / created_at / updated_at | TEXT |

### receipt_trips

| العمود | النوع |
|---|---|
| receipt_no | TEXT FK |
| trip_id | INTEGER FK |
| received_amount | REAL |

المفتاح المركب: `(receipt_no, trip_id)`. لا يخزّن `order_no`؛ ربط الاستلام
بالإذن يتم عبر `receipts.order_no`. يمكن أن يستلم الإذن على أكثر من سند،
ويُحسب المتبقي لكل رحلة داخل الإذن من مجموع `received_amount`.

### vouchers

| العمود | النوع |
|---|---|
| voucher_no | TEXT PK |
| date | TEXT |
| driver_id | INTEGER |
| accountant | TEXT |
| requested_by | TEXT |
| total | REAL |
| trip_count | INTEGER |
| status | TEXT |
| paid_at / paid_by / payment_no | TEXT |
| notes | TEXT |
| created_at / updated_at | TEXT |

### voucher_trips

| العمود | النوع |
|---|---|
| voucher_no | TEXT FK |
| trip_id | INTEGER FK |
| incentive_amount | REAL |

### counters

| العمود | النوع |
|---|---|
| key | TEXT PK |
| type | INTEGER |
| period | INTEGER |
| last_seq | INTEGER |

`type`: 1 إذن، 2 استلام، 3 حافز، 4 صرف.

### settings

| العمود | النوع |
|---|---|
| key | TEXT PK |
| value | TEXT |
| notes | TEXT |

من المفاتيح المستخدمة في الواجهة الجديدة:

- `اسم_الشركة`, `اسم_الشركة_EN`, `شعار_الشركة`, `حقوق_النشر`
- `هاتف_الشركة`, `عنوان_الشركة`, `البريد_الإلكتروني`, `الموقع_الإلكتروني`
- `اعلان_نص`, `اعلان_مفعل`, `اعلان_سرعة`, `اعلان_لون`
- `إعدادات_الطباعة` و`إعدادات_التقارير` (JSON)
- `العملة`, `نسبة_المدير`, `نسبة_المشرف`, حدود التنبيهات

### audit

| العمود | النوع |
|---|---|
| id | INTEGER PK |
| user | TEXT |
| type | TEXT |
| operation | TEXT |
| ref | TEXT |
| details | TEXT |
| created_at | TEXT |

## العلاقات

```text
users ──< sessions
users ──< audit
drivers ──< trips
trucks ──< trips
customers ──< trips
trips ──< expenses
orders ──< order_trips >── trips
receipts ──< receipt_trips >── trips
vouchers ──< voucher_trips >── trips
```

## الحالات

- اعتماد الرحلة: `بانتظار الاعتماد` / `معتمد` / `ملغي`
- التوريد: `لم يتم التوريد` / `بانتظار الاستلام` / `استلام جزئي` / `تم التوريد`
- الحافز: `لم تصرف` / `في انتظار الصرف` / `تم الصرف`
- الرحلة: `جديدة` / `تم التوصيل` / `ملغاة`
- الإذن: `بانتظار الاستلام` / `استلام جزئي` / `مكتمل` / `ملغي`
- الحافز: `بانتظار الصرف` / `تم الصرف`

## قواعد السلامة

- لا رحلة بدون سائق وشاحنة وتاريخ ومبلغ.
- لا إذن بدون رحلة واحدة على الأقل.
- لا سند استلام بدون إذن.
- لا سند حافز بدون سائق ورحلة واحدة على الأقل.
- لا صرف مرتين لنفس السند.
- الرحلات الملغاة لا تدخل في الأذون/الحوافز.
- مبلغ `supplied_amount` لا يتجاوز المتبقي من `trips.supply_amount` ناقص ما تم توريده فعلاً.
- لا يُنشأ إذن جديد لرحلة لديها إذن مفتوح (`بانتظار الاستلام` أو `استلام جزئي`).
- مجموع `received_amount` لا يتجاوز `supplied_amount` للرحلة داخل الإذن.
- الإذن يُغلق تلقائياً عند استلام كامل المبالغ المخصصة، وتُفتح إمكانية إذن جديد للمتبقي.
- إعادة بناء العدادات لا تحذف بيانات.

## استيراد البيانات القديمة

`scripts/import_clean_db.py` يقرأ `data/clean_db.json` ويحوّل أسماء الأعمدة العربية إلى أعمدة D1. القيم النصية تُنظف، والقيم الفارغة تتحول إلى `NULL` أو `0` حسب النوع. يتم توليد `db/seed.sql` ثم تطبيقه على D1.
