from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Point tests to an isolated temporary SQLite database and storage folder
_TMP_DIR = Path(tempfile.mkdtemp(prefix="crimenexus_test_"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_TMP_DIR / 'test.db').as_posix()}"
os.environ["UPLOAD_DIR"] = str(_TMP_DIR / "uploads")
os.environ["REPORT_DIR"] = str(_TMP_DIR / "reports")
os.environ["BACKUP_DIR"] = str(_TMP_DIR / "backups")
os.environ["AUTO_SEED_DEMO_DATA"] = "true"
os.environ["LOGIN_RATE_LIMIT_MAX_ATTEMPTS"] = "5"

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c
