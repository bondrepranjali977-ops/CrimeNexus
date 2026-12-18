from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.security import login_rate_limiter
from app.main import app


def login_as(client: TestClient, email: str, password: str = "Demo@12345"):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password, "remember_me": False},
    )
    return res


def test_health_and_seeded_login_all_four_roles():
    with TestClient(app) as client:
        h = client.get("/health")
        assert h.status_code == 200
        assert h.json()["status"] == "ok"

        expected = [
            ("user@crimenexus.demo", "user", "/user/dashboard"),
            ("investigator@crimenexus.demo", "investigator", "/investigator/dashboard"),
            ("analyst@crimenexus.demo", "analyst", "/analyst/dashboard"),
            ("admin@crimenexus.demo", "admin", "/admin/dashboard"),
        ]
        for email, role, redirect_to in expected:
            login_rate_limiter._attempts.clear()
            res = login_as(client, email)
            assert res.status_code == 200, res.text
            data = res.json()
            assert data["user"]["role"] == role
            assert data["redirect_to"] == redirect_to
            assert "crimenexus_access_token" in res.cookies

            me = client.get("/api/v1/auth/me")
            assert me.status_code == 200
            assert me.json()["email"] == email

            lo = client.post("/api/v1/auth/logout")
            assert lo.status_code == 200


def test_wrong_password_and_rate_limiting():
    with TestClient(app) as client:
        login_rate_limiter._attempts.clear()
        for _ in range(5):
            r = login_as(client, "user@crimenexus.demo", "WrongPass!1")
            assert r.status_code == 401

        blocked = login_as(client, "user@crimenexus.demo", "WrongPass!1")
        assert blocked.status_code == 429
        login_rate_limiter._attempts.clear()


def test_rbac_blocks_unauthorized_dashboards_and_citizen_isolation():
    with TestClient(app) as c_user, TestClient(app) as c_admin:
        login_rate_limiter._attempts.clear()
        assert login_as(c_user, "user@crimenexus.demo").status_code == 200
        assert c_user.get("/api/v1/investigator/dashboard").status_code == 403
        assert c_user.get("/api/v1/analyst/dashboard").status_code == 403
        assert c_user.get("/api/v1/admin/dashboard").status_code == 403

        # Citizen1 cannot read Citizen2's report (#4 seeded for citizen2)
        my_reports = c_user.get("/api/v1/citizen/reports").json()
        assert all(r["report_number"] != "RPT-2026-0004" for r in my_reports)
        other_res = c_user.get("/api/v1/citizen/reports/4")
        assert other_res.status_code == 403

        # Admin cannot access confidential investigation evidence without explicit clearance
        assert login_as(c_admin, "admin@crimenexus.demo").status_code == 200
        assert c_admin.get("/api/v1/admin/investigations").status_code == 200
        assert c_admin.get("/api/v1/investigations/1").status_code == 403
        assert c_admin.get("/api/v1/investigations/1/network").status_code == 403


