"use strict";

const FORBIDDEN_SHEET_CHARS = /[\\/?*\[\]:]/;
const RECENT_FOLDERS_KEY = "rka_recent_folders_v1";
const LAST_DRIVE_URL_KEY = "rka_last_gdrive_url_v1";
const SAVE_TARGET_KEY = "rka_save_target_v1";

const ICONS = {
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  folder: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
  eye: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>',
  download: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
  externalLink: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  trash: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
  x: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  folderOutput: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/><path d="M12 10v6"/><path d="m15 13-3 3-3-3"/></svg>',
};

const state = {
  baseDir: "",
  defaultOutputDir: "",
  workspaceFolders: [],
  recentFolders: [],
  docMode: "auto",
  saveTarget: "local",
  detectedDocType: "",
  detectedYear: "",
  outputManuallyEdited: false,
  isMixedTypes: false,
  items: [],
  customNames: {},
  history: [],
  filter: "all",
  search: "",
  isScanning: false,
  isProcessing: false,
  lastOutputPath: "",
  authPollTimer: null,
};

const els = {
  themeToggle: document.getElementById("theme-toggle"),
  modeBtns: Array.from(document.querySelectorAll(".btn-mode")),
  targetBtns: Array.from(document.querySelectorAll(".btn-target")),
  saveLocalPanel: document.getElementById("save-local-panel"),
  saveDrivePanel: document.getElementById("save-drive-panel"),
  inputDir: document.getElementById("input-dir"),
  folderChips: document.getElementById("folder-chips"),
  outputPath: document.getElementById("output-path"),
  tahunInput: document.getElementById("tahun-input"),
  gdriveAuthBadge: document.getElementById("gdrive-auth-badge"),
  gdriveAuthLinkWrap: document.getElementById("gdrive-auth-link-wrap"),
  btnGdriveLogin: document.getElementById("btn-gdrive-login"),
  btnGdriveLogout: document.getElementById("btn-gdrive-logout"),
  gdriveFolderUrl: document.getElementById("gdrive-folder-url"),
  gdriveStatus: document.getElementById("gdrive-status"),
  btnCheckGdrive: document.getElementById("btn-check-gdrive"),
  btnPickFolder: document.getElementById("btn-pick-folder"),
  btnPickOutput: document.getElementById("btn-pick-output"),
  btnOpenOutputDir: document.getElementById("btn-open-output-dir"),
  btnScan: document.getElementById("btn-scan"),
  btnProcess: document.getElementById("btn-process"),
  btnProcessLabel: document.getElementById("btn-process-label"),
  btnResetNames: document.getElementById("btn-reset-names"),
  btnRetryScan: document.getElementById("btn-retry-scan"),
  btnClearFilter: document.getElementById("btn-clear-filter"),
  optStandardize: document.getElementById("opt-standardize"),
  optWiden: document.getElementById("opt-widen"),
  optBacklink: document.getElementById("opt-backlink"),
  statusLive: document.getElementById("status-live"),
  feedbackBanner: document.getElementById("feedback-banner"),
  summarySection: document.getElementById("summary-section"),
  metricDoctypeTag: document.getElementById("metric-doctype-tag"),
  metricTotal: document.getElementById("metric-total"),
  metricSortNote: document.getElementById("metric-sort-note"),
  metricCount: document.getElementById("metric-count"),
  metricAnomaly: document.getElementById("metric-anomaly"),
  metricZero: document.getElementById("metric-zero"),
  searchInput: document.getElementById("search-input"),
  filterBtns: Array.from(document.querySelectorAll(".btn-filter")),
  stateLoading: document.getElementById("state-loading"),
  stateError: document.getElementById("state-error"),
  errorDetail: document.getElementById("error-detail"),
  stateEmpty: document.getElementById("state-empty"),
  emptyTitle: document.getElementById("empty-title"),
  emptyDesc: document.getElementById("empty-desc"),
  tableWrap: document.getElementById("table-wrap"),
  tbody: document.getElementById("rka-tbody"),
  historyEmpty: document.getElementById("history-empty"),
  historyTableWrap: document.getElementById("history-table-wrap"),
  historyTbody: document.getElementById("history-tbody"),
  historyDialog: document.getElementById("history-dialog"),
  btnCloseDialog: document.getElementById("btn-close-dialog"),
  dialogTitle: document.getElementById("dialog-title"),
  dialogSubtitle: document.getElementById("dialog-subtitle"),
  dialogMeta: document.getElementById("dialog-meta"),
  dialogThead: document.getElementById("dialog-thead"),
  dialogTbody: document.getElementById("dialog-tbody"),
  dialogFooter: document.getElementById("dialog-footer"),
};

function formatRupiah(num) {
  const value = Number(num || 0);
  return "Rp " + value.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function shortenFolderLabel(raw) {
  if (!raw) return "-";
  const base = String(raw).split(/[\\/]/).filter(Boolean).pop() || String(raw);
  const parenMatch = base.match(/Kertas Kerja Anggaran\s+([^)]+)\)/i);
  let label = parenMatch ? parenMatch[1].trim() : base;
  label = label.replace(/^RKA\s+Rincian\s+Belanja\s*/i, "").trim() || base;
  return label.length > 28 ? `${label.slice(0, 26)}...` : label;
}

function formatCompactDate(createdAt) {
  if (!createdAt) return "-";
  const m = String(createdAt).match(/^(\d{2}\/\d{2})\/\d{4}\s+(\d{2}:\d{2})$/);
  return m ? `${m[1]} ${m[2]}` : String(createdAt);
}

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  els.themeToggle.setAttribute("aria-pressed", String(next === "dark"));
  els.themeToggle.setAttribute("aria-label", next === "dark" ? "Ganti ke mode terang" : "Ganti ke mode gelap");
  els.themeToggle.title = next === "dark" ? "Mode terang" : "Mode gelap";
  els.themeToggle.innerHTML = next === "dark" ? ICONS.sun : ICONS.moon;
  try {
    localStorage.setItem("rka_theme", next);
  } catch {
    // Ignore storage restrictions
  }
}

