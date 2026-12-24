// Central permission catalog. Every permission/action exposed by the app must
// be listed here so it automatically appears in the levels permission editor.
export const PERMISSION_GROUPS = [
  {
    title: "الرحلات",
    items: [
      ["tripAdd", "إضافة رحلة (ويشمل الإضافة السريعة للأماكن)"],
      ["tripView", "عرض الرحلات"],
      ["tripEdit", "تعديل رحلة"],
      ["tripDelete", "حذف رحلة"],
      ["tripApprove", "اعتماد / إلغاء اعتماد"],
      ["tripDeliver", "تسليم رحلة"],
      ["tripCancel", "إلغاء رحلة"],
      ["tripUncancel", "تراجع عن الإلغاء"],
      ["tripEditLocked", "تعديل رحلة مقفلة"],
      ["tripClose", "إقفال رحلة"],
      ["tripReopen", "إعادة فتح رحلة"],
      ["tripBulk", "العمليات الجماعية"],
      ["commissionEdit", "إضافة / تعديل عمولة المكتب بعد الاعتماد"],
      ["waSend", "إرسال واتساب"],
      ["waEdit", "تعديل رسائل واتساب"],
    ],
  },
  {
    title: "التوريد والاستلام",
    items: [
      ["orderAdd", "إنشاء إذن توريد"],
      ["orderView", "عرض الأذون"],
      ["orderEdit", "تعديل إذن"],
      ["orderEditAccountant", "تعديل محاسب الإذن"],
      ["orderDelete", "إلغاء / حذف إذن"],
      ["receiptReceive", "استلام أذون التوريد (إنشاء سند استلام)"],
      ["receiptView", "عرض سندات الاستلام"],
      ["receiptEdit", "تعديل سند استلام"],
      ["receiptDelete", "حذف سند استلام"],
    ],
  },
  {
    title: "الحوافز والبدل",
    items: [
      ["allowAdd", "إنشاء سند بدل"],
      ["allowView", "عرض البدل"],
      ["allowEdit", "تعديل البدل"],
      ["allowDelete", "حذف البدل"],
      ["allowPay", "صرف البدل"],
      ["voucherAdd", "إضافة سند حافز"],
      ["voucherView", "عرض سندات الحوافز"],
      ["voucherEdit", "تعديل سند حافز"],
      ["voucherDelete", "حذف سند حافز"],
      ["voucherPay", "صرف سند حافز"],
      ["incTypeView", "عرض أنواع الحوافز"],
      ["incTypeEdit", "تعديل أنواع الحوافز"],
      ["incentiveReport", "تقرير الحوافز وفروق الحوافز"],
      ["driverAllowView", "بدلي السائق"],
    ],
  },
  {
    title: "العملاء والتقارير",
    items: [
      ["customerView", "عرض العملاء"],
      ["customerEdit", "تعديل العملاء"],
      ["statementView", "كشوف العملاء"],
      ["openingBalance", "تعديل الرصيد الافتتاحي"],
      ["reportView", "عرض التقارير"],
      ["reportSettings", "إعدادات التقارير"],
      ["auditCenter", "المراجعة الداخلية ومطابقة الحسابات"],
      ["auditNote", "إضافة ملاحظات المراجعة الداخلية"],
      ["auditSettle", "تسجيل قيود تسوية المراجعة"],
      ["alertsView", "عرض التنبيهات"],
      ["overdueView", "متابعة المتأخرات"],
      ["print", "الطباعة"],
    ],
  },
  {
    title: "الرسائل والتنبيهات",
    items: [
      ["messageSend", "إرسال رسائل وتنبيهات"],
    ],
  },
  {
    title: "المصروفات والصيانة",
    items: [
      ["expenseView", "عرض المصروفات"],
      ["expenseAdd", "إضافة مصروف"],
      ["expenseUpdate", "تعديل مصروف"],
      ["expenseDelete", "حذف مصروف"],
      ["expenseEdit", "تعديل مصروفات الرحلات"],
      ["damageView", "عرض التلفيات والخصومات"],
      ["damageAdd", "تسجيل تلفية / ضرر"],
      ["damageApprove", "اعتماد التلفيات وتحديد حصة الشركة والسائق"],
      ["damageAdjust", "تعديل أو إيقاف أقساط خصم السائق"],
      ["oilView", "عرض الصيانة والزيوت"],
      ["oilAdd", "إضافة غيار / عداد"],
      ["oilEdit", "تعديل غيار"],
      ["oilDelete", "حذف غيار"],
    ],
  },
  {
    title: "لوحة التحكم",
    items: [
      ["adminPanel", "الدخول إلى لوحة التحكم"],
      ["adminDashboard", "نظرة عامة والتحليلات"],
      ["adminUsers", "إدارة المستخدمين"],
      ["adminLevels", "إدارة المستويات والصلاحيات"],
      ["adminRefs", "إدارة الجداول المرجعية"],
      ["adminIncentiveRules", "إدارة قواعد الحوافز والفترات"],
      ["adminSettings", "الإعدادات العامة"],
      ["adminCompany", "هوية الشركة"],
      ["adminPrint", "إعدادات الطباعة"],
      ["adminAnnouncements", "شريط الإعلانات"],
      ["adminCounters", "العدادات"],
      ["adminAudit", "سجل التدقيق"],
      ["adminIntegrity", "سلامة البيانات"],
      ["adminBackup", "النسخ الاحتياطي"],
      ["adminWhatsapp", "قوالب واتساب"],
    ],
  },
  {
    title: "الإدارة الكاملة",
    items: [
      ["admin", "صلاحية الإدارة الكاملة (تشمل جميع الصلاحيات العادية عدا صلاحيات المبرمج)"],
      ["docDeleteAny", "حذف أي مستند"],
    ],
  },
  {
    title: "المبرمج",
    programmerOnly: true,
    items: [
      ["programmerPanel", "الدخول إلى منطقة المبرمج"],
      ["dbReset", "تصفير قاعدة البيانات"],
      ["manageProgrammer", "إدارة حساب المبرمج"],
      ["viewProgrammerAudit", "عرض عمليات المبرمج في سجل التدقيق"],
    ],
  },
];

export const PROGRAMMER_ONLY_PERMISSIONS = new Set(
  PERMISSION_GROUPS.filter((group) => group.programmerOnly)
    .flatMap((group) => group.items.map(([key]) => key))
);

// Only assignable permissions are exposed in the levels editor. Programmer-only
// permissions are granted automatically through the programmer wildcard "*"
// and can never be delegated to another level.
export const NON_PROGRAMMER_GROUPS = PERMISSION_GROUPS.filter((group) => !group.programmerOnly);
export const NORMAL_PERMISSIONS = NON_PROGRAMMER_GROUPS.flatMap((group) => group.items.map(([key]) => key));
export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((group) => group.items.map(([key]) => key));
const LABELS = new Map(PERMISSION_GROUPS.flatMap((group) => group.items));

export function permissionLabel(key) {
  return LABELS.get(key) || key;
}
