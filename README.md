<p align="center"><img src="assets/icon-256.png" width="112" alt="Robo"></p>

<h1 align="center">LumaDock</h1>
<p align="center"><b>A Dynamic Island for your desktop, with a companion who watches your coding AI.</b><br>
See what Claude Code, Codex, Gemini CLI and Cursor are doing, answer their questions with one click, and keep music, files and tools one glance away.</p>

<p align="center">
  <b>Public beta</b> · Windows 10 and 11 · Linux · macOS · Free and open source<br>
  <a href="README.tr.md">Türkçe</a>
</p>

<p align="center"><img src="docs/screenshots/now.webp" width="880" alt="The Now page: the character, music, AI, focus, weather, shelf and system"></p>

---

## Small until something happens

The first time, a short tour shows you what is where: press what lights up. You find it again in **Settings → Home**.

The island rests at the top of your screen. When a song starts, an assistant needs you or a timer ends, it opens just far enough to tell you, and folds away again.

<p align="center"><img src="docs/screenshots/small.webp" width="880" alt="The small island: a line of lyrics, a permission question and a finished task"></p>

## Five pages

| | |
| --- | --- |
| **Now** | Your character on stage and cards you arrange yourself: music, AI, focus, weather, next meeting, shelf, system, and one for any tool you add with **+**. |
| **Media** | Spotify with synced lyrics, playlists and devices, and a volume mixer for every program. Lyrics run along with videos too, when they belong to that very recording. When your headphones come off, the music stops (Windows). |
| **AI** | Every session of your coding assistants, their questions, what they cost and how much of your limit is left. Chat with your character here, too: with Claude, with Codex, or with a model on your own computer. |
| **Shelf** | Drop files on the island, even while it is small. They wait there until you drag them on, zip them, convert them or send them to your phone. Clipboard history and notes live next door. |
| **Tools** | Everything else, in groups, and `Ctrl + Alt + Space` finds all of it. |

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/ai.webp" alt="AI page: Claude Code asks before it runs a command"></td>
    <td width="50%"><img src="docs/screenshots/media.webp" alt="Media page with synced lyrics"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/shelf.webp" alt="Shelf with four files"></td>
    <td width="50%"><img src="docs/screenshots/tools.webp" alt="Tools page"></td>
  </tr>
</table>

### Your coding AI

