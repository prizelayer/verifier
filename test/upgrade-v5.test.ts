/**
 * Version 5 of the upgrade rules: version 4 with the staked slot counted at its market value, and a house rule
 * that decides which slot may be staked (rng-fairness §4b; ADR-KAN-1154 amendment 11; KAN-2060).
 *
 * The boxes are the fixture's own `upgradeMarketStep` families, read from the committed fixture so no slot is
 * copied by hand; one box is a fixture box with one market value changed here. The worked numbers are those of
 * ADR-KAN-1154 §11.3. Each test that separates the correct code from a planted bug names it (M5-1 to M5-7, the
 * patches `test/mutations/upgrade-v5-*.patch`).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  UPGRADE_CAVEATS_BY_VERSION,
  UPGRADE_ENGINE_TYPE,
  UPGRADE_STAKE_RETURN_CAP_BPS,
  UPGRADE_STEP_RTP_CAP_BPS,
  UPGRADE_V3_MIN_CHANCE_PPM,
  UPGRADE_V4_CAVEATS,
  UPGRADE_V5_CAVEATS,
  boostChancePpm,
  boostDecision,
  boostKeyFor,
  boostMaxCents,
  boostStepLimits,
  bytesFromHex,
  derive,
  editionFingerprint,
  stepChanceText,
  stepOutcome,
  upgradeRule,
  upgradeStakeable,
  upgradeStepRateBps,
  upgradeTarget,
  upgradeTargets,
  verify,
  verifyUpgradeStep,
  type BoostStep,
  type Edition,
  type UpgradeStepInput,
  type VerificationInput,
} from '../src/verifier.js';

const FIXTURE = JSON.parse(readFileSync(new URL('../../fixtures/golden-vectors-v1.json', import.meta.url), 'utf8'));
// Version 5 has no step vectors of its own, so the draws use the seed of the version 4 body, as its tests do.
const SEED: string = FIXTURE.upgradeBoostChance.serverSeedHex;
const COMMITMENT: string = FIXTURE.upgradeBoostChance.commitmentHex;
const STEP_ID = '20602060-0000-4000-8000-000000000005';

interface MarketSlot {
  slotIndex: number;
  probabilityPpm: number;
  buyBackValueCents: number;
  marketValueCents: number;
}

/** A family of `upgradeMarketStep` as an edition, on the version given, with any market value changed by slot. */
function marketBox(id: string, engineVersion = 5, market: Record<number, bigint> = {}): Edition {
  const family = FIXTURE.upgradeMarketStep.families.find((f: { id: string }) => f.id === id);
  assert.ok(family, `the fixture has the family upgradeMarketStep/${id}`);
  return {
    engineId: '20602060-0000-4000-8000-000000000005',
    engineVersion,
    priceCents: BigInt(family.priceCents),
    slots: (family.slots as MarketSlot[]).map((slot) => ({
      slotIndex: slot.slotIndex,
      probabilityPpm: slot.probabilityPpm,
      requiredBuyBackValueCents: BigInt(slot.buyBackValueCents),
      requiredMarketValueCents: market[slot.slotIndex] ?? BigInt(slot.marketValueCents),
    })),
  };
}

/** Box C, R 9 400: 40.00 / 200.00 / 1,000.00 EUR in buy-back, 40.40 / 202.03 / 1,010.11 EUR at market. */
const BOX_C = marketBox('market-box-c-9400');
/** R 9 400: a 92 % prize (100.00 at market, 92.00 buy-back), 200.00 and 1,000.00 (1,200.00 at market). */
const BOX_92 = marketBox('market-92-percent-9400');
/** R 9 431: 40.00 (42.00 at market), 41.00 (43.00), 200.00 (202.00): slot 1 is worth less than slot 0's market. */
const BOX_UNDER = marketBox('market-target-under-market-9431');
/** Box A, R 9 300: 40 / 200 / 1,000 / 2,000 / 100,000 EUR, each worth 1.01 times its buy-back at market. */
const BOX_A = marketBox('market-lost-cent-9300');

