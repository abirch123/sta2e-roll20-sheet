# Sheet Architecture

## Character Sheet Types

| Type | Purpose | Key Attributes |
|------|---------|----------------|
| PC | Player character | All 6 attributes, disciplines, focuses, talents |
| Supporting | Player-controlled relief crew | Shared ratings, appearance count, Crew Support, development log |
| Starship | Ship sheet | Systems, departments, crew support |
| NPC | Adversary/NPC | Stress, attacks, special abilities |
| GM Tracker (STA-Control) | Pool management | Momentum, Threat, Complication Range, Extended Tasks |

## Attribute Naming Convention

The HTML field name uses `attr_`. Worker and Mod calls omit the prefix.
- `attr_control`, `attr_daring`, `attr_fitness`, `attr_insight`, `attr_presence`, `attr_reason`
- `attr_command`, `attr_conn`, `attr_engineering`, `attr_medicine`, `attr_science`, `attr_security`
- `attr_gm_momentum`, `attr_gm_threat`, `attr_gm_comp_range`

## Roll modes and saved data

The sheet opens in Standard mode. The checkbox `attr_sta_enhanced` changes which controls are visible per journal character. The worker handles local `act_sta_*` actions using `startRoll`, `finishRoll` and the `stanative` template. The Enhanced controls send chat commands to the Mod and use the `sta` template. Both modes use the same character, ship and talent fields. Local extended tasks live in `sta_ext_*` separately from the six shared slots.

The unique active GM-controlled `STA-Control` character holds pool values and task records. The Mod checks the Roll20 sender on each command. The interface mode, current tab, typed character ID and local mirrors grant no permissions. `!sta-syncpool` refreshes the public fields. Hidden Threat uses a placeholder and a zeroed player mirror. Inactive tasks, hidden scene details and unrevealed notes are cleared from player fields. A breakthrough may be reached before the GM applies its effect. The Mod saves each applied flag until the task is cleared.

The optional talent library is cached in Roll20 state. Refresh it with `!sta2e-talent --reload`. Manual entry needs no handout.

## Source Files

- `src/sheet.html` — Canonical Roll20 sheet HTML
- `src/sheet.css` — Canonical Roll20 sheet CSS
- `src/api-script.js` — Canonical Roll20 API script
- Git restore tags provide rollback points instead of duplicate in-repo source trees

## Bridge System Architecture

The bridge station system is split between a starship-sheet source of truth and mirrored PC-sheet attributes.

- The starship sheet owns ship state such as bridge slot assignments, defenses, weapons armed, reserve power, resistance, shaken, breaches, and ship talents.
- The Mod stores boarding by PC ID in `state.sta2eBridgeRoster`. It imports eligible legacy boarding records once. Each of 13 configurable seats stores the assigned character ID alongside the display name. Ambiguous legacy names require clearing the seat and claiming it again.
- A station command from an officer carries `--charid` and `--shipid`. The server verifies ownership and seat. A GM can use the ship sheet directly for NPC vessels or an unambiguous crew assignment. The PC's `bridge_*` fields display the result.
- `syncBridgeMirrors(shipId)` in `src/api-script.js` is the central fan-out point. It reads ship-side attrs and writes the mirrored values to every PC currently boarded on that ship. Mirrors include: slot assignments, systems/departments, shields/defense, combat effects, breaches (pips + notes), talents, ship profile (name, class, registry, scale, crew support, small craft, traits, weapons, mission profile), repair status (per-system status/repairing/team + breach notes), and tactical positioning (primary target, range/zone, probe zone, environment traits, conn position note, targeting solution target). It also handles station-aware ops tab auto-selection.
- `clearBridgeData(pcId)` resets all mirrored bridge data when a PC disembarks or moves to a different ship, including overview, repair, tactical attrs and `bridge_ops_tab`.
- The starship sheet worker also computes canonical defense attrs on the ship sheet itself: `starship_defense_uses_hull_plating`, `starship_defense_label_short`, and `starship_defense_display_max`.
- The API mirror reads those canonical attrs first so bridge mirrors do not drift when Roll20 updates raw checkbox attrs and worker-derived attrs in different orders.

## Ship Operations Tabs

The PC bridge view is organized under a collapsible **SHIP OPERATIONS** section with three CSS-only sub-tabs controlled by root-level radio inputs (`attr_bridge_ops_tab`).

### Bridge Tab (default)
Overview/identity view: the 13-slot bridge visual showing who is at each station, plus a ship identity panel displaying name, class, registry, scale, crew support, small craft, traits, weapons loadout, and mission profile. All data is read-only, mirrored from the starship sheet.

### Damage & Repair Tab
Per-system damage grid showing breach pips, destroyed/repairing status pills, repair status text, assigned repair team, and per-system breach notes. Also includes a general damage notes field. All fields are read-only spans or CSS-driven pills (hidden checkbox + sibling pattern — no disabled inputs). The per-system breach notes (`bridge_ship_breach_[sys]_note`) were mirrored by the API since the breach system was built but were first rendered here.

### Tactical Tab
Combat positioning data: primary target, range/zone, probe zone, conn position note, targeting solution target, and environment/zone traits. Active combat effects (evasive, modulate shields, etc.) are not duplicated here — they remain in the ship status bar above.

### Station-Aware Auto Tab Selection
`getDefaultBridgeOpsTabForRole(role)` maps station roles to default tabs:
- comms, ops → Damage & Repair
- conn, nav, sensors, tactical → Tactical
- command, xo, none → Bridge

Auto-selection only fires when the mapped tab bucket changes (e.g., conn→comms triggers a switch, but conn→sensors does not). Manual tab changes persist until the next station transition.

## Bridge Ship Status Bar

The PC bridge view includes a compact ship-status bar with six sections:

