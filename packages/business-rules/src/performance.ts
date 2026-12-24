/** Performance reviews: the rating scale and the one calculation that decides a final rating. */

export const RATING_LABELS: Record<number, string> = {
  1: "Needs improvement",
  2: "Below expectations",
  3: "Meets expectations",
  4: "Exceeds expectations",
  5: "Outstanding",
};

export const isRating = (n: unknown): n is 1 | 2 | 3 | 4 | 5 => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 5;

/** Goal weights are whole percentages and must add up to exactly this. */
export const WEIGHT_TOTAL = 100;

export function totalWeight(goals: { weight: number }[]): number {
  return goals.reduce((t, g) => t + g.weight, 0);
}

/**
 * The final rating: each goal's rating counted by its weight, to two decimals.
 * Goals without a rating make the result null, because a partial average would mislead.
 */
export function weightedRating(goals: { weight: number; rating: number | null }[]): number | null {
  const weight = totalWeight(goals);
  if (goals.length === 0 || weight <= 0) return null;
  let sum = 0;
  for (const g of goals) {
    if (g.rating === null) return null;
    sum += g.weight * g.rating;
  }
  return Math.round((sum / weight) * 100) / 100;
}

/** A rating as a label, for example 3.6 reads "Exceeds expectations" (rounded to the nearest whole rating). */
export function ratingLabel(rating: number | null): string | null {
  if (rating === null) return null;
  return RATING_LABELS[Math.min(5, Math.max(1, Math.round(rating)))] ?? null;
}