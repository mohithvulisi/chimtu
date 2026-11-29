# Chimtu

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-33%2B-47848F.svg)](https://www.electronjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)
[![UiPath Maestro Flow](https://img.shields.io/badge/UiPath-Maestro%20Flow-FA4616.svg)](ChimtuCloudBrain/)

**Chimtu** is a lightweight, always-on-top pixel-art gym buddy desktop companion built with Electron. He wanders freely across your screen, climbs onto open windows and browser tab bars to sit and chill, runs distraction-free Pomodoro and Deep Work timers, tracks your daily focus streaks and quick notes locally, and optionally syncs activity to **UiPath Data Fabric** through the included **UiPath Maestro Flow** solution.

---

## About

Chimtu is designed to be **compact, local-first, and practical**:

- **Zero clutter:** A compact `148×168` transparent overlay window with a crisp **3× integer-scaled (`32×36` → `96×108px`)** pixel-art sprite so every pixel stays razor-sharp.
- **Alive on your desktop:** Chimtu strolls across your screen, climbs onto non-minimized desktop windows/tabs, sits on top of title bars, pumps dumbbell curls, takes water sips, stretches, flexes, and sleeps.
- **Respectful during deep work:** Autonomous wandering pauses automatically when you start a Focus timer, turn on Do Not Disturb, put Chimtu to sleep, drag him, or type a note.
- **Works 100% offline:** Focus stats, streaks, preferences, and quick notes are stored locally on your machine. UiPath Cloud Brain sync is completely optional.

---

## Features & Animations

### Desktop Pet & Animations
| Animation / State | Trigger |
| --- | --- |
| **Idle & Blinking** | Default standing state with subtle breathing and eye blinks. |
| **Walking (`walking`)** | Strolling horizontally across the desktop or along the bottom edge (flips left/right automatically). |
| **Climbing (`climbing`)** | Scaling up or down onto open windows and browser tab bars. |
| **Sitting (`sitting`)** | Perching on top of a window's title/tab bar with gentle leg swings. |
| **Dumbbell Curls (`working-out`)** | Equips a pixel dumbbell for bicep curls (after strolls or via **Actions & Breaks**). |
| **Double-Bicep Flex (`flexing`)** | Chest puff + double-bicep flex with twinkling pixel sparkles (on wake or **Actions & Breaks**). |
| **Water Bottle Sip (`hydrating`)** | Lifts a pixel water bottle during hydration reminders or **Actions & Breaks**. |
| **Overhead Stretch (`stretching`)** | Overhead shoulder stretch during 45-minute stretch cues or **Actions & Breaks**. |
| **Celebration (`cheering`)** | Victory hops, big grin, and pixel sparkles when a focus or break timer finishes. |
| **Sleeping (`sleeping`)** | Gentle sway, closed eyes, and floating pixel `Z`s. |
| **Picked Up (`picked-up`)** | Animated dangling arms and legs while dragging Chimtu across your screen. |

### Productivity & Companion Features
- **One-Click Timers:** Start a **25 min Focus**, **50 min Deep Work**, or **5 min Break** from the right-click menu, system tray, or Stats & Ideas dashboard.
- **Double-Click Shortcut:** Double-click Chimtu anytime to start a 25-min focus timer, or pause/resume an active timer.
- **Live Progress Badge & Chime:** Compact countdown badge (`FOCUS`, `BREAK`, `PAUSED`) with a progress bar, hover countdown bubble, and optional gentle Web Audio completion chime.
- **Stats & Ideas Dashboard:** Dedicated companion window showing:
  - Today's completed focus sessions, focused minutes, daily streak, and configurable daily goal.
  - Saved quick notes/ideas with timestamps, `Synced` / `Local` badges, **Copy**, **Delete**, and **Retry UiPath Sync**.
  - Persistent preferences for daily goal, completion chime, stretch/hydration cues, pep-talks, autonomous wandering/climbing, and Do Not Disturb.
- **System Tray Icon:** Quick access to timers, DND, Stats & Ideas, show/hide Chimtu, and Quit even when Chimtu is behind fullscreen windows.

---

## Requirements

- **Node.js** 20 or later
- **npm**
- A desktop session capable of running Electron (X11 on Linux uses `wmctrl` and `xprop` when available for climbing onto open windows/tabs; falls back cleanly to screen-edge wandering everywhere else)
- **UiPath** *(optional — required only if you want cloud activity logging)*

---

## Install & Run

```bash
git clone https://github.com/mohithvulisi/chimtu.git
cd chimtu
npm install
npm start
```

### Development Checks & Tests

```bash
npm run check   # Syntax-checks main.js, preload.js, renderer.js, dashboard.js, and lib/chimtu-core.js
npm test        # Runs Node built-in unit tests (node --test)
```

---

## Controls & Usage

- **Drag:** Left-click and drag Chimtu anywhere on screen (his position is remembered across restarts).
- **Double-click:** Start a 25-minute focus timer, or pause/resume the current timer.
- **Hover:** Preview remaining timer countdown in a speech bubble.
- **Escape:** Close an open quick-note form.
- **Right-click Chimtu** (or click the **System Tray** icon):

| Action | What it does |
| --- | --- |
| **Start 25 min focus / 50 min deep work / 5 min break** | Starts a focus or break countdown immediately. |
| **Pause / Resume / Cancel timer** | Controls an active timer without losing progress. |
| **Climb to another tab/window** | Sends Chimtu walking and climbing onto another visible desktop window or tab bar. |
| **Actions & Breaks** | Trigger dumbbell curls, double-bicep flex, overhead stretch, or water bottle sip on demand. |
| **Let Chimtu wander** | Enables or disables autonomous screen wandering and window climbing. |
| **Pitch an idea...** | Opens a quick inline form to save a note/idea locally (and sync to UiPath if configured). |
| **Stats & Ideas...** | Opens the dashboard window for daily focus stats, saved notes, and preferences. |
| **Do Not Disturb** | Silences stretch, hydration, and pep-talk bubbles. |
| **Wake Chimtu / Make him sleep** | Toggles Chimtu's sleep state. |
| **Hide / Show Chimtu** | Toggles pet window visibility from the tray. |
| **Quit** | Closes Chimtu cleanly. |

---

## Local Data & Persistence

All local state is stored inside Electron's `app.getPath('userData')` directory:

| File | Contents |
| --- | --- |
| `chimtu-position.json` | Last dragged window `(x, y)` coordinates (validated against active displays). |
| `chimtu-stats.json` | Daily completed focus sessions and minutes (used for streaks and today's goal). |
| `chimtu-ideas.json` | Saved notes/ideas with timestamps and cloud sync status. |
| `chimtu-settings.json` | Saved preferences (daily goal, sound, wellness cues, pep-talks, roaming, DND). |

---

## UiPath Cloud Brain (`ChimtuCloudBrain/`)

The repository includes the `ChimtuCloudBrain` UiPath solution (`ChimtuCloudBrain.uipx`). Its `ChimtuWebhook` Maestro Flow accepts HTTPS webhook events and writes records to the tenant-level `ChimtuActivity` Data Fabric entity.

### Events & Data Fabric Schema

Chimtu emits two event types:
- `idea-pitched` — logs `IdeaText`
- `focus-complete` — logs `FocusMinutes` (`25` or `50`)

`ChimtuActivity` Data Fabric entity fields:

| Field | Type / Purpose |
| --- | --- |
| `EventType` | `idea-pitched` or `focus-complete` |
| `OccurredAt` | ISO-8601 timestamp emitted by Chimtu |
| `FocusMinutes` | Completed focus duration (`25` or `50`, `0` for ideas) |
| `IdeaText` | Text submitted through **Pitch an idea...** |
| `Source` | `Chimtu Desktop Pet` |

### Configure Cloud Sync

1. Deploy `ChimtuCloudBrain` in UiPath and configure an **HTTP Webhook** Integration Service connection with header authentication:
   - Header name: `x-chimtu-key`
   - Header value: a private, randomly generated secret
2. Export both environment variables in the terminal before starting Chimtu:

```bash
export UIPATH_FLOW_WEBHOOK_URL='https://your-uipath-webhook-url'
export UIPATH_FLOW_API_KEY='your-private-webhook-secret'
npm start
```

3. Validate the Flow locally with the UiPath CLI:

```bash
uip maestro flow validate ChimtuCloudBrain/ChimtuWebhook/ChimtuWebhook.flow --output json
```

---

## Security & Architecture

- **Renderer isolation:** `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on both pet and dashboard windows.
- **Strict Content Security Policy:** Inline scripts are disallowed (`script-src 'self'`), navigation is blocked (`will-navigate`), and popups are denied (`setWindowOpenHandler`).
- **HTTPS-only relay:** `UIPATH_FLOW_WEBHOOK_URL` is validated to require `https:` with an 8-second timeout.
- **Single-instance lock:** Prevents duplicate overlapping pet windows.

---

## Project Layout

| Path | Purpose |
| --- | --- |
| `main.js` | Electron main process, tray, menus, timers, wandering/climbing loop, and UiPath relay. |
| `lib/chimtu-core.js` | Pure helpers for stats, streaks, settings, local notes, window parsing, and perch math. |
| `preload.js` | Minimal safe IPC API exposed via `contextBridge`. |
| `index.html` / `renderer.js` | Floating `3×` pixel-art companion UI, animations, drag handling, and audio chime. |
| `dashboard.html` / `dashboard.js` | Companion window for daily focus stats, saved notes, and preferences. |
| `test/chimtu.test.js` | Unit tests for core helpers and `ChimtuWebhook` payload parsing. |
| `ChimtuCloudBrain/` | UiPath `.uipx` solution and `ChimtuWebhook` Maestro Flow. |
| `CONTRIBUTING.md` | Contribution and PR guidelines. |
| `LICENSE` | MIT License. |

---

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| **Chimtu doesn't climb onto windows on Linux** | Ensure `wmctrl` and `xprop` are installed and you are on an X11 session (`Let Chimtu wander` enabled). On Wayland/macOS/Windows, Chimtu still wanders across the screen floor. |
| **Notes say `Local` instead of `Synced`** | Confirm `UIPATH_FLOW_WEBHOOK_URL` and `UIPATH_FLOW_API_KEY` are exported before running `npm start`, then click **Retry UiPath Sync** in **Stats & Ideas**. |
| **Cloud request fails** | Verify the UiPath HTTP Webhook connection is active, uses header `x-chimtu-key` matching `UIPATH_FLOW_API_KEY`, and uses `https://`. |

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and pull-request guidance.

## License

This project is licensed under the [MIT License](LICENSE) — Copyright (c) 2026 mohithvulisi.
