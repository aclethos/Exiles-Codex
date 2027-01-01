# Exile's Codex

An all-in-one overlay for Path of Exile 2: build planner with passive tree and DPS simulator, item filter editor, poe.ninja prices, wealth tracking, campaign guide and War Map. It's styled to match the in-game panels and has **full Xbox controller support**: every screen and editor can be driven with a gamepad, the Guide button opens it, and a left stick click price-checks the item under your cursor in game.

**[Read the wiki](https://github.com/aclethos/Exiles-Codex/wiki)** for every feature, with screenshots.

## Install

**Windows:** download **ExilesCodex-Setup-x.y.z.exe** from [Releases](https://github.com/aclethos/Exiles-Codex/releases/latest) and run it. The installer isn't code-signed, so Windows SmartScreen may warn about an unknown publisher: choose *More info → Run anyway*.

**Linux:** download **ExilesCodex-x.y.z-x86_64.AppImage** from the same page, make it executable (file manager: Properties → Permissions, or `chmod +x`) and start it. It finds the game in your Steam libraries, including Proton's Documents folder. Good to know:

- It runs through XWayland, like the game does under Proton. The hotkey works while the game or another X11 program is in front. For everywhere else on KDE: System Settings → Legacy X11 App Support.
- Skill Preview videos play through the Proton that Steam installed. The first one takes about ten seconds to start.
- If Steam also opens on the Guide button, turn that off in Steam under Settings → Controller, or pick another button in Settings → Keybinds.

After that the app updates itself: **Settings → Updates → Check for updates → Update** downloads the new version, installs it and restarts.

## Publishing a new version

The Windows version lives on the `main` branch and the Linux version on `linux`. Both go on one release page.

1. Make the change on `main`, merge `main` into `linux`, and give both the same `version` in package.json.
2. Push both, then on GitHub: *Actions → Release → Run workflow*. It builds the installer from `main` and the AppImage from `linux` and puts them on one draft release (`.github/workflows/release.yml`).
3. Look the draft over under Releases and press *Publish*.

After updating Path of Building (`vendor/pob-poe2`), run `npm run check:pob`. It equips every unique that grants a skill and fails when the simulator no longer lets you pick each of its skills and parts. Fix that in `vendor/pob-companion/headless.lua` before releasing; the Linux build runs the check too.

By hand: `npm run dist` on Windows and `npm run dist:linux` on Linux, then attach everything both leave in `dist/` (the `.exe`, its `.blockmap`, `latest.yml`, the `.AppImage` and `latest-linux.yml`) to one release tagged `v<version>`.

Installed copies are offered the new release when they start, and can also find it under Settings → Updates.

## License

MIT, see [LICENSE](LICENSE). The crafting data in `src/renderer/src/craft/data.json` comes from poe2db.tw and is CC BY-NC-SA 3.0 instead ([credits](src/renderer/src/craft/CREDITS.md)). Path of Exile 2 art and sounds are © Grinding Gear Games; the Fontin fonts are © Jos Buivenga and Quikhand is © JoTaylor, and neither they nor the art are covered by the MIT license; this is a fan-made tool, not affiliated with or endorsed by GGG. Path of Building (vendor/pob-poe2) is MIT-licensed by its authors.


## Why an overlay and not an addon

PoE2 has no addon API. GGG bans tools that inject into the client or read its memory. This app is a separate, transparent, always-on-top window (the same approach as Exiled Exchange 2). It only reads and writes your files in `Documents\My Games\Path of Exile 2` and calls public web APIs. **Run the game in borderless windowed mode** so the overlay can draw on top.

## Run

```powershell
npm install
node node_modules\electron\install.js   # only if npm skipped Electron's download
npm run dev      # hot-reloading dev mode
npm run build    # production build into out/
npm start        # run the production build
npm run dev:linux  # dev mode on Linux
```

Toggle the overlay with **Ctrl+Shift+Space** (change this, the app's other keys and every controller button in Settings → Keybinds). Right-click the tray icon (a gold diamond) to quit.

## Layout

```
src/main/            Electron main process (Node)
  index.ts           overlay window, hotkey, tray
  ipc.ts             IPC handlers, price-check copy watcher, file watchers
  settings.ts        settings (no login details are stored)
  crashLog.ts        crash log in the data folder (local only, never sent)
  linux/             the Linux side: X11 windows and clipboard, controller (SDL), Steam folders, videos (Proton)
  services/
    builds.ts        .build read/write/watch (BuildPlanner folder, minified JSON)
    buildImport.ts   URL / pasted-JSON / Downloads import
    maxroll.ts       Maxroll planner -> .build (passive history, gems, gear slots)
    gameData.ts      RePoE passive tree + base item names, cached daily
    filters.ts       .filter read/write/outline, active filter from Config.ini
    ninja.ts         poe.ninja prices (15 min cache)
    holdings.ts      per-league item counts recorded by Ctrl+C
    wealth.ts        holdings valuation, snapshot history
src/preload/         contextBridge -> window.poe
src/shared/types.ts  types shared by every layer
src/renderer/        React UI (views/, styles/poe.css)
```

Every overwrite or delete first copies the old file to `%APPDATA%\exiles-codex\backups\`.

## Module status

| Module | Status |
|---|---|
| Overlay shell (window, hotkey, tray, PoE-styled UI) | Working |
| Build planner: list, edit details, skills and supports, passives, raw JSON, live reload from disk | Working |
| Quick skills / Quick gear: copy your gems or gear in game, one after another (Ctrl+C, or the left stick), straight into a build. Skill gems must be in your inventory to copy their support gems | Working (tested with a controller in the real game, 2026-12-23) |
| Build import: Maxroll planner and guide links (one .build per profile: Campaign, Maps, Endgame…), pasted JSON, direct `.build` URLs, dropped `.build` files, optional auto-import from Downloads | Working, tested on 3 live Maxroll guides |
| Build import: Mobalytics links | Working: one .build per stage, from Mobalytics' public build API (the one its Download button uses; approach credited to PoB Redux) |
| Passive tree editor | Working: Builds → open a build → **Passive tree**. Drawn with the game's own art. Pan, zoom, search, click to allocate (shortest path) or refund, weapon set points, attribute choices, jewels in sockets, extra starting points (Pathfinder's Path of the Sorceress and Warrior, Split Personality), ascendancy switcher, Save/Revert/Undo. Layout and stat text from Path of Building PoE2's tree data (MIT) |
| Skill Preview (Builds tab): every skill and spirit gem in a window like the game's Gemcutting, with tooltips at gem levels 1–20 and 0–20% quality, clickable keywords, and the game's own preview videos | Working. The videos play from the player's own Path of Exile 2 folder with the game's own video player file; nothing is copied. Many lasting buffs have no video in the game |
| Crafting: paste an item or build one, pick the modifiers you want, and see the odds and cost of each orb, omen and essence; look up modifiers, tiers and weights; practise on a copy | Working. Weights are community estimates from poe2db.tw, checked against simulated crafts. Not included: desecration, Forgemarks, Bloodmarks, tablets, Homogenising and Catalysing Exaltation omens |
| Filters: list, active filter, raw editor, block outline, save with backup | Working |
| Filters: reload in game | **Stub**: the game reloads only when you re-select the filter. Next step is checking whether PoE2 accepts a reload chat command |
| Filters: rule editor laid out as the game's logbook, with drag-and-drop tiers, loot preview, sound previews, folders, NeverSink download | Working |
| poe.ninja prices: 23 categories (exchange items plus uniques and tablets), league list, 7-day change, volume | Working, verified against live data |
| Wealth: stacks recorded with Ctrl+C, valuation, history, per-hour rate | Working (tested with sample copied stacks, 2026-12-20) |
| Play tab: character, level and zone from the game log (`logs/Client.txt`, found in Steam libraries or set by hand) | Working |
| Price check: copy an item in game (Ctrl+C) and a popup shows the poe.ninja price, a trade search with matched mods, waystone mod warnings, and the filter rule that shows it | Working. The app reads the clipboard once per Ctrl+C made in the game (as GGG's overlay rules ask), never copies made in other windows; the only key it ever sends is the controller's single Ctrl+C |
| Discord status: class, level, area and play time on your Discord profile (Settings → Discord, off by default) | Name and picture come from the application whose ID is `DISCORD_APP_ID` in `shared/brand.ts`. Uses Discord's local connection only and never sends the character's name |
| Quick filter rules from the price popup (hide, highlight, show, remove) | Working. Added as plain text at the top of the filter in use; removing one restores the file exactly |
| Build guide window pinned over the game (skills, supports, gear for your level) | Working |
| Stash price overlay (labels on the stash grid, click-through when locked) | No data source: item positions came from the retired browser extension |
| Trade whisper cards (buttons copy /invite, /tradewith and replies to paste) | Working |
| Session tracker (maps, time in maps, stash change per hour) | Working |
| Hideouts (Play tab): paste a link from pathofhideouts.com or hideoutshowcase.com, drop a `.hideout` file, or download one in the browser; the layout goes into the game's folder, ready for the game's own Import | One file per link you paste, fetched as `exiles-codex`. Shows the hideout a layout needs and its decorations |
| Search Builder (Play tab): pick mods to want or avoid on waystones, tablets, vendor gear and relics, and copy a short text for the game's search box; searches can be saved | English game text only. Mod lists come from RePoE, refreshed weekly (`src/shared/searchMods.json` is the offline copy). Idea from [poe2.re](https://poe2.re); no code or data of theirs is used |
| Campaign bonus checklist per character (Acts 1-6, 1.0) | Working, ticks are manual; the current zone is highlighted |

## poe.ninja API (confirmed 2026-12-19)

- `GET https://poe.ninja/poe2/api/data/index-state` returns the leagues (`economyLeagues`, `oldEconomyLeagues`).
- `GET .../poe2/api/economy/exchange/current/overview?league=<name>&type=<T>` returns Currency Exchange items. `T` is one of: Currency, Fragments, Abyss, UncutGems, LineageSupportGems, Essences, SoulCores, Idols, Runes, Ritual (omens), Expedition, Delirium, Breach, Verisium, Forgemarks.
- `GET .../poe2/api/economy/stash/current/item/overview?league=<name>&type=<T>` returns uniques. `T` is one of: UniqueWeapons, UniqueArmours, UniqueAccessories, UniqueFlasks, UniqueCharms, UniqueJewels, UniqueTablets, PrecursorTablets.
- Each line's `primaryValue` is quoted in `core.primary` (divine). `core.rates.exalted` is exalted per divine.

## Wealth: recorded stacks (Ctrl+C)

GGG serves no PoE2 stash data. `character-window/get-stash-items?realm=poe2` answers "You don't have permission to access this area" even in a logged-in browser (checked 2026-12-19), and the official API lists stash access as PoE1-only.

So Wealth counts what you copy. Press **Start recording** in Wealth, hover a stack in your stash in game and press **Ctrl+C**. The clipboard watcher (`ipc.ts`) reads the copied text, and `holdings.ts` sets that item's count from its `Stack Size` line. Copying the same stack again updates it, and the price popup shows "Recorded in Wealth". Only stacks are recorded, not single pieces of gear. **Stop recording** values what was recorded with poe.ninja and adds a point to the history.

A browser extension that read public tabs from the trade site was used until 2026-12-20. It stopped working because PoE2 0.3 lists Merchant tabs on the trade site, not ordinary public stash tabs. Its source, with the `127.0.0.1:47121` bridge, is in `archive/sync-extension-2026-12-20.zip`.

An earlier screen-reading stash scanner (calibration, digit OCR, F9 hotkey) was removed on 2026-12-19. Its source is in `archive/screen-scanner-2026-12-19.zip`.

## Passive tree editor

Open a build in the Builds tab and press **Passive tree**. It opens in its own resizable window.

- Drag to pan, scroll to zoom, type in Search and press Enter to jump between matches.
- Click a node to allocate the shortest path to it from what the build has; click an allocated node to refund it and anything that loses its connection.
- **Passive points / Weapon set 1 / 2 / 3** picks which points new nodes use (written as `weapon_set` in the file).
- Attribute passives: point at one and press 1 (Strength), 2 (Dexterity) or 3 (Intelligence). The .build format has no field for this choice, so it is kept beside the build in its `.sim.json`.
- Jewels: make them in the build's Gear section, then click an allocated socket to put one in. Radius jewels change the passives in their circle, here and in the DPS simulator. Which jewel sits where is kept in the `.sim.json` too.
- Timeless jewels (Heroic Tragedy, Undying Hate): the notables in reach show what the jewel's number makes of them, and the DPS simulator counts them. Make one in the Gear section's Timeless tab, or click a jewel socket and choose **Find a timeless jewel**: *Best for my build* finds the numbers that give the most DPS, EHP or both, *By notable* the ones that give the notables you want, each with a trade search. The rarities and sockets come from the game's own files (`src/shared/timeless.json`); how the number is used was learned from [PoE 2 Hub](https://www.poe2hub.com/timeless). Right-click a changed notable to correct it if the game shows another one.
- Affinities (Pale Sovereign's Demand): the calculator below the jewels counts the worn items that have a modifier of an affinity's tag, by Path of Building's rules: once per item, without runes, flasks, charms and jewels. A plain Ctrl+C leaves the tags out, so they are looked up by the modifier's text (`companion_tags` in `vendor/pob-companion/headless.lua`).
- **Passive tree** inside an open build puts the tree beside the overlay, so the DPS numbers follow each change.
- The ascendancy menu switches ascendancy; switching class clears the tree, since each class starts elsewhere.
- Save keeps every untouched entry exactly as it was (notes, level ranges, order). Nodes the tree data doesn't know are kept too.
- Tree data comes from Path of Building PoE2 (github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2, MIT), cached for a day in the app's data folder and used offline when GitHub can't be reached.
## Maxroll import

`planners.maxroll.gg/profiles/poe2/<id>` serves a planner's JSON. Each profile becomes its own .build, or only one profile if the link ends in `#<n>`.

- **Passives:** the allocation history is replayed, including removes and weapon-set points (`{id, set}`, which become `weapon_set`). Maxroll's node numbers are mapped to .build ids such as `energy_shield15` using RePoE's export of the game's passive tree (`passive_skill_trees/Default.json`).
- **Gems:** these already use the game's item paths.
- **Gear:** slots follow the layout the game writes itself: `Flask1` at x 0/1, charms as `Trinket1` at x 2–4.
- **Not carried over:** unique names (Maxroll stores only base and mods), attribute-node stat choices (the .build format has no field for them), and stat priorities.

## Dev self-test

`$env:POE_COMPANION_TAB='Economy'; $env:POE_COMPANION_SNAPSHOT='C:\path\shot.png'; npm start` renders the overlay on that tab, saves a screenshot, and quits.

## Look

The overlay is dressed in Path of Exile 2's own menu art and fonts, taken from the game
install for personal use: `src/renderer/src/assets/game` (header band, panel frame, tabs,
title bars, buttons, item tooltip headers, scrollbar, checkboxes) and
`src/renderer/src/assets/fonts` (Fontin SmallCaps, Fontin, Quikhand). They were read from the game's
`Bundles2` files and decoded from the 4K textures, then halved to 1080p size. The extraction
tools and working files are kept outside the project, in `F:\poe2-assets`.