def test_end_to_end_citizen_investigator_analyst_pdf_workflow():
    with TestClient(app) as c_user, TestClient(app) as c_inv, TestClient(app) as c_anl:
        login_rate_limiter._attempts.clear()
        assert login_as(c_user, "user@crimenexus.demo").status_code == 200
        assert login_as(c_inv, "investigator@crimenexus.demo").status_code == 200
        assert login_as(c_anl, "analyst@crimenexus.demo").status_code == 200

        # 1. Citizen submits report & uploads evidence
        rep_res = c_user.post(
            "/api/v1/citizen/reports",
            json={
                "title": "Synthetic Mule Account Alert",
                "crime_category": "Cyber Financial Crime",
                "incident_date": "2026-12-10",
                "incident_time": "15:30",
                "location": "Powai, Mumbai",
                "description": "Synthetic transfer notice linked to suspect phone +91-9899001122.",
                "people_involved": "Ramesh Verma",
            },
        )
        assert rep_res.status_code == 201, rep_res.text
        report_id = rep_res.json()["id"]

        ev_res = c_user.post(
            f"/api/v1/citizen/reports/{report_id}/evidence",
            files={"file": ("statement.txt", b"Synthetic supporting evidence text", "text/plain")},
            data={"description": "Synthetic receipt"},
        )
        assert ev_res.status_code == 201, ev_res.text

        # 2. Investigator accepts report & creates new investigation case
        rev_res = c_inv.post(
            f"/api/v1/investigator/incoming-reports/{report_id}/review",
            json={
                "action": "accept",
                "verification_notes": "Accepted for synthetic network tracing",
                "create_new_investigation": True,
                "new_case_priority": "high",
            },
        )
        assert rev_res.status_code == 200, rev_res.text
        inv_id = rev_res.json()["linked_investigation_id"]
        assert inv_id is not None

        # Assign analyst to new investigation
        analysts = c_inv.get("/api/v1/analysts").json()
        assert len(analysts) >= 1
        analyst_id = analysts[0]["id"]
        upd = c_inv.patch(
            f"/api/v1/investigations/{inv_id}",
            json={"assigned_analyst_id": analyst_id, "priority": "high"},
        )
        assert upd.status_code == 200

        # 3. Investigator uploads synthetic CSV dataset
        csv_content = (
            "call_date,caller_name,caller_number,receiver_name,receiver_number,location,narrative\n"
            "10/12/2026,Ramesh Verma,9899001122,Suresh Patel,+91-9899001133,Powai Mumbai,Ramesh Verma contacted Suresh Patel via ACCT-88001122\n"
            "2026-12-11,Suresh Patel,+91-9899001133,rahul mehta,+91-9899001144,Andheri Mumbai,Suresh Patel met rahul mehta\n"
            "2026-12-11,Suresh Patel,+91-9899001133,Rahul Mehta,+91-9899001144,Andheri Mumbai,Suresh Patel met Rahul Mehta\n"
        ).encode("utf-8")
        ds_res = c_inv.post(
            f"/api/v1/investigations/{inv_id}/datasets",
            files={"file": ("synthetic_cdr.csv", csv_content, "text/csv")},
            data={"dataset_type": "cdr"},
        )
        assert ds_res.status_code == 201, ds_res.text
        ds_id = ds_res.json()["id"]

        # 4. Analyst preprocesses, checks raw vs cleaned, extracts entities, resolves, computes graph & patterns
        prep = c_anl.post(f"/api/v1/analyst/datasets/{ds_id}/preprocess")
        assert prep.status_code == 200
        assert prep.json()["preprocessing_summary"]["total_records"] == 3

        recs = c_anl.get(f"/api/v1/analyst/datasets/{ds_id}/records").json()
        assert recs["total"] == 3
        assert len(recs["records"][0]["transformations_log"]) >= 1

        ext = c_anl.post(f"/api/v1/analyst/investigations/{inv_id}/extract")
        assert ext.status_code == 200
        assert ext.json()["total_entities"] >= 4
        assert ext.json()["relationships_created"] >= 2

        graph_res = c_anl.post(f"/api/v1/analyst/investigations/{inv_id}/compute-graph")
        assert graph_res.status_code == 200
        assert graph_res.json()["node_count"] >= 4

        net = c_inv.get(f"/api/v1/investigations/{inv_id}/network")
        assert net.status_code == 200
        net_data = net.json()
        assert len(net_data["nodes"]) >= 4
        assert len(net_data["edges"]) >= 2
        assert len(net_data["metrics"]) >= 4

        # Shortest path check
        n_ids = [n["numeric_id"] for n in net_data["nodes"]]
        sp = c_inv.get(
            f"/api/v1/investigations/{inv_id}/shortest-path",
            params={"source_id": n_ids[0], "target_id": n_ids[1]},
        )
        assert sp.status_code == 200

        # Submit analytical report
        submit_res = c_anl.post(
            "/api/v1/analyst/analysis-results",
            json={
                "investigation_id": inv_id,
                "title": "Synthetic Mule Analysis Summary",
                "executive_summary": "Network graph built from 3 synthetic CDR records.",
                "analyst_observations": "Potential connection requiring investigation around Suresh Patel.",
                "submit_to_investigator": True,
            },
        )
        assert submit_res.status_code == 201

        # 5. Investigator generates & downloads PDF report
        pdf_meta = c_inv.post(
            f"/api/v1/investigations/{inv_id}/reports/pdf",
            json={
                "title": "Synthetic Investigation Final PDF",
                "investigator_observations": "Verified synthetic CDR chain.",
            },
        )
        assert pdf_meta.status_code == 201, pdf_meta.text
        rep_pdf_id = pdf_meta.json()["id"]

        pdf_dl = c_inv.get(f"/api/v1/reports/{rep_pdf_id}/download")
        assert pdf_dl.status_code == 200
        assert pdf_dl.content.startswith(b"%PDF")

        # Citizen received notification
        c_notifs = c_user.get("/api/v1/notifications").json()
        assert c_notifs["unread_count"] >= 1


