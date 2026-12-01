import { cx } from '@/styles/cva';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type Key, TabPanel } from 'react-aria-components';

export function SettingsTabPanel({
	id,
	className,
	children
}: {
	readonly id: Key;
	readonly className: string;
	readonly children: ReactNode;
}) {
	return (
		<TabPanel
			id={id}
			className="relative min-h-0 min-w-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
		>
			<SettingsPanelContent className={className}>{children}</SettingsPanelContent>
		</TabPanel>
	);
}

function SettingsPanelContent({ className, children }: { readonly className: string; readonly children: ReactNode }) {
	const contentRef = useRef<HTMLDivElement>(null);
	const [edges, setEdges] = useState({ top: false, bottom: false });

	useEffect(() => {
		const content = contentRef.current;
		const panel = content?.parentElement;
		if (!content || !panel) return;

		const updateEdges = () => {
			const top = panel.scrollTop > 1;
			const bottom = panel.scrollHeight - panel.clientHeight - panel.scrollTop > 1;
			setEdges(previous => (previous.top === top && previous.bottom === bottom ? previous : { top, bottom }));
		};
		updateEdges();
		panel.addEventListener('scroll', updateEdges, { passive: true });
		const observer = new ResizeObserver(updateEdges);
		observer.observe(panel);
		observer.observe(content);
		return () => {
			panel.removeEventListener('scroll', updateEdges);
			observer.disconnect();
		};
	}, []);

	return (
		<>
			{/* Sticky overlays keep the native scroll/focus behavior; negative margins preserve content spacing. */}
			<div
				aria-hidden="true"
				className={cx(
					'pointer-events-none sticky top-0 z-10 -mb-8 h-8 bg-linear-to-b from-card to-transparent transition-opacity duration-150 motion-reduce:transition-none forced-colors:hidden',
					edges.top ? 'opacity-100' : 'opacity-0'
				)}
			/>
			<div ref={contentRef} className={className}>
				{children}
			</div>
			<div
				aria-hidden="true"
				className={cx(
					'pointer-events-none sticky bottom-0 z-10 -mt-8 h-8 bg-linear-to-t from-card to-transparent transition-opacity duration-150 motion-reduce:transition-none forced-colors:hidden',
					edges.bottom ? 'opacity-100' : 'opacity-0'
				)}
			/>
		</>
	);
}
