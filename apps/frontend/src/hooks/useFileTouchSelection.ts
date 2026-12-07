import { type RefObject, useEffect } from 'react';

const holdDelay = 450;
const holdSlop = 8;
const dragSampleDistance = 24;

export function useFileTouchSelection(
	root: RefObject<HTMLElement | null>,
	enabled: boolean,
	select: (keys: readonly string[]) => void
) {
	useEffect(() => {
		const element = root.current;
		if (!element || !enabled) return;
		const surface = element;
		let gesture:
			| {
					id: number;
					x: number;
					y: number;
					timer: number;
					active: boolean;
					seen: Set<string>;
					listeners: AbortController;
			  }
			| undefined;

		function cancel() {
			if (!gesture) return;
			window.clearTimeout(gesture.timer);
			gesture.listeners.abort();
			gesture = undefined;
		}

		function onStart(event: TouchEvent) {
			if (event.defaultPrevented || event.touches.length !== 1 || !(event.target instanceof Element)) return;
			const target = event.target;
			const item = target.closest<HTMLElement>('[data-touch-file]');
			const key = item?.dataset.touchFile;
			const control = target.closest('a, button, input, label, [role="button"], [role="checkbox"]');
			if (!key || (control && !control.hasAttribute('data-touch-file-trigger'))) return;
			const touch = event.touches[0];
			const listeners = new AbortController();
			// React Aria can synthesize a click after pointerup even if touchend is canceled.
			const cancelPress = () => target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
			gesture = {
				id: touch.identifier,
				x: touch.clientX,
				y: touch.clientY,
				active: false,
				seen: new Set([key]),
				listeners,
				timer: window.setTimeout(() => {
					if (!gesture || !surface.contains(item)) return;
					gesture.active = true;
					cancelPress();
					select([key]);
				}, holdDelay)
			};
			const { signal } = listeners;
			surface.addEventListener('touchmove', onMove, { capture: true, passive: false, signal });
			window.addEventListener(
				'touchstart',
				event => {
					if (event.touches.length < 2) return;
					cancelPress();
					cancel();
				},
				{ capture: true, passive: true, signal }
			);
			window.addEventListener('touchend', onEnd, { capture: true, passive: false, signal });
			window.addEventListener('touchcancel', cancel, { signal });
			window.addEventListener('blur', cancel, { signal });
			surface.addEventListener('contextmenu', onContextMenu, { capture: true, signal });
		}

		function onContextMenu(event: MouseEvent) {
			if (event instanceof PointerEvent && event.pointerType && event.pointerType !== 'touch') return;
			event.preventDefault();
		}

		function onMove(event: TouchEvent) {
			if (!gesture) return;
			const touch = Array.from(event.changedTouches).find(touch => touch.identifier === gesture?.id);
			if (!touch) return;
			const dx = touch.clientX - gesture.x;
			const dy = touch.clientY - gesture.y;
			const distance = Math.hypot(dx, dy);
			if (!event.cancelable || (!gesture.active && distance >= holdSlop)) {
				cancel();
				return;
			}
			if (!gesture.active) return;
			event.preventDefault();
			// Sample between delivered moves so a fast drag still selects the cards it crosses.
			const steps = Math.max(1, Math.ceil(distance / dragSampleDistance));
			const added: string[] = [];
			for (let step = 1; step <= steps; step++) {
				const target = document.elementFromPoint(
					gesture.x + (dx * step) / steps,
					gesture.y + (dy * step) / steps
				);
				const item = target?.closest<HTMLElement>('[data-touch-file]');
				const key = item?.dataset.touchFile;
				if (!key || !surface.contains(item) || gesture.seen.has(key)) continue;
				gesture.seen.add(key);
				added.push(key);
			}
			gesture.x = touch.clientX;
			gesture.y = touch.clientY;
			if (added.length) select(added);
		}

		function onEnd(event: TouchEvent) {
			if (!gesture || !Array.from(event.changedTouches).some(touch => touch.identifier === gesture?.id)) return;
			if (gesture.active) event.preventDefault();
			cancel();
		}

		surface.addEventListener('touchstart', onStart, { passive: true });
		return () => {
			surface.removeEventListener('touchstart', onStart);
			cancel();
		};
	}, [root, enabled, select]);
}