def test_admin_user_management_audit_and_system_health():
    with TestClient(app) as c_admin:
        login_rate_limiter._attempts.clear()
        assert login_as(c_admin, "admin@crimenexus.demo").status_code == 200

        dash = c_admin.get("/api/v1/admin/dashboard")
        assert dash.status_code == 200
        assert dash.json()["stats"]["total_investigations"] >= 5

        created = c_admin.post(
            "/api/v1/admin/users",
            json={
                "email": "new.analyst@crimenexus.demo",
                "full_name": "New Synthetic Analyst",
                "password": "StrongPass@123",
                "role_name": "analyst",
                "department": "Testing Lab",
            },
        )
        assert created.status_code == 201
        uid = created.json()["id"]

        upd = c_admin.patch(f"/api/v1/admin/users/{uid}", json={"is_active": False})
        assert upd.status_code == 200
        assert upd.json()["is_active"] is False

        sys_h = c_admin.get("/api/v1/admin/system")
        assert sys_h.status_code == 200
        assert sys_h.json()["database_status"] == "connected"

        logs = c_admin.get("/api/v1/admin/audit-logs")
        assert logs.status_code == 200
        assert len(logs.json()) >= 3

        bkp = c_admin.post("/api/v1/admin/backups", json={"notes": "Pytest backup verification"})
        assert bkp.status_code == 201
        bkp_id = bkp.json()["id"]
        dl_bkp = c_admin.get(f"/api/v1/admin/backups/{bkp_id}/download")
        assert dl_bkp.status_code == 200
        assert dl_bkp.content.startswith(b"PK")


