from __future__ import annotations

import difflib
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy.orm import Session

from app.models.analysis import Entity, EntityMatch, EntityMention, Relationship
from app.models.investigation import SourceRecord, UploadedDataset


_SPACY_NLP = None
_SPACY_MODE = "uninitialized"


def get_spacy_nlp():
    global _SPACY_NLP, _SPACY_MODE
    if _SPACY_MODE != "uninitialized":
        return _SPACY_NLP, _SPACY_MODE
    try:
        import spacy  # type: ignore

        try:
            _SPACY_NLP = spacy.load("en_core_web_sm")
            _SPACY_MODE = "spacy_en_core_web_sm"
        except Exception:
            _SPACY_NLP = spacy.blank("en")
            _SPACY_MODE = "spacy_blank_rule_fallback"
    except Exception:
        _SPACY_NLP = None
        _SPACY_MODE = "regex_rule_fallback"
    return _SPACY_NLP, _SPACY_MODE


EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"(?:\+\d{1,3}[-.\s]?)?(?:\(?\d{3,5}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{4,6}\b")
CASE_ID_RE = re.compile(r"\b(?:FIR|CNX|CASE|RPT)-\d{4}-\d{2,6}\b", re.IGNORECASE)
BANK_ACC_RE = re.compile(r"\b(?:ACCT[-_]?\d{4,14}|\d{9,16}|[A-Z]{4}0[A-Z0-9]{6})\b")
SOCIAL_RE = re.compile(r"(?<!\S)@[A-Za-z0-9_.]{3,32}\b")
PROPER_NAME_RE = re.compile(r"\b([A-Z][a-z]{2,18}(?:\s+[A-Z][a-z]{2,18}){1,2})\b")

NON_PERSON_TITLES = {
    "Operation Nexus",
    "Mumbai Cyber",
    "New Delhi",
    "Cyber Cell",
    "Apex Logistics",
    "Meridian Exports",
    "Bluewave Telecom",
    "Zenith Finserv",
    "North Dock",
    "Tower A",
    "Tower B",
    "State Bank",
    "Union Bank",
}


def _norm_key(entity_type: str, text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text.strip())
    if entity_type == "PHONE_NUMBER":
        digits = re.sub(r"\D", "", cleaned)
        return digits[-10:] if len(digits) >= 10 else digits
    if entity_type in {"EMAIL", "SOCIAL_MEDIA_ACCOUNT"}:
        return cleaned.lower()
    if entity_type in {"CASE_ID", "BANK_ACCOUNT"}:
        return cleaned.upper()
    return cleaned.lower()


def _upsert_entity(
    db: Session,
    *,
    investigation_id: int,
    entity_type: str,
    raw_name: str,
    extraction_method: str,
    confidence: float,
    source_record_id: Optional[int],
    field_name: str,
    cache: Dict[Tuple[str, str], Entity],
    counter: List[int],
) -> Optional[Entity]:
    cleaned = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not cleaned or len(cleaned) < 2:
        return None
    norm = _norm_key(entity_type, cleaned)
    if not norm:
        return None

    key = (entity_type, norm)
    entity = cache.get(key)
    if entity is None:
        entity = (
            db.query(Entity)
            .filter(
                Entity.investigation_id == investigation_id,
                Entity.entity_type == entity_type,
                Entity.normalized_name == norm,
            )
            .first()
        )
    if entity is None:
        counter[0] += 1
        entity = Entity(
            investigation_id=investigation_id,
            entity_code=f"ENT-{investigation_id:02d}-{counter[0]:04d}",
            canonical_name=cleaned,
            normalized_name=norm,
            entity_type=entity_type,
            extraction_method=extraction_method,
            confidence_score=round(confidence, 3),
            verification_status="pending",
            attributes={},
        )
        db.add(entity)
        db.flush()
    cache[key] = entity

    if source_record_id is not None:
        mention = EntityMention(
            entity_id=entity.id,
            source_record_id=source_record_id,
            investigation_id=investigation_id,
            raw_text=cleaned[:255],
            field_name=field_name[:80],
            extraction_method=extraction_method,
            confidence_score=round(confidence, 3),
        )
        db.add(mention)

    return entity


