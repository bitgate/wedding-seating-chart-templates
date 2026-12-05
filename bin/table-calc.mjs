#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_PATH = new URL("../data/table-capacities.json", import.meta.url);
const CAPACITY_DATA = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));

const TABLE_BY_KEY = new Map();
for (const entry of CAPACITY_DATA.tables) {
  TABLE_BY_KEY.set(entry.id.toLowerCase(), entry);
  for (const alias of entry.aliases || []) {
    TABLE_BY_KEY.set(alias.toLowerCase(), entry);
  }
}

const PLUS_ONE_RE = /(?:\s*\(\s*\+\s*1\s*\)|\s+\+\s*1|\s+\+\s*guest|\s+plus\s+one|\s+(?:&|and)\s+guest)$/i;
const DECLINED_RE = /^(?:no|n|declined|decline|regrets|not attending|cannot attend|can't attend|false|0)$/i;
const YES_RE = /^(?:yes|y|true|1|x|\+1|plus one)$/i;

export class CliError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliError";
  }
}

export function loadCapacityData() {
  return CAPACITY_DATA;
}

export function resolveTableSpec(idOrAlias) {
  if (!idOrAlias || typeof idOrAlias !== "string") {
    throw new CliError("Missing table preset. Pass --list-tables to view valid options.");
  }
  const found = TABLE_BY_KEY.get(idOrAlias.trim().toLowerCase());
  if (!found) {
    const valid = CAPACITY_DATA.tables.map((t) => t.id).join(", ");
    throw new CliError(`Unknown table preset "${idOrAlias}". Valid options: ${valid}`);
  }
  return found;
}

export function expandGuestEntry(rawName, plusOneFlag = "") {
  const cleaned = String(rawName || "").trim();
  if (!cleaned) return { count: 0, couples: 0, plusOnes: 0 };

  if (PLUS_ONE_RE.test(cleaned)) {
    const base = cleaned.replace(PLUS_ONE_RE, "").trim();
    if (/\s+(?:&|and)\s+/i.test(base)) {
      const inner = expandGuestEntry(base, "");
      return { count: inner.count + 1, couples: inner.couples, plusOnes: inner.plusOnes + 1 };
    }
    return { count: 2, couples: 0, plusOnes: 1 };
  }

  // We check for couples or small multi-name lists before falling back to a single guest
  if (/\s+(?:&|and)\s+/i.test(cleaned)) {
    const parts = cleaned
      .split(/\s+(?:&|and)\s+/i)
      .flatMap((chunk, idx, arr) => {
        if (idx < arr.length - 1 && chunk.includes(",")) {
          return chunk.split(",").map((s) => s.trim()).filter(Boolean);
        }
        return [chunk.trim()];
      })
      .filter(Boolean);
    const count = Math.max(2, parts.length);
    const extraPlusOne = YES_RE.test(String(plusOneFlag || "").trim()) ? 1 : 0;
    return { count: count + extraPlusOne, couples: 1, plusOnes: extraPlusOne };
  }

  if (YES_RE.test(String(plusOneFlag || "").trim())) {
    return { count: 2, couples: 0, plusOnes: 1 };
  }

  return { count: 1, couples: 0, plusOnes: 0 };
}

export function parseCsv(text) {
  const input = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.length > 0) {
        throw new CliError(`Malformed CSV: unexpected quote inside unquoted field on row ${rows.length + 1}.`);
      }
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new CliError(`Malformed CSV: unclosed quoted field on row ${rows.length + 1}.`);
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function normalizeHeader(cell) {
  return String(cell || "").trim().toLowerCase().replace(/[_.-]+/g, " ").replace(/\s+/g, " ");
}

function findColumnIndex(headers, candidates) {
  for (const candidate of candidates) {
    const idx = headers.indexOf(candidate);
    if (idx !== -1) return idx;
  }
  return -1;
}

