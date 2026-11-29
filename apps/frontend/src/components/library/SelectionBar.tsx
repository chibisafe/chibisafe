import { Button } from '@/components/ui/Button';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function SelectionBar({
	count,
	onReset,
	onSelectAll,
	children
}: {
	count: number;
	onReset: () => void;
	onSelectAll: () => void;
	children: ReactNode;
}) {
	if (!count || typeof document === 'undefined') return null;
	return (
		<>
			{createPortal(
				<section
					aria-label="Selection actions"
					data-selection-bar
					className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-6xl items-center gap-1 rounded-2xl bg-card p-2 text-highlight shadow-floating ring-1 ring-white/10 sm:gap-3 sm:p-4"
				>
					<Button onPress={onReset} aria-label="Reset selection">
						<span className="sm:hidden">Reset</span>
						<span className="hidden sm:inline">Reset selection</span>
					</Button>
					<Button onPress={onSelectAll} aria-label="Select all items on this page">
						Select all
					</Button>
					<span aria-live="polite" className="ml-auto whitespace-nowrap text-xs tabular-nums sm:text-sm">
						{count} selected
					</span>
					{children}
				</section>,
				document.body
			)}
		</>
	);
}
