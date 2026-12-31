"""The guided worldwide scan wizard: country, zone, niche, batch size."""

import shlex

from . import geo
from .engine import Params
from .ui import Option, clip

BATCH_SIZES = (10, 25, 50)
CUSTOM_HOTKEY = "0"


def command_string(place, niche, batch, pack=None, filters=None):
    """The equivalent flag command, so a run can be repeated without the wizard."""
    parts = ["rentasweep", "sweep"]
    if place.get("source") == "country_packs" and pack:
        parts += ["--country", pack.get("slug", ""), "--zone", place.get("name", "")]
    elif place.get("source") == "coordinates":
        parts += ["--place", place.get("coords") or place.get("name", "")]
    else:
        parts += ["--place", place.get("raw_input") or place.get("name", "")]
    parts += ["--niche", niche, "--limit", str(batch)]
    filters = filters or {}
    for key, flag in (("website", "--website"), ("min_rating", "--min-rating"), ("min_reviews", "--min-reviews"),
                      ("whatsapp", "--whatsapp"), ("reception", "--reception"), ("email", "--email")):
        value = filters.get(key)
        if value in (None, "", "any", 0, 0.0):
            continue
        parts += [flag, str(value)]
    return " ".join(shlex.quote(p) if i >= 2 else p for i, p in enumerate(parts))


def _pack_option(ui, pack):
    label = geo.pack_label(pack)
    dial = str(pack.get("country_code", ""))
    if ui.compact:
        return Option(clip("%s %s" % (label, dial), ui.profile.width - 6), pack)
    return Option(label, pack, hint=dial + "  " + str(pack.get("city", "")))


def _resolve_custom(app, packs):
    """Ask for a place anywhere on Earth. Falls back to explicit coordinates when the offline geocoder has none."""
    ui = app.ui
    path = geo.custom_places_path(app.env)
    saved = geo.load_custom_places(path)
    while True:
        text = ui.ask("Area (city, district or lat,lng)", app.prefill.get("place", ""),
                      validate=lambda v: None if v.strip() else "Type a place name or coordinates")
        place = geo.geocode_custom(text, packs, saved)
        if place:
            ui.info("Resolved %s via %s" % (place["name"], place["source"]))
            return place
        hints = geo.suggest_places(text, packs)
        if hints:
            picked = ui.menu("No exact match. Did you mean:", [Option(label, place) for label, place in hints] + [Option("Search another place", "again", "0")], default=0)
            if picked is None:
                return None
            if picked.value != "again":
                return picked.value
            continue
        ui.warn("No saved place or pack zone matches that.")
        ui.info("Enter coordinates once and it is remembered.")
        raw = ui.ask("Coordinates as lat,lng", "", validate=lambda v: None if geo.parse_coords(v) else "Use lat,lng, for example 51.52,-0.15")
        parsed = geo.parse_coords(raw)
        if not parsed:
            return None
        iso = ui.ask("Country code (2 letters)", "", validate=lambda v: None if len(v.strip()) == 2 and v.strip().isalpha() else "Two letters, for example GB").upper()
        place = geo.custom_entry(text.strip(), parsed[0], parsed[1], iso)
        if not app.demo and ui.can_prompt and ui.ask_confirm("Remember this place?", True):
            try:
                geo.save_custom_place(path, {"name": place["name"], "coords": place["coords"], "market": place["market"],
                                             "city": "", "tier": "Tier-1", "iso": iso})
            except OSError:
                ui.warn("Could not save the place file, continuing")
        return place


def _valid_niche(value):
    text = str(value or "").strip()
    if not text or len(text) > 80:
        return "Enter 1 to 80 characters"
    if not any(ch.isalpha() for ch in text):
        return "Need letters, for example dentist or roofers"
    return None


