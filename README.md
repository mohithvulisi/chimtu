# Chimtu

Chimtu is a lightweight, always-on-top Electron desktop pet: a muscular
pixel-art gym buddy in a black vest and jeans. He keeps focus sessions playful,
reminds you to stretch and hydrate, and can log activity and ideas to UiPath.

## Features

- Pixel-art animated desktop companion with wake and sleep states.
- Right-click menu for all interactions.
- 25-minute focus timer with hover countdown and completion celebration.
- Live focus badge and remembered desktop position between launches.
- Stretch reminder every 45 minutes and hydration reminder every hour.
- Quick **Pitch an idea** form for project ideas, habits, or motivation themes.
- Optional secure UiPath webhook integration for focus completions and ideas.
- UiPath Data Fabric activity log through the included Maestro Flow solution.

## Requirements

- Node.js 20 or later.
- npm.
- A desktop session that can run Electron.

UiPath is optional for the desktop-pet features. It is required only for cloud
activity logging.

## Install and run

```bash
git clone https://github.com/mohithvulisi/chimtu.git
cd chimtu
npm install
npm start
```

Chimtu opens as a small transparent window that stays above other windows.

### Development checks

The project intentionally has no build step. Before opening a pull request,
check the Electron entry points for syntax errors:

```bash
node --check main.js
node --check preload.js
```

## Using Chimtu

Right-click Chimtu to open the menu:

| Action | What it does |
| --- | --- |
| Wake Chimtu | Wakes Chimtu from sleep mode. |
| Make him sleep | Enables the sleep animation and recovery message. |
| Pitch an idea | Opens a short form to submit an idea. |
| Set a 25 min focus timer | Asks for your planned focus apps, then starts a session and triggers a celebration at completion. |
| Move to focus corner | Sends Chimtu to the bottom-right corner for a pull-up set. |
| Quit | Closes Chimtu. |

While a focus timer is active, Chimtu shows a live countdown badge; hovering
over him repeats the remaining time in a speech bubble. He remembers where you
drag him when you quit and reopen the app.

## UiPath cloud brain

The repository includes the `ChimtuCloudBrain` UiPath solution. Its
`ChimtuWebhook` Flow accepts authenticated HTTP webhook events and writes them
to the tenant-level `ChimtuActivity` Data Fabric entity.

The Flow records two event types:

- `idea-pitched` with the submitted `IdeaText`.
- `focus-complete` with `FocusMinutes: 25`.

The `ChimtuActivity` Data Fabric entity uses these fields:

| Field | Purpose |
| --- | --- |
| `EventType` | `idea-pitched` or `focus-complete`. |
| `OccurredAt` | ISO-8601 timestamp emitted by Chimtu. |
| `FocusMinutes` | Completed focus duration; currently 25 for Pomodoro events. |
| `IdeaText` | Text submitted through **Pitch an idea**. |
| `Source` | Identifies the desktop app as `Chimtu Desktop Pet`. |

### Configure Chimtu

Create and deploy the included UiPath solution, then configure an **HTTP
Webhook** Integration Service connection with header authentication:

- Header name: `x-chimtu-key`
- Header value: a private, randomly generated secret

Set the following environment variables in the same terminal used to start
Chimtu. Do not commit secrets or add them to source files.

```bash
export UIPATH_FLOW_WEBHOOK_URL='https://your-uipath-webhook-url'
export UIPATH_FLOW_API_KEY='your-private-webhook-secret'
npm start
```

Chimtu sends an HTTPS `POST` request with this shape:

```json
{
  "event": "idea-pitched",
  "occurredAt": "2026-11-29T09:00:00.000Z",
  "payload": {
    "idea": "Build a five-minute morning workout habit"
  }
}
```

The request includes the `x-chimtu-key` header. If either environment variable
is absent, Chimtu remains fully usable locally and clearly reports that cloud
sync is not configured.

The values are read only when Chimtu starts, so restart `npm start` after
changing either environment variable.

### UiPath solution layout

```text
ChimtuCloudBrain/
├── ChimtuCloudBrain.uipx
└── ChimtuWebhook/
    ├── ChimtuWebhook.flow
    ├── .flow-sdk/ChimtuWebhook.flow.ts
    └── bindings_v2.json
```

Use the UiPath CLI or Studio Web to validate, publish, and deploy the solution.
The included Flow has been validated with `uip maestro flow validate`.

## Test checklist

1. Run `npm start`.
2. Right-click Chimtu and test Wake, Sleep, and Pitch an idea.
3. Submit an idea; with UiPath configured, Chimtu confirms cloud sync.
4. Start a 25-minute timer and hover over Chimtu to confirm the countdown.
5. On completion, confirm the cheer animation and a `focus-complete` record in
   UiPath Data Fabric.
6. In UiPath, verify `ChimtuActivity` contains the expected event type, time,
   source, focus minutes, or idea text.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Right-click does nothing | Click the pet once, then right-click directly on the character. Restart with `npm start` if an older Chimtu window is still open. |
| Cloud status says it is not configured | Start Chimtu from a terminal where both `UIPATH_FLOW_WEBHOOK_URL` and `UIPATH_FLOW_API_KEY` are exported. |
| Cloud request is rejected | Confirm the UiPath webhook is deployed, the header name is `x-chimtu-key`, and the header value matches `UIPATH_FLOW_API_KEY`. |
| No Data Fabric record appears | Check the Flow run in UiPath, confirm its Data Fabric binding targets `ChimtuActivity`, then retry with a new idea. |
| Chimtu is hidden behind an old window | Quit all running Chimtu windows and start it once from the project directory. |

## Project layout

| Path | Purpose |
| --- | --- |
| `main.js` | Electron main process, menus, timers, and UiPath relay. |
| `preload.js` | Minimal safe IPC API exposed to the renderer. |
| `index.html` | Pixel-art character, styles, animations, and interaction UI. |
| `ChimtuCloudBrain/` | UiPath solution and Maestro Flow source. |
| `CONTRIBUTING.md` | Contribution and verification guidance. |

## Security notes

- Keep `UIPATH_FLOW_API_KEY` private.
- Use HTTPS webhook URLs only.
- Do not commit `.env` files, access tokens, webhook URLs with embedded
  credentials, or `node_modules`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and pull-request
guidance.
