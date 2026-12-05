import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  CliError,
  analyzeGuestCsv,
  calculateTables,
  expandGuestEntry,
  loadCapacityData,
  parseArgs,
  parseCsv,
  resolveTableSpec,
  runCli,
} from "../bin/table-calc.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BIN_PATH = path.join(ROOT, "bin", "table-calc.mjs");
const TEMPLATES_DIR = path.join(ROOT, "templates");

const EXPECTED_HEADERS = [
  "Name",
  "Household",
  "Group",
  "Table",
  "Meal",
  "Tags",
  "Keep Together",
  "Keep Apart",
];

function runBin(args) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

test("capacity reference data contains all standard wedding tables", () => {
  const data = loadCapacityData();
  const ids = data.tables.map((t) => t.id);
  const expectedIds = [
    "32in-round",
    "48in-round",
    "54in-round",
    "60in-round",
    "66in-round",
    "72in-round",
    "6ft-rect",
    "8ft-rect",
    "banquet",
    "sweetheart",
  ];
  assert.deepEqual(ids, expectedIds);

  for (const t of data.tables) {
    assert.ok(t.comfortableSeats >= 2, `${t.id} comfortableSeats`);
    assert.ok(t.maxSeats >= t.comfortableSeats, `${t.id} maxSeats >= comfortableSeats`);
    assert.ok(t.tablecloth.lapLength.length > 0, `${t.id} lapLength`);
    assert.ok(t.tablecloth.floorLength.length > 0, `${t.id} floorLength`);
    assert.ok(t.sqFtPerGuest.diningRecommended >= t.sqFtPerGuest.diningMin, `${t.id} dining area`);
    assert.ok(t.sqFtPerGuest.receptionRecommended >= t.sqFtPerGuest.receptionMin, `${t.id} reception area`);
  }
});

test("table preset lookup supports canonical ids and aliases", () => {
  assert.equal(resolveTableSpec("60in-round").id, "60in-round");
  assert.equal(resolveTableSpec("60").id, "60in-round");
  assert.equal(resolveTableSpec("8FT").id, "8ft-rect");
  assert.equal(resolveTableSpec("cocktail").id, "32in-round");
  assert.throws(() => resolveTableSpec("99in-octagon"), CliError);
});

test("calculateTables computes standard 150-guest 60-inch round layout", () => {
  const res = calculateTables({ guests: 150, table: "60in-round" });
  assert.equal(res.totalGuests, 150);
  assert.equal(res.table.seatsPerTable, 8);
  assert.equal(res.table.edgePerGuestIn, 23.6);
  assert.equal(res.guestTables, 19);
  assert.equal(res.totalTables, 19);
  assert.equal(res.totalCapacity, 152);
  assert.equal(res.spareSeats, 2);
  assert.equal(res.tablecloths.floorLength, "120 in round (30 in drop)");
  assert.equal(res.tablecloths.lapLength, "90 in round (15 in drop)");
  assert.equal(res.roomAreaSqFt.diningMin, 1800);
  assert.equal(res.roomAreaSqFt.fullReceptionRecommended, 3750);
  assert.deepEqual(res.roomAreaSqFt.danceFloor, { widthFt: 20, lengthFt: 20, sqFt: 400 });
  assert.equal(
    res.plannerUrl,
    "https://weddingseatplanner.page/plan?guests=150&table=round&seats=8&head=none"
  );
});

