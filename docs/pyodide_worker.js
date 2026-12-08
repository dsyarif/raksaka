"use strict";

importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.0/full/pyodide.js");

let pyodide = null;
let initPromise = null;

async function ensureReady() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    self.postMessage({ type: "status", state: "loading", text: "Memuat Pyodide..." });
    const py = await loadPyodide();

    self.postMessage({ type: "status", state: "loading", text: "Memasang openpyxl..." });
    await py.loadPackage("micropip");
    const micropip = py.pyimport("micropip");
    await micropip.install("openpyxl");
    micropip.destroy();

    const resp = await fetch("./rka_processor.py", { cache: "no-store" });
    if (!resp.ok) {
      throw new Error("Gagal memuat modul rka_processor.py.");
    }
    const code = await resp.text();
    py.FS.writeFile("/rka_processor.py", code);

    await py.runPythonAsync(`
import json
import os
import shutil
import sys
from pathlib import Path

if "/" not in sys.path:
    sys.path.insert(0, "/")

import rka_processor
`);

    pyodide = py;
    self.postMessage({ type: "status", state: "ready", text: "Mesin Pyodide siap" });
    return py;
  })().catch((err) => {
    initPromise = null;
    self.postMessage({
      type: "status",
      state: "error",
      text: "Gagal memuat Pyodide: " + (err && err.message ? err.message : String(err)),
    });
    throw err;
  });

  return initPromise;
}

function writeUploadedFilesToFs(py, files) {
  py.runPython(`
for _d in ("/work/input", "/work/output"):
    if Path(_d).exists():
        shutil.rmtree(_d)
    Path(_d).mkdir(parents=True, exist_ok=True)
`);

  for (const file of files) {
    const safeName = String(file.name || "file.xlsx").split(/[\\/]/).pop();
    const targetPath = `/work/input/${safeName}`;
    py.FS.writeFile(targetPath, new Uint8Array(file.buffer));
  }
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "init") {
    try {
      await ensureReady();
    } catch {
      // Status already posted
    }
    return;
  }

  if (msg.type === "scan") {
    try {
      const py = await ensureReady();
      writeUploadedFilesToFs(py, msg.files || []);
      py.globals.set("_js_doc_mode", msg.docMode || "auto");
      const jsonStr = py.runPython(`
_scan_res = rka_processor.scan_folder("/work/input", doc_mode=_js_doc_mode)
_suggested_name = rka_processor.suggest_output_filename(
    _scan_res.get("resolved_doc_type", ""),
    _scan_res.get("tahun_anggaran", ""),
)
_scan_res["suggested_output_filename"] = _suggested_name
json.dumps(_scan_res, ensure_ascii=False)
`);
      self.postMessage({ type: "scan_done", result: JSON.parse(jsonStr) });
    } catch (err) {
      self.postMessage({
        type: "scan_error",
        error: err && err.message ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === "process") {
    try {
      const py = await ensureReady();
      if (Array.isArray(msg.files) && msg.files.length > 0) {
        writeUploadedFilesToFs(py, msg.files);
      }
      const baseName = String(msg.outputFilename || "Kertas Kerja Anggaran - Gabungan.xlsx")
        .split(/[\\/]/)
        .pop()
        .replace(/[<>:"|?*]/g, "_")
        .trim();
      const safeOut = baseName.toLowerCase().endsWith(".xlsx") ? baseName : `${baseName}.xlsx`;
      const outPath = `/work/output/${safeOut}`;

      py.globals.set("_js_out_path", outPath);
      py.globals.set("_js_sheet_names_json", JSON.stringify(msg.sheetNames || {}));
      py.globals.set("_js_options_json", JSON.stringify(msg.options || {}));
      py.globals.set("_js_doc_mode", msg.docMode || "auto");
      py.globals.set("_js_tahun", msg.overrideTahun || "");

      const jsonStr = py.runPython(`
_proc_res = rka_processor.process_rka_folder(
    "/work/input",
    _js_out_path,
    custom_sheet_names=json.loads(_js_sheet_names_json),
    options=json.loads(_js_options_json),
    doc_mode=_js_doc_mode,
    override_tahun=_js_tahun or None,
)
json.dumps(_proc_res, ensure_ascii=False)
`);
      const outBytes = py.FS.readFile(outPath);
      const copyBuf = outBytes.slice().buffer;
      self.postMessage(
        {
          type: "process_done",
          result: JSON.parse(jsonStr),
          filename: safeOut,
          buffer: copyBuf,
        },
        [copyBuf]
      );
    } catch (err) {
      self.postMessage({
        type: "process_error",
        error: err && err.message ? err.message : String(err),
      });
    }
  }
};

ensureReady().catch(() => {});
