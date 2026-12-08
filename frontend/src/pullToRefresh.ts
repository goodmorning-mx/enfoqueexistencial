const mobileQuery = '(max-width: 760px), (pointer: coarse)';
const interactiveArea = '.map-shell, .gallery, dialog, button, a, input, select, textarea, [contenteditable]';
const refreshDistance = 90;

function downwardDistance(start: Touch, current: Touch) {
  const vertical = current.clientY - start.clientY;
  return vertical > Math.abs(current.clientX - start.clientX) * 1.5 ? vertical : 0;
}

export function enablePullToRefresh(surface: HTMLElement) {
  const mobile = window.matchMedia(mobileQuery);
  let start: Touch | undefined;

  const reset = () => { start = undefined; };

  const begin = (event: TouchEvent) => {
    reset();
    const target = event.target;
    if (!mobile.matches || event.touches.length !== 1 || !(target instanceof Element)) return;
    if (target.closest(interactiveArea) || surface.querySelector('dialog[open]')) return;
    if ((document.scrollingElement?.scrollTop ?? 0) > 0) return;

    for (let element: Element | null = target; element; element = element.parentElement) {
      if (element.scrollTop > 0) return;
      if (element === surface) break;
    }
    start = event.touches[0];
  };

  const move = (event: TouchEvent) => {
    if (!start) return;
    const current = event.touches[0];
    if (event.touches.length !== 1 || current.identifier !== start.identifier) {
      reset();
      return;
    }
    const dx = current.clientX - start.clientX;
    const dy = current.clientY - start.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
    if (downwardDistance(start, current) === 0) {
      reset();
      return;
    }
    if (event.cancelable) event.preventDefault();
  };

  const end = (event: TouchEvent) => {
    const origin = start;
    reset();
    if (!origin || event.touches.length !== 0 || event.changedTouches.length !== 1) return;
    const current = event.changedTouches[0];
    if (current.identifier === origin.identifier && downwardDistance(origin, current) >= refreshDistance) {
      window.location.reload();
    }
  };

  surface.addEventListener('touchstart', begin, { passive: true });
  surface.addEventListener('touchmove', move, { passive: false });
  surface.addEventListener('touchend', end, { passive: true });
  surface.addEventListener('touchcancel', reset, { passive: true });

  return () => {
    surface.removeEventListener('touchstart', begin);
    surface.removeEventListener('touchmove', move);
    surface.removeEventListener('touchend', end);
    surface.removeEventListener('touchcancel', reset);
  };
}