function sortCounts(map) {
  return Object.fromEntries(
    [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  );
}

export function analyzeGuestCsv(csvText, fileLabel = "<inline>") {
  const rows = parseCsv(csvText);
  if (rows.length < 2) {
    throw new CliError(`CSV "${fileLabel}" must include a header row and at least one guest row.`);
  }

  const rawHeaders = rows[0].map((h) => h.trim());
  const normHeaders = rawHeaders.map(normalizeHeader);

  const idxName = findColumnIndex(normHeaders, ["name", "full name", "guest", "guest name", "guests"]);
  const idxFirst = findColumnIndex(normHeaders, ["first", "first name"]);
  const idxLast = findColumnIndex(normHeaders, ["last", "last name"]);
  const idxPlusOne = findColumnIndex(normHeaders, ["plus one", "plusone", "+1", "has plus one"]);
  const idxHousehold = findColumnIndex(normHeaders, ["household", "party", "family", "invitation"]);
  const idxGroup = findColumnIndex(normHeaders, ["group", "side", "category", "relationship", "circle"]);
  const idxTable = findColumnIndex(normHeaders, ["table", "table number", "table #", "assigned table"]);
  const idxMeal = findColumnIndex(normHeaders, ["meal", "entree", "menu", "dinner", "meal choice"]);
  const idxTags = findColumnIndex(normHeaders, ["tags", "tag", "labels", "label"]);
  const idxKeepTogether = findColumnIndex(normHeaders, ["keep together", "seat with", "sit with"]);
  const idxKeepApart = findColumnIndex(normHeaders, ["keep apart", "avoid", "do not seat with"]);
  const idxRsvp = findColumnIndex(normHeaders, ["rsvp", "attending", "status", "response"]);

  if (idxName === -1 && idxFirst === -1) {
    throw new CliError(`CSV "${fileLabel}" is missing a Name (or First Name) column.`);
  }

  let activeRows = 0;
  let declinedRows = 0;
  let guests = 0;
  let couplesExpanded = 0;
  let plusOnesExpanded = 0;
  let unseatedGuests = 0;
  let keepTogetherEntries = 0;
  let keepApartEntries = 0;
  let sweetheartSeats = 0;
  let headTableSeats = 0;

  const households = new Set();
  const groups = new Map();
  const meals = new Map();
  const tags = new Map();
  const preAssignedTables = new Map();

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const rsvpVal = idxRsvp !== -1 ? String(r[idxRsvp] || "").trim() : "";
    if (rsvpVal && DECLINED_RE.test(rsvpVal)) {
      declinedRows += 1;
      continue;
    }

    const nameVal = idxName !== -1
      ? String(r[idxName] || "").trim()
      : `${String(r[idxFirst] || "").trim()} ${idxLast !== -1 ? String(r[idxLast] || "").trim() : ""}`.trim();
    if (!nameVal) continue;

    const plusVal = idxPlusOne !== -1 ? String(r[idxPlusOne] || "").trim() : "";
    const expanded = expandGuestEntry(nameVal, plusVal);
    if (expanded.count === 0) continue;

    activeRows += 1;
    guests += expanded.count;
    couplesExpanded += expanded.couples;
    plusOnesExpanded += expanded.plusOnes;

    const hh = idxHousehold !== -1 && r[idxHousehold]?.trim() ? r[idxHousehold].trim() : `Row ${i}`;
    households.add(hh);

    const groupVal = idxGroup !== -1 && r[idxGroup]?.trim() ? r[idxGroup].trim() : "Unassigned";
    groups.set(groupVal, (groups.get(groupVal) || 0) + expanded.count);

    const mealVal = idxMeal !== -1 ? String(r[idxMeal] || "").trim() : "";
    if (mealVal) {
      meals.set(mealVal, (meals.get(mealVal) || 0) + expanded.count);
    }

    const tagsVal = idxTags !== -1 ? String(r[idxTags] || "").trim() : "";
    if (tagsVal) {
      for (const rawTag of tagsVal.split(/[;,|]/)) {
        const t = rawTag.trim();
        if (t) tags.set(t, (tags.get(t) || 0) + expanded.count);
      }
    }

    const tableVal = idxTable !== -1 ? String(r[idxTable] || "").trim() : "";
    if (tableVal) {
      preAssignedTables.set(tableVal, (preAssignedTables.get(tableVal) || 0) + expanded.count);
      if (/^sweetheart/i.test(tableVal)) sweetheartSeats += expanded.count;
      if (/^head(?:\s+table)?$/i.test(tableVal)) headTableSeats += expanded.count;
    } else {
      unseatedGuests += expanded.count;
    }

    if (idxKeepTogether !== -1 && String(r[idxKeepTogether] || "").trim()) {
      keepTogetherEntries += 1;
    }
    if (idxKeepApart !== -1 && String(r[idxKeepApart] || "").trim()) {
      keepApartEntries += 1;
    }
  }

  if (guests === 0) {
    throw new CliError(`CSV "${fileLabel}" contains no attending guests.`);
  }

  const detectedHead = sweetheartSeats > 0
    ? { mode: "sweetheart", seats: sweetheartSeats }
    : headTableSeats > 0
      ? { mode: "head", seats: headTableSeats }
      : { mode: "none", seats: 0 };

  return {
    file: fileLabel,
    headers: rawHeaders,
    rows: activeRows,
    declinedRows,
    guests,
    couplesExpanded,
    plusOnesExpanded,
    households: households.size,
    unseatedGuests,
    keepTogetherEntries,
    keepApartEntries,
    detectedHead,
    groups: sortCounts(groups),
    meals: sortCounts(meals),
    tags: sortCounts(tags),
    preAssignedTables: sortCounts(preAssignedTables),
  };
}

