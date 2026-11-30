import { create } from 'zustand';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

interface ConfirmStore {
  pending: PendingConfirm | null;
  openConfirm: (options: ConfirmOptions) => Promise<boolean>;
  closeConfirm: (confirmed: boolean) => void;
}

export const useConfirmStore = create<ConfirmStore>((set, get) => ({
  pending: null,

  openConfirm: (options) => {
    const existing = get().pending;
    if (existing) {
      existing.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
      set({
        pending: {
          ...options,
          resolve,
        },
      });
    });
  },

  closeConfirm: (confirmed) => {
    const current = get().pending;
    if (!current) return;
    set({ pending: null });
    current.resolve(confirmed);
  },
}));

/**
 * Displays a non-blocking, app-styled confirmation modal and resolves to true only
 * after the user explicitly clicks the confirm button.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return useConfirmStore.getState().openConfirm(options);
}
