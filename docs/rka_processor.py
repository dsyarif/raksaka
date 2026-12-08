"""Core transformation and merging engine for RKA Penetapan & Perubahan spreadsheets."""

from __future__ import annotations

import argparse
from copy import copy
import math
from pathlib import Path
import re
from typing import Any

import openpyxl
from openpyxl.cell.cell import MergedCell
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink

STANDARD_TOP_TITLE = (
    "Rincian Anggaran Belanja Menurut Program dan Kegiatan "
    "Satuan Kerja Perangkat Daerah"
)
STANDARD_RINCIAN_TITLE = (
    "Rincian Anggaran Belanja Kegiatan Satuan Kerja Perangkat Daerah"
)

# Column A (width 4.5) is reserved as a breathing margin, matching Kertas Kerja Perubahan 2025.
PERUBAHAN_COL_WIDTHS: dict[str, float] = {
    "A": 4.5,
    "B": 21.0,
    "C": 36.0,
    "D": 15.5,
    "E": 13.0,
    "F": 15.0,
    "G": 7.0,
    "H": 14.5,
    "I": 15.5,
    "J": 13.0,
    "K": 15.0,
    "L": 7.0,
    "M": 14.5,
    "N": 14.5,
}

PERUBAHAN_WIDENED_COLS: dict[str, float] = {
    "H": 18.0,
    "M": 18.0,
    "N": 18.0,
}

PENETAPAN_COL_WIDTHS: dict[str, float] = {
    "A": 4.5,
    "B": 22.0,
    "C": 46.0,
    "D": 18.0,
    "E": 14.0,
    "F": 15.0,
    "G": 7.0,
    "H": 14.5,
}

PENETAPAN_WIDENED_COLS: dict[str, float] = {
    "F": 16.0,
    "H": 18.0,
}

# Palette directly learned from Kertas Kerja Perubahan 2025.
COLOR_NAV_TEAL = "0C343D"
COLOR_PASTEL_ROSE = "E6B8AF"
COLOR_PASTEL_SAGE = "D9EAD3"
COLOR_PASTEL_SKY = "CFE2F3"
COLOR_HEADER_NEUTRAL = "ECEFF1"
COLOR_TOTAL_PENETAPAN = "EEF6FB"
COLOR_TOTAL_PERUBAHAN = "EEF5F0"
COLOR_LINK_TEAL = "006978"
COLOR_BORDER_BLACK = "FF000000"

# Curated short labels (<= 27 chars after "NN. ") matching BKPSDM Kota Pekalongan sub-kegiatan.
CURATED_SHORT_NAMES: dict[str, str] = {
    "5.03.01.2.01.0001": "Dokumen Perencanaan PD",
    "5.03.01.2.01.0002": "Dokumen RKA-SKPD",
    "5.03.01.2.01.0007": "Evaluasi Kinerja PD",
    "5.03.01.2.02.0001": "Gaji & Tunjangan ASN",
    "5.03.01.2.02.0003": "Penatausahaan Keuangan",
    "5.03.01.2.02.0005": "Laporan Keuangan SKPD",
    "5.03.01.2.05.0002": "Pakaian Dinas & Atribut",
    "5.03.01.2.06.0001": "Instalasi Listrik Kantor",
    "5.03.01.2.06.0002": "Peralatan Kantor",
    "5.03.01.2.06.0003": "Peralatan Rumah Tangga",
    "5.03.01.2.06.0004": "Bahan Logistik Kantor",
    "5.03.01.2.06.0005": "Barang Cetakan & Ganda",
    "5.03.01.2.06.0006": "Bahan Bacaan & Per-UU",
    "5.03.01.2.06.0009": "Rapat Koordinasi SKPD",
    "5.03.01.2.08.0001": "Jasa Surat Menyurat",
    "5.03.01.2.08.0002": "Jasa Komunikasi & Listrik",
    "5.03.01.2.08.0004": "Jasa Pelayanan Kantor",
    "5.03.01.2.09.0001": "Pemeliharaan Kendaraan",
    "5.03.01.2.09.0009": "Pemeliharaan Gedung",
    "5.03.01.2.09.0010": "Pemeliharaan Sarpras",
    "5.03.02.2.01.0003": "Pengadaan PNS & PPPK",
    "5.03.02.2.01.0010": "Sistem Info Kepegawaian",
    "5.03.02.2.02.0001": "Mutasi ASN",
    "5.03.02.2.02.0002": "Kenaikan Pangkat ASN",
    "5.03.02.2.02.0003": "Promosi ASN",
    "5.03.02.2.03.0002": "Assessment Center",
    "5.03.02.2.03.0004": "Pendidikan Lanjutan ASN",
    "5.03.02.2.04.0004": "Penghargaan Pegawai",
    "5.03.02.2.04.0007": "Pembinaan Disiplin ASN",
    "5.04.02.2.01.0003": "Kompetensi Teknis Umum",
    "5.04.02.2.02.0007": "Kompetensi Pimpinan & JF",
}

INVALID_SHEET_CHARS_RE = re.compile(r"[\\/?*\[\]:]")
BOILERPLATE_PREFIXES = (
    "Koordinasi dan Penyusunan ",
    "Penyusunan ",
    "Penyediaan ",
    "Pelaksanaan ",
    "Pengelolaan ",
    "Penyelenggaraan ",
    "Pengadaan ",
)


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def _clean_multiline(value: Any) -> Any:
    """Collapse blank lines introduced inside SIPD metadata cells while keeping intentional single line breaks."""
    if not isinstance(value, str):
        return value
    cleaned = re.sub(r"\r\n?", "\n", value)
    cleaned = re.sub(r"\n{2,}", " ", cleaned)
    return cleaned.strip()


def _kode_sort_key(kode_sub: str, fallback_name: str) -> tuple:
    """Sort strictly by numeric segments of Kode Sub Kegiatan inside the document."""
    cleaned = kode_sub.strip()
    if not cleaned:
        return ((1, "zzzz"), fallback_name.lower())
    segments = []
    for part in cleaned.split("."):
        if part.isdigit():
            segments.append((0, int(part), ""))
        else:
            segments.append((1, 0, part.lower()))
    return ((0, tuple(segments)), fallback_name.lower())


def _sheet_name_escape(name: str) -> str:
    return name.replace("'", "''")


def validate_sheet_name(name: str) -> str | None:
    """Return error message if sheet name violates Excel rules, else None."""
    stripped = name.strip()
    if not stripped:
        return "Nama sheet tidak boleh kosong."
    if len(stripped) > 31:
        return f"Nama sheet '{stripped}' melebihi batas 31 karakter ({len(stripped)})."
    if INVALID_SHEET_CHARS_RE.search(stripped):
        return f"Nama sheet '{stripped}' mengandung karakter terlarang (\\ / ? * [ ] :)."
    if stripped.upper() == "MENU":
        return "Nama sheet 'MENU' sudah dipakai untuk daftar isi."
    return None