/** The drawn value of `alice-seed` at `nonce` under the seed: 186 669 at nonce 1, 261 902 at nonce 3. */
async function drawn(nonce = 3): Promise<number> {
  return (await derive(bytesFromHex(SEED), 'alice-seed', nonce)).value;
}

/** A step record with an honest draw at the chance given, and the amount as given (absent when undefined). */
async function stepRecord(edition: Edition, staked: number, target: number, chancePpm: number, boostCents?: string, nonce = 3): Promise<UpgradeStepInput> {
  const v = await drawn(nonce);
  const expected: UpgradeStepInput['expected'] = {
    editionFingerprint: await editionFingerprint(edition),
    stakedSlotIndex: staked,
    targetSlotIndex: target,
    chancePpm,
    chanceCompact: stepChanceText(chancePpm),
    drawnPpmValue: v,
    outcome: stepOutcome(v, chancePpm),
    stepNo: 1,
  };
  if (boostCents !== undefined) expected.boostCents = boostCents;
  return { serverSeedHex: SEED, commitmentHex: COMMITMENT, clientSeed: 'alice-seed', nonce, edition, engineType: UPGRADE_ENGINE_TYPE, expected };
}

/** An upgraded win as the open page reads it: the step's draw, its chance, and the amount as given. */
async function winRecord(edition: Edition, staked: number, target: number, chancePpm: number, stepBoostCents?: string, nonce = 3): Promise<VerificationInput> {
  const expected: VerificationInput['expected'] = {
    editionFingerprint: await editionFingerprint(edition),
    drawnPpmValue: await drawn(nonce),
    drawnSlotIndex: target,
    upgradeStepId: STEP_ID,
    stakedSlotIndex: staked,
    stepChancePpm: chancePpm,
    stepChanceCompact: stepChanceText(chancePpm),
    stepOutcome: 'won',
  };
  if (stepBoostCents !== undefined) expected.stepBoostCents = stepBoostCents;
  return { serverSeedHex: SEED, commitmentHex: COMMITMENT, clientSeed: 'alice-seed', nonce, edition, gameKind: 'upgrade', expected };
}

function marketStep(rateBps: number, marketCents: bigint, targetCents: bigint): BoostStep {
  return { engineVersion: 5, rateBps, stakedCents: marketCents, targetCents };
}

describe('the version 5 rule (KAN-2060)', () => {
  it('is version 4 with the staked slot at its market value, and its own house-rule constant', () => {
    const v4 = upgradeRule(4);
    const v5 = upgradeRule(5);
    assert.deepEqual({ ...v5, engineVersion: 4, stakesAtMarket: false }, v4);
    assert.equal(v5?.stakesAtMarket, true);
    // 9 990 is 10 000 − 1 000 ppm ÷ 100: the bound follows the 0.1 % least chance, not the rate cap.
    assert.equal(UPGRADE_STAKE_RETURN_CAP_BPS, 10_000 - UPGRADE_V3_MIN_CHANCE_PPM / 100);
    assert.equal(UPGRADE_STAKE_RETURN_CAP_BPS, UPGRADE_STEP_RTP_CAP_BPS);
    assert.equal(upgradeRule(6), undefined);
  });

  it('reproduces ADR-KAN-1154 §11.3: 40.40 at market for 200.00 at 94 % is 189 880, and 289 896 with 21.28 (M5-1, M5-6)', () => {
    assert.equal(upgradeStepRateBps(BOX_C, 5), 9400);
    assert.deepEqual(upgradeTargets(BOX_C, 0, 5), [
      { targetSlotIndex: 1, chancePpm: 189_880 },
      { targetSlotIndex: 2, chancePpm: 37_976 },
    ]);
    assert.deepEqual(upgradeTarget(BOX_C, 0, 5), { targetSlotIndex: 1, chancePpm: 189_880 });
    assert.equal(boostChancePpm(marketStep(9400, 4040n, 20_000n), 2128n), 289_896);
    // The same box on version 4 counts the buy-back: 188 000, and 288 016 with 21.28.
    const asVersion4 = marketBox('market-box-c-9400', 4);
    assert.deepEqual(upgradeTarget(asVersion4, 0, 4), { targetSlotIndex: 1, chancePpm: 188_000 });
    assert.equal(boostChancePpm({ engineVersion: 4, rateBps: 9400, stakedCents: 4000n, targetCents: 20_000n }, 2128n), 288_016);
  });

  it('takes cash up to one cent under the target less the market value: 159.59 EUR, and 159.60 EUR is too high', () => {
    const step = marketStep(9400, 4040n, 20_000n);
    assert.equal(boostMaxCents(step), 15_959n);
    assert.deepEqual(boostDecision(step, 15_959n), { decision: 'accepted', boostCents: 15_959n, chancePpm: 939_953 });
    assert.deepEqual(boostDecision(step, 15_960n), { decision: 'refused', refusal: 'boost_too_high', boostMaxCents: 15_959n });
    assert.deepEqual(boostStepLimits(step, 15_960n), { ok: false, limit: 'reachesTarget' });
  });
});