test("calculateTables handles max density, head tables, custom seats, and spare buffer", () => {
  const maxRes = calculateTables({ guests: 150, table: "60in-round", density: "max" });
  assert.equal(maxRes.table.seatsPerTable, 10);
  assert.equal(maxRes.guestTables, 15);
  assert.equal(maxRes.spareSeats, 0);

  const buffered = calculateTables({ guests: 150, table: "60in-round", density: "max", buffer: 5 });
  assert.equal(buffered.guestTables, 16);
  assert.equal(buffered.spareSeats, 10);

  const sweetheart = calculateTables({ guests: 150, table: "60in-round", head: "sweetheart" });
  assert.equal(sweetheart.headTable.seats, 2);
  assert.equal(sweetheart.seatedAtGuestTables, 148);
  assert.equal(sweetheart.guestTables, 19);
  assert.equal(sweetheart.totalTables, 20);
  assert.equal(sweetheart.totalCapacity, 154);
  assert.equal(sweetheart.spareSeats, 4);
  assert.match(sweetheart.plannerUrl, /head=sweetheart/);

  const head12 = calculateTables({ guests: 150, table: "72in-round", head: "head-12" });
  assert.equal(head12.headTable.seats, 12);
  assert.equal(head12.seatedAtGuestTables, 138);
  assert.equal(head12.guestTables, 14);
  assert.equal(head12.totalTables, 15);

  const customSeats = calculateTables({ guests: 150, table: "60in-round", seats: 9 });
  assert.equal(customSeats.table.density, "custom");
  assert.equal(customSeats.guestTables, 17);
  assert.equal(customSeats.table.edgePerGuestIn, 20.9);
});

test("calculateTables handles rectangular, banquet, and boundary guest counts", () => {
  const rect6 = calculateTables({ guests: 100, table: "6ft-rect" });
  assert.equal(rect6.guestTables, 17);
  assert.match(rect6.plannerUrl, /table=rect/);

  const rect8 = calculateTables({ guests: 100, table: "8ft-rect", density: "max" });
  assert.equal(rect8.guestTables, 10);
  assert.equal(rect8.spareSeats, 0);

  const banquet = calculateTables({ guests: 160, table: "banquet" });
  assert.equal(banquet.guestTables, 10);
  assert.equal(banquet.table.seatsPerTable, 16);

  const coupleOnly = calculateTables({ guests: 2, table: "60in-round", head: "sweetheart" });
  assert.equal(coupleOnly.guestTables, 0);
  assert.equal(coupleOnly.totalTables, 1);
  assert.equal(coupleOnly.totalCapacity, 2);

  const maxAllowed = calculateTables({ guests: 3000, table: "72in-round" });
  assert.equal(maxAllowed.guestTables, 300);
  assert.equal(maxAllowed.roomAreaSqFt.danceFloor.widthFt, 24);
});

test("calculateTables rejects invalid inputs with CliError", () => {
  assert.throws(() => calculateTables({ guests: 0 }), CliError);
  assert.throws(() => calculateTables({ guests: -5 }), CliError);
  assert.throws(() => calculateTables({ guests: 3001 }), CliError);
  assert.throws(() => calculateTables({ guests: 100, density: "tight" }), CliError);
  assert.throws(() => calculateTables({ guests: 100, seats: 1 }), CliError);
  assert.throws(() => calculateTables({ guests: 100, seats: 41 }), CliError);
  assert.throws(() => calculateTables({ guests: 100, head: "royal" }), CliError);
  assert.throws(() => calculateTables({ guests: 100, headSeats: -1 }), CliError);
  assert.throws(() => calculateTables({ guests: 100, buffer: -1 }), CliError);
});

test("expandGuestEntry splits couples, plus-ones, and small families accurately", () => {
  assert.deepEqual(expandGuestEntry("Anna & Tom Carter"), { count: 2, couples: 1, plusOnes: 0 });
  assert.deepEqual(expandGuestEntry("Peter Hayes +1"), { count: 2, couples: 0, plusOnes: 1 });
  assert.deepEqual(expandGuestEntry("Jane Doe (+1)"), { count: 2, couples: 0, plusOnes: 1 });
  assert.deepEqual(expandGuestEntry("Sam Lee and guest"), { count: 2, couples: 0, plusOnes: 1 });
  assert.deepEqual(expandGuestEntry("Tom, Jane & Sam Miller"), { count: 3, couples: 1, plusOnes: 0 });
  assert.deepEqual(expandGuestEntry("John & Mary +1"), { count: 3, couples: 1, plusOnes: 1 });
  assert.deepEqual(expandGuestEntry("Alex Rivera", "yes"), { count: 2, couples: 0, plusOnes: 1 });
  assert.deepEqual(expandGuestEntry("Alex Rivera"), { count: 1, couples: 0, plusOnes: 0 });
});