def generate_sheet_name(
    index_prefix: str,
    kode_sub: str,
    sub_kegiatan_name: str,
    used_names: set[str],
) -> str:
    """Build a unique <=31-char sheet name from index prefix and sub-kegiatan name."""
    short = CURATED_SHORT_NAMES.get(kode_sub.strip())
    if not short:
        candidate = _clean_text(sub_kegiatan_name)
        for prefix in BOILERPLATE_PREFIXES:
            if candidate.lower().startswith(prefix.lower()):
                candidate = candidate[len(prefix) :].strip()
                break
        candidate = candidate.replace("Perangkat Daerah", "PD")
        candidate = re.sub(r"\bdan\b", "&", candidate)
        short = INVALID_SHEET_CHARS_RE.sub("-", candidate)

    prefix_str = f"{index_prefix}. " if index_prefix else ""
    max_short_len = max(1, 31 - len(prefix_str))
    base = f"{prefix_str}{short[:max_short_len]}".strip()
    base = INVALID_SHEET_CHARS_RE.sub("-", base)[:31].rstrip()

    if base.upper() == "MENU":
        base = f"{prefix_str}Sheet"[:31]

    unique_name = base
    counter = 2
    while unique_name.lower() in used_names:
        suffix = f" ({counter})"
        unique_name = f"{base[: 31 - len(suffix)]}{suffix}"
        counter += 1
    used_names.add(unique_name.lower())
    return unique_name


def discover_rka_files(input_dir: str | Path, exclude_path: Path | None = None) -> list[Path]:
    """Discover all source RKA .xlsx files inside input_dir, skipping temp and generated output files."""
    folder = Path(input_dir)
    if not folder.exists() or not folder.is_dir():
        raise FileNotFoundError(f"Folder sumber tidak ditemukan: {folder}")

    exclude_resolved = exclude_path.resolve() if exclude_path else None
    candidates: list[Path] = []
    for entry in folder.iterdir():
        if not entry.is_file():
            continue
        if entry.suffix.lower() != ".xlsx":
            continue
        if entry.name.startswith("~$"):
            continue
        if exclude_resolved and entry.resolve() == exclude_resolved:
            continue
        if "gabungan" in entry.stem.lower() or entry.stem.startswith("_verify_") or entry.stem.startswith("_test_"):
            continue
        candidates.append(entry)

    candidates.sort(key=lambda p: p.name.lower())
    return candidates


def _detect_doc_type(ws, r_kr_header: int) -> str:
    """Distinguish RKA Perubahan (13 cols) from RKA Penetapan (7 cols)."""
    orig_max_col = ws.max_column
    if orig_max_col <= 7:
        return "penetapan"
    h_val = _clean_text(ws.cell(r_kr_header, 8).value)
    m_val = _clean_text(ws.cell(r_kr_header, 13).value)
    if "Sesudah" in h_val or "Bertambah" in m_val:
        return "perubahan"
    return "penetapan"


def _find_anchors(ws) -> dict[str, Any]:
    anchors: dict[str, Any] = {
        "r_top_title": None,
        "r_meta_start": None,
        "r_ind_title": None,
        "r_kr_header": None,
        "r_rincian_title": None,
        "r_jumlah": None,
        "doc_type": None,
    }
    for r in range(1, ws.max_row + 1):
        val = ws.cell(r, 1).value
        if not isinstance(val, str):
            continue
        text = val.strip()
        if "Rincian Anggaran Belanja Menurut Program" in text and anchors["r_top_title"] is None:
            anchors["r_top_title"] = r
        elif text == "Urusan Pemerintahan" and anchors["r_meta_start"] is None:
            anchors["r_meta_start"] = r
        elif "Indikator dan Tolok Ukur" in text and anchors["r_ind_title"] is None:
            anchors["r_ind_title"] = r
        elif text == "Kode Rekening" and anchors["r_kr_header"] is None:
            anchors["r_kr_header"] = r
            anchors["r_rincian_title"] = r - 1
            anchors["doc_type"] = _detect_doc_type(ws, r)
        elif anchors["r_kr_header"] is not None and r > anchors["r_kr_header"]:
            if "Jumlah Anggaran Sub Kegiatan" in text and anchors["r_jumlah"] is None:
                anchors["r_jumlah"] = r
            elif text == "Jumlah" and anchors["r_jumlah"] is None:
                anchors["r_jumlah"] = r
    return anchors


def _parse_sub_kegiatan(raw_sub: str) -> tuple[str, str]:
    cleaned = _clean_text(raw_sub)
    match = re.match(r"^([0-9X]+\.[0-9X]+\.[0-9.]+\.[0-9]+)\s+(.*)$", cleaned)
    if match:
        return match.group(1), match.group(2).strip()
    return "", cleaned


def _to_number(val: Any) -> float:
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        cleaned = val.replace("Rp", "").replace(".", "").replace(",", ".").strip()
        try:
            return float(cleaned)
        except ValueError:
            return 0.0
    return 0.0


def _extract_tahun_anggaran(ws, meta: dict[str, str]) -> str:
    for r in (1, 2, 3):
        val = _clean_text(ws.cell(r, 1).value)
        m = re.search(r"Tahun Anggaran\s+(\d{4})", val)
        if m:
            return m.group(1)
    alokasi_years = sorted(
        int(k.replace("Alokasi", "").strip())
        for k in meta
        if re.match(r"^Alokasi\s+\d{4}$", k)
    )
    if len(alokasi_years) >= 2:
        return str(alokasi_years[1])
    if alokasi_years:
        return str(alokasi_years[0])
    return ""


