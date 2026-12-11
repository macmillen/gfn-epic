import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractDetectedFreeGames,
  isMysteryOffer,
  isRevealedVaultedOffer,
  mergeDetectedGames,
} from "./fetch-new-epic-games.js";

const makeFreePromo = (startDate, endDate, upcoming = false) => ({
  promotionalOffers: upcoming
    ? []
    : [
        {
          promotionalOffers: [
            {
              startDate,
              endDate,
              discountSetting: {
                discountType: "PERCENTAGE",
                discountPercentage: 0,
              },
            },
          ],
        },
      ],
  upcomingPromotionalOffers: upcoming
    ? [
        {
          promotionalOffers: [
            {
              startDate,
              endDate,
              discountSetting: {
                discountType: "PERCENTAGE",
                discountPercentage: 0,
              },
            },
          ],
        },
      ]
    : [],
});

const unrevealedMysteryElement = {
  title: "Mystery Game 2 - Holiday Sale 2026",
  description: "Mystery Game 2 - Holiday Sale 2026",
  offerType: "OTHERS",
  isCodeRedemptionOnly: true,
  productSlug: "[]",
  urlSlug: "holidaysale-mysterygame2-2026",
  seller: { name: "Epic Dev Test Account" },
  categories: [
    { path: "freegames/vaulted" },
    { path: "freegames" },
    { path: "games" },
    { path: "applications" },
  ],
  price: { totalPrice: { originalPrice: 0, discountPrice: 0 } },
  promotions: makeFreePromo(
    "2026-12-17T16:00:00.000Z",
    "2026-12-18T16:00:00.000Z",
    true
  ),
};

const revealedVaultedElement = {
  title: "Skull and Bones Deluxe Edition",
  description: "Skull and Bones Deluxe Edition",
  offerType: "OTHERS",
  isCodeRedemptionOnly: true,
  productSlug: "skull-and-bones--deluxe-edition",
  urlSlug: "holidaysale-mysterygame1-2026",
  seller: { name: "Epic Dev Test Account" },
  categories: [
    { path: "freegames/vaulted" },
    { path: "freegames" },
    { path: "games" },
    { path: "applications" },
  ],
  price: { totalPrice: { originalPrice: 0, discountPrice: 0 } },
  promotions: makeFreePromo(
    "2026-12-10T16:00:00.000Z",
    "2026-12-17T16:00:00.000Z",
    false
  ),
};