function initTheme() {
  let saved = "light";
  try {
    saved = localStorage.getItem("rka_theme") || "light";
  } catch {
    saved = "light";
  }
  applyTheme(saved);
}

function loadSavedPrefs() {
  try {
    const rec = JSON.parse(localStorage.getItem(RECENT_FOLDERS_KEY) || "[]");
    if (Array.isArray(rec)) state.recentFolders = rec.slice(0, 3);
    const savedDrive = localStorage.getItem(LAST_DRIVE_URL_KEY) || "";
    if (savedDrive) els.gdriveFolderUrl.value = savedDrive;
    const savedTarget = localStorage.getItem(SAVE_TARGET_KEY) || "local";
    if (["local", "gdrive", "both"].includes(savedTarget)) {
      state.saveTarget = savedTarget;
    }
  } catch {
    state.recentFolders = [];
  }
}

function rememberFolder(dirPath) {
  if (!dirPath) return;
  const norm = dirPath.trim();
  const baseName = norm.split(/[\\/]/).filter(Boolean).pop() || norm;
  const filtered = state.recentFolders.filter((f) => f.input_dir.toLowerCase() !== norm.toLowerCase());
  state.recentFolders = [{ label: shortenFolderLabel(baseName), input_dir: norm }, ...filtered].slice(0, 3);
  try {
    localStorage.setItem(RECENT_FOLDERS_KEY, JSON.stringify(state.recentFolders));
  } catch {
    // Ignore storage restrictions
  }
  renderFolderChips();
}

function renderFolderChips() {
  const combined = [];
  const seen = new Set();
  for (const item of [...state.workspaceFolders, ...state.recentFolders]) {
    const key = item.input_dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
  }

  if (combined.length === 0) {
    els.folderChips.hidden = true;
    els.folderChips.innerHTML = "";
    return;
  }

  els.folderChips.hidden = false;
  els.folderChips.innerHTML = "";
  const activeDir = els.inputDir.value.trim().toLowerCase();

  for (const item of combined.slice(0, 3)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = item.input_dir.toLowerCase() === activeDir ? "btn-chip is-active" : "btn-chip";
    btn.title = item.input_dir;
    btn.innerHTML = `${ICONS.folder}<span></span>`;
    btn.querySelector("span").textContent = shortenFolderLabel(item.label || item.input_dir);
    btn.addEventListener("click", async () => {
      state.outputManuallyEdited = false;
      els.inputDir.value = item.input_dir;
      await scanFolder();
    });
    els.folderChips.appendChild(btn);
  }
}

function buildDynamicOutputFilename(docType, tahun) {
  const periode = docType === "penetapan" ? "Penetapan" : (docType === "perubahan" ? "Perubahan" : "RKA");
  const yr = (tahun || "").trim();
  return yr
    ? `Kertas Kerja Anggaran ${periode} ${yr} - Gabungan.xlsx`
    : `Kertas Kerja Anggaran ${periode} - Gabungan.xlsx`;
}

function syncOutputFilenameWithYear() {
  if (state.outputManuallyEdited || !state.detectedDocType) return;
  const current = els.outputPath.value.trim();
  const sepIdx = Math.max(current.lastIndexOf("\\"), current.lastIndexOf("/"));
  const dirPart = sepIdx >= 0 ? current.slice(0, sepIdx) : (state.defaultOutputDir || state.baseDir);
  const sep = dirPart.includes("\\") ? "\\" : (current.includes("/") ? "/" : "\\");
  const yr = els.tahunInput.value.trim() || state.detectedYear;
  const activeType = state.docMode !== "auto" ? state.docMode : state.detectedDocType;
  const fname = buildDynamicOutputFilename(activeType, yr);
  els.outputPath.value = dirPart ? `${dirPart}${sep}${fname}` : fname;
}

function getEffectiveSheetName(item) {
  const val = state.customNames[item.filename];
  return val !== undefined ? val : item.suggested_sheet_name;
}

function validateAllSheetNames() {
  const errors = {};
  const seen = new Map();

  for (const item of state.items) {
    const raw = getEffectiveSheetName(item).trim();
    if (!raw) {
      errors[item.filename] = "Nama wajib diisi.";
      continue;
    }
    if (raw.length > 31) {
      errors[item.filename] = `Maks. 31 (${raw.length}).`;
      continue;
    }
    if (FORBIDDEN_SHEET_CHARS.test(raw)) {
      errors[item.filename] = "Karakter tidak valid.";
      continue;
    }
    if (raw.toUpperCase() === "MENU") {
      errors[item.filename] = "Dipakai untuk MENU.";
      continue;
    }
    const key = raw.toLowerCase();
    if (seen.has(key)) {
      errors[item.filename] = "Nama sheet duplikat.";
      errors[seen.get(key)] = "Nama sheet duplikat.";
    } else {
      seen.set(key, item.filename);
    }
  }
  return errors;
}