describe('the house rule of version 5 (KAN-2060)', () => {
  it('allows R × m up to 9 990 × ℓ, equal included (M5-2)', () => {
    // At R 99.90 % a prize bought back at its market value is exactly on the line.
    assert.equal(upgradeStakeable(9990, 100_000n, 100_000n), true);
    assert.equal(upgradeStakeable(9400, 4251n, 4000n), true);
    assert.equal(upgradeStakeable(9890, 10_000n, 9900n), true);
  });

  it('refuses one cent or one basis point past the line, at 9 990 and never 10 000 (M5-3)', () => {
    assert.equal(upgradeStakeable(9400, 4252n, 4000n), false);
    assert.equal(upgradeStakeable(9991, 100_000n, 100_000n), false);
    assert.equal(upgradeStakeable(9891, 10_000n, 9900n), false);
    // §11.3 point 5: a 92 % prize at 94 % (94 000 000 > 91 908 000), and at 93 % a buy-back of 93.09 EUR.
    assert.equal(upgradeStakeable(9400, 10_000n, 9200n), false);
    assert.equal(upgradeStakeable(9300, 10_000n, 9309n), false);
    assert.equal(upgradeStakeable(9300, 10_000n, 9310n), true);
  });

  it('gives a slot that fails it no offer and no target, and keeps the next slot, which passes (M5-2, M5-3)', () => {
    assert.equal(upgradeStepRateBps(BOX_92, 5), 9400);
    assert.deepEqual(upgradeTargets(BOX_92, 0, 5), []);
    assert.equal(upgradeTarget(BOX_92, 0, 5), null);
    assert.deepEqual(upgradeTargets(BOX_92, 1, 5), [{ targetSlotIndex: 2, chancePpm: 189_909 }]);
    // On version 4 the same slot is staked at its buy-back: the house rule is version 5's alone.
    assert.deepEqual(upgradeTarget(marketBox('market-92-percent-9400', 4), 0, 4), { targetSlotIndex: 1, chancePpm: 432_400 });
  });

  it('is read before any chance: a slot worth far more at market than a target has no list, never an error (M5-7)', () => {
    // Box UNDER with slot 0 worth 1,000.00 EUR at market: 9 431 × 100 000 > 9 990 × 4 000, so it may not be
    // staked. Its chance for slot 1 would be 23 002 439 ppm, which no step can have: read after the list, the
    // rule comes too late, and the chance is refused before it.
    const edition = marketBox('market-target-under-market-9431', 5, { 0: 100_000n });
    assert.deepEqual(upgradeTargets(edition, 0, 5), []);
    assert.equal(upgradeTarget(edition, 0, 5), null);
  });

  it('fails a step from a slot that may not be staked at the target, by name (M5-7)', async () => {
    const edition = marketBox('market-target-under-market-9431', 5, { 0: 100_000n });
    const report = await verifyUpgradeStep(await stepRecord(edition, 0, 1, 500_000));
    assert.equal(report.status, 'failed', report.summary);
    assert.equal(report.firstFailure?.check, 'upgradeTarget');
    assert.deepEqual(report.checks.upgradeTarget, { ok: false, expected: '1', computed: 'none: slot 0 cannot step to slot 1' });
    const refused = await verifyUpgradeStep(await stepRecord(BOX_92, 0, 1, 470_000));
    assert.equal(refused.firstFailure?.check, 'upgradeTarget');
  });

  it('says nothing about a top slot: it has no target whatever its market value', () => {
    assert.deepEqual(upgradeTargets(BOX_92, 2, 5), []);
    assert.equal(upgradeTarget(BOX_92, 2, 5), null);
  });
});

