# Contributing to LumaDock

Everyone is welcome: bug reports, ideas, translations, drawings, code, firmware. English and Turkish are both fine.

## Report a bug or share an idea

Open an [issue](https://github.com/WhoIsMrSentry/LumaDock/issues). For a bug, say:

- your system (Windows, Linux or macOS, and its version) and the LumaDock version
- what you did, what you expected and what happened instead
- a screenshot, if it is something you can see

Issues are public. Check that no key, token, password or private message is in the text or the picture.

## Where we are going

These do not exist yet. If one of them is your field, open an issue and tell us how you would start.

| | |
| --- | --- |
| **Voice** | Talk to the character and hear it answer |
| **Computer use** | It does things on your computer, and only what you allowed |
| **A physical body** | The character on your desk: a microcontroller, a small display, sound, sensors and movement. The face is already drawn on a grid of 128 × 64, the size of a common small OLED display |

## Start it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/WhoIsMrSentry/LumaDock.git
cd LumaDock
npm ci
npm start
```

`npm start` uses the same settings as an installed LumaDock, so quit that one first. To try Spotify you need a Client ID of your own from the Spotify developer page: the one in the releases is not in the code.

## Where things are

| Folder | |
| --- | --- |
| `src/ui/pages` | The pages of the island, one file each |
| `src/ui/apps.js` | The list of tools: a new tool is registered here |
| `src/ui/ds` | Buttons, cards, colours and spacing. Please use these instead of new styles |
| `src/ui/character` | The characters, their clothes and their expressions |
| `src/main` | Everything that talks to the system: files, media, assistants, updates |
| `src/locales` | All texts, in English and Turkish |

There is no build step: plain JavaScript and Web Components.

## Send a change

1. For something big, open an issue first, so that nobody does the same work twice.
2. Fork the repository and make a branch.
3. Keep one topic per pull request.
4. Write new texts in both `en.json` and `tr.json`. If you only speak one of the two, say so in the pull request and we will help with the other.
5. Run the tests:

   ```bash
   npm test
   ```

   If you changed something you can see, also run `npm run test:ui`. It opens the real app in a separate, temporary profile.
6. Open a pull request against `main`. Say what changed and why, and add a picture if the look changed.

GitHub runs `npm test` on Windows, Linux and macOS for every pull request.

Two rules for every change: no telemetry, and nothing that can do damage happens without the user's OK.

## License

LumaDock's own code is under the [MIT License](LICENSE), and what you contribute is too. Two parts are not MIT, because they come from other projects:

- **The 110 expressions and the engine that plays them** (`effects`, `core.js` and `engine.js` in `src/ui/character`) are ported from [HamzaYslmn/esplink-mcp-robot](https://github.com/HamzaYslmn/esplink-mcp-robot). They are used here with the author's permission and stay under [that project's license](https://github.com/HamzaYslmn/esplink-mcp-robot/blob/main/LICENSE). If you want to use them elsewhere, a device of your own included, follow that license or ask the author.
- **The Inter typeface** in `assets/fonts` is under the [SIL Open Font License](assets/fonts/Inter-OFL.txt).

Please send only work that is yours, or that you are allowed to share under these terms.