function setSaveTarget(target) {
  const valid = ["local", "gdrive", "both"].includes(target) ? target : "local";
  state.saveTarget = valid;
  try {
    localStorage.setItem(SAVE_TARGET_KEY, valid);
  } catch {
    // Ignore storage restrictions
  }
  els.targetBtns.forEach((btn) => {
    const active = btn.dataset.target === valid;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  els.saveLocalPanel.hidden = valid === "gdrive";
  els.saveDrivePanel.hidden = valid === "local";
  updateProcessButtonState();
}

function updateCtaLabel() {
  if (state.saveTarget === "gdrive") {
    els.btnProcessLabel.textContent = "Simpan ke Drive";
  } else if (state.saveTarget === "both") {
    els.btnProcessLabel.textContent = "Simpan Lokal & Drive";
  } else {
    els.btnProcessLabel.textContent = "Gabungkan Excel";
  }
}

function updateProcessButtonState() {
  updateCtaLabel();
  const nameErrors = validateAllSheetNames();
  const hasErrors = Object.keys(nameErrors).length > 0;
  const mismatchError =
    state.docMode !== "auto" &&
    state.items.some((item) => item.doc_type !== state.docMode);
  const mixedAutoError = state.docMode === "auto" && state.isMixedTypes;
  const missingDriveUrl = state.saveTarget !== "local" && !els.gdriveFolderUrl.value.trim();

  els.btnProcess.disabled =
    state.isScanning ||
    state.isProcessing ||
    state.items.length === 0 ||
    hasErrors ||
    mismatchError ||
    mixedAutoError ||
    missingDriveUrl;

  if (hasErrors) {
    els.statusLive.textContent = "Perbaiki nama sheet bertanda merah.";
  } else if (mixedAutoError) {
    els.statusLive.textContent = "Folder berisi format campuran Penetapan & Perubahan.";
  } else if (mismatchError) {
    els.statusLive.textContent = `Mode ${state.docMode} tidak cocok dengan isi folder.`;
  } else if (missingDriveUrl && state.items.length > 0) {
    els.statusLive.textContent = "Tempel link folder Google Drive.";
  } else if (!state.isScanning && !state.isProcessing && state.items.length > 0) {
    els.statusLive.textContent = "";
  }
}

function showBanner(type, title, message, actionsHtml) {
  els.feedbackBanner.hidden = false;
  els.feedbackBanner.className = type === "error" ? "feedback-banner is-error" : "feedback-banner";
  els.feedbackBanner.innerHTML = "";

  const h3 = document.createElement("h3");
  h3.textContent = title;
  const p = document.createElement("p");
  p.textContent = message;
  els.feedbackBanner.appendChild(h3);
  els.feedbackBanner.appendChild(p);

  if (actionsHtml) {
    const wrap = document.createElement("div");
    wrap.className = "feedback-actions";
    wrap.innerHTML = actionsHtml;
    els.feedbackBanner.appendChild(wrap);

    const openBtn = wrap.querySelector("#btn-open-explorer");
    if (openBtn) {
      openBtn.addEventListener("click", () => openOutputFolder());
    }
  }
}

function hideBanner() {
  els.feedbackBanner.hidden = true;
  els.feedbackBanner.innerHTML = "";
}

function setRegisterView(viewName, errorMessage) {
  els.stateLoading.hidden = viewName !== "loading";
  els.stateError.hidden = viewName !== "error";
  els.stateEmpty.hidden = viewName !== "empty";
  els.tableWrap.hidden = viewName !== "table";

  if (viewName === "error") {
    els.errorDetail.textContent = errorMessage || "Gagal membaca folder.";
  }
}

function getFilteredItems() {
  const q = state.search.trim().toLowerCase();
  return state.items.filter((item) => {
    if (state.filter === "anomaly" && !item.is_ringkasan_paket) return false;
    if (state.filter === "zero" && !item.is_zero_budget) return false;
    if (!q) return true;
    const sheetName = getEffectiveSheetName(item).toLowerCase();
    return (
      item.kode_sub.toLowerCase().includes(q) ||
      item.nama_sub.toLowerCase().includes(q) ||
      item.filename.toLowerCase().includes(q) ||
      sheetName.includes(q)
    );
  });
}

function renderRows() {
  if (state.isScanning) {
    setRegisterView("loading");
    return;
  }

  if (state.items.length === 0) {
    els.summarySection.hidden = true;
    els.emptyTitle.textContent = "Pilih folder RKA untuk memindai";
    els.emptyDesc.textContent = "";
    els.btnClearFilter.hidden = true;
    setRegisterView("empty");
    updateProcessButtonState();
    return;
  }

  const filtered = getFilteredItems();
  if (filtered.length === 0) {
    els.emptyTitle.textContent = "Tidak ada sheet yang cocok";
    els.emptyDesc.textContent = "";
    els.btnClearFilter.hidden = false;
    setRegisterView("empty");
    updateProcessButtonState();
    return;
  }

  const nameErrors = validateAllSheetNames();
  els.tbody.innerHTML = "";

  filtered.forEach((item, idx) => {
    const tr = document.createElement("tr");
    const sheetVal = getEffectiveSheetName(item);
    const errText = nameErrors[item.filename] || "";
    const rowKey = item.index || (idx + 1);
    const rowNum = item.index_prefix || String(rowKey).padStart(2, "0");

    const tdNo = document.createElement("td");
    tdNo.className = "col-no tabular";
    tdNo.dataset.label = "No";
    tdNo.textContent = rowNum;

    const tdSheet = document.createElement("td");
    tdSheet.className = "col-sheet";
    tdSheet.dataset.label = "Link Sheet";

    const editWrap = document.createElement("div");
    editWrap.className = "sheet-edit-wrap";

    const inputId = `sheet-${rowKey}`;
    const label = document.createElement("label");
    label.className = "sr-only";
    label.setAttribute("for", inputId);
    label.textContent = `Nama sheet ${item.kode_sub || item.filename}`;

    const input = document.createElement("input");
    input.id = inputId;
    input.type = "text";
    input.maxLength = 31;
    input.value = sheetVal;
    input.className = errText ? "sheet-name-input has-error" : "sheet-name-input";

    const metaLine = document.createElement("div");
    metaLine.className = "sheet-meta-line";

    const charCount = document.createElement("span");
    charCount.className = "tabular";
    charCount.textContent = `${sheetVal.trim().length}/31`;

    const errSpan = document.createElement("span");
    errSpan.className = "sheet-err-msg";
    errSpan.textContent = errText;

    input.addEventListener("input", () => {
      state.customNames[item.filename] = input.value;
      const latestErrors = validateAllSheetNames();
      const rows = els.tbody.querySelectorAll("tr");
      rows.forEach((rowEl) => {
        const fn = rowEl.dataset.filename;
        if (!fn) return;
        const rowErr = latestErrors[fn] || "";
        const rowInput = rowEl.querySelector(".sheet-name-input");
        const rowErrSpan = rowEl.querySelector(".sheet-err-msg");
        const rowCountSpan = rowEl.querySelector(".sheet-meta-line span:first-child");
        if (rowInput) rowInput.classList.toggle("has-error", Boolean(rowErr));
        if (rowErrSpan) rowErrSpan.textContent = rowErr;
        if (rowCountSpan && rowInput) rowCountSpan.textContent = `${rowInput.value.trim().length}/31`;
      });
      updateProcessButtonState();
    });

    metaLine.appendChild(charCount);
    metaLine.appendChild(errSpan);
    editWrap.appendChild(label);
    editWrap.appendChild(input);
    editWrap.appendChild(metaLine);
    tdSheet.appendChild(editWrap);

    const tdSub = document.createElement("td");
    tdSub.className = "col-sub";
    tdSub.dataset.label = "Sub Kegiatan";

    const kodeSpan = document.createElement("span");
    kodeSpan.className = "sub-kode tabular";
    kodeSpan.textContent = item.kode_sub || "-";

    const namaSpan = document.createElement("span");
    namaSpan.className = "sub-nama";
    namaSpan.textContent = item.nama_sub || item.filename;

    tdSub.appendChild(kodeSpan);
    tdSub.appendChild(namaSpan);

    const tdPagu = document.createElement("td");
    tdPagu.className = "col-pagu tabular";
    tdPagu.dataset.label = "Pagu";
    const paguValue = item.doc_type === "penetapan" ? item.pagu_penetapan : item.pagu_sesudah;
    tdPagu.textContent = formatRupiah(paguValue);

    const tdStatus = document.createElement("td");
    tdStatus.className = "col-status";
    tdStatus.dataset.label = "Status";

    const badge = document.createElement("span");
    badge.className = "status-badge";
    if (item.status_code === "anomaly") badge.classList.add("is-anomaly");
    else if (item.status_code === "zero") badge.classList.add("is-zero");
    else if (item.doc_type === "penetapan") badge.classList.add("is-penetapan");
    badge.textContent = item.status_label;
    tdStatus.appendChild(badge);

    tr.dataset.filename = item.filename;
    tr.appendChild(tdNo);
    tr.appendChild(tdSheet);
    tr.appendChild(tdSub);
    tr.appendChild(tdPagu);
    tr.appendChild(tdStatus);
    els.tbody.appendChild(tr);
  });

  setRegisterView("table");
  updateProcessButtonState();
}

function renderDriveAuthStatus(auth) {
  if (!auth) return;
  if (auth.logged_in) {
    els.gdriveAuthBadge.className = "auth-badge is-ok";
    els.gdriveAuthBadge.textContent = auth.account
      ? `Drive: ${auth.account}`
      : "Drive: Terhubung";
    els.btnGdriveLogin.hidden = true;
    els.btnGdriveLogout.hidden = false;
    els.gdriveAuthLinkWrap.hidden = true;
    els.gdriveAuthLinkWrap.innerHTML = "";
    stopAuthPolling();
  } else {
    els.gdriveAuthBadge.className = "auth-badge is-off";
    els.gdriveAuthBadge.textContent = auth.login_in_progress
      ? "Drive: Menunggu login..."
      : "Drive: Belum login";
    els.btnGdriveLogin.hidden = false;
    els.btnGdriveLogin.disabled = !auth.cli_available || Boolean(auth.login_in_progress);
    els.btnGdriveLogout.hidden = true;
    if (auth.auth_url) {
      els.gdriveAuthLinkWrap.hidden = false;
      els.gdriveAuthLinkWrap.innerHTML = `<a href="${auth.auth_url}" target="_blank" rel="noopener noreferrer">Buka Login Google</a>`;
    } else {
      els.gdriveAuthLinkWrap.hidden = true;
      els.gdriveAuthLinkWrap.innerHTML = "";
    }
  }
}

function stopAuthPolling() {
  if (state.authPollTimer) {
    clearInterval(state.authPollTimer);
    state.authPollTimer = null;
  }
}

function startAuthPolling() {
  stopAuthPolling();
  state.authPollTimer = setInterval(async () => {
    try {
      const resp = await fetch("/api/gdrive-auth-status");
      const auth = await resp.json();
      renderDriveAuthStatus(auth);
      if (auth.logged_in) {
        els.gdriveStatus.className = "field-hint is-ok";
        els.gdriveStatus.textContent = `Terhubung sebagai ${auth.account || "akun Google Drive"}.`;
      }
    } catch {
      stopAuthPolling();
    }
  }, 2500);
}

async function loginGoogleDrive() {
  els.btnGdriveLogin.disabled = true;
  els.gdriveStatus.className = "field-hint";
  els.gdriveStatus.textContent = "Membuka halaman login Google...";
  try {
    const resp = await fetch("/api/gdrive-login", { method: "POST", body: "{}" });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || "Gagal memulai login Google Drive.");
    }
    if (data.already_logged_in) {
      const stResp = await fetch("/api/gdrive-auth-status");
      renderDriveAuthStatus(await stResp.json());
      els.gdriveStatus.className = "field-hint is-ok";
      els.gdriveStatus.textContent = `Terhubung sebagai ${data.account || "akun Google Drive"}.`;
      return;
    }
    if (data.auth_url) {
      els.gdriveAuthLinkWrap.hidden = false;
      els.gdriveAuthLinkWrap.innerHTML = `<a href="${data.auth_url}" target="_blank" rel="noopener noreferrer">Buka Login Google</a>`;
    }
    els.gdriveAuthBadge.textContent = "Drive: Menunggu login...";
    els.gdriveStatus.textContent = "Selesaikan otorisasi pada tab Google.";
    startAuthPolling();
  } catch (err) {
    els.gdriveStatus.className = "field-hint is-err";
    els.gdriveStatus.textContent = err.message;
    els.btnGdriveLogin.disabled = false;
  }
}

