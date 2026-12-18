from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple

import pandas as pd
from pypdf import PdfReader


PHONE_COL_HINTS = ("phone", "mobile", "caller", "receiver", "callee", "contact", "msisdn", "number")
NAME_COL_HINTS = ("name", "person", "suspect", "complainant", "sender", "receiver", "witness", "subject", "owner")
DATE_COL_HINTS = ("date", "timestamp", "time", "created", "occurred")


def _clean_whitespace(val: Any) -> str:
    return re.sub(r"\s+", " ", str(val).strip())


def normalize_phone(value: str) -> Tuple[str, bool]:
    raw = value.strip()
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 10:
        formatted = f"+91-{digits}"
        return formatted, formatted != raw
    if len(digits) == 12 and digits.startswith("91"):
        formatted = f"+91-{digits[2:]}"
        return formatted, formatted != raw
    if len(digits) == 11 and digits.startswith("1"):
        formatted = f"+1-{digits[1:4]}-{digits[4:7]}-{digits[7:]}"
        return formatted, formatted != raw
    if len(digits) >= 7:
        formatted = f"+{digits}" if raw.startswith("+") else digits
        return formatted, formatted != raw
    return raw, False


def normalize_person_name(value: str) -> Tuple[str, bool]:
    cleaned = _clean_whitespace(value)
    if not cleaned:
        return cleaned, False
    # Do not title-case IDs or handles
    if cleaned.startswith("@") or "@" in cleaned or re.match(r"^[A-Z0-9_-]{4,}$", cleaned):
        return cleaned, cleaned != value
    titled = " ".join(part.capitalize() for part in cleaned.split(" "))
    return titled, titled != value


def normalize_date_value(value: str) -> Tuple[str, bool]:
    cleaned = _clean_whitespace(value)
    if not cleaned:
        return cleaned, False
    formats = [
        "%Y-%m-%d",
        "%Y-%m-%d %H:%M:%S",
        "%Y/%m/%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%m/%d/%Y",
        "%d-%b-%Y",
        "%Y-%m-%dT%H:%M:%S",
    ]
    for fmt in formats:
        try:
            dt = datetime.strptime(cleaned, fmt)
            iso = dt.strftime("%Y-%m-%d %H:%M:%S") if ("H" in fmt) else dt.strftime("%Y-%m-%d")
            return iso, iso != value
        except ValueError:
            continue
    return cleaned, cleaned != value


def _extract_pdf_records(file_path: str) -> pd.DataFrame:
    reader = PdfReader(file_path)
    rows: List[Dict[str, Any]] = []
    for page_idx, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        for line_idx, line in enumerate(text.splitlines(), start=1):
            stripped = line.strip()
            if len(stripped) < 4:
                continue
            rows.append(
                {
                    "page_number": page_idx,
                    "line_number": line_idx,
                    "narrative": stripped,
                }
            )
    if not rows:
        rows.append({"page_number": 1, "line_number": 1, "narrative": ""})
    return pd.DataFrame(rows)


def load_dataframe_from_file(file_path: str, file_format: str) -> pd.DataFrame:
    fmt = file_format.lower().lstrip(".")
    if fmt == "csv":
        df = pd.read_csv(file_path, dtype=str, keep_default_na=False)
    elif fmt in {"xlsx", "xls"}:
        df = pd.read_excel(file_path, dtype=str, keep_default_na=False)
    elif fmt == "pdf":
        df = _extract_pdf_records(file_path)
    else:
        raise ValueError(f"Unsupported dataset format: {file_format}")

    df.columns = [re.sub(r"\s+", "_", str(c).strip().lower()) for c in df.columns]
    return df


