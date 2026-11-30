# Chimtu

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-33%2B-47848F.svg)](https://www.electronjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)
[![UiPath Maestro Flow](https://img.shields.io/badge/UiPath-Maestro%20Flow-FA4616.svg)](ChimtuCloudBrain/)

**Chimtu** is a lightweight, always-on-top 3D voxel gym buddy desktop companion built with Electron. He wanders freely across your screen, climbs onto open windows and browser tab bars to sit and chill, runs distraction-free Pomodoro and Deep Work timers, includes a zero-cost local productivity agent (`Ctrl+Shift+A`), tracks your daily focus streaks and quick notes locally, and optionally syncs activity to **UiPath Data Fabric** through the included **UiPath Maestro Flow** solution.

---

## About

Chimtu is designed to be **compact, local-first, and practical**:

- **Zero clutter:** A micro `80×92` transparent overlay window rendering an articulated **3D voxel Chimtu** via Three.js/WebGL with 4-side visibility (front chest/face, left & right walking profiles, and detailed racerback + headband knot when climbing).
- **Zero-cost desktop agent:** Press `Ctrl+Shift+A` (or right-click → **Ask Chimtu Agent...**) to chat with Chimtu locally at $0 cost—start focus timers, add/complete/snooze tasks, save notes, check daily streaks, or trigger pet actions, with optional local Ollama or UiPath Cloud Brain (`ChimtuAgent`) integration.
- **Alive on your desktop:** Chimtu obeys gravity on your screen floor, strolls around, long-jumps up to catch high window borders, climbs non-fullscreen window edges or fullscreen corners, hops on arrival, waits 5 seconds before leaping off with a ground-cracking thud, and cycles through curls, push-ups, shadowboxing, water sips, stretches, and sleep.
- **Respectful during deep work:** Autonomous wandering pauses automatically when you start a Focus timer, put Chimtu to sleep, drag him, or type a note.
- **Works 100% offline:** Focus stats, streaks, tasks/deadlines, preferences, and quick notes are stored locally on your machine. UiPath Cloud Brain sync is completely optional.

---

## Features & Animations

### Desktop Pet & Animations
| Animation / State | Trigger |
| --- | --- |
| **Idle & Blinking** | Default standing state with subtle breathing and eye blinks. |
| **Walking (`walking`)** | Strolling horizontally along the screen floor or top window edge (flips left/right automatically). |
| **Long Jump (`long-jump` / `jumping`)** | Parabolic leap from the floor to catch the bottom corner of elevated windows, plus an arrival hop after climbing. |
| **Climbing (`climbing`)** | Scaling straight up or down window edges (or screen corners on fullscreen windows). |
| **Sitting & Corner Cling (`sitting` / `corner-cling`)** | Perching on a window titlebar or clinging to a fullscreen corner for 5 seconds before jumping off. |
| **Gravity Drop & Ground Thud (`dropping` / `thud`)** | Falling with gravity when dropped or leaping off a window, landing with pixel ground cracks and squash impact. |
| **Locked-In Focus (`focused`)** | Steady focus aura and determined brow while a focus timer is actively running. |
| **Dumbbell Curls (`working-out`)** | Equips a pixel dumbbell for bicep curls (after strolls or via **Actions & Breaks**). |
| **Double-Bicep Flex (`flexing`)** | Chest puff + double-bicep flex with twinkling pixel sparkles (on wake, poke, or **Actions & Breaks**). |
| **Push-ups (`pushups`)** | Drops down to pump quick floor push-ups (after strolls or via **Actions & Breaks**). |
| **Shadowbox (`shadowbox`)** | Crisp alternating jab-cross combo (on poke, after strolls, or via **Actions & Breaks**). |
| **Water Bottle Sip (`hydrating`)** | Lifts a pixel water bottle during hydration reminders or **Actions & Breaks**. |
| **Overhead Stretch (`stretching`)** | Overhead shoulder stretch during 45-minute stretch cues or **Actions & Breaks**. |
| **Celebration (`cheering`)** | Victory hops, big grin, and pixel sparkles when a focus or break timer finishes. |
| **Sleeping (`sleeping`)** | Gentle sway, closed eyes, and floating pixel `Z`s. |
| **Picked Up (`picked-up`)** | Animated dangling arms and legs while dragging Chimtu across your screen. |

### Productivity & Companion Features
- **One-Click & Custom Timers:** Start a **25 min Focus**, **50 min Deep Work**, **5 min Break**, or custom `1–180` minute timer with an optional task label and optional **auto-start 5m break** after focus completion.
- **Double-Click & Poke Shortcuts:** Single-click Chimtu for a playful poke reaction; double-click anytime to start a 25-min focus timer, or pause/resume an active timer.
- **Live Progress Badge, Tray Tooltip & Chime:** Compact countdown badge (`FOCUS`, `BREAK`, `PAUSED`) with task label, progress bar, live tray tooltip countdown, hover countdown bubble, and optional Web Audio chime.
- **Stats & Ideas Dashboard:** Dedicated companion window showing:
  - Today's completed focus sessions, focused minutes, daily streak, configurable daily goal, **7-day focus bar chart**, and **Gym Rank** progression (`Warmup` → `Gym Legend`, unlocking gold headband & championship belt flair).
  - Inline quick-add note capture, live search filter, saved notes with `Synced` / `Local` badges, **Copy**, **Delete**, and **Retry UiPath Sync**.
  - Persistent preferences for daily goal, completion chime, stretch/hydration cues, pep-talks, autonomous wandering/climbing, auto-start break, and Do Not Disturb.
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
npm run check   # Syntax-checks main.js, preload.js, renderer.js, dashboard.js, and lib/*.js/mjs
npm test        # Runs Node built-in unit tests (node --test)
```

---

## Controls & Usage

- **Summon Shortcut:** Press `Ctrl+Shift+C` (`Cmd+Shift+C` on macOS) anytime to summon Chimtu to the front (and wake/unhide him).
- **Agent Console Shortcut:** Press `Ctrl+Shift+A` (`Cmd+Shift+A` on macOS) anytime to open Chimtu's Agent Console & Dashboard.
- **Drag:** Left-click and drag Chimtu anywhere on screen and drop him to watch gravity pull him down with a thud (his grounded position is remembered across restarts).
- **Click / Double-click:** Single-click to poke Chimtu; double-click to start a 25-minute focus timer, or pause/resume the current timer.
- **Hover:** Preview remaining timer countdown in a speech bubble.
- **Escape:** Close an open quick-note form.
- **Right-click Chimtu** (or click the **System Tray** icon):

| Action | What it does |
| --- | --- |
| **Ask Chimtu Agent...** | Opens the zero-cost local Agent Console (or optional Ollama / UiPath Cloud Brain). |
| **Start 25 min focus / 50 min deep work / 5 min break** | Starts a focus or break countdown immediately. |
| **Pause / Resume / Cancel timer** | Controls an active timer without losing progress. |
| **Climb to another tab/window** | Sends Chimtu walking and climbing onto another visible desktop window or tab bar. |
| **Actions & Breaks** | Trigger dumbbell curls, double-bicep flex, push-ups, shadowbox combo, overhead stretch, or water bottle sip on demand. |
| **Let Chimtu wander** | Enables or disables autonomous screen wandering and window climbing. |
| **Pitch an idea...** | Opens a quick inline form to save a note/idea locally (and sync to UiPath if configured). |
| **Agent Console & Stats...** | Opens the Agent Console & Dashboard window for chat, daily focus stats, tasks, saved notes, and preferences. |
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
| `chimtu-settings.json` | Saved preferences (daily goal, sound, wellness cues, pep-talks, roaming, auto-break, task reminders, DND, agent brain). |
| `chimtu-tasks.json` | Local tasks, pinned task ID, and deadline timestamps for countdown reminders. |
| `chimtu-agent-history.json` | Recent Agent Console conversation turns and executed actions. |

---

## Tasks & Countdown Reminders

Chimtu includes a local **Tasks & Reminders** tracker right inside **Agent Console & Stats...**:

- Add tasks with optional due timers (type any number of minutes or pick an exact clock time).
- Pin/watch a task to display its live remaining time on Chimtu's overlay badge and system tray tooltip.
- Chimtu sends gentle reminders at `60m`, `15m`, `5m`, `1m`, and overdue intervals, and lets you start a **25m Focus** session directly from any task or mark it **Done**.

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
| `lib/chimtu-core.js` | Pure helpers for stats, streaks, settings, local notes, local tasks/deadlines, window parsing, and perch math. |
| `lib/chimtu-agent.js` | Zero-cost local tool-calling agent, proactive check-ins, and optional local Ollama / UiPath bridge. |
| `preload.js` | Minimal safe IPC API exposed via `contextBridge`. |
| `index.html` / `renderer.js` | Floating transparent `80×92` WebGL companion UI, drag handling, task pill, and audio chime. |
| `lib/chimtu-3d.mjs` | Articulated Three.js 3D voxel Chimtu rig, 4-side rotation, animations, and 3D ground shockwave rings. |
| `dashboard.html` / `dashboard.js` | Agent Console & companion dashboard for chat, daily focus stats, tasks, saved notes, and preferences. |
| `test/chimtu.test.js` | Unit tests for core helpers, local agent, and `ChimtuWebhook` payload parsing. |
| `ChimtuCloudBrain/` | UiPath `.uipx` solution with `ChimtuWebhook` and `ChimtuAgent` Maestro Flows. |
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
