/**
 * Version 5 of the upgrade on the page (KAN-2060 plan v1, AC5): the item given up counts at its market value in
 * the chance, and the step proof's "You gave up" row names that value first, with the buy-back value beside it.
 *
 * The boxes are the fixture's own version 5 families (fixtures/golden-vectors-v1.json, `upgradeMarketStep`), so no
 * slot is copied by hand. The seed pair is the example's: nonce 3 draws 261 902.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it } from "vitest"
import { editionFingerprint, parseEdition } from "@verifier"
import { App } from "./App"
import { fakeServer } from "./test/fakeServer"
import { UPGRADE_EDITION, UPGRADED_OPEN, upgradeAnswers, WON_STEP } from "./test/upgradeExample"
import { percentDown, UPGRADE_V4_WORDS, UPGRADE_V5_WORDS, UPGRADE_WORDS_BY_VERSION, upgradeWords } from "./words"

afterEach(() => {
  cleanup()
  window.location.hash = ""
})

const verdictWord = () => document.querySelector("[data-status] p")?.textContent ?? null
const verdictLine = () => document.querySelectorAll("[data-status] p")[1]?.textContent ?? null
const card = (step: number) => document.querySelector(`[data-step='${step}']`)?.textContent ?? ""
const checkText = (name: string) => document.querySelector(`[data-check='${name}']`)?.textContent ?? ""
const gaveUp = () => document.querySelector("[data-gave-up]")?.textContent ?? ""

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, "../../fixtures/golden-vectors-v1.json"), "utf8"))

interface MarketSlot {
  slotIndex: number
  probabilityPpm: number
  buyBackValueCents: number
  marketValueCents: number
}

/** A version 5 fixture family as the edition answer the page reads, with each slot's own market value. */
function marketEdition(id: string, editionId: string, engineVersion = 5) {
  const family = FIXTURE.upgradeMarketStep.families.find((f: { id: string }) => f.id === id)
  if (!family) throw new Error(`no family upgradeMarketStep/${id}`)
  return {
    ...UPGRADE_EDITION,
    editionId,
    engineVersion,
    priceCents: String(family.priceCents),
    slots: family.slots.map((s: MarketSlot) => ({
      slotIndex: s.slotIndex,
      probabilityPpm: s.probabilityPpm,
      requiredBuyBackValueCents: String(s.buyBackValueCents),
      requiredMarketValueCents: String(s.marketValueCents),
    })),
  }
}

type EditionAnswer = ReturnType<typeof marketEdition>

/** Box C at market, R 9 400: 40.00 (40.40 at market) / 200.00 / 1,000.00 EUR. */
const BOX_C = marketEdition("market-box-c-9400", "20600000-0000-4000-8000-0000000000c5")
/** Slot 0 is 92.00 in buy-back and 100.00 at market: 9 400 × 10 000 is more than 9 990 × 9 200. */
const BOX_92 = marketEdition("market-92-percent-9400", "20600000-0000-4000-8000-000000000092")
/** R 9 431: slot 0 is 40.00 in buy-back and 42.00 at market; slot 1 is 41.00 in buy-back, so it takes no amount. */
const BOX_UNDER = marketEdition("market-target-under-market-9431", "20600000-0000-4000-8000-000000009431")

const V = 261902
const STEP_ID = "20600000-0000-4000-8000-00000000057e"
const WIN_ID = "20600000-0000-4000-8000-0000000000f1"
const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body) })

function v5Step(staked: number, target: number, chancePpm: number, extra: Record<string, unknown> = {}) {
  return {
    ...WON_STEP,
    stepId: STEP_ID,
    engineVersion: 5,
    nonce: 3,
    stakedSlotIndex: staked,
    targetSlotIndex: target,
    chancePpm,
    chanceCompact: percentDown(chancePpm),
    drawnPpmValue: V,
    outcome: V < chancePpm ? "won" : "lost",
    stepNo: 1,
    ...extra,
  }
}

