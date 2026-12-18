from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import networkx as nx
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.analysis import (
    AnalysisResult,
    Community,
    Entity,
    NetworkMetric,
    Relationship,
    SuspiciousPattern,
)
from app.models.investigation import Investigation, InvestigationReport, UploadedDataset
from app.services.graph_analyzer import build_investigation_graph


ENTITY_COLORS = {
    "PERSON": "#2563EB",
    "PHONE_NUMBER": "#0D9488",
    "LOCATION": "#D97706",
    "ORGANIZATION": "#7C3AED",
    "BANK_ACCOUNT": "#DC2626",
    "SOCIAL_MEDIA_ACCOUNT": "#DB2777",
    "EMAIL": "#0284C7",
    "CASE_ID": "#475569",
}


def render_network_graph_image(db: Session, investigation_id: int, output_png: Path) -> bool:
    G, entity_map, _ = build_investigation_graph(db, investigation_id, include_pending=True)
    if G.number_of_nodes() == 0:
        return False

    fig, ax = plt.subplots(figsize=(9.5, 5.4), dpi=160)
    fig.patch.set_facecolor("#F8FAFC")
    ax.set_facecolor("#F8FAFC")

    pos = nx.spring_layout(G, seed=42, k=1.2 / max(1, G.number_of_nodes() ** 0.4))
    node_colors = [ENTITY_COLORS.get(entity_map[n].entity_type, "#334155") for n in G.nodes()]
    node_sizes = [320 + 95 * G.degree(n) for n in G.nodes()]

    nx.draw_networkx_edges(G, pos, ax=ax, edge_color="#94A3B8", width=1.4, alpha=0.78)
    nx.draw_networkx_nodes(
        G,
        pos,
        ax=ax,
        node_color=node_colors,
        node_size=node_sizes,
        edgecolors="#FFFFFF",
        linewidths=1.5,
    )

    labels = {
        n: (entity_map[n].canonical_name[:18] + "…" if len(entity_map[n].canonical_name) > 19 else entity_map[n].canonical_name)
        for n in G.nodes()
    }
    nx.draw_networkx_labels(G, pos, labels=labels, ax=ax, font_size=7.5, font_color="#0F172A", font_weight="bold")

    ax.set_title("CrimeNexus Investigation Entity-Relationship Network", fontsize=11, fontweight="bold", color="#101B33", pad=10)
    ax.axis("off")
    plt.tight_layout()
    fig.savefig(output_png, format="png", bbox_inches="tight")
    plt.close(fig)
    return True


