import { Sidebar } from '@/components/Sidebar';
import { MobilePaletteTrigger } from '@/components/palette/PaletteLauncher';
import { Button } from '@/components/ui/Button';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/Sheet';
import { useLocation } from '@tanstack/react-router';
import { MenuIcon, XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMediaQuery } from 'usehooks-ts';

export function MobileDashboardNavigation() {
	const [openAt, setOpenAt] = useState<string>();
	const href = useLocation({ select: location => location.href });
	const isDesktop = useMediaQuery('(min-width: 48rem)', { initializeWithValue: false });
	const open = !isDesktop && openAt === href;

	useEffect(() => {
		if (!open) setOpenAt(undefined);
	}, [open]);

	return (
		<div data-marquee-exclude className="flex gap-2 p-4 md:hidden">
			<Sheet isOpen={open} onOpenChange={next => setOpenAt(next ? href : undefined)}>
				<Button aria-label="Open dashboard menu">
					<MenuIcon aria-hidden data-slot="icon" />
					Menu
				</Button>
				<SheetContent
					aria-label="Dashboard"
					side="left"
					isFloat={false}
					closeButton={false}
					classNames={{
						content:
							'absolute max-h-full max-w-[min(20rem,calc(100%_-_3rem))] overflow-hidden border-divider/30 bg-card pl-[env(safe-area-inset-left)] dark:bg-card motion-reduce:animate-none',
						overlay: 'bg-black/55 p-0 dark:bg-black/55 motion-reduce:animate-none'
					}}
				>
					<SheetHeader className="flex-row items-center gap-2 border-divider/30 border-b px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
						<SheetTitle>Dashboard</SheetTitle>
						<SheetClose
							aria-label="Close dashboard menu"
							autoFocus
							className="min-w-11"
							size="icon"
							variant="discreet"
						>
							<XIcon aria-hidden data-slot="icon" />
						</SheetClose>
					</SheetHeader>
					<SheetBody className="overscroll-contain px-0 pt-0 pb-[env(safe-area-inset-bottom)]">
						<Sidebar onNavigate={() => setOpenAt(undefined)} />
					</SheetBody>
				</SheetContent>
			</Sheet>
			<MobilePaletteTrigger />
		</div>
	);
}
