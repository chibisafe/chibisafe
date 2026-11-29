import { Button } from '@/components/ui/Button';
import { Input, Label } from '@/components/ui/Field';
import { type AuditActor, loadAuditActors } from '@/utils/auditActors';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import { useState } from 'react';
import { ComboBox, Group, ListBox, ListBoxItem, Popover } from 'react-aria-components';

const anyUser = { uuid: '__any_user__', username: 'Any user' };
export function AuditActorPicker({
	value,
	onChange
}: {
	readonly value: AuditActor | null;
	readonly onChange: (actor: AuditActor | null) => void;
}) {
	const [requested, setRequested] = useState(false);
	const query = useQuery({
		queryKey: ['admin', 'audit-actors'],
		queryFn: ({ signal }) => loadAuditActors(signal),
		enabled: requested,
		staleTime: 60_000,
		retry: false
	});
	const actors = query.data ?? [];
	// Keep actors selected from the log visible before loading, or after account removal.
	const choices = [anyUser, ...(value && !actors.some(actor => actor.uuid === value.uuid) ? [value] : []), ...actors];
	return (
		<div className="min-w-0 space-y-2">
			<ComboBox
				defaultItems={choices}
				selectedKey={value?.uuid ?? anyUser.uuid}
				onSelectionChange={key =>
					onChange(choices.find(actor => actor.uuid === key && actor.uuid !== anyUser.uuid) ?? null)
				}
				onFocus={() => setRequested(true)}
				menuTrigger="focus"
				allowsEmptyCollection
				className="flex flex-col gap-2"
			>
				<Label>Actor</Label>
				<Group className="ui-field flex min-h-11 items-center rounded-lg border focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/10">
					<Input placeholder="Search usernames…" className="flex-1" />
					{value && (
						<Button
							slot={null}
							size="icon"
							variant="unset"
							aria-label="Clear actor filter"
							onPress={() => onChange(null)}
						>
							<X aria-hidden size={16} />
						</Button>
					)}
					<Button size="icon" variant="unset" aria-label="Show users">
						<ChevronDown aria-hidden size={16} />
					</Button>
				</Group>
				<Popover
					placement="bottom start"
					className="z-[100] w-(--trigger-width) max-w-[calc(100vw-32px)] rounded-xl border border-divider/30 bg-card p-1 text-highlight shadow-floating"
				>
					<ListBox<AuditActor>
						className="max-h-60 overflow-auto outline-none"
						renderEmptyState={() => (
							<p className="p-3 text-sm text-muted-foreground">
								{query.isFetching
									? 'Loading users…'
									: query.isError
										? 'Could not load users.'
										: 'No matching users.'}
							</p>
						)}
					>
						{actor => (
							<ListBoxItem
								id={actor.uuid}
								textValue={actor.username}
								className="min-h-11 cursor-pointer break-words rounded-lg px-3 py-2.5 text-sm text-highlight outline-none data-focused:bg-input data-hovered:bg-input data-selected:text-accent"
							>
								{actor.username}
							</ListBoxItem>
						)}
					</ListBox>
				</Popover>
			</ComboBox>
			{query.isFetching && <output className="block text-xs text-muted-foreground">Loading users…</output>}
			{query.error && (
				<div className="space-y-2">
					<p role="alert" className="text-xs text-base-sunset-400">
						{query.error.message}
					</p>
					<Button onPress={() => void query.refetch()}>Retry loading users</Button>
				</div>
			)}
		</div>
	);
}
