# PrizeLayer verifier

**Check for yourself what you won.** This library recomputes a PrizeLayer draw from published data,
in your own browser, with no network access and no dependencies. It does not ask PrizeLayer whether
a draw was fair — it works the answer out from the same bytes the engine used.

The package is not published to npm. Build it from this repository; the result is one file,
`dist/verifier.js`, with no imports:

```
git clone https://github.com/prizelayer/verifier.git && cd verifier
npm ci && npm run build
```

- **Zero runtime dependencies.** Not "few". None. The only thing it uses is Web Crypto, which your
  browser and Node already ship.
- **Offline.** Given the inputs as data, it makes no network calls at all — asserted by a test that
  poisons every network entry point and then verifies anyway.
- **Built separately from the engine it checks.** That separation is the point; see below.

## Checking an open

The page is built from `site/` in this repository, once per environment, and each copy asks only its own environment's server. The dev copy is published at <https://d1c8hkgbfkzbx4.cloudfront.net/>, the address the dev player page's link opens, with a mirror on GitHub Pages at <https://prizelayer.github.io/verifier/dev/>. The production copy will live at the mirror's root, <https://prizelayer.github.io/verifier/>; until it does, that address shows a short page saying the production verifier is not live yet.

In your vault, every card and every History line has a link, "Check this open yourself". It opens this page with that open's id already filled in. Then press "Look up".

You never type a seed or a box here. "Look up" fetches the public records of that open from our server: the open, its seed pair, its box and its prize list. Your browser reads the secret, the client seed and the chances from those records, and redoes the pick itself. It sends our server nothing but the open's id and the ids our server gives back for it.

If the secret of this open is not revealed yet, the page shows "CANNOT CHECK YET" and says when it will be. Until then your browser checks the chances (step 2) and, when the proof has one, the prize list, but not the pick itself (steps 1 and 3, and the item in step 4).

## Why this is a separate repository

A `/verify` endpoint on PrizeLayer's own servers would be PrizeLayer marking its own homework. The
verification has to run somewhere they don't control. So this ships from its own public repository,
on its own build, with a permissive licence — and you can read all of it, in one file, without access
to anything else. That narrows what you have to trust; it does not remove PrizeLayer from it.
PrizeLayer wrote this code, so you still have to read it, or trust someone who did.

## What it checks

```ts
import { verify, parseEdition } from '@prizelayer/verifier';

const report = await verify({
  serverSeedHex: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
  commitmentHex: '630dcd2966c4336691125448bbb25b4ff412a49c732db2c8abc1b8581bd710dd',
  clientSeed: 'alice-seed',
  nonce: 1,
  edition: parseEdition(publishedEdition),
  expected: {
    editionFingerprint: '290fa403670d94b94b80d580c0b86ab79e7628d98421b4ff76ebf2f031a17f44',
    drawnPpmValue: 186669,
    drawnSlotIndex: 0,
    snapshotHash: '19159c52d22eaba0ad100d31b5b8b643ddeb24620d761ca05ddf907c92e40617',
    itemId: '00112233-4455-6677-8899-aabbccddeeff',
  },
  snapshot: parseSnapshotBody(publishedSnapshotBody),
});

report.ok;          // true only if status is 'verified'
report.status;      // 'verified' | 'failed' | 'pending' | 'invalid'
report.firstFailure; // the first failing check, its step (1 to 4) and the input it names
report.notRun;      // every check that did not run, and why
report.summary;     // one line, safe to show a player
report.caveats;     // what this run did NOT prove — show these next to any pass
report.trace;       // every intermediate value, so you can check the workings by hand
```

`verify()` never throws. What it returns, with an example of each:

- **`verified`** — every check that ran passed, and the commitment, the odds, the draw and the
  slot all ran. Checks that did not run (no snapshot, no item id) are listed in `notRun`, and
  `caveats` says what that leaves unproven.
- **`failed`** — a check did not match, or an input it needed is unusable. Change one chance in the
  odds table from `250000` to `250001` and the table sums to 1,000,001: `editionFingerprint` fails
  with `error` explaining the sum and `field: 'edition'`, `firstFailure.step` is `2`, and the
  commitment and the draw are still recomputed and shown.
