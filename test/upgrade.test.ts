/**
 * The upgrade step's maths (rng-fairness §4b), pinned by literals: the chance, the target and the
 * won/lost reading. The worked box of KAN-1154 plan v1.2: buy-back 5 / 12 / 30 / 80 €.
 * The cross-check against the platform's golden vectors comes with A2's fixture.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  type Edition,
  stepOutcome,
  stepTable,
  stepChanceText,
  upgradeChancePpm,
  upgradeRule,
  upgradeTarget,
  upgradeTargets,
  UPGRADE_ENGINE_VERSION,
  UPGRADE_JUMP_MIN_CHANCE_PPM,
  UPGRADE_MAX_STEPS,
  UPGRADE_RULES,
  UPGRADE_STEP_RTP_BPS,
  UPGRADE_MIN_CHANCE_PPM,
} from '../src/verifier.js';

function edition(values: number[], ppm: number[]): Pick<Edition, 'slots'> {
  return {
    slots: values.map((cents, slotIndex) => ({
      slotIndex,
      probabilityPpm: ppm[slotIndex]!,
      requiredBuyBackValueCents: BigInt(cents),
      requiredMarketValueCents: BigInt(cents),
    })),
  };
}

const WORKED = edition([500, 1200, 3000, 8000], [319_199, 470_000, 110_000, 100_801]);

describe('upgrade chance', () => {
  it('is the floor of 1 000 000 × current / next', () => {
    assert.equal(upgradeChancePpm(1200n, 3000n), 400_000);
    assert.equal(upgradeChancePpm(500n, 1200n), 416_666);
    assert.equal(upgradeChancePpm(3000n, 8000n), 375_000);
    assert.equal(upgradeChancePpm(800n, 8000n), 100_000);
    assert.equal(upgradeChancePpm(799n, 8000n), 99_875);
  });

  it('refuses a step that does not go up', () => {
    assert.throws(() => upgradeChancePpm(1200n, 1200n), /0 < current < next/);
    assert.throws(() => upgradeChancePpm(0n, 1200n), /0 < current < next/);
  });

  it('pins the engine constants', () => {
    assert.equal(UPGRADE_MIN_CHANCE_PPM, 100_000);
    assert.equal(UPGRADE_MAX_STEPS, 3);
    assert.equal(UPGRADE_ENGINE_VERSION, 1);
    assert.equal(UPGRADE_STEP_RTP_BPS, 10_000);
  });
});

describe('the chance a player reads (stepChanceText, contract §6)', () => {
  // Literal pins, never computed by another formatter: the check must not share code with the page.
  it('is the floor to 0.01 %, with two decimals and a percent sign', () => {
    assert.equal(stepChanceText(333_333), '33.33%');
    assert.equal(stepChanceText(416_666), '41.66%');
    assert.equal(stepChanceText(400_000), '40.00%');
    assert.equal(stepChanceText(100_000), '10.00%');
    assert.equal(stepChanceText(999_999), '99.99%');
    assert.equal(stepChanceText(1_000_000), '100.00%');
    assert.equal(stepChanceText(100), '0.01%');
  });

  it('writes "< 0.01%" from 1 to 99 ppm, never "0.00%"', () => {
    assert.equal(stepChanceText(1), '< 0.01%');
    assert.equal(stepChanceText(99), '< 0.01%');
  });

  it('refuses 0 and anything that is not a chance', () => {
    for (const bad of [0, -1, 1_000_001, 1.5, Number.NaN]) {
      assert.throws(() => stepChanceText(bad), /an integer in \[1, 1000000\] ppm/);
    }
  });
});

describe('upgrade target', () => {
  it('climbs the worked box one value at a time and stops at the top', () => {
    assert.deepEqual(upgradeTarget(WORKED, 0), { targetSlotIndex: 1, chancePpm: 416_666 });
    assert.deepEqual(upgradeTarget(WORKED, 1), { targetSlotIndex: 2, chancePpm: 400_000 });
    assert.deepEqual(upgradeTarget(WORKED, 2), { targetSlotIndex: 3, chancePpm: 375_000 });
    assert.equal(upgradeTarget(WORKED, 3), null);
  });

  it('offers no step from a held value of 0, as platform answers (its chance is 0, under the minimum)', () => {
    assert.equal(upgradeTarget(edition([0, 1200], [500_000, 500_000]), 0), null);
  });

  it('follows value order, never slot order', () => {
    const reordered = edition([3000, 500, 8000, 1200], [110_000, 319_199, 100_801, 470_000]);
    assert.deepEqual(upgradeTarget(reordered, 1), { targetSlotIndex: 3, chancePpm: 416_666 });
    assert.deepEqual(upgradeTarget(reordered, 3), { targetSlotIndex: 0, chancePpm: 400_000 });
  });

  it('breaks a tie on the next value by the lowest slot index', () => {
    const tied = edition([1200, 3000, 3000, 500], [400_000, 100_000, 100_000, 400_000]);
    assert.deepEqual(upgradeTarget(tied, 0), { targetSlotIndex: 1, chancePpm: 400_000 });
    const tiedReversed = edition([1200, 500, 3000, 3000], [400_000, 400_000, 100_000, 100_000]);
    assert.deepEqual(upgradeTarget(tiedReversed, 0), { targetSlotIndex: 2, chancePpm: 400_000 });
  });

  it('offers at exactly 10 % and not below, even when a higher value would pass', () => {
    assert.deepEqual(upgradeTarget(edition([800, 8000], [500_000, 500_000]), 0), {
      targetSlotIndex: 1,
      chancePpm: 100_000,
    });
    assert.equal(upgradeTarget(edition([799, 8000], [500_000, 500_000]), 0), null);
  });

  it('refuses a slot that is not in the edition', () => {
    assert.throws(() => upgradeTarget(WORKED, 4), /slot 4 is not in the edition/);
  });
});

describe('the version table (KAN-1567)', () => {
  it('knows versions 1, 2, 3, 4 and 5, each with its own rule, and nothing else', () => {
    assert.deepEqual(UPGRADE_RULES, [
      { engineVersion: 1, minChancePpm: 100_000, offerMinChancePpm: 100_000, jumps: false, maxSteps: 3, stepRtpBps: 10_000, stepRtpCapBps: null, stepRtpFloorBps: null, roundsUp: false, boosts: false, stakesAtMarket: false },
      { engineVersion: 2, minChancePpm: 10_000, offerMinChancePpm: 100_000, jumps: true, maxSteps: 3, stepRtpBps: 10_000, stepRtpCapBps: null, stepRtpFloorBps: null, roundsUp: false, boosts: false, stakesAtMarket: false },
      // Version 3 (ADR-KAN-1154 amendment 8 §8.2): no fixed return, the box's own rate between 9300 and 9990,
      // rounded up; 0.1 % for a named target and the single offer; no limit on steps.
      { engineVersion: 3, minChancePpm: 1_000, offerMinChancePpm: 1_000, jumps: true, maxSteps: null, stepRtpBps: null, stepRtpCapBps: 9_990, stepRtpFloorBps: 9_300, roundsUp: true, boosts: false, stakesAtMarket: false },
      // Version 4 (ADR-KAN-1154 amendments 9 and 10): version 3's rule, plus an amount a step may record, from
      // 1 cent, with no fixed limit: the value staked plus the amount stays under the target's value.
      { engineVersion: 4, minChancePpm: 1_000, offerMinChancePpm: 1_000, jumps: true, maxSteps: null, stepRtpBps: null, stepRtpCapBps: 9_990, stepRtpFloorBps: 9_300, roundsUp: true, boosts: true, stakesAtMarket: false },
      // Version 5 (ADR-KAN-1154 amendment 11): version 4's rule, with the staked slot counted at its market
      // value under the house rule.
      { engineVersion: 5, minChancePpm: 1_000, offerMinChancePpm: 1_000, jumps: true, maxSteps: null, stepRtpBps: null, stepRtpCapBps: 9_990, stepRtpFloorBps: 9_300, roundsUp: true, boosts: true, stakesAtMarket: true },
    ]);
    assert.equal(UPGRADE_JUMP_MIN_CHANCE_PPM, 10_000);
    assert.equal(upgradeRule(1)?.minChancePpm, UPGRADE_MIN_CHANCE_PPM);
    assert.equal(upgradeRule(6), undefined);
    assert.equal(upgradeRule(0), undefined);
  });

  it('cannot be changed by a caller', () => {
    assert.ok(Object.isFrozen(UPGRADE_RULES));
    assert.ok(UPGRADE_RULES.every((rule) => Object.isFrozen(rule)));
  });
});

describe('upgrade targets', () => {
  it('lists every higher value on version 2, in value order, and only the offer on version 1', () => {
    assert.deepEqual(upgradeTargets(WORKED, 0, 2), [
      { targetSlotIndex: 1, chancePpm: 416_666 },
      { targetSlotIndex: 2, chancePpm: 166_666 },
      { targetSlotIndex: 3, chancePpm: 62_500 },
    ]);
    assert.deepEqual(upgradeTargets(WORKED, 0, 1), [{ targetSlotIndex: 1, chancePpm: 416_666 }]);
    assert.deepEqual(upgradeTargets(WORKED, 3, 2), []);
    assert.deepEqual(upgradeTargets(WORKED, 3, 1), []);
  });

  it('lists a target at exactly 1 % and stops at the first one under it on version 2', () => {
    // 1 -> 100 EUR is 10 000 ppm; 1 -> 100.01 EUR is 9 999 ppm, and 1 -> 200 EUR is past it.
    const edges = edition([100, 10_001, 10_000, 20_000], [250_000, 250_000, 250_000, 250_000]);
    assert.deepEqual(upgradeTargets(edges, 0, 2), [{ targetSlotIndex: 2, chancePpm: 10_000 }]);
    assert.deepEqual(upgradeTargets(edges, 0, 1), []);
  });

  it('lists each slot of a tied value, the lower index first, and never a value equal to the held one', () => {
    const tied = edition([1200, 500, 1200, 3000], [250_000, 250_000, 250_000, 250_000]);
    assert.deepEqual(upgradeTargets(tied, 1, 2), [
      { targetSlotIndex: 0, chancePpm: 416_666 },
      { targetSlotIndex: 2, chancePpm: 416_666 },
      { targetSlotIndex: 3, chancePpm: 166_666 },
    ]);
    assert.deepEqual(upgradeTargets(tied, 0, 2), [{ targetSlotIndex: 3, chancePpm: 400_000 }]);
  });

  it('lists nothing from a held value of 0', () => {
    assert.deepEqual(upgradeTargets(edition([0, 1200], [500_000, 500_000]), 0, 2), []);
  });

  it('refuses a version it does not check, and a slot that is not in the edition', () => {
    assert.throws(() => upgradeTargets(WORKED, 0, 6), /version 6 of the upgrade engine is not one this library checks/);
    assert.throws(() => upgradeTargets(WORKED, 4, 2), /slot 4 is not in the edition/);
    assert.throws(() => upgradeTargets(WORKED, 4, 1), /slot 4 is not in the edition/);
  });
});

describe('step outcome', () => {
  it('is won exactly below the chance', () => {
    assert.equal(stepOutcome(399_999, 400_000), 'won');
    assert.equal(stepOutcome(400_000, 400_000), 'lost');
    assert.equal(stepOutcome(0, 400_000), 'won');
    assert.equal(stepOutcome(999_999, 400_000), 'lost');
  });

  it('draws over a two-entry table that sums to 1 000 000', () => {
    assert.deepEqual(stepTable(400_000), [
      { slotIndex: 0, probabilityPpm: 400_000 },
      { slotIndex: 1, probabilityPpm: 600_000 },
    ]);
    assert.throws(() => stepTable(0), /step chance/);
    assert.throws(() => stepTable(1_000_000), /step chance/);
  });
});
