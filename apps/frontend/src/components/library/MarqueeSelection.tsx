import { useFileTouchSelection } from '@/hooks/useFileTouchSelection';
import { isSelectAllShortcut } from '@/utils/selectAllShortcut';
import type { SelectionBounds } from '@/utils/selectionBounds';
import { type ReactNode, type RefObject, createContext, use, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEventCallback } from 'usehooks-ts';

const dragThreshold = 5;
const scrollEdge = 56;
const maxScrollSpeed = 1200;

type Point = { readonly x: number; readonly y: number };
type Drag = {
	readonly pointerId: number;
	readonly start: Point;
	readonly origin: Point;
	readonly listeners: AbortController;
	point: Point;
	active: boolean;
	frame: number;
	frameTime: number;
};

const MarqueeAreaContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

export function MarqueeSelectionArea({ children }: { readonly children: ReactNode }) {
	const area = useRef<HTMLDivElement>(null);
	return (
		<MarqueeAreaContext value={area}>
			<div ref={area} className="relative">
				{children}
			</div>
		</MarqueeAreaContext>
	);
}

function isBackground(target: EventTarget | null) {
	return (
		target instanceof HTMLElement &&
		target.matches('div, section, main, nav, header') &&
		!target.closest(
			'[data-marquee-item], [data-marquee-exclude], [contenteditable], [role="button"], [role="dialog"], [role="link"], a, button, form, input, label, select, summary, textarea'
		) &&
		!target.querySelector(':scope > input, :scope > select, :scope > textarea') &&
		!Array.from(target.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
	);
}

function limit(value: number, max: number) {
	return Math.min(Math.max(value, 0), max);
}

function getMarqueeBounds(drag: Drag, surface: DOMRect): SelectionBounds {
	const x = limit(drag.point.x - surface.left, surface.width);
	const y = limit(drag.point.y - surface.top, surface.height);
	return {
		left: Math.min(drag.origin.x, x),
		top: Math.min(drag.origin.y, y),
		right: Math.max(drag.origin.x, x),
		bottom: Math.max(drag.origin.y, y)
	};
}

function getScrollSpeed(pointerY: number, surface: DOMRect, viewportHeight: number) {
	if (pointerY > viewportHeight - scrollEdge && surface.bottom > viewportHeight)
		return maxScrollSpeed * (limit(pointerY - viewportHeight + scrollEdge, scrollEdge) / scrollEdge) ** 2;
	if (pointerY < scrollEdge && surface.top < 0)
		return -maxScrollSpeed * (limit(scrollEdge - pointerY, scrollEdge) / scrollEdge) ** 2;
	return 0;
}

type MarqueeSelectionProps = {
	readonly children: ReactNode;
	readonly enabled: boolean;
	readonly getHitKeys: (bounds: SelectionBounds, surface: DOMRect, items: HTMLDivElement) => readonly string[];
	readonly onPreview: (keys: readonly string[]) => void;
	readonly onCommit: (keys: readonly string[]) => void;
	readonly onClear: () => void;
	readonly onSelectAll: () => void;
};

export function MarqueeSelection({
	children,
	enabled,
	getHitKeys,
	onPreview,
	onCommit,
	onClear,
	onSelectAll
}: MarqueeSelectionProps) {
	const gridArea = useRef<HTMLDivElement>(null);
	const area = use(MarqueeAreaContext) ?? gridArea;
	const [marquee, setMarquee] = useState<{ bounds: SelectionBounds; surface: HTMLDivElement }>();
	const hitKeys = useEventCallback(getHitKeys);
	const preview = useEventCallback(onPreview);
	const commit = useEventCallback(onCommit);
	const clear = useEventCallback(onClear);
	const selectAll = useEventCallback(onSelectAll);
	useFileTouchSelection(gridArea, enabled, commit);

	useEffect(() => {
		if (!enabled) return;
		function handleSelectAll(event: KeyboardEvent) {
			if (
				!isSelectAllShortcut(event) ||
				gridArea.current?.closest('[aria-hidden="true"], [inert]') ||
				(event.target instanceof Element &&
					event.target.closest(
						'dialog, [role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]'
					))
			)
				return;
			event.preventDefault();
			event.stopPropagation();
			selectAll();
		}
		window.addEventListener('keydown', handleSelectAll, true);
		return () => window.removeEventListener('keydown', handleSelectAll, true);
	}, [enabled, selectAll]);

	useEffect(() => {
		const element = area.current;
		const items = gridArea.current;
		if (!enabled || !element || !items) return;
		const surface = element;
		const itemsRoot = items;
		let drag: Drag | undefined;

		function isOverFile(point: Point, bounds: DOMRect) {
			const x = point.x - bounds.left;
			const y = point.y - bounds.top;
			return hitKeys({ left: x, right: x, top: y, bottom: y }, bounds, itemsRoot).length > 0;
		}

		function isOverBackground(point: Point, bounds: DOMRect) {
			const target = surface.ownerDocument.elementFromPoint(point.x, point.y);
			return surface.contains(target) && isBackground(target) && !isOverFile(point, bounds);
		}

		function cancel() {
			if (!drag) return;
			const { pointerId, listeners, frame } = drag;
			drag = undefined;
			listeners.abort();
			cancelAnimationFrame(frame);
			if (surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId);
			preview([]);
			setMarquee(undefined);
		}

		function onPointerDown(event: PointerEvent) {
			if (
				drag ||
				event.defaultPrevented ||
				!event.isPrimary ||
				event.pointerType !== 'mouse' ||
				event.button !== 0
			)
				return;
			if (!isBackground(event.target)) return;

			const bounds = surface.getBoundingClientRect();
			const start = { x: event.clientX, y: event.clientY };
			const origin = { x: start.x - bounds.left, y: start.y - bounds.top };
			// The virtual grid suspends pointer hit testing during scroll. Check the layout as well as the target.
			if (isOverFile(start, bounds)) return;

			event.preventDefault();
			surface.setPointerCapture(event.pointerId);
			const listeners = new AbortController();
			drag = {
				pointerId: event.pointerId,
				start,
				origin,
				point: start,
				listeners,
				active: false,
				frame: 0,
				frameTime: 0
			};
			const { signal } = listeners;
			surface.addEventListener('pointermove', onPointerMove, { signal });
			surface.addEventListener('pointerup', onPointerUp, { signal });
			surface.addEventListener('pointercancel', onPointerCancel, { signal });
			surface.addEventListener('lostpointercapture', onPointerCancel, { signal });
			window.addEventListener('blur', cancel, { signal });
			window.addEventListener('resize', cancel, { signal });
			window.addEventListener(
				'keydown',
				event => {
					if (event.key !== 'Escape') return;
					event.preventDefault();
					event.stopPropagation();
					cancel();
				},
				{ capture: true, signal }
			);
		}

		function scheduleDraw() {
			if (drag?.active && !drag.frame) drag.frame = requestAnimationFrame(draw);
		}

		function draw(time: number) {
			if (!drag) return;
			drag.frame = 0;
			const viewportBounds = surface.getBoundingClientRect();
			const elapsed = drag.frameTime === 0 ? 0 : Math.min(time - drag.frameTime, 32);
			const speed = getScrollSpeed(drag.point.y, viewportBounds, window.innerHeight);
			const scrollStep = (speed * elapsed) / 1000;
			drag.frameTime = speed ? time : 0;
			if (scrollStep) window.scrollBy({ top: scrollStep, behavior: 'instant' });
			const bounds = scrollStep ? surface.getBoundingClientRect() : viewportBounds;
			const next = getMarqueeBounds(drag, bounds);
			setMarquee(previous =>
				previous?.bounds.left === next.left &&
				previous.bounds.top === next.top &&
				previous.bounds.right === next.right &&
				previous.bounds.bottom === next.bottom
					? previous
					: { bounds: next, surface }
			);
			preview(hitKeys(next, bounds, itemsRoot));
			if (speed && (!elapsed || bounds.top !== viewportBounds.top)) scheduleDraw();
		}

		function onPointerMove(event: PointerEvent) {
			if (drag?.pointerId !== event.pointerId) return;
			if (drag.point.x === event.clientX && drag.point.y === event.clientY) return;
			drag.point = { x: event.clientX, y: event.clientY };
			if (!drag.active && Math.hypot(drag.point.x - drag.start.x, drag.point.y - drag.start.y) >= dragThreshold) {
				drag.active = true;
				const { signal } = drag.listeners;
				window.addEventListener('scroll', scheduleDraw, { capture: true, signal });
				const resize = new ResizeObserver(scheduleDraw);
				resize.observe(surface);
				resize.observe(itemsRoot);
				// Virtual cells can move or be replaced without changing the grid's outer size.
				const changes = new MutationObserver(scheduleDraw);
				changes.observe(itemsRoot, {
					subtree: true,
					childList: true,
					attributeFilter: ['style', 'data-marquee-item']
				});
				signal.addEventListener('abort', () => {
					resize.disconnect();
					changes.disconnect();
				});
			}
			scheduleDraw();
		}

		function onPointerUp(event: PointerEvent) {
			if (drag?.pointerId !== event.pointerId) return;
			const point = { x: event.clientX, y: event.clientY };
			const bounds = surface.getBoundingClientRect();
			if (drag.active) {
				drag.point = point;
				commit(hitKeys(getMarqueeBounds(drag, bounds), bounds, itemsRoot));
			} else if (
				!event.shiftKey &&
				!event.altKey &&
				!event.ctrlKey &&
				!event.metaKey &&
				Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < dragThreshold &&
				isOverBackground(point, bounds)
			) {
				clear();
			}
			cancel();
		}

		function onPointerCancel(event: PointerEvent) {
			if (drag?.pointerId === event.pointerId) cancel();
		}

		surface.addEventListener('pointerdown', onPointerDown);
		return () => {
			surface.removeEventListener('pointerdown', onPointerDown);
			cancel();
		};
	}, [area, clear, commit, enabled, hitKeys, preview]);

	return (
		<div
			ref={gridArea}
			className="relative -mx-1 px-1 [@media(pointer:fine)]:data-[marquee-surface]:cursor-crosshair [&_[data-marquee-item]]:cursor-auto [@media(any-pointer:coarse)]:[&_[data-touch-file]]:select-none [@media(any-pointer:coarse)]:[&_[data-touch-file]]:[-webkit-touch-callout:none]"
			data-marquee-surface={enabled || undefined}
		>
			{children}
			{marquee &&
				createPortal(
					<div
						aria-hidden
						data-marquee
						className="pointer-events-none absolute z-30 rounded-sm border border-accent bg-accent/15"
						style={{
							left: marquee.bounds.left,
							top: marquee.bounds.top,
							width: marquee.bounds.right - marquee.bounds.left,
							height: marquee.bounds.bottom - marquee.bounds.top
						}}
					/>,
					marquee.surface
				)}
		</div>
	);
}