- **`pending`** — `serverSeedHex` is `null` because the seed pair has not retired yet, and every
  check that could run passed. The odds and the snapshot are checked; the commitment, the draw and
  the slot are in `notRun`; a commitment that is not 64 hex characters already fails here. If one
  of the checks that ran fails — odds that do not match their
  fingerprint, say — the status is `failed`, not `pending`.
- **`invalid`** — the input could not be read at all, so nothing was checked. `invalid.message`
  says why in plain words and names the input (`commitmentHex is missing or has the wrong type`);
  a missing `serverSeedHex` is `invalid`, because only `null` means "not revealed yet". When the
  refusal came from the runtime rather than from this library, its text is in `invalid.detail`. Use `verifyFrom(() => ({ ...parsed input... }))` to have refusals from `parseEdition`
  and `parseSnapshotBody` reported the same way.

Up to **seven** independent claims are checked, and every one of them must hold:

| Check | What a failure would mean |
|---|---|
| `commitment` | `SHA-256(revealed seed)` doesn't match the commitment published for this seed pair — the revealed seed is not the committed one. |
| `editionFingerprint` | The odds you were shown aren't the odds that were frozen when the box was published. |
| `drawnPpmValue` | The recorded random value isn't what the seed actually produces. |
| `drawnSlotIndex` | The value doesn't land on the slot you were given. |
| `snapshotHash` | The prize table you were shown isn't the one recorded against your win. |
| `snapshotEditionLink` | That prize table belongs to a **different** edition than the odds just verified, or it does not list exactly that edition's slots `0..n-1` (a slot left out, or one added; `expected` and `computed` are then the two slot lists). |
| `drawnItemId` | The item you were given isn't the item that table puts in the slot you drew, or the table has no entry for that slot. The second case fails even when no item id was given. |

The last three run only when you pass a `snapshot`. Leave it out and they are listed in
`report.notRun` — and `report.caveats` says, in plain language, that the item was never checked.
Pass a snapshot without `expected.itemId` and the snapshot is checked but the item is not compared;
that is reported the same way, never as a pass. A verifier that prints
green about a link it never looked at is worse than one that stays silent.

### The second check is the one that matters

It would be easy to write a verifier that skips it, and almost every "provably fair"
implementation does. Here's why that's worthless.

The draw turns three inputs into a number `v` between 0 and 999,999. To turn `v` into a prize you
need the odds table — which slot covers which range. If the verifier simply *accepts* the odds
table it's handed, then an operator can serve one table to the player and a different one to the
verifier, and the arithmetic checks out perfectly both times.

PrizeLayer's prize-table snapshot hash does **not** cover the probabilities. They exist in exactly
one place: the `edition_fingerprint` preimage, fixed when the box was published. So this library
rebuilds those canonical bytes itself and hashes them, then compares the result against the
fingerprint recorded on the win. If someone swapped the odds, the fingerprint won't match, and
`ok` is `false` no matter how honest the draw itself was.

### And the slot is a position, not a prize

Checking the draw and the odds shows that the revealed seed lands on *slot 2*, under odds that
match the fingerprint recorded on the win (5% for that slot). It says nothing about what was in slot 2.

That gap is real and it survives every check above. An operator can serve a draw and odds that pass
every check above, land you on a real slot — and then hand you a £20 voucher while reporting that
slot 2 was always a £20 voucher. Four green checks, one substituted prize.

Closing it is what the `0x03` snapshot preimage is for. It pins which item filled which slot at
which displayed value, and it **opens with the raw bytes of the edition fingerprint** — so a
snapshot is bound to one specific set of odds and cannot be lifted from another edition. A prize
list must list every slot of its box, `0..n-1`, and no other: a list with a slot left out or added
fails, even when its hash matches. Pass the
published snapshot to `verify()` and the chain runs all the way from the seed to the item recorded
for your win.

## The algorithms, in full

Nothing here is secret. You can implement it yourself and check this library too.

### 1. The commitment