describe('a target worth no more than the market value staked (KAN-2060)', () => {
  const step = marketStep(9431, 4200n, 4100n);

  it('is listed by buy-back, at 966 103 with no money', () => {
    assert.equal(upgradeStepRateBps(BOX_UNDER, 5), 9431);
    assert.deepEqual(upgradeTargets(BOX_UNDER, 0, 5), [
      { targetSlotIndex: 1, chancePpm: 966_103 },
      { targetSlotIndex: 2, chancePpm: 198_051 },
    ]);
    assert.equal(boostChancePpm(step, 0n), 966_103);
    assert.deepEqual(boostStepLimits(step, 0n), { ok: true, chancePpm: 966_103 });
  });

  it('takes no cash: its highest amount is 0, it has no key, and one cent is too high (M5-4)', () => {
    assert.equal(boostMaxCents(step), 0n);
    assert.equal(boostKeyFor(step, 1), null);
    assert.deepEqual(boostDecision(step, 1n), { decision: 'refused', refusal: 'boost_too_high', boostMaxCents: 0n });
    assert.deepEqual(boostStepLimits(step, 1n), { ok: false, limit: 'reachesTarget' });
    assert.throws(() => boostChancePpm(step, 1n), /1 cents reach the target's value/);
  });

  it('verifies the step with no amount, and fails one cent recorded with it on the amount (M5-4)', async () => {
    const plain = await verifyUpgradeStep(await stepRecord(BOX_UNDER, 0, 1, 966_103));
    assert.equal(plain.status, 'verified', plain.summary);
    const cent = await verifyUpgradeStep(await stepRecord(BOX_UNDER, 0, 1, 966_333, '1'));
    assert.equal(cent.status, 'failed', cent.summary);
    assert.equal(cent.firstFailure?.check, 'boostAmount');
    assert.equal(cent.checks.boostAmount?.computed, "the value staked plus 1 cents reaches the target's value");
  });

  it('fails one cent recorded with an upgraded win on it, on the open page too (M5-4)', async () => {
    const report = await verify(await winRecord(BOX_UNDER, 0, 1, 966_333, '1'));
    assert.equal(report.status, 'failed', report.summary);
    assert.equal(report.checks.drawnSlotIndex?.computed, "amount refused, the value staked plus 1 cents reaches the target's value");
  });
});

describe('the lost cent on version 5 (KAN-2060)', () => {
  const step = marketStep(9300, 101_011n, 10_000_000n);

  it('refuses a last cent that raises nothing: 1 cent on 1,010.11 at market for 100,000.00 EUR (M5-5)', () => {
    assert.equal(upgradeStepRateBps(BOX_A, 5), 9300);
    assert.equal(boostChancePpm(step, 0n), 9395);
    assert.deepEqual(boostDecision(step, 1n), { decision: 'refused', refusal: 'boost_cent_lost', boostMaxCents: 9_898_979n });
    assert.deepEqual(boostDecision(step, 11n), { decision: 'accepted', boostCents: 11n, chancePpm: 9396 });
    assert.deepEqual(boostStepLimits(step, 1n), { ok: false, limit: 'lastCent', chancePpm: 9395 });
  });

  it('fails the step with 1 cent recorded, and verifies it with 11 cents (M5-5)', async () => {
    const lost = await verifyUpgradeStep(await stepRecord(BOX_A, 2, 4, 9395, '1'));
    assert.equal(lost.firstFailure?.check, 'boostAmount', lost.summary);
    assert.equal(lost.checks.boostAmount?.computed, 'the last cent of 1 cents raises nothing: 0 cents give 9395 ppm too');
    const eleven = await verifyUpgradeStep(await stepRecord(BOX_A, 2, 4, 9396, '11'));
    assert.equal(eleven.status, 'verified', eleven.summary);
  });
});

describe('a version 5 step and the win it made, checked from the record (KAN-2060)', () => {
  it('verifies Ana\'s step with 21.28 EUR recorded, at 289 896, and fails it read as version 4 (M5-1, M5-6)', async () => {
    const report = await verifyUpgradeStep(await stepRecord(BOX_C, 0, 1, 289_896, '2128'));
    assert.equal(report.status, 'verified', report.summary);
    assert.deepEqual(report.notRun, []);
    assert.equal(report.trace.stepRateBps, 9400);
    // The target is found at the chance with no amount, from the market value.
    assert.deepEqual(report.trace.computedOffer, { targetSlotIndex: 1, chancePpm: 189_880 });
    assert.equal(report.checks.boostAmount?.computed, '2128 cents within the limits of version 5');

    const asVersion4 = marketBox('market-box-c-9400', 4);
    const onVersion4 = await verifyUpgradeStep(await stepRecord(asVersion4, 0, 1, 289_896, '2128'));
    assert.equal(onVersion4.status, 'failed', onVersion4.summary);
    assert.deepEqual(onVersion4.checks.upgradeChance, { ok: false, expected: '289896', computed: '288016' });
  });

  it('verifies the step with no amount at 189 880 (won at nonce 1)', async () => {
    const report = await verifyUpgradeStep(await stepRecord(BOX_C, 0, 1, 189_880, undefined, 1));
    assert.equal(report.status, 'verified', report.summary);
    assert.equal(report.checks.boostAmount?.computed, 'no amount');
  });

  it('verifies Ana\'s win, writes version 5\'s caveat, and fails the win with its amount left out', async () => {
    const report = await verify(await winRecord(BOX_C, 0, 1, 289_896, '2128'));
    assert.equal(report.status, 'verified', report.summary);
    assert.ok(report.caveats.includes(UPGRADE_V5_CAVEATS.win(0, 1, STEP_ID, 2128n)));
    assert.ok(report.caveats.some((c) => c.includes('on version 5 of the upgrade rules, with an amount of 21.28 recorded')));
    assert.ok(!report.caveats.includes(UPGRADE_V4_CAVEATS.win(0, 1, STEP_ID, 2128n)));
    const noAmount = await verify(await winRecord(BOX_C, 0, 1, 289_896));
    assert.equal(noAmount.status, 'failed', noAmount.summary);
    const plain = await verify(await winRecord(BOX_C, 0, 1, 189_880, undefined, 1));
    assert.equal(plain.status, 'verified', plain.summary);
  });

  it('has a caveat entry of its own for version 5', () => {
    assert.equal(UPGRADE_CAVEATS_BY_VERSION[5], UPGRADE_V5_CAVEATS);
    assert.notEqual(UPGRADE_V5_CAVEATS.win(0, 1, STEP_ID, undefined), UPGRADE_V4_CAVEATS.win(0, 1, STEP_ID, undefined));
  });
});
