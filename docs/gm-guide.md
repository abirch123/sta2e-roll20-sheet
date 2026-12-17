# GM guide • Running a session

Open **GM Sheet** on a separate GM record. Use the links across the top to jump to [Pools](#pools), [Traits](#traits), [Turns](#turns) or [Tasks](#tasks). On the vessel’s **Starship** page, use **Combat** for round and scene resets and **Breach** for incoming damage.

## Before players join

| Your game | How to prepare |
| --- | --- |
| Free/Plus companion | Choose **New record** for the GM tracker. Keep it in your browser. Share public information in chat and ask players to update their own records. Export the tracker privately after play. |
| Pro/Elite Standard | Create a GM-only Roll20 character. Leave Enhanced mode off. Tell players the difficulty and complication range for each roll. Track shared values yourself. |
| Pro/Elite Enhanced | Follow [installation](roll20-setup.md#enable-enhanced-mode). Use exactly one active **STA-Control** character. Keep journal visibility and control GM-only. Enable Enhanced mode there and on participating records. Give players control of their officers. Keep ships and NPCs under GM control. |

**Enhanced check.** Send `!sta-syncpool` as GM. Check the whispered totals against the tracker. Have one player roll and verify a single card appears. Confirm private rolls from a second account before using real secrets. Choosing the GM Sheet tab alone does not restrict access to a record.

## Pools

1. Set **Difficulty** and **Complication Range** before calling for a roll. For example, Difficulty 2 needs two successes. Range 2 means 19 and 20 can complicate, even on a successful task.
2. Announce the applicable ratings and agree on focuses. Count assist successes only when the leader gets at least one success.
3. Resolve complications and agree on spends. Bank the remaining earned Momentum, up to six. For example, three successes at Difficulty 2 leave one Momentum. If the crew spends it immediately, leave the bank unchanged.

**Enhanced.** Purchases on a committed primary roll already change the pools. Use **+ Mom**, **- Mom**, **+ Thr** and **- Thr** for other adjustments. Check **Hide (show ?)** to mask the player-facing Threat total. Verify the display on a player sheet. Account for optional NPC dice costs manually.

**Standard and companion.** Record purchases and earnings yourself. Announce the public totals. In the companion, send the copied command once and score the actual chat dice. **Roll locally** generates a different roll.

## Traits

Use one of eight slots. Enter a short summary, who or what it affects, and when it expires. Put clues intended for players in **Public Note** and private details in **GM Note**. Apply the effects to play yourself.

In Enhanced mode set visibility **before** ticking **Active**. Active edits can reach players immediately.

| Hidden | Unknown | What players see while active |
| --- | --- | --- |
| Off | Either | Summary, affected subject, target, duration and public note |
| On | Off | No entry |
| On | On | An Unknown placeholder with polarity. Choose Neutral if the color would give away the clue. |

For example, start a concealed fault with both boxes checked. When the crew identifies it, review the public fields and clear **Hidden**. Untick **Active** when it expires. Use **Sync** if a player still sees the old list. In manual play, announce only the details you want to reveal.

## Turns

Use **Conflict Tracker** for personal or ship conflicts. Enter both sides’ turn totals, set **Round**, **Turn (Index)** and **Side Acting**, and record who has acted in **Initiative Notes**. Increment the appropriate **Used** count after each turn. At the next round reset the used counts and update the acting side. The tracker does not advance ship effects.

## Tasks

Use one of six slots. In manual play, tell players the visible task values, record final progress and apply breakthroughs yourself. In Enhanced mode try this example in a spare slot.

1. Enter **Restore communications**, Progress **0**, Max **8**, Difficulty **2**, Resistance **1**. Choose **Auto** for breakthrough positions at 4 and 6. **Manual** lets you choose up to six positions. Switching back to Auto replaces custom positions.
2. Set **BT1 +Res** to **-1**. Add a BT1 public note such as “The relay responds.” Leave **Display Always** off to withhold it until reached. Use **Comp Track** if you want to record complications separately.
3. Mark **Active** and click **Sync**. Have a player select the task under **Extended Tasks** and roll. Resolve the result and enter the agreed **Progress** on the GM record.
4. At progress 4, check that BT1 is reached and its note appears. Click **Apply BT1** once to reduce Resistance to 0. Reaching the marker reveals the note. Applying it changes the ratings. Avoid clicking early because Apply also marks it reached.
5. Use **Complete** to remove the task from player sheets and retain the GM record. **Clear** resets the slot for reuse. Save any notes you need first.

## Ship combat

- **Before initiative** — On each Starship check current defenses, raised status, weapons, power, targets and range. In Enhanced mode enable boarding and seats for the crew ship. Ask each officer to board, claim a seat and verify **Station**. See [ship setup](roll20-setup.md#set-up-a-ship-encounter).
- **When firing** — Confirm the weapon and target. For an opposed attack, wait for defense. NPC defense is automatic. If a player is unavailable, decide whether to cancel or resolve unopposed.
- **On a hit** — In the private GM prompt, **Apply** accepts the hit, **Adjust** changes the amount before Resistance or the system, and **Dismiss** discards it. Use **Apply incoming damage** for a separate hazard or manual hit. Entering the same hit there would count it twice.
- **After the exchange** — Check breaches and resolve Shaken. Set the repair target before Damage Control. A patch restores use while the breach remains.
- **At round end** — Use **New round** per participating ship. At a scene change, finish outstanding requests first. **New scene** clears pending actions and temporary effects, restores defenses and player ship power, and preserves breaches. Review readiness, traits and tasks for the next scene.

The automated prompts and ship resets require Enhanced mode. In manual play, call for the rolls, compare results and record the corresponding changes on each ship.

## If something stalls

| Symptom | GM action in Enhanced mode |
| --- | --- |
| No result or duplicate cards | Check for exactly one enabled STA Mod, matching files and the live updates message. Run the [installation check](roll20-setup.md#quick-installation-check). |
| Shared values look stale | Check the exact tracker name and mode switches. Run `!sta-syncpool`, `!sta-traitsync` or `!sta-bridge --sync` for the affected panel. Use **Sync** on the affected task. |
| A station action is denied | Check character control, boarding and the numbered seat on the vessel. Resolve duplicate names and have the officer reclaim the seat. |
| A chat button stopped working | Requests are single-use and expire after 30 minutes. A sandbox restart loses pending defenses. Check the chat log, costs and ship state before repeating anything. |

[Page guide](character-types.md) · [Installation and live checks](roll20-setup.md) · [Enhanced command reference](api-commands.md)
