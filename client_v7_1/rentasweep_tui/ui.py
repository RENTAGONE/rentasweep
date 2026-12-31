"""Rendering: header, menus, pairing box, live scan view and summary, in two layouts."""

import contextlib
import sys
import time
from dataclasses import dataclass

from rich import box
from rich.align import Align
from rich.console import Console, Group
from rich.live import Live
from rich.panel import Panel
from rich.table import Table
from rich.text import Text

from . import keys as K
from .theme import CHANNEL_SHORT, Glyphs, make_theme, unicode_supported

TAG_STYLE = {"AD BURN": "rs.warn", "RICH NO SITE": "rs.title", "DIRECT MOBILE": "rs.cyan", "RECEPTION": "rs.subtle"}
SYNC_STYLE = {"SYNCED": "rs.ok", "SENT": "rs.cyan", "PEND": "rs.dim", "FAIL": "rs.err", "LOCAL": "rs.subtle"}


@dataclass
class Option:
    label: str
    value: object = None
    hotkey: str = ""
    hint: str = ""


def clip(text, width, ellipsis="..."):
    text = str(text)
    if width <= 0:
        return ""
    if len(text) <= width:
        return text
    if width <= len(ellipsis):
        return text[:width]
    return text[:width - len(ellipsis)] + ellipsis


