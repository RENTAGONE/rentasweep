"""Unified discovery layer for v7.1.

This module is the single place where a sweep turns a niche and a zone into
queries. v7.0 built queries in three places (main, models_niches and track_c),
which is how a niche term like "dental implant center" ended up as
"dental implant center Center" and spent two API credits on the same intent.

Rules enforced here:
  * Every query is normalized and collapsed. A repeated trailing "center" or
    "centre" token is removed, not appended.
  * Each search term produces exactly one query per zone and page.
  * Query order is stable and duplicates are removed before any credit is spent.
  * Social (Track C) queries come from track_c.build_queries, which already
    uses positive operators and local mobile prefixes.
"""

import re

import track_c

CENTER_WORDS = ("center", "centre", "centers", "centres")
DEDUPE_TOKEN_RE = re.compile(r"\s+")


def normalize_term(term):
    """Collapse whitespace and strip a duplicated trailing center token."""
    text = DEDUPE_TOKEN_RE.sub(" ", str(term or "").strip())
    if not text:
        return ""
    words = text.split(" ")
    while len(words) > 1 and words[-1].lower() in CENTER_WORDS:
        # Keep the last center word only when it belongs to the phrase itself,
        # which means it appears earlier in the term as a real keyword.
        earlier = [word.lower() for word in words[:-1]]
        if words[-1].lower() not in earlier:
            break
        words = words[:-1]
    lowered = [word.lower() for word in words]
    # "center center" style duplication anywhere in the phrase.
    collapsed = []
    for word in words:
        if collapsed and collapsed[-1].lower() == word.lower() and word.lower() in CENTER_WORDS:
            continue
        collapsed.append(word)
    return " ".join(collapsed).strip()


def search_terms(model_slug, niche_slug):
    """Return the clean niche search terms for one model and niche pair."""
    import models_niches

    terms = []
    for raw in models_niches.niche_queries(model_slug, niche_slug):
        term = normalize_term(raw)
        if term and term not in terms:
            terms.append(term)
    return terms


def maps_query(term, zone, country=""):
    """One Maps query. The zone is quoted, the country is a plain context token."""
    term = normalize_term(term)
    parts = []
    if str(zone or "").strip():
        parts.append('"' + str(zone).strip() + '"')
    if term:
        parts.append(term)
    if str(country or "").strip():
        parts.append(str(country).strip())
    return " ".join(parts).strip()


def organic_query(term, zone, country=""):
    """Organic verification query with the business name and the city only."""
    return normalize_term(str(term or "") + " " + str(zone or "") + " " + str(country or ""))


def build_tasks(pairs, pockets, terms_fn=None):
    """Build sweep tasks. Each term appears once per zone and page set."""
    terms_fn = terms_fn or search_terms
    tasks = []
    seen = set()
    for model_slug, niche_slug in pairs or []:
        terms = terms_fn(model_slug, niche_slug)
        for pocket in pockets or []:
            zone = pocket.get("name") or ""
            country = (
                pocket.get("parent_market")
                or pocket.get("country")
                or pocket.get("city")
                or ""
            )
            for term in terms:
                query = maps_query(term, zone, country)
                key = (model_slug, niche_slug, zone, query.lower())
                if key in seen:
                    continue
                seen.add(key)
                tasks.append(
                    {
                        "pocket": pocket,
                        "zone": zone,
                        "tier": pocket.get("tier"),
                        "model": model_slug,
                        "niche": niche_slug,
                        "query": query,
                        "search_term": term,
                        "custom": False,
                    }
                )
    return tasks


def social_tasks(market, niches, zones):
    """Return the Track C query list once, without duplicate terms."""
    clean = []
    seen = set()
    for niche in niches or []:
        term = normalize_term(niche)
        if term and term not in seen:
            seen.add(term)
            clean.append(term)
    return track_c.build_queries(market, niches=clean, zones=zones)


def unique_terms(terms):
    """Normalize and deduplicate a niche term list, keeping the first order."""
    clean = []
    seen = set()
    for raw in terms or []:
        term = normalize_term(raw)
        if not term or term.lower() in seen:
            continue
        seen.add(term.lower())
        clean.append(term)
    return clean


def result_key(item):
    """Stable key for a raw discovery result so no page is processed twice."""
    link = str((item or {}).get("link") or (item or {}).get("url") or "").strip().lower()
    if link:
        return link
    return str((item or {}).get("name") or "").strip().lower()


def unique_results(items):
    """Deduplicate a provider page of results, keeping the original order."""
    unique = []
    seen = set()
    for item in items or []:
        if not isinstance(item, dict):
            continue
        key = result_key(item)
        if not key or key in seen:
            continue
        seen.add(key)
        unique.append(item)
    return unique
