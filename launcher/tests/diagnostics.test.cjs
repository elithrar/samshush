const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "..", "diagnostics.js"), "utf8");
const key = "samshush.homeEvents.v1";
const last = "samshush.lastArtFailure";
const start = Date.parse("2026-12-26T00:00:00.000Z");
const ttl = 72 * 60 * 60 * 1000;
const iso = ms => new Date(ms).toISOString();

function setup(initial = {}, options = {}) {
  let now = start;
  class Clock extends Date { static now() { return now; } }
  const values = new Map(Object.entries(initial));
  const timers = new Map(), apps = new Map(), listeners = {};
  let next = 0;
  const document = {
    hidden: false,
    addEventListener(type, listener) { listeners[type] = listener; }
  };
  const window = {
    addEventListener: document.addEventListener,
    get localStorage() {
      if (options.blocked) throw Error("private failure");
      return {
        getItem: name => values.get(name) ?? null,
        setItem(name, value) {
          if (options.full) throw Error("private failure");
          values.set(name, value);
        },
        removeItem: name => values.delete(name)
      };
    },
    setTimeout(fn, ms) { timers.set(++next, { fn, at: now + ms }); return next; },
    clearTimeout(id) { timers.delete(id); },
    tizen: options.unsupported ? {} : {
      application: {
        addAppStatusChangeListener(fn, id) {
          if (id === options.deny) throw Error("unavailable");
          apps.set(id, fn);
          return apps.size;
        }
      },
      systeminfo: {
        addPropertyValueChangeListener(property, fn) { listeners[property] = fn; return 0; }
      }
    }
  };
  vm.runInNewContext(source, { window, document, Date: Clock }, { filename: "diagnostics.js" });
  return {
    values, timers, apps, listeners, document, api: window.LauncherDiagnostics,
    stored: () => JSON.parse(values.get(key) || "[]"),
    advance(ms, suspended = false) {
      now += ms;
      if (suspended) return;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) { timers.delete(id); timer.fn(); }
      }
    },
    fireEarly() {
      const [id, timer] = [...timers][0];
      timers.delete(id);
      timer.fn();
    }
  };
}

test("expire at 72 hours, including the existing Inspector key and the open view", () => {
  const h = setup({ [last]: JSON.stringify({ at: iso(start - 1), kind: "rejected", code: 10001 }) });
  assert.equal(h.stored()[0].code, 10001);
  let view;
  h.api.onchange = () => { view = h.api.read().events; };
  h.advance(ttl - 2);
  assert.ok(h.values.has(last));
  h.advance(1);
  assert.equal(h.values.has(last), false);
  assert.equal(view.length, 1);
  assert.equal(h.timers.size, 1);
  h.advance(1);
  assert.equal(view.length, 0);
  assert.equal(h.values.has(key), false);
  assert.equal(h.timers.size, 0);
});

test("early timers stay armed and expired records are removed on resume, read or reload", () => {
  const h = setup();
  h.api.record("art.rejected", 11001);
  h.fireEarly();
  assert.equal(h.timers.size, 1);
  h.advance(ttl);
  assert.equal(h.values.size, 0);
  h.api.record("art.timeout");
  h.advance(ttl, true);
  assert.equal(h.api.read().events.length, 0);
  assert.equal(h.values.size, 0);
  h.api.record("art.rejected", 10001);
  h.listeners.pagehide();
  h.advance(ttl, true);
  h.listeners.pageshow();
  assert.deepEqual(h.stored().map(e => e.kind), ["home.show"]);
  assert.equal(h.values.has(last), false);
  const expired = { at: iso(start - ttl), kind: "art.rejected", code: 11001 };
  const cold = setup({ [key]: JSON.stringify([expired]), [last]: JSON.stringify({ ...expired, kind: "rejected" }) });
  assert.deepEqual(cold.stored().map(e => e.kind), ["home.start"]);
  assert.equal(cold.values.has(last), false);
});

