"""Raw key input for menus. POSIX uses termios, Windows uses msvcrt, both stdlib."""

import contextlib
import os
import sys

UP, DOWN, LEFT, RIGHT = "UP", "DOWN", "LEFT", "RIGHT"
ENTER, ESC, BACKSPACE, TAB = "ENTER", "ESC", "BACKSPACE", "TAB"

_CSI = {"A": UP, "B": DOWN, "C": RIGHT, "D": LEFT}


def interactive():
    return bool(sys.stdin and sys.stdout and sys.stdin.isatty() and sys.stdout.isatty())


def decode(data):
    """Turn raw bytes from the terminal into a key name or a single character."""
    if not data:
        return ""
    if data[:1] == b"\x1b":
        if len(data) == 1:
            return ESC
        tail = data[-1:].decode("ascii", "ignore")
        if data[1:2] in (b"[", b"O") and tail in _CSI:
            return _CSI[tail]
        return ESC
    if data in (b"\r", b"\n", b"\r\n"):
        return ENTER
    if data in (b"\x7f", b"\x08"):
        return BACKSPACE
    if data == b"\t":
        return TAB
    if data == b"\x03":
        raise KeyboardInterrupt
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return ""
    return text[0] if text and text[0].isprintable() else ""


class TTYKeys:
    def __init__(self):
        self._win = os.name == "nt"

    @contextlib.contextmanager
    def session(self):
        if self._win:
            yield
            return
        import termios
        import tty
        fd = sys.stdin.fileno()
        old = termios.tcgetattr(fd)
        try:
            tty.setcbreak(fd)
            yield
        finally:
            termios.tcsetattr(fd, termios.TCSADRAIN, old)

    def read(self):
        if self._win:
            import msvcrt
            ch = msvcrt.getwch()
            if ch in ("\x00", "\xe0"):
                return {"H": UP, "P": DOWN, "K": LEFT, "M": RIGHT}.get(msvcrt.getwch(), "")
            if ch == "\x03":
                raise KeyboardInterrupt
            if ch == "\r":
                return ENTER
            if ch == "\x08":
                return BACKSPACE
            if ch == "\x1b":
                return ESC
            return ch if ch.isprintable() else ""
        return decode(os.read(sys.stdin.fileno(), 32))


class ScriptedKeys:
    """Feeds a fixed list of keys. Used by tests and by non interactive demos."""

    def __init__(self, keys):
        self._keys = list(keys)

    @contextlib.contextmanager
    def session(self):
        yield

    def read(self):
        if not self._keys:
            return ENTER
        return self._keys.pop(0)
