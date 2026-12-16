import { create } from 'zustand';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  alternativeText?: string;
  cancelText?: string;
  danger?: boolean;
  /** When set, confirm stays disabled until the user types this exact text. */
  requireText?: string;
  checkboxLabel?: string;
  checkboxHint?: string;
  checkboxDisabled?: boolean;
  checkedConfirmText?: string;
}

export interface ConfirmResult {
  confirmed: boolean;
  checked: boolean;
  alternative?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (result: ConfirmResult) => void;
}

interface ConfirmStore {
  pending: PendingConfirm | null;
  openConfirm: (options: ConfirmOptions) => Promise<ConfirmResult>;
  closeConfirm: (confirmed: boolean | 'alternative', checked?: boolean) => void;
}

export const useConfirmStore = create<ConfirmStore>((set, get) => ({
  pending: null,

  openConfirm: (options) => {
    const existing = get().pending;
    if (existing) {
      existing.resolve({ confirmed: false, checked: false });
    }

    return new Promise<ConfirmResult>((resolve) => {
      set({
        pending: {
          ...options,
          resolve,
        },
      });
    });
  },

  closeConfirm: (confirmed, checked = false) => {
    const current = get().pending;
    if (!current) return;
    set({ pending: null });
    if (confirmed === 'alternative') {
      current.resolve({ confirmed: false, checked: false, alternative: true });
    } else {
      current.resolve({ confirmed, checked: confirmed && checked });
    }
  },
}));

/**
 * Displays a non-blocking, app-styled confirmation modal and resolves to true only
 * after the user explicitly clicks the confirm button.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return useConfirmStore.getState().openConfirm(options).then((result) => result.confirmed);
}

/** Same dialog as `confirmDialog`, plus the optional checkbox state. */
export function confirmDialogChoice(options: ConfirmOptions): Promise<ConfirmResult> {
  return useConfirmStore.getState().openConfirm(options);
}