function resolveHeadConfig(headMode, customHeadSeats) {
  if (customHeadSeats !== undefined) {
    if (!Number.isInteger(customHeadSeats) || customHeadSeats < 0 || customHeadSeats > 40) {
      throw new CliError("--head-seats must be an integer between 0 and 40.");
    }
    if (customHeadSeats === 0) return { mode: "none", label: "No head table", seats: 0 };
    if (customHeadSeats === 2) return { mode: "sweetheart", label: "Sweetheart table (2)", seats: 2 };
    if (customHeadSeats === 8) return { mode: "head-8", label: "Head table (8)", seats: 8 };
    if (customHeadSeats === 12) return { mode: "head-12", label: "Head table (12)", seats: 12 };
    return { mode: "head", label: `Head table (${customHeadSeats})`, seats: customHeadSeats };
  }

  const key = String(headMode || "none").trim().toLowerCase();
  const preset = CAPACITY_DATA.headTables[key];
  if (!preset) {
    const valid = Object.keys(CAPACITY_DATA.headTables).join(", ");
    throw new CliError(`Invalid --head value "${headMode}". Valid options: ${valid}`);
  }
  return { mode: preset.id, label: preset.label, seats: preset.seats };
}

function danceFloorFor(totalGuests) {
  const g = CAPACITY_DATA.roomGuidelines.danceFloorSqFt;
  if (totalGuests <= g.smallMaxGuests) return { widthFt: g.smallSideFt, lengthFt: g.smallSideFt, sqFt: g.smallSideFt * g.smallSideFt };
  if (totalGuests <= g.mediumMaxGuests) return { widthFt: g.mediumSideFt, lengthFt: g.mediumSideFt, sqFt: g.mediumSideFt * g.mediumSideFt };
  return { widthFt: g.largeSideFt, lengthFt: g.largeSideFt, sqFt: g.largeSideFt * g.largeSideFt };
}

function buildPlannerUrl(guests, tableSpec, seatsPerTable, headMode) {
  const headQuery = headMode === "sweetheart" || headMode === "head-8" || headMode === "head-12" ? headMode : "none";
  const shape = tableSpec.plannerShape === "rect" ? "rect" : "round";
  const clampedSeats = Math.min(40, Math.max(2, seatsPerTable));
  const params = new URLSearchParams({
    guests: String(guests),
    table: shape,
    seats: String(clampedSeats),
    head: headQuery,
  });
  return `https://weddingseatplanner.page/plan?${params.toString()}`;
}

