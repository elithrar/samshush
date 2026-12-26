/* Local event history for the Home / Art handoff. A status change is not a crash. */
(function () {
  "use strict";

  var historyKey = "samshush.homeEvents.v1";
  var lastFailureKey = "samshush.lastArtFailure";
  var retention = 72 * 60 * 60 * 1000;
  var limit = 128;
  var events = [];
  var timer, storage;
  var saved = false;
  var subscriptions = [];
  var labels = new Map([
    ["home.start", "Home started"],
    ["home.hide", "Home hidden"],
    ["home.show", "Home resumed"],
    ["home.error", "Uncaught Home error"],
    ["home.rejection", "Unhandled Home promise rejection"],
    ["home.back", "Back requested Samsung Home"],
    ["art.request", "Home requested Art"],
    ["art.accepted", "Tizen accepted the Art request"],
    ["art.interrupted", "Home left before an Art reply"],
    ["art.rejected", "Tizen rejected the Art request"],
    ["art.timeout", "No Art reply within 8 seconds"],
    ["memory.warning", "Tizen reported low memory"],
    ["memory.normal", "Tizen reported normal memory"]
  ]);
  var apps = [
    ["org.tizen.art-app", "art", "Art"],
    ["com.samsung.tv.contentimageapp", "image", "Art image app"],
    ["com.samsung.tv.spotlight-ss", "spotlight", "Spotlight"],
    ["com.samsung.tv.csfs", "stock", "Samsung Home"],
    ["org.tizen.tv.swu", "update", "Software Update"],
    ["org.tizen.tv.swu-standalone", "standalone", "Standalone update"],
    ["org.tizen.tv.swu-update-details", "details", "Update details"]
  ];
  apps.forEach(function (app) {
    labels.set(app[1] + ".active", app[2] + " activated");
    labels.set(app[1] + ".inactive", app[2] + " deactivated");
  });

  function normalize(entry, now) {
    if (!entry || !labels.has(entry.kind) || typeof entry.at !== "string" || entry.at.length !== 24) return null;
    var at = Date.parse(entry.at);
    if (!Number.isFinite(at) || at <= now - retention || at > now || new Date(at).toISOString() !== entry.at) return null;
    var clean = { at: entry.at, kind: entry.kind };
    if (entry.kind === "art.rejected" && Number.isInteger(entry.code) &&
        entry.code >= -2147483648 && entry.code <= 4294967295) clean.code = entry.code;
    return clean;
  }

  function load(key, max) {
    try {
      var raw = storage.getItem(key);
      if (raw && raw.length <= max) return JSON.parse(raw);
    } catch (_) { /* Invalid or unavailable storage. Never include the raw value. */ }
    return null;
  }

  function update(next) {
    var now = Date.now();
    var count = events.length;
    events = events.filter(function (event) {
      var age = now - Date.parse(event.at);
      return age >= 0 && age < retention;
    });
    if (next) events.push(next);
    if (events.length > limit) events.splice(0, events.length - limit);
    // A suspended timer or a corrected TV clock can make a deadline fire early.
    // Re-arm it even if the oldest entry has not expired yet.
    window.clearTimeout(timer);
    if (events.length) {
      var oldest = Math.min.apply(null, events.map(function (entry) { return Date.parse(entry.at); }));
      timer = window.setTimeout(function () { update(); }, Math.max(1, oldest + retention - now));
    }
    if (!next && count === events.length) return;
    try {
      if (events.length) storage.setItem(historyKey, JSON.stringify(events));
      else storage.removeItem(historyKey);
      // Keep the 0.6.3 Inspector key on the same retention schedule.
      var last = events.findLast(function (event) {
        return event.kind === "art.timeout" || event.kind === "art.rejected";
      });
      if (!last) storage.removeItem(lastFailureKey);
      else storage.setItem(lastFailureKey, JSON.stringify({
        at: last.at, kind: last.kind.slice(4), code: last.code ?? null
      }));
      saved = true;
    } catch (_) {
      saved = false;
      // A full quota must not leave an expired copy indefinitely.
      try { storage.removeItem(historyKey); storage.removeItem(lastFailureKey); } catch (_) {}
    }
    if (typeof api.onchange === "function") {
      try { api.onchange(); } catch (_) { /* A failed repaint must not generate an error loop. */ }
    }
  }

  function record(kind, code) {
    var now = Date.now();
    var entry = normalize({ at: new Date(now).toISOString(), kind: kind, code: code }, now);
    if (entry) update(entry);
  }

  var api = {
    record: record,
    onchange: null,
    read: function () {
      update();
      return {
        saved: saved,
        subscriptions: subscriptions.slice(),
        supportedCount: apps.length + 1,
        events: events.slice().reverse().map(function (entry) {
          return Object.assign({ label: labels.get(entry.kind) }, entry);
        })
      };
    }
  };
  window.LauncherDiagnostics = api;
  try { storage = window.localStorage; } catch (_) { /* Keep a memory-only history. */ }
  var previous = load(historyKey, 16384);
  var now = Date.now();
  if (Array.isArray(previous)) {
    events = previous.slice(-limit).map(function (row) { return normalize(row, now); }).filter(Boolean);
  } else {
    var legacy = load(lastFailureKey, 256);
    if (legacy && (legacy.kind === "timeout" || legacy.kind === "rejected")) {
      var failure = normalize({ at: legacy.at, kind: "art." + legacy.kind, code: legacy.code }, now);
      if (failure) events.push(failure);
    }
  }
  record("home.start");
  var visible = !document.hidden;
  function visibility(show) {
    if (show === visible) { update(); return; }
    visible = show;
    record(show ? "home.show" : "home.hide");
  }
  document.addEventListener("visibilitychange", function () { visibility(!document.hidden); });
  window.addEventListener("pagehide", function () { visibility(false); });
  window.addEventListener("pageshow", function () { visibility(!document.hidden); });
  window.addEventListener("error", function () { record("home.error"); });
  window.addEventListener("unhandledrejection", function () { record("home.rejection"); });

  var native = window.tizen;
  if (!native) return;
  // Register individual IDs only. No broad subscription or foreground app inventory.
  apps.forEach(function (app) {
    try {
      var watch = native.application.addAppStatusChangeListener(function (id, active) {
        if (id === app[0] && typeof active === "boolean") record(app[1] + (active ? ".active" : ".inactive"));
      }, app[0]);
      if (Number.isInteger(watch) && watch >= 0) subscriptions.push(app[1]);
    } catch (_) { /* Some TVs do not expose every native app. */ }
  });
  try {
    var memoryWatch = native.systeminfo.addPropertyValueChangeListener("MEMORY", function (info) {
      if (info && info.status === "WARNING") record("memory.warning");
      if (info && info.status === "NORMAL") record("memory.normal");
    });
    if (Number.isInteger(memoryWatch) && memoryWatch >= 0) subscriptions.push("memory");
  } catch (_) { /* The memory property is optional. */ }
}());
