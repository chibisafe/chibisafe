import { Button } from '@/components/ui/Button';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { copyText } from '@/utils/clipboard';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogTrigger, Popover } from 'react-aria-components';
import { toast } from 'sonner';

const durations = [
	{ id: '1', label: '1 day' },
	{ id: '7', label: '7 days' },
	{ id: '30', label: '30 days' },
	{ id: 'never', label: 'Never' }
];
export function CreateInvitePopover() {
	const [open, setOpen] = useState(false);
	const [days, setDays] = useState('7');
	const [secret, setSecret] = useState<string | null>(null);
	const mutation = useAdminMutation();
	return (
		<DialogTrigger
			isOpen={open}
			onOpenChange={value => {
				if (!mutation.pending && !secret) setOpen(value);
			}}
		>
			<Button variant="filled" static>
				<Plus aria-hidden size={16} />
				New invite
			</Button>
			<Popover
				placement="bottom end"
				offset={8}
				isKeyboardDismissDisabled={mutation.pending || Boolean(secret)}
				shouldCloseOnInteractOutside={() => !mutation.pending && !secret}
				className="z-50 w-80 max-w-[calc(100vw-32px)] rounded-xl border border-divider/30 bg-card p-4 text-highlight shadow-floating"
			>
				<Dialog aria-label="Create invite" className="space-y-4 outline-none">
					{secret ? (
						<>
							<p className="text-pretty text-sm text-muted-foreground">
								Copy this link now. It is only shown once.
							</p>
							<TextField
								label="Registration link"
								value={secret}
								isReadOnly
								inputProps={{ onFocus: event => event.target.select() }}
							/>
							<div className="flex justify-end gap-2">
								<Button
									onPress={() =>
										void copyText(secret).then(
											() => toast.success('Invite link copied.'),
											() => toast.error('Select and copy the link manually.')
										)
									}
								>
									Copy link
								</Button>
								<Button
									variant="filled"
									isDisabled={mutation.pending}
									onPress={() => {
										setSecret(null);
										setOpen(false);
									}}
								>
									Done
								</Button>
							</div>
						</>
					) : (
						<form
							className="space-y-4"
							onSubmit={event => {
								event.preventDefault();
								void mutation.run(async () => {
									const result = requireSuccess(
										await openAPIClient.POST('/api/v1/invites', {
											body: {
												expiresAt:
													days === 'never'
														? null
														: new Date(Date.now() + Number(days) * 86_400_000).toISOString()
											}
										})
									);
									setSecret(
										`${window.location.origin}/auth/register?invite=${encodeURIComponent(result.inviteCode)}`
									);
								}, 'Invite created.');
							}}
						>
							<Select
								label="Expires after"
								selectedKey={days}
								isDisabled={mutation.pending}
								onSelectionChange={key => {
									if (durations.some(item => item.id === key)) setDays(String(key));
								}}
							>
								<SelectTrigger />
								<SelectList>
									{durations.map(item => (
										<SelectOption id={item.id} key={item.id}>
											{item.label}
										</SelectOption>
									))}
								</SelectList>
							</Select>
							{mutation.error && (
								<p role="alert" className="text-sm text-base-sunset-400">
									{mutation.error}
								</p>
							)}
							<div className="flex justify-end">
								<Button type="submit" variant="filled" isDisabled={mutation.pending}>
									{mutation.pending ? 'Creating…' : 'Create invite'}
								</Button>
							</div>
						</form>
					)}
				</Dialog>
			</Popover>
		</DialogTrigger>
	);
}
