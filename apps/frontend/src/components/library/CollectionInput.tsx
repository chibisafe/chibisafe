import { Button } from '@/components/ui/Button';
import { type CollectionChoice, useCollectionChoices } from '@/hooks/useCollectionChoices';
import { ChevronDown, LoaderCircle, X } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import {
	ComboBox,
	ComboBoxStateContext,
	Group,
	Input,
	Label,
	ListBox,
	ListBoxItem,
	Popover
} from 'react-aria-components';
import { LibraryError } from './LibraryError';

export function CollectionInput({
	kind,
	selected,
	disabled,
	onChange,
	onCreate,
	autoFocus = false,
	label: customLabel,
	menuTrigger = 'focus',
	hideLabel = false,
	loading = false,
	excludedUuids = []
}: {
	kind: 'folders' | 'tags';
	selected: CollectionChoice[];
	disabled: boolean;
	onChange: (choice: CollectionChoice, action: 'add' | 'remove') => Promise<boolean>;
	onCreate?: (name: string) => Promise<boolean>;
	autoFocus?: boolean;
	label?: string;
	menuTrigger?: 'focus' | 'input' | 'manual';
	hideLabel?: boolean;
	loading?: boolean;
	excludedUuids?: readonly string[];
}) {
	const [input, setInput] = useState('');
	const { query: choices, items, waiting } = useCollectionChoices(kind, input);
	const isLoading = loading || choices.isFetching || waiting;
	const isDisabled = disabled || loading;
	const term = input.trim().toLocaleLowerCase();
	const excluded = new Set([...excludedUuids, ...selected.map(item => item.uuid)]);
	const available = items.filter(item => !excluded.has(item.uuid) && item.name.toLocaleLowerCase().includes(term));
	const createKey = '__create-tag__';
	const moreKey = '__more__';
	const complete = choices.isSuccess && !waiting && !choices.hasNextPage;
	if (
		onCreate &&
		complete &&
		!choices.isFetching &&
		term &&
		![...items, ...selected].some(item => item.name.toLocaleLowerCase() === term)
	) {
		available.push({ uuid: createKey, name: `Create “${input.trim()}”` });
	}
	if (choices.hasNextPage && !waiting) available.push({ uuid: moreKey, name: `Load more ${kind}` });
	async function attach(key: string) {
		const item = available.find(item => item.uuid === key);
		if (isDisabled || !item) return;
		if (key === moreKey) {
			if (!choices.isFetching) await choices.fetchNextPage();
			return;
		}
		const ok = key === createKey ? await onCreate?.(input.trim()) : await onChange(item, 'add');
		if (ok) setInput('');
	}
	const label = customLabel ?? (kind === 'folders' ? 'Folders' : 'Tags');
	return (
		<div className="flex flex-col gap-2">
			<ComboBox
				inputValue={input}
				onInputChange={setInput}
				selectedKey={null}
				items={available}
				menuTrigger={menuTrigger}
				allowsEmptyCollection
				isDisabled={isDisabled}
				onSelectionChange={key => {
					if (typeof key === 'string') void attach(key);
				}}
				className="flex flex-col gap-2"
			>
				<SynchronizeCollectionMenu
					disabled={isDisabled}
					selection={selected.map(item => item.uuid).join(',')}
					input={input}
					manual={menuTrigger === 'manual'}
				/>
				<Label className={hideLabel ? 'sr-only' : 'text-sm font-medium text-highlight'}>{label}</Label>
				<Group
					aria-busy={isLoading}
					className={`ui-field rounded-lg border p-2 ${isLoading ? 'opacity-100' : ''}`}
				>
					{selected.length > 0 && (
						<ul aria-label={`Attached ${kind}`} className="mb-1 flex flex-wrap gap-1.5">
							{selected.map(item => (
								<li
									key={item.uuid}
									className="flex max-w-full items-center gap-1 rounded-md border border-accent/25 bg-accent/15 pl-2.5 text-xs font-medium text-highlight"
								>
									<span className="truncate">{item.name}</span>
									<Button
										slot={null}
										size="icon"
										variant="unset"
										className="size-8 shrink-0 rounded-md text-default hover:bg-input hover:text-highlight"
										aria-label={`Remove ${item.name} from ${kind}`}
										isDisabled={isDisabled}
										onPress={() => void onChange(item, 'remove')}
									>
										<X aria-hidden size={14} />
									</Button>
								</li>
							))}
						</ul>
					)}
					<div className="flex items-center">
						<Input
							autoFocus={autoFocus}
							placeholder={`Select ${kind}…`}
							className="ui-input min-w-0 flex-1 border-0 bg-transparent px-2 py-2 text-sm shadow-none outline-none focus:ring-0 disabled:opacity-50"
							onKeyDown={event => {
								// Enter also accepts an unambiguous typed match before an option is highlighted.
								if (
									event.key === 'Enter' &&
									complete &&
									!event.nativeEvent.isComposing &&
									!event.currentTarget.getAttribute('aria-activedescendant')
								) {
									const match =
										available.find(item => item.name.toLocaleLowerCase() === term) ??
										(available.length === 1 ? available[0] : undefined);
									if (match) {
										event.preventDefault();
										void attach(match.uuid);
									}
								}
							}}
						/>
						<Button
							size="icon"
							variant="unset"
							className={`size-10 shrink-0 ${isLoading ? 'text-accent opacity-100' : ''}`}
							isDisabled={isDisabled}
							aria-label={isLoading ? `Loading ${kind}` : `Show ${kind}`}
						>
							{isLoading ? (
								<LoaderCircle
									aria-hidden
									size={16}
									className="animate-spin motion-reduce:animate-none"
								/>
							) : (
								<ChevronDown aria-hidden size={16} />
							)}
						</Button>
					</div>
				</Group>
				<Popover
					placement="bottom start"
					className="z-[100] w-(--trigger-width) max-w-[calc(100vw-32px)] rounded-xl border border-divider/30 bg-card p-1 text-highlight shadow-floating"
				>
					<ListBox<CollectionChoice>
						className="max-h-60 overflow-auto outline-none"
						renderEmptyState={() => (
							<p className="p-3 text-sm text-default">
								{isLoading ? 'Loading…' : `No matching ${kind}.`}
							</p>
						)}
					>
						{item => (
							<ListBoxItem
								id={item.uuid}
								textValue={item.name}
								className="cursor-pointer rounded-lg px-3 py-2.5 text-sm text-highlight outline-none data-focused:bg-input data-hovered:bg-input"
							>
								{item.name}
							</ListBoxItem>
						)}
					</ListBox>
				</Popover>
			</ComboBox>
			<LibraryError error={choices.error} retry={() => void choices.refetch()} />
		</div>
	);
}

function SynchronizeCollectionMenu({
	disabled,
	selection,
	input,
	manual
}: { disabled: boolean; selection: string; input: string; manual: boolean }) {
	const previousSelection = useRef(selection);
	const previousInput = useRef(input);
	const state = useContext(ComboBoxStateContext);
	useEffect(() => {
		if (disabled || previousSelection.current !== selection) state?.close();
		else if (manual && previousInput.current !== input) {
			if (input.trim()) state?.open();
			else state?.close();
		}
		previousSelection.current = selection;
		previousInput.current = input;
	}, [disabled, state, selection, input, manual]);
	return null;
}
