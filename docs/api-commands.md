# STA Mod commands

Use these in Enhanced mode. The sheet buttons supply character IDs automatically. In macros, replace angle-bracket placeholders with Roll20 IDs. The sender must control the acting character or be the GM. The Mod checks the assigned seat for station actions.

## Rolls

- `!sta2d20-pair --charid <pc> --attr control --dept engineering` rolls the officer's ratings against the GM defaults.
- Add `--assist 1` for one die, `--extask 1` for task 1 or `--shipsys sensors --shipdpt science` for a boarded ship's assist. The ship die counts only after a lead success.
- `--d3 mom --d4 thr --d5 none --bonus 1` spends one Momentum, generates two Threat and adds one bonus die. Primary pools cap at five dice. Extra selections clear after a committed primary roll. Assists leave them untouched.
- `--public 1`, `--focus 1`, `--diff 2` and `--comp 3` set visibility, focus, difficulty and complication range. A natural 1 counts twice. With focus, other rolls up to the department rating also count twice. Complications are independent of successes.
- `--npcdice 2` through `--npcdice 5` use the GM's NPC character with the NPC tab selected. Track any optional NPC dice costs manually.
- `!sta2d20-test --attr 9 --dept 3` exercises the chat template using numeric ratings.

## GM and talent commands

| Command | Effect |
|---|---|
| `!sta-pool --charid <tracker> --type mom --delta 1` | Adjust Momentum. Use `thr` for Threat and negative deltas to spend. |
| `!sta-syncpool` | Republish the current tracker values and whisper totals to the GM. |
| `!sta-traitsync` | Refresh the public scene trait list. |
| `!sta-extask --syncbar 1` | Rebuild the progress bar and sync one of six slots. Use `--sync 1` to copy only. |
| `!sta-extask --applybt 1 2` | Apply the second breakthrough on task 1 once. |
| `!sta-extask --complete 1` | Hide the task from players. `--clear 1` resets its data. |
| `!sta2e-talent --reload` | Rebuild the optional talent library. Use `--debug` to inspect it. |

Players can use `!sta2e-talent --charid <pc> --find --q <text>`, `--list` or `--apply --id <id> --slot auto`. Explicit slots 1–6 replace the previous entry. Search filters include `--dept`, `--species`, `--tags`, `--type` and `--eligible 1`.

## Boarding and stations

- `!sta-bridge --ships --charid <pc>` opens the picker. `--board --ship <id-or-unique-name> --charid <pc>` joins a boardable ship.
- `!sta-bridge --claim --slot 2 --charid <pc>` claims an enabled numbered slot. Use `--unclaim` to leave a seat or `--disembark` to leave the ship. Both take `--charid <pc>`.
- `!sta-bridge --charid <pc> --state defense` toggles defenses. Other keys are `weapons` and `reserve`. Use `--clearround` for round effects and `--clearbuffs` to include one-shot badges. The GM can refresh all ships with `!sta-bridge --sync`.
- `!sta-ship-action --shipid <ship> --charid <pc> --action sensors_sensor_sweep` uses the assigned officer. The GM may omit `--charid` for a ship with a single matching officer or an NPC vessel. `--override 1` adds the displayed difficulty penalty for eligible major actions.
- `!sta-prepare --charid <pc> --for ram` prepares Conn for Ram. Use `warp` for Warp. Use `--action tactical_prepare --ready raise|lower|arm|disarm` on a station command for Tactical.
- `--action ops_reroute_power --system sensors` readies a boost. `--action ops_damage_control` uses the ship's selected repair target. Leave difficulty prompts blank for automatic values.
- `--action prepare_fire` opens the picker. The confirmation button submits `tactical_fire` with its weapon, target slot and override. The GM ship button uses `--weapon 1 --target <unique name>`. Use the generated chat buttons for defense and damage. Requests are single-use and expire in 30 minutes.

## GM ship controls

- `!sta-damage --shipid <ship> --amount 6 --system sensors` applies incoming damage before Resistance. Supported system keys are `comms`, `computers`, `engines`, `sensors`, `structure` and `weapons`. Optional `--qualities` recognizes Piercing, Dampening, Depleting, Devastating and High Yield. Resolve other effects manually.
- `!sta-new-round --shipid <ship>` and `!sta-new-scene --shipid <ship>` act on one ship. Omit the ship argument to use the selected ship tokens. The typed scene command acts immediately. The sheet button asks for confirmation.

See [the setup and play guide](roll20-setup.md) for upgrades and the tabletop checklist.
