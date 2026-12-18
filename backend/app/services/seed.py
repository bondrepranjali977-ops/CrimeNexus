from __future__ import annotations

import csv
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.rbac import ALL_PERMISSIONS, ROLE_PERMISSIONS_MAP
from app.core.security import hash_password
from app.models.analysis import (
    AnalysisJob,
    AnalysisResult,
    Entity,
    EntityMatch,
    Relationship,
    SuspiciousPattern,
)
from app.models.auth import Permission, Role, User
from app.models.investigation import (
    CrimeReport,
    Investigation,
    InvestigationAssignment,
    InvestigationNote,
    UploadedDataset,
)
from app.models.system import (
    AuditLog,
    BackupRecord,
    DataSourceConfig,
    Notification,
    SystemSetting,
)
from app.services.graph_analyzer import (
    compute_and_store_network_analysis,
    detect_and_store_suspicious_patterns,
)
from app.services.nlp_extractor import extract_entities_and_relationships
from app.services.pdf_report import generate_investigation_pdf_report
from app.services.pipeline import preprocess_single_dataset


def _write_csv(path: Path, fieldnames: List[str], rows: List[Dict[str, str]]) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return path.stat().st_size


def seed_roles_and_permissions(db: Session) -> Dict[str, Role]:
    perm_map: Dict[str, Permission] = {}
    for code, name, module, desc in ALL_PERMISSIONS:
        perm = db.query(Permission).filter(Permission.code == code).first()
        if not perm:
            perm = Permission(code=code, name=name, module=module, description=desc)
            db.add(perm)
            db.flush()
        perm_map[code] = perm

    role_defs = {
        "user": ("Citizen User", "Registered citizen or information provider submitting reports and evidence."),
        "investigator": ("Lead Investigator", "Authorized investigator managing cases, datasets, and reports."),
        "analyst": ("Intelligence Analyst", "Data and network intelligence specialist running NLP and graph analysis."),
        "admin": ("System Administrator", "Platform administrator managing accounts, roles, logs, and system settings."),
    }
    roles: Dict[str, Role] = {}
    for rname, (dname, desc) in role_defs.items():
        role = db.query(Role).filter(Role.name == rname).first()
        if not role:
            role = Role(name=rname, display_name=dname, description=desc)
            db.add(role)
            db.flush()
        role.permissions = [perm_map[c] for c in ROLE_PERMISSIONS_MAP[rname] if c in perm_map]
        roles[rname] = role
    db.flush()
    return roles


