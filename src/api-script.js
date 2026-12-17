/*
====================================================================
STAR TREK ADVENTURES 2e (ROLL20) API SCRIPT
====================================================================
What this script does:
1) Handles the !sta2d20-pair command from the character sheet roll button.
2) Reads selected Attribute + Department (and their numeric values) from the sheet.
3) Applies optional extra-dice purchases (Momentum spend or Threat generation).
4) Enforces table-wide Momentum/Threat by updating the character named "STA-Control".
5) Rolls 2–5 d20 and outputs a styled Roll20 roll template: &{template:sta}

Key conventions used across the project:
- Player character sheets store values like: attr_control, attr_engineering, attr_buy_die3, etc.
- The GM/Tracker sheet is a character named exactly: "STA-Control"
  with attributes: gm_momentum, gm_threat, gm_comp_range (complication range).

Notes:
- This file is pure Roll20 API sandbox JavaScript (not a sheet worker).
- Keep changes additive and test with !sta2d20-test to validate template output.
====================================================================
*/

////////////////////////////////////
/// INITIALIZATION ///
////////////////////////////////////
// Roll20 replays stored attributes while the sandbox loads. These are not
// user edits. Reconcile the complete campaign before accepting edit events
// or requesting sheet workers (the character may not yet be available).
let staLive = false;

function onAttributeEdit(handler) {
  function forward(attr, prev) {
    if (!staLive) return;
    const id = attr.get("_characterid") || attr.get("characterid");
    if (id && getObj("character", id)) handler(attr, prev, id);
  }
  on("add:attribute", forward);
  on("change:attribute:current", forward);
}

on("ready", () => {
  staLive = false;
  log("STA: script loaded.");
});

////////////////////////////////////
/// UTILITY: PARSE ARGUMENTS ///
////////////////////////////////////
// Parses command arguments from chat messages
// Splits on "--" and creates key-value pairs
// Example: "!command --attr control --dept command" becomes {attr: "control", dept: "command"}

function parseArgs(content) {
  const parts = content.split(/\s+--/).slice(1);
  const out = {};
  parts.forEach((p) => {
    const [key, ...rest] = p.split(/\s+/);
    out[key] = rest.join(" ").trim();
  });
  return out;
}


////////////////////////////////////
/// UTILITY: GET PLAYER DISPLAY NAME ///
////////////////////////////////////
// Roll20 msg.who often includes "(GM)" or other decorations and may not be a valid /w target.
// Use msg.playerid to get the real player display name for whispering.

function getPlayerDisplayName(msg) {
  const p = getObj("player", msg.playerid);

  const dn = p
    ? (p.get("displayname") || p.get("_displayname") || "")
    : "";

  const fallback = (msg.who || "").replace(/\s*\(GM\)\s*$/, "");

  return String(dn || fallback || "")
    .replace(/\s*\(GM\)\s*$/, "")
    .trim();
}

function whisper(msg, text) {
  const name = getPlayerDisplayName(msg) || "GM";
  sendChat("STA 2d20", `/w "${name}" ${text}`);
}

// Roll buttons and typed chat commands share the same API. Trust the sender
// supplied by Roll20, never a character name, tab, or ID in the command.
function isRoll20GM(msg) {
  return !!(msg && msg.playerid && typeof playerIsGM === "function" && playerIsGM(msg.playerid));
}

function canControlCharacter(msg, id) {
  const character = id && getObj("character", id);
  if (!character || !msg || !msg.playerid) return false;
  if (isRoll20GM(msg)) return true;
  if (character.get("name") === "STA-Control" || character.get("archived")) return false;
  return String(character.get("controlledby") || "").split(",")
    .some((owner) => owner.trim() === "all" || owner.trim() === msg.playerid);
}

////////////////////////////////////
/// UTILITY: GET CHARACTER ATTRIBUTE ///
////////////////////////////////////

// Roll20 may omit untouched fields. getAttrByName cannot reliably resolve
// defaults shared by the personnel file and the blank NPC inputs.
const STA_OFFICER_DEFAULTS = {
  control: 8, daring: 7, fitness: 7, insight: 7, presence: 8, reason: 8,
  command: 2, conn: 1, security: 2, engineering: 2, science: 4, medicine: 2
};

function getIntAttr(charId, name, fallback) {
  const a = findObjs({ type: "attribute", characterid: charId, name })[0];
  if (!a) {
    if (!Object.prototype.hasOwnProperty.call(STA_OFFICER_DEFAULTS, name)) return fallback;
    const character = getObj("character", charId);
    if (!character || character.get("name") === "STA-Control") return fallback;
    const type = getTextAttr(charId, "sheet_type", "character");
    return ["character", "supporting", "talents"].includes(type) ? STA_OFFICER_DEFAULTS[name] : fallback;
  }
  const v = parseInt(a.get("current"), 10);
  return Number.isFinite(v) ? v : fallback;
}

function getTextAttr(charId, name, fallback = "") {
  const a = findObjs({ type: "attribute", characterid: charId, name })[0];
  if (!a) return String(fallback == null ? "" : fallback);
  const value = a.get("current");
  return String(value == null || value === "" ? (fallback == null ? "" : fallback) : value);
}

////////////////////////////////////
///// UTILITY: SET CHARACTER ATTRIBUTE /////
////////////////////////////////////
// Creates the attribute if it doesn't exist, then sets it

function getOrCreateAttr(charId, name, defaultValue = 0) {
  let a = findObjs({ type: "attribute", characterid: charId, name })[0];
  if (!a) {
    a = createObj("attribute", {
      characterid: charId,
      name,
      current: defaultValue
    });
  }
  return a;
}

function setIntAttr(charId, name, value) {
  const v = parseInt(value, 10);
  setTextAttr(charId, name, Number.isFinite(v) ? v : 0);
}

function setTextAttr(charId, name, value) {
  const current = String(value == null ? "" : value);
  const attr = getOrCreateAttr(charId, name, staLive ? "" : current);
  if (String(attr.get("current")) === current) return;
  // Open sheets need the worker relay during play. Startup already computes
  // the derived fields and must not ask workers to read partial records.
  if (staLive) attr.setWithWorker({current});
  else attr.set("current", current);
}

////////////////////////////////////
/// TALENTS: DB LOADER + HELPERS ///
////////////////////////////////////

const TALENTS_HANDOUT_PREFIX = "STA2e Talents DB"; // supports: "STA2e Talents DB", "STA2e Talents DB 1", "STA2e Talents DB 2", etc.

function stripHtml(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/\r\n/g, "\n")
    .trim();
}

// Roll20 stores handout notes as percent-encoded HTML-ish editor text.
// We strip HTML then decode common percent encoding safely.
function decodeEditorText(raw) {
  const stripped = stripHtml(raw);
  try {
    // Replace lone % with %25 so decodeURIComponent doesn't throw on stray percents.
    const safe = stripped.replace(/%(?![0-9A-Fa-f]{2})/g, "%25");
    return decodeURIComponent(safe);
  } catch {
    return stripped;
  }
}

function talentDebugWhisper(msg, html) {
  const name = getPlayerDisplayName(msg) || "GM";
  sendChat("STA Talents", `/w "${name}" ${html}`);
}

function clearTalentCache() {
  if (state && state.__STA2E_TALENTS_DB__) delete state.__STA2E_TALENTS_DB__;
  if (state && state.__STA2E_TALENTS_DB_META__) delete state.__STA2E_TALENTS_DB_META__;
}

function _pickHandoutText(h, done) {
  h.get("gmnotes", (gmnotes) => {
    h.get("notes", (notes) => {
      const gmRaw = String(gmnotes || "");
      const nRaw = String(notes || "");
      const pick = gmRaw.trim() ? gmRaw : nRaw;
      done({
        name: h.get("name"),
        gmLen: gmRaw.length,
        nLen: nRaw.length,
        picked: pick
      });
    });
  });
}

function _collectTalentHandouts() {
  const all = findObjs({ type: "handout" }) || [];
  const re = new RegExp("^" + TALENTS_HANDOUT_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:\\s+(\\d+))?$");
  const matches = [];

  all.forEach((h) => {
    const nm = String(h && h.get("name") ? h.get("name") : "");
    const m = nm.match(re);
    if (!m) return;

    const n = m[1] ? parseInt(m[1], 10) : 0; // base handout sorts first
    matches.push({ h, nm, n: Number.isFinite(n) ? n : 0 });
  });

  matches.sort((a, b) => a.n - b.n);
  return matches.map((x) => x.h);
}

function safeIdFromName(name, idx) {
  const base = String(name || "").trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (base ? base : "talent") + "_" + String(idx || 0);
}