For each seed pair the operator publishes `SHA-256(server_seed)`, the commitment. The seed stays
hidden until the seed pair retires. This library checks that the revealed seed hashes to the
commitment published for its seed pair. Because SHA-256 can't be reversed or collided in practice,
no other seed can match.

What it cannot check is *when* the commitment was published. A commitment locks the operator to a
seed only from the moment you saw it. If you were shown it before you played, the seed was fixed
before your play. If you were not, that ordering rests on the operator's own records, which this
library does not read.

### 2. The draw

```
derive(server_seed, client_seed, nonce) -> v in [0, 999999]:
    for attempt in 0, 1, 2, ...:
        h = HMAC-SHA256(key = server_seed,                    # the RAW 32 bytes, not the hex text
                        msg = ASCII(client_seed + ":" + nonce + ":" + attempt))
        for offset in 0, 4, 8, 12, 16, 20, 24, 28:            # in this order
            c = big_endian_uint32(h[offset .. offset+3])
            if c < 4_294_000_000:
                return c mod 1_000_000
        # all 8 chunks rejected -> next attempt
```

The threshold isn't arbitrary. 2³² isn't a multiple of 1,000,000, so a plain `mod` would make low
values slightly more likely — about 0.023% more. Discarding the short tail above 4,294,000,000
leaves a range that divides exactly, which makes the result uniform rather than nearly uniform. A
chunk is rejected roughly 1 time in 4,400; all eight failing at once has probability ≈6.6 × 10⁻³⁰,
which is specified anyway because an algorithm meant for certification has no undefined branch.

### 3. Mapping onto the prize table

Cumulative bounds in ascending `slotIndex` order: `cum_0 = p_0`, `cum_i = cum_{i-1} + p_i`. The
value `v` yields slot `i` where `cum_{i-1} <= v < cum_i`.

Strictly less-than. A `v` landing exactly on a bound belongs to the *next* slot, and a slot with
zero probability can never be selected. Both are pinned by golden vectors, because both are
invisible in `v` itself — an implementation can get every HMAC right and still hand you the wrong
prize.

### 3b. An upgrade step

A player who holds a win of an upgrade edition (engine type `single_draw_weighted_table_fair_upgrade`)
may stake it for the next strictly higher buy-back value of the same edition (ties: the lowest slot
index). The chance is `p = floor(1 000 000 × staked / target)` ppm, computed from the two values the
edition fingerprint binds; there is no offer below 100 000 ppm (10 %), from the top value, or past the
third step. The step draws one `v` on the player's next nonce, exactly as in section 2, and reads it
over the two-entry table `[p, 1 000 000 − p]` with the lookup of section 3: slot 0 is **won**, so a
step is won exactly when `v < p`. A won step makes a new win in the target slot; a lost step makes
nothing, and is verified the same way. `verifyUpgradeStep()` checks all of this from the published
step; `verify()` with `gameKind: 'upgrade'` checks an upgrade win over the step's table, never over
the box table.

That is version 1 of the upgrade engine (`engineVersion` 1). On version 2, a step may name **any**
slot of the same edition whose buy-back value is strictly higher than the staked one, at the same
`p = floor(1 000 000 × staked / target)`, with no step below 10 000 ppm (1 %); the third-step cap and
the draw are unchanged. `upgradeTargets()` lists every target a win may name, ordered by value, then
by slot index. A version 2 step and a version 2 win are checked against the target they record; a
version 1 step that names any slot other than the next value up still fails. `UPGRADE_RULES` lists
the versions this library checks. A step or a win on any other version fails, and is never read by
another version's rule.

On version 3, a step may name any strictly higher buy-back value of the same edition, as on version 2,
but its chance is set by the box's own **upgrade rate** `R`, which the library computes from the edition
and never takes from anywhere else. With `S` the sum over every slot of its chance in ppm times its
buy-back value in cents, and `P` the price in cents:

- `boxBps = (10 000 × S) div (1 000 000 × P)`, the box's return rounded down to a whole basis point;
- `R = min(boxBps, 9 990)`, so at most 99.90 %; an edition with `boxBps` under 9 300, or a price of 0 or
  less, is refused, because no such box can be published;
- `p = ceil(R × 1 000 000 × staked / (10 000 × target))` ppm: rounded **up**, so a step gives back at
  least `R` of the value staked, on average;
