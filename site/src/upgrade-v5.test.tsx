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
import { UPGRADE_EDITION, upgradeAnswers, WON_STEP } from "./test/upgradeExample"
import { percentDown, UPGRADE_V4_WORDS, UPGRADE_V5_WORDS, upgradeWords } from "./words"

afterEach(() => {
  cleanup()
  window.location.hash = ""
})

const verdictWord = () => document.querySelector("[data-status] p")?.textContent ?? null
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

const V = 261902
const STEP_ID = "20600000-0000-4000-8000-00000000057e"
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

describe("a version 5 step on the page (KAN-2060)", () => {
  it("passes Ana's step with 21.28 recorded, and names the market value first in the row of the item given up (AC5)", async () => {
    // ADR-KAN-1154 §11.3: 40.40 at market for 200.00 at 94.00 %, 21.28 recorded: 289 896 ppm.
    await openStep(BOX_C, v5Step(0, 1, 289896, { boostCents: "2128" }), "PASS")
    expect(gaveUp()).toBe("slot 0, counted at market value 4040 cents (buy-back value 4000 cents)")
    expect(document.querySelector("[data-gave-up]")?.previousElementSibling?.textContent).toBe("You gave up")
    expect(card(2)).toContain(UPGRADE_V5_WORDS.rule)
    expect(card(2)).toContain(UPGRADE_V4_WORDS.casinoLimits)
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