async function openStep(edition: EditionAnswer, step: Record<string, unknown>, verdict: string) {
  const fp = await editionFingerprint(parseEdition(edition))
  const answers = upgradeAnswers()
  answers.set(`/verify/upgrade-steps/${STEP_ID}`, ok({ ...step, editionId: edition.editionId, editionFingerprint: fp }))
  answers.set(`/verify/editions/${edition.editionId}`, ok({ ...edition, editionFingerprint: fp }))
  window.location.hash = `#step=${STEP_ID}`
  const user = userEvent.setup()
  render(<App fetchFn={fakeServer(answers).fetchFn} />)
  await user.click(screen.getByRole("button", { name: "Look up" }))
  await waitFor(() => expect(verdictWord()).toBe(verdict))
}

/** The win a version 5 step made, as the open answer carries it: its draw, its chance, and the amount as given. */
function v5Win(staked: number, target: number, chancePpm: number, extra: Record<string, unknown> = {}) {
  return {
    ...UPGRADED_OPEN,
    winId: WIN_ID,
    upgradeStepId: STEP_ID,
    nonce: 3,
    drawnPpmValue: V,
    drawnSlotIndex: target,
    stakedSlotIndex: staked,
    stepChancePpm: chancePpm,
    stepChanceCompact: percentDown(chancePpm),
    stepOutcome: "won",
    ...extra,
  }
}

async function openWin(edition: EditionAnswer, open: Record<string, unknown>, verdict: string) {
  const fp = await editionFingerprint(parseEdition(edition))
  const answers = upgradeAnswers()
  answers.set(`/verify/opens/${WIN_ID}`, ok({ ...open, editionId: edition.editionId, editionFingerprint: fp }))
  answers.set(`/verify/editions/${edition.editionId}`, ok({ ...edition, editionFingerprint: fp }))
  window.location.hash = `#open=${WIN_ID}`
  const user = userEvent.setup()
  render(<App fetchFn={fakeServer(answers).fetchFn} />)
  await user.click(screen.getByRole("button", { name: "Look up" }))
  await waitFor(() => expect(verdictWord()).toBe(verdict))
}

/** The version 5 sentence of an amount that reaches the target: it names the market value, the bound on version 5. */
const REACHES_UPGRADE =
  "The market value of the item you gave up plus the amount recorded with this upgrade, 0.01, is worth as much as the item you chose, or more. The upgrade rules do not allow this, so there is no chance to compute."
const REACHES_WIN =
  "The market value of the item you gave up plus the amount recorded with this win, 0.01, is worth as much as the item you chose, or more. The upgrade rules do not allow this, so there is no chance to compute."

describe("a refused amount in version 5's words (KAN-2060)", () => {
  it("names the market value when the amount reaches the target, and keeps version 4's other two lines", () => {
    // Written out, not taken from the table: one character changed in the table fails here.
    const fail = upgradeWords(5).amountFail
    expect(fail({ limit: "reachesTarget", cents: 1 }, "upgrade")).toBe(REACHES_UPGRADE)
    expect(fail({ limit: "reachesTarget", cents: 1 }, "win")).toBe(REACHES_WIN)
    for (const subject of ["upgrade", "win"] as const) {
      expect(fail({ limit: "lastCent", cents: 10 }, subject)).toBe(UPGRADE_V4_WORDS.amountFail({ limit: "lastCent", cents: 10 }, subject))
      expect(fail({ limit: "version", cents: 2128, version: "3" }, subject)).toBe(
        UPGRADE_V4_WORDS.amountFail({ limit: "version", cents: 2128, version: "3" }, subject),
      )
    }
  })

  it("leaves versions 1 to 4 with version 4's lines, unchanged", () => {
    for (const version of [1, 2, 3, 4]) expect(UPGRADE_WORDS_BY_VERSION[version].amountFail, `version ${version}`).toBe(UPGRADE_V4_WORDS.amountFail)
    expect(UPGRADE_WORDS_BY_VERSION[5].amountFail).not.toBe(UPGRADE_V4_WORDS.amountFail)
  })

  it("fails one cent on a target worth less than the market value given up, on the step page", async () => {
    // Kills upgrade-v5-amount-fail-from-v4.patch: 40.00 in buy-back plus 0.01 does not reach 41.00; 42.00 at market does.
    await openStep(BOX_UNDER, v5Step(0, 1, 966333, { boostCents: "1" }), "FAIL")
    expect(gaveUp()).toBe("slot 0, counted at market value 4200 cents (buy-back value 4000 cents)")
    expect(verdictLine()).toBe(`Step 2 does not match: ${REACHES_UPGRADE}`)
    expect(checkText("boostAmount")).toBe(`The amount recorded: does not match. ${REACHES_UPGRADE}`)
  })

  it("fails one cent on that target recorded with an upgraded win, on the open page", async () => {
    await openWin(BOX_UNDER, v5Win(0, 1, 966333, { stepBoostCents: "1" }), "FAIL")
    expect(verdictLine()).toBe(`Step 4 does not match: ${REACHES_WIN}`)
    expect(checkText("drawnSlotIndex")).toBe(`The slot: does not match. ${REACHES_WIN}`)
  })
})

