"""The sweep loop: discover, audit, queue, sync in small batches, then read back server values."""

import time
from dataclasses import dataclass, field

from . import ingest
from .net import ApiError

FLUSH_EVERY = 5
RICH_MIN_RATING = 4.3     # a strong business with no website counts as Rich/No Website
RICH_MIN_REVIEWS = 40


@dataclass
class Row:
    index: int
    name: str
    place_id: str = ""
    lead: dict = field(default_factory=dict)
    score: object = None
    channel: str = ""
    tag: str = ""
    sync: str = "PEND"
    final: bool = False
    server: dict = field(default_factory=dict)


@dataclass
class Params:
    niche: str
    coords: str
    batch: int
    place: dict
    filters: dict = field(default_factory=dict)


def classify(lead, server=None):
    """Return (tag, flags). Server values win. Local facts only fill in what the server cannot say yet."""
    server = server or {}
    pixels = bool(lead.get("ad_pixels"))
    no_path = str(lead.get("conversion_path", "none")) in ("none", "")
    ad_burn = server["ad_burn"] if server else (pixels and no_path)
    no_site = not lead.get("website")
    rating = lead.get("rating") or 0
    reviews = lead.get("reviews") or 0
    rich = no_site and rating >= RICH_MIN_RATING and reviews >= RICH_MIN_REVIEWS
    phone_type = server.get("phone_type", "")
    direct = phone_type == "MOBILE"
    reception = (not direct) and (server.get("has_reception") or phone_type in ("FIXED_LINE", "TOLL_FREE", "VOIP"))
    flags = {"ad_burn": bool(ad_burn), "rich_no_site": bool(rich), "direct_mobile": direct, "reception_only": bool(reception)}
    tag = ""
    for key, label in (("ad_burn", "AD BURN"), ("rich_no_site", "RICH NO SITE"),
                       ("direct_mobile", "DIRECT MOBILE"), ("reception_only", "RECEPTION")):
        if flags[key]:
            tag = label
            break
    return tag, flags


class Engine:
    def __init__(self, api, email, secret, store, provider, auditor, ui, sleep=time.sleep, flush_every=FLUSH_EVERY, device_id=""):
        self.api = api
        self.email = email
        self.secret = secret
        self.device_id = device_id
        self.store = store
        self.provider = provider
        self.auditor = auditor
        self.ui = ui
        self.sleep = sleep
        self.flush_every = max(1, flush_every)
        self.error = None

    def run(self, params):
        stats = {"scanned": 0, "synced": 0, "skipped_dnc": 0, "god_tier": 0, "duplicates": 0, "dnc_skipped": 0,
                 "direct_mobile": 0, "reception_only": 0, "ad_burn": 0, "rich_no_site": 0}
        rows, batch, run_seen = [], [], set()
        self.error = None
        view = self.ui.scan_view(params.batch)
        with view:
            try:
                for business in self.provider.search(params.niche, params.coords, params.batch, place=params.place):
                    if stats["scanned"] >= params.batch or self.error:
                        break
                    pid = business.get("place_id") or business.get("business_name")
                    if pid in run_seen or self.store.is_seen(pid):
                        stats["duplicates"] += 1
                        continue
                    run_seen.add(pid)
                    if self.store.is_dnc(business.get("website", ""), business.get("phone", "")):
                        stats["dnc_skipped"] += 1
                        continue
                    row = Row(index=len(rows) + 1, name=business.get("business_name") or "Unnamed", place_id=pid)
                    rows.append(row)
                    view.start_row(row, "auditing " + row.name)
                    facts = self.auditor(business.get("website", "")) if business.get("website") else {}
                    row.lead = ingest.build_lead(business, facts, params.place, params.niche)
                    row.tag, _ = classify(row.lead)
                    stats["scanned"] += 1
                    self.store.pending.append(row.lead)
                    self.store.mark_seen(pid)
                    self.store.save()
                    batch.append(row)
                    view.update(row)
                    if len(batch) >= self.flush_every:
                        self._flush(batch, view, stats)
                        batch = []
                if batch and not self.error:
                    self._flush(batch, view, stats)
                elif batch:
                    for row in batch:
                        row.sync, row.final = "FAIL", True
                    view.update()
            except ApiError as err:
                self.error = err
        for row in rows:
            _, flags = classify(row.lead, row.server or None)
            for key in ("direct_mobile", "reception_only", "ad_burn", "rich_no_site"):
                if flags[key]:
                    stats[key] += 1
        stats["rows"] = rows
        return stats

    def _flush(self, batch, view, stats):
        view.note("syncing %d leads" % len(batch))
        try:
            result = ingest.sync_leads(self.api, self.email, self.secret, [r.lead for r in batch], sleep=self.sleep, device_id=self.device_id)
        except ApiError as err:
            for row in batch:
                row.sync, row.final = "FAIL", True
            view.update()
            self.error = err
            return
        stats["synced"] += result["synced"]
        stats["skipped_dnc"] += result["skipped_dnc"]
        stats["god_tier"] += result["god_tier"]
        sent = {id(r.lead) for r in batch}
        self.store.pending = [lead for lead in self.store.pending if id(lead) not in sent]
        self.store.save()
        state = "SYNCED" if result["skipped_dnc"] == 0 else "SENT"
        for row in batch:
            row.sync = state
        self._enrich(batch)
        for row in batch:
            row.final = True
        view.update()

    def _enrich(self, batch):
        """Read the server's own score, channel and phone type for the rows just synced."""
        try:
            data = ingest.fetch_leads(self.api, self.email, self.secret, limit=100, device_id=self.device_id)
        except ApiError:
            for row in batch:
                row.tag, _ = classify(row.lead)
            return
        by_place = {}
        for raw in data.get("leads") or []:
            view = ingest.server_view(raw)
            if view["place_id"]:
                by_place[view["place_id"]] = view
        for row in batch:
            server = by_place.get(row.place_id)
            if server:
                row.server = server
                row.score = server["score"]
                row.channel = server["channel"]
            row.tag, _ = classify(row.lead, row.server or None)
