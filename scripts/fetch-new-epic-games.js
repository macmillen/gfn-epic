import { printSuccess, readJson, writeJson } from "./utils.js";

const ALLOWED_OFFER_TYPES = new Set(["BASE_GAME", "EDITION", "BUNDLE"]);

export const evaluateEpicOffer = (el) => {
  const originalPrice = el.price?.totalPrice?.originalPrice;
  if (typeof originalPrice !== "number" || originalPrice <= 0) {
    return {
      isValid: false,
      reason: `Normally free-to-play or unpriced (originalPrice: ${originalPrice})`,
    };
  }

  if (!ALLOWED_OFFER_TYPES.has(el.offerType)) {
    return {
      isValid: false,
      reason: `Non-game offerType (${el.offerType ?? "unknown"})`,
    };
  }

  const categories = (el.categories || []).map((c) => c.path);
  if (categories.includes("addons")) {
    return {
      isValid: false,
      reason: `Add-on category (${categories.join(", ")})`,
    };
  }

  const hasGameCategory =
    categories.includes("games") || categories.includes("bundles/games");
  if (!hasGameCategory) {
    return {
      isValid: false,
      reason: `Missing game category (${categories.join(", ") || "none"})`,
    };
  }

  return { isValid: true };
};

export const isMysteryOffer = (el) => {
  const categories = (el.categories || []).map((c) => c.path);
  return (
    categories.includes("freegames/vaulted") ||
    /^mystery game\b/i.test(el.title || "")
  );
};

export const mergeDetectedGames = (dataObjects, detectedFreeGames) => {
  const newFreeGamesToBeAdded = [];

  for (const freeGame of detectedFreeGames) {
    const alreadyExists = dataObjects.some((v) => {
      if (freeGame.mysteryGame) {
        if (!v.mysteryGame || v.fromDate !== freeGame.fromDate) return false;
        if (freeGame.slug && v.slug) {
          return v.slug === freeGame.slug;
        }
        return true;
      }

      return (
        !v.mysteryGame &&
        v.title.toLowerCase() === freeGame.title.toLowerCase() &&
        v.fromDate === freeGame.fromDate
      );
    });

    if (!alreadyExists) {
      newFreeGamesToBeAdded.push(freeGame);
    }
  }

  if (newFreeGamesToBeAdded.length === 0) {
    return {
      newFreeGamesToBeAdded,
      removedMysteryCount: 0,
      updatedDataObjects: dataObjects,
    };
  }

  const revealedFromDates = new Set(
    newFreeGamesToBeAdded
      .filter((g) => !g.mysteryGame)
      .map((g) => g.fromDate)
  );

  const filteredExisting = dataObjects.filter(
    (v) => !(v.mysteryGame && revealedFromDates.has(v.fromDate))
  );
  const removedMysteryCount = dataObjects.length - filteredExisting.length;

  const updatedDataObjects = [...newFreeGamesToBeAdded, ...filteredExisting].sort(
    (a, b) => new Date(b.fromDate).getTime() - new Date(a.fromDate).getTime()
  );

  return { newFreeGamesToBeAdded, removedMysteryCount, updatedDataObjects };
};

export const fetchNewEpicGames = async () => {
  const response = await fetch(
    encodeURI(
      "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US"
    ),
    {
      method: "GET",
    }
  );

  const data = await response.json();

  const elements = data.data.Catalog.searchStore.elements;

  const isFreeOffer = (offer) =>
    offer?.discountSetting?.discountType === "PERCENTAGE" &&
    offer?.discountSetting?.discountPercentage === 0;

  const detectedFreeGames = [];

  for (const el of elements) {
    const isMystery = isMysteryOffer(el);
    if (!el.promotions || (el.isCodeRedemptionOnly && !isMystery)) continue;

    const currentOffers =
      el.promotions.promotionalOffers?.[0]?.promotionalOffers || [];
    const upcomingOffers =
      el.promotions.upcomingPromotionalOffers?.[0]?.promotionalOffers || [];

    const freeCurrent = currentOffers.find(isFreeOffer);
    const freeUpcoming = upcomingOffers.find(isFreeOffer);

    const offer = freeCurrent || freeUpcoming;
    if (offer) {
      if (isMystery) {
        detectedFreeGames.push({
          title: "Mystery Game",
          fromDate: offer.startDate,
          untilDate: offer.endDate,
          mysteryGame: true,
          ...(el.urlSlug ? { slug: el.urlSlug } : {}),
        });
        continue;
      }

      const evaluation = evaluateEpicOffer(el);
      if (!evaluation.isValid) {
        console.log(`Skipping "${el.title}": ${evaluation.reason}`);
        continue;
      }

      detectedFreeGames.push({
        title: el.title,
        fromDate: offer.startDate,
        untilDate: offer.endDate,
        ...(el.description ? { description: el.description } : {}),
        ...(el.seller?.name ? { seller: el.seller.name } : {}),
        ...(el.productSlug || el.urlSlug ? { slug: el.productSlug || el.urlSlug } : {}),
      });
    }
  }

  const dataObjects = readJson("../src/data/generated/data-objects.json");

  const { newFreeGamesToBeAdded, removedMysteryCount, updatedDataObjects } =
    mergeDetectedGames(dataObjects, detectedFreeGames);

  if (newFreeGamesToBeAdded.length === 0) {
    console.log("No new free games found.");
    return;
  }

  for (const freeGame of newFreeGamesToBeAdded) {
    console.log("New free game:", freeGame);
  }
  if (removedMysteryCount > 0) {
    console.log(`Replaced ${removedMysteryCount} mystery game placeholder(s).`);
  }

  writeJson("../src/data/generated/data-objects.json", updatedDataObjects);
  printSuccess(`added ${newFreeGamesToBeAdded.length} new free games`);
};
