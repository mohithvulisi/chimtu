# Chimtu

Chimtu is a lightweight, always-on-top Electron desktop pet: a muscular
pixel-art gym buddy in a black vest and jeans. He keeps focus sessions simple,
tracks daily focus streaks, saves quick notes/ideas, and optionally logs
activity to UiPath.

## Features

- Crisp 3× integer-scaled pixel-art desktop companion (`148×168`) with 1-px outlines, 3-tone shading, and expressive animations: idle/blinking, walking, climbing, sitting, dumbbell curls, bicep flex, water bottle sip, overhead stretch, sleeping, and celebratory sparkles.
- **Autonomous screen wandering & tab/window climbing:** Chimtu can stroll across your desktop, climb onto open windows/browser tabs, and sit on top of their title/tab bars (pauses automatically during Focus sessions, Sleep, or Do Not Disturb).
- **One-click focus & break timers:** 25 min Focus, 50 min Deep Work, 5 min Break, plus Pause/Resume/Cancel and double-click quick toggle.
- **Live progress badge & gentle chime:** Progress bar inside the badge, hover countdown, and optional Web Audio completion chime.
- **Stats & Ideas dashboard:** Daily focus sessions, focused minutes, streak counter, configurable daily goal, and saved notes inbox with Copy, Delete, and Retry UiPath Sync.
- **Do Not Disturb (DND) & preferences:** Silence wellness reminders and pep-talks during calls or deep work.
- **System tray icon:** Show/hide Chimtu, control timers, toggle DND, or open Stats & Ideas even when Chimtu is behind fullscreen windows.
- **Optional UiPath cloud sync:** Secure HTTPS webhook integration logging focus completions and ideas to UiPath Data Fabric via the included Maestro Flow solution.

## Requirements

- Node.js 20 or later.
- npm.
- A desktop session that can run Electron.

UiPath is optional for all desktop-pet, timer, stats, and local note features.

## Install and run

```bash
git clone https://github.com/mohithvulisi/chimtu.git
cd chimtu
npm install
npm start
```

### Development checks

```bash
npm run check
npm test
```

## Using Chimtu

- **Drag** Chimtu anywhere on screen (his position is remembered on relaunch).
- **Double-click** Chimtu to start a 25-minute focus timer, or pause/resume an active timer.
- **Right-click** Chimtu (or use the system tray icon) for all actions:

| Action | What it does |
| --- | --- |
| Start 25 min focus / 50 min deep work / 5 min break | Starts a focus or break countdown immediately. |
| Pause / Resume / Cancel timer | Controls an active timer without losing your place. |
| Climb to another tab/window | Sends Chimtu walking/climbing onto another visible desktop window or tab bar. |
| Actions & Breaks | Trigger dumbbell curls, bicep flex, overhead stretch, or water bottle sip on demand. |
| Let Chimtu wander | Enables or disables autonomous wandering and climbing. |
| Pitch an idea... | Opens a quick form to save a note/idea locally (and sync to UiPath if configured). |
| Stats & Ideas... | Opens the dashboard for today's focus stats, saved notes, and preferences. |
| Do Not Disturb | Silences stretch, hydration, and pep-talk bubbles. |
| Wake Chimtu / Make him sleep | Toggles Chimtu's sleep state. |
| Hide / Show Chimtu | Toggles pet window visibility from the tray. |
| Quit | Closes Chimtu. |

## UiPath cloud brain

The repository includes the `ChimtuCloudBrain` UiPath solution. Its
`ChimtuWebhook` Flow accepts HTTPS webhook events and writes them to the
tenant-level `ChimtuActivity` Data Fabric entity (`idea-pitched` and
`focus-complete`).

Set the following environment variables in the same terminal used to start
Chimtu. Do not commit secrets or add them to source files.

```bash
export UIPATH_FLOW_WEBHOOK_URL='https://your-uipath-webhook-url'
export UIPATH_FLOW_API_KEY='your-private-webhook-secret'
npm start
```

Configure header authentication (`x-chimtu-key`) on your UiPath HTTP Webhook
Integration Service connection to match `UIPATH_FLOW_API_KEY`.

## Project layout

| Path | Purpose |
| --- | --- |
| `main.js` | Electron main process, tray, menus, timers, and UiPath relay. |
| `lib/chimtu-core.js` | Pure stats, settings, local notes, position, and validation helpers. |
| `preload.js` | Minimal safe IPC API exposed to renderers. |
| `index.html` / `renderer.js` | Floating pixel-art companion UI and interactions with CSP. |
| `dashboard.html` / `dashboard.js` | Companion window for daily focus stats, saved notes, and preferences. |
| `test/chimtu.test.js` | Unit tests for Electron helpers and the Flow event parser. |
| `ChimtuCloudBrain/` | UiPath solution and Maestro Flow source. |
| `CONTRIBUTING.md` | Contribution and verification guidance. |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and pull-request
guidance.

## License

This project is licensed under the [MIT License](LICENSE).