async function logoutGoogleDrive() {
  els.btnGdriveLogout.disabled = true;
  try {
    await fetch("/api/gdrive-logout", { method: "POST", body: "{}" });
    const stResp = await fetch("/api/gdrive-auth-status");
    renderDriveAuthStatus(await stResp.json());
    els.gdriveStatus.className = "field-hint";
    els.gdriveStatus.textContent = "Akun Drive telah keluar.";
  } finally {
    els.btnGdriveLogout.disabled = false;
  }
}

async function scanFolder() {
  const inputDir = els.inputDir.value.trim();
  const outputPath = els.outputPath.value.trim();
  if (!inputDir) {
    renderRows();
    return;
  }

  hideBanner();
  state.isScanning = true;
  els.btnScan.disabled = true;
  els.btnProcess.disabled = true;
  els.statusLive.textContent = "Memindai folder...";
  setRegisterView("loading");

  try {
    const resp = await fetch("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input_dir: inputDir,
        output_path: outputPath,
        doc_mode: state.docMode,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || "Gagal memindai folder.");
    }

    state.items = data.items || [];
    state.customNames = {};
    state.detectedDocType = data.detected_doc_type || "";
    state.detectedYear = data.tahun_anggaran || "";
    state.isMixedTypes = Boolean(data.is_mixed_types);

    els.tahunInput.value = state.detectedYear;
    if (!state.outputManuallyEdited && data.suggested_output_path) {
      els.outputPath.value = data.suggested_output_path;
    }

    if (state.items.length > 0) {
      rememberFolder(data.input_dir || inputDir);
    }

    els.summarySection.hidden = state.items.length === 0;
    els.metricCount.textContent = String(data.file_count || 0);
    els.metricAnomaly.textContent = String(data.anomaly_count || 0);
    els.metricZero.textContent = String(data.zero_count || 0);

    const isPenetapan = state.detectedDocType === "penetapan";
    const totalShown = isPenetapan ? data.total_pagu_penetapan : data.total_pagu_sesudah;
    els.metricTotal.textContent = formatRupiah(totalShown || 0);

    const tahun = state.detectedYear ? ` ${state.detectedYear}` : "";
    if (isPenetapan) {
      els.metricDoctypeTag.className = "type-pill is-penetapan";
      els.metricDoctypeTag.textContent = `Penetapan${tahun}`;
    } else if (state.detectedDocType === "perubahan") {
      els.metricDoctypeTag.className = "type-pill is-perubahan";
      els.metricDoctypeTag.textContent = `Perubahan${tahun}`;
    } else {
      els.metricDoctypeTag.className = "type-pill is-mixed";
      els.metricDoctypeTag.textContent = "Campuran";
    }
    els.metricSortNote.textContent = `${data.file_count || 0} sub kegiatan`;

    if (state.isMixedTypes) {
      showBanner(
        "error",
        "Format dokumen campuran",
        `Terdapat ${data.penetapan_count} file Penetapan dan ${data.perubahan_count} file Perubahan.`,
        ""
      );
    }

    state.isScanning = false;
    renderRows();
  } catch (err) {
    state.isScanning = false;
    state.items = [];
    state.detectedDocType = "";
    state.detectedYear = "";
    state.isMixedTypes = false;
    els.summarySection.hidden = true;
    els.statusLive.textContent = "Pemindaian gagal.";
    setRegisterView("error", err.message);
    updateProcessButtonState();
  } finally {
    els.btnScan.disabled = false;
  }
}