test("only named TV events and numeric Art errors survive serialization", () => {
  const h = setup();
  assert.deepEqual([...h.apps.keys()].sort(), [
    "org.tizen.art-app", "com.samsung.tv.contentimageapp", "com.samsung.tv.spotlight-ss",
    "com.samsung.tv.csfs", "org.tizen.tv.swu", "org.tizen.tv.swu-standalone", "org.tizen.tv.swu-update-details"
  ].sort());
  const art = h.apps.get("org.tizen.art-app");
  assert.equal(h.api.read().subscriptions.length, 8);
  assert.equal(h.api.read().supportedCount, 8);
  art("private.app", true);
  art("org.tizen.art-app", "true");
  art("org.tizen.art-app", true);
  h.apps.get("org.tizen.tv.swu")("org.tizen.tv.swu", true);
  art("org.tizen.art-app", false);
  h.listeners.MEMORY({ status: "WARNING", other: "private" });
  h.listeners.MEMORY({ status: "private" });
  h.listeners.MEMORY({ status: "NORMAL" });
  h.listeners.error({ message: "private", stack: "private" });
  h.listeners.unhandledrejection({ reason: { data: "private" } });
  h.api.record("private", 11001);
  h.api.record("art.rejected", "11001 private");
  h.api.record("art.rejected", 11001);
  assert.deepEqual(h.stored().map(e => e.kind), [
    "home.start", "art.active", "update.active", "art.inactive", "memory.warning",
    "memory.normal", "home.error", "home.rejection", "art.rejected", "art.rejected"
  ]);
  assert.deepEqual(h.stored().filter(e => e.code).map(e => e.code), [11001]);
  assert.doesNotMatch(JSON.stringify([...h.values]), /private|org\.tizen|com\.samsung|crash/i);
});

test("clock changes, malformed and oversized storage cannot inject values or extend retention", () => {
  const at = iso(start);
  const h = setup({ [key]: JSON.stringify([
    null, true, { at, kind: "__proto__" }, { at: "invalid", kind: "home.hide" },
    { at: iso(start + 1), kind: "art.timeout" }, { at, kind: "home.show", code: 22, data: "private" },
    { at, kind: "art.rejected", code: 1e15, other: { cookie: "private" } }
  ]) });
  assert.deepEqual(h.stored(), [{ at, kind: "home.show" }, { at, kind: "art.rejected" }, { at, kind: "home.start" }]);
  h.advance(-1);
  assert.equal(h.api.read().events.length, 0);
  for (const bad of ["not JSON", " ".repeat(18000), "{}", "[null]"]) {
    const cold = setup({ [key]: bad, [last]: bad });
    assert.deepEqual(cold.stored(), [{ at, kind: "home.start" }]);
    assert.equal(cold.values.has(last), false);
  }
});

test("one expiry timer and a bounded event count even when a source sends repeated events", () => {
  const h = setup();
  for (let i = 0; i < 175; i++) { h.advance(1); h.api.record("art.rejected", i); }
  assert.equal(h.stored().length, 128);
  assert.equal(h.stored()[0].code, 47);
  assert.equal(h.timers.size, 1);
  assert.equal(h.api.read().events[0].code, 174);
  assert.ok(h.values.get(key).length < 16384);
  const reused = h.api.read().events;
  reused[0].kind = "private";
  assert.equal(h.api.read().events[0].kind, "art.rejected");
});

test("storage and unsupported listeners fail independently of Home and of each other", () => {
  for (const options of [{ blocked: true }, { full: true }]) {
    const h = setup({}, options);
    h.api.record("art.timeout");
    assert.equal(h.api.read().saved, false);
    assert.equal(h.api.read().events[0].kind, "art.timeout");
    h.advance(ttl);
    assert.equal(h.api.read().events.length, 0);
  }
  const unsupported = setup({}, { unsupported: true }).api.read();
  assert.equal(unsupported.saved, true);
  assert.equal(unsupported.subscriptions.length, 0);
  const h = setup({}, { deny: "org.tizen.art-app" });
  assert.equal(h.apps.size, 6);
  assert.ok(h.listeners.MEMORY);
  assert.equal(h.api.read().subscriptions.includes("art"), false);
  assert.equal(h.api.read().subscriptions.length, 7);
  h.document.hidden = true;
  h.listeners.visibilitychange();
  h.listeners.pagehide();
  h.document.hidden = false;
  h.listeners.pageshow();
  h.listeners.visibilitychange();
  assert.deepEqual(h.stored().map(e => e.kind), ["home.start", "home.hide", "home.show"]);
});
