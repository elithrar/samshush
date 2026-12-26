const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { setImmediate: flush } = require("node:timers/promises");

const source = readFileSync(join(__dirname, "..", "ui.js"), "utf8");

function home(history) {
  let now = 0;
  const requests = [], notifications = [];
  const events = {}, error = {};
  const art = {
    dataset: { id: "art-mode" },
    classList: {
      toggle() {},
      add() { art.pending = true; },
      remove() { art.pending = false; }
    },
    focus() { document.activeElement = art; },
    addEventListener() {}, querySelector: () => ({ textContent: "Art Mode" }),
    setAttribute(key, value) { art[key] = value; },
    removeAttribute(key) { delete art[key]; }
  };
  const panel = {
    open: false,
    showModal() { this.open = true; document.activeElement = this; },
    close() { this.open = false; document.activeElement = document.body; }
  };
  const elements = {
    "action-error": error, history: panel, "history-rows": { appendChild() {} },
    "history-position": {}, "history-coverage": {}, "history-status": {}
  };
  const document = {
    hidden: false,
    body: {},
    getElementById: id => elements[id] || { appendChild() {} },
    querySelectorAll: () => [art],
    querySelector: () => ({ querySelectorAll: () => [], hidden: true }),
    createElement: () => ({ append() {} }),
    addEventListener(key, fn) { events[key] = fn; }
  };
  const window = {
    LauncherDiagnostics: history,
    setTimeout() {}, clearTimeout() {},
    addEventListener(key, fn) { events[key] = fn; },
    LauncherDevice: {
      available: true,
      activate() { return new Promise((ok, fail) => requests.push({ ok, fail })); },
      back() { requests.push({ back: true }); }
    }
  };
  vm.runInNewContext(source, { window, document, performance: { now: () => now } });
  window.LauncherUI.onAction = result => notifications.push(result);
  return {
    requests, notifications, art, error, events, document, elements, panel,
    advance(ms) { now += ms; },
    key(key = "Enter", repeat = false) {
      events.keydown({ key, keyCode: typeof key === "number" ? key : 0, repeat, preventDefault() {} });
      return flush();
    },
    visible(value) { document.hidden = !value; events.visibilitychange(); }
  };
}

test("history is scoped to Art, consumes remote keys, and Back restores the tile", async () => {
  const history = {
    read: () => ({
      events: Array.from({ length: 9 }, () => ({ at: "2026-12-26T18:00:00.000Z", label: "Art" })),
      subscriptions: ["memory"], supportedCount: 8, saved: true
    })
  };
  const h = home(history);
  h.document.activeElement = h.document.body;
  await h.key("ArrowUp");
  assert.equal(h.panel.open, false);
  h.events.focus();
  await h.key(38);
  assert.equal(h.panel.open, true);
  assert.equal(h.elements["history-position"].textContent, "1–7 of 9");
  assert.equal(h.elements["history-coverage"].textContent, "TV event sources 1/8");
  await h.key(40);
  await h.key(40, true);
  await h.key("ArrowDown");
  assert.equal(h.elements["history-position"].textContent, "3–9 of 9");
  await h.key("ArrowUp");
  assert.equal(h.elements["history-position"].textContent, "2–8 of 9");
  await h.key(10009);
  assert.equal(h.panel.open, false);
  assert.equal(h.document.activeElement, h.art);
  assert.equal(history.onchange, null);
  assert.equal(h.requests.length, 0);
  await h.key("Escape");
  assert.ok(h.requests[0].back);
});

test("history reports lost coverage, closes on hide and cannot open during a launch", async () => {
  const history = { read: () => ({ events: [], subscriptions: [], saved: false }) };
  const h = home(history);
  await h.key("ArrowUp");
  assert.equal(h.elements["history-position"].textContent, "No recent events");
  assert.equal(h.elements["history-status"].textContent, "In memory only · TV time");
  assert.equal(h.elements["history-coverage"].textContent, "Home events only");
  h.visible(false);
  assert.equal(h.panel.open, false);
  assert.equal(history.onchange, null);
  h.visible(true);
  await h.key();
  await h.key("ArrowUp");
  assert.equal(h.panel.open, false);
  assert.equal(h.requests.length, 1);
});

test("a restored page ignores hidden keys, recovers focus and accepts a fresh action", async () => {
  const h = home();
  await h.key();
  h.events.pagehide();
  h.document.activeElement = h.document.body;
  await h.key("Escape");
  await h.key("ArrowRight");
  assert.equal(h.requests.length, 1);
  assert.equal(h.document.activeElement, h.document.body);
  h.events.pageshow({ persisted: true });
  assert.equal(h.document.activeElement, h.art);
  await h.key();
  h.requests[0].fail(new Error("stale"));
  await flush();
  assert.equal(h.requests.length, 2);
  assert.equal(h.error.hidden, true);
  assert.equal(h.art.pending, true);
});

test("focus returning from a TV overlay repairs lost focus without launching or stealing it", () => {
  const h = home();
  const other = {};
  h.document.activeElement = other;
  h.events.focus();
  assert.equal(h.document.activeElement, other);
  h.document.activeElement = h.document.body;
  h.events.focus();
  assert.equal(h.document.activeElement, h.art);
  h.visible(false);
  h.document.activeElement = h.document.body;
  h.events.focus();
  assert.equal(h.document.activeElement, h.document.body);
  assert.equal(h.requests.length, 0);
});

test("Art suppresses only duplicate presses after acceptance, until hide or one second", async () => {
  const h = home();
  await h.key();
  h.requests[0].ok();
  await flush();
  h.advance(999);
  await h.key();
  assert.equal(h.requests.length, 1);
  await h.key("Escape");
  assert.ok(h.requests[1].back);
  h.advance(1);
  await h.key();
  h.requests[2].ok();
  await flush();
  h.visible(false);
  h.visible(true);
  await h.key();
  assert.equal(h.requests.length, 4);
  h.requests[3].fail(new Error("Art unavailable"));
  await flush();
  assert.equal(h.error.textContent, "Art unavailable");
  await h.key();
  assert.equal(h.requests.length, 5);
});

test("a stale Art callback cannot show an error or clear the next request", async () => {
  const h = home();
  await h.key();
  h.visible(false);
  assert.equal(h.art.pending, false);
  assert.equal(h.art["aria-busy"], undefined);
  await h.key();
  assert.equal(h.requests.length, 1);
  h.visible(true);
  await h.key();
  h.requests[0].fail(new Error("old request"));
  await flush();
  assert.equal(h.art["aria-busy"], "true");
  assert.equal(h.error.hidden, true);
  assert.equal(h.notifications.length, 0);
  h.requests[1].ok();
  await flush();
  assert.equal(h.art.pending, false);
  assert.equal(h.notifications.length, 1);
});

test("cancellation between browser hide listeners does not announce an error", async () => {
  const h = home();
  await h.key();
  // A native event can run promise handlers before the UI's own hide listener.
  h.requests[0].fail(Object.assign(new Error("interrupted"), { name: "AbortError" }));
  await flush();
  assert.equal(h.notifications.length, 0);
  assert.equal(h.error.hidden, true);
  assert.equal(h.art.pending, false);
  h.visible(false);
  h.visible(true);
  await h.key();
  assert.equal(h.requests.length, 2);
});

test("hiding before dispatch cancels the queued action even after a quick resume", async () => {
  const h = home();
  const queued = h.key();
  h.visible(false);
  h.visible(true);
  await queued;
  assert.equal(h.requests.length, 0);
  assert.equal(h.notifications.length, 0);
  assert.equal(h.art.pending, false);
});