- no step below 1 000 ppm (0.10 %), for a named target and for the single offer alike; and no limit on
  steps in a row: the step number may be 1 to 29, because an edition holds at most 30 prizes and each
  step goes to a more valuable one.

Every sum and division is in `BigInt`. For example, on a box whose rate is 9 636 (96.36 %), staking 10.00
for 20.00 gives `p = 481 800` ppm, shown as "48.18%". `upgradeStepRateBps()` gives `R`, and
`upgradeChancePpm()` takes it with `roundsUp`.

On version 4, a step is a version 3 step that may also record an **amount** of money, in whole cents,
added to the value staked. With `b` the amount recorded (0 when none is recorded) and `R` the box's rate
of version 3:

- `p(b) = ceil(R × 1 000 000 × (staked + b) / (10 000 × target))` ppm, rounded up once; with no amount it is
  `p(0)`, the version 3 chance of the same step;
- the target and the 1 000 ppm (0.10 %) minimum are read on `p(0)`, the chance with no amount, so an amount
  never adds a target;
- an amount is accepted only when both of these hold, checked in this order, and the report names the first
  that fails: the value staked plus the amount stays under the target's value, `staked + b < target`; and its
  last cent raised the chance, `p(b) > p(b − 1)`;
- there is no fixed limit on the amount and no fixed limit on its chance. The first rule is the only top: with
  `R` at most 9 990 (99.90 %), `p(b)` is never more than `R` × 100 ppm. For example, on a box whose rate is
  9 300 (93 %), staking 40.00 for 200.00 gives 186 000 ppm with no amount, and the most a step may record is
  159.99, at 929 954 ppm (92.9954 %); 160.00 reaches the target's value and is refused;
- a casino may set its own limits on the amount and on the chance with it; they are not in the step's record,
  so a recorded amount is checked against the two rules above, never the casino's limits. In this library
  either limit may be `null` while the other is set (`BoostLimits`); a casino can set one limit alone on the
  platform only once the platform's change for it (KAN-1569) has landed;
- version 4's earlier text had a fixed limit of 1,000.00 EUR on the amount and of 50 % on its chance. Both
  are removed from the rules of version 4. A step recorded under the old limits still verifies here.

On the published records the amount is a **decimal string** of whole cents, from `"1"`, with no sign and no
leading zero, like every other published cents value: `boostCents` on a step, and `stepBoostCents` on an
upgraded win (the amount of the step that made it). It is absent when no amount was recorded, and absent means
`b = 0`. A JSON number (even `2128`), `"0"`, a sign, a leading zero, a fraction or an empty string makes the
record unreadable: the report is `invalid`, and the value is never read as "no amount". The step report has one
more check for it, `boostAmount`, in step 2. On versions 1 to 3 that check holds only when no amount is
recorded; an amount there fails it, and on an upgraded win the same amount fails `drawnSlotIndex`. On an
upgraded win, an amount that breaks a limit fails `drawnSlotIndex` before the draw is read, so the cause is the
same whether the seed is revealed or not.

For example, on box C of the fixture (rate 9 400, 94.00 %), staking 40.00 for 200.00 gives `p(0) = 188 000`;
with 21.28 recorded it gives `p = 288 016` ppm (exactly 9 400 × 6 128 / 200), shown as "28.80%", and 21.27
gives 287 969, so the last cent raised the chance. `boostChancePpm()` gives `p(b)`, `boostStepLimits()` is the
check of a recorded amount, and `recordedAmountCents()` is the wire rule.

On dev only, `verify()` and `verifyUpgradeStep()` take a second argument, `{ demoRules:
DEMO_RULES_2026_11_17 }`: the rule of a demo on dev, where on 17 and 18 November 2026 some version 1 and
2 steps were drawn at 93 % of their fair chance. Only that exact exported object is accepted, the report
names it (`trace.ruleSet`) and adds a caveat, and nothing selects it by default. It is deleted at dev's
next reset.

### 3c. A catalogue round (catalogue_draw version 1)

