# ClipFloat 2.0

Precision prompt launcher and floating HUD for Android developers. Kotlin, minSdk 26, targetSdk 34.
No ads, no analytics, no INTERNET permission. Everything is stored in the app's private `clips.json`.

## The three overlay states

One overlay window, three modes, 180ms cubic-bezier transition. **TURN** cycles Pill, HUD, Vault. **X** returns to the pill.

| State | What it is |
| --- | --- |
| 1. Edge Ghost Pill | 44dp pill showing `1/N`. Drag it and it snaps to the left or right screen edge. It fades to your idle opacity (35% to 100%). Tap sends the current part and advances. Double tap or long press opens the HUD. While AUTO-FIRE runs, a tap stops it. |
| 2. Slim Top HUD | 64dp bar docked at the top, so about 90% of the app below stays visible and usable. `< 1/N >` stepper, segmented chunk progress bar, `INJECT` (or `COPY`), `AUTO`, `TURN`, `X`. Long press the primary button to toggle AUTO-SEND. Long press `AUTO` to cycle 1.5s, 3s, 5s. |
| 3. Vault Sheet | 55% of the screen. Search, pinned clips, chunk presets and slider, WRAP, AUTO-SEND, burst delay, numbered chunk strip, `+ FILE`, `+ CLIPBOARD`, `COPY ALL`, and an Append Instruction field. |

## Token-aware chunker

* Presets: `1.5k tok (6KB)`, `2.5k tok (10KB)`, `4k tok (16KB)`, `8k tok (32KB)`, `12k tok (48KB)`, plus a custom slider from 2KB to 64KB.
* Every clip shows its exact character count and an estimated token count (`chars / 4`).
* Lines are never split. Fenced code blocks are never split (unless one block alone is bigger than the chunk size, then it is cut between lines). Cuts prefer a markdown heading, then a blank line or the end of a code block, then any line boundary.
* A single line longer than the chunk size stays whole in its own chunk.
* The size limit counts the content only (UTF-8 bytes). The WRAP header is added on top.
* **WRAP** (on by default when a clip has more than one part): parts 1 to N-1 start with `[PART X/N - HOLD EXECUTION UNTIL PART N/N]`, the last part starts with `[PART N/N - ALL PARTS DELIVERED. EXECUTE NOW]`.
* **Append Instruction** text is added to the end of the last part.
* The numbered chunk strip: tap a number to select and send that part now, long press to select it without sending.

## Accessibility Auto-Injector (optional)

Enable **ClipFloat Auto-Inject** in the ClipFloat main screen (it opens Accessibility settings). The main screen shows a status badge next to the overlay permission.

* With it on, `INJECT` finds the focused input (or the lowest visible editable field), replaces its text with the current part using `ACTION_SET_TEXT`, gives a 15ms haptic tick and advances. With AUTO-SEND on it then taps a visible Send or Submit button.
* **AUTO-FIRE** (the `AUTO` button) sends part after part with a 1.5s, 3s or 5s delay, an amber live countdown and a `STOP` button. It always auto-sends, and it needs the accessibility service.
* With it off, everything still works through the clipboard: each tap copies the current part, you paste it yourself.
* On Android 13 and newer, an APK installed outside the Play Store may show the accessibility switch as greyed out. Open Settings, Apps, ClipFloat, the three dot menu, and choose Allow restricted settings. Then enable the service.
* The service never reads or stores screen content and there is no internet permission.
* INJECT replaces the whole text of the field, it does not append.

## Getting content in

* **Share sheet**: share text or files (`.md .txt .py .js .ts .json`) from Xed-Editor, Termux or Chrome and pick ClipFloat.
* **Highlight text** in any app and tap **Save to ClipFloat**.
* **+ FILE** (system file picker, no storage permission), **+ CLIPBOARD**, or the Import File and Clipboard buttons on the main screen.

## Daily vault features

Pin to top, keyword search (title and content), and a 5 second amber **UNDO** bar after every delete.

## Build and download the APKs

1. Create an empty repository on GitHub, for example `ClipFloat`.
2. In this folder run:

```
git init
git add .
git commit -m "ClipFloat 2.0"
git branch -M main
git remote add origin https://github.com/YOUR_USER/ClipFloat.git
git push -u origin main
```

3. Open the **Actions** tab, then the latest **Build APK** run. When it is green, download **ClipFloat-debug.apk** and **ClipFloat-release.apk** from Artifacts (each is a zip holding the APK).
4. Install on your phone (allow installing unknown apps).

The release APK is not minified and is signed with the debug key, so it installs directly. Sign it with your own key before publishing it anywhere.
`gradle-wrapper.jar` is a binary, so it is not in this zip. The first CI step generates it with Gradle 8.7, so no manual Gradle fix is needed.

## First run on the phone

1. Open ClipFloat and tap **GRANT OVERLAY PERMISSION**, then allow display over other apps.
2. Allow notifications when asked (Android 13 and newer). The notification is silent and only keeps the service alive.
3. Optional: enable the accessibility auto-injector.
4. Tap **START FLOATING OVERLAY**.

## Good to know

* While you type in the Vault search or Append field, the overlay becomes focusable so the keyboard can appear. It releases focus when you tap Done, tap outside the field inside the sheet, or after 15 seconds without typing. The app below regains focus then.
* Each clip is limited to 1 MB. Android sends clipboard text through a shared 1 MB buffer as UTF-16, so on some phones a very large clip may refuse to copy as a whole. Sending it in parts avoids that.
* Since Android 10 only the focused app can read the clipboard, so `+ CLIPBOARD` in the overlay flashes a transparent screen for a moment. Some phones (Xiaomi and similar) need "Display pop-up windows while running in the background" enabled for ClipFloat.
* If the overlay disappears on an aggressive battery saver, set ClipFloat to "No restrictions" in battery settings.