test("parseCsv handles quotes, commas, escaped quotes, BOM, and CRLF", () => {
  const sample = '\uFEFFName,Notes\r\n"Anna & Tom Carter","Says ""hi"", vegan"\r\nJane Doe,Standard\r\n\r\n';
  const rows = parseCsv(sample);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ["Name", "Notes"]);
  assert.deepEqual(rows[1], ["Anna & Tom Carter", 'Says "hi", vegan']);
  assert.deepEqual(rows[2], ["Jane Doe", "Standard"]);

  assert.throws(() => parseCsv('Name,Notes\n"Unclosed quote,abc'), CliError);
  assert.throws(() => parseCsv('Name,Notes\nBad"Quote,abc'), CliError);
});

test("analyzeGuestCsv handles First/Last columns, declined RSVPs, and error cases", () => {
  const csv = [
    "First Name,Last Name,Plus One,RSVP,Group,Meal,Tags",
    "Maya,Lin,yes,Yes,Friends,Fish,VIP; Vegetarian",
    "Bob,Declined,no,Declined,Work,Beef,",
    "Chris,Park,,Attending,Work,Chicken,Quiet",
  ].join("\n");

  const stats = analyzeGuestCsv(csv, "inline.csv");
  assert.equal(stats.guests, 3);
  assert.equal(stats.rows, 2);
  assert.equal(stats.declinedRows, 1);
  assert.equal(stats.plusOnesExpanded, 1);
  assert.equal(stats.groups.Friends, 2);
  assert.equal(stats.groups.Work, 1);
  assert.equal(stats.tags.VIP, 2);

  assert.throws(() => analyzeGuestCsv("Email,Group\na@b.com,Friends\n"), CliError);
  assert.throws(() => analyzeGuestCsv("Name,RSVP\nBob,Declined\n"), CliError);
});

const TEMPLATE_SPECS = [
  { file: "wedding-50-guests.csv", expectedGuests: 50 },
  { file: "wedding-100-guests.csv", expectedGuests: 100 },
  { file: "wedding-150-guests.csv", expectedGuests: 150 },
  { file: "wedding-200-guests.csv", expectedGuests: 200 },
];

for (const spec of TEMPLATE_SPECS) {
  test(`template ${spec.file} parses cleanly and matches ${spec.expectedGuests} guests`, () => {
    const filePath = path.join(TEMPLATES_DIR, spec.file);
    const raw = fs.readFileSync(filePath, "utf8");
    const rows = parseCsv(raw);

    assert.deepEqual(rows[0], EXPECTED_HEADERS);

    // Expand couples and +1 entries into individual names so Keep Together / Keep Apart targets resolve
    const rawNames = new Set();
    const expandedNames = new Set();
    for (let i = 1; i < rows.length; i += 1) {
      assert.equal(rows[i].length, EXPECTED_HEADERS.length, `${spec.file} row ${i + 1} column count`);
      const name = rows[i][0].trim();
      assert.ok(name.length > 0, `${spec.file} row ${i + 1} non-empty name`);
      assert.ok(!rawNames.has(name.toLowerCase()), `${spec.file} duplicate name "${name}"`);
      rawNames.add(name.toLowerCase());
      expandedNames.add(name.toLowerCase());

      const plusStripped = name.replace(/\s+\+1$/i, "").trim();
      expandedNames.add(plusStripped.toLowerCase());

      const coupleMatch = plusStripped.match(/^(.+?)\s+&\s+(.+?)\s+([^\s&]+)$/);
      if (coupleMatch) {
        const [, firstA, firstB, lastName] = coupleMatch;
        expandedNames.add(`${firstA} ${lastName}`.toLowerCase());
        expandedNames.add(`${firstB} ${lastName}`.toLowerCase());
      }
    }

    assert.ok(rawNames.has("anna & tom carter"), `${spec.file} includes sample couple "Anna & Tom Carter"`);

    // Every Keep Together and Keep Apart target must match an existing guest (raw or expanded)
    for (let i = 1; i < rows.length; i += 1) {
      for (const col of [6, 7]) {
        const refVal = rows[i][col].trim();
        if (!refVal) continue;
        for (const target of refVal.split(";").map((s) => s.trim()).filter(Boolean)) {
          assert.ok(
            expandedNames.has(target.toLowerCase()),
            `${spec.file} row ${i + 1} references missing guest "${target}"`
          );
        }
      }
    }

    const stats = analyzeGuestCsv(raw, spec.file);
    assert.equal(stats.guests, spec.expectedGuests);
    assert.ok(stats.couplesExpanded > 0, `${spec.file} has couples`);
    assert.ok(stats.plusOnesExpanded > 0, `${spec.file} has plus-ones`);
    assert.ok(stats.keepTogetherEntries > 0, `${spec.file} has Keep Together rules`);
    assert.ok(stats.keepApartEntries > 0, `${spec.file} has Keep Apart rules`);
    assert.equal(stats.detectedHead.mode, "sweetheart");
    assert.equal(stats.detectedHead.seats, 2);
  });
}

