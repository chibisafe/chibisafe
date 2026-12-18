import { Button } from '@/components/ui/Button';
import { isAppleDevice } from '@react-aria/utils';
import { ScriptOnce, useRouter } from '@tanstack/react-router';
import { atom, useAtom, useSetAtom } from 'jotai';
import { Search } from 'lucide-react';
import { Suspense, lazy, useEffect, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';

const Palette = lazy(() => import('./Palette'));
const openAtom = atom(false);

export function SidebarPaletteTrigger() {
	const setOpen = useSetAtom(openAtom);
	const [modifier, setModifier] = useState('Ctrl');
	useEffect(() => setModifier(isAppleDevice() ? '⌘' : 'Ctrl'), []);
	return (
		<AriaButton
			className="sidebar-link"
			onPress={() => setOpen(true)}
			aria-haspopup="dialog"
			aria-keyshortcuts="Control+k Meta+k"
		>
			<Search aria-hidden />
			Search
			<kbd
				aria-hidden
				className="ml-auto whitespace-nowrap rounded-md bg-white/5 px-1.5 py-0.5 text-xs text-default"
			>
				{modifier} K
			</kbd>
		</AriaButton>
	);
}

export function MobilePaletteTrigger() {
	const setOpen = useSetAtom(openAtom);
	return (
		<Button
			static
			size="icon"
			className="ml-auto size-11 text-default"
			onPress={() => setOpen(true)}
			aria-haspopup="dialog"
			aria-label="Search library"
		>
			<Search aria-hidden data-slot="icon" />
		</Button>
	);
}

// Keep this self-contained. ScriptOnce installs the same shortcut while the dashboard hydrates.
function listenForPalette(toggle: () => void) {
	function keydown(event: KeyboardEvent) {
		if (
			event.defaultPrevented ||
			event.isComposing ||
			event.altKey ||
			event.shiftKey ||
			!(event.ctrlKey || event.metaKey) ||
			(event.key.toLowerCase() !== 'k' && event.code !== 'KeyK')
		)
			return;
		const dialog = document.querySelector(
			'[role="dialog"]:not([aria-hidden="true"]):not(:has([data-palette])), [role="alertdialog"]'
		);
		if (dialog) return;
		event.preventDefault();
		if (!event.repeat) toggle();
	}
	window.addEventListener('keydown', keydown, true);
	return () => window.removeEventListener('keydown', keydown, true);
}

declare global {
	interface Window {
		chibisafePendingPalette?: { open: boolean; stop: () => void };
	}
}

const earlyShortcut = import.meta.env.SSR
	? `
 window.chibisafePendingPalette = {
  open: false,
  stop: (${listenForPalette.toString()})(() => {
   const pending = window.chibisafePendingPalette;
   pending.open = !pending.open;
  })
 };`
	: '';

export function PaletteLauncher() {
	const [open, setOpen] = useAtom(openAtom);
	const router = useRouter();
	useEffect(() => {
		const pending = window.chibisafePendingPalette;
		pending?.stop();
		window.chibisafePendingPalette = undefined;
		if (pending?.open) setOpen(true);
		const stop = listenForPalette(() => setOpen(previous => !previous));
		const unsubscribe = router.subscribe('onBeforeNavigate', () => setOpen(false));
		return () => {
			stop();
			unsubscribe();
			setOpen(false);
		};
	}, [router, setOpen]);
	return (
		<>
			<ScriptOnce>{earlyShortcut}</ScriptOnce>
			{open && (
				<Suspense fallback={null}>
					<Palette onClose={() => setOpen(false)} />
				</Suspense>
			)}
		</>
	);
}
