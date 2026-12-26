import { MAX_OVERS } from "./cricket.js";

export function getPredictionTargetOver(legalBalls, currentOverHasDelivery) {
  const currentOver = Math.floor(legalBalls / 6) + 1;
  const targetOver = currentOver + (currentOverHasDelivery ? 1 : 0);
  return targetOver <= MAX_OVERS ? targetOver : null;
}
