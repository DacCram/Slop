import type { Rating } from '../types';

export const SRS_SWIPE_THRESHOLD_PX = 80;

/**
 * Pure helper function to resolve swipe gestures into SM-2 ratings.
 *
 * Mappings:
 * - Swipe Left  (< -80px): 1 (Again)
 * - Swipe Down  (> +80px): 2 (Hard)
 * - Swipe Right (> +80px): 3 (Good)
 * - Swipe Up    (< -80px): 4 (Easy)
 *
 * If displacement is below threshold, returns null (springs back safely).
 */
export function resolveSwipeRating(
  offsetX: number,
  offsetY: number,
  threshold = SRS_SWIPE_THRESHOLD_PX,
): Rating | null {
  const absX = Math.abs(offsetX);
  const absY = Math.abs(offsetY);

  if (absX < threshold && absY < threshold) {
    return null;
  }

  // Horizontal dominates
  if (absX >= absY) {
    return offsetX < 0 ? 1 : 3;
  }

  // Vertical dominates
  return offsetY < 0 ? 4 : 2;
}
