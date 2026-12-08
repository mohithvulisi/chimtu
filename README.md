# Chimtu

[![CI](https://github.com/mohithvulisi/chimtu/actions/workflows/ci.yml/badge.svg)](https://github.com/mohithvulisi/chimtu/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-33%2B-47848F.svg)](https://www.electronjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)

**Chimtu** is a lightweight, always-on-top 3D voxel desktop pet built with Electron and Three.js. He lives on your desktop, obeys gravity, wanders across your screen, long-jumps and climbs onto open windows, sits on titlebars, and cycles through gym animations.

![Chimtu 3D desktop pet and comic popup menu](assets/chimtu-desktop-menu.webp)

![Chimtu articulated 3D voxel poses](assets/chimtu-states.webp)

---

## Features

- **Micro `80×92` 3D Voxel Pet:** Transparent always-on-top overlay rendering an articulated Three.js voxel Chimtu with 4-side rotation (front, left/right profiles, and back when climbing).
- **Desktop Physics & Parkour:** Obeys gravity, drops with a ground-cracking thud, strolls along the screen floor, long-jumps onto elevated windows, climbs non-fullscreen window edges or fullscreen corners, and hops between boxes.
- **Animations & Interactions:** Click to poke him, double-click to make him cheer, drag and drop him anywhere, or trigger curls, flexes, push-ups, shadowboxing, stretches, water sips, and sleep from the menu.
- **Zero Bloat:** Runs 100% locally with no background timers, dashboards, agents, or cloud connections.

---

## Install & Run

```bash
git clone https://github.com/mohithvulisi/chimtu.git
cd chimtu
npm install
npm start
```

### Checks & Tests

```bash
npm run check   # Syntax-checks main.js, preload.js, renderer.js, menu.js, lib/chimtu-core.js, and lib/chimtu-3d.mjs
npm test        # Runs Node built-in unit tests (node --test)
```

---

## Controls

- **Summon Shortcut:** Press `Ctrl+Shift+C` (`Cmd+Shift+C` on macOS) anytime to bring Chimtu to the front.
- **Drag:** Left-click and drag Chimtu anywhere on screen and drop him to watch gravity pull him down with a thud (his grounded position is remembered across restarts).
- **Click / Double-click:** Single-click for a playful reaction; double-click to make him cheer.
- **Right-click Chimtu** to open his custom comic-card popup menu (or click the **System Tray** icon) for:
  - **Moves** (Curls, Flex, Push-ups, Box, Stretch, Sip)
  - **Climb another window**
  - **Wander**, **Sound**, **Pep** toggles
  - **Sleep / Wake**, **Hide / Show**, **Quit**

---

## Local Data

Stored in Electron's `app.getPath('userData')` directory:

- `chimtu-position.json` — Last grounded `(x, y)` coordinates.
- `chimtu-settings.json` — Preferences (`roamingEnabled`, `soundEnabled`, `pepTalksEnabled`).

---

## Project Layout

| Path | Purpose |
| --- | --- |
| `main.js` | Electron main process, tray, menu, gravity physics, and window-climbing loop. |
| `lib/chimtu-core.js` | Pure helpers for settings, display bounds, X11 window parsing, and climbing waypoints. |
| `preload.js` | Minimal IPC bridge exposed via `contextBridge`. |
| `index.html` / `renderer.js` | Transparent `80×92` WebGL overlay, drag handling, bubbles, and thud audio. |
| `menu.html` / `menu.js` | Custom floating comic-card popup menu anchored beside Chimtu. |
| `lib/chimtu-3d.mjs` | Articulated Three.js 3D voxel Chimtu rig and animations. |
| `test/chimtu.test.js` | Unit tests for core desktop-pet physics and window helpers. |
| `LICENSE` | MIT License. |