async function checkGdriveFolder() {
  const folderUrl = els.gdriveFolderUrl.value.trim();
  if (!folderUrl) {
    els.gdriveStatus.className = "field-hint";
    els.gdriveStatus.textContent = "";
    return;
  }
  els.btnCheckGdrive.disabled = true;
  els.gdriveStatus.className = "field-hint";
  els.gdriveStatus.textContent = "Memeriksa folder...";
  try {
    const resp = await fetch("/api/gdrive-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder_url: folderUrl }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || "Folder tidak dapat diakses.");
    }
    els.gdriveStatus.className = "field-hint is-ok";
    els.gdriveStatus.textContent = `Folder siap: ${data.folder_name}`;
  } catch (err) {
    els.gdriveStatus.className = "field-hint is-err";
    els.gdriveStatus.textContent = err.message;
  } finally {
    els.btnCheckGdrive.disabled = false;
  }
}

async function processWorkbook() {
  const nameErrors = validateAllSheetNames();
  if (Object.keys(nameErrors).length > 0) {
    updateProcessButtonState();
    return;
  }

  const inputDir = els.inputDir.value.trim();
  const outputPath = els.outputPath.value.trim();
  const useDrive = state.saveTarget !== "local";
  const gdriveFolderUrl = useDrive ? els.gdriveFolderUrl.value.trim() : "";
  const overrideTahun = els.tahunInput.value.trim();
  const sheetNamesPayload = {};
  for (const item of state.items) {
    sheetNamesPayload[item.filename] = getEffectiveSheetName(item).trim();
  }

  hideBanner();
  state.isProcessing = true;
  els.btnProcess.disabled = true;
  els.btnScan.disabled = true;
  els.statusLive.textContent = state.saveTarget === "local"
    ? "Menggabungkan ke Excel..."
    : "Menggabungkan & mengunggah ke Drive...";

  try {
    const resp = await fetch("/api/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input_dir: inputDir,
        output_path: outputPath,
        sheet_names: sheetNamesPayload,
        doc_mode: state.docMode,
        override_tahun: overrideTahun,
        save_target: state.saveTarget,
        gdrive_folder_url: gdriveFolderUrl,
        options: {
          standardize_headers: els.optStandardize.checked,
          auto_widen_numbers: els.optWiden.checked,
          include_back_link: els.optBacklink.checked,
        },
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || "Gagal memproses dokumen RKA.");
    }

    state.lastOutputPath = data.output_path || "";
    els.statusLive.textContent = `Selesai (${data.sheet_count} sheet).`;
    const totalValue = data.doc_type === "penetapan" ? data.total_pagu_penetapan : data.total_pagu_sesudah;

    const actionParts = [];
    if (data.gdrive && data.gdrive.ok && data.gdrive.spreadsheet_url) {
      actionParts.push(
        `<a class="btn btn-primary btn-sm" href="${data.gdrive.spreadsheet_url}" target="_blank" rel="noopener noreferrer">${ICONS.externalLink}<span>Buka Sheets</span></a>`
      );
    }
    if (data.local_saved && data.output_path) {
      const encodedPath = encodeURIComponent(data.output_path);
      actionParts.push(
        `<a class="btn btn-secondary btn-sm" href="/api/download?path=${encodedPath}" download>${ICONS.download}<span>Unduh Excel</span></a>`
      );
      actionParts.push(
        `<button id="btn-open-explorer" type="button" class="btn btn-secondary btn-sm">${ICONS.folderOutput}<span>Buka Folder</span></button>`
      );
    }

    let summaryText = `Total: ${formatRupiah(totalValue)}`;
    if (data.local_saved && data.output_path) {
      const fileNameOnly = data.output_path.split(/[\\/]/).pop();
      summaryText = `${fileNameOnly} | ${summaryText}`;
    }
    let bannerTitle = `Selesai: ${data.sheet_count} sheet`;
    if (data.gdrive && data.gdrive.error) {
      summaryText += ` | Catatan Drive: ${data.gdrive.error}`;
    }

    showBanner("success", bannerTitle, summaryText, actionParts.join(""));
    await loadHistory();
  } catch (err) {
    els.statusLive.textContent = "Penggabungan gagal.";
    showBanner("error", "Penggabungan gagal", err.message, "");
  } finally {
    state.isProcessing = false;
    els.btnScan.disabled = false;
    updateProcessButtonState();
  }
}