describe("an upgraded win of version 5 on the open page (KAN-2060)", () => {
  it("verifies Ana's win with 21.28 recorded, with version 5's card 4 source line and the chance with the amount", async () => {
    // ADR-KAN-1154 §11.3: 40.40 at market for 200.00 at 94.00 %, 21.28 recorded: 289 896 ppm. A card 4 that went
    // back to version 4's source line would not name the market values, which fix this chance.
    await openWin(BOX_C, v5Win(0, 1, 289896, { stepBoostCents: "2128" }), "PASS")
    expect(card(4)).toContain(UPGRADE_V5_WORDS.winStep4Source.replaceAll("`", ""))
    expect(card(4)).not.toContain(UPGRADE_V4_WORDS.winStep4Source.replaceAll("`", ""))
    expect(document.querySelector("[data-amount-chance]")?.textContent).toBe(UPGRADE_V4_WORDS.winChance(2128, 289896))
    // Under the PASS: the win's amount is taken as recorded, never compared with the upgrade's.
    expect(document.querySelector("[data-upgrade-win]")?.textContent ?? "").toContain(UPGRADE_V4_WORDS.winPassCaveat)
  })
})

describe("version 5 says the item chosen is worth more in buy-back value (KAN-2060)", () => {
  // A target is listed by its buy-back value and may be worth less than the market value given up: on box 9431,
  // 41.00 against 42.00. Written out, not taken from the table.
  it("in its target lines, card 2's first paragraph, its rule and its checks paragraph", () => {
    const checks = upgradeWords(5).checks(9431, undefined)
    expect(checks.ok.upgradeTarget).toBe(
      "The item you chose is worth more in buy-back value than the item you gave up, at a chance of 0.10% or more with no amount, and the house rule allows the item you gave up.",
    )
    expect(checks.fail.upgradeTarget).toBe(
      "The item you chose is not one this upgrade allows: it must be worth more in buy-back value than the item you gave up, at a chance of 0.10% or more with no amount, and the house rule must allow the item you gave up. An amount recorded with the upgrade does not change this.",
    )
    const text = upgradeWords(5).step2(9431, undefined).text
    expect(text[0]).toBe(
      "An upgrade gives up the item you hold for a chance at an item worth more in buy-back value in the same box: the item you chose, not only the next one up.",
    )
    expect(UPGRADE_V5_WORDS.rule).toContain(
      "On this version the chance counts the item you give up at its market value, and the item you could win at its buy-back value; the items you may choose are those worth more in buy-back value than the item you give up. ",
    )
    expect(UPGRADE_V5_WORDS.checksParagraph).toContain(
      "that the item offered is one in the same box worth more in buy-back value than the item given up, and that the house rule allows the item given up.",
    )
    for (const line of [...text, checks.ok.upgradeTarget, checks.fail.upgradeTarget]) expect(line).not.toMatch(/a more valuable|worth more than the item/)
  })

  it("names the market values in card 2's source line, and version 4 keeps its own", () => {
    for (const amount of [undefined, 2128]) {
      expect(upgradeWords(5).step2(9431, amount).source).toBe(
        "Read from the box record: `edition` (its chances, buy-back values and market values); from the step record: `step.engineType`, `step.editionFingerprint`, `step.stakedSlotIndex`, `step.targetSlotIndex`, `step.boostCents` (the amount recorded, absent when there is none), `step.chancePpm`, `step.chanceCompact` and `step.stepNo`.",
      )
      expect(upgradeWords(4).step2(9400, amount).source).toBe(UPGRADE_V4_WORDS.step2Source)
    }
  })

  it("leaves versions 3 and 4 as they were", () => {
    const first = "An upgrade gives up the item you hold for a chance at a more valuable item in the same box: the item you chose, not only the next one up."
    expect(upgradeWords(3).step2(9400, undefined).text[0]).toBe(first)
    expect(upgradeWords(4).step2(9400, 2128).text[0]).toBe(first)
    expect(upgradeWords(4).checks(9400, undefined).ok.upgradeTarget).toBe(
      "The item you chose is worth more than the item you gave up, at a chance of 0.10% or more with no amount.",
    )
  })
})