def test_citizen_registration_anonymous_tip_and_support():
    with TestClient(app) as c_new, TestClient(app) as c_inv:
        login_rate_limiter._attempts.clear()
        reg = c_new.post(
            "/api/v1/auth/register",
            json={
                "email": "fresh.citizen@crimenexus.demo",
                "full_name": "Fresh Citizen",
                "password": "CitizenPass@123",
                "phone": "+91-9811122233",
            },
        )
        assert reg.status_code == 201, reg.text
        assert reg.json()["user"]["role"] == "user"
        assert reg.json()["redirect_to"] == "/user/dashboard"

        # Duplicate registration rejected
        dup = c_new.post(
            "/api/v1/auth/register",
            json={
                "email": "fresh.citizen@crimenexus.demo",
                "full_name": "Dup Citizen",
                "password": "CitizenPass@123",
            },
        )
        assert dup.status_code == 409

        # Anonymous tip submission
        tip = c_new.post(
            "/api/v1/citizen/reports",
            json={
                "title": "Anonymous SIM Fraud Tip",
                "crime_category": "Cyber & Telecom Fraud",
                "incident_date": "2026-12-12",
                "location": "Thane West",
                "description": "Unregistered bulk SIM activation observed near railway plaza.",
                "contact_info": "secret-should-be-hidden@example.com",
                "is_anonymous": True,
            },
        )
        assert tip.status_code == 201, tip.text
        tip_data = tip.json()
        assert tip_data["report_number"].startswith("TIP-")
        assert tip_data["is_anonymous"] is True

        # Investigator sees masked reporter identity
        assert login_as(c_inv, "investigator@crimenexus.demo").status_code == 200
        incoming = c_inv.get("/api/v1/investigator/incoming-reports").json()
        matched_tip = next(r for r in incoming if r["id"] == tip_data["id"])
        assert matched_tip["reporter_name"] == "Anonymous Citizen"
        assert matched_tip["contact_info"] is None

        # Support ticket creation & listing
        sup = c_new.post(
            "/api/v1/citizen/support",
            json={
                "subject": "Question about evidence format",
                "category": "evidence_upload",
                "message": "Can I attach a scanned PDF receipt to an existing tip?",
            },
        )
        assert sup.status_code == 201, sup.text
        assert sup.json()["ticket_number"].startswith("SUP-")
        tickets = c_new.get("/api/v1/citizen/support").json()
        assert len(tickets) >= 1


def test_investigator_evidence_and_admin_governance_controls():
    with TestClient(app) as c_inv, TestClient(app) as c_admin:
        login_rate_limiter._attempts.clear()
        assert login_as(c_inv, "investigator@crimenexus.demo").status_code == 200
        assert login_as(c_admin, "admin@crimenexus.demo").status_code == 200

        # Investigator uploads direct case evidence to investigation #1
        ev = c_inv.post(
            "/api/v1/investigations/1/evidence",
            files={"file": ("seized_note.txt", b"Synthetic chain of custody exhibit", "text/plain")},
            data={"description": "Investigator seized ledger note"},
        )
        assert ev.status_code == 201, ev.text
        ev_id = ev.json()["id"]

        inv_evs = c_inv.get("/api/v1/investigations/1/evidence")
        assert inv_evs.status_code == 200
        assert any(item["id"] == ev_id for item in inv_evs.json())

        all_evs = c_inv.get("/api/v1/investigator/evidence")
        assert all_evs.status_code == 200
        assert any(item["id"] == ev_id for item in all_evs.json())

        # Admin data-source enforcement + role permission update + security unlock
        sources = c_admin.get("/api/v1/admin/data-sources").json()
        cdr_src = next(s for s in sources if s["source_type"] == "cdr")
        assert c_admin.patch(f"/api/v1/admin/data-sources/{cdr_src['id']}", json={"is_enabled": False}).status_code == 200

        blocked_upload = c_inv.post(
            "/api/v1/investigations/1/datasets",
            files={"file": ("blocked.csv", b"a,b\n1,2\n", "text/csv")},
            data={"dataset_type": "cdr"},
        )
        assert blocked_upload.status_code == 403
        assert c_admin.patch(f"/api/v1/admin/data-sources/{cdr_src['id']}", json={"is_enabled": True}).status_code == 200

        # Admin role permission update
        roles_payload = c_admin.get("/api/v1/admin/roles").json()
        user_role = next(r for r in roles_payload["roles"] if r["name"] == "user")
        upd_role = c_admin.put(
            f"/api/v1/admin/roles/{user_role['id']}/permissions",
            json={"permission_codes": user_role["permissions"]},
        )
        assert upd_role.status_code == 200

        # Admin security management overview & unlock
        login_rate_limiter.record_failure("127.0.0.1:locked@crimenexus.demo")
        sec = c_admin.get("/api/v1/admin/security")
        assert sec.status_code == 200
        assert len(sec.json()["active_rate_limits"]) >= 1
        unlk = c_admin.post("/api/v1/admin/security/unlock", json={"target": "locked@crimenexus.demo"})
        assert unlk.status_code == 200
        assert unlk.json()["cleared_locks"] >= 1