function parseRequirements(reqText) {
  const out = {};

  const text = String(reqText || "").trim();

  const map = [
    ["Control", "Con"],
    ["Daring", "Dar"],
    ["Fitness", "Fit"],
    ["Insight", "Ins"],
    ["Presence", "Pre"],
    ["Reason", "Rea"],
    ["Command", "Com"],
    ["Conn", "Conn"],
    ["Security", "Sec"],
    ["Engineering", "Eng"],
    ["Science", "Sci"],
    ["Medicine", "Med"]
  ];

  map.forEach(([label, key]) => {
    const re = new RegExp("\\b" + label + "\\s*(\\d+)\\+?", "i");
    const m = text.match(re);
    if (m) out[key] = parseInt(m[1], 10);
  });

  const spec = text.match(/\bSpecies:\s*([A-Za-z \-']+)\b/i);
  if (spec) out.Species = String(spec[1] || "").trim();

  return out;
}

// Parse the master talent list text format into objects
function parseTalentListText(rawText) {
  const lines = String(rawText || "").split("\n").map((l) => l.trim()).filter(Boolean);

  const talents = [];
  let cur = null;
  let idx = 0;

  const flush = () => {
    if (cur) talents.push(cur);
    cur = null;
  };

  const sourceFromLine = (line) => {
    const s = String(line || "");
    const m = s.match(/\((Core|Command|Operations|Science|Medical|Tech)\s*P(\d+)\)/i);
    if (!m) return { source: "", page: "" };
    return { source: String(m[1] || "").toLowerCase(), page: parseInt(m[2], 10) || "" };
  };

  lines.forEach((line) => {
    // New talent starts when we see something like:
    // Name REQUIREMENT: ... (Book P##)
    const m = line.match(/^(.+?)\s+REQUIREMENT:\s*(.+)$/i);
    if (m) {
      flush();
      idx += 1;

      const name = String(m[1] || "").trim();
      const rest = String(m[2] || "").trim();

      const { source, page } = sourceFromLine(line);

      // Split req from desc: either first period, or first " <Stat> <num>+ " pattern.
      let reqText = rest;
      let desc = "";

      const firstPeriod = rest.indexOf(".");
      if (firstPeriod !== -1) {
        reqText = rest.slice(0, firstPeriod).trim();
        desc = rest.slice(firstPeriod + 1).trim();
      } else {
        const statLead = rest.match(/^([A-Za-z]+)\s+\d+\+?\s+(.*)$/);
        if (statLead) {
          reqText = rest.slice(0, rest.length - statLead[2].length).trim();
          desc = String(statLead[2] || "").trim();
        } else {
          desc = rest;
        }
      }

      const req = parseRequirements(reqText);

      cur = {
        id: safeIdFromName(name, idx),
        name,
        req,
        ability: "",
        desc,
        source,
        page
      };
      return;
    }

    // Continuation line: append to current description
    if (cur) {
      cur.desc = (cur.desc ? (cur.desc + " ") : "") + line;
    }
  });

  flush();

  return talents.filter((t) => t && t.name && String(t.name).trim().length > 0);
}

// Accept either JSON (preferred) or the book-style text list
function _sanitizeToJsonArrayText(raw) {
  let t = String(raw || "").trim();

  // Trim any junk before first { or [
  const firstObj = t.search(/[\{\[]/);
  if (firstObj > 0) t = t.slice(firstObj).trim();

  // If not already an array, wrap it
  if (!t.startsWith("[")) {
    t = t.replace(/,\s*$/m, "");
    t = `[${t}]`;
  }

  // Quote keys more broadly (including line-start keys)
  // Examples:
  //   id: "x"        -> "id": "x"
  //   Med: 3,        -> "Med": 3,
  //   dept: ["a"]    -> "dept": ["a"]
  t = t.replace(/(^|[\n{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":');

  // Auto-insert missing commas between properties when each property is on its own line
  const lines = t.split("\n");
  const out = [];

  const nextNonEmpty = (startIdx) => {
    for (let j = startIdx; j < lines.length; j++) {
      const s = String(lines[j] || "").trim();
      if (s.length) return s;
    }
    return "";
  };

  for (let i = 0; i < lines.length; i++) {
    let line = String(lines[i] || "");
    const trimmed = line.trim();
    const next = nextNonEmpty(i + 1);

    const looksLikeProp = /^"[^"]+"\s*:\s*/.test(trimmed);
    const endsWithComma = /,\s*$/.test(trimmed);
    const endsWithOpen = /[\[{]\s*$/.test(trimmed);

    const nextIsProp = /^"[^"]+"\s*:/.test(next);
    const nextIsClose = /^\}\s*$/.test(next) || /^\]\s*$/.test(next);

    if (looksLikeProp && !endsWithComma && !endsWithOpen && (nextIsProp || nextIsClose)) {
      line = line.replace(/\s*$/, ",");
    }

    out.push(line);
  }

  t = out.join("\n");

  // Remove trailing commas before } or ]
  t = t.replace(/,\s*([}\]])/g, "$1");

  return t.trim();
}

function parseHandoutToDB(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) throw new Error("Empty handout content after decoding.");

  // Preserve punctuation and quoted descriptions in correctly formatted JSON.
  try {
    const literal = JSON.parse(raw);
    if (Array.isArray(literal)) return literal;
    if (literal && literal.name) return [literal];
  } catch { /* Legacy object literals and text exports follow. */ }

  // Detect the object-literal DB format (id/name/desc keys)
  const looksLikeObjectLiteralDB =
    /\b(id|name|desc)\s*:/.test(raw) || /"id"\s*:/.test(raw);

  if (looksLikeObjectLiteralDB) {
    const jsonText = _sanitizeToJsonArrayText(raw);
    const parsed = JSON.parse(jsonText);
    if (Array.isArray(parsed) && parsed.length) return parsed;
    throw new Error("Object-literal DB parsed to empty array.");
  }

  // Otherwise try strict JSON (already valid)
  try {
    const maybe = raw.startsWith("[") ? raw : `[${raw}]`;
    const parsed = JSON.parse(maybe);
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    // ignore, fall through
  }

  // Finally, try the book-style text list parser
  const parsedText = parseTalentListText(raw);
  if (parsedText.length) return parsedText;

  throw new Error("Could not parse as object-literal DB, JSON, or text talent list.");
}

function loadTalentDB(callback, debugMsg) {
  if (
    state &&
    state.__STA2E_TALENTS_DB__ &&
    Array.isArray(state.__STA2E_TALENTS_DB__) &&
    state.__STA2E_TALENTS_DB__.length &&
    (!state.__STA2E_TALENTS_DB_META__ || state.__STA2E_TALENTS_DB_META__.format !== "fallback")
  ) {
    if (debugMsg) {
      const meta = state.__STA2E_TALENTS_DB_META__ || {};
      talentDebugWhisper(
        debugMsg,
        `<div><b>Talent DB:</b> using cached state.__STA2E_TALENTS_DB__ (${state.__STA2E_TALENTS_DB__.length} entries)` +
          (meta.format ? ` <span style="color:#666;">[format: ${meta.format}]</span>` : ``) +
          `</div>`
      );
    }
    callback(state.__STA2E_TALENTS_DB__);
    return;
  }

  const handouts = _collectTalentHandouts();
  if (!handouts.length) {
    if (debugMsg) {
      talentDebugWhisper(
        debugMsg,
        `<div><b>Talent DB:</b> handout not found. Looking for: <code>${TALENTS_HANDOUT_PREFIX}</code> (optionally with numeric suffix)</div>`
      );
    }
    state.__STA2E_TALENTS_DB__ = [];
    state.__STA2E_TALENTS_DB_META__ = { format: "fallback" };
    callback(state.__STA2E_TALENTS_DB__);
    return;
  }

  const sections = [];
  let meta = { handouts: [], gmLen: 0, nLen: 0, decodedLen: 0, format: "" };

  let remaining = handouts.length;

  handouts.forEach((h, index) => {
    _pickHandoutText(h, (info) => {
      meta.handouts[index] = info.name;
      meta.gmLen += info.gmLen;
      meta.nLen += info.nLen;

      const decoded = decodeEditorText(info.picked);
      meta.decodedLen += decoded.length;

      sections[index] = decoded;

      remaining -= 1;
      if (remaining > 0) return;
      const combined = sections.join("\n");

      if (debugMsg) {
        const preview = combined.slice(0, 220).replace(/</g, "&lt;").replace(/>/g, "&gt;");
        talentDebugWhisper(
          debugMsg,
          `<div><b>Talent DB:</b> handouts found: <code>${meta.handouts.join(", ")}</code><br>` +
            `gmnotes length: ${meta.gmLen} | notes length: ${meta.nLen}<br>` +
            `combined decoded length: ${meta.decodedLen}<br>` +
            `<span style="color:#666;">Preview:</span> <code>${preview}${combined.length > 220 ? "..." : ""}</code></div>`
        );
      }

      try {
        // Independently valid arrays and numbered pieces of one document are both supported.
        const arrays = sections.every(part => /^\s*\[/.test(part) && /\]\s*$/.test(part));
        const db = arrays ? [].concat(...sections.map(parseHandoutToDB)) : parseHandoutToDB(combined);
        if (db.some(row => !row || typeof row !== "object" || Array.isArray(row)))
          throw new Error("Expected talent records.");
        if (!db.length) throw new Error("Parsed DB was empty.");

        // Normalize: ensure each has id and name
        db.forEach((t, i) => {
          if (!t) return;
          if (!t.id) t.id = safeIdFromName(t.name || "talent", i + 1);
          if (!t.name) t.name = String(t.id || "Unknown");
        });

        // Detect format for debug
        const rawTrim = String(combined || "").trim();
        const looksJson = rawTrim.startsWith("[") || rawTrim.startsWith("{");
        meta.format = looksJson ? "json" : "text";

        state.__STA2E_TALENTS_DB__ = db;
        state.__STA2E_TALENTS_DB_META__ = meta;

        if (debugMsg) {
          const firstIds = db
            .slice(0, 3)
            .map((t) => String(t && t.id ? t.id : ""))
            .filter(Boolean)
            .join(", ");
          talentDebugWhisper(
            debugMsg,
            `<div><b>Talent DB:</b> parsed OK. Loaded ${db.length} entries.<br>` +
              `<span style="color:#666;">First ids:</span> <code>${firstIds || "(none)"}</code></div>`
          );
        }

        callback(db);
      } catch (e) {
        if (debugMsg) {
          talentDebugWhisper(
            debugMsg,
            `<div><b>Talent DB:</b> parse failed. Check the handout format.<br>` +
              `<span style="color:#666;">Error:</span> <code>${String(e && e.message ? e.message : e)}</code></div>`
          );
        }
        state.__STA2E_TALENTS_DB__ = [];
        state.__STA2E_TALENTS_DB_META__ = { format: "fallback" };
        callback(state.__STA2E_TALENTS_DB__);
      }
    });
  });
}

function getSheetStats(charId) {
  const attrs = {
    control: getIntAttr(charId, "control", 0),
    daring: getIntAttr(charId, "daring", 0),
    fitness: getIntAttr(charId, "fitness", 0),
    insight: getIntAttr(charId, "insight", 0),
    presence: getIntAttr(charId, "presence", 0),
    reason: getIntAttr(charId, "reason", 0),
    command: getIntAttr(charId, "command", 0),
    conn: getIntAttr(charId, "conn", 0),
    security: getIntAttr(charId, "security", 0),
    engineering: getIntAttr(charId, "engineering", 0),
    science: getIntAttr(charId, "science", 0),
    medicine: getIntAttr(charId, "medicine", 0)
  };

  const speciesText = String(
    (findObjs({ type: "attribute", characterid: charId, name: "species" })[0] || { get: () => "" }).get("current") ||
      (findObjs({ type: "attribute", characterid: charId, name: "species_traits" })[0] || { get: () => "" }).get("current") ||
      ""
  ).toLowerCase();

  return { attrs, speciesText };
}

function buildReqText(t) {
  const parts = [];
  const req = t.req || t.requirements || t.Requirements || t.REQUIREMENTS || {};

  const map = [
    ["Con", "Control"],
    ["Dar", "Daring"],
    ["Fit", "Fitness"],
    ["Ins", "Insight"],
    ["Pre", "Presence"],
    ["Rea", "Reason"],
    ["Com", "Command"],
    ["Conn", "Conn"],
    ["Sec", "Security"],
    ["Eng", "Engineering"],
    ["Sci", "Science"],
    ["Med", "Medicine"]
  ];

  map.forEach(([k, label]) => {
    if (req[k] != null && String(req[k]).trim() !== "") parts.push(`${label} ${req[k]}+`);
  });

  if (req.Species) parts.push(`Species: ${req.Species}`);
  if (req.Supporting === true) parts.push("Supporting Character only");
  if (req.Main === true) parts.push("Main Character only");

  return parts.join(" | ");
}

function summarizeAbility(t) {
  if (t.ability && String(t.ability).trim()) return String(t.ability).trim();

  const d = String(t.desc || t.description || "").trim();
  if (!d) return "";

  // Normalize whitespace but do NOT cut at the first period.
  const cleaned = d.replace(/\s+/g, " ").trim();

  // Prefer 2+ sentences (many talents have setup sentence then the actual mechanical effect).
  const sentences = cleaned.split(/\.\s+/).map((s) => s.trim()).filter(Boolean);

  let out = "";
  for (let i = 0; i < sentences.length; i++) {
    out = out ? `${out}. ${sentences[i]}` : sentences[i];
    if (out.length >= 360) break;
  }

  if (out && !out.endsWith(".")) out += ".";

  // Keep result readable in the search results list.
  if (out.length > 420) {
    out = out.slice(0, 420).replace(/\s+\S*$/, "").trim() + "...";
  }

  return out;
}

function meetsReq(charId, t) {
  const { attrs, speciesText } = getSheetStats(charId);

  const reqObj = t.req || t.requirements || t.Requirements || t.REQUIREMENTS || {};

  // Pull a numeric requirement from:
  // 1) t.req / t.requirements
  // 2) top-level keys in the talent object (e.g. Cont: 9, Med: 3)
  const reqNum = (key, altKeys) => {
    const keys = [key].concat(altKeys || []);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];

      const v1 = reqObj && reqObj[k] != null ? reqObj[k] : undefined;
      if (v1 != null && String(v1).trim() !== "") {
        const n = parseInt(v1, 10);
        if (Number.isFinite(n)) return n;
      }

      const v2 = t && t[k] != null ? t[k] : undefined;
      if (v2 != null && String(v2).trim() !== "") {
        const n = parseInt(v2, 10);
        if (Number.isFinite(n)) return n;
      }
    }
    return 0;
  };

  // Normalize the Talent DB's "Cont" key into Control requirement
  const checks = [
    ["Con", "control", ["Cont", "Control"]],
    ["Dar", "daring", ["Daring"]],
    ["Fit", "fitness", ["Fitness"]],
    ["Ins", "insight", ["Insight"]],
    ["Pre", "presence", ["Presence"]],
    ["Rea", "reason", ["Reason"]],
    ["Com", "command", ["Command"]],
    ["Conn", "conn", ["Conn"]],
    ["Sec", "security", ["Security"]],
    ["Eng", "engineering", ["Engineering"]],
    ["Sci", "science", ["Science"]],
    ["Med", "medicine", ["Medicine"]]
  ];

  for (let i = 0; i < checks.length; i++) {
    const [rk, sk, alts] = checks[i];
    const need = reqNum(rk, alts);
    if (need > 0) {
      if ((attrs[sk] || 0) < need) return false;
    }
  }

  // Species filtering:
  // 1) explicit req.Species if present
  // 2) infer from desc patterns like "(Vulcan Talent)" or "REQUIREMENTS: Vulcan"
  const explicitSpecies = (reqObj && reqObj.Species != null) ? String(reqObj.Species).trim() : "";

  const knownSpecies = [
    "vulcan",
    "andorian",
    "aenar",
    "tellarite",
    "denobulan",
    "human",
    "trill",
    "bajoran",
    "betazoid",
    "orian",
    "romulan",
    "klingon",
    "cardassian"
  ];

  const desc = String(t.desc || t.description || "").trim();

  const inferSpeciesListFromDesc = () => {
    const d = desc;

    // Pattern: "(Vulcan Talent)" or "(Andorian Talent)" etc
    const m1 = d.match(/\(([A-Za-z][A-Za-z \-']+?)\s+Talent\)/i);
    if (m1 && m1[1]) {
      const s = String(m1[1]).trim().toLowerCase();
      if (knownSpecies.indexOf(s) !== -1) return [s];
    }

    // Pattern: "REQUIREMENT(S): Vulcan, ..." or "REQUIREMENTS: Vulcan"
    const m2 = d.match(/\bREQUIREMENTS?\s*:\s*([^\n.]+)/i);
    if (m2 && m2[1]) {
      const raw = String(m2[1]).trim();

      // Split on commas, "or", "&", "and"
      const bits = raw
        .split(/,|\bor\b|\band\b|&/i)
        .map(x => String(x || "").trim().toLowerCase())
        .filter(Boolean);

      const picked = bits.filter(b => knownSpecies.indexOf(b) !== -1);
      if (picked.length) return picked;
    }

    return [];
  };

  const wantSpeciesList = [];

  if (explicitSpecies) {
    const s = explicitSpecies.toLowerCase();
    if (knownSpecies.indexOf(s) !== -1) wantSpeciesList.push(s);
  } else {
    const inferred = inferSpeciesListFromDesc();
    for (let i = 0; i < inferred.length; i++) wantSpeciesList.push(inferred[i]);
  }

  if (wantSpeciesList.length) {
    // if the character doesn't have any species text, fail the species gate
    if (!speciesText) return false;

    // if none of the required species strings appear in the character's species text, fail
    const ok = wantSpeciesList.some(ws => speciesText.indexOf(ws) !== -1);
    if (!ok) return false;
  }

  return true;
}

function findFirstEmptyTalentSlot(charId) {
  for (let i = 1; i <= 6; i++) {
    const a1 = findObjs({ type: "attribute", characterid: charId, name: `talent${i}_name` })[0];
    const a2 = findObjs({ type: "attribute", characterid: charId, name: `talent_slot${i}_name` })[0];

    const v1 = a1 ? String(a1.get("current") || "").trim() : "";
    const v2 = a2 ? String(a2.get("current") || "").trim() : "";

    // Treat the slot as "filled" if either schema has a name
    if (!v1 && !v2) return i;
  }
  return 0;
}

function applyTalentToSlot(charId, slot, t) {
  const s = Math.max(1, Math.min(6, parseInt(slot, 10) || 1));

  setTextAttr(charId, `talent${s}_name`, t.name || "");
  setTextAttr(charId, `talent${s}_req`, buildReqText(t));
  setTextAttr(charId, `talent${s}_ability`, summarizeAbility(t));
  setTextAttr(charId, `talent${s}_source`, t.source || t.book || "");
  setTextAttr(charId, `talent${s}_page`, t.page || "");
  setTextAttr(charId, `talent${s}_desc`, t.desc || t.description || "");
}

function renderTalentResultRow(charId, t) {
  const safeName = String(t.name || "Unknown").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const reqText = buildReqText(t);
  const ability = summarizeAbility(t);

  const addAuto = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot auto`;
  const add1 = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot 1`;
  const add2 = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot 2`;
  const add3 = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot 3`;
  const add4 = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot 4`;
  const add5 = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot 5`;
  const add6 = `!sta2e-talent --charid ${charId} --apply --id ${t.id} --slot 6`;

  let out = `<div style="border:1px solid #ccc; border-radius:6px; padding:8px; margin:6px 0; background:#fff;">`;
  out += `<div style="font-weight:bold; font-size:13px; margin-bottom:4px;">${safeName}</div>`;
  if (reqText) out += `<div style="font-size:12px; margin-bottom:4px;"><b>Req:</b> ${reqText}</div>`;
  if (ability) out += `<div style="font-size:12px; margin-bottom:6px;">${String(ability).replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>`;
  out += `<div style="display:flex; gap:6px; flex-wrap:wrap;">`;
  out += `<a style="background:#1e3a5f; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${addAuto}">Add (Auto)</a>`;
  out += `<a style="background:#444; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${add1}">Slot 1</a>`;
  out += `<a style="background:#444; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${add2}">Slot 2</a>`;
  out += `<a style="background:#444; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${add3}">Slot 3</a>`;
  out += `<a style="background:#444; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${add4}">Slot 4</a>`;
  out += `<a style="background:#444; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${add5}">Slot 5</a>`;
  out += `<a style="background:#444; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;" href="${add6}">Slot 6</a>`;
  out += `</div>`;
  out += `</div>`;
  return out;
}


// Purchased and bonus dice belong to one committed primary roll.
function clearOfficerDice(id) {
  ["buy_die3", "buy_die4", "buy_die5"].forEach(name => {
    if (getTextAttr(id, name, "none") !== "none") setTextAttr(id, name, "none");
  });
  if (getIntAttr(id, "bonus_dice", 0)) setIntAttr(id, "bonus_dice", 0);
}

////////////////////////////////////
/// UTILITY: FIND STA-CONTROL SHEET ///
////////////////////////////////////
// Looks for a character literally named "STA-Control"

function findControlSheetId() {
  const trackers = (findObjs({ type: "character", name: "STA-Control" }) || []).filter(c =>
    !c.get("archived") && String(c.get("controlledby") || "").split(",").every(owner =>
      !owner.trim() || isRoll20GM({playerid: owner.trim()})));
  return trackers.length === 1 ? trackers[0].id : null;
}


////////////////////////////////////
/// UTILITY: SYNC POOL MIRRORS ///
////////////////////////////////////
// Momentum is capped by the rules (max 6 in the group Momentum pool).
const MOMENTUM_CAP = 6;

function clampMomentum(n) {
  const v = parseInt(n, 10);
  const safe = Number.isFinite(v) ? v : 0;
  return Math.max(0, Math.min(MOMENTUM_CAP, safe));
}

// Keeps the visible tracker attrs on every sheet in sync with STA-Control.
function syncPoolMirrors(mom, thr) {
  const momClamped = clampMomentum(mom);
  const controlId = findControlSheetId();
  const hideThreat = controlId ? (getIntAttr(controlId, "gm_hide_threat", 0) ? 1 : 0) : 0;

  const chars = findObjs({ type: "character" }) || [];
  chars.forEach((c) => {
    if (!c) return;
    if (c.get("name") === "STA-Control") return;

    setTextAttr(c.id, "pool_momentum", momClamped);
    setTextAttr(c.id, "pool_threat", hideThreat ? 0 : thr);
    setTextAttr(c.id, "pool_threat_hidden", hideThreat);
  });
}

function syncPoolMirrorsFromControl(controlId) {
  const momRaw = getIntAttr(controlId, "gm_momentum", 0);
  const rawThreat = getIntAttr(controlId, "gm_threat", 0);
  const thr = Math.max(0, rawThreat);
  if (thr !== rawThreat) setIntAttr(controlId, "gm_threat", thr);

  const mom = clampMomentum(momRaw);

  // If STA-Control somehow drifted above cap, fix it quietly.
  if (mom !== momRaw) {
    setIntAttr(controlId, "gm_momentum", mom);
  }

  syncPoolMirrors(mom, thr);

  // Optional: mirror onto STA-Control too (handy for debugging / display)
  setIntAttr(controlId, "pool_momentum", mom);
  setIntAttr(controlId, "pool_threat", thr);
  setIntAttr(controlId, "pool_threat_hidden", 0);
  return {mom, thr};
}


////////////////////////////////////
/// UTILITY: GET CHARACTER NAME ///
////////////////////////////////////
// Retrieves the character's name from their character sheet
// Returns "Unknown" if character not found

function getCharName(charId) {
  const c = getObj("character", charId);
  return c ? c.get("name") : "Unknown";
}


////////////////////////////////////
/// DICE ROLL CLASSIFICATION ///
////////////////////////////////////
// Determines the class/type of a dice roll result based on STA 2d20 rules
// Returns CSS class tokens for roll template styling:
// "sheet-comp", "sheet-double", "sheet-success", or "sheet-fail"
//
// Roll of 1 = Critical Success (2 successes)
// Roll <= Department Value = Double Success (2 successes)
// Roll <= Target Number = Single Success (1 success)
// Roll >= Complication Threshold = Complication (still might succeed)
// Roll > Target = Failure

function dieClass(v, target, deptVal, compThreshold, focused = true) {
  const isComp = v >= compThreshold;
  const isCrit = v === 1;
  const isDouble = !!focused && !isCrit && v <= deptVal;
  const isSingle = !isCrit && !isDouble && v <= target;

  if (isComp) return "sheet-comp";
  if (isCrit || isDouble) return "sheet-double";
  if (isSingle) return "sheet-success";
  return "sheet-fail";
}


////////////////////////////////////
/// DICE ROLL EXECUTION & OUTPUT ///
////////////////////////////////////
// Performs the actual dice roll and formats the output to chat
// Parameters:
//   - who: Player name who initiated the roll
//   - title: Header text for the roll result
//   - character: Character name
//   - attributeLabel: Attribute name and value (e.g. "control (8)")
//   - departmentLabel: Department name and value (e.g. "command (2)")
//   - target: Total Target Number (attribute + department)
//   - deptVal: Department value (used for double successes)
//   - compRange: Complication range (0/1 = only 20; 2 = 19-20; ...; 5 = 16-20)
//   - difficulty: Difficulty for pass/fail
//   - diceCount: Number of d20 dice to roll (2 to 5)
//   - dieSrc: object like {d1:"", d2:"", d3:"M", d4:"T", d5:""} to show dice source markers

function rollDiceAndOutput({
  who,
  title,
  character,
  attributeLabel,
  departmentLabel,
  target,
  deptVal,
  focused = false,
  compRange = 1,
  difficulty = 0,
  taskRoll = false,
  taskSlot = "",
  taskResistance = 0,
  diceCount = 2,
  assistRoll = false,
  dieSrc = {},
  shipAssist = null,
  publicRoll = false,
  sendGmCopy = true
}) {
  // Clamp to 1..5 (treat 0 as 1 = only 20)
  const cr = Math.max(1, Math.min(5, parseInt(compRange, 10) || 1));
  const compThreshold = 21 - cr;

  const compText = (compThreshold >= 20) ? "20" : `${compThreshold}-20`;
  const diff = Math.max(0, parseInt(difficulty, 10) || 0);

  // Total dice: main pool + 1 ship assist die if applicable
  const totalDice = diceCount + (shipAssist ? 1 : 0);

  // Execute roll (e.g. "/r 3d20" or "/r 4d20" with ship assist)
  sendChat("STA 2d20", `/r ${totalDice}d20`, (ops) => {
    let results;
    try {
      results = JSON.parse(ops[0].content).rolls[0].results;
    } catch { results = null; }
    if (!Array.isArray(results) || results.length !== totalDice || results.some(d => !d || !Number.isFinite(d.v))) {
      sendChat("STA 2d20", "/w gm Roll20 did not return all dice. Review any costs before retrying.");
      return;
    }

    // Split results: main dice first, ship assist die last (if present)
    const mainResults = shipAssist ? results.slice(0, diceCount) : results;
    const shipDie = shipAssist ? results[diceCount] : null;

    let successes = 0;
    let complications = 0;
    const fields = [];

    // Build die fields for the roll template (main dice only)
    mainResults.slice(0, 5).forEach((r, idx) => {
      const v = r.v;

      // Success counting:
      // 1 = 2 successes
      // <= dept = 2 successes only if the roll is Focused
      // <= target = 1 success
      if (v === 1 || (focused && v <= deptVal)) successes += 2;
      else if (v <= target) successes += 1;

      // Complications (per complication threshold)
      if (v >= compThreshold) complications += 1;

      const cls = dieClass(v, target, deptVal, compThreshold, focused);
      const state = String(cls || "sheet-fail").replace(/^sheet-/, "");
      const n = idx + 1;

      fields.push(` {{die${n}=${v}}} {{die${n}cls=${cls}}} {{die${n}${state}=1}}`);
    });

    // Fill missing dice so template always has die1..die5
    for (let n = mainResults.length + 1; n <= 5; n++) {
      fields.push(` {{die${n}=}} {{die${n}cls=sheet-fail}} {{die${n}fail=1}}`);
    }

    let assistFields = "";
    if (shipAssist && shipDie && Number.isFinite(shipDie.v)) {
      const outcome = scoreShipAssist(shipDie.v, shipAssist, compThreshold, successes);
      const v = outcome.value;
      const cls = outcome.cls;
      successes += outcome.successes;
      complications += outcome.complications;
      if (shipAssist.powered) shipAssist.label += " (Boost, rolled " + shipDie.v + ")";
      const state = String(cls || "sheet-fail").replace(/^sheet-/, "");
      assistFields =
        ` {{assistdie=${v}}}` +
        ` {{assistdie${state}=1}}` +
        ` {{assistpair=${shipAssist.label || ""}}}`;
    }

    const resultText = assistRoll ? "ASSIST" : successes >= diff ? "PASS" : "FAIL";
    const whoClean = who;

    const templateMsg =
      `&{template:sta}` +
      ` {{title=${title}}}` +
      ` {{character=${character}}}` +
      ` {{attribute=${attributeLabel}}}` +
      ` {{department=${departmentLabel}}}` +
      ` {{focused=${focused ? 1 : ""}}}` +
      ` {{target=${target}}}` +
      ` {{difficulty=${assistRoll ? "Assist" : diff}}}` +
      ` {{taskroll=${taskRoll ? 1 : ""}}}` +
      ` {{taskslot=${taskSlot || ""}}}` +
      ` {{taskresistance=${parseInt(taskResistance, 10) || 0}}}` +
      ` {{impact=${taskRoll && successes >= diff ? Math.max(1, deptVal - taskResistance) : 0}}}` +
      ` {{momentum=${assistRoll ? "" : Math.max(0, successes - diff)}}}` +
      ` {{die1src=${dieSrc.d1 || ""}}}` +
      ` {{die2src=${dieSrc.d2 || ""}}}` +
      ` {{die3src=${dieSrc.d3 || ""}}}` +
      ` {{die4src=${dieSrc.d4 || ""}}}` +
      ` {{die5src=${dieSrc.d5 || ""}}}` +
      fields.join("") +
      assistFields +
      ` {{successes=${successes}}}` +
      ` {{complications=${complications}}}` +
      ` {{comptext=${compText}}}` +
      ` {{comprange=${cr}}}` +
      ` {{result=${resultText}}}`;

    if (publicRoll) {
      // Public roll to chat; GM will see it there, so no extra whisper copy.
      sendChat("STA 2d20", templateMsg);
    } else {
      // Private roll: send the same outcome to the roller and to the GM.
      sendChat("STA 2d20", `/w "${whoClean}" ${templateMsg}`);
      if (sendGmCopy) sendChat("STA 2d20", `/w gm ${templateMsg}`);
    }
  });
}

function whisperPlayerAndGm(msg, who, text) {
  const whoClean = String(who || getPlayerDisplayName(msg) || "GM").trim() || "GM";
  sendChat("STA Starship", `/w "${whoClean}" ${text}`);
  if (!(typeof playerIsGM === "function" && playerIsGM(msg.playerid))) {
    sendChat("STA Starship", `/w gm ${text}`);
  }
}

function rollStarshipDiceAndOutput({
  msg,
  who,
  title,
  shipName,
  station,
  rollMode,
  character,
  attributeLabel,
  departmentLabel,
  target,
  deptVal,
  difficulty = 0,
  compRange = 1,
  diceCount = 2,
  assist = null,
  dieSrc = [],
  focused = false,
  publicRoll = false,
  gmOnly = false,
  defense = false,
  singleAssist = false,
  onError = null,
  onSuccess = null,
  onFailure = null
}) {
  const cr = Math.max(1, Math.min(5, parseInt(compRange, 10) || 1));
  const compThreshold = 21 - cr;
  const compText = (compThreshold >= 20) ? "20" : `${compThreshold}-20`;
  const diff = Math.max(0, parseInt(difficulty, 10) || 0);
  const baseDice = singleAssist ? 1 : Math.max(2, Math.min(5, parseInt(diceCount, 10) || 2));

  const finalizeWith = (taskResults, assistResult) => {
    let successes = 0;
    let complications = 0;
    const fields = [];

    (taskResults || []).slice(0, 5).forEach((r, idx) => {
      const v = r.v;
      if (v === 1) successes += 2;
      else if (focused && v <= deptVal) successes += 2;
      else if (v <= target) successes += 1;
      if (v >= compThreshold) complications += 1;

      const cls = dieClass(v, target, deptVal, compThreshold, focused);
      const state = String(cls || "sheet-fail").replace(/^sheet-/, "");
      const n = idx + 1;
      fields.push(` {{die${n}=${v}}} {{die${n}cls=${cls}}} {{die${n}${state}=1}}`);
    });

    for (let n = (taskResults || []).length + 1; n <= 5; n++) {
      fields.push(` {{die${n}=}} {{die${n}cls=sheet-fail}} {{die${n}fail=1}}`);
    }

    let assistFields = "";
    if (assist && assistResult) {
      const score = scoreShipAssist(assistResult.v, assist, compThreshold, successes);
      successes += score.successes;
      complications += score.complications;
      const state = score.cls.replace(/^sheet-/, "");
      assistFields =
        ` {{assistdie=${score.value}}}` +
        ` {{assistdie${state}=1}}` +
        ` {{assistpair=${assist.label}${assist.powered ? " (Boost, rolled " + assistResult.v + ")" : ""}}}`;
    }

    const resultText = singleAssist ? "ASSIST" : defense ? "DEFENSE" : successes >= diff ? "PASS" : "FAIL";
    const templateMsg =
      `&{template:sta}` +
      ` {{title=${title}}}` +
      ` {{character=${character}}}` +
      ` {{ship=${shipName || ""}}}` +
      ` {{station=${station || ""}}}` +
      ` {{rollmode=${rollMode || ""}}}` +
      ` {{attribute=${attributeLabel}}}` +
      ` {{department=${departmentLabel}}}` +
      ` {{target=${target}}}` +
      ` {{focused=${focused ? 1 : ""}}}` +
      ` {{difficulty=${singleAssist ? "Assist" : defense ? "Opposed" : diff}}}` +
      ` {{momentum=${singleAssist || defense ? "" : Math.max(0, successes - diff)}}}` +
      ` {{taskroll=}}` +
      ` {{die1src=}} {{die2src=}} {{die3src=${dieSrc[0] || ""}}} {{die4src=${dieSrc[1] || ""}}} {{die5src=${dieSrc[2] || ""}}}` +
      fields.join("") +
      assistFields +
      ` {{successes=${successes}}}` +
      ` {{complications=${complications}}}` +
      ` {{comptext=${compText}}}` +
      ` {{comprange=${cr}}}` +
      ` {{result=${resultText}}}`;

    if (gmOnly) sendChat("STA 2d20", "/w gm " + templateMsg);
    else if (publicRoll) sendChat("STA 2d20", templateMsg);
    else whisperPlayerAndGm(msg, who, templateMsg);

    const callback = defense || successes >= diff ? onSuccess : onFailure;
    if (callback) callback(successes);
  };

  // One roll per task. The last die (when present) belongs to the ship.
  const count = baseDice + (assist ? 1 : 0);
  sendChat("STA 2d20", `/r ${count}d20`, (ops) => {
    let results;
    try {
      results = JSON.parse(ops[0].content).rolls[0].results;
    } catch {
      results = null;
    }
    if (!Array.isArray(results) || results.length !== count || results.some(die => !die || !Number.isFinite(die.v))) {
      if (onError) onError();
      whisperPlayerAndGm(msg, who, "Starship roll did not return the expected dice. Check the pools before retrying.");
      return;
    }
    finalizeWith(results.slice(0, baseDice), results[baseDice]);
  });
}

////////////////////////////////////
/// CHAT MESSAGE HANDLER ///
////////////////////////////////////

on("chat:message", (msg) => {
  if (msg.type !== "api") return;

  const playerName = getPlayerDisplayName(msg);

////////////////////////////////////
///// TEST COMMAND: !sta2d20-test /////
////////////////////////////////////

if (msg.content.startsWith("!sta2d20-test")) {
  const args = parseArgs(msg.content);
  const attrVal = parseInt(args.attr || "0", 10) || 0;
  const deptVal = parseInt(args.dept || "0", 10) || 0;
  const target = attrVal + deptVal;

  rollDiceAndOutput({
    who: playerName,
    title: "DEBUG TEMPLATE",
    character: "Tester",
    attributeLabel: `value (${attrVal})`,
    departmentLabel: `value (${deptVal})`,
    target,
    deptVal,
    compRange: 0,
    diceCount: 2,
    sendGmCopy: !(typeof playerIsGM === "function" && playerIsGM(msg.playerid))
  });
  return;
}

////////////////////////////////////
/// TALENTS COMMAND: !sta2e-talent ///
////////////////////////////////////

if (msg.content.startsWith("!sta2e-talent")) {
  const args = parseArgs(msg.content);

  const wantsDebug = ("debug" in args);
  const wantsReload = ("reload" in args);

  if ((wantsDebug || wantsReload) && !isRoll20GM(msg)) {
    whisper(msg, "Only the GM may inspect or reload the talent database.");
    return;
  }

  if (wantsReload) {
    clearTalentCache();
  }

  const charId = args.charid || msg.characterid;

  if (!charId && !(wantsDebug || wantsReload)) {
    whisper(msg, `This must be triggered from a character sheet roll button.`);
    return;
  }
  if (charId && !canControlCharacter(msg, charId)) {
    whisper(msg, "Choose a character you control.");
    return;
  }

  // If debug/reload: pass msg so loadTalentDB prints details
  loadTalentDB((db) => {
    const subFind = ("find" in args);
    const subList = ("list" in args);
    const subApply = ("apply" in args);

    if (!db.length) {
      whisper(msg, "No usable STA2e Talents DB handout. Enter talents manually, or ask the GM to load a personal list.");
      return;
    }
    if (wantsDebug || wantsReload) {
      whisper(msg, `Talent DB ${wantsReload ? "reloaded" : "debug"} complete.`);
      return;
    }

    if (subApply) {
      const id = String(args.id || "").trim();
      const slotRaw = String(args.slot || "auto").trim().toLowerCase();

      const found = db.find((t) => String(t.id) === id) || null;
      if (!found) {
        whisper(msg, `Talent not found for id "${id}".`);
        return;
      }

      let slot = 0;
      if (slotRaw === "auto") slot = findFirstEmptyTalentSlot(charId);
      else slot = parseInt(slotRaw, 10) || 0;

      if (slot < 1 || slot > 6) {
        whisper(msg, `No empty talent slots. Pick a slot 1 to 6 or clear one.`);
        return;
      }

      applyTalentToSlot(charId, slot, found);
      whisper(msg, `Added "${found.name}" to Talent Slot ${slot}.`);
      return;
    }
if (subList || subFind) {
      const q = String(args.q || "").trim().toLowerCase();
      const eligibleOnly = String(args.eligible || "0").trim() === "1";

      const deptRaw = String(args.dept || "").trim().toLowerCase();
      const speciesRaw = String(args.species || "").trim().toLowerCase();
      const tagsRaw = String(args.tags || "").trim().toLowerCase();
      const typeRaw = String(args.type || "").trim().toLowerCase();

      const deptFilter = deptRaw ? deptRaw.split(",").map(s => s.trim()).filter(Boolean) : [];
      const tagFilter = tagsRaw ? tagsRaw.split(",").map(s => s.trim()).filter(Boolean) : [];
      const typeFilter = typeRaw ? typeRaw.split(",").map(s => s.trim()).filter(Boolean) : [];

      let results = db.slice();

      // Keyword: search name + description
      if (subFind && q) {
        results = results.filter((t) => {
          const name = String(t.name || "").toLowerCase();
          const desc = String(t.desc || t.description || "").toLowerCase();
          return (name.indexOf(q) !== -1) || (desc.indexOf(q) !== -1);
        });
      }

      // Department filter: match any dept in the talent's dept list
      if (deptFilter.length) {
        results = results.filter((t) => {
          const depts = Array.isArray(t.dept) ? t.dept : (Array.isArray(t.departments) ? t.departments : []);
          const norm = depts.map(d => String(d || "").toLowerCase().trim()).filter(Boolean);
          return deptFilter.some(d => norm.indexOf(d) !== -1);
        });
      }

      // Species filter: match req.Species / t.Species (and tolerate simple plurals like "Humans")
      if (speciesRaw) {
        const normSpecies = (s) => {
          const txt = String(s || "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim();

          if (!txt) return "";
          return txt
            .split(/\s+/)
            .filter(Boolean)
            .map(tok => (tok.length > 3 && tok.endsWith("s")) ? tok.slice(0, -1) : tok) // humans -> human, vulcans -> vulcan
            .join(" ");
        };

        const want = normSpecies(speciesRaw);

        results = results.filter((t) => {
          const req = t.req || t.requirements || {};

          const candidates = [];

          if (req.Species != null) candidates.push(req.Species);
          if (req.species != null) candidates.push(req.species);

          if (t.Species != null) candidates.push(t.Species);
          if (t.species != null) candidates.push(t.species);

          const tags = Array.isArray(t.tags) ? t.tags : [];
          if (tags.length) candidates.push(tags.join(" "));

          const hay = normSpecies(candidates.join(" "));
          if (!hay) return false;

          // token-ish contains check
          return hay.indexOf(want) !== -1;
        });
      }

      // Tags filter: match any tag in the talent's tags list
      if (tagFilter.length) {
        results = results.filter((t) => {
          const tags = Array.isArray(t.tags) ? t.tags : [];
          const norm = tags.map(x => String(x || "").toLowerCase().trim()).filter(Boolean);
          return tagFilter.some(tag => norm.indexOf(tag) !== -1);
        });
      }

      // Type filter: match record_type (character_talent, starship_talent, species_ability)
      if (typeFilter.length) {
        results = results.filter((t) => {
          const rt = String(t.record_type || "").toLowerCase().trim();
          return typeFilter.some(ty => rt === ty);
        });
      }

      if (eligibleOnly) {
        results = results.filter((t) => meetsReq(charId, t));
      }

      if (!results.length) {
        whisper(msg, q ? `No matches for "${args.q}".` : `No results.`);
        return;
      }

      const MAX = 12;

      // Pagination
      const pageRaw = String(args.page || args.p || "1").trim();
      let page = parseInt(pageRaw, 10);
      if (!Number.isFinite(page) || page < 1) page = 1;

      const total = results.length;
      const totalPages = Math.max(1, Math.ceil(total / MAX));
      if (page > totalPages) page = totalPages;

      const offset = (page - 1) * MAX;
      const shown = results.slice(offset, offset + MAX);

      const esc = (s) => String(s || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const escHref = (s) => String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

      // Rebuild a command that preserves current filters for nav buttons
      const buildNavCmd = (targetPage) => {
        let cmd = `!sta2e-talent --charid ${charId} `;
        cmd += subFind ? `--find` : `--list`;

        if (subFind && args.q != null && String(args.q).trim() !== "") {
          const qtxt = String(args.q);
          // quote if it contains spaces
          cmd += qtxt.indexOf(" ") !== -1 ? ` --q "${qtxt.replace(/"/g, '\\"')}"` : ` --q ${qtxt}`;
        }

        if (eligibleOnly) cmd += ` --eligible 1`;
        if (args.dept != null && String(args.dept).trim() !== "") cmd += ` --dept ${String(args.dept).trim()}`;
        if (args.species != null && String(args.species).trim() !== "") cmd += ` --species ${String(args.species).trim()}`;
        if (args.tags != null && String(args.tags).trim() !== "") cmd += ` --tags ${String(args.tags).trim()}`;
        if (args.type != null && String(args.type).trim() !== "") cmd += ` --type ${String(args.type).trim()}`;

        cmd += ` --page ${targetPage}`;
        return cmd;
      };

      let title = `Talent results${eligibleOnly ? " (Eligible Only)" : ""}`;
      if (subFind && args.q) title += ` for "${esc(args.q)}"`;
      if (totalPages > 1) title += ` (Page ${page}/${totalPages})`;

      let html = `<div style="font-weight:bold; margin:4px 0;">${title}</div>`;

      // Nav row (top) if needed
         // Nav row (bottom) if needed (build first, append after results)
       let navHtml = "";
       if (totalPages > 1) {
         const prevPage = Math.max(1, page - 1);
         const nextPage = Math.min(totalPages, page + 1);

         const prevCmd = escHref(buildNavCmd(prevPage));
         const nextCmd = escHref(buildNavCmd(nextPage));

         const btnStyle = `background:#1e3a5f; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;`;
         const disStyle = `background:#888; color:#fff; padding:4px 8px; border-radius:4px; text-decoration:none;`;

         navHtml += `<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin:10px 0 6px 0;">`;
         navHtml += (page > 1)
           ? `<a style="${btnStyle}" href="${prevCmd}">Prev</a>`
           : `<span style="${disStyle}">Prev</span>`;
         navHtml += `<span style="font-size:12px; color:#444;">Showing ${offset + 1}-${Math.min(offset + MAX, total)} of ${total}</span>`;
         navHtml += (page < totalPages)
           ? `<a style="${btnStyle}" href="${nextCmd}">Next</a>`
           : `<span style="${disStyle}">Next</span>`;

         // Page numbers (compact window)
         const windowSize = 7;
         let start = Math.max(1, page - Math.floor(windowSize / 2));
         let end = Math.min(totalPages, start + windowSize - 1);
         start = Math.max(1, end - windowSize + 1);

         navHtml += `<span style="font-size:12px; color:#444; margin-left:6px;">Page:</span>`;
         for (let p = start; p <= end; p++) {
           if (p === page) {
             navHtml += `<span style="font-size:12px; font-weight:bold; padding:2px 6px; border:1px solid #1e3a5f; border-radius:4px;">${p}</span>`;
           } else {
             const pcmd = escHref(buildNavCmd(p));
             navHtml += `<a style="font-size:12px; padding:2px 6px; border:1px solid #ccc; border-radius:4px; text-decoration:none; color:#1e3a5f;" href="${pcmd}">${p}</a>`;
           }
         }

         navHtml += `</div>`;
       }

       shown.forEach((t) => { html += renderTalentResultRow(charId, t); });

       if (navHtml) html += navHtml;

      // Footer hint if many results
      if (results.length > MAX && totalPages === 1) {
        html += `<div style="font-size:12px; color:#444; margin-top:6px;">Showing ${MAX} of ${results.length} results. Refine your search.</div>`;
      }

      sendChat("STA Talents", `/w "${playerName}" ${html}`);
      return;
    }

    whisper(msg, `Usage: !sta2e-talent --charid <id> --find --q <text> [--eligible 1] | --list | --apply --id <talent_id> --slot auto|1-6 | --reload | --debug`);
  }, (wantsDebug || wantsReload) ? msg : null);

  return;
}

////////////////////////////////////
/// MAIN COMMAND: !sta2d20-pair ///
////////////////////////////////////


  if (!msg.content.startsWith("!sta2d20-pair")) return;

  const args = parseArgs(msg.content);
  const charId = args.charid || msg.characterid;

  if (!charId) {
    whisper(msg, `This must be triggered from a character sheet roll button.`);
    return;
  }
  if (!canControlCharacter(msg, charId)) {
    whisper(msg, "Choose a character you control.");
    return;
  }

  const npcRoll = "npcdice" in args;
  if (npcRoll && (!isRoll20GM(msg) || getTextAttr(charId, "sheet_type") !== "npc")) {
    return whisper(msg, "Use the GM-controlled NPC sheet for this roll.");
  }
  const attrKey = args.attr;
  const deptKey = args.dept;

  if (!attrKey || !deptKey) {
    whisper(msg, `Missing attr or dept in !sta2d20-pair.`);
    return;
  }

  // Map attribute keys to character sheet attribute names
  const attrMap = {
    control: "control",
    daring: "daring",
    fitness: "fitness",
    insight: "insight",
    presence: "presence",
    reason: "reason"
  };

  // Map department keys to character sheet department names
  const deptMap = {
    command: "command",
    conn: "conn",
    security: "security",
    engineering: "engineering",
    science: "science",
    medicine: "medicine"
  };

  const attrName = Object.prototype.hasOwnProperty.call(attrMap, attrKey) && attrMap[attrKey];
  const deptName = Object.prototype.hasOwnProperty.call(deptMap, deptKey) && deptMap[deptKey];

  if (!attrName || !deptName) {
    whisper(msg, `Unknown attribute or department.`);
    return;
  }

  // Get values from character sheet
  const attrVal = getIntAttr(charId, attrName, 0);
  const deptVal = getIntAttr(charId, deptName, 0);
  const target = attrVal + deptVal;

  const character = getCharName(charId);
  const attributeLabel = `${attrKey} (${attrVal})`;
  const departmentLabel = `${deptKey} (${deptVal})`;

  // Ship assist: when ship system + department are selected, add 1 assist d20
  const shipSysKey = (args.shipsys || "none").toLowerCase();
  const shipDeptKey = (args.shipdpt || "none").toLowerCase();
  let shipAssist = null;

  const assisting = "assist" in args && args.assist !== "0";
  if (!assisting && STA_SYSTEMS.includes(shipSysKey) && Object.prototype.hasOwnProperty.call(deptMap, shipDeptKey)) {
    const shipId = getBoardedShipId(charId);
    if (!shipId) return whisper(msg, "Board a ship or clear ship assistance.");
    const unavailable = shipActionError(shipId, shipSysKey);
    if (unavailable) return whisper(msg, unavailable);
    const shipDeptVal = getIntAttr(shipId, "starship_dept_" + shipDeptKey, 0);
    const shipTarget = getIntAttr(shipId, "starship_sys_" + shipSysKey, 0) + shipDeptVal;
    shipAssist = {
      shipId,
      label: shipSysKey + " + " + shipDeptKey + " (" + shipTarget + ")",
      target: shipTarget,
      deptVal: shipDeptVal
    };
  }

  ////////////////////////////////////
  /// EXTRA DICE LOGIC + STA COSTS ///
  ////////////////////////////////////

  const d3 = (args.d3 || "").toLowerCase();
  const d4 = (args.d4 || "").toLowerCase();
  const d5 = (args.d5 || "").toLowerCase();
  const assistRoll = assisting;
  const publicRoll = ("public" in args)
    ? (String(args.public || "0") === "1")
    : !!getIntAttr(charId, "roll_public", 0);
  const focusedRoll = ("focus" in args)
    ? (String(args.focus || "0") === "1")
    : !!getIntAttr(charId, "roll_focused", 0);
  const bonusDice = Math.max(
    0,
    Math.min(
      3,
      parseInt(("bonus" in args) ? args.bonus : String(getIntAttr(charId, "bonus_dice", 0)), 10) || 0
    )
  );

  const hasNewUI = ("d3" in args) || ("d4" in args) || ("d5" in args);

  let diceCount = assistRoll ? 1 : 2;

  // These must exist outside the branch (your current file used them later)
  let momDice = 0;
  let thrDice = 0;

  // What we will apply to STA-Control
  let momSpend = 0;
  let thrGen = 0;

  if (hasNewUI) {
    let extra = 0;

    if (d3 === "mom" || d3 === "thr" || d3 === "free") extra += 1;
    if (d4 === "mom" || d4 === "thr" || d4 === "free") extra += 1;
    if (d5 === "mom" || d5 === "thr" || d5 === "free") extra += 1;

    if (!assistRoll) {
      diceCount = Math.max(2, Math.min(5, 2 + extra));
    }

    if (d3 === "mom") momSpend += 1;
    if (d3 === "thr") thrGen += 1;

    if (d4 === "mom") momSpend += 2;
    if (d4 === "thr") thrGen += 2;

    if (d5 === "mom") momSpend += 3;
    if (d5 === "thr") thrGen += 3;

  } else {
    // Backward compatibility with old dropdown approach:
    momDice = Math.max(0, Math.min(3, parseInt(args.mom || "0", 10) || 0));
    thrDice = Math.max(0, Math.min(3, parseInt(args.thr || "0", 10) || 0));
    if (!assistRoll) {
      diceCount = Math.max(2, Math.min(5, 2 + momDice + thrDice));
    }

    // Old UI doesn't specify tiers, only totals.
    // Apply escalating costs in order:
    // first extra die costs 1, second costs 2, third costs 3.
    const totalExtra = Math.max(0, Math.min(3, momDice + thrDice));
    const costs = [1, 2, 3];

    let remainingMom = momDice;
    let remainingThr = thrDice;

    for (let i = 0; i < totalExtra; i++) {
      const c = costs[i];
      if (remainingMom > 0) {
        momSpend += c;
        remainingMom -= 1;
      } else if (remainingThr > 0) {
        thrGen += c;
        remainingThr -= 1;
      }
    }
  }

  if (npcRoll) {
    // NPC dice are selected directly by the GM, without spending player resources.
    diceCount = Math.max(2, Math.min(5, parseInt(args.npcdice, 10) || 2));
    momSpend = 0;
    thrGen = 0;
  } else if (assistRoll) {
    // Assist is always a single die and should not spend/generate pool resources.
    diceCount = 1;
    momSpend = 0;
    thrGen = 0;
  } else if (bonusDice > 0) {
    diceCount = Math.max(2, Math.min(5, diceCount + bonusDice));
  }

  ////////////////////////////////////
  /// PURCHASE MARKERS FOR TEMPLATE ///
  ////////////////////////////////////

  let die1src = "";
  let die2src = "";
  let die3src = "";
  let die4src = "";
  let die5src = "";

  if (hasNewUI) {
    // New UI: per-die source is explicit
    die3src = d3 === "mom" ? "M" : d3 === "thr" ? "T" : d3 === "free" ? "A" : "";
    die4src = d4 === "mom" ? "M" : d4 === "thr" ? "T" : d4 === "free" ? "A" : "";
    die5src = d5 === "mom" ? "M" : d5 === "thr" ? "T" : d5 === "free" ? "A" : "";
  } else {
    // Old UI: we only know totals, so assign sources in order:
    // Momentum dice first, then Threat dice.
    const srcs = [];
    for (let i = 0; i < momDice; i++) srcs.push("M");
    for (let i = 0; i < thrDice; i++) srcs.push("T");

    die3src = srcs[0] || "";
    die4src = srcs[1] || "";
    die5src = srcs[2] || "";
  }

  const dieSrc = {
    d1: die1src,
    d2: die2src,
    d3: die3src,
    d4: die4src,
    d5: die5src
  };

  if (!assistRoll && !npcRoll && bonusDice > 0) {
    let remainingBonusMarkers = Math.max(0, Math.min(3, bonusDice));
    ["d3", "d4", "d5"].forEach((k) => {
      if (remainingBonusMarkers < 1) return;
      if (!dieSrc[k]) {
        dieSrc[k] = "A";
        remainingBonusMarkers -= 1;
      }
    });
  }

 ////////////////////////////////////
 /// STA-CONTROL ENFORCEMENT ///
 ////////////////////////////////////

const controlId = findControlSheetId();
if (!controlId) {
  whisper(msg, `Use exactly one active character named "STA-Control" with GM-only control.`);
  return;
}

const MOMENTUM_CAP = 6;
const clampMomentum = (n) => Math.max(0, Math.min(MOMENTUM_CAP, parseInt(n, 10) || 0));

const controlMomRaw = getIntAttr(controlId, "gm_momentum", 0);
const controlThr = getIntAttr(controlId, "gm_threat", 0);

// Enforce cap on the authoritative pool value
const controlMom = clampMomentum(controlMomRaw);
if (controlMom !== controlMomRaw) {
  setIntAttr(controlId, "gm_momentum", controlMom);
}

// Pull authoritative roll parameters from STA-Control
const controlCompRange = getIntAttr(controlId, "gm_comp_range", 1);
const controlDifficulty = getIntAttr(controlId, "gm_difficulty", 1);

// Default to STA-Control global task params, but allow explicit args and extask overrides.
let rollCompRange = ("comp" in args) ? (parseInt(args.comp, 10) || controlCompRange) : controlCompRange;
let rollDifficulty = ("diff" in args) ? (parseInt(args.diff, 10) || 0) : controlDifficulty;
let extaskSlot = null;
let extaskResistance = 0;
let isExtaskRoll = false;

if ("extask" in args) {
  const n = parseInt(args.extask, 10);
  if (Number.isFinite(n) && n >= 1 && n <= 6) {
    extaskSlot = n;
    isExtaskRoll = true;
    const p = `extask${n}_`;
    if (!isRoll20GM(msg) &&
        (!getIntAttr(controlId, p + "active", 0) || getIntAttr(controlId, p + "complete", 0))) {
      whisper(msg, "That extended task is no longer active.");
      return;
    }
    rollDifficulty = getIntAttr(controlId, p + "difficulty", 1);
    extaskResistance = getIntAttr(controlId, p + "resistance", 0);
    // Keep complication range global unless you later add a per-task comp-range field.
  }
}

if (momSpend > 0 && controlMom < momSpend) {
  whisper(msg, `Not enough Momentum on STA-Control. Needed ${momSpend}, available ${controlMom}. Roll cancelled. But you can always give the GM more Threat :) `);
  return;
}

// Apply updates before rolling (purchased dice)
const newMom = clampMomentum(controlMom - momSpend);
const newThr = Math.max(0, controlThr + thrGen);

if (momSpend > 0 || controlMom !== controlMomRaw) setIntAttr(controlId, "gm_momentum", newMom);
if (thrGen > 0) setIntAttr(controlId, "gm_threat", newThr);

// Sync visible trackers everywhere
syncPoolMirrors(newMom, newThr);
setIntAttr(controlId, "pool_momentum", newMom);
setIntAttr(controlId, "pool_threat", newThr);

  if (!assistRoll && !npcRoll && (hasNewUI || bonusDice > 0)) clearOfficerDice(charId);
  if (shipAssist) shipAssist.powered = consumeShipBoost(shipAssist.shipId, shipSysKey);
  rollDiceAndOutput({
    who: playerName,
    title: isExtaskRoll
      ? `${attrKey.toUpperCase()} + ${deptKey.toUpperCase()} (TASK ${extaskSlot}${assistRoll ? " • ASSIST" : ""})`
      : `${attrKey.toUpperCase()} + ${deptKey.toUpperCase()}${assistRoll ? " • ASSIST" : ""}`,
    character,
    attributeLabel,
    departmentLabel,
    target,
    deptVal,
    focused: focusedRoll,
    compRange: rollCompRange,
    difficulty: rollDifficulty,
    taskRoll: isExtaskRoll,
    taskSlot: extaskSlot || "",
    taskResistance: extaskResistance,
    diceCount,
    assistRoll,
    dieSrc,
    shipAssist,
    publicRoll,
    sendGmCopy: !(typeof playerIsGM === "function" && playerIsGM(msg.playerid))
  });

});

/* ====================================================================
STA STARSHIP ACTIONS
====================================================================
Purpose:
- Handles !sta-ship-action buttons from the Starship tab station panels.
- Uses the Starship sheet as source of truth for ship stats/states.
- Supports Ship Mode:
  - player : assigned officer character provides Attribute+Department
  - npc    : uses manual NPC vessel roll values on the Starship GM panel
- Rolls fixed-pairing actions now; contextual "Task" actions return guidance.
==================================================================== */

const clearShipDefenses = (function() {
  const STARSHIP_ACTIONS = {
    // Command
    cmd_assist:            { kind: "roll",  station: "Command", stationAttr: "starship_station_command_assigned", label: "Assist", contextPair: true, singleAssist: true },
    cmd_create_trait:      { kind: "roll", station: "Command", stationAttr: "starship_station_command_assigned", label: "Create Trait", contextPair: true, diff: 2 },
    cmd_direct:            { kind: "roll",  station: "Command", stationAttr: "starship_station_command_assigned", label: "Direct", pcAttr: "control", pcDept: "command", singleAssist: true, direct: true },
    cmd_rally:             { kind: "roll", station: "Command", stationAttr: "starship_station_command_assigned", label: "Rally", pcAttr: "presence", pcDept: "command", diff: 0 },

    // Communications
    comms_create_trait:    { kind: "roll", station: "Communications", stationAttr: "starship_station_comms_assigned", label: "Create Trait", contextPair: true, diff: 2 },
    comms_damage_control:  { kind: "roll", station: "Communications", stationAttr: "starship_station_comms_assigned", label: "Damage Control", pcAttr: "presence", pcDept: "engineering", diff: 2 },
    comms_transport:       { kind: "roll", station: "Communications", stationAttr: "starship_station_comms_assigned", label: "Transport", pcAttr: "control", pcDept: "engineering", shipSystem: "sensors", shipDept: "science", diff: 1 },

    // Conn / Helm
    conn_impulse:          { kind: "use",  station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Impulse", note: "Impulse used. Move the ship and update Range / Zone / terrain costs manually.", requiredOperationalSystem: "engines" },
    conn_thrusters:        { kind: "use",  station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Thrusters", note: "Thrusters used. Update positioning / Contact state manually.", requiredOperationalSystem: "engines" },
    conn_attack_pattern:   { kind: "use",  station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Attack Pattern", note: "Attack Pattern active until next turn (allied attacks can be assisted; enemy attacks easier).", setAttrs: { starship_attack_pattern_active: 1 }, requiredOperationalSystem: "engines" },
    conn_create_trait:     { kind: "roll", station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Create Trait", contextPair: true, diff: 2 },
    conn_evasive_action:   { kind: "use",  station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Evasive Action", note: "Evasive Action active until next turn. Enemy attacks become opposed; your attacks suffer +1 Difficulty.", setAttrs: { starship_conn_evasive_active: 1, starship_conn_evasive_active_local: 1, starship_tactical_defensive_fire_active: 0 }, requiredOperationalSystem: "engines" },
    conn_maneuver:         { kind: "roll", station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Maneuver", pcAttr: "control", pcDept: "conn", shipSystem: "engines", shipDept: "conn", diff: 0, requiredOperationalSystem: "engines" },
    conn_ram:              { kind: "roll", station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Ram", requireReservePower: true, pcAttr: "daring", pcDept: "conn", shipSystem: "engines", shipDept: "conn", diff: 2, requiredOperationalSystem: "engines" },
    conn_warp:             { kind: "roll", station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Warp", pcAttr: "control", pcDept: "conn", shipSystem: "engines", shipDept: "conn", diff: 1, requireReservePower: true, requiredOperationalSystem: "engines" },

    // Navigator
    nav_assist:            { kind: "roll",  station: "Navigator", stationAttr: "starship_station_nav_assigned", label: "Assist", contextPair: true, singleAssist: true },
    nav_create_trait:      { kind: "roll", station: "Navigator", stationAttr: "starship_station_nav_assigned", label: "Create Trait", contextPair: true, diff: 2 },

    // Operations / Engineering
    ops_create_trait:      { kind: "roll", station: "Operations / Engineering", stationAttr: "starship_station_ops_assigned", label: "Create Trait", contextPair: true, diff: 2 },
    ops_damage_control:    { kind: "roll", station: "Operations / Engineering", stationAttr: "starship_station_ops_assigned", label: "Damage Control", pcAttr: "presence", pcDept: "engineering", diff: 2 },
    ops_regain_power:      { kind: "roll", station: "Operations / Engineering", stationAttr: "starship_station_ops_assigned", label: "Regain Power", pcAttr: "control", pcDept: "engineering", diff: 1, onSuccessAttrs: { starship_reserve_power_available: 1 }, syncOnSuccess: true },
    ops_regenerate_shields:{ kind: "roll", station: "Operations / Engineering", stationAttr: "starship_station_ops_assigned", label: "Regenerate Shields", pcAttr: "control", pcDept: "engineering", shipSystem: "structure", shipDept: "engineering", diff: 2, requireReservePower: true },
    ops_reroute_power:     { kind: "use",  station: "Operations / Engineering", stationAttr: "starship_station_ops_assigned", label: "Reroute Power", note: "Reroute Power used. Choose target system and track the powered bonus on the next relevant action.", requireReservePower: true },
    ops_transport:         { kind: "roll", station: "Operations / Engineering", stationAttr: "starship_station_ops_assigned", label: "Transport", pcAttr: "control", pcDept: "engineering", shipSystem: "sensors", shipDept: "science", diff: 1 },

    // Sensor Operations
    sensors_calibrate:     { kind: "use",  station: "Sensor Operations", stationAttr: "starship_station_sensors_assigned", label: "Calibrate Sensors", note: "Calibrate Sensors used. On the next Sensor Ops action, ignore one trait or re-roll 1d20.", setAttrs: { starship_sensors_calibrate_ready: 1 } },
    sensors_launch_probe:  { kind: "use",  station: "Sensor Operations", stationAttr: "starship_station_sensors_assigned", label: "Launch Probe", note: "Launch Probe used. Set the Probe Zone field and remember probes can be targeted as Small Craft." },
    sensors_create_trait:  { kind: "roll", station: "Sensor Operations", stationAttr: "starship_station_sensors_assigned", label: "Create Trait", contextPair: true, diff: 2, setAttrs: { starship_sensors_calibrate_ready: 0 } },
    sensors_reveal:        { kind: "roll", station: "Sensor Operations", stationAttr: "starship_station_sensors_assigned", label: "Reveal", pcAttr: "reason", pcDept: "science", shipSystem: "sensors", shipDept: "science", diff: 3, setAttrs: { starship_sensors_calibrate_ready: 0 } },
    sensors_scan_weakness: { kind: "roll", station: "Sensor Operations", stationAttr: "starship_station_sensors_assigned", label: "Scan For Weakness", pcAttr: "control", pcDept: "science", shipSystem: "sensors", shipDept: "security", diff: 2, setAttrs: { starship_sensors_calibrate_ready: 0 } },
    sensors_sensor_sweep:  { kind: "roll", station: "Sensor Operations", stationAttr: "starship_station_sensors_assigned", label: "Sensor Sweep", pcAttr: "reason", pcDept: "science", shipSystem: "sensors", shipDept: "science", diff: 1, setAttrs: { starship_sensors_calibrate_ready: 0 } },

    // Tactical
    tactical_calibrate_weapons: { kind: "use", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Calibrate Weapons", note: "Calibrate Weapons used. Next attack gains +1 damage.", setAttrs: { starship_tactical_calibrate_weapons_ready: 1 } },
    tactical_prepare:      { kind: "use",  station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Prepare", note: "Choose a readiness change." },
    tactical_targeting_solution: { kind: "use", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Targeting Solution", note: "Targeting Solution active. Set a target and apply its bonus on the next attack.", setAttrs: { starship_tactical_targeting_solution_ready: 1 } },
    tactical_create_trait: { kind: "roll", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Create Trait", contextPair: true, diff: 2 },
    tactical_defensive_fire: { kind: "use", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Defensive Fire", note: "Defensive Fire active until next turn. Enemy attacks become opposed; cannot overlap with Evasive Action.", setAttrs: { starship_tactical_defensive_fire_active: 1, starship_conn_evasive_active: 0, starship_conn_evasive_active_local: 0 } },
    tactical_fire:         { kind: "roll", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Fire", pcAttr: "control", pcDept: "security", shipSystem: "weapons", shipDept: "security", diff: 2, requiredOperationalSystem: "weapons", requireWeaponsArmed: true, weaponAware: true, setAttrs: { starship_tactical_calibrate_weapons_ready: 0, starship_tactical_targeting_solution_ready: 0 } },
    tactical_modulate_shields: { kind: "use", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Modulate Shields", note: "Modulate Shields active until your next turn. Resistance increases by 2 (cannot be used at Shields 0).", setAttrs: { starship_tactical_modulate_shields_active: 1 } },
    tactical_tractor_beam: { kind: "roll", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Tractor Beam", pcAttr: "control", pcDept: "security", shipSystem: "structure", shipDept: "security", diff: 2 },

    // Prep action (opens fire modal on PC sheet)
    prepare_fire: { kind: "prep", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Prepare Fire", requiredOperationalSystem: "weapons", requireWeaponsArmed: true },

    // Defense actions (triggered by API button links in chat, not by sheet buttons)
    defend_evasive: { kind: "defend", station: "Conn", stationAttr: "starship_station_conn_assigned", label: "Evasive Defense", pcAttr: "daring", pcDept: "conn", shipSystem: "structure", shipDept: "conn" },
    defend_fire:    { kind: "defend", station: "Tactical", stationAttr: "starship_station_tactical_assigned", label: "Defensive Fire Response", pcAttr: "daring", pcDept: "security", shipSystem: "weapons", shipDept: "security" }
  };

  const ATTR_KEYS = {
    control: "control",
    daring: "daring",
    fitness: "fitness",
    insight: "insight",
    presence: "presence",
    reason: "reason"
  };

  const DEPT_KEYS = {
    command: "command",
    conn: "conn",
    security: "security",
    engineering: "engineering",
    science: "science",
    medicine: "medicine"
  };

  const pretty = (s) => String(s || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());

  function getStarshipSystemOperationalState(shipId, systemKey) {
    const breaches = getIntAttr(shipId, `starship_breach_${systemKey}`, 0);
    const patched = !!getIntAttr(shipId, `starship_breach_${systemKey}_patched`, 0);
    const destroyed = !!getIntAttr(shipId, `starship_breach_${systemKey}_destroyed`, 0);
    const operational = !destroyed && (breaches <= 0 || patched);

    let label = "Online";
    if (destroyed) {
      label = "Destroyed";
    } else if (breaches > 0 && patched) {
      label = "Patched";
    } else if (breaches > 0) {
      label = "Offline";
    }

    return { operational, label };
  }

  // Weapons damage bonus table (CORE p.226)
  function getWeaponsDamageBonus(weaponsSystemValue) {
    if (weaponsSystemValue <= 6) return 0;
    if (weaponsSystemValue <= 8) return 1;
    if (weaponsSystemValue <= 10) return 2;
    if (weaponsSystemValue <= 12) return 3;
    return 4; // 13+
  }

  // Random System Hit table (CORE p.311)
  var SYSTEM_HIT_TABLE = [
    { min: 1, max: 1, system: "Communications" },
    { min: 2, max: 2, system: "Computers" },
    { min: 3, max: 6, system: "Engines" },
    { min: 7, max: 9, system: "Sensors" },
    { min: 10, max: 17, system: "Structure" },
    { min: 18, max: 20, system: "Weapons" }
  ];

  function rollSystemHit() {
    var roll = randomInteger(20);
    var system = "Structure";
    for (var i = 0; i < SYSTEM_HIT_TABLE.length; i++) {
      if (roll >= SYSTEM_HIT_TABLE[i].min && roll <= SYSTEM_HIT_TABLE[i].max) {
        system = SYSTEM_HIT_TABLE[i].system;
        break;
      }
    }
    return { roll: roll, system: system };
  }

  // Build Fire damage report whisper (called on successful hit)
  function buildFireDamageReport(opts, hit) {
    var wName = opts.weaponName;
    var wType = opts.weaponType;
    var wRange = opts.weaponRange;
    var wDamage = opts.weaponDamage;
    var wQualities = opts.weaponQualities;
    var weaponsBonus = opts.weaponsBonus;
    var calibrateBonus = opts.calibrateBonus;
    var hasTargetingSolution = opts.hasTargetingSolution;
    var totalDamage = wDamage + weaponsBonus + calibrateBonus;

    var lines = [];
    lines.push("<b>FIRE RESULT: " + wName + "</b>");
    lines.push("<b>Weapon:</b> " + wName + " (" + (wType || "energy") + ")" +
      (wRange ? " &bull; Range: " + wRange : "") +
      (wQualities ? " &bull; " + wQualities : ""));

    var damageBreakdown = wDamage + " (base)";
    if (weaponsBonus > 0) damageBreakdown += " + " + weaponsBonus + " (Weapons bonus)";
    if (calibrateBonus > 0) damageBreakdown += " + " + calibrateBonus + " (Calibrate)";
    lines.push("<b>Damage:</b> " + damageBreakdown + " = <b>" + totalDamage + "D</b>");

    if (hasTargetingSolution) {
      lines.push("<b>System Hit:</b> Targeting Solution active &mdash; <i>choose the target system</i>");
    } else {
      lines.push("<b>System Hit:</b> d20 = " + hit.roll + " &rarr; <b>" + hit.system + "</b>");
    }

    if (wType === "torpedo") {
      lines.push(opts.npc ? "<i>1 Threat spent (NPC torpedo)</i>" : "<i>+1 Threat added (torpedo attack)</i>");
    }

    lines.push("<b>Momentum Spends:</b> Added Damage (2M = +1, repeatable) &bull; Devastating Attack (2M = random system, half damage rounded up)");

    return lines.join("<br>");
  }

  function getFireWeaponTypeLabel(wType) {
    if (wType === "torpedo") return "Torpedo \u2022 Base 3 \u2022 +1 Threat";
    return "Energy \u2022 Base 2";
  }

  function isFireableWeaponType(wType) {
    return wType === "energy" || wType === "torpedo";
  }

  function applyStarshipStateUpdates(shipId, updates) {
    if (!updates) return;
    Object.keys(updates).forEach((attrName) => {
      const value = updates[attrName];
      if (typeof value === "number" || /^[0-9-]+$/.test(String(value))) {
        setIntAttr(shipId, attrName, value);
      } else {
        setTextAttr(shipId, attrName, value);
      }
    });
    syncBridgeMirrors(shipId);
  }


  function roleForAction(meta) {
    return meta.stationAttr.slice("starship_station_".length, -"_assigned".length);
  }

  function officersAt(shipId, role) {
    return getShipBridgeConfig(shipId)
      .filter(slot => slot.enabled && slot.role === role && slot.assignedId)
      .map(slot => slot.assignedId);
  }

  const MINOR_ACTIONS = new Set([
    "conn_impulse", "conn_thrusters", "sensors_calibrate", "sensors_launch_probe",
    "tactical_calibrate_weapons", "tactical_prepare", "tactical_targeting_solution"
  ]);

  function resolveActor(msg, shipId, pcId, actionId, meta, override) {
    const role = roleForAction(meta);
    const npc = shipIsNPC(shipId);
    if (pcId) {
      if (npc || !canControlCharacter(msg, pcId)) return { error: "You cannot act as that officer." };
      const currentRole = getBridgeRoleForPC(shipId, pcId);
      if (!currentRole) return { error: "Board this ship and claim a station before acting." };
      if (override) {
        if (role === "command" || MINOR_ACTIONS.has(actionId)) {
          return { error: "Override is for another station's major actions. Command is excluded." };
        }
      } else if (currentRole !== role && !(currentRole === "xo" && role === "command")) {
        return { error: "This action is at a different station. Use Override for an eligible action." };
      }
      return { officerId: pcId, role: currentRole, npc: false };
    }
    if (!isRoll20GM(msg) || override) return { error: "Use the station button on your own character sheet." };
    if (npc || meta.kind !== "roll") return { npc };
    const ids = officersAt(shipId, role);
    if (ids.length !== 1) {
      return { error: ids.length ? "Multiple officers at this station. Roll from the acting officer's sheet."
        : "Assign an officer to this station before rolling." };
    }
    return { officerId: ids[0], role, npc: false };
  }

  function canTarget(shipId, targetId, gm) {
    const target = targetId && getObj("character", targetId);
    return !!(target && targetId !== shipId && !target.get("archived") &&
      (getIntAttr(targetId, "starship_visible_to_players", 0) ||
       (gm && getIntAttr(targetId, "starship_player_selectable", 0))));
  }

  function readFireTarget(shipId, pcId, args, gm) {
    let targetId = "";
    const ships = findObjs({ type: "character" }) || [];
    if ("targetslot" in args) {
      if (!pcId || !/^[0-6]$/.test(args.targetslot)) return { error: "Reopen Fire to select a target." };
      if (args.targetslot !== "0") {
        targetId = getTextAttr(pcId, "bridge_fire_tgt_" + args.targetslot + "_id").trim();
        if (!targetId) return { error: "Target unavailable. Reopen Fire." };
      }
    } else if (args.targetid) {
      targetId = args.targetid;
    } else {
      const name = (args.target || getTextAttr(shipId, "starship_primary_target")).trim().toLowerCase();
      if (name) {
        const matches = ships.filter(c => canTarget(shipId, c.id, gm) && String(c.get("name")).trim().toLowerCase() === name);
        if (matches.length !== 1) return { error: "Select one visible target using the Fire panel or a unique ship name." };
        targetId = matches[0].id;
      }
    }
    if (targetId && !canTarget(shipId, targetId, gm)) return { error: "Target unavailable. Reopen Fire." };
    if (!targetId && ships.some(c => canTarget(shipId, c.id, false))) {
      return { error: "Select a target before firing." };
    }
    return { targetId };
  }

  function readAttack(shipId, pcId, args, npc, gm) {
    const target = readFireTarget(shipId, pcId, args, gm);
    if (target.error) return target;
    const slot = args.weapon || "1";
    if (!/^[1-4]$/.test(slot)) return { error: "Choose a valid weapon slot." };
    const prefix = "starship_weapon" + slot + "_";
    const weaponName = getTextAttr(shipId, prefix + "name").trim();
    const weaponType = getTextAttr(shipId, prefix + "type").trim().toLowerCase();
    if (!weaponName || !isFireableWeaponType(weaponType)) {
      return { error: "Select a configured energy weapon or torpedo." };
    }
    const id = target.targetId;
    const weaponDamage = getIntAttr(shipId, prefix + "damage", 0);
    if (weaponDamage < 1) return { error: "Set this weapon's base damage before firing." };
    return {
      npc, weaponName, weaponType, targetId: id,
      weaponDamage,
      weaponRange: getTextAttr(shipId, prefix + "range"),
      weaponQualities: getTextAttr(shipId, prefix + "qualities"),
      weaponsBonus: getWeaponsDamageBonus(getIntAttr(shipId, "starship_sys_weapons", 0)),
      calibrateBonus: getIntAttr(shipId, "starship_tactical_calibrate_weapons_ready", 0) ? 1 : 0,
      hasTargetingSolution: !!getIntAttr(shipId, "starship_tactical_targeting_solution_ready", 0),
      defense: !id ? "" : getIntAttr(id, "starship_conn_evasive_active", 0) ? "defend_evasive"
        : getIntAttr(id, "starship_tactical_defensive_fire_active", 0) ? "defend_fire" : ""
    };
  }

  function reportHit(shipId, fire, msg, who) {
    const hit = fire.hasTargetingSolution ? null : rollSystemHit();
    whisperPlayerAndGm(msg, who, buildFireDamageReport(fire, hit));
    if (fire.targetId) {
      const key = hit ? shipSystemKey(hit.system) : "";
      queueShipDamage(fire.targetId, fire.weaponDamage + fire.weaponsBonus + fire.calibrateBonus,
        key, fire.weaponQualities, shipId);
    }
  }

  // Construct a roll without changing the ship, the crew's controls, or the shared pools.
  function planRoll(shipId, meta, actor, args, options, defense) {
    const { officerId, npc } = actor;
    const controlId = findControlSheetId();
    const manual = (field, fallback) => getIntAttr(shipId, "starship_npc_roll_" + field, 0) || fallback;
    const quality = getTextAttr(shipId, "starship_npc_crew_quality", "basic").toLowerCase();
    const tier = Math.max(1, ["basic", "proficient", "talented", "exceptional"].indexOf(quality) + 1);
    const attr = npc ? manual("attr", tier + 7) : getIntAttr(officerId, ATTR_KEYS[meta.pcAttr], 0);
    const dept = npc ? manual("dept", tier) : getIntAttr(officerId, DEPT_KEYS[meta.pcDept], 0);
    const focused = npc || ("focus" in args ? args.focus === "1" : !!getIntAttr(officerId, "roll_focused", 0));
    const publicRoll = !npc && ("public" in args ? args.public === "1" : !!getIntAttr(officerId, "roll_public", 0));
    const compRange = options.compRange != null ? options.compRange :
      (controlId ? getIntAttr(controlId, "gm_comp_range", 1) : 1);
    let assist = null;
    if (meta.shipSystem && meta.shipDept) {
      const system = getIntAttr(shipId, "starship_sys_" + meta.shipSystem, 0);
      const department = getIntAttr(shipId, "starship_dept_" + meta.shipDept, 0);
      assist = {
        shipId, target: system + department, deptVal: department,
        label: pretty(meta.shipSystem) + " + " + pretty(meta.shipDept) + " (" + (system + department) + ")"
      };
    }

    let momentum = 0, threat = 0;
    const dieSrc = [];
    if (!npc && !defense && !meta.singleAssist) {
      for (let n = 3; n <= 5; n++) {
        const source = getTextAttr(officerId, "buy_die" + n, "none");
        if (source === "mom") { momentum += n - 2; dieSrc.push("M"); }
        if (source === "thr") { threat += n - 2; dieSrc.push("T"); }
        if (source === "free") dieSrc.push("A");
      }
      const bonus = Math.min(3, getIntAttr(officerId, "bonus_dice", 0));
      for (let i = 0; i < bonus && dieSrc.length < 3; i++) dieSrc.push("A");
    }
    return {
      cost: { momentum: momentum + (meta.direct && !npc ? 1 : 0), threat },
      roll: {
        shipName: getCharName(shipId), character: npc ? "NPC Vessel Crew" : getCharName(officerId),
        station: actor.role === "xo" && roleForAction(meta) === "command" ? "XO" : meta.station,
        rollMode: (npc ? "NPC Vessel" : "Player-Crewed") + (options.range ? " • Range " + options.range : ""),
        attributeLabel: meta.pcAttr + " (" + attr + ")", departmentLabel: meta.pcDept + " (" + dept + ")",
        target: attr + dept, deptVal: dept, focused, publicRoll, gmOnly: npc, defense,
        compRange, diceCount: meta.singleAssist ? 1 : 2 + dieSrc.length, dieSrc, assist, singleAssist: !!meta.singleAssist
      }
    };
  }

  function planCosts(cost, setup, npc, fire) {
    const torpedo = fire && fire.weaponType === "torpedo";
    const spend = (setup.extraThreat || 0) + (npc && torpedo ? 1 : 0);
    const add = cost.threat + (!npc && torpedo ? 1 : 0);
    if (!(spend || add || cost.momentum)) return {};
    const control = findControlSheetId();
    if (!control) return { error: "STA-Control is required for these costs." };
    const available = clampMomentum(getIntAttr(control, "gm_momentum", 0));
    const threat = getIntAttr(control, "gm_threat", 0);
    if (cost.momentum > available) return { error: "Not enough Momentum. Need " + cost.momentum + ", have " + available + ". Roll cancelled." };
    if (spend > threat) return { error: "Not enough Threat. Need " + spend + ", have " + threat + ". Roll cancelled." };
    return {
      commit() {
        const nextMom = available - cost.momentum;
        const nextThreat = threat + add - spend;
        if (cost.momentum) {
          setIntAttr(control, "gm_momentum", nextMom);
          setIntAttr(control, "pool_momentum", nextMom);
        }
        if (spend || add) {
          setIntAttr(control, "gm_threat", nextThreat);
          setIntAttr(control, "pool_threat", nextThreat);
        }
        syncPoolMirrors(nextMom, nextThreat);
      }
    };
  }

  function commitRoll(shipId, actor, meta, setup, costs, plan) {
    if (costs.commit) costs.commit();
    if (setup.commit) setup.commit();
    if (meta.requireReservePower && !actor.npc) {
      setIntAttr(shipId, "starship_reserve_power_available", 0);
      syncBridgeMirrors(shipId);
    }
    if (plan && plan.roll.assist) plan.roll.assist.powered = consumeShipBoost(shipId, meta.shipSystem);
    applyStarshipStateUpdates(shipId, meta.setAttrs);
    if (plan && !actor.npc && !plan.roll.defense && !plan.roll.singleAssist) {
      clearOfficerDice(actor.officerId);
    }
  }

  // Keep the original request in the sandbox. Chat buttons carry only the
  // defending ship and a one-use reference, never editable damage or successes.
  const defenses = new Map();
  let defenseSerial = 0;

  function defenseLink(entry, label, action, pcId) {
    return "[" + label + "](!sta-ship-action --shipid " + entry.targetId +
      " --action " + action + " --pending " + entry.id + (pcId ? " --charid " + pcId : "") + ")";
  }

  function gmDefenseOptions(entry) {
    return defenseLink(entry, "Resolve unopposed", "skip_defense") + " " +
      defenseLink(entry, "Cancel attack", "cancel_defense");
  }

  function notifyOfficer(officerId, message) {
    const officer = getObj("character", officerId);
    if (!officer) return;
    const ids = String(officer.get("controlledby") || "").split(",").map(s => s.trim());
    const players = ids.includes("all") ? findObjs({ type: "player" }) : ids.map(pid => pid && getObj("player", pid));
    players.forEach(player => {
      if (!player || isRoll20GM({ playerid: player.id })) return;
      const name = getPlayerDisplayName({ playerid: player.id });
      if (name) sendChat("STA Starship", '/w "' + name + '" ' + message);
    });
  }

  function requestDefense(msg, shipId, fire, signature) {
    const id = Date.now().toString(36) + "-" + (++defenseSerial);
    const targetId = fire.targetId;
    const meta = STARSHIP_ACTIONS[fire.defense];
    const npc = shipIsNPC(targetId);
    const entry = { id, shipId, targetId, msg, action: fire.defense, npc, signature, rolling: false,
      expires: Date.now() + 30 * 60 * 1000 };
    defenses.set(id, entry);
    if (npc) {
      rollDefense(msg, entry, "");
      return;
    }

    const officers = officersAt(targetId, roleForAction(meta));
    const text = "<b>" + damageName(targetId) + " • " + meta.label + "</b><br>";
    const buttons = [];
    officers.forEach(officerId => {
      const button = defenseLink(entry, "Roll Defense", entry.action, officerId);
      buttons.push(damageName(officerId) + " " + button);
      notifyOfficer(officerId, text + button);
    });
    buttons.push(gmDefenseOptions(entry));
    sendChat("STA Starship", "/w gm " + text + buttons.join("<br>"));
    whisper(msg, "Waiting for " + getCharName(targetId) + " to resolve " + meta.label + ". No attack costs spent yet.");
  }

  function answerDefense(msg, args) {
    const entry = defenses.get(args.pending);
    if (!entry || entry.targetId !== args.shipid || entry.rolling) {
      return whisper(msg, "No matching defense is pending.");
    }
    const gm = isRoll20GM(msg);
    if (gm && args.action === "cancel_defense") {
      defenses.delete(entry.id);
      return whisperPlayerAndGm(entry.msg, getPlayerDisplayName(entry.msg), "The GM cancelled this attack.");
    }
    if (gm && args.action === "skip_defense") {
      defenses.delete(entry.id);
      return runShipAction(entry.msg, { signature: entry.signature, skip: true });
    }
    const id = args.charid;
    if (entry.npc || args.action !== entry.action || !id || !canControlCharacter(msg, id) ||
        !officersAt(entry.targetId, roleForAction(STARSHIP_ACTIONS[entry.action])).includes(id)) {
      return whisper(msg, "Only the assigned defender or GM can roll this defense.");
    }
    // Recheck the original attack before the defender commits any resources.
    if (!runShipAction(entry.msg, { signature: entry.signature, checkOnly: true })) {
      defenses.delete(entry.id);
      return whisper(msg, "The attack changed or is no longer valid. No defense rolled.");
    }
    rollDefense(msg, entry, id);
  }

  function rollDefense(msg, entry, officerId) {
    const { targetId, action, npc, id } = entry;
    const meta = STARSHIP_ACTIONS[action];
    const actor = { officerId, npc };
    const options = getShipRollOptions(targetId, action);
    const setup = prepareShipTask(targetId, action, meta, {}, msg);
    const plan = planRoll(targetId, meta, actor, {}, options, true);
    const costs = planCosts(plan.cost, setup, npc, null);
    if (setup.error || costs.error) {
      sendChat("STA Starship", "/w gm " + damageName(targetId) + " defense unavailable. " +
        (setup.error || costs.error) + "<br>" + gmDefenseOptions(entry));
      return whisper(entry.msg, "Attack pending. The defending ship requires GM attention.");
    }
    entry.rolling = true;
    commitRoll(targetId, actor, meta, setup, costs, plan);
    rollStarshipDiceAndOutput({
      ...plan.roll, msg, who: getPlayerDisplayName(msg), title: "DEFENSE • " + meta.label.toUpperCase(),
      onError: () => defenses.delete(id),
      onSuccess(successes) {
        if (!defenses.delete(id)) return; // The scene may have ended during the roll.
        runShipAction(entry.msg, { signature: entry.signature, successes, officerId });
      }
    });
  }

  function runShipAction(msg, response) {
    const args = parseArgs(msg.content);
    const who = getPlayerDisplayName(msg);
    const shipId = String(args.shipid || "").trim();
    const actionId = String(args.action || "").trim();
    const pcId = String(args.charid || "").trim();
    const gm = isRoll20GM(msg);
    if (!response && (args.pending || /^defend_|^(skip|cancel)_defense$/.test(actionId))) {
      return answerDefense(msg, args);
    }
    const ship = shipId && getObj("character", shipId);
    if (!ship || ship.get("archived") || ship.get("name") === "STA-Control" || !isShipRecord(shipId)) {
      return whisper(msg, "Select an active ship.");
    }
    if (!Object.prototype.hasOwnProperty.call(STARSHIP_ACTIONS, actionId)) {
      return whisper(msg, "Choose a valid ship action.");
    }
    let meta = STARSHIP_ACTIONS[actionId];
    const fireOverride = actionId === "tactical_fire" ? Number(args.fireoverride) || 0 : 0;
    const overridePenalty = "override" in args ? Math.min(5, Math.max(1, parseInt(args.override, 10) || 1))
      : Math.min(5, Math.max(0, Math.trunc(fireOverride)));
    const actor = resolveActor(msg, shipId, pcId, actionId, meta, overridePenalty);
    if (actor.error) return whisper(msg, actor.error);
    const shipName = ship.get("name") || "Starship";
    const station = actor.role === "xo" && roleForAction(meta) === "command" ? "XO" : meta.station;
    const reject = error => {
      whisperPlayerAndGm(msg, who, "<b>" + shipName + " • " + station + " • " + meta.label + "</b> " + error);
      return false;
    };

    // Contextual actions use the acting officer's current console choices.
    if (meta.contextPair) {
      const officer = actor.officerId;
      const pcAttr = actor.npc ? "Crew" : getTextAttr(officer, "selected_attribute", "control");
      const pcDept = actor.npc ? "Quality" : getTextAttr(officer, "selected_department", "command");
      if (!actor.npc && (!Object.prototype.hasOwnProperty.call(ATTR_KEYS, pcAttr) ||
          !Object.prototype.hasOwnProperty.call(DEPT_KEYS, pcDept))) {
        return reject("Choose an attribute and department on your Roll Console.");
      }
      meta = Object.assign({}, meta, {pcAttr, pcDept});
      if (officer && !meta.singleAssist) {
        const sys = shipSystemKey(getTextAttr(officer, "selected_ship_system"));
        const dept = getTextAttr(officer, "selected_ship_department");
        if (sys && Object.prototype.hasOwnProperty.call(DEPT_KEYS, dept)) {
          meta.shipSystem = sys;
          meta.shipDept = dept;
        }
      }
    }
    if (actionId === "tactical_prepare") {
      const readiness = {
        raise: ["starship_shields_raised", 1, "Defenses raised."],
        lower: ["starship_shields_raised", 0, "Defenses lowered."],
        arm: ["starship_weapons_armed", 1, "Weapons armed."],
        disarm: ["starship_weapons_armed", 0, "Weapons disarmed."]
      };
      if (!Object.prototype.hasOwnProperty.call(readiness, args.ready)) return reject(meta.note);
      const [field, value, note] = readiness[args.ready];
      meta = Object.assign({}, meta, {note, setAttrs: {[field]: value}});
    }
    if (actionId === "tactical_tractor_beam" && getIntAttr(shipId, "starship_uses_grappler", 0)) {
      meta = Object.assign({}, meta, {
        label: "Grappler Cable",
        grapplerNote: "If the target breaks free, roll d20 vs Weapons (" + getIntAttr(shipId, "starship_sys_weapons", 0) + "). Roll above = cable damaged until repaired."
      });
    }
    if (meta.requiredOperationalSystem) {
      const system = getStarshipSystemOperationalState(shipId, meta.requiredOperationalSystem);
      if (!system.operational) return reject(pretty(meta.requiredOperationalSystem) + " is " + system.label.toLowerCase() + ".");
    }
    if (actor.npc) {
      if (actionId === "ops_regain_power" || (meta.requireReservePower && actionId !== "conn_warp")) {
        return reject("NPC ships have no Reserve Power for this action.");
      }
      if (actionId === "conn_warp" && getIntAttr(shipId, "starship_breach_engines", 0) > 0) {
        return reject("NPC ships cannot warp with an Engines breach.");
      }
    } else if (meta.requireReservePower && !getIntAttr(shipId, "starship_reserve_power_available", 0)) {
      return reject("Reserve Power is unavailable.");
    }
    if (meta.requireWeaponsArmed && !getIntAttr(shipId, "starship_weapons_armed", 0)) {
      return reject("Weapons are not armed. Use Tactical Prepare first.");
    }
    if (!response && (meta.kind === "prep" || meta.weaponAware) &&
        Array.from(defenses.values()).some(entry => entry.shipId === shipId)) {
      return reject("An attack is already awaiting defense. Resolve it or ask the GM to cancel.");
    }
    if (meta.kind === "prep" || (meta.weaponAware && overridePenalty && !args.weapon && !("targetslot" in args))) {
      if (!pcId) return reject("Open Fire from the acting officer's sheet.");
      // Populate weapon slots (1-4, skip tractor/other)
      var firstFireableSlot = 0;
      for (var pw = 1; pw <= 4; pw++) {
        var pwName = getTextAttr(shipId, "starship_weapon" + pw + "_name", "").trim();
        var pwType = (getTextAttr(shipId, "starship_weapon" + pw + "_type", "") || "").trim().toLowerCase();
        if (pwName && isFireableWeaponType(pwType)) {
          if (!firstFireableSlot) firstFireableSlot = pw;
          var pwRange = getTextAttr(shipId, "starship_weapon" + pw + "_range", "").trim();
          var pwDmg = getIntAttr(shipId, "starship_weapon" + pw + "_damage", 0);
          var pwQual = getTextAttr(shipId, "starship_weapon" + pw + "_qualities", "").trim();
          var pwParts = [];
          if (pwRange) pwParts.push(pwRange);
          if (pwDmg) pwParts.push(pwDmg + "D");
          if (pwQual) pwParts.push(pwQual);
          setTextAttr(pcId, "bridge_fire_wpn_" + pw + "_name", pwName);
          setTextAttr(pcId, "bridge_fire_wpn_" + pw + "_summary", pwParts.join(" \u2022 "));
          setTextAttr(pcId, "bridge_fire_wpn_" + pw + "_type_label", getFireWeaponTypeLabel(pwType));
          setIntAttr(pcId, "bridge_fire_wpn_" + pw + "_show", 1);
        } else {
          setTextAttr(pcId, "bridge_fire_wpn_" + pw + "_name", "");
          setTextAttr(pcId, "bridge_fire_wpn_" + pw + "_summary", "");
          setTextAttr(pcId, "bridge_fire_wpn_" + pw + "_type_label", "");
          setIntAttr(pcId, "bridge_fire_wpn_" + pw + "_show", 0);
        }
      }

      if (!firstFireableSlot) {
        whisperPlayerAndGm(msg, who, `<b>${shipName} • Tactical • Fire</b>: No fireable weapons configured (energy or torpedo). Configure weapons on the Starship sheet.`);
        return;
      }

      // Populate target slots (visible_to_players, exclude self)
      var ptAllChars = findObjs({ type: "character" }) || [];
      var ptTargets = [];
      ptAllChars.forEach(function (c) {
        if (canTarget(shipId, c.id, false)) {
          ptTargets.push(c);
        }
      });

      var PT_TARGET_SLOTS = 6;
      // If remembered target is beyond slot 6, bump it into slot 6
      var lastTargetId = getTextAttr(pcId, "bridge_fire_last_target_id", "").trim();
      if (lastTargetId && ptTargets.length > PT_TARGET_SLOTS) {
        var lastInRange = false;
        for (var lti = 0; lti < Math.min(ptTargets.length, PT_TARGET_SLOTS); lti++) {
          if (ptTargets[lti].id === lastTargetId) { lastInRange = true; break; }
        }
        if (!lastInRange) {
          // Find the remembered target and swap it into slot 6 position
          for (var ltj = PT_TARGET_SLOTS; ltj < ptTargets.length; ltj++) {
            if (ptTargets[ltj].id === lastTargetId) {
              var swapped = ptTargets[PT_TARGET_SLOTS - 1];
              ptTargets[PT_TARGET_SLOTS - 1] = ptTargets[ltj];
              ptTargets[ltj] = swapped;
              break;
            }
          }
        }
      }

      if (ptTargets.length > PT_TARGET_SLOTS) {
        whisper(msg, "Showing first " + PT_TARGET_SLOTS + " of " + ptTargets.length + " visible targets.");
      }

      var firstTargetSlot = 0;
      for (var pt = 1; pt <= PT_TARGET_SLOTS; pt++) {
        if (pt <= ptTargets.length) {
          if (!firstTargetSlot) firstTargetSlot = pt;
          var ptName = String(ptTargets[pt - 1].get("name") || "Unknown");
          var ptMode = (getTextAttr(ptTargets[pt - 1].id, "starship_control_mode", "player") || "player").trim().toLowerCase();
          setTextAttr(pcId, "bridge_fire_tgt_" + pt + "_name", ptName);
          setTextAttr(pcId, "bridge_fire_tgt_" + pt + "_id", ptTargets[pt - 1].id);
          setTextAttr(pcId, "bridge_fire_tgt_" + pt + "_mode", ptMode === "npc" ? "NPC" : "Player");
          setIntAttr(pcId, "bridge_fire_tgt_" + pt + "_show", 1);
        } else {
          setTextAttr(pcId, "bridge_fire_tgt_" + pt + "_name", "");
          setTextAttr(pcId, "bridge_fire_tgt_" + pt + "_id", "");
          setTextAttr(pcId, "bridge_fire_tgt_" + pt + "_mode", "");
          setIntAttr(pcId, "bridge_fire_tgt_" + pt + "_show", 0);
        }
      }

      // Clamp weapon selection to a fireable slot
      var curWpn = getIntAttr(pcId, "bridge_fire_weapon_slot", 0);
      if (curWpn < 1 || curWpn > 4 || !getIntAttr(pcId, "bridge_fire_wpn_" + curWpn + "_show", 0)) {
        setIntAttr(pcId, "bridge_fire_weapon_slot", firstFireableSlot);
      }

      // Remap target selection by last-used target ID
      var remappedTgt = 0;
      if (lastTargetId) {
        for (var rmi = 0; rmi < Math.min(ptTargets.length, PT_TARGET_SLOTS); rmi++) {
          if (ptTargets[rmi].id === lastTargetId) { remappedTgt = rmi + 1; break; }
        }
      }
      if (!remappedTgt && firstTargetSlot) remappedTgt = firstTargetSlot;
      setIntAttr(pcId, "bridge_fire_target_slot", remappedTgt);

      setIntAttr(pcId, "bridge_fire_override", overridePenalty);
      // Open modal
      setIntAttr(pcId, "bridge_fire_modal_show", 1);
      return;
    }


    const fire = meta.weaponAware ? readAttack(shipId, pcId, args, actor.npc, gm && !pcId) : null;
    if (fire && fire.error) return reject(fire.error);
    if (!response && fire && "fireoverride" in args && (!pcId || !getIntAttr(pcId, "bridge_fire_modal_show", 0) ||
        getIntAttr(pcId, "bridge_fire_override", 0) !== overridePenalty)) {
      return reject("Reopen the Fire panel before confirming this attack.");
    }

    const options = getShipRollOptions(shipId, actionId);
    const setup = prepareShipTask(shipId, actionId, meta, args, msg);
    if (setup.error) return reject(setup.error);
    if (meta.direct && actor.npc) setup.extraThreat += 1;
    const plan = meta.kind === "roll" ? planRoll(shipId, meta, actor, args, options, false) : null;
    const costs = planCosts(plan ? plan.cost : { momentum: 0, threat: 0 }, setup, actor.npc, fire);
    if (costs.error) return reject(costs.error);

    if (fire) {
      // Freeze the selected ship, weapon and participants across asynchronous
      // chat prompts. Re-run validation and affordability when defense returns.
      const signature = JSON.stringify([actor, fire, fire.targetId && shipIsNPC(fire.targetId), plan.cost,
        plan.roll.diceCount, plan.roll.focused]);
      if (response) {
        if (signature !== response.signature) return reject("The attack changed. Select the weapon and target again.");
        if (response.checkOnly) return true;
      } else if (fire.defense) {
        if (pcId) setIntAttr(pcId, "bridge_fire_modal_show", 0);
        return requestDefense(msg, shipId, fire, signature);
      }
    }
    if (response && !fire) return reject("This attack is no longer pending.");

    // Nothing below this point may reject a task for lack of setup or resources.
    commitRoll(shipId, actor, meta, setup, costs, plan);
    if (!plan) {
      const tag = overridePenalty ? " <i>(Override +" + overridePenalty + " Difficulty)</i>" : "";
      const note = meta.note || meta.label + " used.";
      whisperPlayerAndGm(msg, who, "<b>" + shipName + " • " + station + "</b> " + note + tag);
      return;
    }
    if (fire && pcId) {
      setIntAttr(pcId, "bridge_fire_modal_show", 0);
      if (fire.targetId) setTextAttr(pcId, "bridge_fire_last_target_id", fire.targetId);
    }

    let difficulty = setup.diff != null ? setup.diff : (meta.diff || 0);
    if (fire) {
      difficulty = response && !response.skip ? response.successes : fire.weaponType === "torpedo" ? 3 : 2;
      if (getIntAttr(shipId, "starship_conn_evasive_active", 0)) difficulty++;
      if (fire.targetId && getIntAttr(fire.targetId, "starship_attack_pattern_active", 0)) difficulty--;
    }
    if (/^\d+$/.test(args.diff)) difficulty = Number(args.diff);
    if (options.difficulty != null) difficulty = options.difficulty;
    difficulty = Math.max(0, difficulty + overridePenalty);

    const prefix = overridePenalty ? "OVERRIDE +" + overridePenalty + " • " : "";
    const weapon = fire ? " • " + fire.weaponName.toUpperCase() : "";
    rollStarshipDiceAndOutput({
      ...plan.roll, msg, who, difficulty,
      title: prefix + plan.roll.station.toUpperCase() + " • " + meta.label.toUpperCase() + weapon,
      onSuccess(successes) {
        if (setup.success) setup.success(successes);
        if (meta.onSuccessAttrs) applyStarshipStateUpdates(shipId, meta.onSuccessAttrs);
        if (fire) reportHit(shipId, fire, msg, who);
        if (response && response.officerId) notifyOfficer(response.officerId,
          damageName(fire.targetId) + " was hit. The GM will resolve the damage.");
      },
      onFailure() {
        if (!fire || !response || response.skip) return;
        const result = fire.defense === "defend_fire"
          ? "Defensive Fire prevented the hit. Counterattack available for 2 Momentum."
          : "Evasive Action prevented the hit. The defender may move one zone.";
        whisperPlayerAndGm(msg, who, result);
        if (response.officerId) notifyOfficer(response.officerId, result);
      }
    });
    if (meta.direct) whisperPlayerAndGm(msg, who, "Direct spent 1 " + (actor.npc ? "Threat" : "Momentum") +
      ". An ally on the bridge may take an immediate major action. Add the assist only if the ally scores a success.");
    if (meta.grapplerNote) whisperPlayerAndGm(msg, who, "<i>" + meta.grapplerNote + "</i>");
  }

  on("chat:message", msg => {
    if (msg.type !== "api" || !/^!sta-ship-action(?:\s|$)/.test(msg.content)) return;
    defenses.forEach((entry, id) => {
      if (entry.expires <= Date.now()) defenses.delete(id);
    });
    runShipAction(msg);
  });

  return function (shipId) {
    defenses.forEach((entry, id) => {
      if (!shipId || entry.shipId === shipId || entry.targetId === shipId) defenses.delete(id);
    });
  };
})();


/* ====================================================================
STA POOL MANAGER (MOMENTUM / THREAT) - SEPARATE MODULE
====================================================================
Purpose:
- Momentum/Threat are tracked on the "STA-Control" character sheet.
- GM can adjust them via buttons on any sheet (Roll Console).
- On every change, this script:
  1) Updates STA-Control attributes
  2) Syncs mirror attrs to all other character sheets
  3) Announces the change publicly in chat

Configure:
- CONTROL_CHARACTER_NAME: must match the sheet name exactly
- CONTROL_MOM_ATTR / CONTROL_THR_ATTR: attribute names on STA-Control
- MIRROR_MOM_ATTR / MIRROR_THR_ATTR: attribute names on every sheet to display
Commands:
- !sta-pool --charid <id> --type mom|thr --delta <int>
- !sta-syncpool
==================================================================== */

(() => {
  "use strict";

  const CONTROL_CHARACTER_NAME = "STA-Control";

  const CONTROL_MOM_ATTR = "gm_momentum";
  const CONTROL_THR_ATTR = "gm_threat";

  const MIRROR_MOM_ATTR = "pool_momentum";
  const MIRROR_THR_ATTR = "pool_threat";
  const CONTROL_HIDE_THR_ATTR = "gm_hide_threat";
  const MIRROR_HIDE_THR_ATTR = "pool_threat_hidden";

  const MOMENTUM_CAP = 6;

  const clampMin0 = (n) => (n < 0 ? 0 : n);
  const clampMomentum = (n) => Math.max(0, Math.min(MOMENTUM_CAP, clampMin0(parseInt(n, 10) || 0)));

  const getControlCharacter = () => {
    const id = findControlSheetId();
    return id && getObj("character", id);
  };

  const getOrCreateAttr = (characterId, attrName, defaultVal) => {
    let a = findObjs({ type: "attribute", characterid: characterId, name: attrName })[0];
    if (!a) {
      a = createObj("attribute", {
        characterid: characterId,
        name: attrName,
        current: defaultVal
      });
    }
    return a;
  };

  const readIntAttr = (characterId, attrName, defaultVal = 0) => {
    const a = findObjs({ type: "attribute", characterid: characterId, name: attrName })[0];
    const raw = a ? a.get("current") : defaultVal;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : defaultVal;
  };

  const writeIntAttr = (characterId, attrName, value) => {
    const a = getOrCreateAttr(characterId, attrName, 0);
    a.set("current", value);
  };

  const announce = ({ playerName, characterName, type, delta, mom, thr }) => {
    const abs = Math.abs(delta);
    const isMom = type === "mom";
    const noun = isMom ? "Momentum" : "Threat";
    const verb = delta >= 0 ? "generated" : "spent";
    const control = getControlCharacter();
    const hideThreat = control ? (readIntAttr(control.id, CONTROL_HIDE_THR_ATTR, 0) ? 1 : 0) : 0;
    const threatDisplay = hideThreat ? "?" : String(thr);

    const msg = `${playerName} - ${characterName} has ${verb} ${abs} ${noun}. (Momentum: ${mom} | Threat: ${threatDisplay})`;
    sendChat("STA Pool", msg);
  };

  const parseArgsLocal = (content) => {
    const parts = content.split(/\s+--/).slice(1);
    const out = {};
    parts.forEach((p) => {
      const idx = p.indexOf(" ");
      if (idx === -1) {
        out[p.trim()] = true;
      } else {
        const k = p.slice(0, idx).trim();
        const v = p.slice(idx + 1).trim();
        out[k] = v;
      }
    });
    return out;
  };

  const handlePoolChange = (msg, args) => {
    if (!isRoll20GM(msg)) {
      whisper(msg, "GM only.");
      return;
    }

    const control = getControlCharacter();
    if (!control) {
      sendChat("STA Pool", `/w gm Could not find control sheet named "${CONTROL_CHARACTER_NAME}".`);
      return;
    }

    const type = (args.type || "").toLowerCase();
    const delta = parseInt(args.delta, 10);

    if (!["mom", "thr"].includes(type) || !Number.isFinite(delta)) {
      sendChat("STA Pool", `/w gm Usage: !sta-pool --charid <character_id> --type mom|thr --delta -1|1`);
      return;
    }

    let mom = readIntAttr(control.id, CONTROL_MOM_ATTR, 0);

    let thr = readIntAttr(control.id, CONTROL_THR_ATTR, 0);

    if (type === "mom") mom = clampMomentum(mom + delta);
    if (type === "thr") thr = clampMin0(thr + delta);

    writeIntAttr(control.id, CONTROL_MOM_ATTR, mom);
    writeIntAttr(control.id, CONTROL_THR_ATTR, thr);

    syncPoolMirrors(mom, thr);

    writeIntAttr(control.id, MIRROR_MOM_ATTR, mom);
    writeIntAttr(control.id, MIRROR_THR_ATTR, thr);
    writeIntAttr(control.id, MIRROR_HIDE_THR_ATTR, 0);

    const player = getObj("player", msg.playerid);
    const playerName = player ? player.get("displayname") : msg.who;

    const charId = args.charid || "";
    const sheetChar = charId ? getObj("character", charId) : null;
    const characterName = sheetChar ? sheetChar.get("name") : "Unknown Character";

    announce({ playerName, characterName, type, delta, mom, thr });
  };

  const handleSync = (msg) => {
    if (!isRoll20GM(msg)) return;

    const control = getControlCharacter();
    if (!control) return whisper(msg, "Use exactly one active STA-Control character with GM-only control.");
    const {mom, thr} = syncPoolMirrorsFromControl(control.id);
    sendChat("STA Pool", `/w gm Pool synced. (Momentum: ${mom} | Threat: ${thr})`);
  };

  function handlePoolAttrChange(obj, prev, charId) {
    if (![CONTROL_HIDE_THR_ATTR, CONTROL_MOM_ATTR, CONTROL_THR_ATTR].includes(obj.get("name"))) return;
    if (charId === findControlSheetId()) syncPoolMirrorsFromControl(charId);
  }
  onAttributeEdit(handlePoolAttrChange);
  on("ready", () => {
    const controlId = findControlSheetId();
    if (controlId) syncPoolMirrorsFromControl(controlId);
  });

  on("chat:message", (msg) => {
    if (msg.type !== "api" || !msg.content) return;

    if (msg.content.indexOf("!sta-pool") === 0) {
      const args = parseArgsLocal(msg.content);
      handlePoolChange(msg, args);
      return;
    }

    if (msg.content.indexOf("!sta-syncpool") === 0) {
      handleSync(msg);
      return;
    }
  });

})();


//////////////////////////////

// ================================================================
// SCENE TRAITS (STA-CONTROL AUTHORITY, PLAYER/NPC MIRROR)
// ================================================================
(function () {
  const TRAIT_SLOTS = 8;
  const MIRROR_SLOTS = 8;
  const CONTROL_CHARACTER_NAME = "STA-Control";

  function normalizePolarity(raw) {
    const v = String(raw || "").toLowerCase().trim();
    if (v === "positive" || v === "pos" || v === "blue") return "positive";
    if (v === "negative" || v === "neg" || v === "red") return "negative";
    return "neutral";
  }

  function clearSceneTraitMirrorSlot(charId, slotN) {
    const p = `scene_trait_pub${slotN}_`;
    setTextAttr(charId, p + "visible", 0);
    setTextAttr(charId, p + "unknown", 0);
    setTextAttr(charId, p + "pos", 0);
    setTextAttr(charId, p + "neg", 0);
    setTextAttr(charId, p + "name", "");
    setTextAttr(charId, p + "applies", "");
    setTextAttr(charId, p + "target", "");
    setTextAttr(charId, p + "duration", "");
    setTextAttr(charId, p + "note", "");
  }

  function writeSceneTraitMirrorSlot(charId, slotN, data) {
    const p = `scene_trait_pub${slotN}_`;
    const polarity = normalizePolarity(data.polarity);
    setTextAttr(charId, p + "visible", 1);
    setTextAttr(charId, p + "unknown", data.unknown ? 1 : 0);
    setTextAttr(charId, p + "pos", polarity === "positive" ? 1 : 0);
    setTextAttr(charId, p + "neg", polarity === "negative" ? 1 : 0);
    setTextAttr(charId, p + "name", data.name || "");
    setTextAttr(charId, p + "applies", data.applies || "");
    setTextAttr(charId, p + "target", data.target || "");
    setTextAttr(charId, p + "duration", data.duration || "");
    setTextAttr(charId, p + "note", data.note || "");
  }

  function collectVisibleSceneTraits(controlId) {
    const out = [];
    for (let i = 1; i <= TRAIT_SLOTS; i++) {
      const p = `scene_trait${i}_`;
      const active = getIntAttr(controlId, p + "active", 0);
      if (!active) continue;

      const hidden = getIntAttr(controlId, p + "hidden", 0);
      const unknown = getIntAttr(controlId, p + "unknown", 0);
      const polarity = normalizePolarity(getTextAttr(controlId, p + "polarity", "neutral"));

      // Strict secrecy: hidden traits do not mirror unless Unknown placeholder is enabled.
      if (hidden && !unknown) continue;

      if (hidden && unknown) {
        out.push({
          unknown: true,
          polarity,
          name: "Unknown",
          applies: "",
          target: "",
          duration: "",
          note: ""
        });
        continue;
      }

      out.push({
        unknown: false,
        polarity,
        name: getTextAttr(controlId, p + "name", "Trait"),
        applies: getTextAttr(controlId, p + "applies", ""),
        target: getTextAttr(controlId, p + "target", ""),
        duration: getTextAttr(controlId, p + "duration", ""),
        note: getTextAttr(controlId, p + "public_note", "")
      });
    }
    return out.slice(0, MIRROR_SLOTS);
  }

  function syncSceneTraitsFromControl(controlId) {
    if (!controlId) return;
    const controlChar = getObj("character", controlId);
    if (!controlChar || controlChar.get("name") !== CONTROL_CHARACTER_NAME) return;

    const visibleTraits = collectVisibleSceneTraits(controlId);
    const chars = findObjs({ type: "character" }) || [];

    chars.forEach((c) => {
      if (!c) return;
      const charId = c.id;

      // Clear only slots that are no longer occupied.
      for (let i = visibleTraits.length + 1; i <= MIRROR_SLOTS; i++) {
        clearSceneTraitMirrorSlot(charId, i);
      }

      // Mirror panel state for compact/expanded rendering on player/NPC sheets.
      setTextAttr(charId, "scene_traits_pub_has_any", visibleTraits.length > 0 ? 1 : 0);
      setTextAttr(charId, "scene_traits_pub_count", visibleTraits.length);

      visibleTraits.forEach((trait, idx) => {
        writeSceneTraitMirrorSlot(charId, idx + 1, trait);
      });
    });
  }

  function isSceneTraitSourceAttr(attrName) {
    return /^scene_trait([1-8])_(name|applies|target|duration|public_note|gm_note|polarity|hidden|unknown|active)$/.test(String(attrName || ""));
  }

  function handleSceneTraitAttrChange(obj, prev, charId) {
    if (!obj || !obj.get) return;
    const attrName = obj.get("name");
    if (!isSceneTraitSourceAttr(attrName)) return;

    if (charId !== findControlSheetId()) return;

    syncSceneTraitsFromControl(charId);
  }

  onAttributeEdit(handleSceneTraitAttrChange);

  on("chat:message", (msg) => {
    if (msg.type !== "api" || !msg.content) return;
    if (msg.content.indexOf("!sta-traitsync") !== 0) return;
    if (!isRoll20GM(msg)) return;

    const controlId = findControlSheetId();
    if (!controlId) {
      whisper(msg, 'Use exactly one active character named "STA-Control" with GM-only control.');
      return;
    }

    const args = parseArgs(msg.content);
    let slotMsg = "all active scene traits";
    if ("slot" in args) {
      const slotN = parseInt(args.slot, 10);
      if (Number.isFinite(slotN) && slotN >= 1 && slotN <= TRAIT_SLOTS) {
        slotMsg = `Trait ${slotN} (full mirror refresh)`;
      }
    }

    syncSceneTraitsFromControl(controlId);
    whisper(msg, `Scene Traits synced from STA-Control (${slotMsg}).`);
  });

  on("ready", () => {
    const controlId = findControlSheetId();
    if (controlId) syncSceneTraitsFromControl(controlId);
  });
})();

//////////////////////////////

// ================================================================
// EXTENDED TASK TRACKER
// ================================================================
//
// Architecture:
//   - STA-Control is the source of truth for all extask* attributes.
//   - On Sync, the API mirrors public attributes to every player
//     character sheet (same pattern as pool mirrors).
//   - The computed bar string (extaskN_bar) uses Unicode block chars:
//       ■ = filled  □ = empty  ◇ = BT marker (unreached)  ◆ = BT marker (reached)
//   - Breakthroughs are auto-detected when progress is updated via
//     !sta-extask --syncbar N (called by Sync).
//
// Commands:
//   !sta-extask --sync N          Mirror slot N from STA-Control to all sheets
//   !sta-extask --syncbar N       Recompute bar for slot N, then mirror
//   !sta-extask --applybt N K     Apply BT1..BT6 effect to slot N
//   !sta-extask --complete N      Mark slot N complete, clear from player sheets
//   !sta-extask --clear N         Reset slot N on STA-Control to empty defaults
//
// Roll20 action buttons (act_extaskN_*) send these commands via sheetworkers
// OR are wired directly via the on("clicked:...") pattern below.
// ================================================================

var EXTASK_MAX_BREAKPOINTS = 6;

// ── Public attribute list for mirroring ──────────────────────────
var EXTASK_PUBLIC_ATTRS = [
  "active", "name", "desc", "progress", "trgt",
  "difficulty", "resistance", "bar",
  "breakthroughs"
];
for (var _btAttr = 1; _btAttr <= EXTASK_MAX_BREAKPOINTS; _btAttr++) {
  EXTASK_PUBLIC_ATTRS.push("bt" + _btAttr + "_reached");
  EXTASK_PUBLIC_ATTRS.push("bt" + _btAttr + "_note_public");
  EXTASK_PUBLIC_ATTRS.push("bt" + _btAttr + "_note_always");
}
EXTASK_PUBLIC_ATTRS = EXTASK_PUBLIC_ATTRS.concat([
  "comptrack_enabled", "comptrack_current", "comptrack_trgt",
  "complete"
]);

// ── Build progress bar string ─────────────────────────────────────
// Returns a Unicode string like: ■■◆□□□□□□□
// btPositions is [0, pos1, pos2, ...] (1-based positions, 0 = disabled)
// btReached is [0, r1, r2, ...] (0|1)
// Lines are split at 15 boxes for readability
function buildExtaskBar(progress, trgt, btPositions, btReached) {
  if (!trgt || trgt < 1) return "";
  var boxes = [];
  for (var i = 1; i <= trgt; i++) {
    var btIndex = 0;
    for (var k = 1; k < btPositions.length; k++) {
      if ((btPositions[k] || 0) > 0 && i === btPositions[k]) {
        btIndex = k;
        break;
      }
    }
    if (btIndex > 0) {
      boxes.push((btReached[btIndex] ? 1 : 0) ? "\u25C6" : "\u25C7");
      continue;
    }
    boxes.push(i <= progress ? "\u25A0" : "\u25A1");
  }
  // Split into rows of 15
  var result = "";
  for (var j = 0; j < boxes.length; j++) {
    if (j > 0 && j % 15 === 0) result += "\n";
    result += boxes[j];
  }
  return result;
}

// ── Mirror one slot's public attrs to all player sheets ───────────
function syncExtaskSlot(slotN, controlId) {
  var prefix = "extask" + slotN + "_";
  var activeVal = String(getAttrByName(controlId, prefix + "active") || "");
  var completeVal = String(getAttrByName(controlId, prefix + "complete") || "");
  var isVisibleToPlayers = (activeVal === "1" && completeVal !== "1");
  var publicValues = {};
  EXTASK_PUBLIC_ATTRS.forEach(function (attr) {
    var val = isVisibleToPlayers ? getAttrByName(controlId, prefix + attr) : "";
    if (val === undefined || val === null) val = "";
    if (!isVisibleToPlayers) {
      if (attr === "active") val = "0";
      if (attr === "complete") val = completeVal === "1" ? "1" : "0";
      if (attr === "breakthroughs") val = "0/0";
    }
    // Keep unrevealed notes off player sheets, even their hidden attributes.
    var note = /^(bt[1-6]_)note_public$/.exec(attr);
    if (note && !getIntAttr(controlId, prefix + note[1] + "reached", 0) &&
        !getIntAttr(controlId, prefix + note[1] + "note_always", 0)) val = "";
    publicValues[attr] = val;
  });
  var chars = findObjs({ type: "character" }) || [];
  chars.forEach(function(c) {
    if (!c) return;
    if (c.id === controlId) return; // don't mirror to self
    EXTASK_PUBLIC_ATTRS.forEach(function(attr) {
      var val = String(publicValues[attr]);
      if (getTextAttr(c.id, prefix + attr, "") !== val) setTextAttr(c.id, prefix + attr, val);
    });
  });
  log("[sta-extask] Synced slot " + slotN + " to " + (chars.length - 1) + " character sheets.");
}

// ── Recompute bar, store on control, then sync ───────────────────
function syncExtaskBar(slotN, controlId) {
  var p  = "extask" + slotN + "_";
  var active = String(getAttrByName(controlId, p + "active") || "");
  var complete = String(getAttrByName(controlId, p + "complete") || "");
  var playerVisible = (active === "1" && complete !== "1");
  var progress   = parseInt(getAttrByName(controlId, p + "progress")    || "0", 10);
  var trgt       = parseInt(getAttrByName(controlId, p + "trgt")        || "10", 10);
  var bt_mode    = getAttrByName(controlId, p + "bt_mode")              || "auto";
  var btPositions = [0];
  var btReached = [0];

  if (bt_mode === "auto") {
    btPositions[1] = Math.round(trgt * 0.5);
    btPositions[2] = Math.round(trgt * 0.75);
    // Store auto-computed positions back to STA-Control for reference, disable extras.
    for (var a = 1; a <= EXTASK_MAX_BREAKPOINTS; a++) {
      var autoPos = (a === 1) ? btPositions[1] : ((a === 2) ? btPositions[2] : 0);
      setTextAttr(controlId, p + "bt" + a + "_pos", String(autoPos));
      btPositions[a] = autoPos;
    }
  } else {
    for (var m = 1; m <= EXTASK_MAX_BREAKPOINTS; m++) {
      btPositions[m] = parseInt(getAttrByName(controlId, p + "bt" + m + "_pos") || "0", 10);
    }
  }

  var configuredBTs = 0;
  var reachedBTs = 0;
  for (var r = 1; r <= EXTASK_MAX_BREAKPOINTS; r++) {
    var curReached = parseInt(getAttrByName(controlId, p + "bt" + r + "_reached") || "0", 10);
    var newReached = (btPositions[r] > 0 && progress >= btPositions[r]) ? 1 : curReached;
    if (newReached !== curReached) {
      setTextAttr(controlId, p + "bt" + r + "_reached", String(newReached));
      curReached = newReached;
    }
    btReached[r] = curReached;
    if (btPositions[r] > 0) {
      configuredBTs++;
      if (curReached) reachedBTs++;
    }
  }

  var bar = playerVisible ? buildExtaskBar(progress, trgt, btPositions, btReached) : "";
  var breakthroughs = String(reachedBTs) + "/" + String(configuredBTs);
  setTextAttr(controlId, p + "bar", bar);
  setTextAttr(controlId, p + "breakthroughs", breakthroughs);

  // Now mirror everything
  syncExtaskSlot(slotN, controlId);
}

// ── Apply breakthrough effect (modify Diff / Res on STA-Control) ──
function applyExtaskBT(slotN, btNum, controlId, msg) {
  var p      = "extask" + slotN + "_";
  var btPfx  = p + "bt" + btNum + "_";
  // Progress can reveal a breakthrough before the GM applies its effects.
  if (getIntAttr(controlId, btPfx + "applied", 0)) {
    whisper(msg, "BT" + btNum + " for Task " + slotN + " has already been applied.");
    return;
  }
  var diffDelta = parseInt(getAttrByName(controlId, btPfx + "diff_delta") || "0", 10);
  var resDelta  = parseInt(getAttrByName(controlId, btPfx + "res_delta")  || "0", 10);
  var curDiff   = getIntAttr(controlId, p + "difficulty", 1);
  var curRes    = parseInt(getAttrByName(controlId, p + "resistance")     || "0",  10);
  var newDiff   = Math.max(0, curDiff + diffDelta);
  var newRes    = Math.max(0, curRes  + resDelta);
  setTextAttr(controlId, p + "difficulty",     String(newDiff));
  setTextAttr(controlId, p + "resistance",     String(newRes));
  setTextAttr(controlId, btPfx + "reached",   "1");
  setTextAttr(controlId, btPfx + "applied",   "1");
  // Rebuild bar and sync
  syncExtaskBar(slotN, controlId);
  var name = getAttrByName(controlId, p + "name") || ("Task " + slotN);
  whisper(msg, "\uD83D\uDD17 BT" + btNum + " reached for <strong>" + name + "</strong>! "
    + "Difficulty: " + curDiff + " \u2192 " + newDiff
    + " | Resistance: " + curRes + " \u2192 " + newRes);
}

// ── Mark task complete ────────────────────────────────────────────
function completeExtask(slotN, controlId, msg) {
  var p = "extask" + slotN + "_";
  var name = getAttrByName(controlId, p + "name") || ("Task " + slotN);
  setTextAttr(controlId, p + "complete", "1");
  setTextAttr(controlId, p + "active",   "0");  // Clear active so players don't see it
  // Mirror the cleared active + complete to all player sheets
  syncExtaskSlot(slotN, controlId);
  whisper(msg, "\u2705 Extended Task <strong>" + name + "</strong> marked complete and removed from player sheets.");
}

// ── Clear / reset a slot ──────────────────────────────────────────
function clearExtask(slotN, controlId, msg) {
  var p = "extask" + slotN + "_";
  var defaults = {
    active: "0", name: "", desc: "", progress: "0", trgt: "10",
    difficulty: "1", resistance: "0", bar: "", breakthroughs: "0/0",
    bt_mode: "auto",
    comptrack_enabled: "0", comptrack_current: "0", comptrack_trgt: "5",
    complete: "0"
  };
  for (var b = 1; b <= EXTASK_MAX_BREAKPOINTS; b++) {
    defaults["bt" + b + "_pos"] = "0";
    defaults["bt" + b + "_diff_delta"] = "0";
    defaults["bt" + b + "_res_delta"] = "0";
    defaults["bt" + b + "_reached"] = "0";
    defaults["bt" + b + "_applied"] = "0";
    defaults["bt" + b + "_note_public"] = "";
    defaults["bt" + b + "_note_always"] = "0";
  }
  Object.keys(defaults).forEach(function(k) {
    setTextAttr(controlId, p + k, defaults[k]);
  });
  // Mirror the cleared state to all player sheets
  syncExtaskSlot(slotN, controlId);
  whisper(msg, "Slot " + slotN + " cleared.");
}

// ── Command handler: !sta-extask ──────────────────────────────────
on("chat:message", function(msg) {
  if (msg.type !== "api") return;
  var content = msg.content.trim();
  if (!content.startsWith("!sta-extask")) return;
  if (!isRoll20GM(msg)) {
    whisper(msg, "Only the GM may manage extended tasks.");
    return;
  }

  var controlId = findControlSheetId();
  if (!controlId) {
    whisper(msg, "Error: STA-Control character not found.");
    return;
  }

  // Parse the numeric positional arguments after the subcommand.
  var parts = content.split(/\s+/);
  // parts[0] = "!sta-extask", parts[1] = "--subcommand", etc.

  var sub  = parts[1] || "";
  var slotN = parseInt(parts[2] || "0", 10);

  if (!Number.isInteger(slotN) || slotN < 1 || slotN > 6) {
    whisper(msg, "Usage: !sta-extask --sync|--syncbar|--complete|--clear N  OR  !sta-extask --applybt N 1-6");
    return;
  }

  switch (sub) {
    case "--sync":
      syncExtaskSlot(slotN, controlId);
      whisper(msg, "Task " + slotN + " synced to all player sheets.");
      break;

    case "--syncbar":
      syncExtaskBar(slotN, controlId);
      whisper(msg, "Task " + slotN + " bar recomputed and synced.");
      break;

    case "--applybt":
      var btNum = parseInt(parts[3] || "0", 10);
      if (!Number.isInteger(btNum) || btNum < 1 || btNum > EXTASK_MAX_BREAKPOINTS) {
        whisper(msg, "Usage: !sta-extask --applybt N 1-6");
        return;
      }
      applyExtaskBT(slotN, btNum, controlId, msg);
      break;

    case "--complete":
      completeExtask(slotN, controlId, msg);
      break;

    case "--clear":
      clearExtask(slotN, controlId, msg);
      break;

    case "--debug":
      // Whisper current STA-Control values for slot N to GM (diagnostic)
      var dp = "extask" + slotN + "_";
      var debugAttrs = ["active","name","progress","trgt","difficulty","resistance","bar",
                        "bt_mode","complete",
                        "comptrack_enabled","comptrack_current","comptrack_trgt"];
      for (var db = 1; db <= EXTASK_MAX_BREAKPOINTS; db++) {
        debugAttrs.push("bt" + db + "_pos");
        debugAttrs.push("bt" + db + "_reached");
      }
      var debugLines = ["<strong>STA-Control extask" + slotN + " values:</strong>"];
      debugAttrs.forEach(function(a) {
        var v = getAttrByName(controlId, dp + a);
        debugLines.push(a + " = " + JSON.stringify(v));
      });
      debugLines.push("trgt = " + JSON.stringify(getAttrByName(controlId, dp + "trgt")));
      debugLines.push("comptrack_trgt = " + JSON.stringify(getAttrByName(controlId, dp + "comptrack_trgt")));
      whisper(msg, debugLines.join("<br>"));
      break;

    default:
      whisper(msg, "Unknown subcommand: " + sub);
  }
});

// ── GM sheet buttons use type="roll" with value="!sta-extask ..." ──────
// Roll20 routes roll-button values starting with "!" to on("chat:message")
// with msg.type="api". on("clicked:...") is a sheet-worker-only event and
// does NOT fire in the server-side API sandbox.
// Roll20's Mod receives attribute events, not sheet-worker change:<name> events.
(function() {
  function syncChangedTask(obj, prev, charId) {
    var match = /^extask([1-6])_(name|desc|progress|trgt|active|complete|difficulty|resistance|comptrack_(?:enabled|current|trgt)|bt_mode|bt[1-6]_(?:reached|note_always|note_public|pos))$/.exec(obj.get("name"));
    if (!match) return;
    if (charId !== findControlSheetId()) return;
    syncExtaskBar(Number(match[1]), charId);
  }
  onAttributeEdit(syncChangedTask);
  on("ready", function () {
    var controlId = findControlSheetId();
    if (!controlId) return;
    for (var n = 1; n <= 6; n++) {
      if (getIntAttr(controlId, "extask" + n + "_active", 0)) syncExtaskBar(n, controlId);
      else syncExtaskSlot(n, controlId);
    }
  });
}());


// ================================================================
// Station rules. Preparation is read-only. The action handler commits the
// accepted attempt (including failures) and applies success effects separately.
const STA_SYSTEMS = ["comms", "computers", "engines", "sensors", "structure", "weapons"];

function shipSystemKey(name) {
  const key = String(name || "").trim().toLowerCase();
  if (key === "communications") return "comms";
  return STA_SYSTEMS.includes(key) ? key : "";
}

function getShipRollOptions(shipId) {
  const override = (field, min, max) => {
    const value = getTextAttr(shipId, field, "").trim();
    return /^\d+$/.test(value) && +value >= min && +value <= max ? +value : null;
  };
  return {
    difficulty: override("starship_roll_difficulty", 0, 10),
    compRange: override("starship_roll_comp_range", 1, 5),
    range: getTextAttr(shipId, "starship_target_range_zone", "").trim()
  };
}

function shipMaxDefense(id) {
  const max = getIntAttr(id, "starship_shields_max", 0);
  return max > 0 ? max : Math.max(0, getIntAttr(id, "starship_sys_structure", 0));
}

function shipIsNPC(id) {
  return getTextAttr(id, "starship_control_mode", "player") === "npc";
}

function shipSystemDestroyed(id, key) {
  const scale = getIntAttr(id, "starship_scale", 4);
  const name = "starship_breach_" + key;
  return !!getIntAttr(id, name + "_destroyed", 0) ||
    (scale > 0 && 2 * getIntAttr(id, name, 0) >= scale);
}

function shipBreachTotal(id) {
  return STA_SYSTEMS.reduce((sum, sys) => sum + Math.max(0, getIntAttr(id, "starship_breach_" + sys, 0)), 0);
}

function shipActionError(id, system) {
  if (getIntAttr(id, "starship_destroyed", 0)) return "Ship destroyed.";
  const scale = getIntAttr(id, "starship_scale", 4);
  if (getIntAttr(id, "starship_critical_damage", 0) || (scale > 0 && shipBreachTotal(id) > scale))
    return "Critical damage. Resolve emergency repairs as character tasks.";
  if (system && shipSystemDestroyed(id, system)) return "Destroyed system (" + system + ") cannot assist.";
  return "";
}

function consumeShipBoost(id, key) {
  if (!key || shipSystemKey(getTextAttr(id, "starship_boost_ready", "")) !== key) return false;
  setTextAttr(id, "starship_boost_ready", "");
  return true;
}

// Keep the campaign's capped assist unless the GM explicitly enables core
// scoring on this ship. The acting character's focus is always independent.
function scoreShipAssist(raw, assist, compThreshold, leadSuccesses) {
  const focused = !!(assist.shipId && getIntAttr(assist.shipId, "starship_core_assist", 0));
  const value = assist.powered ? 1 : raw;
  const target = Number(assist.target) || 0;
  const dept = Number(assist.deptVal) || 0;
  const critical = focused && (value === 1 || value <= dept);
  const points = critical ? 2 : (value === 1 || value <= target ? 1 : 0);
  return {
    value,
    cls: dieClass(value, target, dept, compThreshold, focused),
    successes: leadSuccesses > 0 ? points : 0,
    complications: raw >= compThreshold ? (assist.powered ? 2 : 1) : 0
  };
}

function prepareShipTask(id, action, meta, args, msg) {
  const error = shipActionError(id, meta.shipSystem);
  if (error) return {error};
  const npc = shipIsNPC(id);
  const read = name => getIntAttr(id, "starship_" + name, name === "scale" ? 4 : 0);
  const {range} = getShipRollOptions(id);
  const task = {extraThreat: 0};
  const commits = [];
  const later = (key, value) => commits.push(() => setIntAttr(id, "starship_" + key, value));
  const shields = read("shields_current");
  const distance = ["Close", "Medium", "Long", "Extreme"].indexOf(range);
  if (npc && meta.shipSystem && (meta.kind === "roll" || meta.kind === "defend")) {
    const used = "npc_used_" + meta.shipSystem;
    if (read(used)) {
      task.extraThreat = 1;
      later("npc_extra_system_uses", read("npc_extra_system_uses") + 1);
    }
    later(used, 1);
  }
  if (action.startsWith("sensors_") && meta.kind === "roll") task.diff = meta.diff + Math.max(0, distance);
  if (distance > 2 && ["sensors_launch_probe", "sensors_reveal", "tactical_targeting_solution"].includes(action))
    return {error: "Target is beyond Long range. Confirm the range band on the ship."};
  if (["tactical_tractor_beam", "conn_ram"].includes(action) && distance > 0)
    return {error: "Close range required. Check Combat Status."};
  if (action === "tactical_modulate_shields" && shields <= 0)
    return {error: "Cannot modulate depleted shields."};
  if (action.endsWith("_transport") && read("shields_raised") && shields > 0 &&
      read("shields_max") > 0 && !read("uses_hull_plating"))
    return {error: "Lower shields before transporting."};

  if (action === "conn_ram" || action === "conn_warp") {
    const key = "conn_prepare_for_" + action.slice(5);
    if (!read(key)) return {error: "Use Prepare for " + meta.label + " before attempting it."};
    later(key, 0);
    if (action === "conn_ram") {
      // Named visible opponents get two independent, GM-reviewed hits.
      const name = getTextAttr(id, "starship_primary_target", "").trim().toLowerCase();
      const targets = (findObjs({type: "character"}) || []).filter(c =>
        c.id !== id && name && !c.get("archived") && isShipRecord(c.id) && String(c.get("name")).trim().toLowerCase() === name &&
        (isRoll20GM(msg) || getIntAttr(c.id, "starship_visible_to_players", 0)));
      if (targets.length !== 1 || read("scale") < 1 || getIntAttr(targets[0].id, "starship_scale", 4) < 1)
        return {error: "Ram needs one visible Primary Target by name and both ships' Scale."};
      const other = targets[0].id;
      task.success = () => {
        setTextAttr(id, "starship_target_range_zone", "Contact");
        const damage = ship => getIntAttr(ship, "starship_scale", 4) +
          Math.floor(Math.max(0, getIntAttr(ship, "starship_collision_zones", 0)) / 2);
        queueShipDamage(other, damage(id), randomDamageSystem(), "Devastating, Piercing, Intense", id);
        queueShipDamage(id, damage(other), randomDamageSystem(), "Devastating, Piercing", other);
        syncBridgeMirrors(id);
      };
    }
  }
  if (action === "ops_regain_power") {
    const previous = Math.max(0, read("ops_regain_power_attempts"));
    task.diff = 1 + previous + (read("losing_power") ? 1 : 0);
    later("ops_regain_power_attempts", previous + 1);
    later("losing_power", 0);
  }
  if (action === "ops_regenerate_shields") {
    if (shipMaxDefense(id) < 1 || read("dept_engineering") < 1)
      return {error: "Set ship Engineering and the maximum defense track first."};
    task.diff = shields > 0 ? 2 : 3;
    task.success = () => {
      const restored = Math.min(shipMaxDefense(id), read("shields_current") + read("dept_engineering"));
      setIntAttr(id, "starship_shields_current", restored);
      syncBridgeMirrors(id);
      whisperPlayerAndGm(msg, null, "Defense restored to " + restored + ". Apply any Momentum spend separately.");
    };
  }
  if (action === "ops_reroute_power") {
    const system = shipSystemKey(args.system || getTextAttr(id, "starship_ops_rerouted_system", ""));
    if (!system || shipSystemDestroyed(id, system)) return {error: "Choose a working system for Reroute Power."};
    if (getTextAttr(id, "starship_boost_ready", "")) return {error: "A previous boost is still ready."};
    commits.push(() => setTextAttr(id, "starship_boost_ready", system));
  }
  if (action === "comms_damage_control" || action === "ops_damage_control") {
    const system = shipSystemKey(getTextAttr(id, "starship_repair_target_system", ""));
    const key = "breach_" + system;
    const breaches = read(key);
    if (!system || breaches < 1 || read(key + "_patched") || shipSystemDestroyed(id, system))
      return {error: "Select a damaged, unpatched, non-destroyed system in Repairs."};
    task.diff = 1 + breaches + (read(key + "_devastating") ? 1 : 0);
    task.success = () => {
      if (read(key) !== breaches || shipSystemDestroyed(id, system)) {
        whisperPlayerAndGm(msg, null, "Damage changed during the roll. Review repair manually.");
        return;
      }
      setIntAttr(id, "starship_" + key + "_patched", 1);
      setIntAttr(id, "starship_repairing_" + system, 0);
      syncBridgeMirrors(id);
      whisperPlayerAndGm(msg, null, system + " patched. Breaches remain until full repairs.");
    };
  }
  task.commit = () => commits.forEach(fn => fn());
  return task;
}

function randomDamageSystem() {
  const roll = randomInteger(20);
  return roll === 1 ? "comms" : roll === 2 ? "computers" : roll <= 6 ? "engines" :
    roll <= 9 ? "sensors" : roll <= 17 ? "structure" : "weapons";
}

// Damage is proposed to the GM once the attack lands. Store only the facts
// of the hit, so chat buttons cannot replay an old or already-resolved hit.
function damageLedger() {
  if (!state.staDamage) state.staDamage = {next: 1, pending: {}};
  const ledger = state.staDamage;
  Object.keys(ledger.pending).forEach(key => {
    if (ledger.pending[key].expires <= Date.now()) delete ledger.pending[key];
  });
  return ledger;
}

function queueShipDamage(targetId, amount, system, qualities, attackerId) {
  if (!targetId || !getObj("character", targetId) || !(amount > 0)) return;
  const ledger = damageLedger();
  const key = String(ledger.next++);
  const hit = {targetId, attackerId, amount, system: shipSystemKey(system),
    qualities: String(qualities || ""), expires: Date.now() + 30 * 60 * 1000};
  ledger.pending[key] = hit;
  const cmd = "!sta-damage --hit " + key;
  const pick = " --system ?{System|Comms,comms|Computers,computers|Engines,engines|Sensors,sensors|Structure,structure|Weapons,weapons}";
  const choose = hit.system ? "" : pick;
  sendChat("STA Damage", "/w gm " + damageName(targetId) + " &bull; " + amount + " damage before resistance" +
    (hit.system ? " to " + hit.system : " (select system)") + ". " +
    "[Apply](" + cmd + choose + ") [Adjust](" + cmd + " --amount ?{Damage before resistance|" + amount + "}" + pick +
    ") [Dismiss](" + cmd + " --cancel)");
}

function damageName(id) {
  return String(getCharName(id)).replace(/[<>{}\[\]&\r\n]/g, "");
}

function shieldCrossings(start, end, max) {
  return {
    half: start * 2 >= max && end * 2 < max,
    quarter: start * 4 >= max && end * 4 < max
  };
}

function recordBreach(id, sys, count, devastating) {
  const key = "starship_breach_" + sys;
  const before = shipBreachTotal(id);
  const scale = getIntAttr(id, "starship_scale", 4);
  const critical = getIntAttr(id, "starship_critical_damage", 0);
  const total = before + count;
  setIntAttr(id, key, Math.max(0, getIntAttr(id, key, 0)) + count);
  setIntAttr(id, key + "_patched", 0);
  if (devastating) setIntAttr(id, key + "_devastating", 1);
  if (shipSystemDestroyed(id, sys)) setIntAttr(id, key + "_destroyed", 1);
  setIntAttr(id, "starship_breach_total", total);
  if (scale > 0 && total > scale) setIntAttr(id, "starship_critical_damage", 1);
  if (critical || (scale > 0 && total > scale + 1)) setIntAttr(id, "starship_destroyed", 1);
}

function applyShipHit(id, amount, system, qualities) {
  const read = key => getIntAttr(id, "starship_" + key, key === "scale" ? 4 : 0);
  const max = shipMaxDefense(id);
  if (!max || read("scale") < 1) return "Set Structure, defense maximum and Scale on the target ship first.";
  const piercing = /\bpiercing\b/i.test(qualities);
  const resistance = piercing ? 0 : Math.max(0, read("resistance")) +
    (read("tactical_modulate_shields_active") && read("shields_current") > 0 ? 2 : 0);
  const net = Math.max(1, amount - resistance);
  const start = Math.max(0, read("shields_current"));
  const raised = !!read("shields_raised");
  const end = raised ? Math.max(0, start - net) : start;
  const crossing = shieldCrossings(start, end, max);
  const shaken = (crossing.half || crossing.quarter) && !/\bdepleting\b/i.test(qualities);
  let breaches = !raised || !end ? 1 : 0;
  if (shaken && crossing.half && crossing.quarter) breaches++;
  if (breaches && /\bhigh[ -]yield\b/i.test(qualities)) breaches++;
  if (end !== start) setIntAttr(id, "starship_shields_current", end);
  if (shaken) {
    setIntAttr(id, "starship_shaken", 1);
    setTextAttr(id, "starship_shaken_result", shipIsNPC(id) ? "brace" : "");
  }
  if (/\bdampening\b/i.test(qualities)) setIntAttr(id, "starship_reserve_power_available", 0);
  if (breaches) recordBreach(id, system, breaches, /\bdevastating\b/i.test(qualities));
  syncBridgeMirrors(id);
  const status = read("destroyed") ? " Ship destroyed." : read("critical_damage") ?
    " Critical damage." + (shipSystemDestroyed(id, "engines") ? " Check reactor containment." : "") :
    shipSystemDestroyed(id, system) ? " System destroyed." : "";
  sendChat("STA Damage", "/w gm " + damageName(id) + " &bull; " + system + " &bull; " +
    net + " damage after resistance. Defense " + start + " → " + end + (raised ? "." : " (down).") +
    (shaken ? (shipIsNPC(id) ? " Shaken — brace." : " Shaken — select a result in Breaches.") : "") +
    " New breaches " + breaches + "." + status);
  return "";
}

function isShipRecord(id) {
  return !!getObj("character", id) && (getTextAttr(id, "sheet_type") === "starship" ||
    getIntAttr(id, "starship_scale", 0) > 0 || getIntAttr(id, "starship_player_selectable", 0) > 0);
}

function resetShipRound(id) {
  clearStarshipCombatBuffs(id, false);
  STA_SYSTEMS.forEach(sys => setIntAttr(id, "starship_npc_used_" + sys, 0));
  setIntAttr(id, "starship_npc_extra_system_uses", 0);
}

function resetShipScene(id) {
  resetShipRound(id);
  clearStarshipCombatBuffs(id, true);
  clearShipDefenses(id);
  const hits = damageLedger().pending;
  Object.keys(hits).forEach(k => {
    if (hits[k].targetId === id || hits[k].attackerId === id) delete hits[k];
  });
  setIntAttr(id, "starship_shields_current", shipMaxDefense(id));
  setIntAttr(id, "starship_reserve_power_available", shipIsNPC(id) ? 0 : 1);
  ["ops_regain_power_attempts", "losing_power", "shaken", "conn_prepare_for_ram", "conn_prepare_for_warp",
   "collision_zones"].forEach(field => setIntAttr(id, "starship_" + field, 0));
  ["boost_ready", "shaken_result", "roll_difficulty", "roll_comp_range"].forEach(field =>
    setTextAttr(id, "starship_" + field, ""));
}

on("chat:message", function (msg) {
  if (msg.type !== "api") return;
  const cmd = msg.content.split(/\s+/)[0];
  if (!["!sta-damage", "!sta-new-scene", "!sta-new-round", "!sta-prepare"].includes(cmd)) return;
  const args = parseArgs(msg.content);
  if (cmd === "!sta-prepare") {
    const id = getBoardedShipId(args.charid);
    if (!id || !canControlCharacter(msg, args.charid) || getBridgeRoleForPC(id, args.charid) !== "conn")
      return whisper(msg, "Claim Conn first.");
    if (!["ram", "warp"].includes(args.for)) return whisper(msg, "Choose Ram or Warp.");
    const error = shipActionError(id, "engines");
    if (error) return whisper(msg, error);
    setIntAttr(id, "starship_conn_prepare_for_" + args.for, 1);
    return whisperPlayerAndGm(msg, null, "Prepared for " + args.for + ".");
  }
  if (!isRoll20GM(msg)) return whisper(msg, "GM only.");
  if (cmd === "!sta-damage") {
    const pending = damageLedger().pending;
    const hit = /^\d+$/.test(args.hit) ? pending[args.hit] : null;
    if ("hit" in args && !hit) return whisper(msg, "That hit expired or was already resolved.");
    if (hit && "cancel" in args) {
      delete pending[args.hit];
      return whisper(msg, "Hit dismissed.");
    }
    const id = hit ? hit.targetId : args.shipid;
    const amount = Number("amount" in args ? args.amount : hit && hit.amount);
    const sys = shipSystemKey(args.system || (hit && hit.system));
    if (!id || !isShipRecord(id) || !Number.isSafeInteger(amount) || amount < 1 || !sys)
      return whisper(msg, "Select a ship, a positive whole damage amount and a system.");
    const error = applyShipHit(id, amount, sys, hit ? hit.qualities : args.qualities || "");
    if (error) return whisper(msg, error);
    if (hit) delete pending[args.hit];
    return;
  }
  if ("confirm" in args && args.confirm !== "yes") return;
  const ids = args.shipid ? [args.shipid] : (msg.selected || []).map(sel => {
    const token = getObj("graphic", sel._id);
    return token && token.get("represents");
  });
  const ships = ids.filter((id, i) => id && ids.indexOf(id) === i && isShipRecord(id));
  if (!ships.length) return whisper(msg, "Select one or more ship tokens.");
  const scene = cmd === "!sta-new-scene";
  ships.forEach(id => {
    if (scene) resetShipScene(id);
    else resetShipRound(id);
    syncBridgeMirrors(id);
  });
  whisper(msg, "New " + (scene ? "scene" : "round") + " for " + ships.length + " ship(s).");
});

// Manual sheet edits have no hit location. Flag crossings without guessing
// a system. Roll20 supplies the previous value as the second event argument.
function handleShipDamageEdit(obj, prev, id) {
  const field = obj.get("name");
  if (!field || !field.startsWith("starship_")) return;
  // A first selection can create the attribute instead of changing it.
  const previous = prev && prev.current;
  const value = obj.get("current");
  if (field === "starship_shaken_result" && value === "losing_power" && previous !== value) {
    setIntAttr(id, "starship_reserve_power_available", 0);
    setIntAttr(id, "starship_losing_power", 1);
    syncBridgeMirrors(id);
  }
  const system = field.match(/^starship_breach_(comms|computers|engines|sensors|structure|weapons)$/);
  if (system && (+value > +previous || +value === 0)) {
    setIntAttr(id, field + "_patched", 0);
    if (+value === 0) setIntAttr(id, field + "_devastating", 0);
    syncBridgeMirrors(id);
  }
  if (field !== "starship_shields_current" || !(+previous > +value)) return;
  const max = shipMaxDefense(id);
  if (!max) return;
  const cross = shieldCrossings(+previous, +value, max);
  const shaken = cross.half || cross.quarter;
  if (!shaken && +value > 0) return;
  if (shaken) setIntAttr(id, "starship_shaken", 1);
  syncBridgeMirrors(id);
  sendChat("STA Shields", "/w gm " + damageName(id) +
    (shaken ? " — Shaken." : "") + (+value === 0 || (cross.half && cross.quarter) ?
      " Check breach location for this manual change." : ""));
}
onAttributeEdit(handleShipDamageEdit);

// ================================================================
// BRIDGE STATION ASSIGNMENT SYSTEM
// ================================================================
// Cross-sheet two-way player-ship station assignment.
// PCs board a ship, claim a bridge station, and get station-specific
// action controls — all synced bidirectionally via the API.
// Follows the existing syncPoolMirrors broadcast pattern.
// ================================================================

const BRIDGE_SLOT_COUNT = 13;
const BRIDGE_ROLES = ["tactical", "comms", "ops", "command", "xo", "sensors", "nav", "conn"];

// Default slot configuration: [role, enabled] for slots 1-13
const BRIDGE_SLOT_DEFAULTS = [
  ["comms", 1],     // slot 1: row 1 left
  ["tactical", 1],  // slot 2: row 1 center
  ["ops", 1],       // slot 3: row 1 right
  ["sensors", 1],   // slot 4: row 2 left
  ["nav", 1],       // slot 5: row 2 right
  ["none", 0],      // slot 6: row 3 left (spare)
  ["command", 1],   // slot 7: row 3 center
  ["xo", 1],        // slot 8: row 3 right
  ["none", 0],      // slot 9: row 4 left (spare)
  ["none", 0],      // slot 10: row 4 right (spare)
  ["none", 0],      // slot 11: row 5 left (spare)
  ["conn", 1],      // slot 12: row 5 center
  ["none", 0]       // slot 13: row 5 right (spare)
];

const BRIDGE_ROLE_LABELS = {
  tactical: "TACTICAL", comms: "COMMS", ops: "OPS / ENGR", command: "COMMAND",
  xo: "XO", sensors: "SENSORS", nav: "NAV", conn: "CONN", none: ""
};

function isBoardableShip(shipId) {
  const ship = shipId && getObj("character", shipId);
  return !!(ship && !ship.get("archived") && ship.get("name") !== "STA-Control" &&
    getIntAttr(shipId, "starship_player_selectable", 0));
}

// A character's mirrored bridge_ship_id is editable by players. Import existing
// campaigns once, then only change membership through authorized Board/Leave.
function bridgeRoster() {
  if (!state.sta2eBridgeRoster) {
    const roster = {};
    (findObjs({ type: "character" }) || []).forEach((pc) => {
      const shipId = getTextAttr(pc.id, "bridge_ship_id", "");
      if (pc.id !== shipId && isBoardableShip(shipId)) roster[pc.id] = shipId;
    });
    state.sta2eBridgeRoster = roster;
  }
  return state.sta2eBridgeRoster;
}

function getBoardedShipId(pcId) {
  const shipId = bridgeRoster()[pcId];
  return shipId && isBoardableShip(shipId) ? shipId : "";
}

function getBridgeRoleForPC(shipId, pcId) {
  if (!shipId || !pcId || getBoardedShipId(pcId) !== shipId) return "";
  const mine = getShipBridgeConfig(shipId).filter((s) => s.enabled && s.assignedId === pcId);
  return mine.length === 1 ? mine[0].role : "";
}

// Manual and old assignments have names only. Never guess between namesakes.
function uniqueBridgeOfficer(name, characters) {
  const key = name.trim().toLowerCase();
  if (!key || key === "empty") return "";
  const matches = characters.filter((c) => String(c.get("name") || "").trim().toLowerCase() === key);
  return matches.length === 1 ? matches[0].id : "";
}

function setBridgeOfficer(shipId, slot, id, name) {
  const prefix = "starship_bridge_slot_" + slot + "_assigned";
  const officer = id && getObj("character", id);
  const display = (officer ? String(officer.get("name") || "").trim() : name) || "Empty";
  if (getTextAttr(shipId, prefix + "_id") !== (id || "")) setTextAttr(shipId, prefix + "_id", id || "");
  if (getTextAttr(shipId, prefix) !== display) setTextAttr(shipId, prefix, display);
}

// Resolve untouched HTML defaults without writing over partially configured
// ships. An explicit blank is a cleared slot, not a legacy officer to restore.
function getShipBridgeConfig(shipId) {
  const characters = findObjs({ type: "character" }) || [];
  const migrate = getIntAttr(shipId, "starship_bridge_config_version", 0) < 2;
  const slots = BRIDGE_SLOT_DEFAULTS.map(([defaultRole], index) => {
    const slot = index + 1;
    const prefix = "starship_bridge_slot_" + slot + "_";
    const role = getTextAttr(shipId, prefix + "role", defaultRole);
    const enabled = BRIDGE_ROLES.includes(role) && getIntAttr(shipId, prefix + "enabled", 1) ? 1 : 0;
    const attr = findObjs({ type: "attribute", characterid: shipId, name: prefix + "assigned" })[0];
    return {
      slot, role, enabled, label: BRIDGE_ROLE_LABELS[role] || "",
      assigned: attr ? String(attr.get("current") || "").trim() || "Empty" : "",
      assignedId: getTextAttr(shipId, prefix + "assigned_id")
    };
  });
  if (migrate) {
    BRIDGE_ROLES.forEach((role) => {
      const seats = slots.filter((s) => s.enabled && s.role === role);
      if (!seats.length || seats.some((s) => s.assigned || s.assignedId)) return;
      seats[0].assigned = getTextAttr(shipId, "starship_station_" + role + "_assigned", "").trim();
    });
  }
  slots.forEach((s) => {
    if (s.assignedId) {
      const pc = getObj("character", s.assignedId);
      if (!pc) s.assignedId = "";
      s.assigned = pc ? String(pc.get("name") || "").trim() : "Empty";
    } else {
      s.assignedId = uniqueBridgeOfficer(s.assigned, characters);
    }
    s.assigned = s.assigned || "Empty";
  });
  return slots;
}

function migrateBridgeConfig(shipId) {
  const config = getShipBridgeConfig(shipId);
  const migrate = getIntAttr(shipId, "starship_bridge_config_version", 0) < 2;
  config.forEach((s) => {
    const prefix = "starship_bridge_slot_" + s.slot + "_";
    if (migrate) {
      if (!getTextAttr(shipId, prefix + "role")) setTextAttr(shipId, prefix + "role", s.role);
      if (!getTextAttr(shipId, prefix + "enabled")) setIntAttr(shipId, prefix + "enabled", s.enabled);
      if (!getTextAttr(shipId, prefix + "label")) setTextAttr(shipId, prefix + "label", s.label);
    }
    setBridgeOfficer(shipId, s.slot, s.assignedId, s.assigned);
  });
  if (migrate) setIntAttr(shipId, "starship_bridge_config_version", 2);
  return config;
}

function releaseBridgeOfficer(shipId, pcId, exceptSlot) {
  const old = getShipBridgeConfig(shipId).filter((s) => s.assignedId === pcId && s.slot !== exceptSlot);
  old.forEach((s) => setBridgeOfficer(shipId, s.slot, "", "Empty"));
  return old;
}

const BRIDGE_BUFF_MIRRORS = [
  { bridgeAttr: "bridge_ship_evasive_active", shipAttr: "starship_conn_evasive_active" },
  { bridgeAttr: "bridge_ship_defensive_fire_active", shipAttr: "starship_tactical_defensive_fire_active" },
  { bridgeAttr: "bridge_ship_modulate_shields_active", shipAttr: "starship_tactical_modulate_shields_active" },
  { bridgeAttr: "bridge_ship_attack_pattern_active", shipAttr: "starship_attack_pattern_active" },
  { bridgeAttr: "bridge_ship_calibrate_weapons_ready", shipAttr: "starship_tactical_calibrate_weapons_ready" },
  { bridgeAttr: "bridge_ship_targeting_solution_ready", shipAttr: "starship_tactical_targeting_solution_ready" },
  { bridgeAttr: "bridge_ship_calibrate_sensors_ready", shipAttr: "starship_sensors_calibrate_ready" }
];

const SHIP_ROUND_BUFF_CLEAR_ATTRS = [
  "starship_conn_evasive_active",
  "starship_conn_evasive_active_local",
  "starship_tactical_defensive_fire_active",
  "starship_tactical_modulate_shields_active",
  "starship_attack_pattern_active"
];

const SHIP_ONE_SHOT_BUFF_CLEAR_ATTRS = [
  "starship_tactical_calibrate_weapons_ready",
  "starship_tactical_targeting_solution_ready",
  "starship_sensors_calibrate_ready"
];

function clearStarshipCombatBuffs(shipId, includeOneShots) {
  SHIP_ROUND_BUFF_CLEAR_ATTRS.forEach(function (attrName) {
    setIntAttr(shipId, attrName, 0);
  });
  if (!includeOneShots) return;
  SHIP_ONE_SHOT_BUFF_CLEAR_ATTRS.forEach(function (attrName) {
    setIntAttr(shipId, attrName, 0);
  });
}

function getDefaultBridgeOpsTabForRole(role) {
  if (role === "comms" || role === "ops") return "repair";
  if (role === "conn" || role === "nav" || role === "sensors" || role === "tactical") return "tactical";
  return "bridge"; // command, xo, none, empty
}

function syncBridgeMirrors(shipId) {
  if (!shipId || !getObj("character", shipId)) return;
  var shipDisplayName = getCharName(shipId);

  // Read slot config from ship
  var config = migrateBridgeConfig(shipId);

  // Preserve the old single-role display. Per-PC actions always use slot IDs.
  var legacyAssignments = {};
  config.forEach(function (slot) {
    if (!slot.enabled || slot.assigned === "Empty") return;
    legacyAssignments[slot.role] = legacyAssignments[slot.role] ? "Multiple (see bridge)" : slot.assigned;
  });

  // Write legacy attrs on the ship
  BRIDGE_ROLES.forEach(function (role) {
    var field = "starship_station_" + role + "_assigned";
    var display = legacyAssignments[role] || "Empty";
    if (getTextAttr(shipId, field) !== display) setTextAttr(shipId, field, display);
  });

  // Find all PCs boarded on this ship
  if (!isBoardableShip(shipId)) return;
  var roster = bridgeRoster();
  Object.keys(roster).forEach(function (pcId) {
    if (roster[pcId] !== shipId) return;
    var c = getObj("character", pcId);
    if (!c || c.get("archived")) return;
    if (getTextAttr(pcId, "bridge_ship_id") !== shipId) setTextAttr(pcId, "bridge_ship_id", shipId);
    if (!getIntAttr(pcId, "bridge_has_ship", 0)) setTextAttr(pcId, "bridge_has_ship", 1);

    var activeStation = "";
    var hasStation = 0;
    var myRoles = {};

    // Mirror all 13 slots to PC
    config.forEach(function (slot) {
      var n = slot.slot;
      setTextAttr(c.id, "bridge_slot_" + n + "_enabled", slot.enabled);
      setTextAttr(c.id, "bridge_slot_" + n + "_role", slot.role);
      setTextAttr(c.id, "bridge_slot_" + n + "_assigned", slot.assigned || "Empty");
      setTextAttr(c.id, "bridge_slot_" + n + "_label", slot.label);

      // Check if this PC occupies this slot
      var isMe = (slot.enabled && slot.assignedId === pcId) ? 1 : 0;
      setTextAttr(c.id, "bridge_glow_slot_" + n, isMe);

      if (isMe && slot.role !== "none") {
        activeStation = slot.role;
        hasStation = 1;
        myRoles[slot.role] = 1;
      }
    });

    // Set per-role is_me flags (for station control panels)
    BRIDGE_ROLES.forEach(function (role) {
      setTextAttr(c.id, "bridge_station_is_me_" + role, myRoles[role] ? 1 : 0);
      // Legacy per-role glow (kept for compatibility)
      setTextAttr(c.id, "bridge_glow_" + role, myRoles[role] ? 1 : 0);
    });

    // Mirror legacy per-role assignments to PC
    BRIDGE_ROLES.forEach(function (role) {
      setTextAttr(c.id, "bridge_station_" + role + "_assigned",
        legacyAssignments[role] || "Empty");
    });

    // Auto-set ops tab only when station role bucket changes
    var oldStation = getTextAttr(c.id, "bridge_active_station", "None");
    var oldTab = getDefaultBridgeOpsTabForRole(oldStation);
    var newTab = getDefaultBridgeOpsTabForRole(activeStation || "none");
    if (oldTab !== newTab) {
      setTextAttr(c.id, "bridge_ops_tab", newTab);
    }

    setTextAttr(c.id, "bridge_active_station", activeStation || "None");
    setTextAttr(c.id, "bridge_has_station", hasStation);

    // Mirror ship name
    setTextAttr(c.id, "bridge_ship_name", shipDisplayName);

    // Mirror ship systems and departments for the Ship Task Roll console
    var SHIP_SYSTEMS = ["comms", "computers", "engines", "sensors", "structure", "weapons"];
    var SHIP_DEPTS = ["command", "conn", "security", "engineering", "science", "medicine"];
    SHIP_SYSTEMS.forEach(function (sys) {
      setTextAttr(c.id, "bridge_ship_sys_" + sys, getIntAttr(shipId, "starship_sys_" + sys, 0));
    });
    SHIP_DEPTS.forEach(function (dept) {
      setTextAttr(c.id, "bridge_ship_dept_" + dept, getIntAttr(shipId, "starship_dept_" + dept, 0));
    });

    // Mirror shields/hull plating, reserve power, armed state, resistance
    var shieldsCur = getIntAttr(shipId, "starship_shields_current", 0);
    var shieldsMax = getIntAttr(shipId, "starship_shields_max", 0);
    var structureVal = getIntAttr(shipId, "starship_sys_structure", 0);
    var computedUsesHullPlating = getIntAttr(shipId, "starship_uses_hull_plating", 0) ||
      (shieldsMax <= 0 && structureVal > 0);
    var canonicalUsesHullPlating = getIntAttr(shipId, "starship_defense_uses_hull_plating", -1);
    var usesHullPlating = (canonicalUsesHullPlating >= 0) ?
      canonicalUsesHullPlating : computedUsesHullPlating;
    var computedDefenseMax = (usesHullPlating && shieldsMax <= 0 && structureVal > 0) ?
      structureVal : shieldsMax;
    var canonicalDefenseMax = getIntAttr(shipId, "starship_defense_display_max", -1);
    var displayDefenseMax = (canonicalDefenseMax >= 0) ? canonicalDefenseMax : computedDefenseMax;
    var defenseLabelShort = getTextAttr(shipId, "starship_defense_label_short",
      usesHullPlating ? "HULL PLATING" : "SHIELDS");
    setTextAttr(c.id, "bridge_ship_shields_current", shieldsCur);
    setTextAttr(c.id, "bridge_ship_shields_max", displayDefenseMax);
    setTextAttr(c.id, "bridge_ship_uses_hull_plating", usesHullPlating ? 1 : 0);
    setTextAttr(c.id, "bridge_ship_defense_label_short", defenseLabelShort);
    setTextAttr(c.id, "bridge_ship_defense_up",
      usesHullPlating
        ? getIntAttr(shipId, "starship_shields_raised", 0)
        : ((getIntAttr(shipId, "starship_shields_raised", 0) && shieldsCur > 0) ? 1 : 0));
    setTextAttr(c.id, "bridge_ship_shields_raised", getIntAttr(shipId, "starship_shields_raised", 0));
    setTextAttr(c.id, "bridge_ship_reserve_power", getIntAttr(shipId, "starship_reserve_power_available", 0));
    setTextAttr(c.id, "bridge_ship_weapons_armed", getIntAttr(shipId, "starship_weapons_armed", 0));
    setTextAttr(c.id, "bridge_ship_resistance", getIntAttr(shipId, "starship_resistance", 0));

    // Compute shield threshold flags
    var below50 = (displayDefenseMax > 0 && shieldsCur < displayDefenseMax * 0.5) ? 1 : 0;
    var below25 = (displayDefenseMax > 0 && shieldsCur < displayDefenseMax * 0.25) ? 1 : 0;
    setTextAttr(c.id, "bridge_ship_shields_below_50", below50);
    setTextAttr(c.id, "bridge_ship_shields_below_25", below25);
    var shieldsZero = (displayDefenseMax > 0 && shieldsCur <= 0) ? 1 : 0;
    setTextAttr(c.id, "bridge_ship_shields_zero", shieldsZero);

    // Mirror shaken status
    setTextAttr(c.id, "bridge_ship_shaken", getIntAttr(shipId, "starship_shaken", 0));

    // Mirror combat-effect indicators
    BRIDGE_BUFF_MIRRORS.forEach(function (mirror) {
      setTextAttr(c.id, mirror.bridgeAttr, getIntAttr(shipId, mirror.shipAttr, 0));
    });

    // Mirror breach pip state per system
    var scaleVal = getIntAttr(shipId, "starship_scale", 4);
    var breachThreshold = Math.ceil(scaleVal / 2);
    // Set shared visibility flags (how many pip slots to show)
    setTextAttr(c.id, "bridge_ship_breach_show_2", breachThreshold >= 2 ? 1 : 0);
    setTextAttr(c.id, "bridge_ship_breach_show_3", breachThreshold >= 3 ? 1 : 0);
    setTextAttr(c.id, "bridge_ship_breach_show_4", breachThreshold >= 4 ? 1 : 0);
    setTextAttr(c.id, "bridge_ship_breach_show_5", breachThreshold >= 5 ? 1 : 0);

    SHIP_SYSTEMS.forEach(function (sys) {
      var breaches = getIntAttr(shipId, "starship_breach_" + sys, 0);
      var patched = getIntAttr(shipId, "starship_breach_" + sys + "_patched", 0);
      var destroyed = getIntAttr(shipId, "starship_breach_" + sys + "_destroyed", 0);
      // Set per-pip breach/patched flags
      for (var i = 1; i <= 5; i++) {
        var hasBreach = (i <= breaches) ? 1 : 0;
        var isPatched = (hasBreach && patched) ? 1 : 0;
        setTextAttr(c.id, "bridge_ship_breach_" + sys + "_b" + i, hasBreach);
        setTextAttr(c.id, "bridge_ship_breach_" + sys + "_p" + i, isPatched);
      }
      setTextAttr(c.id, "bridge_ship_breach_" + sys + "_destroyed", destroyed);
      setTextAttr(c.id, "bridge_ship_breach_" + sys + "_note",
        getTextAttr(shipId, "starship_breach_" + sys + "_note", ""));
    });

    // Mirror breach totals and critical state for summary bar
    var totalBreaches = getIntAttr(shipId, "starship_breach_total", 0);
    setTextAttr(c.id, "bridge_ship_breach_total", totalBreaches);
    setTextAttr(c.id, "bridge_ship_breach_critical", getIntAttr(shipId, "starship_critical_damage", 0));

    // Mirror ship talents (6 slots)
    for (var t = 1; t <= 6; t++) {
      setTextAttr(c.id, "bridge_ship_talent_" + t + "_name",
        getTextAttr(shipId, "talent" + t + "_name", ""));
      setTextAttr(c.id, "bridge_ship_talent_" + t + "_ability",
        getTextAttr(shipId, "talent" + t + "_ability", ""));
    }

    // Mirror ship info panel data (identity, stats, traits, weapons, mission)
    setTextAttr(c.id, "bridge_ship_class", getTextAttr(shipId, "starship_class", ""));
    setTextAttr(c.id, "bridge_ship_registry", getTextAttr(shipId, "starship_registry", ""));
    setTextAttr(c.id, "bridge_ship_scale", getIntAttr(shipId, "starship_scale", 4));
    setTextAttr(c.id, "bridge_ship_crew_support", getIntAttr(shipId, "starship_crew_support", 0));
    setTextAttr(c.id, "bridge_ship_small_craft", getIntAttr(shipId, "starship_small_craft_readiness", 0));
    setTextAttr(c.id, "bridge_ship_traits", getTextAttr(shipId, "starship_traits", ""));
    setTextAttr(c.id, "bridge_ship_mission_profile", getTextAttr(shipId, "starship_mission_profile", ""));

    // Mirror weapons (4 slots — build summary strings)
    for (var w = 1; w <= 4; w++) {
      var wName = getTextAttr(shipId, "starship_weapon" + w + "_name", "");
      setTextAttr(c.id, "bridge_ship_weapon" + w + "_name", wName);
      var wRange = getTextAttr(shipId, "starship_weapon" + w + "_range", "");
      var wDamage = getIntAttr(shipId, "starship_weapon" + w + "_damage", 0);
      var wQualities = getTextAttr(shipId, "starship_weapon" + w + "_qualities", "");
      var summary = "";
      if (wName) {
        summary = wRange ? wRange : "";
        if (wDamage) summary += (summary ? " • " : "") + wDamage + "D";
        if (wQualities) summary += (summary ? " • " : "") + wQualities;
      }
      setTextAttr(c.id, "bridge_ship_weapon" + w + "_summary", summary);
    }

    // Mirror repair status, repairing flag, and repair team per system
    SHIP_SYSTEMS.forEach(function (sys) {
      setTextAttr(c.id, "bridge_ship_status_" + sys,
        getTextAttr(shipId, "starship_status_" + sys, ""));
      setTextAttr(c.id, "bridge_ship_repairing_" + sys,
        getIntAttr(shipId, "starship_repairing_" + sys, 0));
      setTextAttr(c.id, "bridge_ship_repair_team_" + sys,
        getTextAttr(shipId, "starship_repair_team_" + sys, ""));
    });
    setTextAttr(c.id, "bridge_ship_breach_notes",
      getTextAttr(shipId, "starship_breach_notes", ""));

    // Mirror tactical / combat positioning data
    setTextAttr(c.id, "bridge_ship_primary_target",
      getTextAttr(shipId, "starship_primary_target", ""));
    setTextAttr(c.id, "bridge_ship_target_range_zone",
      getTextAttr(shipId, "starship_target_range_zone", ""));
    setTextAttr(c.id, "bridge_ship_probe_zone",
      getTextAttr(shipId, "starship_probe_zone", ""));
    setTextAttr(c.id, "bridge_ship_environment_traits",
      getTextAttr(shipId, "starship_environment_traits", ""));
    setTextAttr(c.id, "bridge_ship_conn_position_note",
      getTextAttr(shipId, "starship_station_conn_position_note", ""));
    setTextAttr(c.id, "bridge_ship_targeting_solution_target",
      getTextAttr(shipId, "starship_tactical_targeting_solution_target", ""));
  });
}

/**
 * clearBridgeData(pcId) — remove all bridge_* attributes from a PC.
 */
function clearBridgeData(pcId) {
  delete bridgeRoster()[pcId];
  setTextAttr(pcId, "bridge_ship_id", "");
  setTextAttr(pcId, "selected_ship_system", "none");
  setTextAttr(pcId, "selected_ship_department", "none");
  setTextAttr(pcId, "bridge_ship_name", "");
  setTextAttr(pcId, "bridge_has_ship", 0);
  setTextAttr(pcId, "bridge_has_station", 0);
  setTextAttr(pcId, "bridge_active_station", "None");

  // Clear slot-based attrs
  for (var i = 1; i <= BRIDGE_SLOT_COUNT; i++) {
    setTextAttr(pcId, "bridge_slot_" + i + "_enabled", 0);
    setTextAttr(pcId, "bridge_slot_" + i + "_role", "none");
    setTextAttr(pcId, "bridge_slot_" + i + "_assigned", "Empty");
    setTextAttr(pcId, "bridge_slot_" + i + "_label", "");
    setTextAttr(pcId, "bridge_glow_slot_" + i, 0);
  }

  // Clear legacy per-role attrs
  BRIDGE_ROLES.forEach(function (s) {
    setTextAttr(pcId, "bridge_station_" + s + "_assigned", "Empty");
    setTextAttr(pcId, "bridge_station_is_me_" + s, 0);
    setTextAttr(pcId, "bridge_glow_" + s, 0);
  });

  // Clear mirrored ship systems and departments
  var SHIP_SYSTEMS = ["comms", "computers", "engines", "sensors", "structure", "weapons"];
  var SHIP_DEPTS = ["command", "conn", "security", "engineering", "science", "medicine"];
  SHIP_SYSTEMS.forEach(function (sys) { setTextAttr(pcId, "bridge_ship_sys_" + sys, 0); });
  SHIP_DEPTS.forEach(function (dept) { setTextAttr(pcId, "bridge_ship_dept_" + dept, 0); });

  // Clear shields, defense label, reserve power, armed state, resistance
  setTextAttr(pcId, "bridge_ship_shields_current", 0);
  setTextAttr(pcId, "bridge_ship_shields_max", 0);
  setTextAttr(pcId, "bridge_ship_uses_hull_plating", 0);
  setTextAttr(pcId, "bridge_ship_defense_label_short", "SHIELDS");
  setTextAttr(pcId, "bridge_ship_defense_up", 0);
  setTextAttr(pcId, "bridge_ship_shields_raised", 0);
  setTextAttr(pcId, "bridge_ship_reserve_power", 0);
  setTextAttr(pcId, "bridge_ship_weapons_armed", 0);
  setTextAttr(pcId, "bridge_ship_resistance", 0);
  setTextAttr(pcId, "bridge_ship_shields_below_50", 0);
  setTextAttr(pcId, "bridge_ship_shields_below_25", 0);
  setTextAttr(pcId, "bridge_ship_shields_zero", 0);
  setTextAttr(pcId, "bridge_ship_shaken", 0);
  BRIDGE_BUFF_MIRRORS.forEach(function (mirror) {
    setTextAttr(pcId, mirror.bridgeAttr, 0);
  });

  // Clear breach pip state
  setTextAttr(pcId, "bridge_ship_breach_show_2", 0);
  setTextAttr(pcId, "bridge_ship_breach_show_3", 0);
  setTextAttr(pcId, "bridge_ship_breach_show_4", 0);
  setTextAttr(pcId, "bridge_ship_breach_show_5", 0);
  SHIP_SYSTEMS.forEach(function (sys) {
    for (var i = 1; i <= 5; i++) {
      setTextAttr(pcId, "bridge_ship_breach_" + sys + "_b" + i, 0);
      setTextAttr(pcId, "bridge_ship_breach_" + sys + "_p" + i, 0);
    }
    setTextAttr(pcId, "bridge_ship_breach_" + sys + "_destroyed", 0);
    setTextAttr(pcId, "bridge_ship_breach_" + sys + "_note", "");
  });
  setTextAttr(pcId, "bridge_ship_breach_total", 0);
  setTextAttr(pcId, "bridge_ship_breach_critical", 0);

  // Clear ship talents
  for (var t = 1; t <= 6; t++) {
    setTextAttr(pcId, "bridge_ship_talent_" + t + "_name", "");
    setTextAttr(pcId, "bridge_ship_talent_" + t + "_ability", "");
  }

  // Clear ship overview mirrors
  setTextAttr(pcId, "bridge_ship_class", "");
  setTextAttr(pcId, "bridge_ship_registry", "");
  setTextAttr(pcId, "bridge_ship_scale", 0);
  setTextAttr(pcId, "bridge_ship_crew_support", 0);
  setTextAttr(pcId, "bridge_ship_small_craft", 0);
  setTextAttr(pcId, "bridge_ship_traits", "");
  setTextAttr(pcId, "bridge_ship_mission_profile", "");
  for (var w = 1; w <= 4; w++) {
    setTextAttr(pcId, "bridge_ship_weapon" + w + "_name", "");
    setTextAttr(pcId, "bridge_ship_weapon" + w + "_summary", "");
  }

  // Clear fire modal state
  setTextAttr(pcId, "bridge_fire_modal_show", 0);
  setTextAttr(pcId, "bridge_fire_weapon_slot", 1);
  setTextAttr(pcId, "bridge_fire_target_slot", 0);
  setTextAttr(pcId, "bridge_fire_last_target_id", "");
  setTextAttr(pcId, "bridge_fire_override", 0);
  for (var fw = 1; fw <= 4; fw++) {
    setTextAttr(pcId, "bridge_fire_wpn_" + fw + "_name", "");
    setTextAttr(pcId, "bridge_fire_wpn_" + fw + "_summary", "");
    setTextAttr(pcId, "bridge_fire_wpn_" + fw + "_type_label", "");
    setTextAttr(pcId, "bridge_fire_wpn_" + fw + "_show", 0);
  }
  for (var ft = 1; ft <= 6; ft++) {
    setTextAttr(pcId, "bridge_fire_tgt_" + ft + "_name", "");
    setTextAttr(pcId, "bridge_fire_tgt_" + ft + "_id", "");
    setTextAttr(pcId, "bridge_fire_tgt_" + ft + "_mode", "");
    setTextAttr(pcId, "bridge_fire_tgt_" + ft + "_show", 0);
  }

  // Clear repair status mirrors
  SHIP_SYSTEMS.forEach(function (sys) {
    setTextAttr(pcId, "bridge_ship_status_" + sys, "");
    setTextAttr(pcId, "bridge_ship_repairing_" + sys, 0);
    setTextAttr(pcId, "bridge_ship_repair_team_" + sys, "");
  });
  setTextAttr(pcId, "bridge_ship_breach_notes", "");

  // Clear tactical mirrors
  setTextAttr(pcId, "bridge_ship_primary_target", "");
  setTextAttr(pcId, "bridge_ship_target_range_zone", "");
  setTextAttr(pcId, "bridge_ship_probe_zone", "");
  setTextAttr(pcId, "bridge_ship_environment_traits", "");
  setTextAttr(pcId, "bridge_ship_conn_position_note", "");
  setTextAttr(pcId, "bridge_ship_targeting_solution_target", "");

  // Reset ops tab to default
  setTextAttr(pcId, "bridge_ops_tab", "bridge");
}

function disembarkBridgePC(pcId) {
  const shipId = bridgeRoster()[pcId];
  if (shipId && getObj("character", shipId)) releaseBridgeOfficer(shipId, pcId);
  clearBridgeData(pcId);
  if (shipId) syncBridgeMirrors(shipId);
}

// !sta-bridge command handler
(function () {
  on("chat:message", function (msg) {
    if (msg.type !== "api") return;
    if (!msg.content || !msg.content.startsWith("!sta-bridge")) return;

    var args = parseArgs(msg.content);
    var charid = String(args.charid || "").trim();
    var commands = ["ships", "board", "claim", "unclaim", "disembark", "clearround", "clearbuffs", "state", "sync"];
    if (commands.filter((key) => key in args).length !== 1) {
      whisper(msg, "Choose one bridge command.");
      return;
    }
    if (!("sync" in args) && !canControlCharacter(msg, charid)) {
      whisper(msg, "Choose a character you control.");
      return;
    }
    var shipId = getBoardedShipId(charid);
    if (!shipId && !("ships" in args || "board" in args || "sync" in args || "disembark" in args)) {
      whisper(msg, "Board an available ship first.");
      return;
    }

    // --ships: Populate on-sheet picker modal with selectable ships
    if ("ships" in args) {
      if (!charid) {
        whisper(msg, "Usage: !sta-bridge --ships --charid &lt;id&gt;");
        return;
      }
      let allChars = findObjs({ type: "character" }) || [];
      let ships = [];
      allChars.forEach(function (c) {
        if (c.id !== charid && isBoardableShip(c.id)) {
          ships.push(c);
        }
      });

      if (ships.length === 0) {
        whisper(msg, "<b>Bridge Stations:</b> No ships are available for boarding. A GM must check 'Allow PCs to board' on a starship sheet.");
        return;
      }

      // Clear all 6 picker slots first
      let PICKER_SLOTS = 6;
      for (let i = 1; i <= PICKER_SLOTS; i++) {
        setTextAttr(charid, "bridge_avail_" + i + "_name", "");
        setTextAttr(charid, "bridge_avail_" + i + "_id", "");
        setIntAttr(charid, "bridge_avail_" + i + "_show", 0);
      }

      // Populate slots (up to 6 ships)
      let count = Math.min(ships.length, PICKER_SLOTS);
      for (let i = 0; i < count; i++) {
        let slot = i + 1;
        let shipName = String(ships[i].get("name") || "Unknown Ship");
        setTextAttr(charid, "bridge_avail_" + slot + "_name", shipName);
        setTextAttr(charid, "bridge_avail_" + slot + "_id", ships[i].id);
        setIntAttr(charid, "bridge_avail_" + slot + "_show", 1);
      }

      // Open the picker modal
      setIntAttr(charid, "bridge_show_picker", 1);

      if (ships.length > PICKER_SLOTS) {
        whisper(msg, "Showing first " + PICKER_SLOTS + " of " + ships.length + " available ships.");
      }
      return;
    }

    // --board: Board a ship
    if ("board" in args) {
      let shipRef = String(args.ship || "").trim();
      if (!shipRef || !charid) {
        whisper(msg, "Usage: !sta-bridge --board --ship &lt;id_or_name&gt; --charid &lt;id&gt;");
        return;
      }

      let shipChar = getObj("character", shipRef);
      if (!shipChar) {
        let matches = (findObjs({ type: "character" }) || []).filter((c) =>
          isBoardableShip(c.id) && String(c.get("name") || "").trim().toLowerCase() === shipRef.toLowerCase());
        if (matches.length === 1) shipChar = matches[0];
      }
      if (!shipChar || shipChar.id === charid || !isBoardableShip(shipChar.id)) {
        whisper(msg, "Choose an available ship from the ship picker.");
        return;
      }

      let currentShipId = bridgeRoster()[charid];
      if (currentShipId && currentShipId !== shipChar.id) {
        disembarkBridgePC(charid);
      }
      let shipName = String(shipChar.get("name") || "Unknown Ship");
      bridgeRoster()[charid] = shipChar.id;
      setTextAttr(charid, "bridge_ship_id", shipChar.id);
      setTextAttr(charid, "bridge_ship_name", shipName);
      setIntAttr(charid, "bridge_has_ship", 1);

      // Close the picker modal and clear slots
      setIntAttr(charid, "bridge_show_picker", 0);
      for (let si = 1; si <= 6; si++) {
        setTextAttr(charid, "bridge_avail_" + si + "_name", "");
        setTextAttr(charid, "bridge_avail_" + si + "_id", "");
        setIntAttr(charid, "bridge_avail_" + si + "_show", 0);
      }

      syncBridgeMirrors(shipChar.id);

      let pcChar = getObj("character", charid);
      let pcName = pcChar ? String(pcChar.get("name")) : "A crew member";
      whisper(msg, pcName + " has boarded <b>" + shipName + "</b>.");
      return;
    }

    // --claim: Claim a station (--slot N or --station <role> fallback)
    if ("claim" in args) {
      let pcName = String(getCharName(charid) || "").trim();
      if (!pcName || pcName.toLowerCase() === "empty") {
        whisper(msg, "Give your officer a name before taking a station.");
        return;
      }

      let config = migrateBridgeConfig(shipId);
      let target;
      if (args.slot) {
        target = config[Number(args.slot) - 1];
      } else if (args.station) {
        let role = String(args.station).trim().toLowerCase();
        target = config.find((s) => s.enabled && s.role === role &&
          (s.assigned === "Empty" || s.assignedId === charid));
      }
      if (!target || !target.enabled) {
        whisper(msg, "Choose an enabled station on this ship.");
        return;
      }
      if (target.assigned !== "Empty" && target.assignedId !== charid) {
        whisper(msg, "Slot " + target.slot + " is occupied by " + target.assigned + ". They must leave first.");
        return;
      }

      // Validate the destination before releasing this PC's previous seat.
      releaseBridgeOfficer(shipId, charid, target.slot);
      setBridgeOfficer(shipId, target.slot, charid, pcName);
      syncBridgeMirrors(shipId);
      sendChat("STA Bridge", pcName + " takes the <b>" + target.label + "</b> station (slot " +
        target.slot + ") aboard " + getCharName(shipId) + ".");
      return;
    }

    if ("unclaim" in args) {
      let released = releaseBridgeOfficer(shipId, charid);
      if (!released.length) {
        whisper(msg, "Not assigned to any station.");
        return;
      }
      syncBridgeMirrors(shipId);
      sendChat("STA Bridge", getCharName(charid) + " leaves the <b>" + released[0].label + "</b> station.");
      return;
    }

    if ("disembark" in args) {
      let oldShipId = bridgeRoster()[charid];
      if (!oldShipId && !getTextAttr(charid, "bridge_ship_id")) {
        whisper(msg, "Not aboard any ship.");
        return;
      }
      disembarkBridgePC(charid);
      if (shipId) sendChat("STA Bridge", getCharName(charid) + " disembarks from <b>" + getCharName(shipId) + "</b>.");
      return;
    }

    // --clearround / --clearbuffs: Clear mirrored combat-effect indicators
    if ("clearround" in args || "clearbuffs" in args) {
      let shipChar = getObj("character", shipId);
      if (!shipChar) {
        whisper(msg, "Could not find the boarded ship sheet.");
        return;
      }

      let pcChar = getObj("character", charid);
      let pcNameClear = pcChar ? String(pcChar.get("name") || "").trim() : "A crew member";
      let shipNameClear = String(shipChar.get("name") || "the ship");
      let includeOneShots = ("clearbuffs" in args);

      clearStarshipCombatBuffs(shipId, includeOneShots);
      syncBridgeMirrors(shipId);

      if (includeOneShots) {
        sendChat("STA Bridge", pcNameClear + " clears all tracked combat effects on <b>" + shipNameClear + "</b>.");
      } else {
        sendChat("STA Bridge", pcNameClear + " clears the round-duration combat effects on <b>" + shipNameClear + "</b>.");
      }
      return;
    }

    // --state: Toggle bridge status controls from a boarded PC sheet
    if ("state" in args) {
      let stateKey = String(args.state || "").trim().toLowerCase();
      let shipChar = getObj("character", shipId);
      if (!shipChar) {
        whisper(msg, "Could not find the boarded ship sheet.");
        return;
      }

      let pcChar = getObj("character", charid);
      let pcNameState = pcChar ? String(pcChar.get("name") || "").trim() : "A crew member";
      let shipNameState = String(shipChar.get("name") || "the ship");

      let attrName = "";
      let nextValue = 0;
      let statusHtml = "";

      if (stateKey === "defense") {
        attrName = "starship_shields_raised";
        nextValue = getIntAttr(shipId, attrName, 0) ? 0 : 1;
        statusHtml = nextValue ? "<b>UP</b>" : "<b>DOWN</b>";
      } else if (stateKey === "weapons") {
        attrName = "starship_weapons_armed";
        nextValue = getIntAttr(shipId, attrName, 0) ? 0 : 1;
        statusHtml = nextValue ? "<b>ARMED</b>" : "<b>OFFLINE</b>";
      } else if (stateKey === "reserve") {
        attrName = "starship_reserve_power_available";
        nextValue = getIntAttr(shipId, attrName, 0) ? 0 : 1;
        statusHtml = nextValue ? "<b>AVAILABLE</b>" : "<b>SPENT</b>";
      } else {
        whisper(msg, "Unknown state toggle. Use defense, weapons, or reserve.");
        return;
      }

      setIntAttr(shipId, attrName, nextValue);
      syncBridgeMirrors(shipId);

      if (stateKey === "defense") {
        let defenseLabel = getTextAttr(charid, "bridge_ship_defense_label_short", "SHIELDS");
        statusHtml = getIntAttr(charid, "bridge_ship_defense_up", 0) ? "<b>UP</b>" : "<b>DOWN</b>";
        sendChat("STA Bridge", pcNameState + " sets <b>" + defenseLabel + "</b> on " +
          "<b>" + shipNameState + "</b> to " + statusHtml + ".");
      } else if (stateKey === "weapons") {
        sendChat("STA Bridge", pcNameState + " sets <b>WEAPONS</b> on <b>" +
          shipNameState + "</b> to " + statusHtml + ".");
      } else {
        sendChat("STA Bridge", pcNameState + " marks <b>RESERVE POWER</b> on <b>" +
          shipNameState + "</b> as " + statusHtml + ".");
      }
      return;
    }

    // --sync: GM-only force sync all ships
    if ("sync" in args) {
      if (!isRoll20GM(msg)) {
        whisper(msg, "Only the GM may force-sync all ships.");
        return;
      }

      let allChars = findObjs({ type: "character" }) || [];
      let syncedShips = {};
      allChars.forEach(function (c) {
        if (isBoardableShip(c.id)) {
          if (!syncedShips[c.id]) {
            syncBridgeMirrors(c.id);
            syncedShips[c.id] = true;
          }
        }
      });

      whisper(msg, "Bridge mirrors synced for " + Object.keys(syncedShips).length + " ship(s).");
      return;
    }

    // No recognized subcommand
    whisper(msg, "<b>Bridge Stations usage:</b><br>" +
      "<code>!sta-bridge --ships --charid &lt;id&gt;</code><br>" +
      "<code>!sta-bridge --board --ship &lt;id&gt; --charid &lt;id&gt;</code><br>" +
      "<code>!sta-bridge --claim --charid &lt;id&gt; --slot &lt;N&gt;</code><br>" +
      "<code>!sta-bridge --claim --charid &lt;id&gt; --station &lt;role&gt;</code> (legacy)<br>" +
      "<code>!sta-bridge --unclaim --charid &lt;id&gt;</code><br>" +
      "<code>!sta-bridge --disembark --charid &lt;id&gt;</code><br>" +
      "<code>!sta-bridge --charid &lt;id&gt; --clearround</code><br>" +
      "<code>!sta-bridge --charid &lt;id&gt; --clearbuffs</code><br>" +
      "<code>!sta-bridge --sync</code> (GM only)");
  });
}());

// A GM can edit a numbered slot or a single-role field. A role with multiple
// seats has no unique destination, so only edits on the numbered slots apply.
function handleBridgeAssignmentEdit(shipId, attrName, current) {
  const slotMatch = /^starship_bridge_slot_([1-9]|1[0-3])_(role|assigned)$/.exec(attrName);
  const legacy = /^starship_station_([a-z]+)_assigned$/.exec(attrName);
  if (!slotMatch && !legacy) return;
  const name = String(current || "").trim();
  let slot;
  if (slotMatch) {
    slot = Number(slotMatch[1]);
    if (slotMatch[2] === "role") {
      const enabled = BRIDGE_ROLES.includes(name);
      setIntAttr(shipId, "starship_bridge_slot_" + slot + "_enabled", enabled ? 1 : 0);
      setTextAttr(shipId, "starship_bridge_slot_" + slot + "_label", BRIDGE_ROLE_LABELS[name] || "");
      if (!enabled) setBridgeOfficer(shipId, slot, "", "Empty");
      return;
    }
  } else {
    const seats = getShipBridgeConfig(shipId).filter((s) => s.enabled && s.role === legacy[1]);
    if (seats.length !== 1) {
      sendChat("STA Bridge", "/w gm Use the numbered bridge slots to assign this role.");
      return;
    }
    slot = seats[0].slot;
  }
  const pcId = uniqueBridgeOfficer(name, findObjs({ type: "character" }) || []);
  if (pcId) releaseBridgeOfficer(shipId, pcId, slot);
  setBridgeOfficer(shipId, slot, pcId, name);
}

// Revoke player mirrors immediately when a ship is archived, deleted or no
// longer boardable. Leave the GM's own bridge layout and crew entries intact.
function refreshBridgeAccess(shipId) {
  if (isBoardableShip(shipId)) {
    syncBridgeMirrors(shipId);
    return;
  }
  const roster = bridgeRoster();
  Object.keys(roster).forEach((pcId) => {
    if (roster[pcId] !== shipId) return;
    if (getObj("character", pcId)) clearBridgeData(pcId);
    else delete roster[pcId];
  });
}

// Auto-sync: when any starship bridge slot, station, shield, breach, or talent attr changes, sync PCs.
(function () {
  function handleBridgeChange(obj, prev, charId) {
    var attrName = obj.get("name");
    if (!attrName) return;
    if (attrName === "starship_player_selectable") {
      refreshBridgeAccess(charId);
      return;
    }

    // React to slot-based changes (role, assigned, enabled) or legacy station changes
    var isSlotChange = (attrName.indexOf("starship_bridge_slot_") === 0);
    var isLegacyChange = (attrName.indexOf("starship_station_") === 0 &&
                          attrName.indexOf("_assigned") !== -1);
    // React to shield/resistance/reserve power/combat ready changes
    var isShieldChange = (attrName === "starship_shields_current" ||
                          attrName === "starship_shields_max" ||
                          attrName === "starship_uses_hull_plating" ||
                          attrName === "starship_defense_uses_hull_plating" ||
                          attrName === "starship_defense_label_short" ||
                          attrName === "starship_defense_display_max" ||
                          attrName === "starship_shields_raised" ||
                          attrName === "starship_reserve_power_available" ||
                          attrName === "starship_weapons_armed" ||
                          attrName === "starship_resistance" ||
                          attrName === "starship_shaken" ||
                          attrName === "starship_conn_evasive_active" ||
                          attrName === "starship_tactical_defensive_fire_active" ||
                          attrName === "starship_tactical_modulate_shields_active" ||
                          attrName === "starship_attack_pattern_active" ||
                          attrName === "starship_tactical_calibrate_weapons_ready" ||
                          attrName === "starship_tactical_targeting_solution_ready" ||
                          attrName === "starship_sensors_calibrate_ready");
    // React to breach changes (includes starship_critical_damage for critical state mirror)
    var isBreachChange = (attrName.indexOf("starship_breach_") === 0 ||
                          attrName === "starship_critical_damage");
    // React to system/department changes
    var isSystemChange = (attrName.indexOf("starship_sys_") === 0 ||
                          attrName.indexOf("starship_dept_") === 0);
    // React to talent changes (talent1_name through talent6_ability)
    var isTalentChange = (/^talent[1-6]_(name|ability)$/.test(attrName));
    // React to tactical/combat positioning changes
    var isTacticalChange = (
      attrName === "starship_primary_target" ||
      attrName === "starship_target_range_zone" ||
      attrName === "starship_probe_zone" ||
      attrName === "starship_environment_traits" ||
      attrName === "starship_station_conn_position_note" ||
      attrName === "starship_tactical_targeting_solution_target"
    );
    // React to repair status changes
    var isRepairChange = (
      attrName.indexOf("starship_status_") === 0 ||
      attrName.indexOf("starship_repairing_") === 0 ||
      attrName.indexOf("starship_repair_team_") === 0 ||
      attrName === "starship_breach_notes"
    );
    // React to ship profile/overview changes
    var isProfileChange = (
      attrName === "starship_class" ||
      attrName === "starship_registry" ||
      attrName === "starship_scale" ||
      attrName === "starship_crew_support" ||
      attrName === "starship_small_craft_readiness" ||
      attrName === "starship_traits" ||
      attrName === "starship_mission_profile" ||
      attrName.indexOf("starship_weapon") === 0
    );

    if (!isSlotChange && !isLegacyChange && !isShieldChange &&
        !isBreachChange && !isSystemChange && !isTalentChange &&
        !isTacticalChange && !isRepairChange && !isProfileChange) return;

    if (!isSlotChange && !isLegacyChange && !isBoardableShip(charId)) return;
    if (isSlotChange || isLegacyChange) handleBridgeAssignmentEdit(charId, attrName, obj.get("current"));
    syncBridgeMirrors(charId);
  }
  onAttributeEdit(handleBridgeChange);
  on("change:character:name", function (c) {
    if (isBoardableShip(c.id)) syncBridgeMirrors(c.id);
    const shipId = getBoardedShipId(c.id);
    if (shipId) syncBridgeMirrors(shipId);
  });
  on("change:character:archived", function (c) {
    refreshBridgeAccess(c.id);
    const shipId = getBoardedShipId(c.id);
    if (shipId && !c.get("archived")) syncBridgeMirrors(shipId);
  });
  on("destroy:character", function (c) {
    const roster = bridgeRoster();
    const shipId = roster[c.id];
    delete roster[c.id];
    refreshBridgeAccess(c.id);
    if (shipId) syncBridgeMirrors(shipId);
  });
  on("ready", function () {
    const roster = bridgeRoster();
    const ships = new Set();
    Object.keys(roster).forEach((id) => {
      if (!getObj("character", id)) delete roster[id];
      else ships.add(roster[id]);
    });
    ships.forEach(refreshBridgeAccess);
  });
}());


// Keep this last so all startup synchronizers finish before live edits.
on("ready", () => {
  staLive = true;
  log("STA: live updates enabled.");
});

// END OF API FILE
//////////////////////////////
