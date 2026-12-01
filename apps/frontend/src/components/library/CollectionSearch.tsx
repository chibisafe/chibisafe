import { Button } from '@/components/ui/Button';
import { type CollectionChoice, useCollectionChoices } from '@/hooks/useCollectionChoices';
import { ChevronDown } from 'lucide-react';
import { ComboBox, Group, Input, ListBox, ListBoxItem, Popover } from 'react-aria-components';
import { LibraryError } from './LibraryError';

export function CollectionSearch({
	kind,
	value,
	onChange
}: {
	kind: 'folders' | 'tags';
	value: string;
	onChange: (value: string) => void;
}) {
	const choices = useCollectionChoices(kind);
	const items = (choices.data ?? []).filter(item =>
		item.name.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase())
	);
	return (
		<div className="min-w-0 flex-1">
			<ComboBox
				aria-label={`Search ${kind}`}
				inputValue={value}
				onInputChange={onChange}
				items={items}
				selectedKey={null}
				allowsCustomValue
				allowsEmptyCollection
				menuTrigger="focus"
				onSelectionChange={key => {
					const item = choices.data?.find(item => item.uuid === key);
					if (item) onChange(item.name);
				}}
			>
				<Group className="ui-field flex items-center rounded-lg border px-3">
					<Input
						placeholder={`Search ${kind}…`}
						className="ui-input min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
					/>
					<Button size="icon" variant="unset" aria-label={`Show ${kind}`}>
						<ChevronDown aria-hidden size={16} />
					</Button>
				</Group>
				<Popover
					placement="bottom start"
					className="z-[100] w-(--trigger-width) max-w-[calc(100vw-32px)] rounded-xl border border-divider/30 bg-card p-1 text-highlight shadow-floating"
				>
					<ListBox<CollectionChoice>
						className="max-h-60 overflow-auto outline-none"
						renderEmptyState={() => (
							<p className="p-3 text-sm text-default">
								{choices.isPending ? 'Loading…' : `No matching ${kind}.`}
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