async function loadHistory() {
  try {
    const resp = await fetch("/api/history");
    const data = await resp.json();
    state.history = Array.isArray(data.entries) ? data.entries : [];
    renderHistory();
  } catch {
    state.history = [];
    renderHistory();
  }
}

function formatTargetLabel(target) {
  if (target === "gdrive") return "Drive";
  if (target === "both") return "Lokal + Drive";
  return "Lokal";
}

function renderHistory() {
  const entries = state.history || [];
  els.historyEmpty.hidden = entries.length > 0;
  els.historyTableWrap.hidden = entries.length === 0;
  els.historyTbody.innerHTML = "";

  for (const entry of entries) {
    const tr = document.createElement("tr");

    const tdSource = document.createElement("td");
    tdSource.dataset.label = "Sumber";
    const mainSrc = document.createElement("span");
    mainSrc.className = "hist-main";
    mainSrc.textContent = shortenFolderLabel(entry.folder_name || entry.input_dir);
    mainSrc.title = entry.input_dir || entry.folder_name || "";
    const subSrc = document.createElement("span");
    subSrc.className = "hist-sub";
    subSrc.textContent = `${formatCompactDate(entry.created_at)} | ${entry.sheet_count || 0} sheet`;
    subSrc.title = [entry.created_at, entry.output_filename].filter(Boolean).join(" - ");
    tdSource.appendChild(mainSrc);
    tdSource.appendChild(subSrc);

    const tdPeriod = document.createElement("td");
    tdPeriod.dataset.label = "Periode";
    const isPenetapan = entry.doc_type === "penetapan";
    const badge = document.createElement("span");
    badge.className = isPenetapan ? "status-badge is-penetapan" : "status-badge";
    const pName = isPenetapan ? "Penetapan" : "Perubahan";
    badge.textContent = entry.tahun_anggaran ? `${pName} ${entry.tahun_anggaran}` : pName;
    tdPeriod.appendChild(badge);

    const tdPagu = document.createElement("td");
    tdPagu.dataset.label = "Pagu";
    const valShown = isPenetapan ? entry.total_pagu_penetapan : entry.total_pagu_sesudah;
    const mainPagu = document.createElement("span");
    mainPagu.className = "hist-main tabular";
    mainPagu.textContent = formatRupiah(valShown || 0);
    const subTarget = document.createElement("span");
    subTarget.className = "hist-sub";
    subTarget.textContent = formatTargetLabel(entry.save_target);
    tdPagu.appendChild(mainPagu);
    tdPagu.appendChild(subTarget);

    const tdAct = document.createElement("td");
    tdAct.className = "col-hist-actions";
    tdAct.dataset.label = "Aksi";
    const actWrap = document.createElement("div");
    actWrap.className = "hist-actions";

    const btnView = document.createElement("button");
    btnView.type = "button";
    btnView.className = "btn btn-secondary btn-icon";
    btnView.setAttribute("aria-label", "Lihat data hasil");
    btnView.title = "Lihat data";
    btnView.innerHTML = ICONS.eye;
    btnView.addEventListener("click", () => openHistoryDialog(entry));
    actWrap.appendChild(btnView);

    if (entry.local_saved && entry.output_path) {
      const dl = document.createElement("a");
      dl.className = "btn btn-secondary btn-icon";
      dl.href = `/api/download?path=${encodeURIComponent(entry.output_path)}`;
      dl.setAttribute("download", "");
      dl.setAttribute("aria-label", "Unduh file Excel");
      dl.title = "Unduh Excel";
      dl.innerHTML = ICONS.download;
      actWrap.appendChild(dl);
    }

    if (entry.gdrive && entry.gdrive.spreadsheet_url) {
      const gl = document.createElement("a");
      gl.className = "btn btn-secondary btn-icon";
      gl.href = entry.gdrive.spreadsheet_url;
      gl.target = "_blank";
      gl.rel = "noopener noreferrer";
      gl.setAttribute("aria-label", "Buka Google Sheets");
      gl.title = "Buka Google Sheets";
      gl.innerHTML = ICONS.externalLink;
      actWrap.appendChild(gl);
    }

    const btnDel = document.createElement("button");
    btnDel.type = "button";
    btnDel.className = "btn btn-danger-ghost btn-icon";
    btnDel.setAttribute("aria-label", "Hapus riwayat");
    btnDel.title = "Hapus riwayat";
    btnDel.innerHTML = ICONS.trash;
    btnDel.addEventListener("click", () => deleteHistoryEntry(entry.id));
    actWrap.appendChild(btnDel);

    tdAct.appendChild(actWrap);

    tr.appendChild(tdSource);
    tr.appendChild(tdPeriod);
    tr.appendChild(tdPagu);
    tr.appendChild(tdAct);
    els.historyTbody.appendChild(tr);
  }
}