def validate_and_preprocess_dataset(file_path: str, file_format: str) -> Tuple[List[Dict[str, Any]], Dict[str, Any], Dict[str, Any]]:
    """
    Validate and preprocess dataset with Pandas while preserving raw values and logging every transformation.
    Returns (records_payload, validation_summary, preprocessing_summary).
    """
    df = load_dataframe_from_file(file_path, file_format)
    total_rows = int(len(df))
    columns = list(df.columns)

    missing_by_col: Dict[str, int] = {}
    for col in columns:
        missing_count = int((df[col].astype(str).str.strip() == "").sum())
        if missing_count > 0:
            missing_by_col[col] = missing_count

    validation_summary = {
        "row_count": total_rows,
        "column_count": len(columns),
        "columns": columns,
        "missing_values_by_column": missing_by_col,
        "is_valid": total_rows > 0 and len(columns) > 0,
    }

    seen_hashes: set[str] = set()
    duplicate_count = 0
    rows_with_missing = 0
    transformation_counts: Dict[str, int] = {
        "whitespace_trimmed": 0,
        "names_normalized": 0,
        "dates_standardized": 0,
        "phones_normalized": 0,
    }

    processed_records: List[Dict[str, Any]] = []

    for idx, row in df.iterrows():
        raw_data: Dict[str, Any] = {col: str(row[col]) for col in columns}
        cleaned_data: Dict[str, Any] = {}
        row_logs: List[str] = []
        row_errors: List[str] = []
        has_missing = False

        for col in columns:
            raw_val = raw_data[col]
            val = _clean_whitespace(raw_val)
            if val != raw_val:
                transformation_counts["whitespace_trimmed"] += 1
                row_logs.append(f"{col}: trimmed whitespace")

            if val == "" or val.lower() in {"na", "n/a", "null", "none", "nan"}:
                has_missing = True
                cleaned_data[col] = ""
                row_errors.append(f"Missing value in '{col}'")
                continue

            col_lower = col.lower()
            if any(h in col_lower for h in PHONE_COL_HINTS) and re.search(r"\d{7,}", val):
                norm_phone, changed = normalize_phone(val)
                if changed:
                    transformation_counts["phones_normalized"] += 1
                    row_logs.append(f"{col}: normalized phone '{val}' -> '{norm_phone}'")
                val = norm_phone
            elif any(h in col_lower for h in DATE_COL_HINTS):
                norm_date, changed = normalize_date_value(val)
                if changed:
                    transformation_counts["dates_standardized"] += 1
                    row_logs.append(f"{col}: standardized date '{val}' -> '{norm_date}'")
                val = norm_date
            elif any(h in col_lower for h in NAME_COL_HINTS) and not any(
                x in col_lower for x in ("account", "email", "handle", "id")
            ):
                norm_name, changed = normalize_person_name(val)
                if changed:
                    transformation_counts["names_normalized"] += 1
                    row_logs.append(f"{col}: normalized name '{val}' -> '{norm_name}'")
                val = norm_name

            cleaned_data[col] = val

        if has_missing:
            rows_with_missing += 1

        canonical_json = json.dumps(cleaned_data, sort_keys=True)
        rec_hash = hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()
        is_duplicate = rec_hash in seen_hashes
        if is_duplicate:
            duplicate_count += 1
            row_logs.append("Flagged as duplicate record (preserved for audit)")
        else:
            seen_hashes.add(rec_hash)

        processed_records.append(
            {
                "record_index": int(idx) + 1,
                "raw_data": raw_data,
                "cleaned_data": cleaned_data,
                "transformations_log": row_logs,
                "validation_errors": row_errors,
                "is_duplicate": is_duplicate,
                "has_missing_values": has_missing,
                "record_hash": rec_hash,
            }
        )

    preprocessing_summary = {
        "total_records": total_rows,
        "records_preserved": total_rows,
        "duplicate_records_flagged": duplicate_count,
        "records_with_missing_values": rows_with_missing,
        "transformations": transformation_counts,
        "missing_values_by_column": missing_by_col,
    }

    return processed_records, validation_summary, preprocessing_summary
