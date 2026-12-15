"""Zero-dependency Tkinter dark launcher for RentaSweep by RENTAGONE."""

import os
import shutil
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import messagebox, scrolledtext

APP_DIR = os.path.dirname(os.path.abspath(__file__))
BG = "#0b1020"
CARD = "#141b30"
TEXT = "#eaf0ff"
MUTED = "#8ea0c0"
ACCENT = "#7dd3fc"


def run_command(arguments):
    try:
        proc = subprocess.run(
            [sys.executable, os.path.join(APP_DIR, "main.py")] + arguments,
            cwd=APP_DIR,
            capture_output=True,
            text=True,
            timeout=120,
        )
        return (proc.stdout or "") + (proc.stderr or "")
    except (OSError, subprocess.SubprocessError) as err:
        return "Command failed: " + str(err)


class Launcher:
    def __init__(self, root):
        self.root = root
        root.title("RentaSweep by RENTAGONE")
        root.configure(bg=BG)
        root.geometry("620x520")
        root.minsize(520, 440)
        tk.Label(root, text="RentaSweep", bg=BG, fg=TEXT, font=("Segoe UI", 24, "bold")).pack(anchor="w", padx=24, pady=(22, 0))
        tk.Label(root, text="by RENTAGONE  |  v7.1.2", bg=BG, fg=ACCENT, font=("Segoe UI", 10)).pack(anchor="w", padx=24, pady=(0, 14))
        card = tk.Frame(root, bg=CARD, padx=14, pady=14)
        card.pack(fill="both", expand=True, padx=24, pady=(0, 18))
        buttons = tk.Frame(card, bg=CARD)
        buttons.pack(fill="x")
        for label, argument in (
            ("Launch CLI", "cli"),
            ("Setup Doctor", ["--doctor"]),
            ("Cron Auto", ["--cron-auto"]),
            ("Blind Teasers", ["--teasers"]),
            ("Open Exports", None),
        ):
            tk.Button(
                buttons, text=label, command=lambda a=argument: self.run(a),
                bg="#1f2a44", fg=TEXT, activebackground=ACCENT, activeforeground=BG,
                relief="flat", padx=12, pady=8, font=("Segoe UI", 10, "bold"),
            ).pack(side="left", padx=(0, 8))
        self.output = scrolledtext.ScrolledText(
            card, bg="#090e1b", fg=TEXT, insertbackground=TEXT,
            relief="flat", font=("Consolas", 9), wrap="word",
        )
        self.output.pack(fill="both", expand=True, pady=(14, 0))
        self.output.insert("end", "Ready. Launch the CLI for the full 46-column terminal experience.\n")

    def write(self, text):
        self.output.delete("1.0", "end")
        self.output.insert("end", text)
        self.output.see("end")

    def run(self, arguments):
        if arguments == "cli":
            self.launch_cli()
            return
        if arguments is None:
            target = os.path.join(os.path.expanduser("~"), "Downloads", "RENTAGONE_Exports")
            os.makedirs(target, exist_ok=True)
            try:
                if sys.platform.startswith("win"):
                    os.startfile(target)
                elif sys.platform == "darwin":
                    subprocess.Popen(["open", target])
                else:
                    subprocess.Popen(["xdg-open", target])
            except OSError:
                messagebox.showinfo("Exports", target)
            return
        self.write("Running...\n")
        threading.Thread(target=lambda: self.write(run_command(arguments)), daemon=True).start()

    def launch_cli(self):
        target = os.path.join(APP_DIR, "main.py")
        try:
            if sys.platform.startswith("win"):
                subprocess.Popen([sys.executable, target], cwd=APP_DIR, creationflags=0x00000010)
            elif sys.platform == "darwin":
                subprocess.Popen(["open", "-a", "Terminal", sys.executable, target], cwd=APP_DIR)
            else:
                terminal = next((item for item in ("x-terminal-emulator", "gnome-terminal", "xfce4-terminal", "konsole", "xterm") if shutil.which(item)), "")
                if not terminal:
                    self.write("No terminal launcher found. Run: python3 main.py\n")
                    return
                subprocess.Popen([terminal, "-e", sys.executable, target], cwd=APP_DIR)
        except (OSError, subprocess.SubprocessError) as err:
            self.write("Could not open the terminal: " + str(err))


def main():
    root = tk.Tk()
    Launcher(root)
    root.mainloop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
