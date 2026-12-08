"""Google Drive CLI bridge with standalone OAuth2 login, folder check, and Google Sheets upload."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time
from typing import Any
import webbrowser

FOLDER_URL_PATTERNS = (
    re.compile(r"/folders/([A-Za-z0-9_-]{10,})"),
    re.compile(r"[?&]id=([A-Za-z0-9_-]{10,})"),
)
RAW_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,}$")
AUTH_URL_RE = re.compile(r"(https://accounts\.google\.com/o/oauth2/[^\s]+)")
EMAIL_RE = re.compile(r"([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})")

_LOGIN_LOCK = threading.Lock()
_LOGIN_STATE: dict[str, Any] = {
    "in_progress": False,
    "auth_url": "",
    "last_error": "",
    "process": None,
}


def extract_folder_id(url_or_id: str) -> str:
    """Extract a Google Drive folder ID from a Drive URL or raw ID string."""
    raw = (url_or_id or "").strip()
    if not raw:
        raise ValueError("Link atau ID folder Google Drive masih kosong.")
    for pattern in FOLDER_URL_PATTERNS:
        m = pattern.search(raw)
        if m:
            return m.group(1)
    if RAW_ID_RE.match(raw):
        return raw
    raise ValueError(
        "Format link folder Google Drive tidak dikenali. Gunakan link seperti https://drive.google.com/drive/folders/..."
    )


def find_gdrive_cli() -> str | None:
    """Locate gdrive executable on PATH or in Antigravity's plugin_bin directory."""
    on_path = shutil.which("gdrive")
    if on_path:
        return on_path
    user_home = Path.home()
    candidates = [
        user_home / ".gemini" / "antigravity" / "plugin_bin" / "gdrive" / "gdrive.exe",
        user_home / ".gemini" / "antigravity" / "plugin_bin" / "gdrive" / "gdrive",
        user_home / ".gemini" / "antigravity" / "bin" / "gdrive.exe",
        user_home / ".gemini" / "antigravity" / "bin" / "gdrive",
    ]
    for cand in candidates:
        if cand.exists() and cand.is_file():
            return str(cand)
    return None


