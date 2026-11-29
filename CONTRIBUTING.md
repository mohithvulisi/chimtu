# Contributing to Chimtu

Thank you for helping improve Chimtu, the lightweight chibi gym-buddy desktop pet.

## Getting started

1. Install a current supported version of Node.js and npm.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Run the app in development:

   ```bash
   npm start
   ```

## Project layout

- `main.js` creates the Electron window and application menu.
- `preload.js` exposes the small, safe renderer API.
- `index.html` contains Chimtu's markup, styles, and renderer-side behavior.

Keep Electron main-process code in `main.js`; expose only the minimum required
surface through `preload.js`. Renderer changes belong in `index.html` unless the
project is later split into separate frontend files.

## Making a change

1. Create a focused branch from the latest main branch.
2. Keep changes small and avoid unrelated reformatting.
3. Preserve the transparent, frameless desktop-pet experience and existing
   context-menu actions unless the change explicitly targets them.
4. Run `npm start` and manually verify the affected interaction before opening
   a pull request.

For interface changes, check the pet's idle animation, right-click menu, sleep
action, and focus-timer start/completion behavior as applicable.

## Pull requests

Use a clear, concise title and describe:

- what changed and why;
- how you verified it;
- any visible behavior or platform considerations.

Include screenshots or a short recording for visual or animation changes.
Do not commit `node_modules`, local editor settings, credentials, or generated
machine-specific files.

## Issues and conduct

Report reproducible bugs with the operating system, Electron/Node version, and
clear steps to reproduce. Please be respectful and constructive in all project
discussions.