New in 0.5.0: this library recomputes the rules of the catalogue draw, the engine of a catalogue upgrade and
of a Moonshot. The game is not live yet: no casino offers it.

A round stakes `V` cents, the market value of the prizes staked (0 for a Moonshot) plus any money added, on a
target item worth `t` cents with a market value of `M` cents, at the casino's rate `R` in basis points. The
rate is an input the round records, never a constant: each casino sets its own, from 9 300 to 9 890. The upper
bound is derived from the 99 % buy-back cap, `floor(9 900 × 999 / 1 000)`, so a claimed item stays below the
stake at every allowed rate. The chance is

`p = ceil(R × 100 × V / t)` ppm, in exact integers, rounded up so that no round returns less than its rate.

A round is checked in this order, and the first check that fails gives the word:

0. `R` is within 9 300..9 890, else `rate_out_of_bounds`;
1. `V > 0`, else `stake_missing`;
2. `V < t`, else `stake_not_below_target`;
3. `p >= 1 000` (0.1 %), else `chance_too_low`;
4. no money is added, or its last cent raised the chance (`p(V) > p(V − 1)`), else `money_cent_lost`;
5. `p × M <= 1 000 000 × V`, else `control_refused`.

These six checks are not every way the platform refuses a round. Before a round, the platform also refuses to
stake a prize whose buy-back value is too low for it: when the round's rate times the prize's market value is
more than 99.90 % of its buy-back value (`buy_back_too_low`). It also refuses a rate under the casino's own
minimum. This library does not recompute either of those two checks, and the fixture holds no vector for them.

The most money a round may add is the largest amount whose last cent still raised the chance below the target.
A key of `n` points costs the least amount that reaches `p(prizes staked) + n × 10 000` ppm on an upgrade, and
`n × 10 000` ppm on a Moonshot. An item may be published in a catalogue only when it passes control U at the
highest rate, 9 890: its value is above 0 and at most its market value, a market item's value is its market
value exactly, and `9 890 × M × 1 000 <= 10 000 × t × 999`.

For example, Ana stakes her 12.00 EUR win and adds 8.00 EUR on a jersey worth 200.00 at a rate of 9 300: `p =
ceil(9 300 × 100 × 2 000 / 20 000) = 93 000` ppm, 9.3 %. `catalogueDecide()` gives the verdict and
`catalogueChancePpm()` the chance; the fixture's `catalogueDraw` body holds seven families of rounds at rates
across and just outside the band, and eleven items with the refusal a publish gives each of them.

### 3d. An upgrade step at market value (upgrade version 5)

New in 0.6.0: this library checks version 5 of the upgrade engine. On version 5 the item given up counts at its
**market value** in the chance, and the item it could win counts at its buy-back value, as before. Both values
are in the edition, so the edition fingerprint binds them. Everything else is version 4: the box's rate `R` of
section 3b, the rounding up, the amount, the lost-cent rule, the 1 000 ppm (0.10 %) minimum on the chance with
no amount, and no limit on steps in a row.

With `m` the market value of the slot staked, `l` its buy-back value, `t` the buy-back value of the target and
`b` the amount recorded (0 when none), a step is checked in this order:

1. **The house rule**: the slot may be staked only when `R × m <= 9 990 × l`, that is, when the rate times its
   market value is at most 99.90 % of its buy-back value. A slot that fails it has no offer and no target
   (`buy_back_too_low`). The rule is read after "nothing is worth more", so the top value keeps its own
   reason (`top_value`), and before any chance is computed;
2. **the targets**: every slot with a buy-back value above `l`, as on version 4, up to the first whose chance
   with no amount is under 1 000 ppm;
3. **the chance**: `p(b) = ceil(R × 1 000 000 × (m + b) / (10 000 × t))` ppm;
4. **the amount**: accepted only when `m + b < t`, and when its last cent raised the chance. A target worth no
   more than the market value staked (`t <= m`) keeps its chance with no amount and takes no cash: its highest
   amount is 0, and 1 cent is refused as too high (`boost_too_high`).

The 9 990 of the house rule is its own constant (`UPGRADE_STAKE_RETURN_CAP_BPS`), never the cap on the rate,
which happens to have the same value today.

