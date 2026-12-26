import { saveWebhook } from '@/actions/webhooks';
import { DialogContainer } from '@/components/DialogContainer';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Form } from '@/components/ui/Form';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextArea } from '@/components/ui/TextArea';
import { TextField } from '@/components/ui/TextField';
import { accountError } from '@/utils/account';
import { events, type Webhook, details, providers } from '@/utils/webhooks';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';

export function WebhookDialog({ hook, onSaved }: { hook?: Webhook; onSaved: () => void }) {
	const id = useId();
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [secret, setSecret] = useState<string | null>(null);
	const [error, setError] = useState('');
	function change(next: boolean) {
		if (busy) return;
		setOpen(next);
		setSecret(null);
		setError('');
	}
	async function submit(form: HTMLFormElement, kind: Webhook['kind']) {
		setBusy(true);
		setError('');
		try {
			const key = await saveWebhook(new FormData(form), kind, hook?.id);
			if (key) setSecret(key);
			else {
				setOpen(false);
				toast.success(hook ? 'Webhook updated.' : 'Webhook created.');
			}
			onSaved();
		} catch (err) {
			setError(accountError(err));
		} finally {
			setBusy(false);
		}
	}
	return (
		<DialogContainer
			button={hook ? <Button size="sm">Edit</Button> : 'New webhook'}
			isOpen={open}
			onOpenChange={change}
			title={secret ? 'Save your signing secret' : hook ? 'Edit webhook' : 'New webhook'}
			confirmForm={id}
			confirmText={hook ? 'Save changes' : 'Create webhook'}
			isSubmitting={busy}
			hasConfirmButton={!secret}
			cancelText={secret ? 'Done' : 'Cancel'}
			isDismissable={!secret}
		>
			{secret ? (
				<div className="space-y-4 text-sm">
					<p>Use this secret to verify webhook signatures. You won’t be able to view it again.</p>
					<code className="block select-all break-all rounded-lg bg-background p-3">{secret}</code>
					<Button
						onPress={async () => {
							try {
								await navigator.clipboard.writeText(secret);
								toast.success('Secret copied.');
							} catch {
								toast.error('Select and copy the secret manually.');
							}
						}}
					>
						Copy secret
					</Button>
				</div>
			) : (
				open && <WebhookForm id={id} hook={hook} submit={submit} error={error} />
			)}
		</DialogContainer>
	);
}
function WebhookForm({
	hook,
	id,
	submit,
	error
}: {
	hook: Webhook | undefined;
	id: string;
	submit: (form: HTMLFormElement, kind: Webhook['kind']) => void;
	error: string;
}) {
	const [kind, setKind] = useState<Webhook['kind']>(hook?.kind ?? 'json');
	const provider = providers[kind];
	return (
		<Form
			id={id}
			className="gap-5"
			onSubmit={event => {
				event.preventDefault();
				submit(event.currentTarget, kind);
			}}
		>
			<TextField
				name="name"
				label="Name"
				isRequired
				maxLength={80}
				defaultValue={hook?.name ?? ''}
				placeholder="Upload notifications"
			/>
			{hook ? (
				<p className="text-sm text-muted-foreground wrap-anywhere">
					{provider.label} · {hook.host}
					<br />
					Create a new webhook to change the destination or credentials.
				</p>
			) : (
				<>
					<Select
						label="Destination"
						selectedKey={kind}
						onSelectionChange={key => {
							if (typeof key === 'string' && Object.hasOwn(providers, key))
								setKind(key as Webhook['kind']);
						}}
					>
						<SelectTrigger />
						<SelectList>
							{Object.entries(providers).map(([key, { label }]) => (
								<SelectOption key={key} id={key} textValue={label}>
									{label}
								</SelectOption>
							))}
						</SelectList>
					</Select>
					<div key={kind} className="space-y-3">
						{Object.entries(provider.fields).map(([name, label]) => (
							<TextField
								key={name}
								name={name}
								label={label}
								maxLength={2048}
								isRequired={name !== 'topic'}
								autoComplete="off"
								inputProps={{ 'data-1p-ignore': true, spellCheck: false, autoCapitalize: 'off' }}
								type={name === 'url' ? 'url' : 'text'}
								isRevealable={name === 'token' || (kind === 'pushover' && name === 'recipient')}
								description={
									name === 'url'
										? 'Use public HTTPS on port 443 or an explicitly trusted origin.'
										: undefined
								}
							/>
						))}
						{provider.hint && <p className="text-sm text-muted-foreground">{provider.hint}</p>}
					</div>
				</>
			)}
			<Checkbox name="enabled" defaultSelected={hook?.enabled ?? true} label="Enabled" />
			<Choices label="Events" name="events" options={events} selected={hook?.events ?? []} />
			<Choices label="Include optional data" name="details" options={details} selected={hook?.details ?? []} />
			<TemplateFields kind={kind} template={hook?.template} />
			{error && (
				<p className="text-sm text-red-400" role="alert">
					{error}
				</p>
			)}
		</Form>
	);
}
function Choices({
	name,
	label,
	options,
	selected
}: { name: string; label: string; options: Record<string, string>; selected: string[] }) {
	return (
		<fieldset>
			<legend className="mb-1 text-sm font-semibold text-highlight">{label}</legend>
			<div className="grid sm:grid-cols-2 gap-x-3">
				{Object.entries(options).map(([key, text]) => (
					<Checkbox key={key} name={name} value={key} defaultSelected={selected.includes(key)} label={text} />
				))}
			</div>
		</fieldset>
	);
}
function TemplateFields({ kind, template }: { kind: Webhook['kind']; template: Webhook['template'] }) {
	const [color, setColor] = useState(Boolean(template?.color));
	const [values, setValues] = useState({
		title: template?.title ?? '',
		body: template?.body ?? '',
		payload: JSON.stringify(template?.payload, null, 2) ?? ''
	});
	const last = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
	const [target, setTarget] = useState('body');
	const container = useRef<HTMLDivElement>(null);
	function insert(name: string) {
		const field = last.current?.isConnected ? last.current : container.current?.querySelector('textarea');
		if (!field) return;
		const start = field.selectionStart ?? 0;
		const token = `{{${name}}}`;
		const next = field.value.slice(0, start) + token + field.value.slice(field.selectionEnd ?? start);
		if (field.maxLength >= 0 && next.length > field.maxLength) return;
		setValues({ ...values, [field.name]: next });
		field.focus();
		requestAnimationFrame(() => field.setSelectionRange(start + token.length, start + token.length));
	}
	return (
		<details className="border-t border-white/10 pt-4 text-sm" open={Boolean(template)}>
			<summary className="cursor-pointer font-semibold text-highlight">Customize message</summary>
			<div
				className="mt-4 space-y-4"
				ref={container}
				onFocus={e => {
					const field = e.target;
					if (
						(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
						Object.hasOwn(values, field.name)
					) {
						last.current = field;
						setTarget(field.name);
					}
				}}
			>
				<TextField
					name="title"
					label="Title"
					placeholder="Default event title"
					maxLength={200}
					value={values.title}
					onChange={title => setValues({ ...values, title })}
				/>
				<TextArea
					name="body"
					label="Message"
					placeholder="Default event message"
					maxLength={2000}
					value={values.body}
					onChange={body => setValues({ ...values, body })}
				/>
				{kind === 'json' && (
					<TextArea
						name="payload"
						label="Custom JSON payload"
						description="Replaces the entire JSON body. Use placeholders inside string values only."
						placeholder='{"text":"{{message}}"}'
						value={values.payload}
						onChange={payload => setValues({ ...values, payload })}
					/>
				)}
				<p className="text-muted-foreground">
					Select a field above, then insert a placeholder. Optional data must also be enabled.
				</p>
				<div className="flex flex-wrap gap-1">
					{[
						'title',
						'event',
						'target',
						'id',
						'createdAt',
						...Object.keys(details),
						...(kind === 'json' && target === 'payload' ? ['message'] : [])
					].map(key => (
						<Button key={key} size="xs" onPress={() => insert(key)}>
							{`{{${key}}}`}
						</Button>
					))}
				</div>
				{(kind === 'discord' || kind === 'mattermost') && (
					<div className="flex items-center gap-3">
						<Checkbox label="Custom color" isSelected={color} onChange={setColor} />
						{color && (
							<input
								type="color"
								aria-label="Message color"
								name="color"
								defaultValue={template?.color ?? '#7289da'}
							/>
						)}
					</div>
				)}
			</div>
		</details>
	);
}