def seed_demo_data(db: Session) -> None:
    """Idempotently seed roles, demo accounts, synthetic cases, datasets, network analysis, and logs."""
    settings = get_settings()
    settings.ensure_storage_dirs()

    roles = seed_roles_and_permissions(db)

    # Check if demo users already exist
    if db.query(User).filter(User.email == "admin@crimenexus.demo").first():
        return

    demo_pw_hash = hash_password("Demo@12345")
    users_spec = [
        ("user@crimenexus.demo", "Ananya Citizen (Demo)", "user", "+91-9820011001", None, "Public Portal"),
        ("citizen2@crimenexus.demo", "Kabir Citizen (Demo)", "user", "+91-9820011002", None, "Public Portal"),
        ("investigator@crimenexus.demo", "Insp. Vikram Deshmukh (Demo)", "investigator", "+91-9820022001", "INV-204", "Financial & Cyber Crime Unit"),
        ("analyst@crimenexus.demo", "Dr. Meera Iyer (Demo)", "analyst", "+91-9820033001", "ANL-109", "Network Intelligence Cell"),
        ("admin@crimenexus.demo", "Arjun Nair (Demo Admin)", "admin", "+91-9820044001", "ADM-001", "Platform Security & Governance"),
    ]
    user_map: Dict[str, User] = {}
    for email, full_name, rname, phone, badge, dept in users_spec:
        u = User(
            email=email,
            full_name=full_name,
            password_hash=demo_pw_hash,
            role_id=roles[rname].id,
            phone=phone,
            badge_number=badge,
            department=dept,
            is_active=True,
            is_verified=True,
        )
        db.add(u)
        db.flush()
        user_map[email] = u

    inv_user = user_map["investigator@crimenexus.demo"]
    analyst_user = user_map["analyst@crimenexus.demo"]
    citizen1 = user_map["user@crimenexus.demo"]
    citizen2 = user_map["citizen2@crimenexus.demo"]
    admin_user = user_map["admin@crimenexus.demo"]

    # System settings, data source configs, initial backup record
    default_settings = [
        ("max_upload_size_mb", "15", "Maximum allowed file size per upload (MB)", "ingestion"),
        ("entity_match_threshold", "0.80", "Minimum lexical similarity for candidate entity resolution", "analysis"),
        ("high_degree_hub_threshold", "3", "Minimum degree threshold for hub pattern flagging", "analysis"),
        ("session_timeout_minutes", "240", "Standard session duration in minutes", "security"),
        ("synthetic_demo_banner", "true", "Display synthetic academic demonstration banner", "ui"),
    ]
    for k, v, desc, cat in default_settings:
        db.add(SystemSetting(key=k, value=v, description=desc, category=cat, updated_by=admin_user.id))

    ds_configs = [
        ("FIR & Incident Logs", "fir", "csv,xlsx,pdf", 15, True, "First Information Reports and structured incident logs."),
        ("Call Detail Records (CDR)", "cdr", "csv,xlsx", 15, True, "Telecom call logs containing caller, receiver, duration, and tower."),
        ("Financial Ledger Records", "financial", "csv,xlsx", 15, True, "Bank and UPI transfer ledgers for financial relationship tracing."),
        ("Criminal History Summaries", "criminal_history", "csv,xlsx,pdf", 15, True, "Prior synthetic case appearance summaries."),
        ("Social Media Intelligence", "social_media", "csv,xlsx", 10, True, "Public synthetic handle and contact correlation sheets."),
    ]
    for name, stype, fmts, mb, enabled, desc in ds_configs:
        db.add(DataSourceConfig(name=name, source_type=stype, accepted_formats=fmts, max_file_size_mb=mb, is_enabled=enabled, description=desc))

    db.add(
        BackupRecord(
            backup_name="crimenexus_initial_baseline",
            backup_type="automated_baseline",
            status="completed",
            storage_location="backups/crimenexus_initial_baseline.tar.gz",
            size_bytes=1048576,
            initiated_by=admin_user.id,
            notes="Initial seeded demonstration baseline snapshot.",
        )
    )

    # 5 Synthetic Investigation Cases
    today = date.today()
    cases_spec = [
        (
            "CNX-2026-0001",
            "Operation Nexus — Synthetic Network Investigation",
            "Synthetic multi-source academic demonstration investigating coordinated invoice diversion, layered bank transfers, and shared telecom identifiers across shell logistics entities.",
            "Organized Financial Fraud",
            "Mumbai Port & Andheri Logistics Hub",
            today - timedelta(days=18),
            "critical",
            "pending_review",
        ),
        (
            "CNX-2026-0002",
            "Operation Mirage — Synthetic Telecom Spoofing Ring",
            "Synthetic investigation into VoIP caller-ID spoofing and coordinated SIM-box routing across multiple regional tower zones.",
            "Cyber & Telecom Fraud",
            "Pune Hinjewadi IT Corridor",
            today - timedelta(days=12),
            "high",
            "active",
        ),
        (
            "CNX-2026-0003",
            "Operation Ledger — Synthetic Shell Vendor Billing",
            "Synthetic audit of duplicate procurement invoicing across three intermediary supply firms.",
            "Corporate Procurement Fraud",
            "Bengaluru Whitefield Industrial Estate",
            today - timedelta(days=9),
            "medium",
            "under_analysis",
        ),
        (
            "CNX-2026-0004",
            "Operation Harbor — Synthetic Freight Diversion",
            "Synthetic cargo manifest tampering and unauthorized warehouse redirection investigation.",
            "Supply Chain Theft",
            "Chennai Ennore Terminal",
            today - timedelta(days=6),
            "high",
            "open",
        ),
        (
            "CNX-2026-0005",
            "Operation Beacon — Synthetic Phishing Mule Accounts",
            "Synthetic inquiry into rapid peer-to-peer mule account transfers linked to spoofed support portals.",
            "Cyber Financial Crime",
            "Hyderabad HITEC City",
            today - timedelta(days=3),
            "medium",
            "completed",
        ),
    ]

    invs: Dict[str, Investigation] = {}
    for cnum, title, desc, cat, loc, idate, prio, st in cases_spec:
        inv = Investigation(
            case_number=cnum,
            title=title,
            description=desc,
            crime_category=cat,
            incident_location=loc,
            incident_date=idate,
            priority=prio,
            status=st,
            is_confidential=True,
            lead_investigator_id=inv_user.id,
            created_by=inv_user.id,
        )
        db.add(inv)
        db.flush()
        db.add(InvestigationAssignment(investigation_id=inv.id, user_id=inv_user.id, assignment_role="investigator", assigned_by=inv_user.id))
        db.add(InvestigationAssignment(investigation_id=inv.id, user_id=analyst_user.id, assignment_role="analyst", assigned_by=inv_user.id))
        invs[cnum] = inv

    op_nexus = invs["CNX-2026-0001"]

    # Sample Citizen Crime Reports (linked & standalone, across both citizens to test isolation)
    reports_spec = [
        (
            "RPT-2026-0001",
            citizen1.id,
            "Suspicious Synthetic Invoice & Caller Impersonation",
            "Organized Financial Fraud",
            today - timedelta(days=19),
            "14:20",
            "Andheri East, Mumbai",
            "Received synthetic demand notice from an entity claiming to be Meridian Exports using phone +91-9811100011 and requesting transfer to ACCT-99010011.",
            "Aarav Mehta, Rohan Kapoor (Synthetic Names)",
            "Caller referenced invoice batch #NX-442.",
            "+91-9820011001",
            "accepted_for_investigation",
            None,
            "Verified synthetic reference number and linked to Operation Nexus.",
            op_nexus.id,
        ),
        (
            "RPT-2026-0002",
            citizen1.id,
            "Repeated Spoofed Banking Helpline Calls (Synthetic)",
            "Cyber & Telecom Fraud",
            today - timedelta(days=5),
            "11:05",
            "Bandra West, Mumbai",
            "Multiple synthetic automated calls asking for verification codes from masked numbers.",
            "Unknown caller",
            "Call logs exported for review.",
            "+91-9820011001",
            "under_review",
            None,
            "Assigned for preliminary telecom pattern verification.",
            None,
        ),
        (
            "RPT-2026-0003",
            citizen1.id,
            "Unverified Warehouse Parcel Redirection Notice",
            "Supply Chain Theft",
            today - timedelta(days=2),
            "16:45",
            "Navi Mumbai Logistics Park",
            "Synthetic delivery dispatch slip showed altered destination address.",
            "Driver contact unavailable",
            "Awaiting dispatch receipt copy.",
            "+91-9820011001",
            "additional_info_required",
            None,
            "Please upload the original dispatch slip PDF or image.",
            None,
        ),
        (
            "RPT-2026-0004",
            citizen2.id,
            "Private Citizen2 Confidential Tip (Isolation Test)",
            "Cyber Financial Crime",
            today - timedelta(days=4),
            "09:15",
            "Pune Camp",
            "Synthetic tip submitted by second citizen account to verify strict report isolation.",
            "Devansh Sharma (Synthetic)",
            "Confidential citizen tip.",
            "+91-9820011002",
            "submitted",
            None,
            None,
            None,
        ),
    ]
    for rnum, rep_id, title, cat, idate, itime, loc, desc, ppl, supp, contact, st, rej, vnotes, linked_id in reports_spec:
        db.add(
            CrimeReport(
                report_number=rnum,
                reporter_id=rep_id,
                title=title,
                crime_category=cat,
                incident_date=idate,
                incident_time=itime,
                location=loc,
                description=desc,
                people_involved=ppl,
                supporting_info=supp,
                contact_info=contact,
                status=st,
                rejection_reason=rej,
                verification_notes=vnotes,
                reviewed_by=inv_user.id if st != "submitted" else None,
                linked_investigation_id=linked_id,
            )
        )

    # Create rich Synthetic Datasets for Operation Nexus (35+ records across FIR, CDR, Financial, Social)
    # Also save copies in ./sample_data/ so examiner can inspect or re-upload them!
    base_root = Path(settings.UPLOAD_DIR).parent.parent
    sample_dir = base_root / "sample_data"
    ds_storage_dir = Path(settings.UPLOAD_DIR) / f"datasets/inv_{op_nexus.id}"
    ds_storage_dir.mkdir(parents=True, exist_ok=True)

    fir_fields = ["case_id", "fir_number", "incident_date", "suspect_name", "phone_number", "organization", "location", "narrative"]
    fir_rows = [
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-101", "incident_date": "2026-11-28", "suspect_name": "Aarav Mehta", "phone_number": "+91-9811100011", "organization": "Meridian Exports", "location": "Andheri East Mumbai", "narrative": "Synthetic FIR: Aarav Mehta coordinated dispatch manifests at Andheri East Mumbai with Rohan Kapoor (rohan.kapoor@meridian-synth.demo) using @aarav_nexus."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-102", "incident_date": "28/11/2026", "suspect_name": "rohan kapoor", "phone_number": "9811100012", "organization": "Meridian Exports", "location": "Andheri East Mumbai", "narrative": "Synthetic FIR: Variant casing entry for rohan kapoor linked to Apex Logistics and bank account ACCT-99010011."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-103", "incident_date": "2026-11-29", "suspect_name": "Priya Deshmukh", "phone_number": "+91-9811100013", "organization": "Apex Logistics", "location": "Mumbai Port Trust", "narrative": "Synthetic FIR: Priya Deshmukh authorized gate pass for container batch NX-442 at Mumbai Port Trust."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-104", "incident_date": "2026-11-30", "suspect_name": "Karan Malhotra", "phone_number": "+91-9811100014", "organization": "Zenith Finserv", "location": "BKC Mumbai", "narrative": "Synthetic FIR: Karan Malhotra opened synthetic escrow ledger ACCT-99010022 at Zenith Finserv BKC Mumbai."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-105", "incident_date": "2026-12-01", "suspect_name": "Neha Kulkarni", "phone_number": "+91-9811100015", "organization": "Bluewave Telecom", "location": "Thane West", "narrative": "Synthetic FIR: Neha Kulkarni provisioned bulk enterprise SIM batch linked to +91-9811100011 and @neha_bw."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-106", "incident_date": "2026-12-02", "suspect_name": "Siddharth Rao", "phone_number": "+91-9811100016", "organization": "North Dock Warehousing", "location": "Navi Mumbai", "narrative": "Synthetic FIR: Siddharth Rao received diverted cargo consignments at North Dock Warehousing Navi Mumbai."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-107", "incident_date": "2026-12-03", "suspect_name": "ROHAN KAPOOR", "phone_number": "+91-9811100012", "organization": "Meridian Exports", "location": "Andheri East Mumbai", "narrative": "Synthetic FIR: Duplicate uppercase mention ROHAN KAPOOR flagged for analyst resolution review."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-108", "incident_date": "2026-12-04", "suspect_name": "Tariq Hussain", "phone_number": "+91-9811100017", "organization": "Harbor Freight Co", "location": "Mumbai Port Trust", "narrative": "Synthetic FIR: Tariq Hussain acted as freight broker between Siddharth Rao and Aarav Mehta."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-109", "incident_date": "2026-12-05", "suspect_name": "Devansh Sharma", "phone_number": "+91-9811100018", "organization": "Zenith Finserv", "location": "Lower Parel Mumbai", "narrative": "Synthetic FIR: Devansh Sharma co-signed synthetic vendor onboarding docs for Shell Vendor Alpha."},
        {"case_id": "CNX-2026-0001", "fir_number": "FIR-2026-110", "incident_date": "2026-12-06", "suspect_name": "Meera Joshi", "phone_number": "+91-9811100019", "organization": "Apex Logistics", "location": "Thane West", "narrative": "Synthetic FIR: Meera Joshi reported irregular invoice override involving Aarav Mehta and Karan Malhotra."},
    ]

    cdr_fields = ["call_date", "caller_name", "caller_number", "receiver_name", "receiver_number", "duration_sec", "location"]
    cdr_rows = [
        {"call_date": "2026-12-01", "caller_name": "Aarav Mehta", "caller_number": "+91-9811100011", "receiver_name": "Rohan Kapoor", "receiver_number": "+91-9811100012", "duration_sec": "342", "location": "Andheri East Mumbai"},
        {"call_date": "2026-12-01", "caller_name": "Aarav Mehta", "caller_number": "+91-9811100011", "receiver_name": "Rohan Kapoor", "receiver_number": "+91-9811100012", "duration_sec": "185", "location": "Andheri East Mumbai"},
        {"call_date": "2026-12-02", "caller_name": "Aarav Mehta", "caller_number": "+91-9811100011", "receiver_name": "Karan Malhotra", "receiver_number": "+91-9811100014", "duration_sec": "410", "location": "BKC Mumbai"},
        {"call_date": "2026-12-02", "caller_name": "Rohan Kapoor", "caller_number": "9811100012", "receiver_name": "Priya Deshmukh", "receiver_number": "+91-9811100013", "duration_sec": "220", "location": "Mumbai Port Trust"},
        {"call_date": "2026-12-03", "caller_name": "Priya Deshmukh", "caller_number": "+91-9811100013", "receiver_name": "Siddharth Rao", "receiver_number": "+91-9811100016", "duration_sec": "295", "location": "Navi Mumbai"},
        {"call_date": "2026-12-03", "caller_name": "Siddharth Rao", "caller_number": "+91-9811100016", "receiver_name": "Tariq Hussain", "receiver_number": "+91-9811100017", "duration_sec": "178", "location": "Mumbai Port Trust"},
        {"call_date": "2026-12-04", "caller_name": "Neha Kulkarni", "caller_number": "+91-9811100015", "receiver_name": "Aarav Mehta", "receiver_number": "+91-9811100011", "duration_sec": "164", "location": "Thane West"},
        {"call_date": "2026-12-04", "caller_name": "Karan Malhotra", "caller_number": "+91-9811100014", "receiver_name": "Devansh Sharma", "receiver_number": "+91-9811100018", "duration_sec": "512", "location": "Lower Parel Mumbai"},
        {"call_date": "2026-12-05", "caller_name": "Kabir Verma", "caller_number": "+91-9811100020", "receiver_name": "Aarav Mehta", "receiver_number": "+91-9811100011", "duration_sec": "240", "location": "Andheri East Mumbai"},
        {"call_date": "2026-12-05", "caller_name": "Kabir Verma", "caller_number": "+91-9811100020", "receiver_name": "Vikram Nair", "receiver_number": "+91-9811100021", "duration_sec": "195", "location": "BKC Mumbai"},
        {"call_date": "2026-12-06", "caller_name": "Vikram Nair", "caller_number": "+91-9811100021", "receiver_name": "Rohan Kapoor", "receiver_number": "+91-9811100012", "duration_sec": "315", "location": "Andheri East Mumbai"},
        {"call_date": "2026-12-07", "caller_name": "Rohan Kapoor", "caller_number": "+91-9811100012", "receiver_name": "Aarav Mehta", "receiver_number": "+91-9811100011", "duration_sec": "280", "location": "Andheri East Mumbai"},
        {"call_date": "2026-12-07", "caller_name": "Devansh Sharma", "caller_number": "+91-9811100018", "receiver_name": "Tariq Hussain", "receiver_number": "+91-9811100017", "duration_sec": "140", "location": "Navi Mumbai"},
        {"call_date": "2026-12-08", "caller_name": "Farhan Qureshi", "caller_number": "+91-9811100011", "receiver_name": "Siddharth Rao", "receiver_number": "+91-9811100016", "duration_sec": "110", "location": "Navi Mumbai"},
    ]

    fin_fields = ["transaction_date", "sender_name", "sender_account", "receiver_name", "receiver_account", "amount", "bank_name", "notes"]
    fin_rows = [
        {"transaction_date": "2026-12-01", "sender_name": "Aarav Mehta", "sender_account": "ACCT-99010011", "receiver_name": "Karan Malhotra", "receiver_account": "ACCT-99010022", "amount": "450000", "bank_name": "Zenith Finserv", "notes": "Synthetic transfer batch TX-01"},
        {"transaction_date": "2026-12-02", "sender_name": "Aarav Mehta", "sender_account": "ACCT-99010011", "receiver_name": "Karan Malhotra", "receiver_account": "ACCT-99010022", "amount": "425000", "bank_name": "Zenith Finserv", "notes": "Synthetic transfer batch TX-02"},
        {"transaction_date": "2026-12-03", "sender_name": "Karan Malhotra", "sender_account": "ACCT-99010022", "receiver_name": "Devansh Sharma", "receiver_account": "ACCT-99010033", "amount": "310000", "bank_name": "Zenith Finserv", "notes": "Synthetic vendor disbursement TX-03"},
        {"transaction_date": "2026-12-04", "sender_name": "Rohan Kapoor", "sender_account": "ACCT-99010044", "receiver_name": "Priya Deshmukh", "receiver_account": "ACCT-99010055", "amount": "185000", "bank_name": "Apex Logistics", "notes": "Synthetic clearance retainer TX-04"},
        {"transaction_date": "2026-12-05", "sender_name": "Priya Deshmukh", "sender_account": "ACCT-99010055", "receiver_name": "Siddharth Rao", "receiver_account": "ACCT-99010066", "amount": "175000", "bank_name": "North Dock Warehousing", "notes": "Synthetic storage settlement TX-05"},
        {"transaction_date": "2026-12-06", "sender_name": "Kabir Verma", "sender_account": "ACCT-99010077", "receiver_name": "Aarav Mehta", "receiver_account": "ACCT-99010011", "amount": "290000", "bank_name": "Meridian Exports", "notes": "Synthetic shared account credit TX-06"},
        {"transaction_date": "2026-12-07", "sender_name": "Vikram Nair", "sender_account": "ACCT-99010088", "receiver_name": "Kabir Verma", "receiver_account": "ACCT-99010077", "amount": "260000", "bank_name": "Zenith Finserv", "notes": "Synthetic intermediary transfer TX-07"},
        {"transaction_date": "2026-12-08", "sender_name": "Tariq Hussain", "sender_account": "ACCT-99010099", "receiver_name": "Siddharth Rao", "receiver_account": "ACCT-99010066", "amount": "140000", "bank_name": "Harbor Freight Co", "notes": "Synthetic freight settlement TX-08"},
        {"transaction_date": "2026-12-09", "sender_name": "Devansh Sharma", "sender_account": "ACCT-99010033", "receiver_name": "Neha Kulkarni", "receiver_account": "ACCT-99010100", "amount": "95000", "bank_name": "Bluewave Telecom", "notes": "Synthetic comms billing TX-09"},
        {"transaction_date": "2026-12-10", "sender_name": "Aarav Mehta", "sender_account": "ACCT-99010011", "receiver_name": "Rohan Kapoor", "receiver_account": "ACCT-99010044", "amount": "380000", "bank_name": "Meridian Exports", "notes": "Synthetic clearing transfer TX-10"},
        {"transaction_date": "2026-12-10", "sender_name": "Aarav Mehta", "sender_account": "ACCT-99010011", "receiver_name": "Rohan Kapoor", "receiver_account": "ACCT-99010044", "amount": "380000", "bank_name": "Meridian Exports", "notes": "Synthetic clearing transfer TX-10"},
    ]

    datasets_to_seed = [
        ("fir", "op_nexus_fir_records.csv", fir_fields, fir_rows),
        ("cdr", "op_nexus_cdr_records.csv", cdr_fields, cdr_rows),
        ("financial", "op_nexus_financial_records.csv", fin_fields, fin_rows),
    ]

    for ds_type, fname, fields, rows in datasets_to_seed:
        _write_csv(sample_dir / fname, fields, rows)
        stored_path = ds_storage_dir / fname
        fsize = _write_csv(stored_path, fields, rows)

        ds = UploadedDataset(
            investigation_id=op_nexus.id,
            uploaded_by=inv_user.id,
            dataset_type=ds_type,
            original_filename=fname,
            stored_filename=fname,
            file_path=str(stored_path),
            file_format="csv",
            file_size=fsize,
            processing_status="uploaded",
        )
        db.add(ds)
        db.flush()
        preprocess_single_dataset(db, ds)

    # Also seed a sample CSV dataset on Case 2 so investigator/analyst have multi-case data
    c2 = invs["CNX-2026-0002"]
    c2_dir = Path(settings.UPLOAD_DIR) / f"datasets/inv_{c2.id}"
    c2_rows = [
        {"call_date": "2026-12-05", "caller_name": "Sonia Kapoor", "caller_number": "+91-9833000101", "receiver_name": "Arjun Deshpande", "receiver_number": "+91-9833000102", "duration_sec": "190", "location": "Pune Hinjewadi"},
        {"call_date": "2026-12-06", "caller_name": "Arjun Deshpande", "caller_number": "+91-9833000102", "receiver_name": "Ritu Menon", "receiver_number": "+91-9833000103", "duration_sec": "215", "location": "Pune Camp"},
        {"call_date": "2026-12-07", "caller_name": "Sonia Kapoor", "caller_number": "+91-9833000101", "receiver_name": "Ritu Menon", "receiver_number": "+91-9833000103", "duration_sec": "155", "location": "Pune Hinjewadi"},
    ]
    c2_size = _write_csv(c2_dir / "mirage_cdr_sample.csv", cdr_fields, c2_rows)
    _write_csv(sample_dir / "mirage_cdr_sample.csv", cdr_fields, c2_rows)
    c2_ds = UploadedDataset(
        investigation_id=c2.id,
        uploaded_by=inv_user.id,
        dataset_type="cdr",
        original_filename="mirage_cdr_sample.csv",
        stored_filename="mirage_cdr_sample.csv",
        file_path=str(c2_dir / "mirage_cdr_sample.csv"),
        file_format="csv",
        file_size=c2_size,
        processing_status="uploaded",
    )
    db.add(c2_ds)
    db.flush()
    preprocess_single_dataset(db, c2_ds)

    # Extract entities & relationships for Operation Nexus
    extract_entities_and_relationships(db, op_nexus.id)

    # Mark most core entities/relationships verified while keeping the duplicate Rohan Kapoor variants pending for analyst demo
    for ent in db.query(Entity).filter(Entity.investigation_id == op_nexus.id).all():
        if "rohan" in ent.normalized_name and ent.canonical_name in {"rohan kapoor", "ROHAN KAPOOR"}:
            ent.verification_status = "pending"
        else:
            ent.verification_status = "verified"
            ent.verified_by = analyst_user.id
            ent.verified_at = datetime.now(timezone.utc)

    for rel in db.query(Relationship).filter(Relationship.investigation_id == op_nexus.id).all():
        rel.verification_status = "verified"
        rel.verified_by = analyst_user.id

    # Ensure at least one pending EntityMatch exists for demo
    if db.query(EntityMatch).filter(EntityMatch.investigation_id == op_nexus.id).count() == 0:
        rohan_ents = (
            db.query(Entity)
            .filter(Entity.investigation_id == op_nexus.id, Entity.canonical_name.ilike("%rohan%"))
            .all()
        )
        if len(rohan_ents) >= 2:
            db.add(
                EntityMatch(
                    investigation_id=op_nexus.id,
                    entity_a_id=rohan_ents[0].id,
                    entity_b_id=rohan_ents[1].id,
                    similarity_score=0.99,
                    match_reason="Case-variant duplicate mention requiring analyst verification",
                    status="pending_review",
                )
            )

    job = AnalysisJob(
        investigation_id=op_nexus.id,
        requested_by=inv_user.id,
        assigned_analyst_id=analyst_user.id,
        job_type="full_pipeline",
        status="completed",
        progress_pct=100,
        current_stage="Analysis Pipeline Completed",
        stages_log=[
            {"stage": "Validating & Preprocessing Datasets", "status": "completed", "progress_pct": 20, "timestamp": datetime.now(timezone.utc).isoformat()},
            {"stage": "Extracting Entities & Identifying Relationships", "status": "completed", "progress_pct": 55, "timestamp": datetime.now(timezone.utc).isoformat()},
            {"stage": "Computing NetworkX Graph Metrics & Communities", "status": "completed", "progress_pct": 85, "timestamp": datetime.now(timezone.utc).isoformat()},
            {"stage": "Detecting Explainable Suspicious Patterns", "status": "completed", "progress_pct": 100, "timestamp": datetime.now(timezone.utc).isoformat()},
        ],
        started_at=datetime.now(timezone.utc) - timedelta(minutes=2),
        completed_at=datetime.now(timezone.utc),
    )
    db.add(job)
    db.flush()

    graph_stats = compute_and_store_network_analysis(db, op_nexus.id, analysis_job_id=job.id)
    pat_count = detect_and_store_suspicious_patterns(db, op_nexus.id, analysis_job_id=job.id)

    db.add(
        AnalysisResult(
            investigation_id=op_nexus.id,
            analysis_job_id=job.id,
            analyst_id=analyst_user.id,
            title="Operation Nexus — Synthetic Network Intelligence Summary",
            executive_summary=(
                "Synthetic multi-dataset fusion across 35 FIR, CDR, and financial records revealed "
                f"{graph_stats['node_count']} active network nodes, {graph_stats['edge_count']} evidence-backed links, "
                f"and {graph_stats['community_count']} interconnected communities. High-connectivity hubs and shared "
                "identifiers require human verification."
            ),
            preprocessing_overview={"datasets_count": 3, "total_rows": 35, "duplicates_flagged": 1},
            graph_summary={**graph_stats, "patterns": pat_count},
            analyst_observations=(
                "1. Aarav Mehta (+91-9811100011, ACCT-99010011) exhibits the highest degree and bridge centrality across "
                "FIR, CDR, and financial records.\n"
                "2. Phone identifier +91-9811100011 appears linked to both Aarav Mehta and Farhan Qureshi across CDR logs.\n"
                "3. Repeated financial transfers occur between Aarav Mehta -> Karan Malhotra and Aarav Mehta -> Rohan Kapoor."
            ),
            status="submitted_to_investigator",
            submitted_at=datetime.now(timezone.utc),
        )
    )

    # Timeline notes & initial PDF report for Operation Nexus
    timeline_events = [
        ("Case Initiated", "Operation Nexus synthetic investigation opened.", timedelta(days=18)),
        ("Citizen Report Linked", "Report RPT-2026-0001 verified and linked to CNX-2026-0001.", timedelta(days=17)),
        ("Synthetic Datasets Ingested", "Uploaded FIR (10 rows), CDR (14 rows), and Financial (11 rows) CSV files.", timedelta(days=10)),
        ("Network Analysis Completed", "NetworkX centrality metrics, communities, and suspicious patterns computed.", timedelta(days=1)),
    ]
    for t_title, t_content, delta in timeline_events:
        db.add(
            InvestigationNote(
                investigation_id=op_nexus.id,
                author_id=inv_user.id,
                note_type="timeline_event",
                title=t_title,
                content=t_content,
                event_timestamp=datetime.now(timezone.utc) - delta,
            )
        )

    generate_investigation_pdf_report(
        db,
        investigation=op_nexus,
        generated_by_user_id=inv_user.id,
        title="Operation Nexus — Synthetic Baseline Intelligence Report",
        investigator_observations="Baseline synthetic report generated for academic examination and workflow verification.",
    )

    # Seed notifications for all 4 roles
    seed_notifs = [
        (citizen1.id, "Report Accepted: RPT-2026-0001", "Your synthetic report was accepted and linked to CNX-2026-0001.", "report_status", "/user/reports/1"),
        (citizen1.id, "Additional Info Requested: RPT-2026-0003", "Please upload the original dispatch slip for RPT-2026-0003.", "report_status", "/user/reports/3"),
        (inv_user.id, "Analytical Report Submitted: CNX-2026-0001", "Dr. Meera Iyer submitted network findings for Operation Nexus.", "analysis_result", f"/investigator/cases/{op_nexus.id}"),
        (analyst_user.id, "Investigation Assigned: CNX-2026-0002", "Assigned as Analyst for Operation Mirage — Synthetic Telecom Spoofing Ring.", "assignment", "/analyst/investigations"),
        (admin_user.id, "System Baseline Ready", "Synthetic demonstration accounts, schema, and audit pipeline initialized.", "system", "/admin/system"),
    ]
    for uid, ntitle, nmsg, ncat, nlink in seed_notifs:
        db.add(Notification(user_id=uid, title=ntitle, message=nmsg, category=ncat, link_url=nlink))

    # Seed audit logs
    seed_audits = [
        (admin_user.id, admin_user.email, "admin", "system_seeded", "system", "baseline", "success", {"cases": 5, "synthetic": True}),
        (inv_user.id, inv_user.email, "investigator", "investigation_created", "investigation", str(op_nexus.id), "success", {"case_number": op_nexus.case_number}),
        (inv_user.id, inv_user.email, "investigator", "dataset_uploaded", "uploaded_dataset", "3", "success", {"datasets": 3}),
        (analyst_user.id, analyst_user.email, "analyst", "analysis_result_submitted", "analysis_result", "1", "success", {"case_number": op_nexus.case_number}),
    ]
    for uid, em, rl, act, rtype, rid, st, det in seed_audits:
        db.add(
            AuditLog(
                actor_user_id=uid,
                actor_email=em,
                actor_role=rl,
                action=act,
                resource_type=rtype,
                resource_id=rid,
                status=st,
                ip_address="127.0.0.1",
                details=det,
            )
        )

    db.commit()
