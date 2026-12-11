import { printSuccess, readJson, writeJson } from "./utils.js";

const ALLOWED_OFFER_TYPES = new Set(["BASE_GAME", "EDITION", "BUNDLE"]);
const PLACEHOLDER_SELLERS = new Set(["epic dev test account"]);

const getCategoryPaths = (el) => (el.categories || []).map((c) => c.path);

export const getRealProductSlug = (el) => {
  const slug = (el.productSlug || "").trim();
  if (!slug || slug === "[]") return null;
  return slug;
};

export const isVaultedOffer = (el) =>
  getCategoryPaths(el).includes("freegames/vaulted");

export const isMysteryOffer = (el) => {
  const title = (el.title || "").trim();
  if (/^mystery game\b/i.test(title)) {
    return true;
  }

  if (isVaultedOffer(el)) {
    return !title || !getRealProductSlug(el);
  }

  return false;
};

export const isRevealedVaultedOffer = (el) =>
  isVaultedOffer(el) && !isMysteryOffer(el);

export const evaluateEpicOffer = (el, { isVaulted = false } = {}) => {
  if (!isVaulted) {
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
  }

  const categories = getCategoryPaths(el);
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

const isFreeOffer = (offer) =>
  offer?.discountSetting?.discountType === "PERCENTAGE" &&
  offer?.discountSetting?.discountPercentage === 0;

export const extractDetectedFreeGames = (elements) => {
  const detectedFreeGames = [];

  for (const el of elements) {
    const isMystery = isMysteryOffer(el);
    const isRevealedVaulted = isRevealedVaultedOffer(el);
    if (
      !el.promotions ||
      (el.isCodeRedemptionOnly && !isMystery && !isRevealedVaulted)
    ) {
      continue;
    }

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

      const evaluation = evaluateEpicOffer(el, {
        isVaulted: isRevealedVaulted,
      });
      if (!evaluation.isValid) {
        console.log(`Skipping "${el.title}": ${evaluation.reason}`);
        continue;
      }

      const title = (el.title || "").trim();
      const rawDescription = (el.description || "").trim();
      const description =
        rawDescription && rawDescription.toLowerCase() !== title.toLowerCase()
          ? rawDescription
          : undefined;

      const rawSeller = (el.seller?.name || "").trim();
      const seller =
        rawSeller && !PLACEHOLDER_SELLERS.has(rawSeller.toLowerCase())
          ? rawSeller
          : undefined;

      const slug = getRealProductSlug(el) || el.urlSlug || undefined;

      detectedFreeGames.push({
        title,
        fromDate: offer.startDate,
        untilDate: offer.endDate,
        ...(description ? { description } : {}),
        ...(seller ? { seller } : {}),
        ...(slug ? { slug } : {}),
        ...(isRevealedVaulted && el.urlSlug
          ? { mysterySlug: el.urlSlug }
          : {}),
      });
    }
  }

  return detectedFreeGames;
};

const stripTransientFields = ({ mysterySlug: _mysterySlug, ...game }) => game;

export const mergeDetectedGames = (dataObjects, detectedFreeGames) => {
  const newRawGamesToBeAdded = [];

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
      newRawGamesToBeAdded.push(freeGame);
    }
  }

  if (newRawGamesToBeAdded.length === 0) {
    return {
      newFreeGamesToBeAdded: [],
      removedMysteryCount: 0,
      updatedDataObjects: dataObjects,
    };
  }

  const revealedGames = newRawGamesToBeAdded.filter((g) => !g.mysteryGame);
  const revealedMysterySlugs = new Set(
    revealedGames.map((g) => g.mysterySlug).filter(Boolean)
  );
  const revealedFromDates = new Set(revealedGames.map((g) => g.fromDate));

  const filteredExisting = dataObjects.filter((v) => {
    if (!v.mysteryGame) return true;
    if (v.slug && revealedMysterySlugs.has(v.slug)) return false;
    return !revealedFromDates.has(v.fromDate);
  });
  const removedMysteryCount = dataObjects.length - filteredExisting.length;

  const newFreeGamesToBeAdded = newRawGamesToBeAdded.map(stripTransientFields);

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
  const detectedFreeGames = extractDetectedFreeGames(elements);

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
