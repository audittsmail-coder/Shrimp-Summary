(function () {
  "use strict";

  if ("serviceWorker" in navigator) {
    var lastSwUpdateCheck = 0;
    function maybeUpdateSw(registration) {
      var now = Date.now();
      if (now - lastSwUpdateCheck < 5 * 60 * 1000) return;
      lastSwUpdateCheck = now;
      registration.update();
    }
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").then(function (registration) {
        maybeUpdateSw(registration);
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") maybeUpdateSw(registration);
        });
      });
    });
    var refreshingAfterUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (refreshingAfterUpdate) return;
      refreshingAfterUpdate = true;
      window.location.reload();
    });
  }

  var form = document.getElementById("harvest-form");
  var recordIdInput = document.getElementById("record-id");
  var farmInput = document.getElementById("farm");
  var pondInput = document.getElementById("pond");
  var dateInput = document.getElementById("harvestDate");
  var cultureDaysInput = document.getElementById("cultureDays");
  var sizeInput = document.getElementById("size");
  var priceInput = document.getElementById("price");
  var stockingCountInput = document.getElementById("stockingCount");
  var speciesInput = document.getElementById("species");
  var larvaeSourceInput = document.getElementById("larvaeSource");
  var catchAmountInput = document.getElementById("catchAmount");
  var totalFeedInput = document.getElementById("totalFeed");
  var fcrPreview = document.getElementById("fcr-preview");
  var valuePreview = document.getElementById("value-preview");
  var countPreview = document.getElementById("count-preview");
  var survivalPreview = document.getElementById("survival-preview");
  var submitBtn = document.getElementById("submit-btn");
  var formTitle = document.getElementById("form-title");
  var cancelEditBtn = document.getElementById("cancel-edit-btn");
  var exportCsvBtn = document.getElementById("export-csv-btn");
  var pondSummaryEmptyEl = document.getElementById("pond-summary-empty");
  var pondSummaryWrapEl = document.getElementById("pond-summary-wrap");
  var pondSummaryBody = document.getElementById("pond-summary-body");
  var pondCollapseAllBtn = document.getElementById("pond-summary-collapse-all-btn");
  var pondExpandAllBtn = document.getElementById("pond-summary-expand-all-btn");
  var pondSortSelect = document.getElementById("pond-summary-sort-select");
  var pondFarmTabsEl = document.getElementById("pond-farm-tabs");
  var overallSummaryEl = document.getElementById("overall-summary");
  var summaryStatsBodyEl = document.getElementById("summary-stats-body");
  var summaryStatsEmptyEl = document.getElementById("summary-stats-empty");
  var summaryStatsToggleBtn = document.getElementById("summary-stats-toggle-btn");
  var farmListEl = document.getElementById("farm-list");
  var pondListEl = document.getElementById("pond-list");
  var speciesListEl = document.getElementById("species-list");
  var larvaeSourceListEl = document.getElementById("larvae-source-list");
  var larvaeAliasModalEl = document.getElementById("larvae-alias-modal");
  var larvaeAliasManageBtn = document.getElementById("larvae-alias-manage-btn");
  var larvaeAliasCloseBtn = document.getElementById("larvae-alias-close-btn");
  var larvaeAliasRawListEl = document.getElementById("larvae-alias-raw-list");
  var larvaeAliasCanonicalInput = document.getElementById("larvae-alias-canonical-input");
  var larvaeAliasMergeBtn = document.getElementById("larvae-alias-merge-btn");
  var larvaeAliasExistingListEl = document.getElementById("larvae-alias-existing-list");
  var sizeAutoFillHint = document.getElementById("size-autofill-hint");
  var syncStatusEl = document.getElementById("sync-status");
  var bulkTextarea = document.getElementById("bulk-import-textarea");
  var bulkFileInput = document.getElementById("bulk-file-input");
  var bulkPreviewBtn = document.getElementById("bulk-preview-btn");
  var bulkImportBtn = document.getElementById("bulk-import-btn");
  var bulkClearBtn = document.getElementById("bulk-clear-btn");
  var bulkSummaryEl = document.getElementById("bulk-summary");
  var bulkPreviewWrap = document.getElementById("bulk-preview-wrap");
  var bulkPreviewBody = document.getElementById("bulk-preview-body");
  var mainTabButtons = document.querySelectorAll(".main-tab");
  var viewDataEl = document.getElementById("view-data");
  var viewOverviewEl = document.getElementById("view-overview");

  var records = [];
  var recordsRef = firebase.database().ref("harvestRecords");

  // Also assigned early for the same reason as SEVERITY_COLORS below.
  var THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

  // Small good/ok/bad-colored graphics for ratio-style stats (survival %,
  // FCR) in สรุปภาพรวม. Assigned here (not just above renderOverallSummary)
  // because the mocked/first-tick RTDB listener below can render
  // synchronously before later var assignments in this file would run.
  var SEVERITY_COLORS = { "fcr-good": "#4ade80", "fcr-ok": "#facc15", "fcr-bad": "#f87171" };
  var RING_CIRCUMFERENCE = 2 * Math.PI * 16;

  // Raw ลูกกุ้งจากไหน text -> canonical name, for merging names typed
  // differently for the same source in สถิติสรุป (see canonicalLarvaeSource
  // below). Assigned here (empty, then replaced once nameAliases/larvaeSource
  // loads) for the same synchronous-first-render reason as SEVERITY_COLORS.
  var larvaeAliasMap = {};

  // Top-level view switching between data entry/management and the
  // สรุปภาพรวม overview, so reaching the overview doesn't require scrolling
  // past the form/import/pond-table section. Remembered across reloads the
  // same way SEEN_CYCLES_KEY is below.
  var ACTIVE_VIEW_KEY = "shrimpSummaryActiveView";
  function setActiveView(view) {
    mainTabButtons.forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.view === view);
    });
    viewDataEl.classList.toggle("hidden", view !== "data");
    viewOverviewEl.classList.toggle("hidden", view !== "overview");
    try {
      localStorage.setItem(ACTIVE_VIEW_KEY, view);
    } catch (e) {}
  }
  mainTabButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      setActiveView(btn.dataset.view);
    });
  });
  (function () {
    var savedView = null;
    try {
      savedView = localStorage.getItem(ACTIVE_VIEW_KEY);
    } catch (e) {}
    if (savedView === "overview") setActiveView("overview");
  })();

  // "ใหม่" badge on pond-summary cycles: which cycles existed the last time
  // this browser closed/left the app, loaded once at startup so the badge
  // doesn't disappear mid-session as soon as something re-renders. The full
  // current set is saved back on pagehide/visibilitychange so it's used as
  // the baseline next time the app is opened.
  var SEEN_CYCLES_KEY = "shrimpSummarySeenCycleIds";
  var currentSessionCycleIds = new Set();

  function loadSeenCycleIds() {
    try {
      var raw = localStorage.getItem(SEEN_CYCLES_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch (e) {
      return new Set();
    }
  }

  var seenCycleIdsAtStart = loadSeenCycleIds();

  function persistSeenCycleIds() {
    try {
      localStorage.setItem(SEEN_CYCLES_KEY, JSON.stringify(Array.from(currentSessionCycleIds)));
    } catch (e) {}
  }

  window.addEventListener("pagehide", persistSeenCycleIds);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) persistSeenCycleIds();
  });

  var offlineWarningTimer = null;

  firebase.database().ref(".info/connected").on("value", function (snap) {
    if (snap.val() === true) {
      if (offlineWarningTimer) {
        clearTimeout(offlineWarningTimer);
        offlineWarningTimer = null;
      }
      syncStatusEl.textContent = "✅ เชื่อมต่อฐานข้อมูลแล้ว";
      syncStatusEl.className = "sync-status ok";
    } else {
      // Brief reconnects are normal (e.g. WiFi handoff, tab backgrounded on
      // mobile Safari) — wait a few seconds before alarming the user so a
      // split-second blip doesn't read as the connection "flapping".
      if (offlineWarningTimer) clearTimeout(offlineWarningTimer);
      offlineWarningTimer = setTimeout(function () {
        syncStatusEl.textContent = "⚠️ ขาดการเชื่อมต่อ (ข้อมูลจะซิงค์เมื่อกลับมาออนไลน์)";
        syncStatusEl.className = "sync-status offline";
      }, 3000);
    }
  });

  // Lookup into the shrimp-farm-data Firestore database (used by the farm/
  // pond management app): farms/ponds are read-only (autocomplete + latest
  // size lookup). The "closures" collection is also read (to show that
  // app's pond-closing history here) and written to — but only as a plain
  // insert/overwrite of one summary document per cycle when the user
  // explicitly clicks "sync". We never touch that app's "harvests"/
  // "records" collections or replicate its archive-on-close behavior, so
  // this can't interfere with how that app manages a live pond.
  // Declared before recordsRef.on(...) below since its "value" callback
  // (via renderDatalists) reads firestoreFarms/firestorePonds.
  var firestoreDb = (typeof firebase.firestore === "function") ? firebase.firestore() : null;
  var firestoreFarms = [];
  var firestorePonds = [];
  var firestoreClosures = [];

  function loadFirestoreCatalog() {
    if (!firestoreDb) return;

    firestoreDb.collection("farms").orderBy("order").get()
      .then(function (snap) {
        firestoreFarms = snap.docs.map(function (doc) {
          var d = doc.data();
          return { id: doc.id, name: d.name || doc.id };
        });
        renderDatalists();
      })
      .catch(function (error) {
        console.warn("โหลดรายชื่อฟาร์มจาก Firestore ไม่สำเร็จ:", error.message);
      });

    firestoreDb.collection("ponds").get()
      .then(function (snap) {
        firestorePonds = snap.docs.map(function (doc) {
          var d = doc.data();
          return { id: doc.id, farmId: d.farmId, name: d.name || doc.id };
        });
        refreshPondOptions();
      })
      .catch(function (error) {
        console.warn("โหลดรายชื่อบ่อจาก Firestore ไม่สำเร็จ:", error.message);
      });
  }

  function loadFirestoreClosures() {
    if (!firestoreDb) return;
    firestoreDb.collection("closures").onSnapshot(function (snap) {
      firestoreClosures = snap.docs.map(function (doc) {
        var d = doc.data();
        d.id = doc.id;
        return d;
      });
      renderPondSummary();
      renderOverallSummary();
      renderStats();
    }, function (error) {
      console.warn("โหลดข้อมูลปิดบ่อจาก Firestore ไม่สำเร็จ:", error.message);
    });
  }

  // User-managed merge list for ลูกกุ้งจากไหน names typed differently for
  // the same source (e.g. "บูรพา(สมเกียรติ)" vs "บูรพา สมเกียรติ"). Stored
  // in our own RTDB (not Firestore) since it's local to this app's view,
  // keyed by encodeURIComponent(rawName) -> canonicalName (RTDB keys can't
  // contain "." "#" "$" "[" "]" "/", which a free-typed name might include).
  var larvaeAliasRef = firebase.database().ref("nameAliases/larvaeSource");
  larvaeAliasRef.on("value", function (snapshot) {
    var data = snapshot.val() || {};
    var map = {};
    Object.keys(data).forEach(function (encodedKey) {
      map[decodeURIComponent(encodedKey)] = data[encodedKey];
    });
    larvaeAliasMap = map;
    renderStats();
    if (!larvaeAliasModalEl.classList.contains("hidden")) renderLarvaeAliasModal();
  }, function (error) {
    console.warn("โหลดรายการรวมชื่อลูกกุ้งไม่สำเร็จ:", error.message);
  });

  function canonicalLarvaeSource(raw) {
    return (raw && larvaeAliasMap[raw]) || raw;
  }

  function setLarvaeAlias(rawNames, canonicalName) {
    var updates = {};
    rawNames.forEach(function (raw) { updates[encodeURIComponent(raw)] = canonicalName; });
    larvaeAliasRef.update(updates);
  }

  function removeLarvaeAlias(rawName) {
    larvaeAliasRef.child(encodeURIComponent(rawName)).remove();
  }

  // Same pondId+stockingDate scheme used for both directions: finding
  // whether an own cycle has already been synced, and the doc id to write
  // to when syncing (so re-syncing updates the same document, never
  // duplicates).
  function closureDocRef(farmName, pondName) {
    var matchedFarm = firestoreFarms.find(function (f) { return f.name === farmName; });
    if (!matchedFarm) return null;
    var matchedPond = firestorePonds.find(function (p) { return p.farmId === matchedFarm.id && p.name === pondName; });
    if (!matchedPond) return null;
    return { farmId: matchedFarm.id, pondId: matchedPond.id };
  }

  function syncCycleToClosures(cycleKeyStr) {
    if (!firestoreDb) return;
    var target = computeOwnCycles().find(function (c) {
      return (c.farm + "||" + c.pond + "||" + (c.stockingDate || "ไม่ระบุวันปล่อย")) === cycleKeyStr;
    });
    if (!target) return;
    var ref = closureDocRef(target.farm, target.pond);
    if (!ref) {
      alert("ไม่พบฟาร์ม/บ่อนี้ในระบบปิดบ่อ กรุณาเลือกฟาร์มและบ่อจากรายชื่อที่มีอยู่แล้ว (ในช่องแนะนำอัตโนมัติ) ก่อนซิงค์");
      return;
    }
    var docId = ref.pondId + "__" + (target.stockingDate || "unknown");
    var payload = {
      pondId: ref.pondId,
      farmId: ref.farmId,
      closeDate: (target.lastEntry && target.lastEntry.harvestDate) || "",
      doc: target.maxDays,
      farmName: target.farm,
      pondName: target.pond,
      releaseCount: target.stockingCount,
      species: (target.lastEntry && target.lastEntry.species) || "",
      hatchery: (target.lastEntry && target.lastEntry.larvaeSource) || "",
      sizeCount: target.lastEntry ? target.lastEntry.size : null,
      pricePerKg: target.avgPrice,
      weightKg: target.totalCatch,
      totalFeedKg: target.totalFeed,
      caughtCount: target.totalHarvestedCount,
      survivalRatePct: target.survivalRate,
      fcr: target.fcr,
      revenue: target.totalValue,
      createdAt: Date.now(),
      syncedFrom: "shrimp-summary"
    };
    firestoreDb.collection("closures").doc(docId).set(payload)
      .then(function () {
        alert("ซิงค์ข้อมูลไปที่ระบบปิดบ่อสำเร็จ");
      })
      .catch(function (error) {
        alert("ซิงค์ไม่สำเร็จ: " + error.message);
      });
  }

  function fillLatestSizeForPond() {
    sizeAutoFillHint.classList.add("hidden");
    if (!firestoreDb || sizeInput.value) return;

    var farmName = farmInput.value.trim();
    var pondName = pondInput.value.trim();
    if (!farmName || !pondName) return;

    var matchedFarm = firestoreFarms.find(function (f) { return f.name === farmName; });
    if (!matchedFarm) return;
    var matchedPond = firestorePonds.find(function (p) { return p.farmId === matchedFarm.id && p.name === pondName; });
    if (!matchedPond) return;

    firestoreDb.collection("records").where("pondId", "==", matchedPond.id).get()
      .then(function (snap) {
        var latest = null;
        snap.forEach(function (doc) {
          var d = doc.data();
          if (!d.sizeCount) return;
          if (!latest || (d.updatedAt || 0) > (latest.updatedAt || 0)) latest = d;
        });
        if (latest && !sizeInput.value) {
          sizeInput.value = latest.sizeCount;
          updatePreview();
          sizeAutoFillHint.textContent = "✓ ดึงไซส์ล่าสุด (" + (latest.weekDate || "") + ") จากระบบตรวจบ่ออัตโนมัติ — แก้ไขได้ถ้าไม่ตรง";
          sizeAutoFillHint.classList.remove("hidden");
        }
      })
      .catch(function (error) {
        console.warn("ดึงไซส์ล่าสุดไม่สำเร็จ:", error.message);
      });
  }

  recordsRef.on("value", function (snapshot) {
    var data = snapshot.val() || {};
    records = Object.keys(data)
      .filter(function (key) { return data[key] !== null; })
      .map(function (key) {
        var r = data[key];
        r.id = key;
        return r;
      });
    renderAll();
  }, function (error) {
    syncStatusEl.textContent = "❌ เชื่อมต่อฐานข้อมูลไม่สำเร็จ: " + error.message;
    syncStatusEl.className = "sync-status error";
  });

  function toNumber(v) {
    var n = parseFloat(v);
    return isNaN(n) ? 0 : n;
  }

  function calcFcr(feed, catchAmount) {
    if (!catchAmount) return null;
    return feed / catchAmount;
  }

  function calcHarvestedCount(catchAmount, size) {
    return catchAmount * size;
  }

  function calcSurvivalRate(stockingCount, harvestedCount) {
    if (!stockingCount) return null;
    return (harvestedCount / stockingCount) * 100;
  }

  // The user enters culture days directly (not a stocking date), but we
  // still derive an implicit stocking date (harvestDate - cultureDays) to
  // key culture cycles by — see cycleKey() — so ponds that get restocked
  // are still told apart without asking the user to type/remember a date.
  function deriveStockingDate(harvestDate, cultureDays) {
    if (!harvestDate || cultureDays === null || cultureDays === undefined || isNaN(cultureDays) || cultureDays < 0) return null;
    var d = new Date(harvestDate + "T00:00:00");
    d.setDate(d.getDate() - cultureDays);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function cycleKey(r) {
    return r.farm + "||" + r.pond + "||" + (r.stockingDate || "ไม่ระบุวันปล่อย");
  }

  // Stable id used to detect newly-appeared cycles for the "ใหม่" badge.
  // Imported cycles use the Firestore doc id (stable across renders); own
  // cycles use the same farm+pond+stockingDate grouping key used elsewhere.
  function cycleUniqueId(c) {
    return c.imported ? ("imported:" + c.id) : ("own:" + cycleKey(c));
  }

  function fmt(n, digits) {
    if (n === null || n === undefined || isNaN(n)) return "-";
    return n.toLocaleString("th-TH", {
      minimumFractionDigits: digits === undefined ? 0 : digits,
      maximumFractionDigits: digits === undefined ? 2 : digits
    });
  }

  function fcrBadgeClass(fcr) {
    if (fcr === null) return "";
    if (fcr <= 1.4) return "fcr-good";
    if (fcr <= 1.8) return "fcr-ok";
    return "fcr-bad";
  }

  function survivalBadgeClass(rate) {
    if (rate === null) return "";
    if (rate >= 70) return "fcr-good";
    if (rate >= 50) return "fcr-ok";
    return "fcr-bad";
  }

  function updatePreview() {
    var feed = toNumber(totalFeedInput.value);
    var catchAmount = toNumber(catchAmountInput.value);
    var price = toNumber(priceInput.value);
    var size = toNumber(sizeInput.value);
    var stockingCount = toNumber(stockingCountInput.value);
    var fcr = calcFcr(feed, catchAmount);
    var harvestedCount = calcHarvestedCount(catchAmount, size);
    var survivalRate = calcSurvivalRate(stockingCount, harvestedCount);
    fcrPreview.textContent = fcr === null ? "-" : fmt(fcr, 2);
    valuePreview.textContent = catchAmount && price ? fmt(catchAmount * price, 2) : "-";
    countPreview.textContent = harvestedCount ? fmt(harvestedCount, 0) + " ตัว" : "-";
    survivalPreview.textContent = survivalRate === null ? "-" : fmt(survivalRate, 1) + "%";
  }

  [totalFeedInput, catchAmountInput, priceInput, sizeInput, stockingCountInput].forEach(function (el) {
    el.addEventListener("input", updatePreview);
  });

  function resetForm() {
    form.reset();
    recordIdInput.value = "";
    formTitle.textContent = "เพิ่มรายการจับกุ้ง";
    submitBtn.textContent = "＋ บันทึกรายการ";
    cancelEditBtn.classList.add("hidden");
    sizeAutoFillHint.classList.add("hidden");
    refreshPondOptions();
    updatePreview();
  }

  cancelEditBtn.addEventListener("click", resetForm);

  form.addEventListener("submit", function (e) {
    e.preventDefault();

    var id = recordIdInput.value || recordsRef.push().key;
    var cultureDays = toNumber(cultureDaysInput.value);
    var record = {
      harvestDate: dateInput.value,
      stockingDate: deriveStockingDate(dateInput.value, cultureDays),
      farm: farmInput.value.trim(),
      pond: pondInput.value.trim(),
      size: toNumber(sizeInput.value),
      price: toNumber(priceInput.value),
      cultureDays: cultureDays,
      stockingCount: toNumber(stockingCountInput.value),
      species: speciesInput.value.trim(),
      larvaeSource: larvaeSourceInput.value.trim(),
      catchAmount: toNumber(catchAmountInput.value),
      totalFeed: toNumber(totalFeedInput.value)
    };

    submitBtn.disabled = true;
    recordsRef.child(id).set(record)
      .then(function () {
        resetForm();
      })
      .catch(function (error) {
        alert("บันทึกรายการไม่สำเร็จ: " + error.message);
      })
      .finally(function () {
        submitBtn.disabled = false;
      });
  });

  function startEdit(id) {
    var r = records.find(function (r) { return r.id === id; });
    if (!r) return;
    recordIdInput.value = r.id;
    dateInput.value = r.harvestDate;
    cultureDaysInput.value = r.cultureDays;
    farmInput.value = r.farm;
    pondInput.value = r.pond;
    sizeInput.value = r.size;
    priceInput.value = r.price;
    stockingCountInput.value = r.stockingCount;
    speciesInput.value = r.species || "";
    larvaeSourceInput.value = r.larvaeSource || "";
    catchAmountInput.value = r.catchAmount;
    totalFeedInput.value = r.totalFeed;
    formTitle.textContent = "แก้ไขรายการ";
    submitBtn.textContent = "✓ บันทึกการแก้ไข";
    cancelEditBtn.classList.remove("hidden");
    updatePreview();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function deleteRecords(ids, confirmMessage) {
    if (ids.length === 0) return;
    if (!confirm(confirmMessage)) return;
    var updates = {};
    ids.forEach(function (id) { updates[id] = null; });
    recordsRef.update(updates).catch(function (error) {
      alert("ลบข้อมูลไม่สำเร็จ: " + error.message);
    });
  }

  function renderDatalists() {
    var localFarms = records.map(function (r) { return r.farm; }).filter(Boolean);
    var firestoreFarmNames = firestoreFarms.map(function (f) { return f.name; });
    var farms = Array.from(new Set(localFarms.concat(firestoreFarmNames)));
    farmListEl.innerHTML = farms.map(function (f) { return "<option value=\"" + escapeHtml(f) + "\">"; }).join("");

    var species = Array.from(new Set(records.map(function (r) { return r.species; }).filter(Boolean)));
    speciesListEl.innerHTML = species.map(function (s) { return "<option value=\"" + escapeHtml(s) + "\">"; }).join("");

    var larvaeSources = Array.from(new Set(records.map(function (r) { return r.larvaeSource; }).filter(Boolean)));
    larvaeSourceListEl.innerHTML = larvaeSources.map(function (s) { return "<option value=\"" + escapeHtml(s) + "\">"; }).join("");

    refreshPondOptions();
  }

  function refreshPondOptions() {
    var farmName = farmInput.value.trim();
    var matchedFarm = firestoreFarms.find(function (f) { return f.name === farmName; });

    var localPonds = records
      .filter(function (r) { return !farmName || r.farm === farmName; })
      .map(function (r) { return r.pond; })
      .filter(Boolean);

    var firestorePondNames = matchedFarm
      ? firestorePonds.filter(function (p) { return p.farmId === matchedFarm.id; }).map(function (p) { return p.name; })
      : [];

    var ponds = Array.from(new Set(localPonds.concat(firestorePondNames)));
    pondListEl.innerHTML = ponds.map(function (p) { return "<option value=\"" + escapeHtml(p) + "\">"; }).join("");
  }

  farmInput.addEventListener("input", function () {
    refreshPondOptions();
    sizeAutoFillHint.classList.add("hidden");
  });
  pondInput.addEventListener("change", fillLatestSizeForPond);
  sizeInput.addEventListener("input", function () { sizeAutoFillHint.classList.add("hidden"); });

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }

  function renderDelta(newVal, prevVal, higherIsBetter, digits, suffix) {
    if (newVal === null || prevVal === null || prevVal === undefined) return "";
    var diff = newVal - prevVal;
    if (Math.abs(diff) < Math.pow(10, -digits) / 2) return "";
    var improved = higherIsBetter ? diff > 0 : diff < 0;
    var arrow = diff > 0 ? "▲" : "▼";
    var sign = diff > 0 ? "+" : "";
    return "<span class=\"delta " + (improved ? "delta-up" : "delta-down") + "\">" +
      arrow + " " + sign + fmt(diff, digits) + (suffix || "") + " จากรอบก่อน</span>";
  }

  // Group our own harvest events into culture cycles: same farm + pond +
  // stocking date. Also tags each cycle with whether a matching "closures"
  // doc already exists in Firestore (synced), and the doc id it would use.
  function computeOwnCycles() {
    var cycles = {};
    records.forEach(function (r) {
      var key = cycleKey(r);
      if (!cycles[key]) {
        cycles[key] = { farm: r.farm, pond: r.pond, stockingDate: r.stockingDate, entries: [] };
      }
      cycles[key].entries.push(r);
    });

    var closuresById = {};
    firestoreClosures.forEach(function (doc) { closuresById[doc.id] = doc; });

    return Object.keys(cycles).map(function (key) {
      var c = cycles[key];
      var totalCatch = c.entries.reduce(function (s, r) { return s + r.catchAmount; }, 0);
      var totalFeed = Math.max.apply(null, c.entries.map(function (r) { return r.totalFeed; }));
      var totalValue = c.entries.reduce(function (s, r) { return s + r.catchAmount * r.price; }, 0);
      var maxDays = Math.max.apply(null, c.entries.map(function (r) { return r.cultureDays || 0; }));
      var stockingCount = Math.max.apply(null, c.entries.map(function (r) { return r.stockingCount || 0; }));
      var totalHarvestedCount = c.entries.reduce(function (s, r) { return s + calcHarvestedCount(r.catchAmount, r.size); }, 0);
      var lastEntry = c.entries.slice().sort(function (a, b) { return (a.harvestDate || "").localeCompare(b.harvestDate || ""); }).pop();
      c.totalCatch = totalCatch;
      c.totalFeed = totalFeed;
      c.totalValue = totalValue;
      c.maxDays = maxDays;
      c.stockingCount = stockingCount;
      c.totalHarvestedCount = totalHarvestedCount;
      c.lastEntry = lastEntry;
      c.fcr = calcFcr(totalFeed, totalCatch);
      c.survivalRate = calcSurvivalRate(stockingCount, totalHarvestedCount);
      c.avgPrice = totalCatch ? totalValue / totalCatch : 0;
      c.sortKey = c.stockingDate || (c.entries[0] && c.entries[0].harvestDate) || "";
      c.imported = false;

      var ref = closureDocRef(c.farm, c.pond);
      c.syncDocId = ref ? (ref.pondId + "__" + (c.stockingDate || "unknown")) : null;
      c.synced = !!(c.syncDocId && closuresById[c.syncDocId]);
      return c;
    });
  }

  // Firestore "closures" docs not already represented by one of our own
  // cycles above (read-only — no entries/edit/delete, just display).
  function computeImportedCycles(ownCycles) {
    var ownSyncIds = {};
    ownCycles.forEach(function (c) { if (c.syncDocId) ownSyncIds[c.syncDocId] = true; });

    return firestoreClosures
      .filter(function (doc) { return !ownSyncIds[doc.id]; })
      .map(function (doc) {
        var stockingDate = deriveStockingDate(doc.closeDate, doc.doc);
        return {
          id: doc.id,
          farm: doc.farmName || "",
          pond: doc.pondName || "",
          stockingDate: stockingDate,
          maxDays: doc.doc || 0,
          stockingCount: doc.releaseCount || 0,
          totalCatch: doc.weightKg || 0,
          totalHarvestedCount: doc.caughtCount || 0,
          totalFeed: doc.totalFeedKg || 0,
          avgPrice: doc.pricePerKg || 0,
          totalValue: doc.revenue || 0,
          fcr: (doc.fcr === undefined || doc.fcr === null) ? null : doc.fcr,
          survivalRate: (doc.survivalRatePct === undefined || doc.survivalRatePct === null) ? null : doc.survivalRatePct,
          lastEntry: { size: doc.sizeCount || 0, species: doc.species || "", larvaeSource: doc.hatchery || "", harvestDate: doc.closeDate || "" },
          entries: [],
          sortKey: stockingDate || doc.closeDate || "",
          imported: true,
          diseaseType: doc.diseaseType || null,
          note: doc.note || null
        };
      });
  }

  var pondCollapseState = {}; // group key ("farm||pond") -> true if collapsed
  var lastPondGroupKeys = [];
  var pondSortMode = "latest";
  var pondFarmFilter = "__all__"; // "__all__" or an exact farm name, set via the farm tabs

  function diseaseBadge(diseaseType) {
    return diseaseType ? "<span class=\"disease-badge\" title=\"บ่อนี้มีการแจ้งโรค/หมายเหตุจากระบบปิดบ่อ\">🦠 " + escapeHtml(diseaseType) + "</span>" : "";
  }

  function noteBadge(note) {
    return note ? "<span class=\"note-badge\" title=\"หมายเหตุจากระบบปิดบ่อ\">📝 " + escapeHtml(note) + "</span>" : "";
  }

  function speciesAbbrev(species) {
    if (!species) return "";
    if (species.indexOf("ขาว") !== -1) return "กุ้งขาว";
    if (species.indexOf("ดำ") !== -1) return "กุ้งดำ";
    return "";
  }

  function renderPondSummary() {
    var ownCycles = computeOwnCycles();
    var importedCycles = computeImportedCycles(ownCycles);
    var cycleList = ownCycles.concat(importedCycles);

    currentSessionCycleIds = new Set(cycleList.map(cycleUniqueId));

    // Group cycles by pond, then order each pond's cycles oldest -> newest for comparison.
    var pondGroups = {};
    cycleList.forEach(function (c) {
      var key = c.farm + "||" + c.pond;
      if (!pondGroups[key]) pondGroups[key] = { farm: c.farm, pond: c.pond, cycles: [], latestSortKey: "" };
      pondGroups[key].cycles.push(c);
      if (c.sortKey > pondGroups[key].latestSortKey) pondGroups[key].latestSortKey = c.sortKey;
    });

    var allKeys = Object.keys(pondGroups);

    var farmCounts = {};
    allKeys.forEach(function (key) {
      var farm = pondGroups[key].farm || "ไม่ระบุฟาร์ม";
      farmCounts[farm] = (farmCounts[farm] || 0) + 1;
    });
    var farmNames = Object.keys(farmCounts).sort(function (a, b) { return a.localeCompare(b, "th"); });
    if (pondFarmFilter !== "__all__" && !farmCounts[pondFarmFilter]) pondFarmFilter = "__all__";

    if (farmNames.length > 1) {
      pondFarmTabsEl.classList.remove("hidden");
      pondFarmTabsEl.innerHTML =
        "<button type=\"button\" class=\"farm-tab" + (pondFarmFilter === "__all__" ? " active" : "") + "\" data-farm=\"__all__\">ทั้งหมด <span class=\"farm-tab-count\">" + allKeys.length + " บ่อ</span></button>" +
        farmNames.map(function (farm) {
          return "<button type=\"button\" class=\"farm-tab" + (pondFarmFilter === farm ? " active" : "") + "\" data-farm=\"" + escapeHtml(farm) + "\">" + escapeHtml(farm) + " <span class=\"farm-tab-count\">" + farmCounts[farm] + " บ่อ</span></button>";
        }).join("");
    } else {
      pondFarmTabsEl.classList.add("hidden");
      pondFarmTabsEl.innerHTML = "";
    }

    var filteredKeys = pondFarmFilter === "__all__"
      ? allKeys
      : allKeys.filter(function (key) { return (pondGroups[key].farm || "ไม่ระบุฟาร์ม") === pondFarmFilter; });

    var pondKeys = filteredKeys.sort(function (a, b) {
      if (pondSortMode === "latest") {
        return pondGroups[b].latestSortKey.localeCompare(pondGroups[a].latestSortKey);
      }
      if (pondSortMode === "oldest") {
        return pondGroups[a].latestSortKey.localeCompare(pondGroups[b].latestSortKey);
      }
      return pondGroups[a].farm.localeCompare(pondGroups[b].farm) || pondGroups[a].pond.localeCompare(pondGroups[b].pond);
    });
    lastPondGroupKeys = pondKeys;

    if (pondKeys.length === 0) {
      pondSummaryEmptyEl.classList.remove("hidden");
      pondSummaryWrapEl.classList.add("hidden");
      pondSummaryBody.innerHTML = "";
      return;
    }
    pondSummaryEmptyEl.classList.add("hidden");
    pondSummaryWrapEl.classList.remove("hidden");

    pondSummaryBody.innerHTML = pondKeys.map(function (key) {
      var g = pondGroups[key];
      g.cycles.sort(function (a, b) { return a.sortKey.localeCompare(b.sortKey); });
      var collapsed = !!pondCollapseState[key];

      var pondIds = g.cycles.reduce(function (acc, c) {
        return c.imported ? acc : acc.concat(c.entries.map(function (r) { return r.id; }));
      }, []).join(",");
      var pondLabel = (g.farm || "ไม่ระบุฟาร์ม") + " · " + (g.pond || "ไม่ระบุบ่อ");
      var latest = g.cycles[g.cycles.length - 1];
      var groupSpeciesTag = speciesAbbrev(latest.lastEntry && latest.lastEntry.species);
      var groupHasNew = g.cycles.some(function (c) { return !seenCycleIdsAtStart.has(cycleUniqueId(c)); });
      var groupHasDisease = g.cycles.some(function (c) { return !!c.diseaseType; });
      var groupHasNote = g.cycles.some(function (c) { return !!c.note; });
      var collapsedPreview = collapsed
        ? "<span class=\"pond-collapsed-preview\">ปิดบ่อล่าสุด " + (latest.lastEntry && latest.lastEntry.harvestDate ? escapeHtml(formatShortThaiDate(latest.lastEntry.harvestDate)) : "-") +
          " · อัตรารอด " + (latest.survivalRate === null ? "-" : fmt(latest.survivalRate, 1) + "%") +
          " · FCR " + (latest.fcr === null ? "-" : fmt(latest.fcr, 2)) + "</span>"
        : "";

      var headerRow =
        "<tr class=\"pond-group-row\" data-group-key=\"" + escapeHtml(key) + "\">" +
          "<td colspan=\"14\">" +
            "<div class=\"pond-group-header\">" +
              "<span class=\"group-toggle-icon\">" + (collapsed ? "▸" : "▾") + "</span>" +
              "<h3>" + escapeHtml(pondLabel) + "</h3>" +
              (groupSpeciesTag ? "<span class=\"species-tag\">" + escapeHtml(groupSpeciesTag) + "</span>" : "") +
              (g.cycles.length > 1 ? "<span class=\"cycle-count-badge\">" + g.cycles.length + " รอบเลี้ยง</span>" : "") +
              (collapsed && groupHasNew ? "<span class=\"new-badge\" title=\"มีรอบเลี้ยงใหม่ในบ่อนี้\">ใหม่</span>" : "") +
              (collapsed && groupHasDisease ? diseaseBadge("มีรายงานโรค") : "") +
              (collapsed && groupHasNote ? noteBadge("มีหมายเหตุ") : "") +
              collapsedPreview +
              (pondIds ? "<button class=\"btn-icon danger pond-delete-btn\" data-action=\"delete-pond\" data-ids=\"" + pondIds + "\" data-label=\"" + escapeHtml(pondLabel) + "\" title=\"ลบบ่อนี้ทั้งหมด\">🗑️ ลบบ่อนี้</button>" : "") +
            "</div>" +
          "</td>" +
        "</tr>";

      if (collapsed) return headerRow;

      var cycleRows = g.cycles.map(function (c, index) {
        var prev = index > 0 ? g.cycles[index - 1] : null;
        var isLatest = index === g.cycles.length - 1;
        var isNew = !seenCycleIdsAtStart.has(cycleUniqueId(c));
        var fcrDelta = prev ? renderDelta(c.fcr, prev.fcr, false, 2, "") : "";
        var survivalDelta = prev ? renderDelta(c.survivalRate, prev.survivalRate, true, 1, "%") : "";
        var closeDate = c.lastEntry && c.lastEntry.harvestDate;
        var cycleLabel = closeDate ? "ปิด " + escapeHtml(formatShortThaiDate(closeDate)) : "ไม่ระบุวันปิดบ่อ";
        var stockingDateHint = c.stockingDate ? "<br><span class=\"close-date-hint\">ปล่อย " + escapeHtml(formatShortThaiDate(c.stockingDate)) + "</span>" : "";
        var cycleKeyStr = c.farm + "||" + c.pond + "||" + (c.stockingDate || "ไม่ระบุวันปล่อย");

        var actionsHtml;
        var statusHtml;
        if (c.imported) {
          statusHtml = "<span class=\"imported-badge\" title=\"ข้อมูลจากระบบปิดบ่อของอีกแอป (อ่านอย่างเดียว)\">📥 นำเข้า</span>";
          actionsHtml = "";
        } else {
          statusHtml = (isLatest && g.cycles.length > 1 ? "<span class=\"cycle-count-badge\">ล่าสุด</span> " : "") + (c.synced ? "✓ ซิงค์แล้ว" : "");
          var cycleIds = c.entries.map(function (r) { return r.id; }).join(",");
          var syncBtn = c.syncDocId
            ? (c.synced
              ? "<button class=\"btn-icon\" data-action=\"sync-closure\" data-cycle-key=\"" + escapeHtml(cycleKeyStr) + "\" title=\"อัปเดตข้อมูลที่ซิงค์ไว้ในระบบปิดบ่อ\">🔄</button>"
              : "<button class=\"btn-icon\" data-action=\"sync-closure\" data-cycle-key=\"" + escapeHtml(cycleKeyStr) + "\" title=\"ซิงค์สรุปยอดรอบนี้ไปที่ระบบปิดบ่อ\">📤</button>")
            : "";
          actionsHtml =
            syncBtn +
            "<button class=\"btn-icon\" data-action=\"edit-cycle\" data-id=\"" + c.lastEntry.id + "\" title=\"แก้ไขรายการล่าสุดของรอบนี้\">✏️</button>" +
            "<button class=\"btn-icon danger\" data-action=\"delete-cycle\" data-ids=\"" + cycleIds + "\" title=\"ลบข้อมูลรอบนี้\">🗑️</button>";
        }

        return (
          "<tr class=\"cycle-data-row" + (isLatest && g.cycles.length > 1 ? " is-latest" : "") + (c.imported ? " is-imported" : "") + (c.diseaseType ? " has-disease" : "") + "\">" +
            "<td>" + cycleLabel + (isNew ? " <span class=\"new-badge\" title=\"รอบเลี้ยงที่เพิ่งปรากฏใหม่\">ใหม่</span>" : "") + stockingDateHint + (c.diseaseType ? "<br>" + diseaseBadge(c.diseaseType) : "") + (c.note ? "<br>" + noteBadge(c.note) : "") + "</td>" +
            "<td>" + fmt(c.maxDays, 0) + " วัน</td>" +
            "<td>" + fmt(c.lastEntry.size, 1) + "</td>" +
            "<td>" + fmt(c.stockingCount, 0) + "</td>" +
            "<td>" + (c.lastEntry.species ? escapeHtml(c.lastEntry.species) : "-") + "</td>" +
            "<td>" + (c.lastEntry.larvaeSource ? escapeHtml(c.lastEntry.larvaeSource) : "-") + "</td>" +
            "<td>" + fmt(c.totalCatch, 2) + " กก.<br>(" + fmt(c.totalHarvestedCount, 0) + " ตัว)</td>" +
            "<td>" + fmt(c.totalFeed, 2) + "</td>" +
            "<td>" + fmt(c.avgPrice, 2) + "</td>" +
            "<td>" + fmt(c.totalValue, 2) + "</td>" +
            "<td><span class=\"fcr-badge " + survivalBadgeClass(c.survivalRate) + "\">" + (c.survivalRate === null ? "-" : fmt(c.survivalRate, 1) + "%") + "</span>" + survivalDelta + "</td>" +
            "<td><span class=\"fcr-badge " + fcrBadgeClass(c.fcr) + "\">" + (c.fcr === null ? "-" : fmt(c.fcr, 2)) + "</span>" + fcrDelta + "</td>" +
            "<td>" + statusHtml + "</td>" +
            "<td class=\"row-actions\">" + actionsHtml + "</td>" +
          "</tr>"
        );
      }).join("");

      return headerRow + cycleRows;
    }).join("");
  }

  pondSummaryBody.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-action]");
    if (btn) {
      var action = btn.getAttribute("data-action");
      if (action === "edit-cycle") {
        startEdit(btn.getAttribute("data-id"));
        return;
      }
      if (action === "sync-closure") {
        syncCycleToClosures(btn.getAttribute("data-cycle-key"));
        return;
      }
      var ids = btn.getAttribute("data-ids").split(",").filter(Boolean);
      if (action === "delete-cycle") {
        deleteRecords(ids, "ต้องการลบข้อมูลรอบเลี้ยงนี้หรือไม่? (" + ids.length + " รายการ)");
      } else if (action === "delete-pond") {
        var label = btn.getAttribute("data-label");
        deleteRecords(ids, "ต้องการลบข้อมูลทั้งหมดของบ่อ \"" + label + "\" หรือไม่? (" + ids.length + " รายการ ทุกรอบเลี้ยง) การลบนี้ไม่สามารถย้อนกลับได้");
      }
      return;
    }
    var groupRow = e.target.closest("tr.pond-group-row");
    if (groupRow) {
      var key = groupRow.getAttribute("data-group-key");
      pondCollapseState[key] = !pondCollapseState[key];
      renderPondSummary();
    }
  });

  pondCollapseAllBtn.addEventListener("click", function () {
    lastPondGroupKeys.forEach(function (key) { pondCollapseState[key] = true; });
    renderPondSummary();
  });

  pondExpandAllBtn.addEventListener("click", function () {
    lastPondGroupKeys.forEach(function (key) { pondCollapseState[key] = false; });
    renderPondSummary();
  });

  pondSortSelect.addEventListener("change", function () {
    pondSortMode = pondSortSelect.value;
    renderPondSummary();
  });

  pondFarmTabsEl.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-farm]");
    if (!btn) return;
    pondFarmFilter = btn.getAttribute("data-farm");
    renderPondSummary();
  });

  // Overall summary + stats are computed over closing CYCLES (our own cycles
  // plus cycles read in from the other app's Firestore "closures"), not raw
  // per-event records, so imported data is reflected here too — the two
  // sources only share cycle-level aggregates, not individual catch events.
  function computeAllCycles() {
    var ownCycles = computeOwnCycles();
    return ownCycles.concat(computeImportedCycles(ownCycles));
  }

  // Small good/ok/bad-colored graphics for ratio-style stats (survival %,
  // FCR) that read better as a shape than a bare number; everything else
  // in สรุปภาพรวม stays a plain stat tile. (SEVERITY_COLORS and
  // RING_CIRCUMFERENCE are declared near the top of the file — see there.)
  function severityColor(cls) {
    return SEVERITY_COLORS[cls] || "var(--muted)";
  }

  function renderRingStat(label, pct, valueText, cls) {
    var color = severityColor(cls);
    var arc = pct === null ? 0 : Math.max(0, Math.min(100, pct)) / 100 * RING_CIRCUMFERENCE;
    return (
      "<div class=\"stat stat-ring-tile\">" +
        "<div class=\"ring-wrap\">" +
          "<svg viewBox=\"0 0 40 40\" class=\"ring-svg\">" +
            "<circle cx=\"20\" cy=\"20\" r=\"16\" class=\"ring-track\"></circle>" +
            "<circle cx=\"20\" cy=\"20\" r=\"16\" class=\"ring-fill\" style=\"stroke:" + color + ";stroke-dasharray:" + arc.toFixed(2) + " " + RING_CIRCUMFERENCE.toFixed(2) + ";\"></circle>" +
          "</svg>" +
          "<div class=\"ring-center\" style=\"color:" + color + ";\">" + valueText + "</div>" +
        "</div>" +
        "<div class=\"stat-label\">" + label + "</div>" +
      "</div>"
    );
  }

  function renderMeterStat(label, value, digits, maxRef, cls) {
    var color = severityColor(cls);
    var pct = value === null ? 0 : Math.max(0, Math.min(1, value / maxRef)) * 100;
    return (
      "<div class=\"stat stat-meter-tile\">" +
        "<div class=\"stat-value\" style=\"color:" + color + ";\">" + (value === null ? "-" : fmt(value, digits)) + "</div>" +
        "<div class=\"rank-bar-track meter-track\"><div class=\"rank-bar-fill\" style=\"width:" + pct + "%;background:" + color + ";\"></div></div>" +
        "<div class=\"stat-label\">" + label + "</div>" +
      "</div>"
    );
  }

  function renderOverallSummary() {
    var allCycles = computeAllCycles();
    var pondKeys = new Set(allCycles.map(function (c) { return c.farm + "||" + c.pond; }));
    var totalCatch = allCycles.reduce(function (s, c) { return s + c.totalCatch; }, 0);
    var totalValue = allCycles.reduce(function (s, c) { return s + c.totalValue; }, 0);
    var totalFeed = allCycles.reduce(function (s, c) { return s + c.totalFeed; }, 0);
    var totalStocking = allCycles.reduce(function (s, c) { return s + (c.stockingCount || 0); }, 0);
    var totalHarvestedCount = allCycles.reduce(function (s, c) { return s + (c.totalHarvestedCount || 0); }, 0);
    var overallFcr = calcFcr(totalFeed, totalCatch);
    var overallSurvival = calcSurvivalRate(totalStocking, totalHarvestedCount);

    var stats = [
      { label: "จำนวนรอบเลี้ยง", value: allCycles.length },
      { label: "จำนวนบ่อที่บันทึก", value: pondKeys.size },
      { label: "จับรวมทั้งหมด (กก.)", value: fmt(totalCatch, 2) },
      { label: "อาหารรวมทั้งหมด (กก.)", value: fmt(totalFeed, 2) },
      { label: "มูลค่ารวม (บาท)", value: fmt(totalValue, 2) }
    ];

    overallSummaryEl.innerHTML =
      stats.map(function (s) {
        return "<div class=\"stat\"><div class=\"stat-value\">" + s.value + "</div><div class=\"stat-label\">" + s.label + "</div></div>";
      }).join("") +
      renderRingStat("อัตรารอดเฉลี่ยรวม", overallSurvival, overallSurvival === null ? "-" : fmt(overallSurvival, 1) + "%", survivalBadgeClass(overallSurvival)) +
      renderMeterStat("FCR เฉลี่ยรวม", overallFcr, 2, 3, fcrBadgeClass(overallFcr));
  }

  function formatMonthLabel(yyyyMM) {
    var parts = yyyyMM.split("-");
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (!y || !m || m < 1 || m > 12) return yyyyMM;
    return THAI_MONTHS[m - 1] + " " + (y + 543);
  }

  // "DD เดือนย่อ YY" (พ.ศ. 2 หลัก) — matches the date style shown in the
  // sister app's own ปิดบ่อ history, e.g. "02 ต.ค. 69".
  function formatShortThaiDate(dateStr) {
    if (!dateStr) return "";
    var parts = dateStr.split("-");
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (!y || !m || !d || m < 1 || m > 12) return dateStr;
    var beYear = y + 543;
    return pad2(d) + " " + THAI_MONTHS[m - 1] + " " + String(beYear).slice(-2);
  }

  function avgOf(list, getter) {
    var valid = list.map(getter).filter(function (v) { return v !== null && v !== undefined && !isNaN(v) && v > 0; });
    if (valid.length === 0) return null;
    return valid.reduce(function (s, v) { return s + v; }, 0) / valid.length;
  }

  // 20-point-wide bins, matching the sister app's ranges.
  var SURVIVAL_BUCKETS = [
    { label: "<30%", test: function (v) { return v < 30; } },
    { label: "30-49%", test: function (v) { return v >= 30 && v < 50; } },
    { label: "50-69%", test: function (v) { return v >= 50 && v < 70; } },
    { label: "70-89%", test: function (v) { return v >= 70 && v < 90; } },
    { label: "90%+", test: function (v) { return v >= 90; } }
  ];

  function sizeBucket(size) {
    if (size <= 40) return "≤40 ตัว/กก.";
    if (size <= 60) return "41-60 ตัว/กก.";
    if (size <= 80) return "61-80 ตัว/กก.";
    if (size <= 100) return "81-100 ตัว/กก.";
    if (size <= 150) return "101-150 ตัว/กก.";
    return "151+ ตัว/กก.";
  }

  function docBucket(days) {
    if (days < 60) return "<60 วัน";
    if (days < 80) return "60-79 วัน";
    if (days < 100) return "80-99 วัน";
    if (days < 120) return "100-119 วัน";
    return "120+ วัน";
  }

  function survivalBucketLabel(rate) {
    var b = SURVIVAL_BUCKETS.find(function (b) { return b.test(rate); });
    return b ? b.label : null;
  }

  function quarterBucket(dateStr) {
    var parts = String(dateStr).split("-");
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (!y || !m) return null;
    var q = Math.ceil(m / 3);
    return "ไตรมาส " + q + " (" + y + ")";
  }

  // Categorical breakdown: for each cycle that has a value, bucket it (via
  // bucketFn) and tally counts. % is of cycles that HAVE the field, not all
  // cycles, so an optional field with few entries still reads as 100%.
  // sortOrder (optional): a label array giving an explicit display order
  // (e.g. survival rate high -> low), instead of the default sort by count.
  function computeCategoryBuckets(cycles, getter, bucketFn, sortOrder) {
    var counts = {};
    var total = 0;
    cycles.forEach(function (c) {
      var raw = getter(c);
      if (raw === null || raw === undefined || raw === "" || raw === 0) return;
      var label = bucketFn ? bucketFn(raw) : raw;
      if (!label) return;
      counts[label] = (counts[label] || 0) + 1;
      total++;
    });
    var items = Object.keys(counts).map(function (label) {
      return { label: label, count: counts[label], pct: total ? (counts[label] / total) * 100 : 0 };
    });
    if (sortOrder) {
      items.sort(function (a, b) { return sortOrder.indexOf(a.label) - sortOrder.indexOf(b.label); });
    } else {
      items.sort(function (a, b) { return b.count - a.count || a.label.localeCompare(b.label); });
    }
    return items;
  }

  var summaryStatsCollapsed = false;

  // Unlike computeCategoryBuckets (counts cycles per bucket), this sums the
  // actual catch weight per bucket — "how much was actually caught", not
  // just "how common". bucketFn returns a label or a falsy value to skip
  // the cycle (e.g. missing size/closing date).
  function computeWeightShareBuckets(cycles, bucketFn) {
    var buckets = {};
    var total = 0;
    cycles.forEach(function (c) {
      var label = bucketFn(c);
      if (!label) return;
      if (!buckets[label]) buckets[label] = { weight: 0, count: 0 };
      buckets[label].weight += c.totalCatch || 0;
      buckets[label].count += 1;
      total += c.totalCatch || 0;
    });
    return Object.keys(buckets).map(function (label) {
      return { label: label, weight: buckets[label].weight, count: buckets[label].count, pct: total ? (buckets[label].weight / total) * 100 : 0 };
    }).sort(function (a, b) { return b.weight - a.weight; });
  }

  // Monthly catch share — same weight-bucketing idea, keyed by closing month.
  function computeMonthlyCatchBuckets(cycles) {
    return computeWeightShareBuckets(cycles, function (c) {
      var closeDate = c.lastEntry && c.lastEntry.harvestDate;
      return closeDate ? closeDate.slice(0, 7) : null;
    }).map(function (b) {
      return { label: formatMonthLabel(b.label), weight: b.weight, count: b.count, pct: b.pct };
    });
  }

  // Rank-based, not meaning-based: #1 gets the brand accent, #2 the amber
  // accent, everything past that fades to muted — same treatment for every
  // category (identity dimensions and value ranges alike).
  var RANK_COLORS = ["var(--primary)", "var(--accent)", "var(--muted)"];

  function rankColor(index) {
    return RANK_COLORS[Math.min(index, RANK_COLORS.length - 1)];
  }

  function renderSummaryStats(allCycles) {
    var pctValue = function (it) { return fmt(it.pct, 0) + "%"; };
    var weightValue = function (it) { return fmt(it.weight, 0) + " กก."; };

    var categories = [
      { title: "ชนิดกุ้ง", items: computeCategoryBuckets(allCycles, function (c) { return c.lastEntry && c.lastEntry.species; }) },
      { title: "ลูกกุ้งจากไหน (กุ้งขาว)", items: computeCategoryBuckets(allCycles.filter(function (c) { return speciesAbbrev(c.lastEntry && c.lastEntry.species) === "กุ้งขาว"; }), function (c) { return c.lastEntry && c.lastEntry.larvaeSource; }, canonicalLarvaeSource), noCap: true },
      { title: "ลูกกุ้งจากไหน (กุ้งดำ)", items: computeCategoryBuckets(allCycles.filter(function (c) { return speciesAbbrev(c.lastEntry && c.lastEntry.species) === "กุ้งดำ"; }), function (c) { return c.lastEntry && c.lastEntry.larvaeSource; }, canonicalLarvaeSource), noCap: true },
      { title: "ไซส์ที่จับส่วนใหญ่", items: computeCategoryBuckets(allCycles, function (c) { return c.lastEntry && c.lastEntry.size; }, sizeBucket) },
      { title: "อัตรารอดส่วนใหญ่", items: computeCategoryBuckets(allCycles, function (c) { return c.survivalRate; }, survivalBucketLabel, SURVIVAL_BUCKETS.map(function (b) { return b.label; }).reverse()) },
      { title: "อายุ (DOC) ส่วนใหญ่ที่จับ", items: computeCategoryBuckets(allCycles, function (c) { return c.maxDays; }, docBucket) },
      { title: "ช่วงไตรมาสที่ปิดบ่อ", items: computeCategoryBuckets(allCycles, function (c) { return c.lastEntry && c.lastEntry.harvestDate; }, quarterBucket) },
      { title: "สัดส่วนที่จับรายเดือน", items: computeMonthlyCatchBuckets(allCycles), formatValue: pctValue },
      { title: "เปรียบเทียบผลผลิตตามช่วงไซส์", items: computeWeightShareBuckets(allCycles, function (c) { var size = c.lastEntry && c.lastEntry.size; return size ? sizeBucket(size) : null; }), formatValue: weightValue },
      { title: "ไตรมาสที่จับได้มากที่สุด", items: computeWeightShareBuckets(allCycles, function (c) { var d = c.lastEntry && c.lastEntry.harvestDate; return d ? quarterBucket(d) : null; }), formatValue: weightValue }
    ];

    var MAX_VISIBLE_ITEMS = 5;

    summaryStatsBodyEl.innerHTML = categories.map(function (cat) {
      var formatValue = cat.formatValue || pctValue;
      var visibleItems = cat.noCap ? cat.items : cat.items.slice(0, MAX_VISIBLE_ITEMS);
      var restItems = cat.noCap ? [] : cat.items.slice(MAX_VISIBLE_ITEMS);
      var rowsHtml = cat.items.length
        ? visibleItems.map(function (it, index) {
            var color = rankColor(index);
            var valueText = formatValue(it);
            return (
              "<div class=\"rank-bar-row\" title=\"" + escapeHtml(it.label) + " — " + valueText + " (" + it.count + " รอบเลี้ยง)\">" +
                "<div class=\"rank-bar-row-label\">" +
                  "<span class=\"rank-bar-name\">" + escapeHtml(it.label) + "</span>" +
                  "<span class=\"rank-bar-value\">" + valueText + "<span class=\"rank-bar-count\">(" + it.count + ")</span></span>" +
                "</div>" +
                "<div class=\"rank-bar-track\"><div class=\"rank-bar-fill\" style=\"width:" + it.pct + "%;background:" + color + ";\"></div></div>" +
              "</div>"
            );
          }).join("")
        : "<p class=\"empty-state\">ไม่มีข้อมูล</p>";

      var moreHtml = "";
      if (restItems.length) {
        var restCount = restItems.reduce(function (sum, it) { return sum + it.count; }, 0);
        var restPct = restItems.reduce(function (sum, it) { return sum + it.pct; }, 0);
        var restTitle = restItems.map(function (it) { return it.label; }).join(", ");
        moreHtml =
          "<div class=\"rank-bar-more\" title=\"" + escapeHtml(restTitle) + "\">+" + restItems.length + " อื่นๆ · รวม " + fmt(restPct, 0) + "% (" + restCount + ")</div>";
      }

      return (
        "<div class=\"summary-stat-col\">" +
          "<h4 class=\"summary-stat-title\"><span class=\"summary-stat-marker\"></span>" + escapeHtml(cat.title) + "</h4>" +
          "<div class=\"rank-bar-list\">" + rowsHtml + "</div>" +
          moreHtml +
        "</div>"
      );
    }).join("");

    summaryStatsBodyEl.classList.toggle("hidden", summaryStatsCollapsed);
    summaryStatsToggleBtn.textContent = summaryStatsCollapsed ? "แสดงสถิติ" : "ซ่อนสถิติ";
  }

  summaryStatsToggleBtn.addEventListener("click", function () {
    summaryStatsCollapsed = !summaryStatsCollapsed;
    summaryStatsBodyEl.classList.toggle("hidden", summaryStatsCollapsed);
    summaryStatsToggleBtn.textContent = summaryStatsCollapsed ? "แสดงสถิติ" : "ซ่อนสถิติ";
  });

  function renderStats() {
    var allCycles = computeAllCycles();
    if (allCycles.length === 0) {
      summaryStatsBodyEl.innerHTML = "";
      summaryStatsBodyEl.classList.add("hidden");
      summaryStatsEmptyEl.classList.remove("hidden");
      summaryStatsToggleBtn.classList.add("hidden");
      return;
    }
    summaryStatsEmptyEl.classList.add("hidden");
    summaryStatsToggleBtn.classList.remove("hidden");

    var monthlyItems = computeMonthlyCatchBuckets(allCycles);
    var busiestMonthLabel = monthlyItems.length ? monthlyItems[0].label : null;

    var survivalValues = allCycles
      .map(function (c) { return c.survivalRate; })
      .filter(function (v) { return v !== null && v !== undefined; });

    var bucketCounts = SURVIVAL_BUCKETS.map(function (b) {
      return { label: b.label, count: survivalValues.filter(b.test).length };
    });
    var busiestBucket = bucketCounts.reduce(function (best, b) {
      return (!best || b.count > best.count) ? b : best;
    }, null);

    var avgCatch = avgOf(allCycles, function (c) { return c.totalCatch; });
    var avgValue = avgOf(allCycles, function (c) { return c.totalValue; });
    var avgDays = avgOf(allCycles, function (c) { return c.maxDays; });

    var quickStats = [
      { label: "เฉลี่ยจับต่อรอบ (กก.)", value: avgCatch === null ? "-" : fmt(avgCatch, 2) },
      { label: "เฉลี่ยมูลค่าต่อรอบ (บาท)", value: avgValue === null ? "-" : fmt(avgValue, 2) },
      { label: "เฉลี่ยวันเลี้ยงต่อรอบ (วัน)", value: avgDays === null ? "-" : fmt(avgDays, 0) },
      { label: "เดือนปิดบ่อมากที่สุด", value: busiestMonthLabel || "-" },
      { label: "อัตรารอดที่พบบ่อยที่สุด", value: (busiestBucket && busiestBucket.count > 0) ? busiestBucket.label : "-" }
    ];

    overallSummaryEl.insertAdjacentHTML("beforeend", quickStats.map(function (s) {
      return "<div class=\"stat\"><div class=\"stat-value\">" + s.value + "</div><div class=\"stat-label\">" + s.label + "</div></div>";
    }).join(""));

    renderSummaryStats(allCycles);
  }

  // Exports per closing CYCLE (own + imported from the other app), matching
  // what ปิดยอดต่อบ่อ shows — so it works even for users whose data is
  // entirely "นำเข้า" and never typed a record into this app directly.
  function exportCsv() {
    var allCycles = computeAllCycles();
    if (allCycles.length === 0) {
      alert("ยังไม่มีข้อมูลให้ส่งออก");
      return;
    }
    var header = ["ฟาร์ม", "บ่อ", "วันที่ปล่อย", "วันเลี้ยง(วัน)", "ไซส์ล่าสุด", "จำนวนปล่อย(ตัว)", "ชนิดกุ้ง", "ลูกกุ้งจากไหน", "จำนวนจับรวม(กก.)", "จำนวนจับรวม(ตัว)", "อาหารรวม(กก.)", "ราคาเฉลี่ย(บาท/กก.)", "มูลค่ารวม(บาท)", "อัตรารอด(%)", "FCR", "ที่มาของข้อมูล"];
    var rows = allCycles.map(function (c) {
      return [
        c.farm, c.pond, c.stockingDate || "", c.maxDays, c.lastEntry.size, c.stockingCount,
        c.lastEntry.species || "", c.lastEntry.larvaeSource || "",
        c.totalCatch, c.totalHarvestedCount.toFixed(0), c.totalFeed, c.avgPrice.toFixed(2), c.totalValue.toFixed(2),
        c.survivalRate === null ? "" : c.survivalRate.toFixed(1),
        c.fcr === null ? "" : c.fcr.toFixed(2),
        c.imported ? "นำเข้าจากอีกแอป" : "กรอกเอง"
      ];
    });
    var csv = "﻿" + [header].concat(rows).map(function (row) {
      return row.map(function (cell) {
        var s = String(cell === undefined || cell === null ? "" : cell);
        if (s.indexOf(",") !== -1 || s.indexOf("\"") !== -1) {
          s = "\"" + s.replace(/"/g, "\"\"") + "\"";
        }
        return s;
      }).join(",");
    }).join("\r\n");

    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "shrimp-harvest-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  exportCsvBtn.addEventListener("click", exportCsv);

  function beToCe(year) {
    return year > 2400 ? year - 543 : year;
  }

  function pad2(n) {
    return String(n).length < 2 ? "0" + n : String(n);
  }

  function parseDateFlexible(str) {
    str = (str || "").trim();
    if (!str) return null;

    var iso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (iso) {
      var isoYear = beToCe(parseInt(iso[1], 10));
      return isoYear + "-" + pad2(iso[2]) + "-" + pad2(iso[3]);
    }

    var dmy = str.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    if (dmy) {
      var day = dmy[1];
      var month = dmy[2];
      var yearRaw = dmy[3];
      var year = yearRaw.length === 2 ? 2000 + parseInt(yearRaw, 10) : parseInt(yearRaw, 10);
      year = beToCe(year);
      if (parseInt(month, 10) > 12) return null;
      return year + "-" + pad2(month) + "-" + pad2(day);
    }

    return null;
  }

  function parseNumberFlexible(str) {
    var cleaned = String(str === undefined || str === null ? "" : str).replace(/,/g, "").trim();
    if (cleaned === "") return NaN;
    return parseFloat(cleaned);
  }

  var BULK_FIELD_DEFS = [
    { key: "harvestDate", label: "วันที่จับ" },
    { key: "cultureDays", label: "จำนวนวันที่เลี้ยง" },
    { key: "farm", label: "ฟาร์ม" },
    { key: "pond", label: "บ่อ" },
    { key: "size", label: "ไซส์" },
    { key: "price", label: "ราคา" },
    { key: "stockingCount", label: "จำนวนปล่อย" },
    { key: "catchAmount", label: "จำนวนที่จับ" },
    { key: "totalFeed", label: "อาหารรวม" }
  ];
  var BULK_DEFAULT_MAP = { harvestDate: 0, cultureDays: 1, farm: 2, pond: 3, size: 4, price: 5, stockingCount: 6, catchAmount: 7, totalFeed: 8 };

  function detectFieldFromHeader(header) {
    var h = (header || "").toLowerCase().replace(/\s+/g, "");
    if (h.indexOf("วัน") !== -1) {
      if (h.indexOf("เลี้ยง") !== -1) return "cultureDays";
      if (h.indexOf("จับ") !== -1 || h.indexOf("เก็บ") !== -1 || h.indexOf("harvest") !== -1) return "harvestDate";
    }
    if (h.indexOf("ฟาร์ม") !== -1 || h.indexOf("farm") !== -1) return "farm";
    if (h.indexOf("บ่อ") !== -1 || h.indexOf("pond") !== -1) return "pond";
    if (h.indexOf("ไซส์") !== -1 || h.indexOf("ไซซ์") !== -1 || h.indexOf("ขนาด") !== -1 || h.indexOf("size") !== -1) return "size";
    if (h.indexOf("ราคา") !== -1 || h.indexOf("price") !== -1) return "price";
    if (h.indexOf("อาหาร") !== -1 || h.indexOf("feed") !== -1) return "totalFeed";
    if (h.indexOf("ลูกกุ้ง") !== -1 || h.indexOf("แหล่ง") !== -1 || h.indexOf("hatchery") !== -1 || h.indexOf("source") !== -1) return "larvaeSource";
    if (h.indexOf("ชนิด") !== -1 || h.indexOf("สายพันธุ์") !== -1 || h.indexOf("species") !== -1) return "species";
    if (h.indexOf("ปล่อย") !== -1 || h.indexOf("stock") !== -1) return "stockingCount";
    if (h.indexOf("จับ") !== -1 || h.indexOf("catch") !== -1) return "catchAmount";
    return null;
  }

  function buildBulkColumnMap(headerCells) {
    var map = {};
    headerCells.forEach(function (cellText, idx) {
      var field = detectFieldFromHeader(cellText);
      if (field && map[field] === undefined) map[field] = idx;
    });
    return map;
  }

  function processBulkRows(allRows) {
    allRows = allRows
      .map(function (cells) { return cells.map(function (c) { return (c === undefined || c === null ? "" : String(c)).trim(); }); })
      .filter(function (cells) { return cells.some(function (c) { return c !== ""; }); });

    if (allRows.length === 0) return { rows: [], headerError: null };

    var firstCells = allRows[0];
    var detectedMap = buildBulkColumnMap(firstCells);
    var matchedCount = Object.keys(detectedMap).length;
    var columnMap;
    var dataRows;

    if (matchedCount >= 6) {
      // First row looks like a header — match columns by their label text.
      var missing = BULK_FIELD_DEFS.filter(function (f) { return detectedMap[f.key] === undefined; });
      if (missing.length > 0) {
        return {
          rows: [],
          headerError: "ไม่พบคอลัมน์ในหัวตาราง: " + missing.map(function (f) { return f.label; }).join(", ") +
            " กรุณาตรวจสอบชื่อหัวข้อคอลัมน์ในแถวแรกแล้วลองใหม่"
        };
      }
      columnMap = detectedMap;
      dataRows = allRows.slice(1);
    } else {
      // No recognizable header — assume the fixed column order.
      columnMap = BULK_DEFAULT_MAP;
      dataRows = parseDateFlexible(firstCells[0]) === null ? allRows.slice(1) : allRows;
    }

    var minCols = Math.max.apply(null, Object.keys(columnMap).map(function (k) { return columnMap[k]; })) + 1;

    var rows = dataRows.map(function (cells, index) {
      var errors = [];

      if (cells.length < minCols) {
        errors.push("จำนวนคอลัมน์ไม่ครบ (ต้องมีอย่างน้อย " + minCols + " คอลัมน์ พบ " + cells.length + ")");
      }

      var harvestDate = parseDateFlexible(cells[columnMap.harvestDate]);
      var cultureDays = parseNumberFlexible(cells[columnMap.cultureDays]);
      var farm = (cells[columnMap.farm] || "").trim();
      var pond = (cells[columnMap.pond] || "").trim();
      var size = parseNumberFlexible(cells[columnMap.size]);
      var price = parseNumberFlexible(cells[columnMap.price]);
      var stockingCount = parseNumberFlexible(cells[columnMap.stockingCount]);
      var species = (cells[columnMap.species] || "").trim();
      var larvaeSource = (cells[columnMap.larvaeSource] || "").trim();
      var catchAmount = parseNumberFlexible(cells[columnMap.catchAmount]);
      var totalFeed = parseNumberFlexible(cells[columnMap.totalFeed]);

      if (!harvestDate) errors.push("วันที่จับไม่ถูกต้อง");
      if (isNaN(cultureDays) || cultureDays < 0) errors.push("จำนวนวันที่เลี้ยงไม่ถูกต้อง");
      if (!farm) errors.push("ไม่มีชื่อฟาร์ม");
      if (!pond) errors.push("ไม่มีชื่อบ่อ");
      if (isNaN(size) || size <= 0) errors.push("ไซส์ไม่ถูกต้อง");
      if (isNaN(price) || price < 0) errors.push("ราคาไม่ถูกต้อง");
      if (isNaN(stockingCount) || stockingCount <= 0) errors.push("จำนวนปล่อยไม่ถูกต้อง");
      if (isNaN(catchAmount) || catchAmount <= 0) errors.push("จำนวนที่จับไม่ถูกต้อง");
      if (isNaN(totalFeed) || totalFeed < 0) errors.push("อาหารรวมไม่ถูกต้อง");

      var stockingDate = errors.length === 0 ? deriveStockingDate(harvestDate, cultureDays) : null;

      return {
        rowNumber: index + 1,
        harvestDate: harvestDate,
        stockingDate: stockingDate,
        farm: farm,
        pond: pond,
        size: size,
        price: price,
        stockingCount: stockingCount,
        species: species,
        larvaeSource: larvaeSource,
        catchAmount: catchAmount,
        totalFeed: totalFeed,
        cultureDays: cultureDays,
        errors: errors,
        valid: errors.length === 0
      };
    });

    return { rows: rows, headerError: null };
  }

  function parseBulkText(text) {
    var lines = text.split(/\r\n|\r|\n/).filter(function (l) { return l.trim() !== ""; });
    if (lines.length === 0) return { rows: [], headerError: null };
    var delimiter = lines[0].indexOf("\t") !== -1 ? "\t" : ",";
    var allRows = lines.map(function (line) { return line.split(delimiter); });
    return processBulkRows(allRows);
  }

  function parseSheetFile(file) {
    var isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";

    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("อ่านไฟล์ไม่สำเร็จ")); };

      if (isCsv) {
        reader.onload = function () {
          try {
            resolve(parseBulkText(String(reader.result)));
          } catch (e) {
            reject(e);
          }
        };
        reader.readAsText(file);
        return;
      }

      reader.onload = function () {
        try {
          if (typeof XLSX === "undefined") {
            reject(new Error("ไม่สามารถโหลดตัวอ่านไฟล์ Excel ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่"));
            return;
          }
          var data = new Uint8Array(reader.result);
          var workbook = XLSX.read(data, { type: "array" });
          var sheet = workbook.Sheets[workbook.SheetNames[0]];
          var allRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
          resolve(processBulkRows(allRows));
        } catch (e) {
          reject(new Error("อ่านไฟล์ Excel ไม่สำเร็จ: " + e.message));
        }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  var bulkParsedRows = [];

  function renderBulkPreview(result) {
    var rows = result.rows;
    bulkParsedRows = rows;
    var validCount = rows.filter(function (r) { return r.valid; }).length;

    if (result.headerError) {
      bulkPreviewWrap.classList.add("hidden");
      bulkImportBtn.classList.add("hidden");
      bulkClearBtn.classList.remove("hidden");
      bulkSummaryEl.textContent = "⚠️ " + result.headerError;
      return;
    }

    if (rows.length === 0) {
      bulkPreviewWrap.classList.add("hidden");
      bulkImportBtn.classList.add("hidden");
      bulkClearBtn.classList.add("hidden");
      bulkSummaryEl.textContent = "ไม่พบข้อมูลที่วางเข้ามา";
      return;
    }

    bulkPreviewBody.innerHTML = rows.map(function (r) {
      var statusCell = r.valid
        ? "<span class=\"fcr-badge status-ok\">✅ ถูกต้อง</span>"
        : "<span class=\"fcr-badge status-bad\" title=\"" + escapeHtml(r.errors.join(", ")) + "\">❌ " + escapeHtml(r.errors[0]) + "</span>";
      return (
        "<tr>" +
        "<td>" + r.rowNumber + "</td>" +
        "<td>" + escapeHtml(r.harvestDate || "-") + "</td>" +
        "<td>" + escapeHtml(r.stockingDate || "-") + "</td>" +
        "<td>" + escapeHtml(r.farm || "-") + "</td>" +
        "<td>" + escapeHtml(r.pond || "-") + "</td>" +
        "<td>" + (isNaN(r.size) ? "-" : fmt(r.size, 1)) + "</td>" +
        "<td>" + (isNaN(r.price) ? "-" : fmt(r.price, 2)) + "</td>" +
        "<td>" + (isNaN(r.stockingCount) ? "-" : fmt(r.stockingCount, 0)) + "</td>" +
        "<td>" + (isNaN(r.catchAmount) ? "-" : fmt(r.catchAmount, 2)) + "</td>" +
        "<td>" + (isNaN(r.totalFeed) ? "-" : fmt(r.totalFeed, 2)) + "</td>" +
        "<td>" + (r.cultureDays === null ? "-" : fmt(r.cultureDays, 0)) + "</td>" +
        "<td>" + statusCell + "</td>" +
        "</tr>"
      );
    }).join("");

    bulkPreviewWrap.classList.remove("hidden");
    bulkClearBtn.classList.remove("hidden");
    bulkImportBtn.classList.remove("hidden");

    if (validCount > 0) {
      bulkSummaryEl.textContent = "พบ " + rows.length + " แถว — ถูกต้อง " + validCount + " แถว, ผิดพลาด " + (rows.length - validCount) + " แถว";
      bulkImportBtn.disabled = false;
      bulkImportBtn.textContent = "นำเข้า " + validCount + " รายการที่ถูกต้อง";
    } else {
      bulkSummaryEl.textContent = "⚠️ พบ " + rows.length + " แถว แต่ผิดพลาดทั้งหมด — ดูสถานะแต่ละแถวด้านล่าง แก้ไขข้อมูลแล้วกด \"ตรวจสอบข้อมูล\" ใหม่";
      bulkImportBtn.disabled = true;
      bulkImportBtn.textContent = "นำเข้า 0 รายการ";
    }
  }

  bulkPreviewBtn.addEventListener("click", function () {
    renderBulkPreview(parseBulkText(bulkTextarea.value));
  });

  bulkFileInput.addEventListener("change", function () {
    var file = bulkFileInput.files && bulkFileInput.files[0];
    if (!file) return;
    bulkSummaryEl.textContent = "กำลังอ่านไฟล์ " + file.name + " ...";
    parseSheetFile(file)
      .then(function (result) {
        bulkTextarea.value = "";
        renderBulkPreview(result);
      })
      .catch(function (error) {
        bulkPreviewWrap.classList.add("hidden");
        bulkImportBtn.classList.add("hidden");
        bulkClearBtn.classList.remove("hidden");
        bulkSummaryEl.textContent = "⚠️ " + error.message;
      })
      .finally(function () {
        bulkFileInput.value = "";
      });
  });

  bulkClearBtn.addEventListener("click", function () {
    bulkTextarea.value = "";
    bulkFileInput.value = "";
    bulkParsedRows = [];
    bulkPreviewWrap.classList.add("hidden");
    bulkImportBtn.classList.add("hidden");
    bulkClearBtn.classList.add("hidden");
    bulkSummaryEl.textContent = "";
  });

  bulkImportBtn.addEventListener("click", function () {
    var validRows = bulkParsedRows.filter(function (r) { return r.valid; });
    if (validRows.length === 0) return;

    var updates = {};
    validRows.forEach(function (r) {
      var id = recordsRef.push().key;
      updates[id] = {
        harvestDate: r.harvestDate,
        stockingDate: r.stockingDate,
        farm: r.farm,
        pond: r.pond,
        size: r.size,
        price: r.price,
        cultureDays: r.cultureDays,
        stockingCount: r.stockingCount,
        species: r.species,
        larvaeSource: r.larvaeSource,
        catchAmount: r.catchAmount,
        totalFeed: r.totalFeed
      };
    });

    bulkImportBtn.disabled = true;
    recordsRef.update(updates)
      .then(function () {
        bulkTextarea.value = "";
        bulkParsedRows = [];
        bulkPreviewWrap.classList.add("hidden");
        bulkImportBtn.classList.add("hidden");
        bulkClearBtn.classList.add("hidden");
        bulkSummaryEl.textContent = "นำเข้าสำเร็จ " + validRows.length + " รายการ";
      })
      .catch(function (error) {
        alert("นำเข้าข้อมูลไม่สำเร็จ: " + error.message);
      })
      .finally(function () {
        bulkImportBtn.disabled = false;
      });
  });

  function renderLarvaeAliasModal() {
    var rawBuckets = computeCategoryBuckets(computeAllCycles(), function (c) { return c.lastEntry && c.lastEntry.larvaeSource; });

    larvaeAliasRawListEl.innerHTML = rawBuckets.length
      ? rawBuckets.map(function (it) {
          var mappedTo = larvaeAliasMap[it.label];
          return (
            "<label class=\"alias-raw-item\">" +
              "<input type=\"checkbox\" value=\"" + escapeHtml(it.label) + "\">" +
              "<span class=\"alias-raw-name\">" + escapeHtml(it.label) + "</span>" +
              "<span class=\"alias-raw-count\">(" + it.count + ")</span>" +
              (mappedTo ? "<span class=\"alias-raw-mapped\">→ " + escapeHtml(mappedTo) + "</span>" : "") +
            "</label>"
          );
        }).join("")
      : "<p class=\"empty-state\">ยังไม่มีข้อมูลลูกกุ้งจากไหน</p>";

    var aliasRawNames = Object.keys(larvaeAliasMap);
    larvaeAliasExistingListEl.innerHTML = aliasRawNames.length
      ? aliasRawNames.map(function (raw) {
          return (
            "<div class=\"alias-existing-row\">" +
              "<span>" + escapeHtml(raw) + " → <strong>" + escapeHtml(larvaeAliasMap[raw]) + "</strong></span>" +
              "<button type=\"button\" class=\"btn-icon danger\" data-remove-alias=\"" + escapeHtml(raw) + "\" title=\"เลิกรวมชื่อนี้\">🗑️</button>" +
            "</div>"
          );
        }).join("")
      : "<p class=\"empty-state\">ยังไม่มีการรวมชื่อ</p>";
  }

  larvaeAliasManageBtn.addEventListener("click", function () {
    renderLarvaeAliasModal();
    larvaeAliasModalEl.classList.remove("hidden");
  });

  larvaeAliasCloseBtn.addEventListener("click", function () {
    larvaeAliasModalEl.classList.add("hidden");
  });

  larvaeAliasModalEl.addEventListener("click", function (e) {
    if (e.target === larvaeAliasModalEl) larvaeAliasModalEl.classList.add("hidden");
  });

  larvaeAliasMergeBtn.addEventListener("click", function () {
    var checked = Array.from(larvaeAliasRawListEl.querySelectorAll("input[type=checkbox]:checked")).map(function (el) { return el.value; });
    var canonicalName = larvaeAliasCanonicalInput.value.trim();
    if (!checked.length) {
      alert("กรุณาเลือกชื่อที่ต้องการรวมอย่างน้อย 1 ชื่อ");
      return;
    }
    if (!canonicalName) {
      alert("กรุณาระบุชื่อหลักที่จะใช้แสดงในสถิติ");
      return;
    }
    setLarvaeAlias(checked, canonicalName);
    larvaeAliasCanonicalInput.value = "";
  });

  larvaeAliasExistingListEl.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-remove-alias]");
    if (!btn) return;
    removeLarvaeAlias(btn.getAttribute("data-remove-alias"));
  });

  function renderAll() {
    renderDatalists();
    renderPondSummary();
    renderOverallSummary();
    renderStats();
  }

  updatePreview();
  renderAll();
  loadFirestoreCatalog();
  loadFirestoreClosures();
})();

