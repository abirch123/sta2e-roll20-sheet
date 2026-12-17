# STA 2e on Roll20

Already installed? Open the [GM guide](gm-guide.md) to run a session or the [page guide](character-types.md) to enter crew, NPCs and ships. For an existing game, read [Upgrading a campaign](#upgrading-a-campaign) before replacing files.

## Which edition to use

For the **Pro/Elite** package, [install the custom sheet](#install-and-check-a-character) first. The game creator needs access to [custom sheet code](https://help.roll20.net/hc/en-us/articles/360037773413-Intro-to-Sheet-Development) and, for Enhanced mode, [Mod Scripts](https://help.roll20.net/hc/en-us/articles/360037256714-Introduction-to-Mod-Scripts). Players in that game can use the installed sheet with a free account.

If the creator has **Free or Plus**, use the companion beside Roll20. If you are joining a game with the sheet installed, open your assigned character in the Journal instead.

## Free and Plus companion

1. Extract the Free-Plus ZIP and open `STA2e-Companion.html` in a desktop browser beside the game. Check the save message at the top. Give your first record a name and use **New record** for each additional person, ship or GM tracker. Switching tabs keeps the same record.
2. On **Character**, enter your ratings. Use the **Roll** link to reach the console. Choose an attribute, department, difficulty and two dice. Set **Focused?** if applicable. Leave **Public Roll** checked to share the result or clear it for a GM whisper.
3. Click **Roll**, then **Copy for Roll20**. If copying is blocked, press Ctrl+C or Command+C on the selected command. Paste into chat and send once. Enter the individual faces, such as `4 15`, in the companion and choose **Score dice**. **Roll locally** generates a separate roll.
4. Tell the GM the outcome. Track pools, tasks, stations and damage by hand. For chat alone, paste one command line from `Roll20-Macros.txt` or [save it as a macro](https://help.roll20.net/hc/en-us/articles/360037256794-Macros-Token-Actions).

**Backing up or upgrading.** Keep one editing window open. Select each record and use **Export** before moving the file, changing browsers or installing an update. Exports include private notes and portraits. In the new file, check the picker first. **Import** adds a copy, so restore only missing records and verify their ratings and notes. Keep the JSON backups. No records sync with Roll20.

The remaining installation steps apply to the in-game edition.

## Before installing in Roll20

Use a copy of your campaign for the first session. Save your previous HTML, CSS and Mod script before replacing them. Keep the same three versions together. No game, character, token, handout or rulebook data is required to install the sheet.

## Choose a mode

| | Standard | Enhanced |
|---|---|---|
| Install | HTML and CSS | HTML, CSS and one copy of the STA Mod |
| Roll | Character, Supporting, NPC, ship, assist and local extended task | Crew and NPC tasks, station actions, ship assistance, defense and damage review |
| Track | Each sheet keeps its own settings. The GM manages shared values manually. | A character named `STA-Control` shares pools, scene traits and six extended tasks. |
| Start | Leave **Enhanced mode** unchecked | Check **Enhanced mode** on every participating sheet, including existing characters |

Standard needs no Mod once installed. Both in-game modes use the same custom sheet.

## Install and check a character

1. In **Game Settings**, select **Custom** for the character sheet. Paste the whole of `src/sheet.html` into **HTML Layout** and `src/sheet.css` into **CSS Styling**. Use the [modern sheet editor with Legacy Sanitization off](https://wiki.roll20.net/Use_Custom_Character_Sheet). The sheet uses IDs, linked labels and jump links.
2. Save, reload the tabletop and create or open a Journal character. Open its **Character Sheet**. The editor preview alone cannot verify a roll. Assign the character to its player under **Can Be Edited & Controlled By**.
3. Leave **Enhanced mode** off. On **Character**, enter the ratings and use the **Roll** link. Select two dice, an attribute and department in the Roll Console, check the difficulty, and click **Roll**. The chat card should show the correct target, individual dice, successes and complications. **Public Roll** shares the result. When unchecked the roll goes to the GM and is visible to its sender.
4. Use **Supporting** on a separate crew character. It shares the character's ratings, talents and rolls and adds its own appearance and development records. Only use the same journal character for different tabs of the same person or ship.

In Standard, set the total dice manually. Use **Assist** once per helper and count their successes only if the leader scored a success. Roll ship assistance from the Starship tab. The GM records any pool changes, mission effects and damage. Expand **Extended Tasks** to use the local progress track.

## Enable Enhanced mode

1. Create exactly one active journal character named **STA-Control**. Select **GM Sheet** and keep edit access GM-only. Set Momentum, Threat, Difficulty and Complication Range. A range of 1 means only a 20 complicates. A range of 3 means 18–20.
2. In [Mod Scripts](https://help.roll20.net/hc/en-us/articles/360037256714-Introduction-to-Mod-Scripts), add a script or replace the existing STA script with `src/api-script.js`. Disable previous copies. Save and wait for `STA: live updates enabled.` followed by the sandbox ready message. The earlier `STA: script loaded.` line only confirms that startup began.
3. Enable **Enhanced mode** on the tracker and each participating character, ship and NPC. The switch changes the controls on that sheet. It does not install or disable the campaign Mod.
4. As GM run `!sta-syncpool` in chat. Confirm the whispered totals. Run `!sta-traitsync` and `!sta-bridge --sync` after importing sheets. Use **Sync** on active GM tasks. Give players control of their own crew. Keep vessels and NPCs GM-controlled.
5. Test a normal task and a one-die assist as a player. Purchased dice spend Momentum or add Threat on a valid primary roll. Check **Focused?** when a focus applies. Bank unspent Momentum on the GM Sheet after players decide their spends. The chat card reports the amount earned.

### Quick installation check

As the GM, send `!sta2d20-test --attr 9 --dept 3` once in the test game. Expect a single private **DEBUG TEMPLATE** card with a target of **12** and two d20 results. Neither pool should change. A missing or unformatted card calls for checking the Mod console and sheet HTML. Duplicate cards call for checking whether two copies of the Mod are enabled. Continue with the [live sandbox checklist](#live-sandbox-checklist) to test real character permissions and shared state.

### Upgrading a campaign

1. Finish pending rolls and defenses before restarting the Mod. Copy the game, save the previous source files and note the current pools, assignments and task progress.
2. On the copy, repeat [the custom sheet installation](#install-and-check-a-character) with the new HTML and CSS. For Enhanced, replace the existing script with the matching Mod from the same ZIP. Reuse the existing `STA-Control` and check the mode on existing records.
3. After startup, repeat the [Enhanced sync steps](#enable-enhanced-mode) if applicable. Reopen an existing officer and ship, compare the saved values, and test a roll. Check the items below before updating the original game.

- The first Mod start imports eligible boarding and slot records. Check each station. Where two characters share a name, clear an ambiguous assignment on the ship and have the correct officer reclaim the seat. Make changes through the ship or **Board a Ship**.
- Review existing extended tasks before clicking **Apply BT**. Older saves can record a reached breakthrough without recording whether its effect was already applied. Once applied in this version, the same effect cannot be applied twice. Use **Clear** only when resetting a slot for a new task.
- Resolve pending defenses before saving the Mod again. A [sandbox restart](https://help.roll20.net/hc/en-us/articles/360037772773-Mod-Scripts-Advanced-Use-Guide) clears in-memory defense requests. Check outstanding rolls and costs before retrying after any interruption.

## Set up a ship encounter

1. On **Starship**, enter Scale, Systems and Departments. Verify the calculated maximum defense and Resistance, then set current defenses, raised status and Reserve Power for the scene. Enable polarized plating where applicable. Set up at least one named energy or torpedo entry with a positive base damage.
2. Select **Player-Crewed Ship**, tick **Allow PCs to board this ship** and enable the desired roles in **Configure Bridge**. Each player uses **Board a Ship**, then claims a numbered station under **Ship Operations**. Duplicate roles work. Roll from the acting officer's sheet when several officers share a role.
3. For the opposition, select **NPC Vessel** and a crew quality. Zero manual crew ratings use the quality defaults. Mark valid opponents **Visible to players**. Boarding and target visibility are independent. A GM can also target a boardable player ship by its unique journal name.
4. Set **Range Band** in **Combat Status**. Leave station difficulty and complications at their defaults for automatic values. Overrides persist until cleared or a new scene starts. **Ship assistance** defaults to the existing one-success cap. Choose **Core · ship focus** for double successes on eligible ship dice. Both settings require the lead roller to score a success first.
5. For **Create Trait**, choose the officer's console pair first and select a ship pair if appropriate. The GM records the resulting trait. Command and Navigator **Assist** roll one die per ally. **Direct** pays one Momentum for a player ship and rolls the assisting die. Resolve the ally's action separately.
6. Tactical **Prepare** can raise or lower defenses and arm or disarm the ship. Conn **Prepare** sets up Ram or Warp separately. For Ram, set Primary Target, range and collision zones. For **Damage Control**, first select the system under Repairs. A patch restores use and leaves the breach count in place.
7. Use **Fire** or **Override**, choose an entry and a target, then confirm. With an active defense, the defender rolls first. NPC defense is automatic. The GM can resolve an unavailable defense unopposed or cancel the attack. A targeted hit produces a private GM prompt. **Apply** accepts it, **Adjust** changes damage before Resistance or the system, and **Dismiss** discards it. Each prompt works once and expires after 30 minutes.
8. Use **New round** on each participating ship for round effects and NPC system usage. **New scene** also restores the defense track and player ship power, clears pending actions, preparation, roll overrides and temporary effects, and preserves breaches. Set raised and armed status to suit the new scene.

**GM decisions still matter.** Record initiative, movement, trait effects, talent exceptions, rerolls, Momentum spends, final task progress, Shaken consequences and unusual damage effects at the table. Use **Apply incoming damage** for additional hits. If editing current defenses directly, resolve any breach location manually. A player aboard can toggle ship readiness and clear effect badges. Those changes appear in chat.

## Optional talent search

Manual entry on **Talents** works without a library. For a personal library put a JSON array in GM Notes of a handout named `STA2e Talents DB`. For multiple arrays, use numbered names such as `STA2e Talents DB 1` and `STA2e Talents DB 2`. Run `!sta2e-talent --reload` as GM. Players can search and read these records through the Mod. Include only content intended for them.

## Live sandbox checklist

Run this in a separate Roll20 game with a GM and two player sessions. Check a fresh character and a copy of an existing crew. Repeat a roll and a tab switch in Chrome and Firefox.

- [ ] Standard works with no Mod enabled. Private and public task cards reach the intended people. Supporting, NPC, ship and extended task totals display.
- [ ] Enhanced shows one result per click. GM-only commands are rejected for a player. Hidden Threat and unrevealed notes stay private.
- [ ] Both players board and claim separate slots with the same role. Distinct ratings and focus settings follow each officer. Leave, transfer, rename and reopen a sheet.
- [ ] Buy a die. Cancel a second attempt with insufficient resources. Verify costs and selections. Activate a task, cross a breakthrough, apply once and complete it.
- [ ] Fire with a player defender and an NPC defender. Cancel a pending attack. Confirm one successful hit, reject a duplicate and check both crew mirrors.
- [ ] Cross a shield threshold, resolve Shaken, spend and regain power, patch a breach and start a new round and scene. Reopen the sheets and restart the sandbox to check persistence.
- [ ] Check the Mod console for errors and verify all three files come from the same build before updating the campaign.
- [ ] With a seated officer, restart the sandbox twice. After each restart, check that no assignment warnings appear. Reopen the officer, use the Station link and roll a station action. Verify the title is visible below the navigation, the same seat remains active, and a single card uses the expected officer and ship targets.