def _inspect_raw_file(path: Path) -> dict[str, Any]:
    """Read metadata and structural anchors from one RKA workbook before sorting."""
    wb = openpyxl.load_workbook(path, data_only=False)
    if "MENU" in wb.sheetnames and len(wb.sheetnames) > 1:
        wb.close()
        raise ValueError("File ini terlihat sudah merupakan file gabungan (memiliki sheet MENU).")

    ws = wb.active
    anchors = _find_anchors(ws)
    if (
        anchors["r_meta_start"] is None
        or anchors["r_ind_title"] is None
        or anchors["r_kr_header"] is None
        or anchors["r_jumlah"] is None
    ):
        wb.close()
        raise ValueError(f"Struktur RKA tidak dikenali pada file: {path.name}")

    doc_type = anchors["doc_type"]
    r_meta_start = anchors["r_meta_start"]
    r_ind_title = anchors["r_ind_title"]
    r_kr_header = anchors["r_kr_header"]
    r_rincian_title = anchors["r_rincian_title"]
    r_jumlah = anchors["r_jumlah"]

    meta: dict[str, str] = {}
    for r in range(r_meta_start, r_ind_title - 1):
        label = _clean_text(ws.cell(r, 1).value)
        if not label:
            continue
        col_b = ws.cell(r, 2).value
        col_c = ws.cell(r, 3).value
        val = col_c if _clean_text(col_b) == ":" else col_b
        meta[label] = _clean_text(val)

    kode_sub, nama_sub = _parse_sub_kegiatan(meta.get("Sub Kegiatan", ""))
    tahun_anggaran = _extract_tahun_anggaran(ws, meta)

    rincian_title_text = _clean_text(ws.cell(r_rincian_title, 1).value) if r_rincian_title else ""
    is_ringkasan_paket = (
        anchors["r_top_title"] is None or "Ringkasan Paket" in rincian_title_text
    )

    data_rows = r_jumlah - (r_kr_header + 3)
    first_item_text = _clean_text(ws.cell(r_kr_header + 3, 1).value)
    is_zero_budget = data_rows <= 1 and "Belum ada rincian belanja" in first_item_text

    if doc_type == "penetapan":
        pagu_penetapan = _to_number(ws.cell(r_jumlah, 7).value)
        pagu_sebelum = pagu_penetapan
        pagu_sesudah = pagu_penetapan
        selisih = 0.0
        col_count = 7
    else:
        pagu_sebelum = _to_number(ws.cell(r_jumlah, 7).value)
        pagu_sesudah = _to_number(ws.cell(r_jumlah, 12).value)
        pagu_penetapan = pagu_sesudah
        selisih = _to_number(ws.cell(r_jumlah, 13).value)
        col_count = 13

    if is_ringkasan_paket:
        status_code = "anomaly"
        status_label = "Format Ringkasan Paket (Diseragamkan)"
    elif is_zero_budget:
        status_code = "zero"
        status_label = "Belum Ada Rincian (Rp 0)"
    else:
        status_code = "standard"
        status_label = "RKA Penetapan (7 Kolom)" if doc_type == "penetapan" else "RKA Perubahan (13 Kolom)"

    row_count_source = ws.max_row
    wb.close()

    return {
        "filename": path.name,
        "filepath": str(path),
        "doc_type": doc_type,
        "doc_type_label": f"Penetapan {tahun_anggaran}".strip() if doc_type == "penetapan" else f"Perubahan {tahun_anggaran}".strip(),
        "tahun_anggaran": tahun_anggaran,
        "col_count": col_count,
        "kode_sub": kode_sub,
        "nama_sub": nama_sub,
        "program": meta.get("Program", ""),
        "kegiatan": meta.get("Kegiatan", ""),
        "pagu_penetapan": pagu_penetapan,
        "pagu_sebelum": pagu_sebelum,
        "pagu_sesudah": pagu_sesudah,
        "selisih": selisih,
        "is_ringkasan_paket": is_ringkasan_paket,
        "is_zero_budget": is_zero_budget,
        "status_code": status_code,
        "status_label": status_label,
        "source_rows": row_count_source,
        "r_jumlah_source": r_jumlah,
    }


def scan_folder(
    input_dir: str | Path,
    exclude_output: str | Path | None = None,
    doc_mode: str = "auto",
) -> dict[str, Any]:
    """Scan all RKA files, sort by Kode Sub Kegiatan inside each file, and number sequentially."""
    exclude_path = Path(exclude_output) if exclude_output else None
    files = discover_rka_files(input_dir, exclude_path=exclude_path)
    raw_items: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    for path in files:
        try:
            raw_items.append(_inspect_raw_file(path))
        except Exception as exc:
            errors.append({"filename": path.name, "error": str(exc)})

    raw_items.sort(key=lambda item: _kode_sort_key(item["kode_sub"], item["filename"]))

    used_names: set[str] = set()
    pad_width = 3 if len(raw_items) >= 100 else 2
    items: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_items, start=1):
        prefix = str(idx).zfill(pad_width)
        item_copy = dict(item)
        item_copy["index"] = idx
        item_copy["index_prefix"] = prefix
        item_copy["suggested_sheet_name"] = generate_sheet_name(
            prefix, item["kode_sub"], item["nama_sub"], used_names
        )
        items.append(item_copy)

    penetapan_count = sum(1 for item in items if item["doc_type"] == "penetapan")
    perubahan_count = sum(1 for item in items if item["doc_type"] == "perubahan")
    detected_types = sorted({item["doc_type"] for item in items})
    is_mixed_types = len(detected_types) > 1
    detected_doc_type = (
        detected_types[0]
        if len(detected_types) == 1
        else ("mixed" if is_mixed_types else "unknown")
    )
    resolved_doc_type = (
        doc_mode
        if doc_mode in ("penetapan", "perubahan")
        else detected_doc_type
    )
    detected_years = sorted({item["tahun_anggaran"] for item in items if item["tahun_anggaran"]})
    tahun_anggaran = detected_years[0] if len(detected_years) == 1 else ", ".join(detected_years)

    total_sebelum = sum(item["pagu_sebelum"] for item in items)
    total_sesudah = sum(item["pagu_sesudah"] for item in items)
    total_penetapan = sum(item["pagu_penetapan"] for item in items)
    anomaly_count = sum(1 for item in items if item["is_ringkasan_paket"])
    zero_count = sum(1 for item in items if item["is_zero_budget"])

    return {
        "input_dir": str(Path(input_dir).resolve()),
        "file_count": len(items),
        "doc_mode": doc_mode,
        "detected_doc_type": detected_doc_type,
        "resolved_doc_type": resolved_doc_type,
        "is_mixed_types": is_mixed_types,
        "penetapan_count": penetapan_count,
        "perubahan_count": perubahan_count,
        "tahun_anggaran": tahun_anggaran,
        "sort_method": "kode_dokumen",
        "total_pagu_penetapan": total_penetapan,
        "total_pagu_sebelum": total_sebelum,
        "total_pagu_sesudah": total_sesudah,
        "total_selisih": total_sesudah - total_sebelum,
        "anomaly_count": anomaly_count,
        "zero_count": zero_count,
        "items": items,
        "errors": errors,
    }


def _lexend_font(size: float = 10.0, bold: bool = False, italic: bool = False, color: str | None = None, underline: str | None = None) -> Font:
    return Font(
        name="Lexend",
        size=size,
        bold=bold,
        italic=italic,
        color=color,
        underline=underline,
    )