def _extract_entities_from_free_text(text: str) -> List[Tuple[str, str, str, float]]:
    """Return list of (entity_type, value, method, confidence)."""
    found: List[Tuple[str, str, str, float]] = []
    if not text:
        return found

    for m in EMAIL_RE.findall(text):
        found.append(("EMAIL", m, "regex", 0.96))
    for m in SOCIAL_RE.findall(text):
        # Avoid email domain matches
        if "." not in m[1:] or "_" in m:
            found.append(("SOCIAL_MEDIA_ACCOUNT", m, "regex", 0.9))
    for m in CASE_ID_RE.findall(text):
        found.append(("CASE_ID", m.upper(), "regex", 0.97))
    for m in BANK_ACC_RE.findall(text):
        if len(m) >= 6:
            found.append(("BANK_ACCOUNT", m, "regex", 0.88))
    for m in PHONE_RE.findall(text):
        digits = re.sub(r"\D", "", m)
        if 8 <= len(digits) <= 13:
            found.append(("PHONE_NUMBER", m.strip(), "regex", 0.91))

    nlp, mode = get_spacy_nlp()
    if nlp is not None and mode == "spacy_en_core_web_sm":
        doc = nlp(text)
        for ent in doc.ents:
            if ent.label_ == "PERSON":
                found.append(("PERSON", ent.text, "spacy_ner", 0.89))
            elif ent.label_ in {"GPE", "LOC", "FAC"}:
                found.append(("LOCATION", ent.text, "spacy_ner", 0.84))
            elif ent.label_ == "ORG":
                found.append(("ORGANIZATION", ent.text, "spacy_ner", 0.84))
    else:
        for m in PROPER_NAME_RE.findall(text):
            if m not in NON_PERSON_TITLES:
                found.append(("PERSON", m, "rule_based_ner", 0.78))

    return found


def _create_relationship(
    db: Session,
    *,
    investigation_id: int,
    source_entity: Entity,
    target_entity: Entity,
    rel_type: str,
    source_record_id: Optional[int],
    evidence_reference: str,
    method: str,
    confidence: float,
    attributes: Optional[Dict[str, Any]] = None,
    existing_keys: set[Tuple[int, int, str, Optional[int]]],
) -> Optional[Relationship]:
    if source_entity.id == target_entity.id:
        return None
    sig = (source_entity.id, target_entity.id, rel_type, source_record_id)
    if sig in existing_keys:
        return None
    existing_keys.add(sig)
    rel = Relationship(
        investigation_id=investigation_id,
        source_entity_id=source_entity.id,
        target_entity_id=target_entity.id,
        relationship_type=rel_type,
        source_record_id=source_record_id,
        evidence_reference=evidence_reference[:255],
        weight=1.0,
        attributes=attributes or {},
        extraction_method=method,
        confidence_score=round(confidence, 3),
        verification_status="pending",
    )
    db.add(rel)
    return rel