describe("fetch-new-epic-games vaulted & mystery handling", () => {
  it("classifies unrevealed and revealed vaulted offers accurately", () => {
    assert.equal(isMysteryOffer(unrevealedMysteryElement), true);
    assert.equal(isRevealedVaultedOffer(unrevealedMysteryElement), false);

    assert.equal(isMysteryOffer(revealedVaultedElement), false);
    assert.equal(isRevealedVaultedOffer(revealedVaultedElement), true);
  });

  it("extracts unrevealed mystery placeholder and revealed vaulted game cleanly", () => {
    const detected = extractDetectedFreeGames([
      unrevealedMysteryElement,
      revealedVaultedElement,
    ]);

    assert.deepEqual(detected, [
      {
        title: "Mystery Game",
        fromDate: "2026-12-17T16:00:00.000Z",
        untilDate: "2026-12-18T16:00:00.000Z",
        mysteryGame: true,
        slug: "holidaysale-mysterygame2-2026",
      },
      {
        title: "Skull and Bones Deluxe Edition",
        fromDate: "2026-12-10T16:00:00.000Z",
        untilDate: "2026-12-17T16:00:00.000Z",
        slug: "skull-and-bones--deluxe-edition",
        mysterySlug: "holidaysale-mysterygame1-2026",
      },
    ]);
  });

  it("replaces revealed mystery placeholder while preserving upcoming mystery placeholder", () => {
    const existingDataObjects = [
      {
        title: "Mystery Game",
        fromDate: "2026-12-17T16:00:00.000Z",
        untilDate: "2026-12-18T16:00:00.000Z",
        mysteryGame: true,
        slug: "holidaysale-mysterygame2-2026",
      },
      {
        title: "Mystery Game",
        fromDate: "2026-12-10T16:00:00.000Z",
        untilDate: "2026-12-17T16:00:00.000Z",
        mysteryGame: true,
        slug: "holidaysale-mysterygame1-2026",
      },
    ];

    const detected = extractDetectedFreeGames([
      unrevealedMysteryElement,
      revealedVaultedElement,
    ]);

    const { newFreeGamesToBeAdded, removedMysteryCount, updatedDataObjects } =
      mergeDetectedGames(existingDataObjects, detected);

    assert.equal(removedMysteryCount, 1);
    assert.deepEqual(newFreeGamesToBeAdded, [
      {
        title: "Skull and Bones Deluxe Edition",
        fromDate: "2026-12-10T16:00:00.000Z",
        untilDate: "2026-12-17T16:00:00.000Z",
        slug: "skull-and-bones--deluxe-edition",
      },
    ]);
    assert.deepEqual(updatedDataObjects, [
      {
        title: "Mystery Game",
        fromDate: "2026-12-17T16:00:00.000Z",
        untilDate: "2026-12-18T16:00:00.000Z",
        mysteryGame: true,
        slug: "holidaysale-mysterygame2-2026",
      },
      {
        title: "Skull and Bones Deluxe Edition",
        fromDate: "2026-12-10T16:00:00.000Z",
        untilDate: "2026-12-17T16:00:00.000Z",
        slug: "skull-and-bones--deluxe-edition",
      },
    ]);

    // Idempotent on second run
    const secondRun = mergeDetectedGames(updatedDataObjects, detected);
    assert.equal(secondRun.newFreeGamesToBeAdded.length, 0);
    assert.equal(secondRun.removedMysteryCount, 0);
  });

  it("replaces mystery placeholder by mysterySlug even if startDate shifts", () => {
    const existingDataObjects = [
      {
        title: "Mystery Game",
        fromDate: "2026-12-10T16:00:00.000Z",
        untilDate: "2026-12-17T16:00:00.000Z",
        mysteryGame: true,
        slug: "holidaysale-mysterygame1-2026",
      },
      {
        title: "Mystery Game",
        fromDate: "2026-12-17T16:00:00.000Z",
        untilDate: "2026-12-18T16:00:00.000Z",
        mysteryGame: true,
        slug: "holidaysale-mysterygame2-2026",
      },
    ];

    const shiftedReveal = {
      ...revealedVaultedElement,
      promotions: makeFreePromo(
        "2026-12-10T16:05:00.000Z",
        "2026-12-17T16:00:00.000Z",
        false
      ),
    };

    const detected = extractDetectedFreeGames([shiftedReveal]);
    const { removedMysteryCount, updatedDataObjects } = mergeDetectedGames(
      existingDataObjects,
      detected
    );

    assert.equal(removedMysteryCount, 1);
    assert.equal(updatedDataObjects.length, 2);
    assert.equal(updatedDataObjects[0].slug, "holidaysale-mysterygame2-2026");
    assert.equal(updatedDataObjects[1].title, "Skull and Bones Deluxe Edition");
  });

  it("continues accepting standard free games and rejecting non-vaulted F2P/addons/code-redemption offers", () => {
    const standardFreeGame = {
      title: "Strange Antiquities",
      description: "Explore occult artifacts in Undermere.",
      offerType: "BASE_GAME",
      isCodeRedemptionOnly: false,
      productSlug: "strange-antiquities",
      urlSlug: "strange-antiquities",
      seller: { name: "Iceberg Interactive" },
      categories: [{ path: "freegames" }, { path: "games" }],
      price: { totalPrice: { originalPrice: 1999, discountPrice: 0 } },
      promotions: makeFreePromo(
        "2026-12-03T16:00:00.000Z",
        "2026-12-10T16:00:00.000Z",
        false
      ),
    };

    const f2pOffer = {
      ...standardFreeGame,
      title: "Free To Play Pack",
      price: { totalPrice: { originalPrice: 0, discountPrice: 0 } },
    };

    const addonOffer = {
      ...standardFreeGame,
      title: "Some DLC",
      offerType: "ADD_ON",
      categories: [{ path: "freegames" }, { path: "addons" }],
    };

    const codeOnlyNonVaulted = {
      ...standardFreeGame,
      title: "Code Only Promo",
      isCodeRedemptionOnly: true,
    };

    const detected = extractDetectedFreeGames([
      standardFreeGame,
      f2pOffer,
      addonOffer,
      codeOnlyNonVaulted,
    ]);

    assert.deepEqual(detected, [
      {
        title: "Strange Antiquities",
        fromDate: "2026-12-03T16:00:00.000Z",
        untilDate: "2026-12-10T16:00:00.000Z",
        description: "Explore occult artifacts in Undermere.",
        seller: "Iceberg Interactive",
        slug: "strange-antiquities",
      },
    ]);
  });
});