def _resolve_custom_in_pack(app, pack):
    """Type a custom area inside the selected country pack."""
    ui = app.ui
    path = geo.custom_places_path(app.env)
    saved = geo.load_custom_places(path)
    while True:
        text = ui.ask("Area, city or lat,lng in " + geo.pack_label(pack), app.prefill.get("place", ""),
                      validate=lambda v: None if v.strip() else "Type an area name or coordinates")
        found = geo.geocode_custom(text, [pack], saved)
        if found:
            ui.info("Resolved %s via %s" % (found["name"], found.get("source", "pack")))
            return found
        hints = geo.suggest_places(text, [pack])
        if hints:
            picked = ui.menu("No exact match. Did you mean:", [Option(label, place) for label, place in hints] + [
                Option("Use \"%s\" as written" % text, "custom"), Option("Search another place", "again", "0")], default=0)
            if picked is None:
                return None
            if picked.value == "again":
                continue
            if picked.value != "custom":
                return picked.value
        center = str(pack.get("center") or "").strip()
        ui.info("Optional: coordinates give a tighter search. Leave blank to use the %s area center." % geo.pack_label(pack))
        raw = ui.ask("Coordinates as lat,lng (blank for area center)", "",
                     validate=lambda v: None if not v.strip() or geo.parse_coords(v) else "Use lat,lng, for example 40.75,-73.98")
        place = geo.area_place(pack, text, raw or None)
        if not place:
            parsed = geo.parse_coords(center)
            if not parsed:
                ui.warn("This pack has no center coordinates. Enter coordinates with a comma.")
                continue
            place = geo.area_place(pack, text, geo.coords_text(parsed[0], parsed[1], pack.get("maps_zoom") or "12z"))
        if place and not app.demo and ui.can_prompt and ui.ask_confirm("Remember this place?", True):
            try:
                geo.save_custom_place(path, {"name": place["name"], "coords": place["coords"], "market": place["market"],
                                             "city": place.get("city", ""), "tier": place.get("tier", "Tier-1"),
                                             "iso": place.get("iso", ""), "country": place.get("country", ""),
                                             "country_code": place.get("country_code", ""), "radius_km": place.get("radius_km", 5)})
            except OSError:
                ui.warn("Could not save the place file, continuing")
        return place


