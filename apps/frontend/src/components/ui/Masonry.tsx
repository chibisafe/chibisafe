'use client';

import { type MasonryProps, Masonry as VirtualMasonry } from 'masonic';
import { type ComponentProps, type ReactNode, createContext, useSyncExternalStore } from 'react';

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

/** Masonic constructs ResizeObserver during render, so defer it until hydration. */
export function Masonry<Item>({ fallback, ...props }: MasonryProps<Item> & { readonly fallback: ReactNode }) {
	const hydrated = useSyncExternalStore(
		subscribe,
		() => true,
		() => false
	);
	return hydrated ? <VirtualMasonry itemAs={MasonryItem} {...props} /> : fallback;
}
