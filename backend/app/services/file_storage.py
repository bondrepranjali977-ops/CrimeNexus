from __future__ import annotations

import hashlib
import os
import re
import uuid
from pathlib import Path
from typing import Set, Tuple

from fastapi import HTTPException, UploadFile, status

from app.core.config import get_settings

EVIDENCE_ALLOWED_EXTS: Set[str] = {".png", ".jpg", ".jpeg", ".webp", ".pdf", ".txt", ".csv", ".doc", ".docx"}
DATASET_ALLOWED_EXTS: Set[str] = {".csv", ".xlsx", ".xls", ".pdf"}


def sanitize_filename(filename: str) -> str:
    base = os.path.basename(filename or "upload.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned[:180] or "upload.bin"


def validate_magic_bytes(ext: str, content: bytes) -> None:
    if len(content) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if ext == ".pdf" and not content[:8].startswith(b"%PDF"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid PDF file signature.")
    if ext == ".png" and not content.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid PNG image signature.")
    if ext in {".jpg", ".jpeg"} and not content.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JPEG image signature.")
    if ext == ".xlsx" and not content.startswith(b"PK"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid XLSX archive signature.")


async def save_validated_upload(
    upload_file: UploadFile,
    *,
    allowed_exts: Set[str],
    subdir: str,
) -> Tuple[str, str, str, int, str, str]:
    """
    Validate and store an uploaded file safely.
    Returns (original_filename, stored_filename, file_path, file_size, sha256_hash, ext).
    """
    settings = get_settings()
    settings.ensure_storage_dirs()

    original_name = sanitize_filename(upload_file.filename or "file")
    ext = Path(original_name).suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed_exts))}",
        )

    content = await upload_file.read()
    file_size = len(content)
    if file_size > settings.max_upload_size_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )

    validate_magic_bytes(ext, content)
    sha256_hash = hashlib.sha256(content).hexdigest()
    stored_filename = f"{uuid.uuid4().hex}{ext}"

    target_dir = Path(settings.UPLOAD_DIR) / subdir
    target_dir.mkdir(parents=True, exist_ok=True)
    target_path = (target_dir / stored_filename).resolve()

    if not str(target_path).startswith(str(Path(settings.UPLOAD_DIR).resolve())):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage path.")

    target_path.write_bytes(content)
    return original_name, stored_filename, str(target_path), file_size, sha256_hash, ext