For example, on box C of the fixture at market (rate 9 400, 94.00 %), Ana gives up an item worth 40.00 in
buy-back and 40.40 at market for one worth 200.00. The house rule holds, since 9 400 × 4 040 = 37 976 000 is at
most 9 990 × 4 000 = 39 960 000. Her chance is `p(0) = 9 400 × 4 040 / 200 = 189 880` ppm, shown as "18.98%";
with 21.28 recorded it is 289 896 ppm, "28.98%"; and the most she may add is 159.59. Version 4 would give
188 000 and 288 016 for the same step. An item worth 92.00 in buy-back and 100.00 at market, on the same rate,
fails the house rule (9 400 × 10 000 is more than 9 990 × 9 200), so it has no upgrade at all.
`upgradeStakeable()` is the house rule; the fixture's `upgradeMarketStep` body holds four families of steps and
ten edges of the house rule. A version this library does not know, version 6 for example, fails its step and
its win, and is never read by version 5's rule.

### 4. The edition fingerprint

`SHA-256` over these bytes, in this exact order:

```
version    : 1 byte = 0x01
engineId   : 16 bytes, raw UUID, most-significant half first
engineVer  : u32, big-endian
priceCents : i64, big-endian, signed two's complement
slotCount  : u32, big-endian
per slot, in ASCENDING slotIndex order:
  slotIndex                 : u32 big-endian
  probabilityPpm            : u32 big-endian
  requiredBuyBackValueCents : i64 big-endian, signed
  requiredMarketValueCents  : i64 big-endian, signed
```

Fixed-width integers, no floats, no JSON, no text encoding of numbers — so there is exactly one
byte string for any given edition and no room for a formatting choice to change the hash. The
`slotCount` prefix means two editions with different slot counts can never collide.

Two fields you'll see on the published edition, `requiredBuyBackRateBps` and `requiredCategory`,
are **not** in this preimage. Hashing them produces a different, wrong fingerprint.

## Verifying the verifier

The numbers this library must reproduce aren't ours to choose. `fixtures/golden-vectors-v1.json` is
generated from PrizeLayer's certified Kotlin engine and committed unchanged; the test suite asserts
against it, and neither implementation is allowed to edit it to make itself pass. See
[`fixtures/PROVENANCE.md`](fixtures/PROVENANCE.md).

```bash
npm install
npm test           # Node: every vector, plus the offline guarantee
npm run test:browser   # Chromium, Firefox and WebKit — three independent Web Crypto stacks
```

The browser run matters more than it looks. Node and each browser ship their own SHA-256 and HMAC
implementations; "it passed in Node" says nothing about the engine your players actually use.

## API

