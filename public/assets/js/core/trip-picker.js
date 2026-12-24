import { api } from "./api.js";
import { date, esc } from "./format.js";

// Instant, server-backed trip picker. Keeps a hidden input with the configured
// name (default trip_id) so existing forms and API payloads stay unchanged.

const PLACEHOLDER = "اكتب رقم الرحلة أو جزءًا من المسار/السائق/الشاحنة...";

function tripSummary(trip) {
  return `#${trip.trip_no} — ${trip.from_place || "—"} ← ${trip.to_place || "—"}`;
}

export function tripPickerHtml({
  name = "trip_id",
  value = "",
  label = "",
  placeholder = PLACEHOLDER,
  limit = 20,
} = {}) {
  const hasValue = value !== "" && value !== null && value !== undefined;
  return `<div class="trip-picker" data-trip-picker data-limit="${Number(limit) || 20}">
    <input type="hidden" name="${esc(name)}" value="${hasValue ? esc(value) : ""}" data-picker-value>
    <div class="trip-picker-selected" data-picker-selected ${hasValue ? "" : "hidden"}>
      <span class="trip-picker-chip-text">${esc(label || (hasValue ? `#${value}` : ""))}</span>
      <button type="button" class="trip-picker-clear" data-picker-clear aria-label="مسح الرحلة المختارة">×</button>
    </div>
    <div class="trip-picker-input-wrap">
      <input type="search" class="trip-picker-input" data-picker-input placeholder="${esc(hasValue ? "ابحث لتغيير الرحلة..." : placeholder)}" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-label="بحث عن رحلة">
    </div>
    <div class="trip-picker-results" data-picker-results hidden role="listbox"></div>
  </div>`;
}

export function initTripPicker(picker, { onChange } = {}) {
  if (!picker) return null;
  const hidden = picker.querySelector("[data-picker-value]");
  const selectedBox = picker.querySelector("[data-picker-selected]");
  const selectedText = picker.querySelector(".trip-picker-chip-text");
  const clearBtn = picker.querySelector("[data-picker-clear]");
  const input = picker.querySelector("[data-picker-input]");
  const resultsBox = picker.querySelector("[data-picker-results]");
  const limit = Number(picker.dataset.limit || 20) || 20;
  let results = [];
  let activeIndex = -1;
  let seq = 0;
  let timer = null;
  let open = false;

  const close = () => {
    open = false;
    resultsBox.hidden = true;
    input.setAttribute("aria-expanded", "false");
    activeIndex = -1;
  };

  const paint = (html) => {
    resultsBox.innerHTML = html;
    resultsBox.hidden = false;
    open = true;
    input.setAttribute("aria-expanded", "true");
  };

  const paintList = () => {
    if (!results.length) {
      paint(`<div class="trip-picker-state">لا توجد رحلات مطابقة.</div>`);
      return;
    }
    paint(results.map((trip, index) => `<button type="button" role="option" class="trip-picker-option ${index === activeIndex ? "active" : ""}" data-picker-index="${index}" aria-selected="${index === activeIndex}">
      <span class="trip-picker-option-main">
        <strong>#${esc(trip.trip_no)}</strong>
        <span>${esc(trip.from_place || "—")} ← ${esc(trip.to_place || "—")}</span>
      </span>
      <small>${date(trip.date)} · ${esc(trip.driver_name || "—")}${trip.truck_plate ? ` · ${esc(trip.truck_plate)}` : ""}${trip.client_type ? ` · ${esc(trip.client_type)}` : ""}</small>
    </button>`).join(""));
  };

  const setSelected = (trip) => {
    if (trip) {
      hidden.value = String(trip.id);
      selectedText.textContent = `${tripSummary(trip)}${trip.date ? ` · ${date(trip.date)}` : ""}`;
      selectedBox.hidden = false;
      input.value = "";
      input.placeholder = "ابحث لتغيير الرحلة...";
    } else {
      hidden.value = "";
      selectedText.textContent = "";
      selectedBox.hidden = true;
      input.placeholder = PLACEHOLDER;
    }
    onChange?.(trip || null);
  };

  const choose = (trip) => {
    if (!trip) return;
    setSelected(trip);
    close();
    input.blur();
  };

  const runSearch = async () => {
    const current = ++seq;
    activeIndex = -1;
    paint(`<div class="trip-picker-state"><span class="spinner"></span> جارٍ البحث...</div>`);
    try {
      const params = new URLSearchParams({ q: input.value.trim(), limit: String(limit) });
      const data = await api.get(`/api/trips/lookup?${params.toString()}`);
      if (current !== seq) return;
      results = data.items || [];
      paintList();
    } catch (error) {
      if (current !== seq) return;
      results = [];
      paint(`<div class="trip-picker-state error">${esc(error.message || "تعذر البحث عن الرحلات.")}</div>`);
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(runSearch, 240);
  };

  input.addEventListener("focus", () => {
    if (!open) runSearch();
  });

  input.addEventListener("input", schedule);

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        runSearch();
        return;
      }
      if (results.length) {
        activeIndex = Math.min(activeIndex + 1, results.length - 1);
        paintList();
        resultsBox.querySelector(".trip-picker-option.active")?.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length) {
        activeIndex = Math.max(activeIndex - 1, 0);
        paintList();
        resultsBox.querySelector(".trip-picker-option.active")?.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (event.key === "Enter") {
      if (open && activeIndex >= 0 && results[activeIndex]) {
        event.preventDefault();
        choose(results[activeIndex]);
      }
      return;
    }
    if (event.key === "Escape") {
      close();
    }
  });

  // Keep focus in the input while clicking a result so the click completes.
  resultsBox.addEventListener("mousedown", (event) => event.preventDefault());
  resultsBox.addEventListener("click", (event) => {
    const option = event.target.closest("[data-picker-index]");
    if (!option) return;
    choose(results[Number(option.dataset.pickerIndex)]);
  });

  clearBtn.addEventListener("click", () => {
    seq += 1;
    results = [];
    setSelected(null);
    input.focus();
    runSearch();
  });

  input.addEventListener("blur", () => {
    setTimeout(() => {
      if (!picker.contains(document.activeElement)) close();
    }, 120);
  });

  const onDocDown = (event) => {
    if (!picker.isConnected) {
      document.removeEventListener("pointerdown", onDocDown);
      return;
    }
    if (!picker.contains(event.target)) close();
  };
  document.addEventListener("pointerdown", onDocDown);

  return {
    getValue: () => hidden.value,
    setTrip: setSelected,
    close,
    destroy: () => {
      document.removeEventListener("pointerdown", onDocDown);
      clearTimeout(timer);
    },
  };
}