describe("a version 5 step on the page (KAN-2060)", () => {
  it("passes Ana's step with 21.28 recorded, and names the market value first in the row of the item given up (AC5)", async () => {
    // ADR-KAN-1154 §11.3: 40.40 at market for 200.00 at 94.00 %, 21.28 recorded: 289 896 ppm.
    await openStep(BOX_C, v5Step(0, 1, 289896, { boostCents: "2128" }), "PASS")
    expect(gaveUp()).toBe("slot 0, counted at market value 4040 cents (buy-back value 4000 cents)")
    expect(document.querySelector("[data-gave-up]")?.previousElementSibling?.textContent).toBe("You gave up")
    expect(card(2)).toContain(UPGRADE_V5_WORDS.firstParagraph)
    expect(card(2)).not.toContain(upgradeWords(3).step2(9400, undefined).text[0])
    expect(card(2)).toContain(UPGRADE_V5_WORDS.rule)
    expect(card(2)).toContain(UPGRADE_V4_WORDS.casinoLimits)
    expect(card(2)).toContain(UPGRADE_V5_WORDS.step2Source.replaceAll("`", ""))
    expect(card(2)).not.toContain(UPGRADE_V4_WORDS.step2Source.replaceAll("`", ""))
    expect(card(2)).not.toContain(UPGRADE_V4_WORDS.rule)
    expect(checkText("engineVersion")).toContain("version 5 of the upgrade rules")
  })

  it("passes the step with no amount at the market value's chance, 189 880, never version 4's 188 000", async () => {
    await openStep(BOX_C, v5Step(0, 1, 189880), "PASS")
    expect(gaveUp()).toBe("slot 0, counted at market value 4040 cents (buy-back value 4000 cents)")
  })

  it("fails the same step recorded at version 4's chance", async () => {
    await openStep(BOX_C, v5Step(0, 1, 188000), "FAIL")
  })

  it("keeps the version 4 row on a version 4 box, where the chance counts the buy-back value", async () => {
    // The same slots on version 4: the market value plays no part, so the row does not name it.
    const v4 = marketEdition("market-box-c-9400", "20600000-0000-4000-8000-0000000000c4", 4)
    await openStep(v4, v5Step(0, 1, 188000, { engineVersion: 4 }), "PASS")
    expect(gaveUp()).toBe("slot 0, buy-back value 4000 cents")
  })

  it("fails a step from an item the house rule does not allow, in version 5's words", async () => {
    // Slot 0 of BOX_92 has no target on version 5; on version 4 its step to slot 1 would be allowed.
    await openStep(BOX_92, v5Step(0, 1, 500000), "FAIL")
    expect(checkText("upgradeTarget")).toContain(upgradeWords(5).checks(9400, undefined).fail.upgradeTarget as string)
    expect(checkText("upgradeTarget")).toContain("the house rule must allow the item you gave up")
  })
})