def _estimate_wrapped_lines(text: Any, col_width: float) -> int:
    if text is None:
        return 1
    s = str(text)
    if not s:
        return 1
    usable_chars = max(8, int(col_width * 0.88))
    total_lines = 0
    for paragraph in s.split("\n"):
        if not paragraph:
            total_lines += 1
        else:
            total_lines += max(1, math.ceil(len(paragraph) / usable_chars))
    return max(1, total_lines)


def _apply_dynamic_row_height(
    ws,
    row_idx: int,
    col_widths: dict[int, float],
    max_col: int,
    min_height: float = 19.0,
) -> None:
    max_lines = 1
    merged_spans: dict[int, float] = {}
    for m_range in ws.merged_cells.ranges:
        if m_range.min_row <= row_idx <= m_range.max_row:
            total_w = sum(col_widths.get(c, 12.0) for c in range(m_range.min_col, m_range.max_col + 1))
            merged_spans[m_range.min_col] = total_w

    for c in range(2, max_col + 1):
        cell = ws.cell(row_idx, c)
        if isinstance(cell, MergedCell) or cell.value is None:
            continue
        eff_width = merged_spans.get(c, col_widths.get(c, 12.0))
        lines = _estimate_wrapped_lines(cell.value, eff_width)
        if lines > max_lines:
            max_lines = lines

    computed = max(min_height, max_lines * 15.2 + 6.0)
    ws.row_dimensions[row_idx].height = round(computed, 1)


def _strip_formulas(val: Any) -> Any:
    if isinstance(val, str) and val.startswith("="):
        return None
    return val


def _apply_border_range(ws, min_row: int, max_row: int, min_col: int, max_col: int, border: Border) -> None:
    for r in range(min_row, max_row + 1):
        for c in range(min_col, max_col + 1):
            ws.cell(r, c).border = border


def _fill_range(ws, row_idx: int, min_col: int, max_col: int, fill: PatternFill) -> None:
    for c in range(min_col, max_col + 1):
        ws.cell(row_idx, c).fill = fill