class UI:
    def __init__(self, profile, keysrc=None, auto=False, brand="RentaSweep", stream=None, force_plain=False):
        self.profile = profile
        self.keys = keysrc
        self.auto = auto
        self.brand = brand
        self.stream = stream
        uni = unicode_supported(stream or sys.stdout)
        self.g = Glyphs(uni)
        self.console = Console(theme=make_theme(), width=profile.width, file=stream,
                               highlight=False, soft_wrap=False, legacy_windows=False)
        self.plain = force_plain or not self.console.is_terminal
        self.live_menus = None  # None means detect a real terminal, tests set True
        self.box = box.ROUNDED if uni else box.ASCII
        self.box_heavy = box.HEAVY if uni else box.ASCII
        self.box_light = box.SIMPLE_HEAD if uni else box.ASCII

    # ------------------------------------------------------------ basics
    @property
    def compact(self):
        return self.profile.compact

    @property
    def can_prompt(self):
        return self.keys is not None and not self.auto

    def say(self, text="", style="rs.text"):
        self.console.print(Text(str(text), style=style, no_wrap=False))

    def info(self, text):
        self.say(text, "rs.subtle")

    def good(self, text):
        self.say(text, "rs.ok")

    def warn(self, text):
        self.say(text, "rs.warn")

    def error(self, text):
        self.say(text, "rs.err")

    def rule(self, title=""):
        line = self.g.rule * self.profile.width
        if title:
            pad = clip(" " + title + " ", self.profile.width - 4)
            line = (self.g.rule * 2) + pad + (self.g.rule * max(0, self.profile.width - 2 - len(pad)))
        self.console.print(Text(line[:self.profile.width], style="rs.border", no_wrap=True))

    # ------------------------------------------------------------ header
    def header(self, info):
        """info keys: plan, device_id, remaining, limit, api_host."""
        plan = str(info.get("plan") or "UNPAIRED").upper()
        remaining = info.get("remaining")
        if remaining is None:
            left = "--"
        elif isinstance(remaining, int) and remaining < 0:
            left = "no cap"
        else:
            left = str(remaining)
        if self.compact:
            w = self.profile.width
            self.console.print(Text(clip("%s // %s // %s left" % (self.brand.upper(), plan, left), w),
                                    style="rs.title", no_wrap=True))
            dev = (info.get("device_id") or "")[:8] or "no device"
            self.console.print(Text(clip("dev %s // %s" % (dev, info.get("api_host") or "no api"), w),
                                    style="rs.dim", no_wrap=True))
            return
        limit = info.get("limit")
        if left == "no cap" or limit in (None, "", -1):
            quota = left
        else:
            quota = "%s / %s" % (left, limit)
        panels = [
            self._tile("ACCOUNT TIER", plan),
            self._tile("PAIRED DEVICE ID", (info.get("device_id") or "not paired")[:12]),
            self._tile("REMAINING DAILY QUOTA", quota),
            self._tile("API TARGET", clip(info.get("api_host") or "not set", 28)),
        ]
        grid = Table.grid(expand=True, padding=(0, 1))
        cols = 4 if self.profile.width >= 112 else 2
        for _ in range(cols):
            grid.add_column(ratio=1)
        for i in range(0, len(panels), cols):
            grid.add_row(*panels[i:i + cols])
        title = Text(self.brand.upper() + " ENGINE", style="rs.title", justify="center")
        self.console.print(Panel(Group(Align.center(title), Text(""), grid), box=self.box_heavy,
                                 border_style="rs.border", padding=(1, 2), width=self.profile.width))

    def _tile(self, label, value):
        return Panel(Text(str(value), style="rs.text", no_wrap=True, overflow="ellipsis"), title=label,
                     title_align="left", box=self.box, border_style="rs.border", padding=(0, 1))

    # ------------------------------------------------------------ prompts
    def ask(self, label, default="", validate=None, secret=False):
        """Free text. Returns the default straight away in auto mode."""
        if self.auto or not self.can_prompt:
            return default
        while True:
            suffix = " [%s]" % default if default else ""
            self.console.print(Text(label + suffix, style="rs.text"), end="")
            self.console.print(Text(" " + self.g.pointer + " ", style="rs.sel"), end="")
            try:
                if secret:
                    import getpass
                    value = getpass.getpass("")
                else:
                    value = input("")
            except EOFError:
                return default
            value = value.strip() or default
            problem = validate(value) if validate else None
            if not problem:
                return value
            self.warn(problem)

    def ask_confirm(self, label, default=True):
        choice = self.menu(label, [Option("Yes", True, "1"), Option("No", False, "2")], default=0 if default else 1)
        return bool(choice.value) if choice else False

    def menu(self, title, options, filterable=False, default=0, hint=""):
        """Arrow keys, Enter, number shortcuts, and type to filter. Returns an Option or None."""
        options = list(options)
        if not options:
            return None
        default = max(0, min(default, len(options) - 1))
        if self.auto:
            return options[default]
        live = K.interactive() if self.live_menus is None else self.live_menus
        if not (self.can_prompt and live):
            return self._menu_lines(title, options, default)
        return self._menu_live(title, options, filterable, default, hint)

    def _menu_lines(self, title, options, default):
        """Fallback for pipes: a numbered list and a typed answer."""
        self.say(title, "rs.title")
        for i, opt in enumerate(options, 1):
            self.say("[%s] %s" % (opt.hotkey or i, clip(opt.label, self.profile.width - 6)))
        raw = self.ask("Choose", str(default + 1))
        for i, opt in enumerate(options, 1):
            if raw == str(opt.hotkey or i):
                return opt
        return options[default]

    def _rows_budget(self):
        lines = self.console.size.height if self.console.size else 24
        cap = 9 if self.compact else 12
        return max(4, min(cap, lines - 7))

    def _menu_render(self, title, shown, sel, top, rows, flt, filter_mode, hint, total):
        w = self.profile.width
        lines = [Text(clip(title, w), style="rs.title", no_wrap=True)]
        if hint:
            lines.append(Text(clip(hint, w), style="rs.dim", no_wrap=True))
        if flt or filter_mode:
            lines.append(Text(clip("filter: " + flt + ("_" if filter_mode else ""), w), style="rs.cyan", no_wrap=True))
        window = shown[top:top + rows]
        keymap = self._window_keys(window)
        for pos, opt in enumerate(window):
            index = top + pos
            key = keymap[pos]
            tag = ("[%s] " % key) if key and self.compact else ""
            selected = index == sel
            pointer = (self.g.pointer + " ") if selected else "  "
            body = clip(tag + opt.label, w - 2 - (len(opt.hint) + 1 if opt.hint and not self.compact else 0))
            line = Text(no_wrap=True, overflow="ellipsis")
            line.append(pointer, style="rs.sel" if selected else "rs.dim")
            line.append(body, style="rs.sel" if selected else "rs.text")
            if opt.hint and not self.compact:
                line.append(" " + opt.hint, style="rs.dim")
            lines.append(line)
        if not shown:
            lines.append(Text("no match", style="rs.warn"))
        more = "" if len(shown) <= rows else "  %d/%d" % (min(sel + 1, len(shown)), len(shown))
        foot = ("up/down Enter 1-9 / filter Esc" if self.compact else "arrows move, Enter picks, type to filter, Esc backs out") + more
        lines.append(Text(clip(foot, w), style="rs.dim", no_wrap=True))
        return Group(*lines)

    def _menu_live(self, title, options, filterable, default, hint):
        flt, filter_mode = "", False
        sel = default
        rows = self._rows_budget()
        with self.keys.session():
            with Live(console=self.console, auto_refresh=False, transient=True) as live:
                while True:
                    shown = [o for o in options if flt.lower() in o.label.lower()] if flt else options
                    sel = max(0, min(sel, max(0, len(shown) - 1)))
                    top = max(0, min(sel - rows // 2, max(0, len(shown) - rows)))
                    live.update(self._menu_render(title, shown, sel, top, rows, flt, filter_mode, hint, len(options)), refresh=True)
                    key = self.keys.read()
                    if key == K.ENTER:
                        if shown:
                            return shown[sel]
                    elif key == K.UP:
                        sel = (sel - 1) % max(1, len(shown))
                    elif key == K.DOWN or key == K.TAB:
                        sel = (sel + 1) % max(1, len(shown))
                    elif key == K.LEFT:
                        sel = max(0, sel - rows)
                    elif key == K.RIGHT:
                        sel = min(len(shown) - 1, sel + rows)
                    elif key == K.ESC:
                        if flt or filter_mode:
                            flt, filter_mode = "", False
                        else:
                            return None
                    elif key == K.BACKSPACE:
                        flt = flt[:-1]
                    elif len(key) == 1:
                        if self.compact and not filter_mode:
                            hit = self._hotkey_hit(shown, top, rows, key)
                            if hit is not None:
                                return hit
                            if key == "/" and filterable:
                                filter_mode = True
                            elif key in ("q", "Q"):
                                return None
                        elif filterable or filter_mode:
                            if self.compact and key == "/" and not flt:
                                continue
                            flt += key
                            sel = 0
                        else:
                            hit = self._hotkey_hit(shown, top, rows, key)
                            if hit is not None:
                                return hit

    @staticmethod
    def _window_keys(window):
        """Explicit hotkeys keep their key, the rest get 1 to 9 in order."""
        keys, n = [], 1
        for opt in window:
            if opt.hotkey:
                keys.append(opt.hotkey)
            elif n <= 9:
                keys.append(str(n))
                n += 1
            else:
                keys.append("")
        return keys

    def _hotkey_hit(self, shown, top, rows, key):
        window = shown[top:top + rows]
        for opt, k in zip(window, self._window_keys(window)):
            if k and k == key:
                return opt
        return None

    # ------------------------------------------------------------ pairing
    def pairing_box(self, user_code, url, minutes=15):
        spaced = "  ".join(user_code)
        code = Text(" " + spaced + " ", style="rs.code", justify="center", no_wrap=True)
        if self.compact:
            self.rule("PAIR THIS DEVICE")
            self.console.print(Align.center(code))
            self.say("Sign in, then open:", "rs.subtle")
            self.console.print(Text(url, style="rs.cyan underline"), soft_wrap=True)
            self.say("Code lasts %d min" % minutes, "rs.dim")
            self.rule()
            return
        body = Group(
            Align.center(Text("Approve this device in your workspace", style="rs.text")),
            Text(""),
            Align.center(code),
            Text(""),
            Align.center(Text(url, style="rs.cyan underline", overflow="fold"), width=self.profile.width - 8),
            Align.center(Text("The code is valid for %d minutes" % minutes, style="rs.dim")),
        )
        self.console.print(Panel(body, title="PAIR THIS DEVICE", title_align="left", box=self.box_heavy,
                                 border_style="rs.sel", padding=(1, 2), width=self.profile.width))

    @contextlib.contextmanager
    def spinner(self, label):
        """A spinner that survives non interactive runs. Yields an update(text) function."""
        if self.plain:
            self.info(label)
            yield lambda text: None
            return
        from rich.spinner import Spinner
        state = {"text": label}
        spin = Spinner(self.g.spinner, style="rs.accent")

        def view():
            spin.text = Text(clip(state["text"], self.profile.width - 3), style="rs.text", no_wrap=True)
            return spin
        with Live(view(), console=self.console, refresh_per_second=12, transient=True) as live:
            def update(text):
                state["text"] = text
                live.update(view())
            yield update

    # ------------------------------------------------------------ scan view
    def scan_view(self, total):
        return ScanView(self, total)

    # ------------------------------------------------------------ summary
    def summary(self, stats):
        items = [
            ("Scanned", stats.get("scanned", 0), "rs.text"),
            ("Synced", stats.get("synced", 0), "rs.cyan"),
            ("Direct Mobile", stats.get("direct_mobile", 0), "rs.cyan"),
            ("Reception Only", stats.get("reception_only", 0), "rs.subtle"),
            ("Burning Ad Spend", stats.get("ad_burn", 0), "rs.warn"),
            ("Rich/No Website", stats.get("rich_no_site", 0), "rs.title"),
            ("Skipped Duplicates", stats.get("duplicates", 0), "rs.text"),
        ]
        extra = []
        if stats.get("dnc_skipped"):
            extra.append(("DNC Skipped", stats["dnc_skipped"], "rs.subtle"))
        items.extend(extra)
        if self.compact:
            w = self.profile.width
            self.rule("RUN SUMMARY")
            for label, value, style in items:
                line = Text(no_wrap=True)
                gap = max(1, w - len(label) - len(str(value)))
                line.append(label, style="rs.subtle")
                line.append(" " * gap)
                line.append(str(value), style=style)
                self.console.print(line)
            self.rule()
            return
        cols = 4 if self.profile.width >= 112 else 3
        grid = Table.grid(expand=True, padding=(0, 1))
        for _ in range(cols):
            grid.add_column(ratio=1)
        tiles = []
        for label, value, style in items:
            tiles.append(Panel(Align.center(Text(str(value), style=style + " ")), title=label, title_align="left",
                               box=self.box, border_style="rs.border", padding=(1, 1)))
        while len(tiles) % cols:
            tiles.append(Text(""))
        for i in range(0, len(tiles), cols):
            grid.add_row(*tiles[i:i + cols])
        self.console.print(Panel(grid, title="RUN SUMMARY", title_align="left", box=self.box_heavy,
                                 border_style="rs.sel", padding=(1, 1), width=self.profile.width))


class ScanView:
    """Live scan output. Desktop is an in place table, compact is a one line ticker."""

    def __init__(self, ui, total):
        self.ui = ui
        self.total = total
        self.rows = []
        self.activity = ""
        self.done = 0
        self._live = None
        self._printed = set()
        self.started = time.time()

    # row is an engine.Row
    def __enter__(self):
        if self.ui.plain:
            return self
        if self.ui.compact:
            self._live = Live(self._compact_status(), console=self.ui.console, refresh_per_second=8, transient=True)
        else:
            self._live = Live(self._table(), console=self.ui.console, refresh_per_second=8, transient=True,
                              vertical_overflow="crop")
        self._live.__enter__()
        return self

    def __exit__(self, *exc):
        if self._live:
            self._refresh()
            self._live.__exit__(*exc)
        if self.ui.compact:
            self.flush_lines(final=True)
        elif self.rows:
            self.ui.console.print(self._table(full=True))
        return False

    def start_row(self, row, activity):
        self.rows.append(row)
        self.activity = activity
        self._refresh()

    def note(self, activity):
        self.activity = activity
        self._refresh()

    def update(self, row=None):
        self.done = sum(1 for r in self.rows if r.final)
        if self.ui.compact:
            self.flush_lines()
        self._refresh()

    # -- compact
    def ticker_line(self, row):
        w = self.ui.profile.width
        score = "--" if row.score is None else str(row.score)
        chan = CHANNEL_SHORT.get(row.channel, "--") if row.channel else "--"
        head = "[%d/%d] " % (row.index, self.total)
        tail = " | %s | %s | %s" % (score, chan, row.sync)
        name = clip(row.name, max(4, w - len(head) - len(tail)), self.ui.g.ellipsis)
        line = Text(no_wrap=True)
        line.append(head, style="rs.dim")
        line.append(name, style="rs.text")
        line.append(" | ", style="rs.border")
        line.append(score, style=_score_style(row.score))
        line.append(" | ", style="rs.border")
        line.append(chan, style="rs.cyan")
        line.append(" | ", style="rs.border")
        line.append(row.sync, style=SYNC_STYLE.get(row.sync, "rs.text"))
        return line

    def flush_lines(self, final=False):
        for row in self.rows:
            if row.index in self._printed:
                continue
            if row.final or final:
                self._printed.add(row.index)
                self.ui.console.print(self.ticker_line(row))

    def _compact_status(self):
        w = self.ui.profile.width
        text = "%s %d/%d %s" % (self.ui.g.dot, self.done, self.total, self.activity)
        return Text(clip(text, w), style="rs.accent", no_wrap=True)

    # -- desktop
    def _table(self, full=False):
        w = self.ui.profile.width
        table = Table(box=self.ui.box_light, border_style="rs.border", header_style="rs.title", width=w,
                      pad_edge=False, expand=True)
        table.add_column("#", justify="right", width=3, no_wrap=True)
        table.add_column("Business", ratio=1, min_width=14, no_wrap=True, overflow="ellipsis")
        table.add_column("Score", justify="right", width=5, no_wrap=True)
        table.add_column("Channel", width=7, no_wrap=True)
        if self.ui.profile.wide_table:
            table.add_column("Sniper Tag", width=15, no_wrap=True)
        table.add_column("Sync", width=7, no_wrap=True)
        lines = self.ui.console.size.height if self.ui.console.size else 24
        visible = self.rows if full else self.rows[-max(5, lines - 14):]
        for row in visible:
            score = "--" if row.score is None else str(row.score)
            chan = CHANNEL_SHORT.get(row.channel, "--") if row.channel else "--"
            cells = [str(row.index), Text(row.name, style="rs.text"), Text(score, style=_score_style(row.score)),
                     Text(chan, style="rs.cyan")]
            if self.ui.profile.wide_table:
                cells.append(Text(row.tag or "-", style=TAG_STYLE.get(row.tag, "rs.dim")))
            cells.append(Text(row.sync, style=SYNC_STYLE.get(row.sync, "rs.text")))
            table.add_row(*cells)
        if full:
            return table
        bar_w = max(10, min(40, w - 30))
        filled = int(bar_w * (self.done / self.total)) if self.total else 0
        full = "\u2588" if self.ui.g.unicode_ok else "#"
        empty = "\u2591" if self.ui.g.unicode_ok else "."
        bar = Text()
        bar.append(full * filled, style="rs.sel")
        bar.append(empty * (bar_w - filled), style="rs.border")
        bar.append("  %d/%d  " % (self.done, self.total), style="rs.text")
        bar.append(clip(self.activity, max(8, w - bar_w - 14)), style="rs.dim")
        return Group(table, bar)

    def _refresh(self):
        if not self._live:
            return
        self._live.update(self._compact_status() if self.ui.compact else self._table())


def _score_style(score):
    if score is None:
        return "rs.dim"
    if score >= 66:
        return "rs.title"
    if score >= 33:
        return "rs.warn"
    return "rs.cyan"