| Export | |
|---|---|
| `verify(input, options?)` | The whole check. Returns `{ ok, status, firstFailure, notRun, checks, trace, caveats, summary }`. Never throws. |
| `verifyFrom(build)` | `verify()`, with the parsing done inside `build` and its refusals reported as `invalid`. |
| `derive(seed, clientSeed, nonce)` | The derivation loop, with the full trace: every chunk of every attempt, and what the loop did with it. |
| `slotFor(v, slots)` | The cumulative lookup. Sorts by `slotIndex` itself. |
| `cumulativeTable(slots)` | The same lookup as a table: slot `i` owns every `v` with `from <= v < to`. |
| `CHECK_NAMES` / `STEP_OF` | The checks in reading order, and the step (1 to 4) each belongs to. |
| `editionBytes(edition)` | The canonical `0x01` preimage, for inspection. |
| `editionFingerprint(edition)` | `SHA-256` of the above, lowercase hex. |
| `commitment(seedBytes)` | `SHA-256` of the raw seed. |
| `parseEdition(json)` | Published JSON → typed edition, cents as `BigInt`. |
| `snapshotBytes(snapshot)` | The canonical `0x03` preimage, for inspection. |
| `snapshotHash(snapshot)` | `SHA-256` of the above — the `snapshot_hash` on the win. |
| `parseSnapshotBody(body)` | The published `snapshot.body` JSON (or its text) → typed snapshot. |
| `parseSnapshot(json)` | The camelCase, decimal-string form → typed snapshot. |
| `bytesFromHex` / `hexFromBytes` | Hex helpers. |
| `verifyUpgradeStep(input, options?)` | One upgrade step, won or lost (section 3b). Returns an `UpgradeStepReport`, with its own check names (`UPGRADE_STEP_CHECK_NAMES`; `boostAmount`, the amount recorded, since 0.4.0). Never throws. |
| `upgradeTarget(edition, slotIndex, engineVersion?)` | The single step a win in that slot is offered on that version (version 1 when not given), `{ targetSlotIndex, chancePpm }`, or `null`. |
| `upgradeTargets(edition, slotIndex, engineVersion)` | Every target a win in that slot may name on that version (section 3b), each `{ targetSlotIndex, chancePpm }`. The cap on steps is not applied here: a win at the cap still gets its list. Throws for a version it does not check. |
| `UPGRADE_RULES` / `upgradeRule(engineVersion)` | The versions of the upgrade engine this library checks, each with its minimum chance, whether a step may jump, and whether a step may record an amount (`boosts`, true on versions 4 and 5), and whether the slot staked counts at its market value (`stakesAtMarket`, true on version 5 only); `undefined` for any other version. |
| `upgradeChancePpm(current, next, rateBps?, roundsUp?)` | `rateBps × 1 000 000 × current / (10 000 × next)`, rounded down, or up when `roundsUp`; by default `floor(1 000 000 × current / next)`. Exact in `BigInt`. |
| `upgradeStepRateBps(edition, engineVersion)` | The step's return in basis points: 10 000 on versions 1 and 2; on versions 3 to 5 the box's own rate, computed from the edition (section 3b). Throws for a box under 9 300 or with no positive price. |
| `UPGRADE_V3_CAVEATS` | The two caveats a version 3 report adds: what the step number check covers, and what the check of an upgraded win covers. |
| `UPGRADE_V4_CAVEATS` | The two caveats a version 4 report adds: the step number check, as on version 3, and what the check of an upgraded win covers, with the amount recorded. |
| `UPGRADE_V5_CAVEATS` | The two caveats a version 5 report adds: the step number check, as on version 3, and what the check of an upgraded win covers, with the market value given up. Since 0.6.0. |
| `upgradeStakeable(rateBps, marketCents, buyBackCents)` / `UPGRADE_STAKE_RETURN_CAP_BPS` | The house rule of version 5 (section 3d): whether `R × m <= 9 990 × l`, exact in `BigInt`, and its 9 990. Throws for a rate it cannot read. Since 0.6.0. |
| `UPGRADE_CAVEATS_BY_VERSION` | Those caveats for each version this library checks, one entry per version of `UPGRADE_RULES`. |
| `boostChancePpm(step, boostCents)` | The chance of a version 4 or 5 step with an amount, `p(b)` of sections 3b and 3d, exact in `BigInt`; `step` is a `BoostStep`, `{ engineVersion, rateBps, stakedCents, targetCents }`, where `stakedCents` is the market value on version 5. Throws for an amount that reaches the target's value. |
| `boostStepLimits(step, boostCents)` | The check of an amount a step records, against the rules of section 3b in their order: `{ ok: true, chancePpm }`, or `{ ok: false, limit }` with `limit` one of `reachesTarget`, `lastCent`. The step check and the check of an upgraded win both use it. |
| `boostMaxCents(step, limits?)` | The highest amount a step accepts: one cent under the target's value and, when given, under a casino's own limits (`BoostLimits`, `{ maxCents, maxChancePpm }`, each `null` for none and never left out); 0 when it accepts none. |
| `boostDecision(step, boostCents, limits?)` | The answer for an amount from 1 cent, as the platform gives it: `accepted` at its chance, or `refused` with `boost_too_high` or `boost_cent_lost` and the highest amount accepted. |
| `boostKeyFor(step, points, limits?)` / `boostKeys(step, points, limits?)` | The key of `points` percentage points: its price is the least amount whose chance reaches `p(0)` plus `points` × 10 000 ppm, or `null` when that price is not accepted; and the keys of a list of points, lowest first. |
| `recordedAmountCents(value, field)` | The wire rule of a recorded amount (section 3b): a decimal string of whole cents from `"1"` gives a `bigint`, an absent value gives `undefined`, and anything else throws, naming `field`. |
| `DEMO_RULES_2026_11_17` | The dev-only demo rule set (section 3b). |
| `catalogueDecide(facts)` | The verdict of a catalogue round (section 3c): `{ verdict: 'accepted', chancePpm }` or `{ verdict: 'refused', word }`, the word of the first check that fails. `facts` is a `CatalogueRoundFacts`, `{ rateBps, stakedValueCents, moneyCents, targetValueCents, targetMarketCents }`, cents as `BigInt`. Since 0.5.0. |
| `catalogueChancePpm(rateBps, stakeCents, targetCents)` | `ceil(R × 100 × V / t)` ppm, exact in `BigInt`. Throws for a rate out of bounds or a stake outside `0 < V < t`. |
| `catalogueRateInBounds(rateBps)` | Whether a casino may set that rate: 9 300 to 9 890 bps. |
| `catalogueMoneyMaxCents(rateBps, heldCents, targetCents)` | The most money a round may add: the largest amount whose last cent raised the chance below the target, 0 when none. |
| `catalogueWantedPpm(game, heldChancePpm, points)` / `catalogueKeyMoneyCents(rateBps, heldCents, targetCents, wantedPpm)` | The chance a key aims at, and the least money that reaches it below the target, or `null`. |
| `cataloguePublishRefusal(item)` | Control U on one item at 9 890 bps: `null` when it may be published, else `buy_back_not_positive`, `buy_back_above_market`, `market_basis_mismatch` or `claim_control`. |
| `CATALOGUE_*` constants | The engine's type, version and verifier reference, the least chance, the rate bounds and the control rate. |
| `stepTable(p)` / `stepOutcome(v, p)` | The step's two-entry table, and `won` or `lost` for `v` over it. |