1. Defense track (`SHIELDS` or `HULL PLATING`) with current / max
2. Defense `UP/DOWN`
3. Weapons `ARMED/OFFLINE`
4. Reserve Power `AVAILABLE/SPENT`
5. Resistance and `SHAKEN`
6. Active combat-effect badges plus `CLR ROUND` / `CLR ALL`

The display is mirrored from the starship sheet, then locally normalized by a PC-sheet worker so the UI stays correct even if Roll20 delivers attributes out of order.

### Defense Label and Max Logic

- Default label is `SHIELDS`.
- If `attr_starship_uses_hull_plating` is checked, the display label becomes `HULL PLATING`.
- If `Shields Max = 0` and `Structure > 0`, the bridge display also falls back to `HULL PLATING` automatically and uses `Structure` as the displayed max defense value.
- This matches the STA2e `Polarized Hull Plating` rule: ships without deflector shields use their hull as the defense track instead.
- To avoid stale PC labels, the bridge mirror no longer infers mode from the current PC label text. The source of truth is the starship-side canonical defense attrs, mirrored into `bridge_ship_uses_hull_plating`, `bridge_ship_defense_label_short`, and `bridge_ship_shields_max`.

### Defense Up/Down Logic

- Normal shields show `UP` only when `starship_shields_raised = 1` and current shields are above `0`.
- Hull plating is different: it can have remaining points while still being `DOWN`, so the displayed `UP/DOWN` state follows only `starship_shields_raised`.
- The mirrored PC attrs involved are `bridge_ship_shields_current`, `bridge_ship_shields_max`, `bridge_ship_defense_label_short`, `bridge_ship_shields_raised`, and `bridge_ship_defense_up`.

## Player-Side Ship State Buttons

The bridge status bar is not read-only. The PC sheet exposes live buttons for:

- defense up/down
- weapons armed/offline
- reserve power available/spent
- clear round-duration combat effects
- clear all tracked combat-effect indicators

Each button sends `!sta-bridge --charid @{character_id} --state defense|weapons|reserve`.
The clear controls send `!sta-bridge --charid @{character_id} --clearround` and `!sta-bridge --charid @{character_id} --clearbuffs`.

The PC sheet also binds hidden checkbox attrs for bridge booleans such as `bridge_ship_uses_hull_plating` and `bridge_ship_shields_raised` so Roll20 sheet workers and CSS see the same state the API wrote.

The API flow is:

1. Resolve the acting PC and the ship they are boarded on
2. Toggle or clear the ship-side attribute(s) on the starship sheet
3. Call `syncBridgeMirrors(shipId)` to push the new state to every boarded PC
4. Post a public `STA Bridge` chat message so the table sees the change

This makes the ship sheet remain canonical while still allowing players to operate common ship-state controls from their own bridge view.

## Combat-Effect Mirrors

The bridge status bar mirrors seven ship combat-effect attrs into PC-facing `bridge_ship_*` flags:

- round-duration: `evasive_active`, `defensive_fire_active`, `modulate_shields_active`, `attack_pattern_active`
- one-shot: `calibrate_weapons_ready`, `targeting_solution_ready`, `calibrate_sensors_ready`

Those mirrored flags drive badge visibility entirely through hidden checkbox inputs plus CSS sibling selectors. This keeps the bridge display read-only while still reacting to API-written attrs reliably in Roll20.

## Station rolls

`resolveActor` selects the officer, including XO or an eligible override. `prepareShipTask` checks system state, preparation, range and the specific action. `planRoll` and `planCosts` calculate dice and shared costs without spending anything. `commitRoll` consumes the validated resources and one-shot settings. Success callbacks apply repairs, power recovery, shield regeneration and hit proposals.

The officer's Public Roll and Focused controls persist across rolls. NPC vessel rolls use crew quality or positive manual ratings, count as focused and go to the GM. Ship assistance defaults to one success, with an explicit ship focus option. It contributes only on a lead success. Command and Navigator Assist use the selected officer pair. Direct uses Control and Command. These single-die rolls leave purchases queued for the next primary roll.

## Fire and defense

Both Tactical and Override Fire use the same picker on a crew sheet. `prepare_fire` reads up to four configured weapon entries and six visible targets. Energy and torpedo entries require positive base damage. The Mod stores the selected weapon slot and remaps the previous target by ID. `bridge_fire_modal_show` controls the overlay and `bridge_fire_override` carries the penalty. Disembarking clears the picker.

`tactical_fire` validates the selected slot or explicit target again. A unique name or Primary Target can be used from the GM's ship sheet. **Visible to players** controls player targeting. **Allow PCs to board** controls boarding and also lets a GM target the crew's ship. If there are no visible opponents, a player can roll a shot for manual resolution.

Evasive Action and Defensive Fire produce a one-use defense request in sandbox memory. The Mod whispers the assigned defenders and gives the GM options to proceed unopposed or cancel. NPC defense runs immediately. The original action is rechecked before commitment. The defense result supplies the opposed difficulty unless a GM override is set. A sandbox restart clears pending defenses.

## Damage and recovery

Successful targeted hits enter `state.staDamage.pending`. The GM can accept, change or dismiss each proposal once. Pending hits and defenses expire after 30 minutes or when a participating ship starts a new scene. The hit handler applies Resistance and selected qualities, tracks crossings below half and quarter and depletion, reopens patches and records damage. Manual edits flag thresholds without inventing a hit location.

New round clears round effects and NPC system uses. New scene restores the defense track and player Reserve Power and clears temporary readiness, pending actions, roll overrides, Shaken and attempts. Existing breaches and repairs persist. See [the operating guide](roll20-setup.md) for GM decisions and [the command reference](api-commands.md) for syntax.
