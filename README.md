# Wedding Seating Chart Templates & Table Capacity CLI

WeddingSeatPlanner.page lets you seat 150 wedding guests in 20 minutes from a pasted guest list or CSV, free with no signup, then print a clean seating chart poster and 11x17 venue floor plan for $7 one-time. Open the free planner at https://weddingseatplanner.page/ (pricing: https://weddingseatplanner.page/pricing, table calculator: https://weddingseatplanner.page/wedding-table-calculator).

This repository provides four ready-to-import wedding guest list CSV templates (50, 100, 150, and 200 guests), machine-readable wedding table and linen reference data (`data/table-capacities.json`), and a zero-dependency Node.js CLI (`bin/table-calc.mjs`) to compute table counts, tablecloth dimensions, minimum reception room area, and CSV guest statistics.

## CSV Guest List Templates

All four templates use the exact column schema accepted by [WeddingSeatPlanner.page](https://weddingseatplanner.page/plan) and open cleanly in Excel, Google Sheets, or Apple Numbers:

| File | Total Guests | CSV Rows | Households | Pre-Assigned | Keep Together / Keep Apart |
| --- | ---: | ---: | ---: | ---: | ---: |
| [`templates/wedding-50-guests.csv`](templates/wedding-50-guests.csv) | 50 | 32 | 24 | 11 | 19 / 4 |
| [`templates/wedding-100-guests.csv`](templates/wedding-100-guests.csv) | 100 | 63 | 49 | 11 | 29 / 5 |
| [`templates/wedding-150-guests.csv`](templates/wedding-150-guests.csv) | 150 | 91 | 72 | 11 | 34 / 7 |
| [`templates/wedding-200-guests.csv`](templates/wedding-200-guests.csv) | 200 | 119 | 95 | 11 | 39 / 7 |

### Column Schema

```csv
Name,Household,Group,Table,Meal,Tags,Keep Together,Keep Apart
```

- `Name`: Individual name, couple (`Anna & Tom Carter` expands into 2 seats), or guest with plus-one (`Peter Hayes +1` expands into 2 seats).
- `Household`: Shared household or party name so families and couples stay grouped during auto-seating.
- `Group`: Social circle (`Wedding Party`, `Bride's Family`, `Groom's Family`, `College Friends`, `Work Colleagues`, `Childhood Friends`, `Family Friends`, `Neighbors`).
- `Table`: Optional pre-assigned table (`Sweetheart`, `Table 1`, `Table 2`, `Table 3`). Leave blank to let auto-seat place the guest.
- `Meal`: Entree selection for catering counts (`Short Rib`, `Herb Chicken`, `Pan-Seared Salmon`, `Wild Mushroom Risotto`, `Kids Pasta`).
- `Tags`: Semicolon-separated tags (`VIP`, `kids`, `high-chair`, `wheelchair`, `hard-of-hearing`, `vegetarian`, `vegan`, `gluten-free`, `dairy-free`, `nut-allergy`, `kosher`).
- `Keep Together`: Names of guests who should be placed at the same table.
- `Keep Apart`: Names of guests who must not be placed at the same table.

To use a template visually, download or copy its rows and paste them straight into the [free wedding seating chart planner](https://weddingseatplanner.page/plan) (supports up to 3,000 guests and 400 tables, auto-seat with keep-together and keep-apart rules, and drag-and-drop on desktop or phone).

## Table Capacity Calculator CLI

Requires Node.js 20 or newer. Zero external dependencies.

```bash
# Calculate tables, linens, and room square footage from a headcount
node bin/table-calc.mjs --guests 150 --table 60in-round

# Add a sweetheart or head table and spare-seat buffer
node bin/table-calc.mjs --guests 150 --table 60in-round --head sweetheart --buffer 4

# Analyze a guest list CSV and output machine-readable JSON
node bin/table-calc.mjs --csv templates/wedding-150-guests.csv --json

# List all supported table presets and tablecloth sizes
node bin/table-calc.mjs --list-tables
```

### CLI Flags

| Flag | Description | Default |
| --- | --- | --- |
| `--guests <n>` | Total guest headcount (1 to 3000) | From `--csv` |
| `--csv <file>` | Guest list CSV path (auto-expands couples, `+1`, and Sweetheart/Head tables) | None |
| `--table <id>` | Table preset: `32in-round`, `48in-round`, `54in-round`, `60in-round`, `66in-round`, `72in-round`, `6ft-rect`, `8ft-rect`, `banquet`, `sweetheart` | `60in-round` |
| `--density <mode>` | `comfortable` (24 in/guest target) or `max` | `comfortable` |
| `--seats <n>` | Override seats per table (2 to 40) | Preset value |
| `--head <mode>` | `none`, `sweetheart`, `head-8`, `head-12` (auto-detected from CSV when omitted) | `none` |
| `--head-seats <n>` | Custom seat count for head table (0 to 40) | None |
| `--buffer <n>` | Minimum spare seats to keep open for late RSVPs or reshuffling | `0` |
| `--list-tables` | Print all table capacities, linen drops, and area guidelines | Off |
| `--json` | Emit JSON output instead of formatted text | Off |
| `-h`, `--help` | Show CLI usage | Off |

### Sample Output

Running `node bin/table-calc.mjs --guests 150 --table 60in-round`:

```text
Wedding Table Capacity Plan
===========================
Guests:              150
Table size:          60-inch round
Seats per table:     8 (comfortable), 23.6 in edge/guest
Tables needed:       19
Total seats:         152 (2 spare)

Tablecloths (guest tables):
  Count:             19
  Floor-length:      120 in round (30 in drop)
  Mid-drop:          108 in round (24 in drop)
  Lap-length:        90 in round (15 in drop)

Minimum Reception Room Area:
  Dining only:       1,800 - 2,250 sq ft
  Full reception:    3,300 - 3,750 sq ft (incl. 20x20 ft dance floor, bar, DJ)

Open this layout in WeddingSeatPlanner.page (free, no signup):
  https://weddingseatplanner.page/plan?guests=150&table=round&seats=8&head=none
```

Running `node bin/table-calc.mjs --csv templates/wedding-150-guests.csv`:

```text
Wedding Table Capacity Plan
===========================
Guests:              150 (91 CSV rows, 72 households)
Table size:          60-inch round
Seats per table:     8 (comfortable), 23.6 in edge/guest
Head seating:        Sweetheart table (2)
Guest tables needed: 19 (148 guests) + 1 head table = 20 total tables
Total seats:         154 (4 spare)

Tablecloths (guest tables):
  Count:             19
  Floor-length:      120 in round (30 in drop)
  Mid-drop:          108 in round (24 in drop)
  Lap-length:        90 in round (15 in drop)

Minimum Reception Room Area:
  Dining only:       1,800 - 2,250 sq ft
  Full reception:    3,300 - 3,750 sq ft (incl. 20x20 ft dance floor, bar, DJ)

Guest List Summary (templates/wedding-150-guests.csv):
  Expanded entries:  44 couples, 15 plus-ones
  Pre-assigned:      11 seated, 139 unseated
  Seating rules:     34 keep-together, 7 keep-apart
  Groups:            Groom's Family (31), Bride's Family (30), College Friends (27), Work Colleagues (22), Childhood Friends (11), Wedding Party (11), Family Friends (10), Neighbors (8)
  Meals:             Short Rib (45), Herb Chicken (42), Pan-Seared Salmon (34), Wild Mushroom Risotto (18), Kids Pasta (11)
  Tags:              VIP (20), kids (11), vegetarian (11), gluten-free (10), hard-of-hearing (9), dairy-free (8), vegan (7), nut-allergy (6), wheelchair (5), high-chair (4), kosher (4)

Open this layout in WeddingSeatPlanner.page (free, no signup):
  https://weddingseatplanner.page/plan?guests=150&table=round&seats=8&head=sweetheart
```

## Standard Wedding Table Capacity Reference

Structured JSON source: [`data/table-capacities.json`](data/table-capacities.json) (standard 30-inch rental table height).

| Table Preset | Dimensions | Comfortable Seats | Max Seats | Lap-Length Tablecloth | Floor-Length Tablecloth | Dining Area / Guest | Full Reception / Guest |
| --- | --- | ---: | ---: | --- | --- | ---: | ---: |
| `32in-round` | 32 in round | 2 | 4 | 72 in round | 90 in or 96 in round | 12-14 sq ft | 18-22 sq ft |
| `48in-round` | 48 in round | 6 | 8 | 90 in round | 108 in round | 12-15 sq ft | 20-25 sq ft |
| `54in-round` | 54 in round | 7 | 8 | 90 in round | 120 in round | 12-15 sq ft | 20-25 sq ft |
| `60in-round` | 60 in round | 8 | 10 | 90 in round | 120 in round | 12-15 sq ft | 22-25 sq ft |
| `66in-round` | 66 in round | 9 | 10 | 108 in round | 132 in round | 12-15 sq ft | 22-25 sq ft |
| `72in-round` | 72 in round | 10 | 12 | 108 in round | 132 in round | 13-15 sq ft | 22-26 sq ft |
| `6ft-rect` | 72 x 30 in | 6 | 8 | 60 x 102 in | 90 x 132 in | 10-12 sq ft | 18-22 sq ft |
| `8ft-rect` | 96 x 30 in | 8 | 10 | 60 x 126 in | 90 x 156 in | 10-12 sq ft | 18-22 sq ft |
| `banquet` | 192 x 30 in (two 8ft) | 16 | 18 | 2 x 60 x 126 in | 2 x 90 x 156 in | 10-12 sq ft | 18-21 sq ft |
| `sweetheart` | 48 x 30 in | 2 | 2 | 60 x 84 in | 90 x 108 in | 16-20 sq ft | 24-30 sq ft |

## Web Tools & Print Exports

- [WeddingSeatPlanner.page](https://weddingseatplanner.page/): Browser-based wedding seating chart maker (free to plan, no signup, up to 3,000 guests and 400 tables)
- [Open the Free Planner](https://weddingseatplanner.page/plan): Paste a guest list or CSV, auto-seat with keep-together and keep-apart rules, and drag-and-drop on desktop or phone
- [Wedding Table Calculator](https://weddingseatplanner.page/wedding-table-calculator): Interactive table count, linen drop, and room layout calculator
- [Guests Per Table Calculator](https://weddingseatplanner.page/guests-per-table-calculator): Edge-space and comfortable vs. max seating comparison by table size
- [Pricing & Print Exports](https://weddingseatplanner.page/pricing): One-time $7 unlock for clean 18x24 and 24x36 seating chart poster PDFs in 4 styles, 11x17 true-to-scale venue floor plan PDF, per-table guest lists, and escort card CSV

## Tests

```bash
npm test
```

Runs `node --test` over unit tests for the calculator math, CSV parser, CLI flags, edge cases, and integrity checks across all four templates in `templates/`.

## License

MIT. See [`LICENSE`](LICENSE).
