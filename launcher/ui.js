(function () {
  "use strict";

  var actions = {
    "apple-tv": { id: "apple-tv", type: "source", port: 1 },
    "hdmi-2": { id: "hdmi-2", type: "source", port: 2 },
    "hdmi-4": { id: "hdmi-4", type: "source", port: 4 },
    "settings": { id: "settings", type: "settings" },
    "art-mode": { id: "art-mode", type: "art" }
  };
  var tiles = Array.prototype.slice.call(document.querySelectorAll(".tile:not(:disabled)"));
  var title = document.getElementById("selection-title");
  var error = document.getElementById("action-error");
  var clock = document.getElementById("clock");
  var adapter = window.LauncherDevice;
  var schedule = window.LauncherSchedule;
  var timeGroup = document.querySelector(".time-controls");
  var controls = Array.from(timeGroup.querySelectorAll(".time-control"));
  var art = tiles.find(function (tile) { return tile.dataset.id === "art-mode"; });
  var savedTimes = null;
  var scheduleBusy = false;
  var retryTimer;
  var clockTimer;
  var selected = 0;
  var pending = null;
  var artAcceptedUntil = 0;
  var away = document.hidden;
  var historyPanel = document.getElementById("history");
  var diagnostics = window.LauncherDiagnostics;
  var historyOffset = 0;
  var pageSize = 7;

  function showEvents() {
    var data = diagnostics.read();
    var items = data.events;
    historyOffset = Math.max(0, Math.min(historyOffset, items.length - pageSize));
    var rows = document.getElementById("history-rows");
    rows.textContent = "";
    function pad(n) { return String(n).padStart(2, "0"); }
    items.slice(historyOffset, historyOffset + pageSize).forEach(function (item) {
      var row = document.createElement("li");
      var time = document.createElement("time");
      var date = new Date(item.at);
      time.dateTime = item.at;
      time.textContent = pad(date.getMonth() + 1) + "/" + pad(date.getDate()) + "  " +
        pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
      if (["art.rejected", "art.timeout", "memory.warning", "home.error", "home.rejection"].includes(item.kind)) {
        row.className = "warning";
      }
      row.append(time, item.label + (item.code == null ? "" : " · " + item.code));
      rows.appendChild(row);
    });
    document.getElementById("history-status").textContent =
      (data.saved ? "Last 72 hours" : "In memory only") + " · TV time";
    document.getElementById("history-coverage").textContent = data.subscriptions.length ?
      "TV event sources " + data.subscriptions.length + "/" + data.supportedCount : "Home events only";
    document.getElementById("history-position").textContent = items.length ?
      (historyOffset + 1) + "–" + Math.min(historyOffset + pageSize, items.length) + " of " + items.length :
      "No recent events";
  }

  function closeEvents() {
    if (!historyPanel.open) return;
    diagnostics.onchange = null;
    historyPanel.close();
    document.getElementById("history-rows").textContent = "";
    if (!away && !document.hidden) select(selected, true);
  }

  function historyKey(event) {
    if (!diagnostics || !historyPanel || !historyPanel.showModal) return false;
    var key = { 38: "ArrowUp", 40: "ArrowDown", 13: "Enter", 10009: "BrowserBack" }[event.keyCode] || event.key;
    if (historyPanel.open) {
      if (key === "ArrowDown" || key === "ArrowUp") {
        historyOffset += key === "ArrowDown" ? 1 : -1;
        showEvents();
      } else if (!event.repeat && ["Enter", "Escape", "Backspace", "BrowserBack"].includes(key)) closeEvents();
      return true;
    }
    if (key !== "ArrowUp" || document.activeElement !== art || event.repeat || pending) return false;
    historyOffset = 0;
    showEvents();
    historyPanel.showModal();
    diagnostics.onchange = showEvents;
    return true;
  }

  function actionFor(tile) {
    var action = actions[tile.dataset.id];
    return Object.assign({}, action);
  }

  function reportError(reason) {
    error.textContent = reason && reason.message ? reason.message : "This action is unavailable.";
    error.hidden = false;
  }

  function notify(name, value) {
    if (typeof api[name] === "function") {
      try { api[name](value); } catch (reason) { console.error(reason); }
    }
  }

  function select(index, focus) {
    if (index < 0 || index >= tiles.length) return false;
    selected = index;
    controls.forEach(function (control) { control.tabIndex = -1; });
    tiles.forEach(function (tile, position) {
      tile.classList.toggle("selected", position === selected);
      tile.tabIndex = position === selected ? 0 : -1;
    });
    title.textContent = tiles[selected].querySelector(".tile-label").textContent;
    error.hidden = true;
    error.textContent = "";
    if (focus) tiles[selected].focus();
    notify("onSelection", actionFor(tiles[selected]));
    return true;
  }

  function clearPending() {
    if (!pending) return;
    pending.tile.classList.remove("pending");
    pending.tile.removeAttribute("aria-busy");
    pending = null;
  }

  function leaveHome() {
    away = true;
    if (historyPanel && historyPanel.open) closeEvents();
    clearPending();
    artAcceptedUntil = 0;
    window.clearTimeout(clockTimer);
    window.clearTimeout(retryTimer);
  }

  function resumeHome() {
    if (document.hidden || !away) return;
    away = false;
    updateClock();
    select(selected, true);
    refreshTimes();
  }

  function perform(method, action) {
    if (pending || away || document.hidden) return;
    var openingArt = action && action.type === "art";
    if (openingArt && performance.now() < artAcceptedUntil) return;
    error.hidden = true;
    if (!adapter || typeof adapter[method] !== "function") {
      reportError(new Error("No TV connection."));
      return;
    }
    var request = { tile: tiles[selected] };
    pending = request;
    request.tile.classList.add("pending");
    request.tile.setAttribute("aria-busy", "true");
    Promise.resolve().then(function () {
      if (pending === request) return adapter[method](action);
    }).then(function (result) {
      if (pending !== request) return;
      clearPending();
      // Tizen can acknowledge the launch before Art takes the screen.
      if (openingArt) artAcceptedUntil = performance.now() + 1000;
      notify("onAction", { action: action, method: method, result: result, error: null });
    }, function (reason) {
      if (pending !== request) return;
      clearPending();
      // The browser can settle cancellation before it calls our hide listener.
      if (document.hidden || (reason && reason.name === "AbortError")) return;
      reportError(reason);
      notify("onAction", { action: action, method: method, error: reason });
    });
  }

  function activate() {
    perform("activate", actionFor(tiles[selected]));
  }

  function displayTimes(pair) {
    savedTimes = pair;
    if (!pair && controls.includes(document.activeElement)) {
      var message = error.hidden ? "" : error.textContent;
      api.select("art-mode");
      if (message) reportError(new Error(message));
    }
    timeGroup.hidden = !pair;
    if (!pair) return;
    controls.forEach(function (control) {
      var minutes = pair[control.dataset.time];
      var hour = Math.floor(minutes / 60);
      var minute = minutes % 60;
      var value = String(hour % 12 || 12) + (minute ? ":" + String(minute).padStart(2, "0") : "") +
        (hour >= 12 ? " PM" : " AM");
      control.querySelector(".time-value").textContent = value;
      control.setAttribute("aria-valuenow", String(minutes));
      control.setAttribute("aria-valuetext", value);
    });
  }

  function refreshTimes() {
    window.clearTimeout(retryTimer);
    if (!schedule || !schedule.available || away || document.hidden || scheduleBusy) return;
    scheduleBusy = true;
    schedule.read().then(displayTimes, function () {
      displayTimes(null);
      if (!away && !document.hidden) retryTimer = window.setTimeout(refreshTimes, 30000);
    }).finally(function () { scheduleBusy = false; });
  }

  function adjustTime(control, step) {
    if (!savedTimes || scheduleBusy) return;
    var next = { start: savedTimes.start, end: savedTimes.end };
    var field = control.dataset.time;
    next[field] = (next[field] + step + 1440) % 1440;
    if (next.start === next.end) {
      reportError(new Error("Choose two different times."));
      return;
    }
    error.hidden = true;
    scheduleBusy = true;
    control.setAttribute("aria-busy", "true");
    schedule.set(savedTimes, next).then(function (confirmed) {
      displayTimes(confirmed);
      scheduleBusy = false;
    }, function (reason) {
      scheduleBusy = false;
      reportError(reason);
      refreshTimes();
    }).finally(function () { control.removeAttribute("aria-busy"); });
  }

  function timeKey(event) {
    var index = controls.indexOf(document.activeElement);
    var key = {37:"ArrowLeft", 38:"ArrowUp", 39:"ArrowRight", 40:"ArrowDown", 13:"Enter"}[event.keyCode] || event.key;
    if (index < 0) {
      if (document.activeElement !== art || key !== "ArrowDown" || timeGroup.hidden) return false;
      controls[0].focus();
    } else if (key === "ArrowLeft" || key === "ArrowRight") {
      if (!event.repeat) adjustTime(controls[index], key === "ArrowLeft" ? -60 : 60);
    } else if (key === "ArrowUp" && index > 0) {
      controls[index - 1].focus();
    } else if (key === "ArrowDown") {
      controls[Math.min(index + 1, controls.length - 1)].focus();
    } else if (key === "ArrowUp" || key === "Enter" || key === "Escape" || key === "Backspace" ||
        key === "BrowserBack" || event.keyCode === 10009) {
      if (!event.repeat) api.select("art-mode");
    } else return false;
    return true;
  }

  function updateClock() {
    window.clearTimeout(clockTimer);
    if (document.hidden) return;
    var now = new Date();
    var hour = now.getHours();
    var minutes = String(now.getMinutes()).padStart(2, "0");
    clock.dateTime = now.toISOString();
    clock.textContent = (hour % 12 || 12) + ":" + minutes;
    var period = document.createElement("span");
    period.className = "period";
    period.textContent = hour >= 12 ? "PM" : "AM";
    clock.appendChild(period);
    clockTimer = window.setTimeout(updateClock, 60000 - now.getTime() % 60000);
  }

  var api = {
    onSelection: null,
    onAction: null,
    setAdapter: function (next) {
      adapter = next;
      document.title = adapter && adapter.available === true ? "Home" : "Home — preview";
    },
    select: function (id) {
      return select(tiles.findIndex(function (tile) { return tile.dataset.id === id; }), true);
    },
    getSelection: function () { return actionFor(tiles[selected]); }
  };
  window.LauncherUI = api;

  tiles.forEach(function (tile, index) {
    tile.addEventListener("focus", function () {
      if (!tile.classList.contains("selected")) select(index, false);
    });
    tile.addEventListener("click", function () {
      if (away || document.hidden) return;
      select(index, false);
      activate();
    });
  });

  controls.forEach(function (control) {
    control.addEventListener("focus", function () {
      select(tiles.indexOf(art), false);
      art.classList.remove("selected");
      art.tabIndex = -1;
      control.tabIndex = 0;
    });
  });

  document.addEventListener("keydown", function (event) {
    if (away || document.hidden) { event.preventDefault(); return; }
    if (historyKey(event)) { event.preventDefault(); return; }
    if (timeKey(event)) { event.preventDefault(); return; }
    var key = event.key;
    var code = event.keyCode;
    if (key === "ArrowLeft" || code === 37) {
      event.preventDefault();
      select(Math.max(0, selected - 1), true);
    } else if (key === "ArrowRight" || code === 39) {
      event.preventDefault();
      select(Math.min(tiles.length - 1, selected + 1), true);
    } else if (key === "Enter" || code === 13) {
      event.preventDefault();
      if (!event.repeat) activate();
    } else if (key === "Escape" || key === "Backspace" || key === "BrowserBack" || code === 10009) {
      event.preventDefault();
      if (!event.repeat) perform("back", null);
    }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) leaveHome();
    else resumeHome();
  });
  window.addEventListener("pagehide", leaveHome);
  window.addEventListener("pageshow", resumeHome);
  window.addEventListener("focus", function () {
    // System overlays can take focus without changing page visibility.
    if (!away && !document.hidden && document.activeElement === document.body) {
      tiles[selected].focus();
    }
  });

  api.setAdapter(adapter);
  updateClock();
  select(0, true);
  refreshTimes();
}());