def run_wizard(app):
    """Return engine.Params, or None when the user backs out."""
    ui = app.ui
    packs = geo.sorted_packs(app.packs)
    prefill = app.prefill
    pack = None
    place = None
    step = 1
    niche = prefill.get("niche", "")
    batch = int(prefill.get("limit") or 25)
    filters = {}
    while True:
        if step == 1:
            ui.rule("1 OF 5 // WHERE")
            opts = [Option("Custom Area Worldwide", "custom", CUSTOM_HOTKEY, "any city on Earth")]
            opts += [_pack_option(ui, p) for p in packs]
            choice = ui.menu("Pick a country pack", opts, filterable=True, default=1 if len(opts) > 1 else 0,
                             hint="[0] custom area, or search a pack")
            if choice is None:
                return None
            if choice.value == "custom":
                pack = None
                place = _resolve_custom(app, packs)
                if place is None:
                    continue
                step = 2
            else:
                pack, place = choice.value, None
                step = 2
        elif step == 2:
            if pack is not None:
                ui.rule("2 OF 5 // ZONE")
                zones = pack.get("zones") or []
                opts = [Option("Type my own area in " + geo.pack_label(pack), "custom", CUSTOM_HOTKEY,
                               "city, district or lat,lng")]
                opts += [Option("%2d %s" % (int(z.get("number", i + 1) or i + 1), z.get("name", "")), z,
                                hint=str(z.get("tier", ""))) for i, z in enumerate(zones)]
                choice = ui.menu("Pick a district in " + geo.pack_label(pack), opts, filterable=True,
                                 default=1 if len(opts) > 1 else 0,
                                 hint="[0] type your own area, or pick a zone")
                if choice is None:
                    step = 1
                    continue
                if choice.value == "custom":
                    place = _resolve_custom_in_pack(app, pack)
                    if place is None:
                        continue
                else:
                    place = geo.zone_place(pack, choice.value)
            else:
                ui.rule("2 OF 5 // RADIUS")
                radius = ui.ask("Search radius in km", str(place.get("radius_km") or 5),
                                validate=lambda v: None if _is_radius(v) else "Enter a number from 1 to 50")
                place = dict(place)
                place["radius_km"] = float(radius)
                parsed = geo.parse_coords(place["coords"])
                if parsed:
                    place["coords"] = geo.coords_text(parsed[0], parsed[1], geo.zoom_for_radius(radius))
            step = 3
        elif step == 3:
            ui.rule("3 OF 5 // NICHE")
            ui.info("Any niche works" if ui.compact else "Any keyword works: roofers, salons, HVAC, law firms")
            niche = ui.ask("Target niche", niche or ("roofers" if app.auto else ""),
                           validate=_valid_niche).strip()
            step = 4
        elif step == 4:
            ui.rule("4 OF 5 // BATCH")
            opts = [Option("%d leads" % n, n, str(i + 1)) for i, n in enumerate(BATCH_SIZES)]
            opts.append(Option("Custom batch size", "custom", str(len(BATCH_SIZES) + 1), "1 to 100 leads"))
            default = BATCH_SIZES.index(batch) if batch in BATCH_SIZES else 1
            choice = ui.menu("Batch size", opts, default=default)
            if choice is None:
                step = 3
                continue
            batch = choice.value
            if batch == "custom":
                raw = ui.ask("Batch size 1 to 100", str(25),
                             validate=lambda v: None if str(v).strip().isdigit() and 1 <= int(str(v).strip()) <= 100 else "Enter a whole number from 1 to 100")
                batch = int(str(raw).strip())
            remaining = app.remaining
            if isinstance(remaining, int) and 0 <= remaining < batch:
                ui.warn("Only %d left in your quota. Extra leads may arrive locked." % remaining)
            step = 5
        elif step == 5:
            ui.rule("5 OF 5 // LEAD REQUIREMENTS")
            req = ui.menu("Lead requirements", [Option("Any lead", "any", "1"), Option("No website only", "no_site", "2"),
                                                Option("Has a website", "has_site", "3"), Option("Custom requirements", "custom", "4")], default=0)
            value = req.value if req else "any"
            filters = {}
            if value == "no_site":
                filters = {"website": "no"}
            elif value == "has_site":
                filters = {"website": "yes"}
            elif value == "custom":
                yn = [Option("Any", "any", "1"), Option("Yes", "yes", "2"), Option("No", "no", "3")]
                def pick_yn(label):
                    picked = ui.menu(label, yn, default=0)
                    picked_value = (picked.value if picked else "any") or "any"
                    return "" if picked_value == "any" else picked_value
                site = pick_yn("Website")
                if site:
                    filters["website"] = site
                rating = ui.ask("Minimum rating 0 to 5 (blank for any)", "")
                try:
                    rating_value = float(rating)
                    if 0 < rating_value <= 5:
                        filters["min_rating"] = round(rating_value, 1)
                except (TypeError, ValueError):
                    pass
                reviews = ui.ask("Minimum reviews (blank for any)", "")
                if str(reviews).strip().isdigit() and int(reviews) > 0:
                    filters["min_reviews"] = int(reviews)
                for key, label in (("whatsapp", "WhatsApp verified"), ("reception", "Reception or landline"), ("email", "Email found")):
                    picked = pick_yn(label)
                    if picked:
                        filters[key] = picked
            step = 6
        elif step == 6:
            ui.rule("READY")
            country_label = ""
            if pack:
                country_label = "%s (%s)" % (pack.get("slug", ""), geo.pack_label(pack))
            else:
                country_label = place.get("iso") or place.get("country_code") or place.get("country") or "not set"
            ui.say("%s | %s" % (clip(place.get("name", ""), ui.profile.width - 12), place.get("source", "")), "rs.text")
            ui.say("country: %s | coords: %s" % (clip(country_label, ui.profile.width - 20), place.get("coords", "")), "rs.subtle")
            ui.say("niche: %s | batch: %d" % (clip(niche, ui.profile.width - 18), batch), "rs.subtle")
            if filters:
                ui.say("requirements: %s" % clip(", ".join("%s=%s" % (k, v) for k, v in filters.items()), ui.profile.width - 14), "rs.subtle")
            go = ui.menu("Launch?", [Option("Launch scan", "go", "1"), Option("Start over", "again", "2"),
                                     Option("Cancel", "quit", "3")], default=0)
            if go is None or go.value == "quit":
                return None
            if go.value == "again":
                step = 1
                filters = {}
                continue
            coords = place.get("coords") or ""
            app.last_command = command_string(place, niche, batch, pack, filters)
            return Params(niche=niche, coords=coords, batch=batch, place=place, filters=filters)


def _is_radius(value):
    try:
        return 0 < float(value) <= 50
    except (TypeError, ValueError):
        return False
