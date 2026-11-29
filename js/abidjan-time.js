"use strict";

// Gestion automatique de la date, de l'heure et du fuseau horaire (Côte d'Ivoire)
const AbidjanTime = (() => {
  const COUNTRY = "Côte d'Ivoire";
  const TIME_ZONE = "Africa/Abidjan";
  const LOCALE = "fr-CI";
  const DATE_FORMAT = "JJ-MM-AAAA";
  const TIME_FORMAT = "HH:mm";
  const CURRENCY_CODE = "XOF";
  const CURRENCY_LABEL = "FCFA";

  let serverOffsetMs = 0;
  let lastSyncedAt = 0;
  let clockTimer = null;
  let syncTimer = null;
  let clockSelector = "#abidjan-clock";

  const datePartsFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });

  const timePartsFormatter = new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });

  const weekdayFormatter = new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    weekday: "long"
  });

  function now() {
    return new Date(Date.now() + serverOffsetMs);
  }

  function nowIso() {
    return now().toISOString();
  }

  function partsMap(formatter, date) {
    return Object.fromEntries(
      formatter.formatToParts(date).map(part => [part.type, part.value])
    );
  }

  function toDateString(date = now()) {
    const valid = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(valid.getTime())) return "";
    const parts = partsMap(datePartsFormatter, valid);
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function todayDate() {
    return toDateString(now());
  }

  function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function formatDate(value) {
    if (!value) return "Date non renseignée";
    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const [year, month, day] = text.split("-");
      return `${day}-${month}-${year}`;
    }
    if (/^\d{2}-\d{2}-\d{4}$/.test(text)) {
      return text;
    }
    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) return text;
    const parts = partsMap(datePartsFormatter, parsed);
    return `${parts.day}-${parts.month}-${parts.year}`;
  }

  function formatTime(value) {
    const date = value ? new Date(value) : now();
    if (Number.isNaN(date.getTime())) return "";
    const parts = partsMap(timePartsFormatter, date);
    const hour = parts.hour === "24" ? "00" : parts.hour;
    return `${hour}:${parts.minute}`;
  }

  function formatDateTime(value) {
    if (!value) return "Date non renseignée";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);
    return `${formatDate(parsed.toISOString())} ${formatTime(parsed)}`;
  }

  function formatHeaderClock(date = now()) {
    const weekday = weekdayFormatter.format(date);
    const capWeekday = weekday ? weekday.charAt(0).toUpperCase() + weekday.slice(1) : "";
    return `${capWeekday} ${formatDate(date)} · ${formatTime(date)}`;
  }

  function getDayOfWeek(dateValue) {
    if (!isValidDate(dateValue)) {
      const parsed = new Date(dateValue);
      if (Number.isNaN(parsed.getTime())) return -1;
      return parsed.getUTCDay();
    }
    return new Date(`${dateValue}T12:00:00Z`).getUTCDay();
  }

  function addCalendarDays(dateText, days) {
    const [year, month, day] = dateText.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  }

  function formatMoney(amount, withCurrency = true) {
    const value = Math.round(Number(amount || 0));
    const formatted = value.toLocaleString(LOCALE);
    return withCurrency ? `${formatted} ${CURRENCY_LABEL}` : formatted;
  }

  function updateClockDom() {
    if (typeof document === "undefined") return;
    const el = document.querySelector(clockSelector);
    if (el) {
      el.textContent = formatHeaderClock();
    }
  }

  function syncFromTimestamp(serverEpochMs, rttMs = 0) {
    const numeric = Number(serverEpochMs);
    if (!Number.isFinite(numeric)) return;
    const clientMidpoint = Date.now() - Math.max(0, Number(rttMs || 0)) / 2;
    serverOffsetMs = numeric - clientMidpoint;
    lastSyncedAt = Date.now();
    updateClockDom();
  }

  function syncFromResponseHeader(response) {
    try {
      const dateHeader = response?.headers?.get?.("date");
      if (!dateHeader) return;
      const parsed = Date.parse(dateHeader);
      if (Number.isFinite(parsed)) {
        syncFromTimestamp(parsed, 0);
      }
    } catch {
      // Ignorer silencieusement si l'en-tête n'est pas lisible.
    }
  }

  async function syncServerTime() {
    if (typeof fetch !== "function") return false;
    try {
      const t0 = Date.now();
      const response = await fetch("/api/time", { cache: "no-store" });
      const t1 = Date.now();
      if (!response.ok) return false;
      const data = await response.json();
      if (Number.isFinite(Number(data?.epochMs))) {
        syncFromTimestamp(Number(data.epochMs), t1 - t0);
        return true;
      }
      syncFromResponseHeader(response);
      return true;
    } catch {
      return false;
    }
  }

  function init(selector = "#abidjan-clock") {
    clockSelector = selector;
    updateClockDom();
    void syncServerTime();
    if (clockTimer) clearInterval(clockTimer);
    if (syncTimer) clearInterval(syncTimer);
    clockTimer = setInterval(updateClockDom, 15000);
    syncTimer = setInterval(() => {
      if (Date.now() - lastSyncedAt > 5 * 60 * 1000) {
        void syncServerTime();
      }
    }, 60000);
  }

  return {
    COUNTRY,
    TIME_ZONE,
    LOCALE,
    DATE_FORMAT,
    TIME_FORMAT,
    CURRENCY_CODE,
    CURRENCY_LABEL,
    now,
    nowIso,
    todayDate,
    toDateString,
    isValidDate,
    formatDate,
    formatTime,
    formatDateTime,
    formatHeaderClock,
    getDayOfWeek,
    addCalendarDays,
    formatMoney,
    syncFromTimestamp,
    syncFromResponseHeader,
    syncServerTime,
    updateClockDom,
    init
  };
})();
