"use strict";

const FORBIDDEN_SHEET_CHARS = /[\\/?*\[\]:]/;
const HISTORY_STORAGE_KEY = "rka_online_history_v1";
const MAX_HISTORY_ENTRIES = 30;

const ICONS = {
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  eye: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>',
  download: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
  trash: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
  x: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
};

const sessionBlobUrls = new Map();

const state = {
  engineReady: false,
  engineError: "",
  uploadedFiles: [],
  folderLabel: "",
  pendingScan: false,
  docMode: "auto",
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
};

const els = {
  engineBadge: document.getElementById("engine-badge"),
  themeToggle: document.getElementById("theme-toggle"),
  dropZone: document.getElementById("drop-zone"),
  folderInput: document.getElementById("folder-input"),
  filesInput: document.getElementById("files-input"),
  btnPickFolder: document.getElementById("btn-pick-folder"),
  btnPickFiles: document.getElementById("btn-pick-files"),
  btnScan: document.getElementById("btn-scan"),
  uploadSummary: document.getElementById("upload-summary"),
  modeBtns: Array.from(document.querySelectorAll(".btn-mode")),
  tahunInput: document.getElementById("tahun-input"),
  outputFilename: document.getElementById("output-filename"),
  optStandardize: document.getElementById("opt-standardize"),
  optWiden: document.getElementById("opt-widen"),
  optBacklink: document.getElementById("opt-backlink"),
  statusLive: document.getElementById("status-live"),
  btnProcess: document.getElementById("btn-process"),
  btnProcessLabel: document.getElementById("btn-process-label"),
  feedbackBanner: document.getElementById("feedback-banner"),
  summarySection: document.getElementById("summary-section"),
  metricDoctypeTag: document.getElementById("metric-doctype-tag"),
  metricTotal: document.getElementById("metric-total"),
  metricCount: document.getElementById("metric-count"),
  metricAnomaly: document.getElementById("metric-anomaly"),
  metricZero: document.getElementById("metric-zero"),
  metricSortNote: document.getElementById("metric-sort-note"),
  searchInput: document.getElementById("search-input"),
  filterBtns: Array.from(document.querySelectorAll(".btn-filter")),
  btnResetNames: document.getElementById("btn-reset-names"),
  stateLoading: document.getElementById("state-loading"),
  stateError: document.getElementById("state-error"),
  errorDetail: document.getElementById("error-detail"),
  stateEmpty: document.getElementById("state-empty"),
  emptyTitle: document.getElementById("empty-title"),
  emptyDesc: document.getElementById("empty-desc"),
  btnClearFilter: document.getElementById("btn-clear-filter"),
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

let worker = null;

function formatRupiah(num) {
  const value = Number(num || 0);
  return "Rp " + value.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function shortenFolderLabel(raw) {
  if (!raw) return "File RKA Terpilih";
  const base = String(raw).split(/[\\/]/).filter(Boolean).pop() || String(raw);
  const parenMatch = base.match(/Kertas Kerja Anggaran\s+([^)]+)\)/i);
  let label = parenMatch ? parenMatch[1].trim() : base;
  label = label.replace(/^RKA\s+Rincian\s+Belanja\s*/i, "").trim() || base;
  return label.length > 28 ? `${label.slice(0, 26)}...` : label;
}

function formatNowCompact() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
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