async function deleteHistoryEntry(entryId) {
  if (!entryId) return;
  try {
    const resp = await fetch(`/api/history?id=${encodeURIComponent(entryId)}`, { method: "DELETE" });
    const data = await resp.json();
    if (resp.ok && Array.isArray(data.entries)) {
      state.history = data.entries;
      renderHistory();
    }
  } catch {
    // Keep existing list on transient error
  }
}

function openHistoryDialog(entry) {
  const isPenetapan = entry.doc_type === "penetapan";
  const pLabel = isPenetapan ? "Penetapan" : "Perubahan";
  const yr = entry.tahun_anggaran ? ` ${entry.tahun_anggaran}` : "";
  els.dialogTitle.textContent = `RKA ${pLabel}${yr}`;
  els.dialogSubtitle.textContent = `${entry.created_at || ""} | ${shortenFolderLabel(entry.folder_name || entry.input_dir)}`;

  els.dialogMeta.innerHTML = "";
  const metaParts = [
    `<strong>Simpan:</strong> ${formatTargetLabel(entry.save_target)}`,
    `<strong>Sheet:</strong> ${entry.sheet_count || 0}`,
  ];
  if (isPenetapan) {
    metaParts.push(`<strong>Total:</strong> <span class="tabular">${formatRupiah(entry.total_pagu_penetapan)}</span>`);
  } else {
    metaParts.push(`<strong>Sebelum:</strong> <span class="tabular">${formatRupiah(entry.total_pagu_sebelum)}</span>`);
    metaParts.push(`<strong>Sesudah:</strong> <span class="tabular">${formatRupiah(entry.total_pagu_sesudah)}</span>`);
    metaParts.push(`<strong>Selisih:</strong> <span class="tabular">${formatRupiah(entry.total_selisih)}</span>`);
  }
  for (const html of metaParts) {
    const span = document.createElement("span");
    span.innerHTML = html;
    els.dialogMeta.appendChild(span);
  }

  if (isPenetapan) {
    els.dialogThead.innerHTML =
      "<tr><th>No</th><th>Kode</th><th>Sub Kegiatan</th><th>Link Sheet</th><th class='num'>Pagu</th></tr>";
  } else {
    els.dialogThead.innerHTML =
      "<tr><th>No</th><th>Kode</th><th>Sub Kegiatan</th><th>Link Sheet</th><th class='num'>Sebelum</th><th class='num'>Sesudah</th><th class='num'>Selisih</th></tr>";
  }

  els.dialogTbody.innerHTML = "";
  const items = Array.isArray(entry.items) ? entry.items : [];
  for (const it of items) {
    const tr = document.createElement("tr");
    const tdNo = document.createElement("td");
    tdNo.textContent = String(it.no || "");
    const tdKode = document.createElement("td");
    tdKode.className = "tabular";
    tdKode.textContent = it.kode_sub || "-";
    const tdNama = document.createElement("td");
    tdNama.textContent = it.nama_sub || "-";
    const tdSheet = document.createElement("td");
    tdSheet.textContent = it.sheet_name || "-";
    tr.appendChild(tdNo);
    tr.appendChild(tdKode);
    tr.appendChild(tdNama);
    tr.appendChild(tdSheet);

    if (isPenetapan) {
      const tdPagu = document.createElement("td");
      tdPagu.className = "num tabular";
      tdPagu.textContent = formatRupiah(it.pagu_penetapan);
      tr.appendChild(tdPagu);
    } else {
      const tdSeb = document.createElement("td");
      tdSeb.className = "num tabular";
      tdSeb.textContent = formatRupiah(it.pagu_sebelum);
      const tdSes = document.createElement("td");
      tdSes.className = "num tabular";
      tdSes.textContent = formatRupiah(it.pagu_sesudah);
      const tdDiff = document.createElement("td");
      tdDiff.className = "num tabular";
      tdDiff.textContent = formatRupiah(it.selisih);
      tr.appendChild(tdSeb);
      tr.appendChild(tdSes);
      tr.appendChild(tdDiff);
    }
    els.dialogTbody.appendChild(tr);
  }

  els.dialogFooter.innerHTML = "";
  if (entry.local_saved && entry.output_path) {
    const dl = document.createElement("a");
    dl.className = "btn btn-secondary btn-sm";
    dl.href = `/api/download?path=${encodeURIComponent(entry.output_path)}`;
    dl.setAttribute("download", "");
    dl.innerHTML = `${ICONS.download}<span>Unduh Excel</span>`;
    els.dialogFooter.appendChild(dl);
  }
  if (entry.gdrive && entry.gdrive.spreadsheet_url) {
    const gl = document.createElement("a");
    gl.className = "btn btn-primary btn-sm";
    gl.href = entry.gdrive.spreadsheet_url;
    gl.target = "_blank";
    gl.rel = "noopener noreferrer";
    gl.innerHTML = `${ICONS.externalLink}<span>Buka Sheets</span>`;
    els.dialogFooter.appendChild(gl);
  }
  const btnClose = document.createElement("button");
  btnClose.type = "button";
  btnClose.className = "btn btn-secondary btn-sm";
  btnClose.innerHTML = `${ICONS.x}<span>Tutup</span>`;
  btnClose.addEventListener("click", () => els.historyDialog.close());
  els.dialogFooter.appendChild(btnClose);

  if (typeof els.historyDialog.showModal === "function") {
    els.historyDialog.showModal();
  }
}

