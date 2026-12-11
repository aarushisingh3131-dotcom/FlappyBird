# PIXEL FLAP — Retro Arcade Browser Game

A retro arcade Flappy Bird-style browser game built with **HTML5 Canvas**, **CSS**, and **vanilla JavaScript** (no React, external game engines, or paid APIs).

## Features

- **Retro Arcade Styling**: CRT scanline overlay, pixel borders, dynamic sky palette (day → sunset → night), parallax clouds, distant cityscape, and particle/screen-shake effects.
- **Nickname Entry & Personal Best**: Prompts for a player nickname on first visit and tracks your personal best score.
- **Increasing Difficulty**: Pipe scroll speed increases, pipe gaps tighten as your score climbs, and moving pipes appear at higher scores (20+).
- **Medal Milestones**: Earn **Bronze** (10+), **Silver** (25+), **Gold** (50+), and **Platinum** (80+) medals.
- **Web Audio Synth SFX**: Retro 8-bit sound effects generated via the Web Audio API with a mute toggle (`SFX: ON/OFF` button or `M` key).
- **LOCAL Leaderboard**: Top 10 local high scores displayed in the side panel, clearly labeled `LOCAL`.

## Controls

| Action | Input |
| :--- | :--- |
| **Flap / Start** | `Space`, `↑` (Up Arrow), `W`, Left Mouse Click, or Touch Tap |
| **Restart (Game Over)** | `Space`, `Enter`, or click **PLAY AGAIN** |
| **Toggle Sound** | `M` key or click the **SFX** button in the header |

## Architecture

```text
public/
├── index.html   # Arcade cabinet layout, Canvas, overlays, and LOCAL leaderboard panel
├── style.css    # Retro arcade theme, responsive layout, and medal badge styles
└── game.js      # Modular game logic:
                 #   - CONFIG: physics, difficulty curve, and medal thresholds
                 #   - StorageService: localStorage persistence (ready for cloud swap)
                 #   - SoundEngine: Web Audio API retro synth
                 #   - FlappyGame: delta-time loop, collision, and Canvas renderer
```

## Current `localStorage` Implementation

All player data is currently stored **locally in the browser** via `StorageService` in `public/game.js` (no backend or Firebase connection yet):

- `pixelflap_nickname`: Saved player nickname (1–12 characters, uppercase).
- `pixelflap_personal_best`: Highest score achieved by the player in this browser.
- `pixelflap_local_leaderboard`: JSON array of the top 10 local runs (`nickname`, `score`, `medal`, `timestamp`).
- `pixelflap_muted`: Persisted sound mute preference (`true` / `false`).

Because all persistence is encapsulated in `StorageService`, a future cloud leaderboard (e.g., Firebase Firestore) can be integrated without rewriting the game loop or rendering code.

## Running Locally

Serve the `public/` directory with any static HTTP server, for example using Node.js:

```bash
npx serve public
```

Or open `public/index.html` through a local static server and visit the served `http://127.0.0.1:<port>` URL in your browser.
