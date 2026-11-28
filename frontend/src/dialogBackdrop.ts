import type { MouseEvent, PointerEvent } from 'react';

const pressedBackdrop = new WeakSet<HTMLDialogElement>();

function isBackdrop({ currentTarget, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  const { left, top, right, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}

export const dismissOnBackdrop = {
  onPointerDown(event: PointerEvent<HTMLDialogElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    pressedBackdrop.delete(event.currentTarget);
    if (isBackdrop(event)) pressedBackdrop.add(event.currentTarget);
  },
  onPointerCancel(event: PointerEvent<HTMLDialogElement>) {
    if (event.isPrimary) pressedBackdrop.delete(event.currentTarget);
  },
  onClick(event: MouseEvent<HTMLDialogElement>) {
    const dialog = event.currentTarget;
    // Require the press and click to be outside, so dragging from the card keeps it open.
    if (pressedBackdrop.delete(dialog) && event.detail > 0 && dialog.open && isBackdrop(event)) {
      dialog.close();
    }
  },
};
