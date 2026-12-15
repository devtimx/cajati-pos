import { useEffect } from 'react';
import { usePosStore } from '../store/pos-store';
import { useSessionStore } from '../store/session-store';

function focusProductSearch(): void {
  const input = document.getElementById('product-search');
  if (input instanceof HTMLInputElement) {
    input.focus();
    input.select();
  }
}

export function usePosHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = usePosStore.getState();

      if (event.key === 'F1') {
        event.preventDefault();
        if (!state.receiptOpen) {
          const shift = useSessionStore.getState().activeShift;
          if (shift?.status === 'OPEN') {
            state.openPayment();
          } else {
            state.showNotice('No hay un turno abierto. Ábrelo en la sección Turnos.', 'error');
          }
        }
        return;
      }

      if (event.key === 'F2' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
        event.preventDefault();
        if (!state.paymentOpen && !state.receiptOpen) {
          focusProductSearch();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (state.paymentOpen) {
          event.preventDefault();
          state.closePayment();
        } else if (state.receiptOpen) {
          event.preventDefault();
          state.closeReceipt();
        } else if (state.search) {
          state.setSearch('');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
