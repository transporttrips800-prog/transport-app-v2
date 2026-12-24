import { api } from "../../core/api.js";
import { esc, dateTime, number } from "../../core/format.js";
import { hasPerm } from "../../core/state.js";
import { field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

const PRIORITY_LABELS = {
  normal: "عادية",
  important: "مهمة",
  strict: "صارمة — تتطلب ردًا أو إقرارًا",
};

const PRIORITY_SHORT = {
  normal: "عادية",
  important: "مهمة",
  strict: "صارمة",
};

const msgState = {
  tab: "inbox",
  inbox: [],
  sent: [],
  meta: { users: [], groups: [] },
  summary: { unread: 0, strict_pending: 0, total: 0 },
  replyOpen: new Set(),
};

function notifyMessagesChanged() {
  window.dispatchEvent(new Event("messages:refresh"));
}

function actorName(item) {
  return item.created_by_name || "الإدارة";
}

function multiline(text) {
  return esc(String(text || "")).replace(/\n/g, "<br>");
}

function priorityBadge(priority) {
  const p = PRIORITY_LABELS[priority] ? priority : "normal";
  return `<span class="msg-priority ${p}">${esc(PRIORITY_SHORT[p])}${p === "strict" ? " · يتطلب إجراء" : ""}</span>`;
}

function isStrictPending(item) {
  return item.priority === "strict" && !String(item.replied_at || "").trim() && !String(item.ack_at || "").trim();
}

function inboxCardHtml(item) {
  const id = Number(item.id);
  const strictPending = isStrictPending(item);
  const replyOpen = msgState.replyOpen.has(id);
  const link = String(item.link || "").trim();
  const priority = PRIORITY_LABELS[item.priority] ? item.priority : "normal";
  return `<article class="msg-card priority-${priority} ${strictPending ? "is-strict-pending" : ""} ${item.is_unread ? "is-unread" : ""}" data-msg-card="${id}">
    <div class="msg-card-head">
      <div class="msg-card-badges">
        ${priorityBadge(priority)}
        ${strictPending ? `<span class="msg-pending-chip">بانتظار إجراء</span>` : ""}
        ${item.ack_at ? `<span class="msg-done-chip">تم الاطلاع</span>` : ""}
        ${item.replied_at ? `<span class="msg-replied-chip">تم الرد</span>` : ""}
      </div>
      <div class="msg-meta">من ${esc(actorName(item))} · ${esc(dateTime(item.created_at))}</div>
    </div>
    <h4 class="msg-title">${esc(item.title || "رسالة")}</h4>
    <p class="msg-body">${multiline(item.body)}</p>
    ${strictPending ? `<div class="msg-strict-note">
      <strong>هذه رسالة صارمة.</strong>
      <span>اختر «تم الاطلاع» أو «تم التنفيذ»، أو اكتب ردًا. يستمر تنبيه الجرس بالوميض حتى إتمام أحد الإجراءات.</span>
    </div>` : ""}
    ${item.replied_at ? `<div class="msg-action-state replied">
      <span class="state-label">ردّك</span>
      <span class="state-text">${esc(item.reply_text || "")}</span>
      <small>${esc(dateTime(item.replied_at))}</small>
    </div>` : ""}
    ${item.ack_at ? `<div class="msg-action-state acked">
      <span class="state-label">إقرارك</span>
      <span class="state-text">${esc(item.ack_text || "تم الاطلاع")}</span>
      <small>${esc(dateTime(item.ack_at))}</small>
    </div>` : ""}
    <div class="msg-card-actions">
      ${link ? `<a class="btn btn-soft btn-sm" href="${esc(link)}" data-msg-link>فتح الرابط</a>` : ""}
      ${!item.ack_at ? `<button class="btn btn-soft btn-sm" type="button" data-msg-ack="${id}" data-ack-text="تم الاطلاع" data-ack-action="seen">تم الاطلاع</button>` : ""}
      ${!item.replied_at ? `<button class="btn btn-primary btn-sm" type="button" data-msg-ack="${id}" data-ack-text="تم التنفيذ" data-ack-action="done">تم التنفيذ</button>` : ""}
      ${!item.replied_at ? `<button class="btn btn-ghost btn-sm" type="button" data-msg-reply-toggle="${id}" aria-expanded="${replyOpen}">${replyOpen ? "إغلاق الرد" : "كتابة رد"}</button>` : ""}
    </div>
    ${replyOpen && !item.replied_at ? `<form class="msg-reply-form" data-reply-form="${id}">
      <textarea name="text" rows="2" maxlength="1000" required placeholder="اكتب ردك على الرسالة..."></textarea>
      <div class="msg-reply-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-msg-reply-cancel="${id}">إلغاء</button>
        <button class="btn btn-primary btn-sm" type="submit">إرسال الرد</button>
      </div>
    </form>` : ""}
  </article>`;
}

function inboxHtml() {
  if (!msgState.inbox.length) {
    return `<div class="empty-list compact-empty">
      <div class="empty-icon" aria-hidden="true">✉️</div>
      <strong>لا توجد رسائل واردة</strong>
      <p>ستظهر هنا الرسائل الموجهة إليك من الإدارة أو المحاسبين.</p>
    </div>`;
  }
  return `<div class="msg-list">${msgState.inbox.map(inboxCardHtml).join("")}</div>`;
}

function recipientRowHtml(rec) {
  const statusChips = [];
  if (rec.ack_at) statusChips.push(`<span class="badge success">إقرار: ${esc(rec.ack_text || "تم الاطلاع")}</span>`);
  if (rec.replied_at) statusChips.push(`<span class="badge info">تم الرد</span>`);
  if (rec.read_at) statusChips.push(`<span class="badge muted">قرأ الرسالة</span>`);
  if (!rec.read_at && !rec.replied_at && !rec.ack_at) statusChips.push(`<span class="badge warning">لم يُقرأ</span>`);
  return `<div class="msg-recipient-row">
    <div class="msg-recipient-person">
      <strong>${esc(rec.user_name || `مستخدم #${rec.user_id}`)}</strong>
      <small>${esc(rec.user_role || "")}</small>
    </div>
    <div class="msg-recipient-state">
      <div class="pill-row">${statusChips.join("")}</div>
      ${rec.reply_text ? `<p class="msg-recipient-text"><span>الرد:</span> ${esc(rec.reply_text)}</p>` : ""}
      ${rec.ack_at ? `<small class="muted">أقرّ في ${esc(dateTime(rec.ack_at))}</small>` : ""}
      ${rec.replied_at ? `<small class="muted">ردّ في ${esc(dateTime(rec.replied_at))}</small>` : ""}
      ${!rec.read_at && !rec.replied_at && !rec.ack_at ? `<small class="muted">لم يفتح الرسالة بعد</small>` : ""}
    </div>
  </div>`;
}

function sentCardHtml(item) {
  const priority = PRIORITY_LABELS[item.priority] ? item.priority : "normal";
  const recipients = item.recipients || [];
  const pending = item.priority === "strict"
    ? recipients.filter((rec) => !String(rec.replied_at || "").trim() && !String(rec.ack_at || "").trim()).length
    : 0;
  const link = String(item.link || "").trim();
  return `<article class="msg-card sent priority-${priority}">
    <div class="msg-card-head">
      <div class="msg-card-badges">
        ${priorityBadge(priority)}
        ${pending ? `<span class="msg-pending-chip">${number(pending)} بانتظار إجراء</span>` : ""}
      </div>
      <div class="msg-meta">${esc(dateTime(item.created_at))}</div>
    </div>
    <h4 class="msg-title">${esc(item.title || "رسالة")}</h4>
    <p class="msg-body">${multiline(item.body)}</p>
    ${link ? `<div class="msg-link-line"><a href="${esc(link)}">فتح الرابط المرفق</a></div>` : ""}
    <div class="msg-sent-stats">
      <span><b>${number(item.total_recipients || recipients.length)}</b> مستلم</span>
      <span><b>${number(item.read_count || 0)}</b> قرأ</span>
      <span><b>${number(item.replied_count || 0)}</b> ردّ</span>
      <span><b>${number(item.ack_count || 0)}</b> أقرّ</span>
    </div>
    <details class="msg-recipient-details">
      <summary>حالة المستلمين (${number(recipients.length)})</summary>
      <div class="msg-recipient-list">
        ${recipients.length ? recipients.map(recipientRowHtml).join("") : `<div class="muted" style="padding:10px">لا يوجد مستلمون.</div>`}
      </div>
    </details>
  </article>`;
}

function sentHtml() {
  if (!msgState.sent.length) {
    return `<div class="empty-list compact-empty">
      <div class="empty-icon" aria-hidden="true">📤</div>
      <strong>لا توجد رسائل مرسلة</strong>
      <p>اضغط «رسالة جديدة» لإرسال رسالة لمستخدم محدد أو مجموعة سريعة.</p>
    </div>`;
  }
  return `<div class="msg-list">${msgState.sent.map(sentCardHtml).join("")}</div>`;
}

function pageHtml() {
  const canSend = hasPerm("messageSend");
  const unread = msgState.inbox.filter((item) => item.is_unread).length;
  const strictPending = msgState.inbox.filter(isStrictPending).length;
  const totalInbox = msgState.inbox.length;
  return `<div class="messages-page" id="messages-page">
    <div class="list-head page-head messages-head">
      <div class="list-title">
        <h3>الرسائل</h3>
        <p>رسائل موجهة من الإدارة والمحاسبين مع أولويات ومتابعة حالة القراءة والرد والإقرار.</p>
      </div>
      <div class="list-actions">
        ${canSend ? `<button class="btn btn-primary" type="button" id="compose-message">+ رسالة جديدة</button>` : ""}
        <button class="btn btn-ghost" type="button" id="refresh-messages">تحديث</button>
      </div>
    </div>
    <section class="card messages-card">
      <div class="messages-tabs-row">
        <div class="tabs msg-tabs" role="tablist" aria-label="صناديق الرسائل">
          <button class="${msgState.tab === "inbox" ? "active" : ""}" type="button" role="tab" aria-selected="${msgState.tab === "inbox"}" data-msg-tab="inbox">
            الوارد <span class="tab-count">${number(totalInbox)}</span>
            ${unread ? `<span class="tab-unread">${number(unread)}</span>` : ""}
          </button>
          ${canSend ? `<button class="${msgState.tab === "sent" ? "active" : ""}" type="button" role="tab" aria-selected="${msgState.tab === "sent"}" data-msg-tab="sent">
            المرسل <span class="tab-count">${number(msgState.sent.length)}</span>
          </button>` : ""}
        </div>
        ${strictPending ? `<span class="msg-strict-counter">تنبيهات صارمة معلقة: ${number(strictPending)}</span>` : ""}
      </div>
      <div class="msg-tab-body">
        ${msgState.tab === "sent" && canSend ? sentHtml() : inboxHtml()}
      </div>
    </section>
  </div>`;
}

function openComposeModal() {
  if (!hasPerm("messageSend")) {
    toast("لا تملك صلاحية إرسال الرسائل.", "error");
    return;
  }
  const meta = msgState.meta || { users: [], groups: [] };
  const users = meta.users || [];
  const groups = (meta.groups || []).filter((group) => Number(group.count || 0) > 0);
  const body = `<form id="message-compose-form" class="message-compose-form">
    ${field("عنوان الرسالة", `<input name="title" type="text" maxlength="200" required placeholder="مثال: مطلوب تحديث أذون التوريد">`)}
    ${field("نص الرسالة", `<textarea name="body" rows="4" maxlength="2000" required placeholder="اكتب نص الرسالة..."></textarea>`)}
    <div class="field-row-3">
      ${field("الأهمية", `<select name="priority">
        <option value="normal">عادية</option>
        <option value="important">مهمة</option>
        <option value="strict">صارمة (تتطلب ردًا أو إقرارًا)</option>
      </select>`)}
      ${field("رابط داخلي (اختياري)", `<input name="link" type="text" maxlength="500" placeholder="#/trips" autocomplete="off">`)}
    </div>
    <fieldset class="msg-recipient-fieldset">
      <legend>المجموعات السريعة</legend>
      ${groups.length ? `<div class="msg-group-options">
        ${groups.map((group) => `<label class="msg-group-option">
          <input type="checkbox" name="groups" value="${esc(group.key)}">
          <span>${esc(group.label)} <b>${number(group.count)}</b></span>
        </label>`).join("")}
      </div>` : `<p class="help-text" style="margin:0">لا توجد مجموعات سريعة متاحة.</p>`}
    </fieldset>
    <fieldset class="msg-recipient-fieldset">
      <legend>مستلمون محددون <small class="muted" id="msg-selected-users-count"></small></legend>
      <input class="msg-user-filter" id="msg-user-filter" type="search" placeholder="ابحث بالاسم أو الحساب أو الدور..." autocomplete="off">
      ${users.length ? `<div class="msg-user-list" id="msg-user-list">
        ${users.map((user) => `<label class="col-check msg-user-option" data-msg-user-text="${esc(`${user.name || ""} ${user.login || ""} ${user.role || ""}`.toLowerCase())}">
          <input type="checkbox" name="user_ids" value="${esc(user.id)}">
          <span><strong>${esc(user.name || user.login || `مستخدم #${user.id}`)}</strong><small>${esc(user.role || "")}${user.login ? ` · ${esc(user.login)}` : ""}</small></span>
        </label>`).join("")}
      </div>` : `<p class="help-text" style="margin:0">لا يوجد مستخدمون آخرون متاحون.</p>`}
      <small class="muted" id="msg-user-empty" hidden>لا يوجد مستخدمون مطابقون للبحث.</small>
    </fieldset>
    <div class="msg-strict-hint">
      <strong>الرسالة الصارمة:</strong> تظهر للمستلمين مع وميض لطيف للجرس، ولا يتوقف التنبيه إلا بعد كتابة رد أو اختيار «تم الاطلاع» أو «تم التنفيذ». يمكنك متابعة حالة كل مستلم من تبويب «المرسل».
    </div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "رسالة جديدة",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-cancel>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="message-compose-form">إرسال الرسالة</button>`,
  });
  const form = modalBody.querySelector("#message-compose-form");
  const filterInput = modalBody.querySelector("#msg-user-filter");
  const userOptions = [...modalBody.querySelectorAll(".msg-user-option")];
  const emptyUser = modalBody.querySelector("#msg-user-empty");
  const countEl = modalBody.querySelector("#msg-selected-users-count");
  const updateCount = () => {
    const count = form.querySelectorAll('input[name="user_ids"]:checked').length;
    if (countEl) countEl.textContent = count ? `(${count} محدد)` : "";
  };
  filterInput?.addEventListener("input", () => {
    const query = String(filterInput.value || "").trim().toLowerCase();
    let visible = 0;
    userOptions.forEach((option) => {
      const match = !query || String(option.dataset.msgUserText || "").includes(query);
      option.hidden = !match;
      if (match) visible += 1;
    });
    if (emptyUser) emptyUser.hidden = visible > 0 || !userOptions.length;
  });
  form.addEventListener("change", updateCount);
  wrap.querySelector("[data-cancel]")?.addEventListener("click", close);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = formToObject(form);
    const payload = {
      title: String(values.title || "").trim(),
      body: String(values.body || "").trim(),
      priority: values.priority || "normal",
      link: String(values.link || "").trim(),
      user_ids: [...form.querySelectorAll('input[name="user_ids"]:checked')].map((input) => Number(input.value)),
      groups: [...form.querySelectorAll('input[name="groups"]:checked')].map((input) => input.value),
    };
    if (!payload.user_ids.length && !payload.groups.length) {
      toast("اختر مستلمًا محددًا واحدًا على الأقل أو مجموعة سريعة.", "error");
      return;
    }
    if (payload.link && !/^#\/[A-Za-z0-9_\-/?=&.%~]*$/.test(payload.link)) {
      toast("الرابط الداخلي يجب أن يبدأ بـ #/ مثل #/trips.", "error");
      return;
    }
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الإرسال...");
    try {
      await api.post("/api/messages", payload);
      toast("تم إرسال الرسالة إلى المستلمين.", "success");
      close();
      msgState.tab = "sent";
      await loadMessages(false);
      notifyMessagesChanged();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function bindMessagesPage() {
  const root = document.getElementById("messages-page");
  if (!root) return;

  root.addEventListener("click", async (event) => {
    const tabBtn = event.target.closest("[data-msg-tab]");
    if (tabBtn) {
      const target = tabBtn.dataset.msgTab === "sent" && hasPerm("messageSend") ? "sent" : "inbox";
      if (msgState.tab !== target) {
        msgState.tab = target;
        paint();
      }
      return;
    }
    if (event.target.closest("#compose-message")) {
      openComposeModal();
      return;
    }
    const refreshBtn = event.target.closest("#refresh-messages");
    if (refreshBtn) {
      setBusy(refreshBtn, true, "جارٍ التحديث...");
      try {
        await loadMessages(true);
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setBusy(refreshBtn, false);
      }
      return;
    }
    const replyToggle = event.target.closest("[data-msg-reply-toggle]");
    if (replyToggle) {
      const id = Number(replyToggle.dataset.msgReplyToggle);
      if (msgState.replyOpen.has(id)) msgState.replyOpen.delete(id);
      else msgState.replyOpen.add(id);
      paint();
      if (msgState.replyOpen.has(id)) {
        document.querySelector(`[data-reply-form="${id}"] textarea`)?.focus();
      }
      return;
    }
    const replyCancel = event.target.closest("[data-msg-reply-cancel]");
    if (replyCancel) {
      msgState.replyOpen.delete(Number(replyCancel.dataset.msgReplyCancel));
      paint();
      return;
    }
    const ackBtn = event.target.closest("[data-msg-ack]");
    if (ackBtn) {
      const id = Number(ackBtn.dataset.msgAck);
      const ackText = ackBtn.dataset.ackText || "تم الاطلاع";
      const action = ackBtn.dataset.ackAction || (ackText === "تم التنفيذ" ? "done" : "seen");
      setBusy(ackBtn, true, "جارٍ الإقرار...");
      try {
        await api.post(`/api/messages/${id}/ack`, { ack_text: ackText, action });
        toast(`تم تسجيل «${ackText}».`, "success");
        msgState.replyOpen.delete(id);
        await loadMessages(false);
        notifyMessagesChanged();
      } catch (error) {
        toast(error.message, "error");
        setBusy(ackBtn, false);
      }
    }
  });

  root.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-reply-form]");
    if (!form) return;
    event.preventDefault();
    const id = Number(form.dataset.replyForm);
    const text = String(new FormData(form).get("text") || "").trim();
    if (!text) {
      toast("اكتب نص الرد أولًا.", "error");
      return;
    }
    const submit = form.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ إرسال الرد...");
    try {
      await api.post(`/api/messages/${id}/reply`, { text });
      toast("تم إرسال الرد.", "success");
      msgState.replyOpen.delete(id);
      await loadMessages(false);
      notifyMessagesChanged();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function paint() {
  const outlet = document.getElementById("page-outlet");
  if (!outlet) return;
  outlet.innerHTML = pageHtml();
  bindMessagesPage();
}

async function loadMessages(markRead = true) {
  const canSend = hasPerm("messageSend");
  const requests = [
    api.get("/api/messages/summary"),
    api.get("/api/messages?box=inbox"),
  ];
  if (canSend) {
    requests.push(api.get("/api/messages?box=sent"), api.get("/api/messages/meta"));
  }
  const [summary, inbox, sent, meta] = await Promise.all(requests);
  msgState.summary = summary || { unread: 0, strict_pending: 0, total: 0 };
  msgState.inbox = inbox?.items || [];
  msgState.sent = sent?.items || [];
  msgState.meta = meta || { users: [], groups: [] };
  if (msgState.tab === "sent" && !canSend) msgState.tab = "inbox";

  if (markRead) {
    const unread = msgState.inbox.filter((item) => item.is_unread);
    if (unread.length) {
      const now = new Date().toISOString();
      const results = await Promise.all(
        unread.map((item) => api.post(`/api/messages/${item.id}/read`).then(() => true).catch(() => false))
      );
      let changed = false;
      unread.forEach((item, index) => {
        if (!results[index]) return;
        item.is_unread = false;
        item.read_at = item.read_at || now;
        changed = true;
      });
      if (changed) notifyMessagesChanged();
    }
  }
  paint();
}

export async function renderMessages() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  try {
    await loadMessages(true);
  } catch (error) {
    outlet.innerHTML = `<div class="alert error">${esc(error.message || "تعذر تحميل الرسائل.")}</div>`;
  }
}
