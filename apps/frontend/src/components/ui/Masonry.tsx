'use client';

import {
	type MasonryProps,
	MasonryScroller,
	type Positioner,
	useContainerPosition,
	usePositioner,
	useResizeObserver,
	useScrollToIndex
} from 'masonic';
import {
	type ComponentProps,
	type ReactNode,
	type Ref,
	type RefObject,
	createContext,
	useEffect,
	useImperativeHandle,
	useRef,
	useSyncExternalStore
} from 'react';
import { useWindowSize } from 'usehooks-ts';

const subscribe = () => () => {};
export const MasonryMeasurementContext = createContext(false);

function MasonryItem({ style, children, ...props }: ComponentProps<'div'>) {
	return (
		<div {...props} style={style}>
			<MasonryMeasurementContext.Provider value={style?.visibility === 'hidden'}>
				{children}
			</MasonryMeasurementContext.Provider>
		</div>
	);
}

export type MasonryLayout = {
	readonly container: RefObject<HTMLElement | null>;
	readonly positioner: Positioner;
};

type LayoutProps<Item> = MasonryProps<Item> & { readonly layoutRef?: Ref<MasonryLayout> };

function MasonryLayoutView<Item>({ layoutRef, scrollToIndex, ...props }: LayoutProps<Item>) {
	const container = useRef<HTMLElement>(null);
	const { width: windowWidth, height } = useWindowSize();
	const { offset, width } = useContainerPosition(container, [windowWidth, height]);
	const positioner = usePositioner({ ...props, width: width || windowWidth });
	const resizeObserver = useResizeObserver(positioner);
	const align = typeof scrollToIndex === 'object' ? scrollToIndex.align : undefined;
	const index = typeof scrollToIndex === 'object' ? scrollToIndex.index : scrollToIndex;
	const scrollTo = useScrollToIndex(positioner, { height, offset, align });
	useEffect(() => {
		if (index !== undefined) scrollTo(index);
	}, [index, scrollTo]);
	useImperativeHandle(layoutRef, () => ({ container, positioner }), [positioner]);

	return (
		<MasonryScroller
			{...props}
			containerRef={container}
			height={height}
			itemAs={MasonryItem}
			offset={offset}
			positioner={positioner}
			resizeObserver={resizeObserver}
		/>
	);
}

/** Masonic constructs ResizeObserver during render, so defer it until hydration. */
export function Masonry<Item>({ fallback, ...props }: LayoutProps<Item> & { readonly fallback: ReactNode }) {
	const hydrated = useSyncExternalStore(
		subscribe,
		() => true,
		() => false
	);
	return hydrated ? <MasonryLayoutView {...props} /> : fallback;
}
