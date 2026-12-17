# Release checks for both Roll20 packages

Use a disposable campaign and fictional records. Keep player names, chat logs, character exports and campaign links out of release files.

## 1. Validate the files

Follow the [build instructions](../README.md#build-both-zips). The release command runs both editions through the [test suite](../tests), saves the exact ZIPs it tested and produces a report listing the SHA-256 hash of each file. To validate an existing pair, run the [verification command](../README.md#build-both-zips) with the same source revision and label. A missing, modified or mismatched archive fails the check.

Local tests use a simulated Roll20 host. They check the generated chat commands, scripted permissions, dice, costs and state changes. The browser tests load the files directly. Only a game session can confirm what Roll20 renders, which players actually receive whispers and what survives a sandbox restart.

### RC10 playtest status

Both ZIPs matched a fresh local build. The checks passed on Chromium, Firefox and WebKit, alongside 47 Node tests and three Python tests. These tests use simulated Roll20 data.

Earlier single-GM sessions in Roll20 confirmed chat commands, a GM whisper, a Standard roll and assist, buying dice, a crew assignment, Sensor Sweep and a breakthrough. The RC7 visual pass showed an empty portrait fallback, the new console, station actions and GM controls. RC8 adjusts bridge spacing, secondary panels and the size of show and hide controls.

The final RC10 reload in Roll20 still needs confirmation. Independent players are needed to verify whisper privacy, simultaneous seat assignments, permissions and opposed combat. A Free or Plus game creator and live Firefox session remain to be tested.

### Repeat the visual check

Open a character with no portrait, then another with a portrait. Check that only the first shows the silhouette. Open **Roll**, **Station**, **Ship**, **Gear** and **Tasks**. Check for readable text, a visible station heading and buttons that stay inside their rows. On a ship, check the Resistance override and the full **Bridge** layout. Use **Configure Bridge Layout** to inspect all 13 slots. On the GM record, open **Pools** and check both numeric selectors and the Hide checkbox. Repeat in a narrower dialog.

The automated layout checks simulate Roll20 form widths at 600, 760 and 920 pixels. They cover an empty and populated portrait, station actions, the modals, all 13 bridge positions at desktop width and the first 490 pixels of the roll console at 760 and 920 pixels. Verify actual rendering in the tabletop separately.

## 2. Free-Plus in a game with chat

- [ ] Extract Free-Plus and open the companion. Use a new test character with Control 10 and a department rated 2. Select those ratings, Focused, difficulty 1, three dice and the default complication range of 1. The command should show target 12.
- [ ] With Public Roll checked, copy the command to chat once. A second player and the GM should both see one card with three separate dice. Enter the actual faces in the companion and compare the score with a manual count.
- [ ] Repeat with Public Roll unchecked. Confirm the GM receives it and the other player cannot see it. Check the one-die assist and five-die task from `Roll20-Macros.txt` for correct prompts and dice counts.
- [ ] As a separate scoring check, enter `2 20 8` for the three-die focused task. Expect 3 successes, 1 complication and 2 Momentum. Discard this practice result. Shared pools are maintained by the GM.
- [ ] Export the character, reload, then choose **New record**. Check the blank name, Control 8 and two dice. Import the export and verify both the original and the imported copy retain the officer's settings.

## 3. Pro-Elite in a game copy

- [ ] Follow [installation](roll20-setup.md#install-and-check-a-character) and test Standard before enabling the Mod. Confirm template rendering, actual dice and visibility in two player sessions.
- [ ] Enable Enhanced and run the [quick installation check](roll20-setup.md#quick-installation-check). Expect exactly one private card with target 12 and two dice, with no pool changes.
- [ ] Complete the [live sandbox checklist](roll20-setup.md#live-sandbox-checklist) with a GM and two players. Include duplicate station roles, denied actions, cancelled costs, GM decisions, crew updates and persistence after reopening.

## 4. Record the decision

Keep a separate sign-off record alongside the generated report. Record the release label, both hashes, date, browsers, game creator plan, result of each section and any unresolved failures. Leave any untested item pending. If a correction changes the ZIPs, use a new version and test that pair before distributing it.