def generate_investigation_pdf_report(
    db: Session,
    *,
    investigation: Investigation,
    generated_by_user_id: int,
    title: Optional[str] = None,
    investigator_observations: Optional[str] = None,
) -> InvestigationReport:
    settings = get_settings()
    settings.ensure_storage_dirs()

    report_num = f"CNX-REP-{investigation.id:02d}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"
    report_title = title or f"Investigation Intelligence Report — {investigation.case_number}"
    pdf_filename = f"{report_num}_{uuid.uuid4().hex[:8]}.pdf"
    pdf_path = Path(settings.REPORT_DIR) / pdf_filename
    graph_png_path = Path(settings.REPORT_DIR) / f"graph_{uuid.uuid4().hex[:8]}.png"

    datasets = db.query(UploadedDataset).filter(UploadedDataset.investigation_id == investigation.id).all()
    entities = (
        db.query(Entity)
        .filter(Entity.investigation_id == investigation.id, Entity.verification_status.notin_(["rejected", "merged"]))
        .order_by(Entity.entity_type.asc(), Entity.canonical_name.asc())
        .all()
    )
    entity_lookup = {e.id: e for e in entities}
    relationships = (
        db.query(Relationship)
        .filter(Relationship.investigation_id == investigation.id, Relationship.verification_status != "rejected")
        .order_by(Relationship.id.asc())
        .all()
    )
    metrics = (
        db.query(NetworkMetric)
        .filter(NetworkMetric.investigation_id == investigation.id)
        .order_by(NetworkMetric.degree_centrality.desc())
        .all()
    )
    communities = (
        db.query(Community)
        .filter(Community.investigation_id == investigation.id)
        .order_by(Community.community_index.asc())
        .all()
    )
    patterns = (
        db.query(SuspiciousPattern)
        .filter(SuspiciousPattern.investigation_id == investigation.id)
        .order_by(SuspiciousPattern.id.asc())
        .all()
    )
    latest_result = (
        db.query(AnalysisResult)
        .filter(AnalysisResult.investigation_id == investigation.id)
        .order_by(AnalysisResult.created_at.desc())
        .first()
    )

    analyst_obs = (
        latest_result.analyst_observations
        if latest_result and latest_result.analyst_observations
        else "No formal analyst narrative submitted yet; metrics and patterns below reflect current database state."
    )
    inv_obs = investigator_observations or "Investigator observations pending field corroboration."

    has_graph_img = render_network_graph_image(db, investigation.id, graph_png_path)

    doc = SimpleDocTemplate(
        str(pdf_path),
        pagesize=A4,
        rightMargin=1.6 * cm,
        leftMargin=1.6 * cm,
        topMargin=1.5 * cm,
        bottomMargin=1.5 * cm,
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#101B33")
    blue = colors.HexColor("#2563EB")
    slate = colors.HexColor("#334155")
    light_bg = colors.HexColor("#F1F5F9")

    h1 = ParagraphStyle("CNXH1", parent=styles["Heading1"], fontSize=16, textColor=navy, spaceAfter=6)
    h2 = ParagraphStyle("CNXH2", parent=styles["Heading2"], fontSize=12, textColor=navy, spaceBefore=12, spaceAfter=6)
    body = ParagraphStyle("CNXBody", parent=styles["Normal"], fontSize=9.5, leading=13.5, textColor=slate)
    small = ParagraphStyle("CNXSmall", parent=styles["Normal"], fontSize=8, leading=11, textColor=colors.HexColor("#475569"))

    story = []

    # Header Banner
    banner_data = [
        [
            Paragraph("<b>CRIMENEXUS</b> — Criminal Network Intelligence Platform", ParagraphStyle("B1", fontSize=13, textColor=colors.white)),
            Paragraph(f"Report ID: <b>{report_num}</b>", ParagraphStyle("B2", fontSize=9, textColor=colors.white, alignment=2)),
        ]
    ]
    banner = Table(banner_data, colWidths=[11.5 * cm, 6.2 * cm])
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
            ]
        )
    )
    story.append(banner)
    story.append(Spacer(1, 10))
    story.append(Paragraph(report_title, h1))
    story.append(
        Paragraph(
            f"Generated UTC: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')} | "
            f"Investigation ID: <b>{investigation.case_number}</b> | Status: <b>{investigation.status.upper()}</b> | "
            f"Priority: <b>{investigation.priority.upper()}</b>",
            small,
        )
    )
    story.append(Spacer(1, 8))

    # 1. Investigation Overview
    story.append(Paragraph("1. Investigation Overview", h2))
    overview_rows = [
        ["Case Number", investigation.case_number, "Crime Category", investigation.crime_category],
        ["Location", investigation.incident_location or "N/A", "Incident Date", str(investigation.incident_date or "N/A")],
        ["Datasets Processed", str(len(datasets)), "Active Entities", str(len(entities))],
        ["Active Relationships", str(len(relationships)), "Flagged Patterns", str(len(patterns))],
    ]
    ov_table = Table(overview_rows, colWidths=[3.4 * cm, 5.4 * cm, 3.4 * cm, 5.5 * cm])
    ov_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), light_bg),
                ("BACKGROUND", (2, 0), (2, -1), light_bg),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(ov_table)
    story.append(Spacer(1, 6))
    story.append(Paragraph(investigation.description, body))

    # 2. Data Sources & Preprocessing Summary
    story.append(Paragraph("2. Data Sources & Preprocessing Summary", h2))
    if datasets:
        ds_rows = [["Filename", "Type", "Format", "Rows", "Status", "Duplicates / Missing"]]
        for d in datasets:
            prep = d.preprocessing_summary or {}
            dup_m = f"{prep.get('duplicate_records_flagged', 0)} dup / {prep.get('records_with_missing_values', 0)} miss"
            ds_rows.append([d.original_filename[:28], d.dataset_type.upper(), d.file_format.upper(), str(d.row_count), d.processing_status, dup_m])
        ds_tbl = Table(ds_rows, colWidths=[5.0 * cm, 2.3 * cm, 1.8 * cm, 1.6 * cm, 2.7 * cm, 4.3 * cm])
        ds_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), navy),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(ds_tbl)
    else:
        story.append(Paragraph("No datasets uploaded.", body))

    # 3. Network Graph Visualization
    if has_graph_img and graph_png_path.exists():
        story.append(Paragraph("3. Criminal Network Graph Visualization", h2))
        story.append(RLImage(str(graph_png_path), width=17.4 * cm, height=9.8 * cm))
        story.append(Spacer(1, 6))

    # 4. Extracted Entities
    story.append(Paragraph("4. Extracted & Verified Entities (Top 25)", h2))
    if entities:
        ent_rows = [["Code", "Entity Name", "Type", "Method", "Status", "Conf."]]
        for e in entities[:25]:
            ent_rows.append([e.entity_code, e.canonical_name[:32], e.entity_type, e.extraction_method, e.verification_status, f"{e.confidence_score:.2f}"])
        ent_tbl = Table(ent_rows, colWidths=[2.3 * cm, 5.2 * cm, 3.3 * cm, 2.8 * cm, 2.3 * cm, 1.8 * cm])
        ent_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), blue),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(ent_tbl)

    # 5. Identified Relationships & Supporting Source Records
    story.append(Paragraph("5. Evidence-Backed Relationships (Top 25)", h2))
    if relationships:
        rel_rows = [["Source Entity", "Relationship", "Target Entity", "Evidence Reference", "Status"]]
        for r in relationships[:25]:
            s_name = entity_lookup.get(r.source_entity_id).canonical_name if r.source_entity_id in entity_lookup else str(r.source_entity_id)
            t_name = entity_lookup.get(r.target_entity_id).canonical_name if r.target_entity_id in entity_lookup else str(r.target_entity_id)
            rel_rows.append([s_name[:22], r.relationship_type, t_name[:22], r.evidence_reference[:32], r.verification_status])
        rel_tbl = Table(rel_rows, colWidths=[3.7 * cm, 3.1 * cm, 3.7 * cm, 5.0 * cm, 2.2 * cm])
        rel_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), navy),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(rel_tbl)

    # 6. Network Analysis & Communities
    story.append(Paragraph("6. Network Centrality Metrics & Communities", h2))
    if metrics:
        met_rows = [["Entity", "Degree", "Deg. Centrality", "Betweenness", "Closeness", "Cluster"]]
        for m in metrics[:12]:
            ename = entity_lookup.get(m.entity_id).canonical_name if m.entity_id in entity_lookup else str(m.entity_id)
            met_rows.append([ename[:28], str(m.degree), f"{m.degree_centrality:.3f}", f"{m.betweenness_centrality:.3f}", f"{m.closeness_centrality:.3f}", f"Cluster {m.community_id or '-'}"])
        met_tbl = Table(met_rows, colWidths=[5.4 * cm, 1.8 * cm, 2.8 * cm, 2.6 * cm, 2.6 * cm, 2.5 * cm])
        met_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), blue),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(met_tbl)
    for c in communities:
        story.append(Spacer(1, 3))
        story.append(Paragraph(f"• <b>{c.label}:</b> {c.summary}", small))

    # 7. Suspicious Pattern Findings
    story.append(Paragraph("7. Suspicious Pattern Findings Requiring Investigation", h2))
    if patterns:
        for p in patterns:
            story.append(
                Paragraph(
                    f"<b>[{p.priority.upper()} | {p.verification_status}] {p.pattern_name}</b><br/>"
                    f"{p.reason_for_flagging} (Supporting record IDs: {', '.join(map(str, p.supporting_record_ids)) or 'N/A'})",
                    body,
                )
            )
            story.append(Spacer(1, 4))
    else:
        story.append(Paragraph("No flagged patterns recorded for this case.", body))

    # 8. Observations & Disclaimer
    story.append(Paragraph("8. Analyst & Investigator Observations", h2))
    story.append(Paragraph(f"<b>Analyst Observations:</b> {analyst_obs}", body))
    story.append(Spacer(1, 5))
    story.append(Paragraph(f"<b>Investigator Observations:</b> {inv_obs}", body))
    story.append(Spacer(1, 10))

    disclaimer_tbl = Table(
        [
            [
                Paragraph(
                    "<b>ANALYTICAL DISCLAIMER:</b> All entities, relationships, centrality metrics, and flagged patterns in this report "
                    "are generated from uploaded investigation records as investigative decision-support indicators. High centrality or "
                    "automated pattern flags do not constitute proof of criminal guilt or legal culpability. Independent human verification "
                    "and lawful evidentiary corroboration are strictly required before any enforcement action.",
                    small,
                )
            ]
        ],
        colWidths=[17.7 * cm],
    )
    disclaimer_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FEF3C7")),
                ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#D97706")),
                ("PADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(disclaimer_tbl)

    doc.build(story)
    if graph_png_path.exists():
        try:
            graph_png_path.unlink()
        except OSError:
            pass

    size_bytes = pdf_path.stat().st_size
    report_record = InvestigationReport(
        investigation_id=investigation.id,
        generated_by=generated_by_user_id,
        report_number=report_num,
        title=report_title,
        investigator_observations=inv_obs,
        analyst_observations=analyst_obs,
        file_path=str(pdf_path),
        file_size=size_bytes,
        summary_snapshot={
            "datasets": len(datasets),
            "entities": len(entities),
            "relationships": len(relationships),
            "patterns": len(patterns),
            "communities": len(communities),
        },
    )
    db.add(report_record)
    db.flush()
    return report_record