Everything is `async`, because Web Crypto is. There's no synchronous variant on purpose: a second
code path would be a second thing to audit.

### One gotcha, if you're integrating

Cents are `bigint`, and published cents arrive as **decimal strings**. Signed 64-bit values exceed
`Number.MAX_SAFE_INTEGER`, so a bare JSON number would be rounded by `JSON.parse` before your code
ever ran — and no reviver can recover the lost digits afterwards. `parseEdition()` handles this and
throws loudly if it's handed a number that has already lost precision.

Two more, specific to the snapshot preimage:

**`displayedMedia` is length-prefixed in UTF-8 bytes.** It's the only variable-width field in
either preimage, and `String.length` gives you UTF-16 code units. They're equal for ASCII and
different for everything else, so this bug passes every ASCII test you'll write. `'café'` is 5
bytes and 4 code units; `'🎁'` is 4 bytes and 2 code units. Use `TextEncoder`.

**`displayed_value_cents` must be written as plain digits.** `parseSnapshotBody()` reads each
value from the body's text, so a value above 2^53 is not rounded. A value written with an exponent,
such as `9.007199254740993e15`, is not read as that integer, and the prize-list check then fails.
The platform always writes plain digits.

**`snapshot_hash` is taken over the canonical bytes, never over the body JSON.** So re-serialising
the body — different whitespace, different key order — does *not* change the hash, and a verifier
that hashes the bytes it received would wrongly reject an honest snapshot. Parse the body into
fields and rebuild the preimage, which is what `parseSnapshotBody()` is for.

## What it does not do yet

It verifies the draw, the odds behind it, the slot you landed on, and — given the published
snapshot — the item that filled it. The chain from seed to prize is complete.

What remains outside it is **provenance**, not cryptography: that the item really existed in stock
and really shipped to you. That is inventory and fulfilment, and no hash can settle it.

For a catalogue round, it recomputes the chance, the verdict, the money limit, the keys and control U from
the numbers (section 3c). It does not yet read a recorded catalogue round or its snapshot: that check comes
with the game's published records.

The `0x02` content preimage, which binds the whole item set to an edition, is also not implemented.
`0x03` alone closes the player-facing slot → item gap, so `0x02` waits for a story that needs it.

## Licence

Apache-2.0.