def extract_entities_and_relationships(db: Session, investigation_id: int) -> Dict[str, Any]:
    """
    Process all SourceRecords for an investigation:
    1. Extract structured & NLP entities with full provenance in EntityMention.
    2. Identify evidence-backed Relationships tied to SourceRecords.
    3. Detect potential duplicate EntityMatch candidates without auto-merging.
    """
    datasets = (
        db.query(UploadedDataset)
        .filter(UploadedDataset.investigation_id == investigation_id)
        .all()
    )
    dataset_map = {d.id: d for d in datasets}
    records = (
        db.query(SourceRecord)
        .filter(SourceRecord.investigation_id == investigation_id)
        .order_by(SourceRecord.id.asc())
        .all()
    )

    existing_count = db.query(Entity).filter(Entity.investigation_id == investigation_id).count()
    counter = [existing_count]
    entity_cache: Dict[Tuple[str, str], Entity] = {}
    existing_rel_keys: set[Tuple[int, int, str, Optional[int]]] = {
        (r.source_entity_id, r.target_entity_id, r.relationship_type, r.source_record_id)
        for r in db.query(Relationship).filter(Relationship.investigation_id == investigation_id).all()
    }

    new_entities_before = existing_count
    created_relationships = 0

    for rec in records:
        data = rec.cleaned_data or rec.raw_data or {}
        ds = dataset_map.get(rec.dataset_id)
        ds_type = ds.dataset_type if ds else "other"
        ds_name = ds.original_filename if ds else f"Dataset-{rec.dataset_id}"
        ev_ref = f"{ds_name} (Row #{rec.record_index})"

        row_entities_by_role: Dict[str, Entity] = {}

        # 1. Structured column mapping
        for col, raw_val in data.items():
            val = str(raw_val or "").strip()
            if not val:
                continue
            c = col.lower()

            ent: Optional[Entity] = None
            if any(k in c for k in ("caller_name", "sender_name", "suspect_name", "complainant", "person_name", "account_holder", "owner_name", "subject_name", "handle_owner")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="PERSON",
                    raw_name=val,
                    extraction_method="structured_column",
                    confidence=0.95,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("receiver_name", "recipient_name", "callee_name", "beneficiary_name", "associate_name")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="PERSON",
                    raw_name=val,
                    extraction_method="structured_column",
                    confidence=0.95,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("phone", "mobile", "caller_number", "receiver_number", "callee_number", "msisdn")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="PHONE_NUMBER",
                    raw_name=val,
                    extraction_method="structured_regex",
                    confidence=0.96,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("location", "city", "tower", "address", "place", "branch")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="LOCATION",
                    raw_name=val,
                    extraction_method="structured_column",
                    confidence=0.92,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("organization", "company", "org", "bank_name", "merchant", "employer")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="ORGANIZATION",
                    raw_name=val,
                    extraction_method="structured_column",
                    confidence=0.91,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("bank_account", "sender_account", "receiver_account", "account_no", "account_number")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="BANK_ACCOUNT",
                    raw_name=val,
                    extraction_method="structured_regex",
                    confidence=0.95,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("social", "handle", "username", "profile")):
                handle = val if val.startswith("@") else f"@{val}"
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="SOCIAL_MEDIA_ACCOUNT",
                    raw_name=handle,
                    extraction_method="structured_column",
                    confidence=0.93,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif "email" in c:
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="EMAIL",
                    raw_name=val,
                    extraction_method="structured_regex",
                    confidence=0.97,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("case_id", "fir_no", "fir_number", "reference_id")):
                ent = _upsert_entity(
                    db,
                    investigation_id=investigation_id,
                    entity_type="CASE_ID",
                    raw_name=val.upper(),
                    extraction_method="structured_regex",
                    confidence=0.97,
                    source_record_id=rec.id,
                    field_name=col,
                    cache=entity_cache,
                    counter=counter,
                )
                row_entities_by_role[c] = ent
            elif any(k in c for k in ("narrative", "description", "notes", "summary", "remarks", "message", "details")):
                for etype, eval_text, meth, conf in _extract_entities_from_free_text(val):
                    ent = _upsert_entity(
                        db,
                        investigation_id=investigation_id,
                        entity_type=etype,
                        raw_name=eval_text,
                        extraction_method=meth,
                        confidence=conf,
                        source_record_id=rec.id,
                        field_name=col,
                        cache=entity_cache,
                        counter=counter,
                    )
                    if ent:
                        row_entities_by_role.setdefault(f"text_{etype}_{ent.id}", ent)

        # 2. Evidence-backed relationship extraction from row fields
        def _find_role(*candidates: str) -> Optional[Entity]:
            for cand in candidates:
                for k, v in row_entities_by_role.items():
                    if cand in k and v is not None:
                        return v
            return None

        caller_p = _find_role("caller_name", "sender_name", "suspect_name", "person_name", "account_holder", "subject_name", "handle_owner")
        receiver_p = _find_role("receiver_name", "recipient_name", "callee_name", "beneficiary_name", "associate_name")
        caller_ph = _find_role("caller_phone", "caller_number", "sender_phone", "phone", "mobile")
        receiver_ph = _find_role("receiver_phone", "receiver_number", "callee_phone", "callee_number")
        sender_acc = _find_role("sender_account", "bank_account", "account_no", "account_number")
        receiver_acc = _find_role("receiver_account")
        loc_ent = _find_role("location", "tower", "city", "address")
        org_ent = _find_role("organization", "company", "org", "bank_name", "merchant")
        email_ent = _find_role("email")
        social_ent = _find_role("social", "handle", "username")
        case_ent = _find_role("case_id", "fir_no", "fir_number")

        if ds_type == "cdr" or (caller_ph and receiver_ph):
            src = caller_p or caller_ph
            dst = receiver_p or receiver_ph
            if src and dst:
                r = _create_relationship(
                    db,
                    investigation_id=investigation_id,
                    source_entity=src,
                    target_entity=dst,
                    rel_type="CONTACTED",
                    source_record_id=rec.id,
                    evidence_reference=ev_ref,
                    method="cdr_record_rule",
                    confidence=0.95,
                    attributes={"duration_sec": data.get("duration_sec", ""), "call_date": data.get("call_date", data.get("date", ""))},
                    existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1

        if ds_type == "financial" or (sender_acc and receiver_acc):
            src = caller_p or sender_acc
            dst = receiver_p or receiver_acc
            if src and dst:
                r = _create_relationship(
                    db,
                    investigation_id=investigation_id,
                    source_entity=src,
                    target_entity=dst,
                    rel_type="TRANSACTION_WITH",
                    source_record_id=rec.id,
                    evidence_reference=ev_ref,
                    method="financial_record_rule",
                    confidence=0.96,
                    attributes={"amount": data.get("amount", ""), "date": data.get("transaction_date", data.get("date", ""))},
                    existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1

        # Link persons to their identifiers & locations & orgs & cases in the same record
        primary_person = caller_p or receiver_p
        if primary_person:
            if caller_ph and caller_p:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=caller_p, target_entity=caller_ph,
                    rel_type="SHARED_IDENTIFIER", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="identifier_binding", confidence=0.94, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if receiver_ph and receiver_p:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=receiver_p, target_entity=receiver_ph,
                    rel_type="SHARED_IDENTIFIER", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="identifier_binding", confidence=0.94, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if sender_acc and caller_p:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=caller_p, target_entity=sender_acc,
                    rel_type="SHARED_IDENTIFIER", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="identifier_binding", confidence=0.94, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if receiver_acc and receiver_p:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=receiver_p, target_entity=receiver_acc,
                    rel_type="SHARED_IDENTIFIER", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="identifier_binding", confidence=0.94, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if email_ent:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=primary_person, target_entity=email_ent,
                    rel_type="SHARED_IDENTIFIER", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="identifier_binding", confidence=0.93, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if social_ent:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=primary_person, target_entity=social_ent,
                    rel_type="SHARED_IDENTIFIER", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="identifier_binding", confidence=0.92, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if loc_ent:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=primary_person, target_entity=loc_ent,
                    rel_type="LOCATED_AT", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="location_binding", confidence=0.88, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if org_ent:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=primary_person, target_entity=org_ent,
                    rel_type="ASSOCIATED_WITH", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="organization_binding", confidence=0.88, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1
            if case_ent:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=primary_person, target_entity=case_ent,
                    rel_type="APPEARS_IN_CASE", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="case_reference_binding", confidence=0.95, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1

        # Free-text co-occurrence mentions within narrative records
        text_persons = [e for k, e in row_entities_by_role.items() if k.startswith("text_PERSON_")]
        for tp in text_persons:
            if primary_person and tp.id != primary_person.id:
                r = _create_relationship(
                    db, investigation_id=investigation_id, source_entity=primary_person, target_entity=tp,
                    rel_type="MENTIONED_IN", source_record_id=rec.id, evidence_reference=ev_ref,
                    method="narrative_cooccurrence", confidence=0.76, existing_keys=existing_rel_keys,
                )
                if r:
                    created_relationships += 1

    db.flush()

    # 3. Entity Resolution — detect possible duplicate candidates without auto-merging
    all_entities = (
        db.query(Entity)
        .filter(
            Entity.investigation_id == investigation_id,
            Entity.verification_status != "merged",
            Entity.verification_status != "rejected",
        )
        .order_by(Entity.id.asc())
        .all()
    )
    existing_pairs = {
        (min(m.entity_a_id, m.entity_b_id), max(m.entity_a_id, m.entity_b_id))
        for m in db.query(EntityMatch).filter(EntityMatch.investigation_id == investigation_id).all()
    }
    matches_created = 0
    by_type: Dict[str, List[Entity]] = {}
    for e in all_entities:
        by_type.setdefault(e.entity_type, []).append(e)

    for etype, group in by_type.items():
        if len(group) < 2:
            continue
        names = [e.canonical_name.lower().strip() for e in group]
        try:
            vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4))
            tfidf_matrix = vec.fit_transform(names)
            cos_matrix = cosine_similarity(tfidf_matrix)
        except Exception:
            cos_matrix = None

        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                a, b = group[i], group[j]
                pair = (min(a.id, b.id), max(a.id, b.id))
                if pair in existing_pairs:
                    continue
                sa = names[i]
                sb = names[j]
                ratio = difflib.SequenceMatcher(None, sa, sb).ratio()
                tfidf_sim = float(cos_matrix[i, j]) if cos_matrix is not None else ratio
                blended = round((0.55 * ratio) + (0.45 * tfidf_sim), 3)
                reason = ""
                if sa == sb:
                    blended = 0.99
                    reason = "Exact case-insensitive match"
                elif etype == "PERSON" and (sa.split()[0] == sb.split()[0] and len(sa.split()[0]) >= 4):
                    if ratio >= 0.62 or blended >= 0.62:
                        reason = f"Shared first-name token + Scikit-learn TF-IDF similarity ({tfidf_sim:.2f}, lexical {ratio:.2f})"
                elif blended >= 0.78 or ratio >= 0.80:
                    reason = f"High Scikit-learn TF-IDF ({tfidf_sim:.2f}) & lexical ({ratio:.2f}) similarity"

                if reason:
                    db.add(
                        EntityMatch(
                            investigation_id=investigation_id,
                            entity_a_id=pair[0],
                            entity_b_id=pair[1],
                            similarity_score=blended,
                            match_reason=reason,
                            status="pending_review",
                        )
                    )
                    existing_pairs.add(pair)
                    matches_created += 1

    db.flush()
    total_entities_after = db.query(Entity).filter(Entity.investigation_id == investigation_id).count()
    _, spacy_mode = get_spacy_nlp()

    return {
        "nlp_engine": spacy_mode,
        "entities_created": max(0, total_entities_after - new_entities_before),
        "total_entities": total_entities_after,
        "relationships_created": created_relationships,
        "possible_matches_flagged": matches_created,
    }
