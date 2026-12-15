import { Button } from '@/components/ui/Button';
import { ButtonGroup } from '@/components/ui/ButtonGroup';
import { useSelectedChoices } from '@/hooks/useCollectionChoices';
import { Tags, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useInteractOutside } from 'react-aria';
import { Dialog, Popover } from 'react-aria-components';
import { CollectionInput } from './CollectionInput';

export function TagFilter({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
	const [open, setOpen] = useState(false);
	const popoverId = useId();
	const trigger = useRef<HTMLButtonElement>(null);
	const popover = useRef<HTMLDivElement>(null);
	useInteractOutside({
		ref: popover,
		isDisabled: !open,
		onInteractOutside: event => {
			if (!(event.target instanceof Node) || trigger.current?.contains(event.target)) return;
			// The combobox list lives in a portal, but belongs to this popover.
			const listbox = popover.current?.querySelector('[role="combobox"]')?.getAttribute('aria-controls');
			if (listbox && document.getElementById(listbox)?.contains(event.target)) return;
			setOpen(false);
		}
	});
	return (
		<ButtonGroup aria-label="Tag filter">
			<Button
				ref={trigger}
				aria-expanded={open}
				aria-controls={open ? popoverId : undefined}
				aria-haspopup="dialog"
				onPress={() => setOpen(value => !value)}
				aria-label={`Filter by tags${selected.length ? `: ${selected.length} selected` : ''}`}
				static
			>
				<Tags aria-hidden data-slot="icon" />
				<span className="hidden lg:inline">Filter by tags</span>
				{selected.length > 0 && <span className="text-accent tabular-nums">{selected.length}</span>}
			</Button>
			<Popover
				ref={popover}
				isOpen={open}
				onOpenChange={setOpen}
				triggerRef={trigger}
				shouldCloseOnInteractOutside={element => !trigger.current?.contains(element)}
				isNonModal
				placement="bottom end"
				offset={8}
				className="z-50 w-80 max-w-[calc(100vw-32px)] rounded-xl border border-divider/30 bg-card p-4 text-highlight shadow-floating"
			>
				<Dialog id={popoverId} aria-label="Filter by tags" className="outline-none">
					<TagFilterInput selected={selected} onChange={onChange} />
					<div className="mt-3 flex justify-end">
						<Button onPress={() => setOpen(false)}>Done</Button>
					</div>
				</Dialog>
			</Popover>
			{selected.length > 0 && (
				<Button static size="icon" aria-label="Clear tag filter" onPress={() => onChange([])}>
					<X aria-hidden size={16} />
				</Button>
			)}
		</ButtonGroup>
	);
}

function TagFilterInput({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
	const choices = useSelectedChoices('tags', selected);
	return (
		<div className="flex flex-col gap-3">
			<CollectionInput
				kind="tags"
				menuTrigger="manual"
				autoFocus
				disabled={false}
				selected={choices.selected}
				onChange={async (choice, action) => {
					const { uuid } = choice;
					if (action === 'add') choices.remember(choice);
					onChange(action === 'add' ? [...new Set([...selected, uuid])] : selected.filter(id => id !== uuid));
					return true;
				}}
			/>
			<p className="text-xs text-default">Match any selected tag, including its descendants.</p>
		</div>
	);
}