export function calculateTables({
  guests,
  table = "60in-round",
  density = "comfortable",
  seats,
  head = "none",
  headSeats,
  buffer = 0,
}) {
  if (!Number.isInteger(guests) || guests < 1 || guests > CAPACITY_DATA.meta.maxGuests) {
    throw new CliError(`Guest count must be an integer between 1 and ${CAPACITY_DATA.meta.maxGuests}.`);
  }

  const normalizedDensity = String(density || "comfortable").trim().toLowerCase();
  if (normalizedDensity !== "comfortable" && normalizedDensity !== "max") {
    throw new CliError(`Invalid --density "${density}". Use "comfortable" or "max".`);
  }

  if (!Number.isInteger(buffer) || buffer < 0 || buffer > 200) {
    throw new CliError("--buffer must be an integer between 0 and 200.");
  }

  const tableSpec = resolveTableSpec(table);
  const headConfig = resolveHeadConfig(head, headSeats);

  let seatsPerTable;
  if (seats !== undefined) {
    if (!Number.isInteger(seats) || seats < 2 || seats > 40) {
      throw new CliError("--seats must be an integer between 2 and 40.");
    }
    seatsPerTable = seats;
  } else {
    seatsPerTable = normalizedDensity === "max" ? tableSpec.maxSeats : tableSpec.comfortableSeats;
  }

  const effectiveHeadSeats = Math.min(guests, headConfig.seats);
  const seatedAtGuestTables = Math.max(0, guests - effectiveHeadSeats);

  let guestTables = seatedAtGuestTables === 0 ? 0 : Math.ceil(seatedAtGuestTables / seatsPerTable);
  let totalCapacity = guestTables * seatsPerTable + effectiveHeadSeats;
  let spareSeats = totalCapacity - guests;

  // Add tables until we meet the caller's spare-seat buffer for late RSVPs
  if (buffer > 0 && spareSeats < buffer) {
    const needed = buffer - spareSeats;
    const extraTables = Math.ceil(needed / seatsPerTable);
    guestTables += extraTables;
    totalCapacity = guestTables * seatsPerTable + effectiveHeadSeats;
    spareSeats = totalCapacity - guests;
  }

  const totalTables = guestTables + (effectiveHeadSeats > 0 ? 1 : 0);
  const edgePerGuestIn = tableSpec.circumferenceIn
    ? Number((tableSpec.circumferenceIn / seatsPerTable).toFixed(1))
    : null;

  const danceFloor = danceFloorFor(guests);
  const area = tableSpec.sqFtPerGuest;
  const roomAreaSqFt = {
    diningMin: guests * area.diningMin,
    diningRecommended: guests * area.diningRecommended,
    fullReceptionMin: guests * area.receptionMin,
    fullReceptionRecommended: guests * area.receptionRecommended,
    danceFloor,
  };

  return {
    totalGuests: guests,
    headTable: {
      mode: headConfig.mode,
      label: headConfig.label,
      seats: effectiveHeadSeats,
    },
    seatedAtGuestTables,
    table: {
      id: tableSpec.id,
      label: tableSpec.label,
      shape: tableSpec.shape,
      dimensionsIn: tableSpec.dimensionsIn,
      seatsPerTable,
      density: seats !== undefined ? "custom" : normalizedDensity,
      edgePerGuestIn,
      comfortableSeats: tableSpec.comfortableSeats,
      maxSeats: tableSpec.maxSeats,
    },
    guestTables,
    totalTables,
    totalCapacity,
    spareSeats,
    tablecloths: {
      guestTableCount: guestTables,
      lapLength: tableSpec.tablecloth.lapLength,
      midDrop: tableSpec.tablecloth.midDrop || null,
      floorLength: tableSpec.tablecloth.floorLength,
    },
    roomAreaSqFt,
    plannerUrl: buildPlannerUrl(guests, tableSpec, seatsPerTable, headConfig.mode),
  };
}

function parseIntFlag(flagName, raw) {
  if (raw === undefined || !/^-?\d+$/.test(String(raw).trim())) {
    throw new CliError(`${flagName} requires an integer value.`);
  }
  return Number.parseInt(String(raw).trim(), 10);
}

export function parseArgs(argv) {
  const opts = {
    table: "60in-round",
    density: "comfortable",
    buffer: 0,
    json: false,
    help: false,
    listTables: false,
    headExplicit: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      opts.help = true;
      continue;
    }
    if (token === "--json") {
      opts.json = true;
      continue;
    }
    if (token === "--list-tables") {
      opts.listTables = true;
      continue;
    }

    let flag = token;
    let value;
    const eqIndex = token.indexOf("=");
    if (eqIndex !== -1 && token.startsWith("--")) {
      flag = token.slice(0, eqIndex);
      value = token.slice(eqIndex + 1);
    } else if (token.startsWith("--")) {
      value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new CliError(`Flag ${flag} requires a value.`);
      }
      i += 1;
    } else {
      throw new CliError(`Unexpected positional argument "${token}". Use --help for usage.`);
    }

    switch (flag) {
      case "--guests":
        opts.guests = parseIntFlag("--guests", value);
        break;
      case "--csv":
        opts.csv = value;
        break;
      case "--table":
        opts.table = value;
        break;
      case "--density":
        opts.density = value;
        break;
      case "--seats":
        opts.seats = parseIntFlag("--seats", value);
        break;
      case "--head":
        opts.head = value;
        opts.headExplicit = true;
        break;
      case "--head-seats":
        opts.headSeats = parseIntFlag("--head-seats", value);
        opts.headExplicit = true;
        break;
      case "--buffer":
        opts.buffer = parseIntFlag("--buffer", value);
        break;
      default:
        throw new CliError(`Unknown flag "${flag}". Run with --help to see supported options.`);
    }
  }

  return opts;
}

