"""The guided worldwide scan wizard: country, zone, niche, batch size."""

import shlex

from . import geo
from .engine import Params
from .ui import Option, clip

BATCH_SIZES = (10, 25, 50)
CUSTOM_HOTKEY = "0"


def command_string(place, niche, batch, pack=None):
    """The equivalent flag command, so a run can be repeated without the wizard."""
    parts = ["rentasweep", "sweep"]
    if place.get("source") == "country_packs" and pack:
        parts += ["--country", pack.get("slug", ""), "--zone", place.get("name", "")]
    elif place.get("source") == "coordinates":
        parts += ["--place", place.get("coords") or place.get("name", "")]
    else:
        parts += ["--place", place.get("raw_input") or place.get("name", "")]
    parts += ["--niche", niche, "--limit", str(batch)]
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
    while True:
        if step == 1:
            ui.rule("1 OF 4 // WHERE")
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
                ui.rule("2 OF 4 // ZONE")
                zones = pack.get("zones") or []
                opts = [Option("%2d %s" % (int(z.get("number", i + 1) or i + 1), z.get("name", "")), z,
                               hint=str(z.get("tier", ""))) for i, z in enumerate(zones)]
                choice = ui.menu("Pick a district in " + geo.pack_label(pack), opts, filterable=True, default=0)
                if choice is None:
                    step = 1
                    continue
                place = geo.zone_place(pack, choice.value)
            else:
                ui.rule("2 OF 4 // RADIUS")
                radius = ui.ask("Search radius in km", str(place.get("radius_km") or 5),
                                validate=lambda v: None if _is_radius(v) else "Enter a number from 1 to 50")
                place = dict(place)
                place["radius_km"] = float(radius)
                parsed = geo.parse_coords(place["coords"])
                if parsed:
                    place["coords"] = geo.coords_text(parsed[0], parsed[1], geo.zoom_for_radius(radius))
            step = 3
        elif step == 3:
            ui.rule("3 OF 4 // NICHE")
            ui.info("Any niche works" if ui.compact else "Any keyword works: roofers, salons, HVAC, law firms")
            niche = ui.ask("Target niche", niche or ("roofers" if app.auto else ""),
                           validate=lambda v: None if v.strip() and len(v.strip()) <= 80 else "Enter 1 to 80 characters").strip()
            step = 4
        elif step == 4:
            ui.rule("4 OF 4 // BATCH")
            opts = [Option("%d leads" % n, n, str(i + 1)) for i, n in enumerate(BATCH_SIZES)]
            default = BATCH_SIZES.index(batch) if batch in BATCH_SIZES else 1
            choice = ui.menu("Batch size", opts, default=default)
            if choice is None:
                step = 3
                continue
            batch = choice.value
            remaining = app.remaining
            if isinstance(remaining, int) and 0 <= remaining < batch:
                ui.warn("Only %d left in your quota. Extra leads may arrive locked." % remaining)
            ui.rule("READY")
            country_label = ""
            if pack:
                country_label = "%s (%s)" % (pack.get("slug", ""), geo.pack_label(pack))
            else:
                country_label = place.get("iso") or place.get("country_code") or place.get("country") or "not set"
            ui.say("%s | %s" % (clip(place.get("name", ""), ui.profile.width - 12), place.get("source", "")), "rs.text")
            ui.say("country: %s | coords: %s" % (clip(country_label, ui.profile.width - 20), place.get("coords", "")), "rs.subtle")
            ui.say("niche: %s | batch: %d" % (clip(niche, ui.profile.width - 18), batch), "rs.subtle")
            go = ui.menu("Launch?", [Option("Launch scan", "go", "1"), Option("Start over", "again", "2"),
                                     Option("Cancel", "quit", "3")], default=0)
            if go is None or go.value == "quit":
                return None
            if go.value == "again":
                step = 1
                continue
            coords = place.get("coords") or ""
            app.last_command = command_string(place, niche, batch, pack)
            return Params(niche=niche, coords=coords, batch=batch, place=place)


def _is_radius(value):
    try:
        return 0 < float(value) <= 50
    except (TypeError, ValueError):
        return False
