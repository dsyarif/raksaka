"""Local HTTP server, Windows folder-picker, and Google Drive Spreadsheet bridge for the RKA Merger app."""

from __future__ import annotations

import argparse
from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import parse_qs, urlparse
import uuid
import webbrowser

SRC_DIR = Path(__file__).resolve().parent
ROOT_DIR = SRC_DIR.parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

import gdrive_bridge
import rka_processor

WEB_DIR = SRC_DIR / "web"
OUTPUT_DIR = ROOT_DIR / "output"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
HISTORY_FILE = SRC_DIR / "history.json"
MAX_HISTORY_ENTRIES = 50

_LAST_OUTPUT_PATH: Path | None = None
_TK_LOCK = threading.Lock()
_HISTORY_LOCK = threading.Lock()


def _discover_workspace_folders() -> list[dict[str, str]]:
    """Discover any workspace subfolder containing source .xlsx files without hardcoding years."""
    folders: list[dict[str, str]] = []
    for entry in sorted(ROOT_DIR.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name.startswith(".") or entry.name in ("src", "output", "web", "__pycache__"):
            continue
        has_xlsx = any(
            f.is_file() and f.suffix.lower() == ".xlsx" and not f.name.startswith("~$")
            for f in entry.iterdir()
        )
        if has_xlsx:
            folders.append({"label": entry.name, "input_dir": str(entry.resolve())})
    return folders


def _pick_directory(initial_dir: str) -> str | None:
    import tkinter as tk
    from tkinter import filedialog

    with _TK_LOCK:
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        start = initial_dir if initial_dir and Path(initial_dir).exists() else str(ROOT_DIR)
        selected = filedialog.askdirectory(initialdir=start, title="Pilih Folder File RKA (.xlsx)")
        root.destroy()
        return selected or None


def _pick_save_file(initial_path: str) -> str | None:
    import tkinter as tk
    from tkinter import filedialog

    with _TK_LOCK:
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        p = Path(initial_path) if initial_path else (OUTPUT_DIR / "Kertas Kerja Anggaran - Gabungan.xlsx")
        init_dir = str(p.parent) if p.parent.exists() else str(OUTPUT_DIR)
        selected = filedialog.asksaveasfilename(
            initialdir=init_dir,
            initialfile=p.name or "Kertas Kerja Anggaran - Gabungan.xlsx",
            defaultextension=".xlsx",
            filetypes=[("Excel Workbook", "*.xlsx")],
            title="Pilih Lokasi Simpan File Excel Gabungan",
        )
        root.destroy()
        return selected or None


def _load_history() -> list[dict]:
    with _HISTORY_LOCK:
        if not HISTORY_FILE.exists():
            return []
        try:
            data = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except Exception:
            return []


def _save_history(entries: list[dict]) -> None:
    HISTORY_FILE.write_text(
        json.dumps(entries[:MAX_HISTORY_ENTRIES], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def _append_history(entry: dict) -> list[dict]:
    with _HISTORY_LOCK:
        entries: list[dict] = []
        if HISTORY_FILE.exists():
            try:
                loaded = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
                if isinstance(loaded, list):
                    entries = loaded
            except Exception:
                entries = []
        entries.insert(0, entry)
        entries = entries[:MAX_HISTORY_ENTRIES]
        _save_history(entries)
        return entries


def _delete_history(entry_id: str) -> tuple[bool, list[dict]]:
    with _HISTORY_LOCK:
        entries: list[dict] = []
        if HISTORY_FILE.exists():
            try:
                loaded = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
                if isinstance(loaded, list):
                    entries = loaded
            except Exception:
                entries = []
        filtered = [e for e in entries if e.get("id") != entry_id]
        deleted = len(filtered) != len(entries)
        if deleted:
            _save_history(filtered)
        return deleted, filtered


def _is_allowed_download(target: Path) -> bool:
    if not target.exists() or not target.is_file() or target.suffix.lower() != ".xlsx":
        return False
    resolved = target.resolve()
    if _LAST_OUTPUT_PATH and resolved == _LAST_OUTPUT_PATH.resolve():
        return True
    for allowed_root in (OUTPUT_DIR, ROOT_DIR):
        try:
            resolved.relative_to(allowed_root.resolve())
            return True
        except ValueError:
            pass
    for entry in _load_history():
        out_p = entry.get("output_path")
        if out_p and Path(out_p).resolve() == resolved:
            return True
    return False


class RkaAppHandler(BaseHTTPRequestHandler):
    """HTTP handler serving the web UI and JSON endpoints for RKA scanning, merging, and Drive export."""

    server_version = "RAKSAKA/4.1"

    def log_message(self, fmt: str, *args) -> None:
        return

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _serve_static(self, rel_path: str) -> None:
        clean = "index.html" if rel_path in ("", "/") else rel_path.lstrip("/")
        candidate = (WEB_DIR / clean).resolve()
        try:
            candidate.relative_to(WEB_DIR.resolve())
        except ValueError:
            self.send_error(HTTPStatus.FORBIDDEN)
            return

        if not candidate.exists() or not candidate.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        ctype, _ = mimetypes.guess_type(str(candidate))
        data = candidate.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/defaults":
            folders = _discover_workspace_folders()
            default_input = folders[0]["input_dir"] if folders else ""
            self._send_json(
                HTTPStatus.OK,
                {
                    "base_dir": str(ROOT_DIR),
                    "workspace_folders": folders,
                    "input_dir": default_input,
                    "default_output_dir": str(OUTPUT_DIR),
                    "gdrive_auth": gdrive_bridge.get_auth_status(),
                },
            )
            return

        if parsed.path == "/api/gdrive-auth-status":
            self._send_json(HTTPStatus.OK, gdrive_bridge.get_auth_status())
            return

        if parsed.path == "/api/history":
            self._send_json(HTTPStatus.OK, {"entries": _load_history()})
            return

        if parsed.path == "/api/download":
            qs = parse_qs(parsed.query)
            raw_path = qs.get("path", [""])[0]
            target = Path(raw_path) if raw_path else (_LAST_OUTPUT_PATH or OUTPUT_DIR)
            if not _is_allowed_download(target):
                self._send_json(
                    HTTPStatus.NOT_FOUND,
                    {"error": "File hasil gabungan belum tersedia atau tidak ditemukan."},
                )
                return
            data = target.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header(
                "Content-Type",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            self.send_header("Content-Disposition", f'attachment; filename="{target.name}"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        self._serve_static(parsed.path)

    def do_POST(self) -> None:
        global _LAST_OUTPUT_PATH
        parsed = urlparse(self.path)
        try:
            body = self._read_json_body()
        except json.JSONDecodeError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Payload JSON tidak valid."})
            return

        if parsed.path == "/api/pick-folder":
            try:
                selected = _pick_directory(str(body.get("initial_dir", "")))
                self._send_json(HTTPStatus.OK, {"path": selected, "cancelled": selected is None})
            except Exception as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"error": f"Gagal membuka dialog folder: {exc}"},
                )
            return

        if parsed.path == "/api/pick-output":
            try:
                selected = _pick_save_file(str(body.get("initial_path", "")))
                self._send_json(HTTPStatus.OK, {"path": selected, "cancelled": selected is None})
            except Exception as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"error": f"Gagal membuka dialog simpan: {exc}"},
                )
            return

        if parsed.path == "/api/gdrive-login":
            try:
                res = gdrive_bridge.start_oauth_login()
                self._send_json(HTTPStatus.OK, res)
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
            return

        if parsed.path == "/api/gdrive-logout":
            try:
                res = gdrive_bridge.logout_drive()
                self._send_json(HTTPStatus.OK, res)
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
            return

        if parsed.path == "/api/gdrive-check":
            folder_url = str(body.get("folder_url", "")).strip()
            try:
                info = gdrive_bridge.check_drive_folder(folder_url)
                self._send_json(HTTPStatus.OK, info)
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except Exception as exc:
                self._send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
            return

        if parsed.path == "/api/scan":
            input_dir = str(body.get("input_dir", "")).strip()
            output_path = str(body.get("output_path", "")).strip()
            doc_mode = str(body.get("doc_mode", "auto")).strip() or "auto"
            if not input_dir:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Masukkan path folder sumber RKA terlebih dahulu."},
                )
                return
            try:
                result = rka_processor.scan_folder(
                    input_dir,
                    exclude_output=output_path or None,
                    doc_mode=doc_mode,
                )
                suggested_name = rka_processor.suggest_output_filename(
                    result["resolved_doc_type"],
                    result["tahun_anggaran"],
                )
                result["suggested_output_path"] = str((OUTPUT_DIR / suggested_name).resolve())
                self._send_json(HTTPStatus.OK, result)
            except FileNotFoundError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
            except Exception as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"error": f"Gagal memindai folder: {exc}"},
                )
            return

        if parsed.path == "/api/process":
            input_dir = str(body.get("input_dir", "")).strip()
            output_path = str(body.get("output_path", "")).strip()
            custom_names = body.get("sheet_names") or {}
            options = body.get("options") or {}
            doc_mode = str(body.get("doc_mode", "auto")).strip() or "auto"
            override_tahun = str(body.get("override_tahun", "")).strip() or None
            gdrive_folder_url = str(body.get("gdrive_folder_url", "")).strip()
            save_target = str(body.get("save_target", "")).strip().lower()
            if not save_target:
                save_target = "both" if gdrive_folder_url else "local"

            if save_target not in ("local", "gdrive", "both"):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Pilihan tujuan simpan tidak valid."},
                )
                return

            if not input_dir:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Folder sumber RKA harus diisi."},
                )
                return

            save_local = save_target in ("local", "both")
            save_drive = save_target in ("gdrive", "both")

            if save_local and not output_path:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Lokasi file Excel lokal harus diisi."},
                )
                return

            if save_drive and not gdrive_folder_url:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Tempel link folder Google Drive tujuan terlebih dahulu."},
                )
                return

            temp_dir_obj: tempfile.TemporaryDirectory | None = None
            target_xlsx_path = output_path
            if not save_local:
                temp_dir_obj = tempfile.TemporaryDirectory(prefix="rka_drive_")
                tmp_type = doc_mode if doc_mode in ("penetapan", "perubahan") else "penetapan"
                tmp_name = rka_processor.suggest_output_filename(tmp_type, override_tahun or "")
                target_xlsx_path = str(Path(temp_dir_obj.name) / tmp_name)

            try:
                result = rka_processor.process_rka_folder(
                    input_dir,
                    target_xlsx_path,
                    custom_sheet_names=custom_names,
                    options=options,
                    doc_mode=doc_mode,
                    override_tahun=override_tahun,
                )
                if save_local:
                    _LAST_OUTPUT_PATH = Path(result["output_path"])
                elif save_drive:
                    # Rename temp workbook to exact detected period + year before Drive upload.
                    exact_name = rka_processor.suggest_output_filename(
                        result["doc_type"],
                        result["tahun_anggaran"],
                    )
                    exact_path = Path(result["output_path"]).with_name(exact_name)
                    if exact_path != Path(result["output_path"]):
                        Path(result["output_path"]).replace(exact_path)
                        result["output_path"] = str(exact_path.resolve())
            except PermissionError:
                if temp_dir_obj:
                    temp_dir_obj.cleanup()
                self._send_json(
                    HTTPStatus.CONFLICT,
                    {
                        "error": (
                            "File tujuan sedang terbuka di Excel atau terkunci. "
                            "Tutup file tersebut lalu coba gabungkan kembali."
                        )
                    },
                )
                return
            except ValueError as exc:
                if temp_dir_obj:
                    temp_dir_obj.cleanup()
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            except Exception as exc:
                if temp_dir_obj:
                    temp_dir_obj.cleanup()
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"error": f"Gagal memproses workbook: {exc}"},
                )
                return

            drive_res = None
            if save_drive:
                try:
                    drive_res = gdrive_bridge.upload_as_spreadsheet(
                        result["output_path"], gdrive_folder_url
                    )
                    result["gdrive"] = drive_res
                except Exception as exc:
                    if not save_local:
                        if temp_dir_obj:
                            temp_dir_obj.cleanup()
                        self._send_json(
                            HTTPStatus.BAD_GATEWAY,
                            {"error": f"Gagal menyimpan ke Google Drive: {exc}"},
                        )
                        return
                    result["gdrive"] = {"ok": False, "error": str(exc)}

            if temp_dir_obj:
                temp_dir_obj.cleanup()

            saved_filename = (
                Path(result["output_path"]).name
                if save_local
                else (drive_res.get("file_name") if isinstance(drive_res, dict) and drive_res.get("ok") else "")
            )
            result["local_saved"] = save_local
            result["save_target"] = save_target
            if not save_local:
                result["output_path"] = ""

            drive_ok = isinstance(drive_res, dict) and bool(drive_res.get("ok"))
            history_entry = {
                "id": uuid.uuid4().hex[:12],
                "created_at": datetime.now().strftime("%d/%m/%Y %H:%M"),
                "created_ts": int(time.time()),
                "input_dir": str(Path(input_dir).resolve()),
                "folder_name": Path(input_dir).name or input_dir,
                "doc_type": result["doc_type"],
                "tahun_anggaran": result["tahun_anggaran"],
                "save_target": save_target,
                "local_saved": save_local,
                "output_path": result["output_path"] if save_local else "",
                "output_filename": saved_filename,
                "sheet_count": result["sheet_count"],
                "rka_count": result["rka_count"],
                "total_pagu_penetapan": result["total_pagu_penetapan"],
                "total_pagu_sebelum": result["total_pagu_sebelum"],
                "total_pagu_sesudah": result["total_pagu_sesudah"],
                "total_selisih": result["total_selisih"],
                "gdrive": drive_res if drive_ok else None,
                "items": [
                    {
                        "no": idx + 1,
                        "kode_sub": it.get("kode_sub", ""),
                        "nama_sub": it.get("nama_sub", ""),
                        "sheet_name": it.get("sheet_name", ""),
                        "pagu_penetapan": it.get("pagu_penetapan", 0.0),
                        "pagu_sebelum": it.get("pagu_sebelum", 0.0),
                        "pagu_sesudah": it.get("pagu_sesudah", 0.0),
                        "selisih": it.get("selisih", 0.0),
                    }
                    for idx, it in enumerate(result.get("items", []))
                ],
            }
            _append_history(history_entry)
            result["history_entry"] = history_entry

            self._send_json(HTTPStatus.OK, result)
            return

        if parsed.path == "/api/open-folder":
            raw_path = str(body.get("output_path", "")).strip()
            OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
            target = Path(raw_path) if raw_path else (_LAST_OUTPUT_PATH or OUTPUT_DIR)
            if not target.exists():
                if target.parent.exists():
                    target = target.parent
                else:
                    target = OUTPUT_DIR
            try:
                if sys.platform.startswith("win"):
                    if target.is_dir():
                        subprocess.Popen(["explorer", str(target.resolve())])
                    else:
                        subprocess.Popen(["explorer", "/select,", str(target.resolve())])
                self._send_json(HTTPStatus.OK, {"opened": True})
            except Exception as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"error": f"Gagal membuka Windows Explorer: {exc}"},
                )
            return

        self.send_error(HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/history":
            qs = parse_qs(parsed.query)
            entry_id = qs.get("id", [""])[0].strip()
            if not entry_id:
                try:
                    body = self._read_json_body()
                    entry_id = str(body.get("id", "")).strip()
                except Exception:
                    entry_id = ""
            if not entry_id:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Parameter id riwayat harus disertakan."},
                )
                return
            deleted, remaining = _delete_history(entry_id)
            self._send_json(HTTPStatus.OK, {"deleted": deleted, "entries": remaining})
            return

        self.send_error(HTTPStatus.NOT_FOUND)


