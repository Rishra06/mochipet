# MochiPet 🌻

**Meet Momo**: a tiny pixel-art desktop pet with a red heart and a sunflower who lives on your screen, climbs your windows, and quietly helps you through the day.

Built with Electron. Runs on Windows and macOS.

![Momo climbing a window, falling, doing a backflip and decorating the desktop for Christmas](docs/momo-demo.gif)

*Designed and built from scratch with [Claude](https://claude.ai).*

## What Momo can do

**🐾 Be a pet**
- Walks around, sits, spins, backflips, plays dead, takes a bow
- Climbs and perches on your open windows, sleeps when you're away
- Costume box, cookies, chit-chat, and random surprises (rain, snow, sakura petals)
- Reacts to loud sounds and voices ("Listen to me" mode — nothing is recorded)

**🧰 Help you out**
- 💧 Water reminders, eye & posture breaks, and quick custom reminders
- 🌦️ Weather with rain, thunder, storm, cold and heat warnings
- 🌅 A once-a-day morning briefing
- 📰 Top headlines in Tech & AI, Design, and Art & Ads
- 📋 Clipboard history (last 5 text items, kept in memory only, never saved)

**🎮 Play**
- Mini games: Tic-tac-toe, Cookie catch, Memory match, Snake, 2048, Word guess, Hangman
- 🧠 Daily quiz with streaks — and you can write your own questions
- 📷 Vintage camera with a photo album (photos are saved only to your Pictures folder)

**🎄 Christmas mode** (in December)
- Santa hat, desktop lights & tree, advent calendar, Christmas cards and facts

Right-click Momo to open the menu with everything.

## Run it locally

Requirements: [Node.js](https://nodejs.org/) 20 or newer.

```bash
npm install
npm start
```

## Build an installer

```bash
npm run dist:win   # on Windows
npm run dist:mac   # on macOS
```

Builds go to `release/`. Build each platform on its own OS.

## Privacy

- No accounts, no API keys, no tracking.
- Weather uses the free [Open-Meteo](https://open-meteo.com/) API; location can be detected from your IP or set manually.
- News comes straight from public RSS feeds.
- Microphone and camera are only used when you turn those features on. Audio is never recorded; photos stay on your computer.

## Notes

Momo is original pixel art drawn directly in code (SVG rectangles), so there are no external image assets.

## License

[MIT](LICENSE)
