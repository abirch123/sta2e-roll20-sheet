# Star Trek Adventures 2e for Roll20

Track your crew, roll tasks and assists, and run starship encounters. The officer sheet, roll console and bridge share a dark instrument display inspired by *Strange New Worlds* and the second edition personnel file.

**[RC10 playtest release](https://github.com/abirch123/sta2e-roll20-sheet/releases/tag/2026-12-16-rc10)** · [Setup guide](docs/roll20-setup.md) · [Current test coverage](docs/validation.md)

## Guides

- [Install, upgrade or make your first roll](docs/roll20-setup.md)
- [Use each page](docs/character-types.md) · [Character](docs/character-types.md#character) · [Talents](docs/character-types.md#talents) · [Supporting](docs/character-types.md#supporting) · [Starship](docs/character-types.md#starship) · [NPC](docs/character-types.md#npc) · [GM Sheet](docs/character-types.md#gm-sheet)
- **[GM guide](docs/gm-guide.md)** · [Pools](docs/gm-guide.md#pools) · [Traits](docs/gm-guide.md#traits) · [Turns](docs/gm-guide.md#turns) · [Tasks](docs/gm-guide.md#tasks) · [Ship combat](docs/gm-guide.md#ship-combat) · [Troubleshooting](docs/gm-guide.md#if-something-stalls)
- [Enhanced Mod commands](docs/api-commands.md)

Both ZIPs include these guides in the `docs` folder. Open the Markdown files in a text editor or use the links above to read them on GitHub.

## Choose your download

Use the **game creator’s** Roll20 plan. If the GM has already installed the sheet, players can join with free accounts.

| Creator plan | Download | First step |
| --- | --- | --- |
| Free or Plus | [Free-Plus ZIP](https://github.com/abirch123/sta2e-roll20-sheet/releases/download/2026-12-16-rc10/STA2e-Roll20-Free-Plus-2026-12-16-rc10.zip) | Extract the ZIP and open `STA2e-Companion.html` in a desktop browser beside Roll20. |
| Pro or Elite | [Pro-Elite ZIP](https://github.com/abirch123/sta2e-roll20-sheet/releases/download/2026-12-16-rc10/STA2e-Roll20-Pro-Elite-2026-12-16-rc10.zip) | Start with a test game and follow [Install and check a character](docs/roll20-setup.md#install-and-check-a-character). |

Both ZIPs include `START-HERE.txt`. The two **Source code** archives GitHub adds to a release are for developers.

![Example officer record with a portrait placeholder, rank, assignment and focuses](docs/images/character.png)

## First roll

**Free or Plus.** In the companion, enter a name, select **Roll** and choose an attribute and a department. Set the difficulty and dice count. Click **Roll**, choose **Copy for Roll20**, and send the command once in chat. Enter the individual die faces into the companion and click **Score dice**. Track shared resources manually. Records stay in your browser. Export each one before moving or replacing the HTML file.

**Pro or Elite.** Install the matching HTML and CSS in a copy of your game. Leave **Enhanced mode** off for the first Standard roll. Open a character, select **Roll**, choose the ratings and roll. For shared pools, extended tasks and bridge stations, [install the optional Mod](docs/roll20-setup.md#enable-enhanced-mode). Wait for `STA: live updates enabled.` and the sandbox ready message before enabling Enhanced mode on participating records.

## At the table

| Roll console | Station actions |
| --- | --- |
| ![Selected ratings and roll controls](docs/images/roll.png) | ![Sensor Operations actions and override controls](docs/images/station.png) |

In Enhanced mode, board a ship and claim a seat. Use **Station** for that officer’s actions or **Ship** to view the bridge, repair status and tactical information. The GM can change assignments in the starship record.

<details>
<summary>View the bridge layout</summary>

![Bridge plot with officers assigned to eight stations](docs/images/bridge.png)

</details>

The screenshots use fictional example records rendered locally. The [character types](docs/character-types.md) and [Mod commands](docs/api-commands.md) explain the available controls.

## Playtest status

RC10 is a prerelease. Use a game copy and keep backups. Local automation covers both downloads and three browser engines. Solo Roll20 sessions tested earlier builds. The final hosted RC10 review and independent multiplayer checks are still open, including private rolls, simultaneous station assignments and opposed damage. See the [test checklist](docs/validation.md).

If you [report a problem](https://github.com/abirch123/sta2e-roll20-sheet/issues), include the edition, release, browser, steps and expected result. Leave out campaign links, personal notes, character exports and credentials.

## Build both ZIPs

Developers need Node.js 24, Python 3.12 or later, and the Playwright browsers. Players can use the downloads above directly.

```sh
npm ci
npx playwright install chromium firefox webkit
npm test
npm run release -- --version 2026-12-16-rc10
```

The release command places both packages and a validation report with SHA-256 hashes in your Downloads folder. To compare existing files with a clean build, run `npm test -- --version 2026-12-16-rc10 --verify-dir ~/Downloads` from the matching tag. Use a new version after changing the packages.

The [sheet source](src), [companion](scripts/companion) and [architecture notes](docs/sheet-architecture.md) describe how the editions fit together. The [automated checks](.github/workflows/validate.yml) run without a Roll20 account.

## About this project

This is an unofficial, fan-made tool for use with *Star Trek Adventures Second Edition*. It is independent of Modiphius Entertainment, Roll20 and the Star Trek rights holders. No rulebooks or talent database are included. You can enter talents manually.

## License

The original software and documentation are available under the [MIT License](LICENSE). You can use, modify and redistribute them with the included copyright and permission notice. The license does not cover third-party trademarks, rulebooks or other third-party content.