function setEngineStatus(kind, text) {
  els.engineBadge.textContent = text;
  if (kind === "ready") {
    els.engineBadge.className = "engine-badge is-ready";
    state.engineReady = true;
    state.engineError = "";
    if (state.pendingScan && state.uploadedFiles.length > 0) {
      state.pendingScan = false;
      triggerScan();
    }
  } else if (kind === "error") {
    els.engineBadge.className = "engine-badge is-error";
    state.engineReady = false;
    state.engineError = text;
  } else {
    els.engineBadge.className = "engine-badge is-loading";
    state.engineReady = false;
  }
  updateProcessButtonState();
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
  const yr = els.tahunInput.value.trim() || state.detectedYear;
  const activeType = state.docMode !== "auto" ? state.docMode : state.detectedDocType;
  els.outputFilename.value = buildDynamicOutputFilename(activeType, yr);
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

function updateProcessButtonState() {
  const nameErrors = validateAllSheetNames();
  const hasErrors = Object.keys(nameErrors).length > 0;
  const mismatchError =
    state.docMode !== "auto" &&
    state.items.some((item) => item.doc_type !== state.docMode);
  const mixedAutoError = state.docMode === "auto" && state.isMixedTypes;

  els.btnScan.disabled = state.uploadedFiles.length === 0 || state.isScanning || state.isProcessing;
  els.btnProcess.disabled =
    !state.engineReady ||
    state.isScanning ||
    state.isProcessing ||
    state.items.length === 0 ||
    hasErrors ||
    mismatchError ||
    mixedAutoError;

  if (state.engineError) {
    els.statusLive.textContent = state.engineError;
  } else if (!state.engineReady && state.uploadedFiles.length > 0) {
    els.statusLive.textContent = "Menunggu Pyodide & openpyxl siap...";
  } else if (hasErrors) {
    els.statusLive.textContent = "Perbaiki nama sheet bertanda merah.";
  } else if (mixedAutoError) {
    els.statusLive.textContent = "Folder berisi format campuran Penetapan & Perubahan.";
  } else if (mismatchError) {
    els.statusLive.textContent = `Mode ${state.docMode} tidak cocok dengan isi folder.`;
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
    els.errorDetail.textContent = errorMessage || "Gagal memindai file.";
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
    els.emptyTitle.textContent = "Pilih folder RKA (.xlsx) untuk memulai";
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

async function readFilesFromFileList(fileList) {
  const valid = [];
  let folderGuess = "";
  for (const file of Array.from(fileList || [])) {
    const name = file.name || "";
    if (!name.toLowerCase().endsWith(".xlsx") || name.startsWith("~$")) continue;
    if (!folderGuess && file.webkitRelativePath && file.webkitRelativePath.includes("/")) {
      folderGuess = file.webkitRelativePath.split("/")[0];
    }
    const buffer = await file.arrayBuffer();
    valid.push({ name, buffer });
  }
  return { files: valid, folderLabel: folderGuess };
}

function traverseEntry(entry, depth = 0) {
  return new Promise((resolve) => {
    if (!entry) {
      resolve([]);
      return;
    }
    if (entry.isFile) {
      entry.file((file) => resolve([file]), () => resolve([]));
      return;
    }
    if (entry.isDirectory && depth < 3) {
      const reader = entry.createReader();
      const collected = [];
      const readBatch = () => {
        reader.readEntries(async (entries) => {
          if (!entries || entries.length === 0) {
            resolve(collected);
            return;
          }
          for (const sub of entries) {
            const inner = await traverseEntry(sub, depth + 1);
            collected.push(...inner);
          }
          readBatch();
        }, () => resolve(collected));
      };
      readBatch();
      return;
    }
    resolve([]);
  });
}

async function readFilesFromDropEvent(dataTransfer) {
  const items = Array.from(dataTransfer.items || []);
  let folderLabel = "";
  const rawFiles = [];

  if (items.length > 0 && typeof items[0].webkitGetAsEntry === "function") {
    for (const item of items) {
      const entry = item.webkitGetAsEntry();
      if (!entry) continue;
      if (entry.isDirectory && !folderLabel) folderLabel = entry.name;
      const files = await traverseEntry(entry, 0);
      rawFiles.push(...files);
    }
  } else {
    rawFiles.push(...Array.from(dataTransfer.files || []));
  }

  const valid = [];
  for (const file of rawFiles) {
    const name = file.name || "";
    if (!name.toLowerCase().endsWith(".xlsx") || name.startsWith("~$")) continue;
    const buffer = await file.arrayBuffer();
    valid.push({ name, buffer });
  }
  return { files: valid, folderLabel };
}

function handleSelectedFiles(payload) {
  const { files, folderLabel } = payload;
  if (!files || files.length === 0) {
    showBanner("error", "Tidak ada file .xlsx", "Pilih folder atau file RKA berekstensi .xlsx.", "");
    return;
  }
  state.uploadedFiles = files;
  state.folderLabel = folderLabel || `${files.length} file RKA`;
  state.outputManuallyEdited = false;
  els.uploadSummary.textContent = `${shortenFolderLabel(state.folderLabel)} (${files.length} file .xlsx)`;

  if (!state.engineReady) {
    state.pendingScan = true;
    els.statusLive.textContent = "Menunggu Pyodide & openpyxl siap...";
    updateProcessButtonState();
    return;
  }
  triggerScan();
}

function triggerScan() {
  if (!state.engineReady || state.uploadedFiles.length === 0) return;
  hideBanner();
  state.isScanning = true;
  els.statusLive.textContent = "Memindai file RKA di browser...";
  setRegisterView("loading");
  updateProcessButtonState();

  const cloned = state.uploadedFiles.map((f) => ({
    name: f.name,
    buffer: f.buffer.slice(0),
  }));
  worker.postMessage({
    type: "scan",
    files: cloned,
    docMode: state.docMode,
  });
}

function handleScanDone(data) {
  state.isScanning = false;
  state.items = data.items || [];
  state.customNames = {};
  state.detectedDocType = data.detected_doc_type || "";
  state.detectedYear = data.tahun_anggaran || "";
  state.isMixedTypes = Boolean(data.is_mixed_types);

  els.tahunInput.value = state.detectedYear;
  if (!state.outputManuallyEdited && data.suggested_output_filename) {
    els.outputFilename.value = data.suggested_output_filename;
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
  renderRows();
}

function processWorkbook() {
  const nameErrors = validateAllSheetNames();
  if (Object.keys(nameErrors).length > 0 || !state.engineReady) {
    updateProcessButtonState();
    return;
  }

  const sheetNamesPayload = {};
  for (const item of state.items) {
    sheetNamesPayload[item.filename] = getEffectiveSheetName(item).trim();
  }

  hideBanner();
  state.isProcessing = true;
  els.statusLive.textContent = "Menggabungkan sheet di browser...";
  updateProcessButtonState();

  const cloned = state.uploadedFiles.map((f) => ({
    name: f.name,
    buffer: f.buffer.slice(0),
  }));

  worker.postMessage({
    type: "process",
    files: cloned,
    outputFilename: els.outputFilename.value.trim() || "Kertas Kerja Anggaran - Gabungan.xlsx",
    sheetNames: sheetNamesPayload,
    docMode: state.docMode,
    overrideTahun: els.tahunInput.value.trim(),
    options: {
      standardize_headers: els.optStandardize.checked,
      auto_widen_numbers: els.optWiden.checked,
      include_back_link: els.optBacklink.checked,
    },
  });
}

function triggerBrowserDownload(blobUrl, filename) {
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function handleProcessDone(msg) {
  state.isProcessing = false;
  const data = msg.result;
  const filename = msg.filename || "Kertas Kerja Anggaran - Gabungan.xlsx";
  const blob = new Blob([msg.buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const blobUrl = URL.createObjectURL(blob);

  const entryId = Math.random().toString(16).slice(2, 14);
  sessionBlobUrls.set(entryId, blobUrl);

  triggerBrowserDownload(blobUrl, filename);

  const totalValue = data.doc_type === "penetapan" ? data.total_pagu_penetapan : data.total_pagu_sesudah;
  els.statusLive.textContent = `Selesai (${data.sheet_count} sheet).`;
  const actionsHtml = `<a class="btn btn-secondary btn-sm" href="${blobUrl}" download="${filename}">${ICONS.download}<span>Unduh Ulang</span></a>`;
  showBanner("success", `Selesai: ${data.sheet_count} sheet`, `${filename} | Total: ${formatRupiah(totalValue)}`, actionsHtml);

  const entry = {
    id: entryId,
    created_at: formatNowCompact(),
    folder_name: state.folderLabel || "Upload Browser",
    doc_type: data.doc_type,
    tahun_anggaran: data.tahun_anggaran || "",
    output_filename: filename,
    sheet_count: data.sheet_count,
    rka_count: data.rka_count,
    total_pagu_penetapan: data.total_pagu_penetapan,
    total_pagu_sebelum: data.total_pagu_sebelum,
    total_pagu_sesudah: data.total_pagu_sesudah,
    total_selisih: data.total_selisih,
    items: (data.items || []).map((it, i) => ({
      no: it.index || i + 1,
      kode_sub: it.kode_sub || "",
      nama_sub: it.nama_sub || "",
      sheet_name: it.sheet_name || "",
      pagu_penetapan: it.pagu_penetapan || 0,
      pagu_sebelum: it.pagu_sebelum || 0,
      pagu_sesudah: it.pagu_sesudah || 0,
      selisih: it.selisih || 0,
    })),
  };

  saveHistoryEntry(entry);
  updateProcessButtonState();
}

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || "[]");
    state.history = Array.isArray(raw) ? raw : [];
  } catch {
    state.history = [];
  }
  renderHistory();
}

function persistHistory() {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(state.history.slice(0, MAX_HISTORY_ENTRIES)));
  } catch {
    // Ignore storage restrictions
  }
}

function saveHistoryEntry(entry) {
  state.history = [entry, ...state.history].slice(0, MAX_HISTORY_ENTRIES);
  persistHistory();
  renderHistory();
}

function deleteHistoryEntry(entryId) {
  const url = sessionBlobUrls.get(entryId);
  if (url) {
    URL.revokeObjectURL(url);
    sessionBlobUrls.delete(entryId);
  }
  state.history = state.history.filter((e) => e.id !== entryId);
  persistHistory();
  renderHistory();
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
    mainSrc.textContent = shortenFolderLabel(entry.folder_name);
    mainSrc.title = entry.output_filename || entry.folder_name || "";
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
    subTarget.textContent = "Unduh Browser";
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

    const blobUrl = sessionBlobUrls.get(entry.id);
    if (blobUrl) {
      const dl = document.createElement("a");
      dl.className = "btn btn-secondary btn-icon";
      dl.href = blobUrl;
      dl.download = entry.output_filename || "RKA-Gabungan.xlsx";
      dl.setAttribute("aria-label", "Unduh file Excel");
      dl.title = "Unduh Excel";
      dl.innerHTML = ICONS.download;
      actWrap.appendChild(dl);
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

function openHistoryDialog(entry) {
  const isPenetapan = entry.doc_type === "penetapan";
  const pLabel = isPenetapan ? "Penetapan" : "Perubahan";
  const yr = entry.tahun_anggaran ? ` ${entry.tahun_anggaran}` : "";
  els.dialogTitle.textContent = `RKA ${pLabel}${yr}`;
  els.dialogSubtitle.textContent = `${entry.created_at || ""} | ${shortenFolderLabel(entry.folder_name)}`;

  els.dialogMeta.innerHTML = "";
  const metaParts = [`<strong>Sheet:</strong> ${entry.sheet_count || 0}`];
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
  for (const it of entry.items || []) {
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
  const blobUrl = sessionBlobUrls.get(entry.id);
  if (blobUrl) {
    const dl = document.createElement("a");
    dl.className = "btn btn-primary btn-sm";
    dl.href = blobUrl;
    dl.download = entry.output_filename || "RKA-Gabungan.xlsx";
    dl.innerHTML = `${ICONS.download}<span>Unduh Excel</span>`;
    els.dialogFooter.appendChild(dl);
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

function initWorker() {
  worker = new Worker("./pyodide_worker.js");
  worker.onmessage = (event) => {
    const msg = event.data || {};
    if (msg.type === "status") {
      setEngineStatus(msg.state, msg.text);
      return;
    }
    if (msg.type === "scan_done") {
      handleScanDone(msg.result);
      return;
    }
    if (msg.type === "scan_error") {
      state.isScanning = false;
      state.items = [];
      state.detectedDocType = "";
      state.detectedYear = "";
      state.isMixedTypes = false;
      els.summarySection.hidden = true;
      els.statusLive.textContent = "Pemindaian gagal.";
      setRegisterView("error", msg.error);
      updateProcessButtonState();
      return;
    }
    if (msg.type === "process_done") {
      handleProcessDone(msg);
      return;
    }
    if (msg.type === "process_error") {
      state.isProcessing = false;
      els.statusLive.textContent = "Penggabungan gagal.";
      showBanner("error", "Penggabungan gagal", msg.error || "Terjadi kesalahan.", "");
      updateProcessButtonState();
    }
  };
  worker.onerror = (err) => {
    setEngineStatus("error", "Worker Pyodide gagal dimuat");
    showBanner("error", "Gagal memuat Python di browser", err.message || "Periksa koneksi CDN.", "");
  };
}

function bindEvents() {
  els.themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  els.btnPickFolder.addEventListener("click", () => {
    els.folderInput.value = "";
    els.folderInput.click();
  });

  els.btnPickFiles.addEventListener("click", () => {
    els.filesInput.value = "";
    els.filesInput.click();
  });

  els.folderInput.addEventListener("change", async () => {
    if (!els.folderInput.files || els.folderInput.files.length === 0) return;
    handleSelectedFiles(await readFilesFromFileList(els.folderInput.files));
  });

  els.filesInput.addEventListener("change", async () => {
    if (!els.filesInput.files || els.filesInput.files.length === 0) return;
    handleSelectedFiles(await readFilesFromFileList(els.filesInput.files));
  });

  els.dropZone.addEventListener("dragover", (evt) => {
    evt.preventDefault();
    els.dropZone.classList.add("is-dragover");
  });

  els.dropZone.addEventListener("dragleave", () => {
    els.dropZone.classList.remove("is-dragover");
  });

  els.dropZone.addEventListener("drop", async (evt) => {
    evt.preventDefault();
    els.dropZone.classList.remove("is-dragover");
    if (!evt.dataTransfer) return;
    handleSelectedFiles(await readFilesFromDropEvent(evt.dataTransfer));
  });

  els.btnScan.addEventListener("click", triggerScan);
  els.btnProcess.addEventListener("click", processWorkbook);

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

  els.tahunInput.addEventListener("input", syncOutputFilenameWithYear);
  els.outputFilename.addEventListener("input", () => {
    state.outputManuallyEdited = true;
  });

  els.btnCloseDialog.addEventListener("click", () => els.historyDialog.close());
  els.historyDialog.addEventListener("click", (evt) => {
    if (evt.target === els.historyDialog) els.historyDialog.close();
  });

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

function init() {
  initTheme();
  loadHistory();
  bindEvents();
  initWorker();
  renderRows();
}

init();