async function openOutputFolder(explicitPath) {
  const targetPath = explicitPath || state.lastOutputPath || els.outputPath.value.trim() || state.defaultOutputDir;
  try {
    const resp = await fetch("/api/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ output_path: targetPath }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      showBanner("error", "Gagal membuka folder", data.error || "Folder belum tersedia.", "");
    }
  } catch (err) {
    showBanner("error", "Gagal membuka folder", err.message, "");
  }
}

async function pickFolder() {
  els.btnPickFolder.disabled = true;
  try {
    const resp = await fetch("/api/pick-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initial_dir: els.inputDir.value.trim() }),
    });
    const data = await resp.json();
    if (resp.ok && data.path) {
      state.outputManuallyEdited = false;
      els.inputDir.value = data.path;
      await scanFolder();
    }
  } finally {
    els.btnPickFolder.disabled = false;
  }
}

async function pickOutputFile() {
  els.btnPickOutput.disabled = true;
  try {
    const resp = await fetch("/api/pick-output", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initial_path: els.outputPath.value.trim() }),
    });
    const data = await resp.json();
    if (resp.ok && data.path) {
      state.outputManuallyEdited = true;
      els.outputPath.value = data.path;
    }
  } finally {
    els.btnPickOutput.disabled = false;
  }
}

function bindEvents() {
  els.themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  els.modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.docMode = btn.dataset.mode || "auto";
      els.modeBtns.forEach((other) => {
        const active = other === btn;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-pressed", String(active));
      });
      syncOutputFilenameWithYear();
      updateProcessButtonState();
    });
  });

  els.targetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      setSaveTarget(btn.dataset.target || "local");
    });
  });

  els.btnCloseDialog.addEventListener("click", () => {
    els.historyDialog.close();
  });

  els.historyDialog.addEventListener("click", (evt) => {
    if (evt.target === els.historyDialog) {
      els.historyDialog.close();
    }
  });

  els.outputPath.addEventListener("input", () => {
    state.outputManuallyEdited = true;
  });

  els.tahunInput.addEventListener("input", () => {
    syncOutputFilenameWithYear();
  });

  els.gdriveFolderUrl.addEventListener("input", () => {
    updateProcessButtonState();
    const val = els.gdriveFolderUrl.value.trim();
    try {
      localStorage.setItem(LAST_DRIVE_URL_KEY, val);
    } catch {
      // Ignore storage restrictions
    }
    if (!val) {
      els.gdriveStatus.className = "field-hint";
      els.gdriveStatus.textContent = "";
    }
  });

  els.btnGdriveLogin.addEventListener("click", loginGoogleDrive);
  els.btnGdriveLogout.addEventListener("click", logoutGoogleDrive);
  els.btnCheckGdrive.addEventListener("click", checkGdriveFolder);
  els.btnPickFolder.addEventListener("click", pickFolder);
  els.btnPickOutput.addEventListener("click", pickOutputFile);
  els.btnOpenOutputDir.addEventListener("click", () => openOutputFolder(state.defaultOutputDir));
  els.btnScan.addEventListener("click", scanFolder);
  els.btnRetryScan.addEventListener("click", scanFolder);
  els.btnProcess.addEventListener("click", processWorkbook);

  els.btnResetNames.addEventListener("click", () => {
    state.customNames = {};
    renderRows();
  });

  els.btnClearFilter.addEventListener("click", () => {
    state.filter = "all";
    state.search = "";
    els.searchInput.value = "";
    els.filterBtns.forEach((btn) => {
      const active = btn.dataset.filter === "all";
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    renderRows();
  });

  els.filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.filter || "all";
      els.filterBtns.forEach((other) => {
        const active = other === btn;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-pressed", String(active));
      });
      renderRows();
    });
  });

  els.searchInput.addEventListener("input", () => {
    state.search = els.searchInput.value;
    renderRows();
  });
}

async function init() {
  initTheme();
  loadSavedPrefs();
  setSaveTarget(state.saveTarget);
  bindEvents();
  try {
    const [defResp] = await Promise.all([fetch("/api/defaults"), loadHistory()]);
    const defaults = await defResp.json();
    state.baseDir = defaults.base_dir || "";
    state.defaultOutputDir = defaults.default_output_dir || "";
    state.workspaceFolders = defaults.workspace_folders || [];
    renderDriveAuthStatus(defaults.gdrive_auth);

    const firstFolder = defaults.input_dir || (state.recentFolders[0] && state.recentFolders[0].input_dir) || "";
    els.inputDir.value = firstFolder;
    renderFolderChips();

    if (firstFolder) {
      await scanFolder();
    } else {
      renderRows();
    }
  } catch (err) {
    setRegisterView("error", "Gagal terhubung ke server: " + err.message);
  }
}

init();