def transform_sheet(src_ws, dst_ws, options: dict[str, Any]) -> dict[str, Any]:
    """Transform one Penetapan or Perubahan sheet following the Kertas Kerja Perubahan 2025 layout."""
    include_back_link = bool(options.get("include_back_link", True))
    standardize_headers = bool(options.get("standardize_headers", True))
    auto_widen_numbers = bool(options.get("auto_widen_numbers", True))

    anchors = _find_anchors(src_ws)
    r_meta_start = anchors["r_meta_start"]
    r_ind_title = anchors["r_ind_title"]
    r_kr_header = anchors["r_kr_header"]
    r_rincian_title = anchors["r_rincian_title"]
    r_jumlah = anchors["r_jumlah"]
    doc_type = anchors["doc_type"]

    if None in (r_meta_start, r_ind_title, r_kr_header, r_rincian_title, r_jumlah, doc_type):
        raise ValueError("Worksheet sumber tidak memiliki anchor RKA yang lengkap.")

    is_penetapan = doc_type == "penetapan"
    col_offset = 1  # Column A is a clean left margin; table starts in Column B.
    src_max_col = 7 if is_penetapan else 13
    dest_max_col = src_max_col + col_offset  # 8 (H) for Penetapan, 14 (N) for Perubahan

    thin_side = Side(style="thin", color=COLOR_BORDER_BLACK)
    table_border = Border(top=thin_side, bottom=thin_side, left=thin_side, right=thin_side)

    fill_nav = PatternFill(fill_type="solid", fgColor=COLOR_NAV_TEAL)
    fill_rose = PatternFill(fill_type="solid", fgColor=COLOR_PASTEL_ROSE)
    fill_sage = PatternFill(fill_type="solid", fgColor=COLOR_PASTEL_SAGE)
    fill_sky = PatternFill(fill_type="solid", fgColor=COLOR_PASTEL_SKY)
    fill_neutral = PatternFill(fill_type="solid", fgColor=COLOR_HEADER_NEUTRAL)
    fill_total = PatternFill(
        fill_type="solid",
        fgColor=COLOR_TOTAL_PENETAPAN if is_penetapan else COLOR_TOTAL_PERUBAHAN,
    )

    dst_ws.views.sheetView[0].showGridLines = True
    dst_ws.freeze_panes = "A2"

    # Column widths (Column A = 4.5 breathing margin)
    base_widths = PENETAPAN_COL_WIDTHS if is_penetapan else PERUBAHAN_COL_WIDTHS
    effective_widths: dict[str, float] = dict(base_widths)
    if auto_widen_numbers:
        effective_widths.update(PENETAPAN_WIDENED_COLS if is_penetapan else PERUBAHAN_WIDENED_COLS)

    col_width_by_idx: dict[int, float] = {}
    for idx in range(1, dest_max_col + 1):
        letter = get_column_letter(idx)
        w = effective_widths[letter]
        dst_ws.column_dimensions[letter].width = w
        col_width_by_idx[idx] = w

    # Row 1: Pinned 'Menu Halaman' navigation pill in B1
    if include_back_link:
        nav_cell = dst_ws.cell(1, 2, "Menu Halaman")
        nav_cell.hyperlink = Hyperlink(
            ref="B1",
            location="'MENU'!A1",
            display="Menu Halaman",
            tooltip="Kembali ke Menu Halaman",
        )
        nav_cell.font = _lexend_font(size=10.0, bold=True, color="FFFFFF")
        nav_cell.fill = fill_nav
        nav_cell.alignment = Alignment(horizontal="center", vertical="center")
        dst_ws.row_dimensions[1].height = 26.0
    else:
        dst_ws.row_dimensions[1].height = 10.0

    dst_ws.row_dimensions[2].height = 8.0

    # Row 3: Standardized top title across B3:H3 (Penetapan) or B3:N3 (Perubahan)
    title_cell = dst_ws.cell(3, 2, STANDARD_TOP_TITLE)
    title_cell.font = _lexend_font(size=11.0, bold=True)
    title_cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    dst_ws.merge_cells(start_row=3, start_column=2, end_row=3, end_column=dest_max_col)
    dst_ws.row_dimensions[3].height = 24.0

    # Rows 4..19: Metadata block (Col B label, Col C..dest_max_col merged value, no ':' column)
    dest_r = 4
    for src_r in range(r_meta_start, r_ind_title - 1):
        label = src_ws.cell(src_r, 1).value
        if label is None:
            continue
        col_b_val = src_ws.cell(src_r, 2).value
        col_c_val = src_ws.cell(src_r, 3).value
        meta_val = col_c_val if _clean_text(col_b_val) == ":" else col_b_val
        meta_val = _clean_multiline(meta_val)

        c_label = dst_ws.cell(dest_r, 2, label)
        c_label.font = _lexend_font(size=10.0, bold=True)
        c_label.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        c_val = dst_ws.cell(dest_r, 3, meta_val)
        c_val.font = _lexend_font(size=10.0, bold=False)
        c_val.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        dst_ws.merge_cells(start_row=dest_r, start_column=3, end_row=dest_r, end_column=dest_max_col)

        _apply_dynamic_row_height(dst_ws, dest_r, col_width_by_idx, dest_max_col, min_height=20.0)
        dest_r += 1

    # Blank spacer row
    dst_ws.row_dimensions[dest_r].height = 10.0
    dest_r += 1

    # Indikator section title
    dest_ind_title = dest_r
    ind_title_val = src_ws.cell(r_ind_title, 1).value or "Indikator dan Tolok Ukur Kinerja Kegiatan"
    c_ind = dst_ws.cell(dest_ind_title, 2, ind_title_val)
    c_ind.font = _lexend_font(size=10.0, bold=True)
    c_ind.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    dst_ws.merge_cells(start_row=dest_ind_title, start_column=2, end_row=dest_ind_title, end_column=dest_max_col)
    dst_ws.row_dimensions[dest_ind_title].height = 22.0
    dest_r += 1

    # Indikator table mapped cleanly across full B..H (Penetapan) or B..N (Perubahan)
    src_ind_end = r_rincian_title - 2
    if is_penetapan:
        # Header row: B (Indikator), C:F (Tolok Ukur Kinerja), G:H (Target Kinerja) in Pastel Sky
        hdr_r = dest_r
        dst_ws.cell(hdr_r, 2, "Indikator")
        dst_ws.cell(hdr_r, 3, "Tolok Ukur Kinerja")
        dst_ws.cell(hdr_r, 7, "Target Kinerja")
        dst_ws.merge_cells(start_row=hdr_r, start_column=3, end_row=hdr_r, end_column=6)
        dst_ws.merge_cells(start_row=hdr_r, start_column=7, end_row=hdr_r, end_column=8)
        for c in range(2, 9):
            cell = dst_ws.cell(hdr_r, c)
            cell.font = _lexend_font(size=10.0, bold=True)
            cell.fill = fill_sky
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = table_border
        dst_ws.row_dimensions[hdr_r].height = 24.0
        dest_r += 1

        # Data rows (skip source header row r_ind_title + 1)
        for src_r in range(r_ind_title + 2, src_ind_end + 1):
            v1 = _strip_formulas(src_ws.cell(src_r, 1).value)
            v2 = _strip_formulas(src_ws.cell(src_r, 2).value)
            v3 = _strip_formulas(src_ws.cell(src_r, 3).value)
            dst_ws.cell(dest_r, 2, v1)
            dst_ws.cell(dest_r, 3, v2)
            dst_ws.cell(dest_r, 7, v3)
            dst_ws.merge_cells(start_row=dest_r, start_column=3, end_row=dest_r, end_column=6)
            dst_ws.merge_cells(start_row=dest_r, start_column=7, end_row=dest_r, end_column=8)
            for c in range(2, 9):
                cell = dst_ws.cell(dest_r, c)
                cell.font = _lexend_font(size=10.0, bold=False)
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                cell.border = table_border
            _apply_dynamic_row_height(dst_ws, dest_r, col_width_by_idx, dest_max_col, min_height=22.0)
            dest_r += 1
    else:
        # Perubahan Indikator: Row 1 (Sebelum B:G Pastel Rose | Sesudah H:N Pastel Sage)
        r_h1 = dest_r
        r_h2 = dest_r + 1
        dst_ws.cell(r_h1, 2, "Sebelum")
        dst_ws.cell(r_h1, 8, "Sesudah")
        dst_ws.merge_cells(start_row=r_h1, start_column=2, end_row=r_h1, end_column=7)
        dst_ws.merge_cells(start_row=r_h1, start_column=8, end_row=r_h1, end_column=14)

        dst_ws.cell(r_h2, 2, "Indikator")
        dst_ws.cell(r_h2, 3, "Tolok Ukur Kinerja")
        dst_ws.cell(r_h2, 6, "Target Kinerja")
        dst_ws.cell(r_h2, 8, "Indikator")
        dst_ws.cell(r_h2, 9, "Tolok Ukur Kinerja")
        dst_ws.cell(r_h2, 13, "Target Kinerja")
        dst_ws.merge_cells(start_row=r_h2, start_column=3, end_row=r_h2, end_column=5)
        dst_ws.merge_cells(start_row=r_h2, start_column=6, end_row=r_h2, end_column=7)
        dst_ws.merge_cells(start_row=r_h2, start_column=9, end_row=r_h2, end_column=12)
        dst_ws.merge_cells(start_row=r_h2, start_column=13, end_row=r_h2, end_column=14)

        for r_h in (r_h1, r_h2):
            for c in range(2, 15):
                cell = dst_ws.cell(r_h, c)
                cell.font = _lexend_font(size=10.0, bold=True)
                cell.fill = fill_rose if c <= 7 else fill_sage
                cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
                cell.border = table_border
            dst_ws.row_dimensions[r_h].height = 23.0
        dest_r += 2

        for src_r in range(r_ind_title + 3, src_ind_end + 1):
            dst_ws.cell(dest_r, 2, _strip_formulas(src_ws.cell(src_r, 1).value))
            dst_ws.cell(dest_r, 3, _strip_formulas(src_ws.cell(src_r, 2).value))
            dst_ws.cell(dest_r, 6, _strip_formulas(src_ws.cell(src_r, 3).value))
            dst_ws.cell(dest_r, 8, _strip_formulas(src_ws.cell(src_r, 4).value))
            dst_ws.cell(dest_r, 9, _strip_formulas(src_ws.cell(src_r, 5).value))
            dst_ws.cell(dest_r, 13, _strip_formulas(src_ws.cell(src_r, 6).value))
            dst_ws.merge_cells(start_row=dest_r, start_column=3, end_row=dest_r, end_column=5)
            dst_ws.merge_cells(start_row=dest_r, start_column=6, end_row=dest_r, end_column=7)
            dst_ws.merge_cells(start_row=dest_r, start_column=9, end_row=dest_r, end_column=12)
            dst_ws.merge_cells(start_row=dest_r, start_column=13, end_row=dest_r, end_column=14)
            for c in range(2, 15):
                cell = dst_ws.cell(dest_r, c)
                cell.font = _lexend_font(size=10.0, bold=False)
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                cell.border = table_border
            _apply_dynamic_row_height(dst_ws, dest_r, col_width_by_idx, dest_max_col, min_height=22.0)
            dest_r += 1

    # Blank spacer row before Rincian Belanja
    dst_ws.row_dimensions[dest_r].height = 10.0
    dest_r += 1

    # Rincian Belanja section title
    dest_rincian_title = dest_r
    src_rincian_text = _clean_text(src_ws.cell(r_rincian_title, 1).value)
    rincian_text = STANDARD_RINCIAN_TITLE if standardize_headers else (src_rincian_text or STANDARD_RINCIAN_TITLE)
    c_rinc = dst_ws.cell(dest_rincian_title, 2, rincian_text)
    c_rinc.font = _lexend_font(size=10.0, bold=True)
    c_rinc.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    dst_ws.merge_cells(start_row=dest_rincian_title, start_column=2, end_row=dest_rincian_title, end_column=dest_max_col)
    dst_ws.row_dimensions[dest_rincian_title].height = 22.0
    dest_r += 1

    # Rincian Belanja table (shifted +1 col; stops right at r_jumlah, dropping TTD & TAPD)
    rinc_offset = dest_r - r_kr_header
    dest_kr_header = dest_r
    dest_num_row = dest_kr_header + 2
    dest_data_start = dest_kr_header + 3
    dest_jumlah = r_jumlah + rinc_offset

    numeric_src_cols = (5, 7) if is_penetapan else (5, 7, 10, 12, 13)
    center_src_cols = (3, 4, 5, 6) if is_penetapan else (3, 4, 5, 6, 8, 9, 10, 11)
    amount_src_cols = (7,) if is_penetapan else (7, 12, 13)

    for src_r in range(r_kr_header, r_jumlah + 1):
        curr_dest = src_r + rinc_offset
        is_header_row = curr_dest <= dest_num_row
        is_total_row = curr_dest == dest_jumlah
        row_has_unit_detail = (
            not is_header_row
            and not is_total_row
            and (
                src_ws.cell(src_r, 3).value is not None
                or src_ws.cell(src_r, 4).value is not None
                or (not is_penetapan and src_ws.cell(src_r, 8).value is not None)
            )
        )

        for src_col in range(1, src_max_col + 1):
            dest_col = src_col + col_offset
            sc = src_ws.cell(src_r, src_col)
            dc = dst_ws.cell(curr_dest, dest_col)
            src_val = None if isinstance(sc, MergedCell) else _strip_formulas(sc.value)

            # Force string type on Kode Rekening column so codes like "5.1" never become dates in Sheets.
            if not is_header_row and not is_total_row and src_col == 1 and src_val is not None:
                dc.value = str(src_val)
                dc.data_type = "s"
                dc.number_format = "@"
            else:
                dc.value = src_val

            src_bold = bool(sc.font.bold) if sc.font else False
            src_italic = bool(sc.font.italic) if sc.font else False
            dc.font = _lexend_font(
                size=10.0,
                bold=(True if (is_header_row or is_total_row) else src_bold),
                italic=src_italic,
            )
            dc.border = table_border

            if is_header_row:
                if curr_dest < dest_num_row:
                    if is_penetapan:
                        dc.fill = fill_sky
                    else:
                        if 4 <= dest_col <= 8:
                            dc.fill = fill_rose
                        elif 9 <= dest_col <= 13:
                            dc.fill = fill_sage
                        else:
                            dc.fill = fill_neutral
                else:
                    dc.fill = fill_neutral
                dc.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            elif is_total_row:
                dc.fill = fill_total
                ha = "right"
                dc.alignment = Alignment(horizontal=ha, vertical="center", wrap_text=True)
            else:
                if src_col in amount_src_cols:
                    ha = "right"
                elif row_has_unit_detail and src_col in center_src_cols:
                    ha = "center"
                elif src_col in (5, 10) and isinstance(dc.value, (int, float)):
                    ha = "center"
                else:
                    ha = "left"
                dc.alignment = Alignment(horizontal=ha, vertical="center", wrap_text=True)

            if isinstance(dc.value, (int, float)) and src_col in numeric_src_cols:
                dc.number_format = "#,##0.00;(#,##0.00)"

        dest_r = curr_dest + 1

    # Shift merged cells inside [r_kr_header, r_jumlah] by +1 col and +rinc_offset row
    for m_range in src_ws.merged_cells.ranges:
        if r_kr_header <= m_range.min_row and m_range.max_row <= r_jumlah and m_range.max_col <= src_max_col:
            dst_ws.merge_cells(
                start_row=m_range.min_row + rinc_offset,
                start_column=m_range.min_col + col_offset,
                end_row=m_range.max_row + rinc_offset,
                end_column=m_range.max_col + col_offset,
            )

    # Ensure borders on all cells inside merged ranges of the Rincian table
    _apply_border_range(dst_ws, dest_kr_header, dest_jumlah, 2, dest_max_col, table_border)

    for r in range(dest_kr_header, dest_jumlah + 1):
        min_h = 26.0 if r < dest_num_row else (24.0 if r == dest_jumlah else 20.0)
        _apply_dynamic_row_height(dst_ws, r, col_width_by_idx, dest_max_col, min_height=min_h)

    dst_ws.page_setup.orientation = dst_ws.ORIENTATION_LANDSCAPE
    dst_ws.page_setup.paperSize = dst_ws.PAPERSIZE_A4
    dst_ws.sheet_properties.pageSetUpPr.fitToPage = True
    dst_ws.page_setup.fitToWidth = 1
    dst_ws.page_setup.fitToHeight = 0

    return {"jumlah_row": dest_jumlah, "doc_type": doc_type}