- Connects with one switch in **Settings → Connections**. No keys, no code.
- Shows the step it is on, and asks you in the island when it needs permission. Commands that can do damage (`rm -rf`, `git push --force`, …) have to be held down to allow them.
- Allows several harmless requests at once, and shows cost and the 5 hour and weekly limits of Claude.
- Your character can also answer with [Ollama](https://ollama.com), a model that runs on your own computer: LumaDock finds it, starts it and downloads a model for you. Without an account, and your questions stay with you.
- If you like, your assistant can change the character's face or leave a short note in the island (MCP).

### Tools

| Group | What is in it |
| --- | --- |
| **Developer** | **GitHub**: streak, pull requests, issues, builds, your own sites. **Ports**: what listens on this computer, Docker, locked files, SSH tunnels. **DevTools**: HTTP requests, a webhook catcher, JSON, JWT, Regex, Cron and more. **Vault**: two-factor codes, keys, passwords, encrypted backup. |
| **Screen** | **Studio**: cut out and mark up a part of the screen, record it, pick colours, measure, keep windows on top. **Mirror**: your camera before a call. |
| **System** | **System** and network, **Weather** and world clocks, **Market** rates, **Focus** timer with sounds and a **sleep timer** (after some minutes or when the video ends: the sound fades, the computer goes to sleep), **Translate**. |

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/github.webp" alt="GitHub overview"></td>
    <td width="50%"><img src="docs/screenshots/vault.webp" alt="Vault with two-factor codes"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/studio.webp" alt="Studio: screen tools"></td>
    <td width="50%"><img src="docs/screenshots/net.webp" alt="System page"></td>
  </tr>
</table>

## Six characters, 110 expressions

<p align="center"><img src="docs/screenshots/characters.webp" width="880" alt="Robo, Owl, Cat, Fox, Penguin and Slime"></p>

The face shows what is going on: thinking, searching, editing, waiting for you, done. Choose who it is, its colours, clothes, size and voice in the **Character Studio**, or let it walk around on your desktop.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/settings-studio.webp" alt="Character Studio"></td>
    <td width="50%"><img src="docs/screenshots/settings-connections.webp" alt="Connections"></td>
  </tr>
</table>

---

## Install

Get the newest version from [Releases](../../releases).

| System | File | Updates |
| --- | --- | --- |
| **Windows 10, 11** | `LumaDock-Setup-…-x64.exe` | By itself: downloads only what changed, installs when you quit |
| Windows, without installing | `LumaDock-Portable-…-x64.exe` or `LumaDock-…-win-x64.zip` | Tells you, you download it |
| **Linux** | `LumaDock-…-linux-….AppImage` | By itself |
| Linux packages | `.deb`, `.rpm`, `.pacman`, `.tar.gz` | Tells you, you download it |
| **macOS** | `LumaDock-…-mac-arm64.dmg` (Apple Silicon) or `…-x64.dmg` (Intel) | Tells you, you download it. By itself as soon as the releases carry our signature |

- **Windows** may show SmartScreen, because the beta is not signed: **More info → Run anyway**.
- **macOS** builds are not signed by Apple, so macOS stops the first start. See below.
- Windows 11 has a drag tray of its own at the top of the screen. If it gets in the way of the shelf, LumaDock shows you where to turn it off.

### The first start on a Mac

1. Drag LumaDock onto **Applications** and open it there. macOS says it cannot check it: press **Done**.
2. Open **System Settings → Privacy & Security**, scroll down and press **Open Anyway**.
3. Press **Open Anyway** once more and enter your password. After that LumaDock opens like any other app.

Or install it from the Terminal. macOS only stops what a browser downloaded, so there is nothing to confirm:

```bash
curl -fsSL https://raw.githubusercontent.com/WhoIsMrSentry/LumaDock/main/scripts/mac/install.sh | bash
```

The same line also puts a newer version over an older one. For a beta, add its version: `… | bash -s v2.0.0-beta.1`.

LumaDock asks for a macOS permission (screen, camera, Downloads, …) only when you use something that needs it, and says what for. **Settings → General → Permissions** shows all of them.

## Keys

| Keys | |
| --- | --- |
| `Ctrl + Alt + T` | Open or close the island |
| `Ctrl + Alt + Space` | Search: apps, projects, SSH hosts, sums, currencies, commands |
| `Ctrl + Alt + 1` … `8` | Now, Media, AI, Focus, Clipboard, Notes, GitHub, Weather |
| `Ctrl + Alt + S` | Cut out a part of the screen |
| `Ctrl + Alt + P` | Keep the window in front on top |
| `Ctrl + Alt + H` | Privacy shield for screen sharing |

Change them in **Settings → General**.

**Without a mouse:** press the keys of a page twice and the keyboard belongs to the island. `Tab` and the arrows move, `Enter` opens, `Ctrl + 1` … `5` change the page, `Alt + ←` goes back, and `Esc` gives the keyboard back to the program you came from.

## Privacy

- No telemetry and no account. Your files, notes, clipboard history and AI sessions stay on this computer.
- Coding assistants report to LumaDock over `127.0.0.1`, with a secret key that is made on your computer.
- Vault codes and keys are encrypted with your system's own key store.
- Some pages ask a public service, and only for what they show: Spotify and LRCLIB (music, lyrics), GitHub, Open-Meteo (weather), ER-API, Coinbase and CoinGecko (rates), Google and MyMemory (translation), Cloudflare and ipify (speed test, your address), and the AI you connect for chatting.

---

## Development

You need [Node.js](https://nodejs.org) 22 or newer.

```powershell
git clone https://github.com/WhoIsMrSentry/LumaDock.git
cd LumaDock
npm ci
npm start
```

| Command | |
| --- | --- |
| `npm test` | Unit tests: fast, no window |
| `npm run test:ui` | Drives the real app in a separate, temporary profile |
| `npm run test:pictures` | Opens every state and page in both languages and compares it with `tests/pictures` |
| `npm run pictures:approve` | Takes the new look over after a change you wanted |
| `npm run pictures:readme` | Takes the pictures of this page again |
| `npm run check:windows` | Checks whether the ChatGPT and Claude windows can be read (Windows) |
| `npm run mac:keys` | Once, before the first macOS release: makes the keys that sign LumaDock and its updates. `-- --upload` gives them to GitHub |
| `npm run dist` | Builds the Windows files; `dist:linux` and `dist:mac` the others |

There is no build step for the interface: plain JavaScript, Web Components in `src/ui/ds`, one page per file in `src/ui/pages`, the character in `src/ui/character`, and the main process in `src/main`. Texts live in `src/locales`; the tests make sure English and Turkish say the same things.

Chatting through Codex instead of an API key is optional:

```powershell
npm install @openai/codex --include=optional
```

## License

LumaDock's own code is [MIT](LICENSE). Made by [SentryCoderDev](https://github.com/WhoIsMrSentry). Want to help? Read [CONTRIBUTING.md](CONTRIBUTING.md).

The character's 110 expressions and the engine that plays them (`src/ui/character/effects`, `core.js` and `engine.js`) are **not** MIT: they come from [HamzaYslmn/esplink-mcp-robot](https://github.com/HamzaYslmn/esplink-mcp-robot), are used here with the author's permission and stay under [that project's license](https://github.com/HamzaYslmn/esplink-mcp-robot/blob/main/LICENSE). If you want to use them elsewhere, follow that license or ask the author.