def _run_gdrive(args: list[str], timeout: int = 120) -> tuple[int, str, str]:
    cli = find_gdrive_cli()
    if not cli:
        raise RuntimeError(
            "CLI 'gdrive' tidak ditemukan. Pastikan plugin Google Drive sudah terpasang."
        )
    env = dict(os.environ)
    proc = subprocess.run(
        [cli, *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        env=env,
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def _friendly_cli_error(stderr: str, stdout: str) -> str:
    combined = f"{stderr}\n{stdout}".strip()
    lower = combined.lower()
    if "violates the current security policy" in lower or ("permission" in lower and "policy" in lower):
        return (
            "Izin tulis Google Drive belum aktif pada sesi ini. "
            "Silakan login lewat tombol 'Login Google Drive' di bawah atau jalankan dari folder kerja lokal."
        )
    if "needs authentication" in lower or "auth login" in lower or "no credentials" in lower or "not logged in" in lower:
        return (
            "Akun Google Drive belum terhubung di aplikasi ini. "
            "Klik tombol 'Login Google Drive' di sebelah input link folder untuk masuk sekali saja."
        )
    if "not found" in lower or "404" in lower:
        return "Folder Google Drive tidak ditemukan atau akun yang login tidak memiliki akses ke folder tersebut."
    if "rate_limit" in lower or "quota exceeded" in lower or "403" in lower:
        return "Batas permintaan Google Drive sementara tercapai. Tunggu beberapa detik lalu klik Cek Folder kembali."
    return combined or "Perintah Google Drive gagal dijalankan."


def get_auth_status() -> dict[str, Any]:
    """Check whether gdrive CLI is authenticated (standalone store or managed proxy)."""
    cli = find_gdrive_cli()
    with _LOGIN_LOCK:
        in_progress = bool(_LOGIN_STATE["in_progress"])
        auth_url = str(_LOGIN_STATE["auth_url"])
        last_error = str(_LOGIN_STATE["last_error"])

    if not cli:
        return {
            "cli_available": False,
            "logged_in": False,
            "account": "",
            "login_in_progress": False,
            "auth_url": "",
            "message": "CLI 'gdrive' tidak ditemukan.",
        }

    try:
        code, out, err = _run_gdrive(["auth", "status"], timeout=15)
        combined = f"{out}\n{err}".strip()
        lower = combined.lower()
        email_match = EMAIL_RE.search(combined)
        account = email_match.group(1) if email_match else ""

        if code == 0 and "not logged in" not in lower and "no credentials" not in lower:
            return {
                "cli_available": True,
                "logged_in": True,
                "account": account,
                "login_in_progress": False,
                "auth_url": "",
                "message": f"Terhubung sebagai {account}" if account else "Google Drive terhubung.",
            }

        # Fallback probe for Antigravity managed proxy environments (quota prints plain text even with --json)
        q_code, q_out, _ = _run_gdrive(["readonly", "quota"], timeout=15)
        if q_code == 0 and ("used:" in q_out.lower() or "limit:" in q_out.lower()):
            return {
                "cli_available": True,
                "logged_in": True,
                "account": account,
                "login_in_progress": False,
                "auth_url": "",
                "message": "Google Drive terhubung.",
            }
    except Exception as exc:
        last_error = str(exc)

    msg = (
        "Menunggu persetujuan login di browser..."
        if in_progress
        else (last_error or "Belum login ke Google Drive.")
    )
    return {
        "cli_available": True,
        "logged_in": False,
        "account": "",
        "login_in_progress": in_progress,
        "auth_url": auth_url,
        "message": msg,
    }


def start_oauth_login() -> dict[str, Any]:
    """Launch gdrive auth login in background, capture the OAuth URL, and open browser."""
    cli = find_gdrive_cli()
    if not cli:
        raise RuntimeError("CLI 'gdrive' tidak ditemukan.")

    current = get_auth_status()
    if current["logged_in"]:
        return {
            "ok": True,
            "already_logged_in": True,
            "account": current["account"],
            "auth_url": "",
            "message": current["message"],
        }

    with _LOGIN_LOCK:
        existing_proc = _LOGIN_STATE.get("process")
        if _LOGIN_STATE["in_progress"] and existing_proc and existing_proc.poll() is None:
            return {
                "ok": True,
                "already_in_progress": True,
                "auth_url": _LOGIN_STATE["auth_url"],
                "message": "Proses login sedang berjalan. Selesaikan otorisasi di halaman Google.",
            }

        proc = subprocess.Popen(
            [cli, "auth", "login", "--timeout", "5m"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            stdin=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        _LOGIN_STATE["in_progress"] = True
        _LOGIN_STATE["auth_url"] = ""
        _LOGIN_STATE["last_error"] = ""
        _LOGIN_STATE["process"] = proc

    url_event = threading.Event()

    def _reader() -> None:
        output_lines: list[str] = []
        assert proc.stdout is not None
        for line in proc.stdout:
            output_lines.append(line)
            m = AUTH_URL_RE.search(line)
            if m:
                with _LOGIN_LOCK:
                    _LOGIN_STATE["auth_url"] = m.group(1)
                url_event.set()
        ret = proc.wait()
        joined = "".join(output_lines).strip()
        with _LOGIN_LOCK:
            _LOGIN_STATE["in_progress"] = False
            _LOGIN_STATE["process"] = None
            if ret != 0:
                _LOGIN_STATE["last_error"] = (
                    "Login dibatalkan atau waktu otorisasi habis."
                    if "timed out" in joined.lower()
                    else (joined.splitlines()[-1] if joined else "Login Google Drive gagal.")
                )
            else:
                _LOGIN_STATE["auth_url"] = ""
                _LOGIN_STATE["last_error"] = ""
        url_event.set()

    threading.Thread(target=_reader, daemon=True).start()
    url_event.wait(timeout=8.0)

    with _LOGIN_LOCK:
        captured_url = str(_LOGIN_STATE["auth_url"])
        err_msg = str(_LOGIN_STATE["last_error"])

    if not captured_url and err_msg:
        raise RuntimeError(err_msg)

    if captured_url:
        try:
            webbrowser.open(captured_url)
        except Exception:
            pass

    return {
        "ok": True,
        "auth_url": captured_url,
        "message": (
            "Halaman login Google sudah dibuka. Pilih akun Google Drive Anda dan izinkan akses."
            if captured_url
            else "Memulai proses login Google Drive..."
        ),
    }


def logout_drive() -> dict[str, Any]:
    """Remove stored standalone gdrive credentials."""
    with _LOGIN_LOCK:
        proc = _LOGIN_STATE.get("process")
        if proc and proc.poll() is None:
            proc.terminate()
        _LOGIN_STATE["in_progress"] = False
        _LOGIN_STATE["auth_url"] = ""
        _LOGIN_STATE["last_error"] = ""
        _LOGIN_STATE["process"] = None

    code, out, err = _run_gdrive(["auth", "logout"], timeout=15)
    if code != 0:
        raise RuntimeError(err or out or "Gagal logout Google Drive.")
    return {"ok": True, "logged_in": False, "message": "Akun Google Drive telah keluar."}


def check_drive_folder(url_or_id: str) -> dict[str, Any]:
    """Verify that the supplied Google Drive folder link/ID exists and is accessible."""
    folder_id = extract_folder_id(url_or_id)
    code, out, err = _run_gdrive(["readonly", "info", folder_id, "--json"])
    if code != 0:
        raise RuntimeError(_friendly_cli_error(err, out))

    try:
        info = json.loads(out)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Respons info folder tidak valid: {exc}") from exc

    mime = info.get("mimeType", "")
    if mime and mime != "application/vnd.google-apps.folder":
        raise ValueError("Link yang dimasukkan mengarah ke file, bukan folder Google Drive.")

    return {
        "ok": True,
        "folder_id": info.get("id", folder_id),
        "folder_name": info.get("name", "Folder Google Drive"),
        "folder_url": info.get("webViewLink") or f"https://drive.google.com/drive/folders/{folder_id}",
    }


def upload_as_spreadsheet(local_xlsx: str | Path, folder_url_or_id: str) -> dict[str, Any]:
    """Upload a local .xlsx workbook to Google Drive and convert it directly into a Google Spreadsheet."""
    folder_id = extract_folder_id(folder_url_or_id)
    xlsx_path = Path(local_xlsx)
    if not xlsx_path.exists():
        raise FileNotFoundError(f"File lokal tidak ditemukan: {xlsx_path}")

    code, out, err = _run_gdrive(
        [
            "mutate",
            "upload",
            str(xlsx_path),
            "--mime-type",
            "application/vnd.google-apps.spreadsheet",
            "--parent",
            folder_id,
            "--json",
        ]
    )
    if code != 0:
        raise RuntimeError(_friendly_cli_error(err, out))

    file_id = ""
    file_name = xlsx_path.stem
    try:
        parsed = json.loads(out)
        if isinstance(parsed, dict):
            file_id = str(parsed.get("id") or parsed.get("fileId") or "")
            file_name = str(parsed.get("name") or file_name)
    except json.JSONDecodeError:
        m = re.search(r'"id"\s*:\s*"([A-Za-z0-9_-]{10,})"', out)
        if m:
            file_id = m.group(1)

    if not file_id:
        raise RuntimeError("Upload selesai tetapi ID Google Spreadsheet tidak terbaca dari output.")

    return {
        "ok": True,
        "file_id": file_id,
        "file_name": file_name,
        "folder_id": folder_id,
        "spreadsheet_url": f"https://docs.google.com/spreadsheets/d/{file_id}/edit",
    }
