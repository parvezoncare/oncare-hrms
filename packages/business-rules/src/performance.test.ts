import { describe, expect, it } from "vitest";
import { isRating, ratingLabel, totalWeight, weightedRating } from "./performance";

describe("weightedRating", () => {
  it("counts each goal by its weight", () => {
    expect(weightedRating([{ weight: 50, rating: 5 }, { weight: 30, rating: 3 }, { weight: 20, rating: 4 }])).toBe(4.2);
  });
  it("is null with no goals or a goal not yet rated", () => {
    expect(weightedRating([])).toBeNull();
    expect(weightedRating([{ weight: 60, rating: 4 }, { weight: 40, rating: null }])).toBeNull();
  });
  it("rounds to two decimals", () => {
    expect(weightedRating([{ weight: 33, rating: 4 }, { weight: 33, rating: 3 }, { weight: 34, rating: 5 }])).toBe(4.01);
  });
});

describe("helpers", () => {
  it("adds weights, validates ratings and names them", () => {
    expect(totalWeight([{ weight: 40 }, { weight: 60 }])).toBe(100);
    expect([0, 1, 5, 6, 2.5].map(isRating)).toEqual([false, true, true, false, false]);
    expect(ratingLabel(4.2)).toBe("Exceeds expectations");
    expect(ratingLabel(null)).toBeNull();
    expect(ratingLabel(9)).toBe("Outstanding");
  });
});