def build_menu_sheet(
    wb: openpyxl.Workbook,
    records: list[dict[str, Any]],
    doc_type: str,
    tahun_anggaran: str = "",
) -> None:
    """Create MENU at index 0 with Column A margin, Lexend typography, and pastel accents."""
    ws = wb.create_sheet(title="MENU", index=0)
    ws.views.sheetView[0].showGridLines = True
    ws.freeze_panes = "A6"

    is_penetapan = doc_type == "penetapan"
    end_col = 6 if is_penetapan else 8  # Col B..F (Penetapan) or B..H (Perubahan)
    year_suffix = f" {tahun_anggaran}" if tahun_anggaran else ""

    thin_black = Side(style="thin", color=COLOR_BORDER_BLACK)
    double_black = Side(style="double", color=COLOR_BORDER_BLACK)

    fill_teal = PatternFill(fill_type="solid", fgColor=COLOR_NAV_TEAL)
    fill_sub = PatternFill(
        fill_type="solid",
        fgColor=COLOR_PASTEL_SKY if is_penetapan else COLOR_PASTEL_SAGE,
    )
    fill_total = PatternFill(
        fill_type="solid",
        fgColor=COLOR_TOTAL_PENETAPAN if is_penetapan else COLOR_TOTAL_PERUBAHAN,
    )

    ws.row_dimensions[1].height = 10.0

    # Banner Row 2 (B2:F2 or B2:H2)
    ws.merge_cells(start_row=2, start_column=2, end_row=2, end_column=end_col)
    title_text = (
        f"MENU HALAMAN - KERTAS KERJA ANGGARAN PENETAPAN{year_suffix}"
        if is_penetapan
        else f"MENU HALAMAN - KERTAS KERJA ANGGARAN PERUBAHAN{year_suffix}"
    )
    title_cell = ws.cell(2, 2, title_text)
    title_cell.font = _lexend_font(size=12.0, bold=True, color="FFFFFF")
    title_cell.fill = fill_teal
    title_cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 30.0

    # Subtitle Row 3
    ws.merge_cells(start_row=3, start_column=2, end_row=3, end_column=end_col)
    fmt_label = "Format Penetapan (7 Kolom)" if is_penetapan else "Format Perubahan (13 Kolom)"
    sub_cell = ws.cell(
        3,
        2,
        f"BKPSDM Kota Pekalongan | {fmt_label} | Urut Kode Dokumen",
    )
    sub_cell.font = _lexend_font(size=10.0, bold=False, color=COLOR_NAV_TEAL)
    sub_cell.fill = fill_sub
    sub_cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[3].height = 24.0
    ws.row_dimensions[4].height = 10.0

    if is_penetapan:
        headers = [
            "No",
            "Kode Sub Kegiatan",
            "Nama Sub Kegiatan",
            "Link Sheet",
            "Pagu Anggaran (Rp)",
        ]
        menu_widths = {1: 4.5, 2: 6.0, 3: 22.0, 4: 56.0, 5: 28.0, 6: 22.0}
    else:
        headers = [
            "No",
            "Kode Sub Kegiatan",
            "Nama Sub Kegiatan",
            "Link Sheet",
            "Pagu Sebelum (Rp)",
            "Pagu Sesudah (Rp)",
            "Bertambah/(Berkurang) (Rp)",
        ]
        menu_widths = {1: 4.5, 2: 6.0, 3: 22.0, 4: 56.0, 5: 28.0, 6: 20.0, 7: 20.0, 8: 20.0}

    header_border = Border(top=thin_black, bottom=thin_black, left=thin_black, right=thin_black)
    for idx, text in enumerate(headers, start=2):
        c = ws.cell(5, idx, text)
        c.font = _lexend_font(size=10.0, bold=True, color="FFFFFF")
        c.fill = fill_teal
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = header_border
    ws.row_dimensions[5].height = 30.0

    for col_idx, w in menu_widths.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = w

    row_border = Border(top=thin_black, bottom=thin_black, left=thin_black, right=thin_black)
    zebra_fill = PatternFill(fill_type="solid", fgColor="F8FAFC")
    white_fill = PatternFill(fill_type="solid", fgColor="FFFFFF")
    num_fmt = "#,##0.00;(#,##0.00)"

    start_row = 6
    for i, rec in enumerate(records):
        r = start_row + i
        sheet_name = rec["sheet_name"]
        esc = _sheet_name_escape(sheet_name)
        jml_row = rec["jumlah_row"]
        row_fill = zebra_fill if i % 2 == 1 else white_fill

        c_no = ws.cell(r, 2, i + 1)
        c_no.font = _lexend_font(size=10.0)
        c_no.alignment = Alignment(horizontal="center", vertical="center")

        c_kode = ws.cell(r, 3, rec["kode_sub"] or "-")
        c_kode.font = _lexend_font(size=10.0)
        c_kode.alignment = Alignment(horizontal="center", vertical="center")

        c_nama = ws.cell(r, 4, rec["nama_sub"] or rec["filename"])
        c_nama.font = _lexend_font(size=10.0, bold=False, color="142228")
        c_nama.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        c_sh = ws.cell(r, 5, sheet_name)
        c_sh.hyperlink = Hyperlink(
            ref=f"E{r}",
            location=f"'{esc}'!A1",
            display=sheet_name,
            tooltip=f"Buka sheet {sheet_name}",
        )
        c_sh.font = _lexend_font(size=10.0, bold=True, underline="single", color=COLOR_LINK_TEAL)
        c_sh.alignment = Alignment(horizontal="left", vertical="center")

        if is_penetapan:
            c_pagu = ws.cell(r, 6, f"='{esc}'!H{jml_row}")
            c_pagu.font = _lexend_font(size=10.0)
            c_pagu.number_format = num_fmt
            c_pagu.alignment = Alignment(horizontal="right", vertical="center")
        else:
            c_seb = ws.cell(r, 6, f"='{esc}'!H{jml_row}")
            c_seb.font = _lexend_font(size=10.0)
            c_seb.number_format = num_fmt
            c_seb.alignment = Alignment(horizontal="right", vertical="center")

            c_ses = ws.cell(r, 7, f"='{esc}'!M{jml_row}")
            c_ses.font = _lexend_font(size=10.0)
            c_ses.number_format = num_fmt
            c_ses.alignment = Alignment(horizontal="right", vertical="center")

            c_diff = ws.cell(r, 8, f"=G{r}-F{r}")
            c_diff.font = _lexend_font(size=10.0)
            c_diff.number_format = num_fmt
            c_diff.alignment = Alignment(horizontal="right", vertical="center")

        for col_idx in range(2, end_col + 1):
            cell = ws.cell(r, col_idx)
            cell.fill = row_fill
            cell.border = row_border

        lines = _estimate_wrapped_lines(c_nama.value, menu_widths[4])
        ws.row_dimensions[r].height = round(max(22.0, lines * 15.2 + 6.0), 1)

    end_row = start_row + len(records) - 1
    tot_row = end_row + 1
    tot_border = Border(top=thin_black, bottom=double_black, left=thin_black, right=thin_black)

    ws.merge_cells(start_row=tot_row, start_column=2, end_row=tot_row, end_column=5)
    tot_label = (
        "TOTAL ANGGARAN PENETAPAN SELURUH SUB KEGIATAN"
        if is_penetapan
        else "TOTAL ANGGARAN PERUBAHAN SELURUH SUB KEGIATAN"
    )
    c_tot_lbl = ws.cell(tot_row, 2, tot_label)
    c_tot_lbl.font = _lexend_font(size=10.0, bold=True, color=COLOR_NAV_TEAL)
    c_tot_lbl.alignment = Alignment(horizontal="right", vertical="center")

    for col_idx in range(6, end_col + 1):
        col_let = get_column_letter(col_idx)
        ws.cell(tot_row, col_idx, f"=SUM({col_let}{start_row}:{col_let}{end_row})" if records else 0)

    for col_idx in range(2, end_col + 1):
        c = ws.cell(tot_row, col_idx)
        c.fill = fill_total
        c.border = tot_border
        if col_idx >= 6:
            c.font = _lexend_font(size=10.0, bold=True, color=COLOR_NAV_TEAL)
            c.number_format = num_fmt
            c.alignment = Alignment(horizontal="right", vertical="center")

    ws.row_dimensions[tot_row].height = 26.0
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def suggest_output_filename(doc_type: str, tahun_anggaran: str = "") -> str:
    """Build a standard output filename for any period (Penetapan/Perubahan) and fiscal year."""
    periode = "Penetapan" if doc_type == "penetapan" else ("Perubahan" if doc_type == "perubahan" else "RKA")
    tahun = (tahun_anggaran or "").strip()
    if tahun:
        return f"Kertas Kerja Anggaran {periode} {tahun} - Gabungan.xlsx"
    return f"Kertas Kerja Anggaran {periode} - Gabungan.xlsx"


