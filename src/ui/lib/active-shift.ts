import { appContainer } from '../composition-root';
import { usePosStore } from '../store/pos-store';
import { useSessionStore } from '../store/session-store';

/**
 * Rehydrates the signed-in user's open shift and the POS header counters from
 * persisted sales. Reloads, logins and backup restores start from fresh UI
 * stores, so the counters cannot rely only on in-memory `recordSale` updates.
 */
export async function refreshActiveShift(
  userId: string,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  try {
    const shift = await appContainer.shifts.findOpenByUserId(userId);
    if (!isCurrent()) {
      return;
    }
    useSessionStore.getState().setActiveShift(shift);
    if (!shift) {
      usePosStore.getState().resetShiftSummary();
      return;
    }

    try {
      const summary = await appContainer.getShiftSummary.execute({
        shiftId: shift.id,
        userId,
      });
      if (!isCurrent()) {
        return;
      }
      usePosStore.getState().hydrateShiftSummary({
        saleCount: summary.salesCount,
        totalCents: summary.grossSalesCents,
      });
    } catch {
      if (isCurrent()) {
        usePosStore.getState().resetShiftSummary();
      }
    }
  } catch {
    if (!isCurrent()) {
      return;
    }
    useSessionStore.getState().setActiveShift(null);
    usePosStore.getState().resetShiftSummary();
  }
}
