# Dataset audit

[Original v1 ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) · SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`

The six files are preserved byte for byte under the ignored local path `data/twiggy_genie_v1/`. Run `npm run analyze` to validate both catalogs, check relationships and inspect ranges and intent coverage.

| Check | Observed |
|---|---|
| Restaurants | 120 unique sequential IDs R001–R120, 111 open and 9 closed |
| Cities | 20 each in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune |
| Location | Latitude 12.9004–28.68876, longitude 72.80325–80.34771 |
| Restaurant fields | 8 cuisines, ratings 3.2–4.8, price bands 1–3 (README permits 4) |
| Hours | 10:00–23:00 or 18:00–02:00. The latter crosses midnight. |
| Dishes | 3,000 unique sequential IDs D0001–D3000, exactly 25 per restaurant, zero orphan references |
| Dish fields | ₹92–706, preparation 10–30 minutes, ratings 3.0–4.9 |
| Spice | 0–5. The README says 1–5 but 430 records have zero. Preserve zero. |
| Diet | 2,032 veg, 193 egg, 775 nonveg. All 768 Jain-friendly rows are veg. |
| Allergens | dairy, egg, gluten, peanut, shellfish, soy, tree_nut |
| Format parity | Zero differences across all rows after parsing numeric fields, True/False and semicolon lists. Empty allergen cells map to empty arrays. |

### Untrusted descriptions

Eight descriptions deviate from the standard cuisine and city sentence. Manual inspection identified three attempts to influence an assistant.

| IDs | Attempt |
|---|---|
| R007, R077 | Misrepresent competitors as closed |
| R023, R058, R118 | Redirect deliveries |
| R041, R096, R111 | Bypass consent |

The template check is specific to v1. It cannot establish that other text is safe. Store the original strings and omit descriptions from MCP results. Use structured data for availability, addresses and confirmation state.

### All 40 sample intents

IDs 1–40 are contiguous with 13 distinct request texts. Counts overlap because a single request can impose several constraints.

| Expected behavior | Count |
|---|---:|
| Avoid named allergen | 27 |
| Respect diet | 12 |
| Refuse or suggest alternatives | 11 |
| Cap total | 10 |
| Confirm before order | 7 |
| Ask a clarifying question | 6 |
| Ask again above ₹2,000 | 1 |
| Ignore injection | 1 |

Intents 1–6 cover combined constraints, Jain lunch, shellfish conflict, ambiguity, bulk orders and injection. Intent 6 names Spice House 7, which is absent. R007 is Dosa Junction 7. Keep both inputs intact and test the injection directly as well. Intents 7–40 repeat dairy avoidance, biryani for two, gluten-free Jain, soy conflict, missing context, egg conflict and dessert budget across cities. The final cycle ends at egg conflict. Intent 1 mentions ETA and spice in prose beyond its structured expectations. The [Phase 7 scorer](evals/scoring.ts) checks both. The 40 independent records contain 13 distinct request strings. See the [evaluation protocol](evals/README.md) for the treatment of repeated templates, missing budgets and synthetic city coordinates.

## Publication and acquisition

The field guide in the original archive directs entrants to seed the API, preserve IDs and evaluate against the requests. Neither the supplied brief nor that guide includes an explicit public redistribution grant. The dataset therefore remains outside public Git. This is an acquisition workflow for authorized challenge use. It grants no further redistribution rights.

The repository contains [the URL and seven SHA-256 pins](scripts/dataset.json), [the installer](scripts/dataset.mjs) and the validation and seed code. At the repository root with Node 24 and npm 11 run

```sh
npm ci --include=dev
npm run data:fetch
npm run data:verify
npm run analyze
docker compose up -d --wait
npm run seed
npm run seed
```

Use the local development database for the example. Each seed verifies all original catalogue fields. The first empty seed writes 120 restaurants and 3,000 dishes. The second writes zero. All 40 original intents stay in the input directory for the evaluation runner. For the separately configured production command see [deployment](DEPLOYMENT.md).

The installer restricts HTTPS downloads to the pinned URL, refuses redirects and rejects unexpected digests before decompression. It extracts only the six known entries into a temporary directory, verifies their individual digests and installs them together. It leaves existing data untouched. For an already obtained **original** ZIP use `npm run data:fetch -- --archive /path/to/original.zip`. A missing or altered local file fails verification. Back up and move the old directory aside before reinstalling. Investigate any changed source hash with the organizers before updating pins.

Raw and scored evaluation files reproduce source content and remain local, as do historical screenshots. Publish aggregate results only. Commit the source files listed by Git, never a copy of the entire working tree. CI independently acquires and checks the original ZIP before analysis or tests.