def process_rka_folder(
    input_dir: str | Path,
    output_path: str | Path | None = None,
    custom_sheet_names: dict[str, str] | None = None,
    options: dict[str, Any] | None = None,
    doc_mode: str = "auto",
    override_tahun: str | None = None,
) -> dict[str, Any]:
    """Transform all RKA files in input_dir and merge them into a single workbook with MENU."""
    opts = {
        "include_back_link": True,
        "standardize_headers": True,
        "auto_widen_numbers": True,
    }
    if options:
        opts.update(options)

    exclude_path = Path(output_path) if output_path else None
    scan_result = scan_folder(input_dir, exclude_output=exclude_path, doc_mode=doc_mode)
    if scan_result["errors"]:
        first_err = scan_result["errors"][0]
        raise ValueError(f"Gagal membaca '{first_err['filename']}': {first_err['error']}")
    if not scan_result["items"]:
        raise ValueError("Tidak ditemukan file RKA (.xlsx) yang valid pada folder tersebut.")

    if doc_mode == "auto" and scan_result["is_mixed_types"]:
        raise ValueError(
            f"Folder berisi campuran {scan_result['penetapan_count']} file Penetapan dan "
            f"{scan_result['perubahan_count']} file Perubahan. Pisahkan folder atau pilih mode yang sesuai."
        )

    target_doc_type = scan_result["resolved_doc_type"]
    if doc_mode in ("penetapan", "perubahan"):
        mismatched = [i["filename"] for i in scan_result["items"] if i["doc_type"] != doc_mode]
        if mismatched:
            raise ValueError(
                f"Mode '{doc_mode}' dipilih, tetapi {len(mismatched)} file tidak sesuai format (contoh: {mismatched[0]})."
            )

    resolved_tahun = (override_tahun or "").strip() or scan_result["tahun_anggaran"]
    out_path = Path(output_path) if output_path else Path(suggest_output_filename(target_doc_type, resolved_tahun))

    custom_map = custom_sheet_names or {}
    seen_lower: set[str] = set()
    resolved_items: list[dict[str, Any]] = []

    for item in scan_result["items"]:
        raw_name = custom_map.get(item["filename"], item["suggested_sheet_name"]).strip()
        err = validate_sheet_name(raw_name)
        if err:
            raise ValueError(f"{item['filename']}: {err}")
        if raw_name.lower() in seen_lower:
            raise ValueError(f"Nama sheet duplikat: '{raw_name}'. Setiap sheet harus unik.")
        seen_lower.add(raw_name.lower())
        item_copy = dict(item)
        item_copy["sheet_name"] = raw_name
        resolved_items.append(item_copy)

    out_wb = openpyxl.Workbook()
    default_ws = out_wb.active

    records: list[dict[str, Any]] = []
    for item in resolved_items:
        src_wb = openpyxl.load_workbook(item["filepath"], data_only=False)
        src_ws = src_wb.active
        dst_ws = out_wb.create_sheet(title=item["sheet_name"])
        result = transform_sheet(src_ws, dst_ws, opts)
        src_wb.close()

        rec = dict(item)
        rec["jumlah_row"] = result["jumlah_row"]
        records.append(rec)

    out_wb.remove(default_ws)
    build_menu_sheet(
        out_wb,
        records,
        doc_type=target_doc_type,
        tahun_anggaran=resolved_tahun,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_wb.save(out_path)
    out_wb.close()

    return {
        "output_path": str(out_path.resolve()),
        "doc_type": target_doc_type,
        "tahun_anggaran": resolved_tahun,
        "sheet_count": len(records) + 1,
        "rka_count": len(records),
        "total_pagu_penetapan": scan_result["total_pagu_penetapan"],
        "total_pagu_sebelum": scan_result["total_pagu_sebelum"],
        "total_pagu_sesudah": scan_result["total_pagu_sesudah"],
        "total_selisih": scan_result["total_selisih"],
        "items": records,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Gabungkan dan format ulang file RKA Penetapan atau Perubahan ke satu workbook Excel ber-MENU."
    )
    parser.add_argument(
        "--input",
        required=True,
        help="Folder berisi file RKA (.xlsx)",
    )
    parser.add_argument(
        "--output",
        default="",
        help="Path file Excel hasil gabungan (otomatis jika dikosongkan)",
    )
    parser.add_argument(
        "--mode",
        choices=("auto", "penetapan", "perubahan"),
        default="auto",
        help="Mode struktur RKA (default: auto)",
    )
    parser.add_argument(
        "--tahun",
        default="",
        help="Opsional: tentukan tahun anggaran untuk judul MENU dan nama file otomatis",
    )
    parser.add_argument("--no-back-link", action="store_true", help="Jangan tambahkan tombol Menu Halaman di Baris 1")
    parser.add_argument("--keep-source-headers", action="store_true", help="Pertahankan judul asli Ringkasan Paket")
    parser.add_argument("--strict-widths", action="store_true", help="Gunakan lebar kolom awal tanpa pelebaran angka")
    args = parser.parse_args()

    res = process_rka_folder(
        args.input,
        args.output or None,
        options={
            "include_back_link": not args.no_back_link,
            "standardize_headers": not args.keep_source_headers,
            "auto_widen_numbers": not args.strict_widths,
        },
        doc_mode=args.mode,
        override_tahun=args.tahun or None,
    )
    print(f"Berhasil membuat: {res['output_path']}")
    print(f"Tipe dokumen : {res['doc_type'].upper()} {res['tahun_anggaran']}")
    print(f"Total sheet  : {res['sheet_count']} (1 MENU + {res['rka_count']} sheet RKA)")
    if res["doc_type"] == "penetapan":
        print(f"Total Pagu Penetapan : Rp {res['total_pagu_penetapan']:,.2f}")
    else:
        print(f"Total Pagu Sebelum   : Rp {res['total_pagu_sebelum']:,.2f}")
        print(f"Total Pagu Sesudah   : Rp {res['total_pagu_sesudah']:,.2f}")


if __name__ == "__main__":
    main()