export function formatHelp() {
  return [
    "Wedding Table Capacity Calculator (WeddingSeatPlanner.page)",
    "",
    "Usage:",
    "  node bin/table-calc.mjs --guests <count> [options]",
    "  node bin/table-calc.mjs --csv <path/to/guests.csv> [options]",
    "  node bin/table-calc.mjs --list-tables [--json]",
    "",
    "Options:",
    "  --guests <n>        Total guest headcount (1 to 3000)",
    "  --csv <file>        Read guest count and stats from a CSV file",
    "  --table <id>        Table preset (default: 60in-round)",
    "                      32in-round, 48in-round, 54in-round, 60in-round,",
    "                      66in-round, 72in-round, 6ft-rect, 8ft-rect,",
    "                      banquet, sweetheart",
    "  --density <mode>    comfortable (default) or max",
    "  --seats <n>         Override seats per table (2 to 40)",
    "  --head <mode>       none, sweetheart, head-8, head-12",
    "                      (auto-detected from CSV if Sweetheart/Head is present)",
    "  --head-seats <n>    Custom seat count for head table (0 to 40)",
    "  --buffer <n>        Minimum spare seats to reserve for late changes (default: 0)",
    "  --list-tables       Show all table capacities and tablecloth sizes",
    "  --json              Emit machine-readable JSON output",
    "  -h, --help          Show this help message",
    "",
    "Examples:",
    "  node bin/table-calc.mjs --guests 150 --table 60in-round",
    "  node bin/table-calc.mjs --guests 150 --table 60in-round --head sweetheart",
    "  node bin/table-calc.mjs --csv templates/wedding-150-guests.csv --json",
    "",
    "Visual floor plan and drag-and-drop seating chart (free to plan, no signup):",
    "  https://weddingseatplanner.page/",
  ].join("\n");
}

function fmtNum(n) {
  return Number(n).toLocaleString("en-US");
}

export function formatTableList() {
  const lines = [
    "Standard Wedding Table Capacities & Tablecloth Sizes",
    "====================================================",
    "",
  ];
  for (const t of CAPACITY_DATA.tables) {
    lines.push(`${t.id.padEnd(12)} ${t.label}`);
    lines.push(`  Seats:      ${t.comfortableSeats} comfortable / ${t.maxSeats} max`);
    lines.push(`  Linens:     lap ${t.tablecloth.lapLength}; floor ${t.tablecloth.floorLength}`);
    lines.push(`  Room area:  ${t.sqFtPerGuest.diningMin}-${t.sqFtPerGuest.diningRecommended} sq ft/guest dining; ${t.sqFtPerGuest.receptionMin}-${t.sqFtPerGuest.receptionRecommended} sq ft/guest full reception`);
  }
  lines.push("");
  lines.push("Interactive calculator: https://weddingseatplanner.page/wedding-table-calculator");
  return lines.join("\n");
}