def _bind_server(host: str, preferred_port: int) -> tuple[ThreadingHTTPServer, int]:
    """Bind to preferred_port, falling back to the next free port if already in use."""

    class SafeHTTPServer(ThreadingHTTPServer):
        allow_reuse_address = False

    for offset in range(20):
        candidate_port = preferred_port + offset
        try:
            srv = SafeHTTPServer((host, candidate_port), RkaAppHandler)
            return srv, candidate_port
        except OSError:
            continue
    srv = SafeHTTPServer((host, 0), RkaAppHandler)
    return srv, int(srv.server_address[1])


def main() -> None:
    parser = argparse.ArgumentParser(description="RAKSAKA - Rangkaian Kertas Kerja Anggaran Otomatis.")
    parser.add_argument("--host", default="127.0.0.1", help="Host binding (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Port HTTP lokal (default 8765)")
    parser.add_argument("--no-browser", action="store_true", help="Jangan buka browser otomatis")
    args = parser.parse_args()

    server, actual_port = _bind_server(args.host, args.port)
    url = f"http://{args.host}:{actual_port}/"
    print(f"RAKSAKA (Rangkaian Kertas Kerja Anggaran Otomatis) berjalan di {url}")
    print("Tekan Ctrl+C untuk menghentikan server.")

    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer dihentikan.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
