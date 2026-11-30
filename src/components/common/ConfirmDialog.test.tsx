import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { confirmDialogChoice } from '../../stores/useConfirmStore';
import { ConfirmDialog } from './ConfirmDialog';

beforeAll(async () => {
  await i18n.changeLanguage('en-US');
});

describe('ConfirmDialog', () => {
  it('leaves the checkbox unchecked until the user opts in, then resets it next time', async () => {
    render(<ConfirmDialog />);

    const first = confirmDialogChoice({
      title: 'Remove',
      message: 'Remove this project?',
      checkboxLabel: 'Delete local files',
      checkboxHint: 'This cannot be undone',
    });
    const checkbox = await screen.findByRole('checkbox');
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await expect(first).resolves.toEqual({ confirmed: true, checked: true });

    const second = confirmDialogChoice({
      title: 'Remove',
      message: 'Remove another project?',
      checkboxLabel: 'Delete local files',
    });
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(second).resolves.toEqual({ confirmed: false, checked: false });
  });
});