test("parseArgs supports --flag value and --flag=value syntax", () => {
  const opts = parseArgs(["--guests=150", "--table", "72in-round", "--head=sweetheart", "--json"]);
  assert.equal(opts.guests, 150);
  assert.equal(opts.table, "72in-round");
  assert.equal(opts.head, "sweetheart");
  assert.equal(opts.json, true);

  assert.throws(() => parseArgs(["--guests", "abc"]), CliError);
  assert.throws(() => parseArgs(["--unknown-flag", "1"]), CliError);
  assert.throws(() => parseArgs(["positional"]), CliError);
});

test("CLI runs end-to-end for --help, --list-tables, --guests, and --csv --json", () => {
  const helpOut = runBin(["--help"]);
  assert.match(helpOut, /Wedding Table Capacity Calculator/);
  assert.match(helpOut, /https:\/\/weddingseatplanner\.page\//);

  const listOut = runBin(["--list-tables"]);
  assert.match(listOut, /60in-round/);
  assert.match(listOut, /8ft-rect/);

  const guestOut = runBin(["--guests", "150", "--table", "60in-round"]);
  assert.match(guestOut, /Guests:\s+150/);
  assert.match(guestOut, /Tables needed:\s+19/);
  assert.match(guestOut, /120 in round/);

  const csvJsonOut = runBin(["--csv", "templates/wedding-150-guests.csv", "--json"]);
  const parsed = JSON.parse(csvJsonOut);
  assert.equal(parsed.totalGuests, 150);
  assert.equal(parsed.headTable.mode, "sweetheart");
  assert.equal(parsed.guestTables, 19);
  assert.equal(parsed.totalTables, 20);
  assert.equal(parsed.csv.guests, 150);
  assert.equal(parsed.csv.households, 72);

  // Explicit --head none overrides CSV sweetheart detection
  const overrideRes = runCli(["--csv", path.join(TEMPLATES_DIR, "wedding-150-guests.csv"), "--head", "none", "--json"]);
  const overrideParsed = JSON.parse(overrideRes.output);
  assert.equal(overrideParsed.headTable.mode, "none");
  assert.equal(overrideParsed.totalTables, 19);
});

test("CLI exits non-zero with clear error message on missing CSV or bad flag", () => {
  assert.throws(
    () => runBin(["--csv", "templates/does-not-exist.csv"]),
    (err) => err.status === 1 && /CSV file not found/.test(err.stderr)
  );
  assert.throws(
    () => runBin(["--guests", "0"]),
    (err) => err.status === 1 && /between 1 and 3000/.test(err.stderr)
  );
});