export function formatReport(result, csvStats = null) {
  const lines = [
    "Wedding Table Capacity Plan",
    "===========================",
    `Guests:              ${fmtNum(result.totalGuests)}${csvStats ? ` (${csvStats.rows} CSV rows, ${csvStats.households} households)` : ""}`,
    `Table size:          ${result.table.label}`,
    `Seats per table:     ${result.table.seatsPerTable} (${result.table.density})${result.table.edgePerGuestIn ? `, ${result.table.edgePerGuestIn} in edge/guest` : ""}`,
  ];

  if (result.headTable.seats > 0) {
    lines.push(`Head seating:        ${result.headTable.label}`);
    lines.push(`Guest tables needed: ${result.guestTables} (${result.seatedAtGuestTables} guests) + 1 head table = ${result.totalTables} total tables`);
  } else {
    lines.push(`Tables needed:       ${result.guestTables}`);
  }

  lines.push(`Total seats:         ${fmtNum(result.totalCapacity)} (${result.spareSeats} spare)`);
  lines.push("");
  lines.push("Tablecloths (guest tables):");
  lines.push(`  Count:             ${result.tablecloths.guestTableCount}`);
  lines.push(`  Floor-length:      ${result.tablecloths.floorLength}`);
  if (result.tablecloths.midDrop) {
    lines.push(`  Mid-drop:          ${result.tablecloths.midDrop}`);
  }
  lines.push(`  Lap-length:        ${result.tablecloths.lapLength}`);
  lines.push("");
  lines.push("Minimum Reception Room Area:");
  lines.push(`  Dining only:       ${fmtNum(result.roomAreaSqFt.diningMin)} - ${fmtNum(result.roomAreaSqFt.diningRecommended)} sq ft`);
  lines.push(`  Full reception:    ${fmtNum(result.roomAreaSqFt.fullReceptionMin)} - ${fmtNum(result.roomAreaSqFt.fullReceptionRecommended)} sq ft (incl. ${result.roomAreaSqFt.danceFloor.widthFt}x${result.roomAreaSqFt.danceFloor.lengthFt} ft dance floor, bar, DJ)`);

  if (csvStats) {
    lines.push("");
    lines.push(`Guest List Summary (${csvStats.file}):`);
    lines.push(`  Expanded entries:  ${csvStats.couplesExpanded} couples, ${csvStats.plusOnesExpanded} plus-ones`);
    lines.push(`  Pre-assigned:      ${csvStats.guests - csvStats.unseatedGuests} seated, ${csvStats.unseatedGuests} unseated`);
    lines.push(`  Seating rules:     ${csvStats.keepTogetherEntries} keep-together, ${csvStats.keepApartEntries} keep-apart`);
    const topGroups = Object.entries(csvStats.groups).map(([k, v]) => `${k} (${v})`).join(", ");
    lines.push(`  Groups:            ${topGroups}`);
    const topMeals = Object.entries(csvStats.meals).map(([k, v]) => `${k} (${v})`).join(", ");
    if (topMeals) lines.push(`  Meals:             ${topMeals}`);
    const topTags = Object.entries(csvStats.tags).map(([k, v]) => `${k} (${v})`).join(", ");
    if (topTags) lines.push(`  Tags:              ${topTags}`);
  }

  lines.push("");
  lines.push(`Open this layout in WeddingSeatPlanner.page (free, no signup):`);
  lines.push(`  ${result.plannerUrl}`);
  return lines.join("\n");
}

export function runCli(argv) {
  const opts = parseArgs(argv);

  if (opts.help || argv.length === 0) {
    return { output: formatHelp(), exitCode: 0 };
  }

  if (opts.listTables) {
    const output = opts.json ? JSON.stringify(CAPACITY_DATA, null, 2) : formatTableList();
    return { output, exitCode: 0 };
  }

  let csvStats = null;
  if (opts.csv) {
    const resolvedPath = path.resolve(opts.csv);
    if (!fs.existsSync(resolvedPath)) {
      throw new CliError(`CSV file not found: ${opts.csv}`);
    }
    const rawCsv = fs.readFileSync(resolvedPath, "utf8");
    csvStats = analyzeGuestCsv(rawCsv, opts.csv);
  }

  const guests = opts.guests ?? csvStats?.guests;
  if (guests === undefined) {
    throw new CliError("Provide --guests <count> or --csv <file>. Run with --help for usage.");
  }

  let head = opts.head ?? "none";
  let headSeats = opts.headSeats;
  // Auto-apply a detected sweetheart or head table from the CSV unless caller passed --head explicitly
  if (!opts.headExplicit && csvStats && csvStats.detectedHead.seats > 0) {
    head = csvStats.detectedHead.mode === "sweetheart" ? "sweetheart" : "none";
    headSeats = csvStats.detectedHead.seats;
  }

  const calculation = calculateTables({
    guests,
    table: opts.table,
    density: opts.density,
    seats: opts.seats,
    head,
    headSeats,
    buffer: opts.buffer,
  });

  if (opts.json) {
    const payload = csvStats ? { ...calculation, csv: csvStats } : calculation;
    return { output: JSON.stringify(payload, null, 2), exitCode: 0 };
  }

  return { output: formatReport(calculation, csvStats), exitCode: 0 };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const { output, exitCode } = runCli(process.argv.slice(2));
    process.stdout.write(`${output}\n`);
    process.exitCode = exitCode;
  } catch (err) {
    const message = err instanceof CliError ? err.message : `Unexpected error: ${err?.message || err}`;
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  }
}
