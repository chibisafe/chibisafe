import { Skeleton } from '@/components/Skeleton';
import { Pagination } from '@/components/library/Pagination';
import { ThemeColorOptions } from '@/components/style/ThemeColorOptions';
import { BreadcrumbItem, Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { Button } from '@/components/ui/Button';
import { ButtonGroup } from '@/components/ui/ButtonGroup';
import { Checkbox, CheckboxGroup } from '@/components/ui/Checkbox';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { Modal, ModalBody, ModalClose, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/Modal';
import { NumberField } from '@/components/ui/NumberField';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/Sheet';
import { Switch } from '@/components/ui/Switch';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/Table';
import { TextField } from '@/components/ui/TextField';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/Tooltip';
import { DownloadIcon, FolderPlusIcon, SearchIcon, Settings2Icon, UploadIcon } from 'lucide-react';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Dialog, DialogTrigger, FileTrigger, Form, Heading, Popover, parseColor } from 'react-aria-components';

const accents = [
	{ name: 'Tangerine', color: '#f9c14b', hover: '#fad078' },
	{ name: 'Ivory', color: '#eee8dc', hover: '#fffaf0' },
	{ name: 'White', color: '#f4f4f5', hover: '#ffffff' },
	{ name: 'Sage', color: '#b9d5bb', hover: '#d0e5d1' },
	{ name: 'Sky', color: '#a8ccf0', hover: '#c4dff8' },
	{ name: 'Lilac', color: '#c9baf0', hover: '#ded3fa' }
];

const defaultSurfaces = {
	canvas: parseColor('#101114').toFormat('hsb'),
	surface: parseColor('hsl(240, 8%, 10%)').toFormat('hsb'),
	control: parseColor('hsl(240, 8%, 12%)').toFormat('hsb')
};

const surfacePresets = {
	canvas: [
		{ name: 'Original', color: 'hsl(240, 8%, 9%)' },
		{ name: 'Ink', color: '#101114' },
		{ name: 'Graphite', color: '#191b20' },
		{ name: 'Slate', color: '#171d27' },
		{ name: 'Warm', color: '#201c1a' }
	],
	surface: [
		{ name: 'Original', color: 'hsl(240, 8%, 10%)' },
		{ name: 'Ink', color: '#1b1d22' },
		{ name: 'Graphite', color: '#272a30' },
		{ name: 'Slate', color: '#242d3b' },
		{ name: 'Warm', color: '#302925' }
	],
	control: [
		{ name: 'Original', color: 'hsl(240, 8%, 12%)' },
		{ name: 'Ink', color: '#14161a' },
		{ name: 'Graphite', color: '#32363e' },
		{ name: 'Slate', color: '#303d50' },
		{ name: 'Warm', color: '#3b322c' }
	]
};

function Specimen({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section className="grid gap-6 border-t border-white/8 py-10 lg:grid-cols-[200px_1fr] lg:gap-12">
			<h2 className="text-balance text-lg tracking-tight">{title}</h2>
			<div className="card min-w-0 p-6 sm:p-8">{children}</div>
		</section>
	);
}

export function StylePage() {
	const [surfaces, setSurfaces] = useState(defaultSurfaces);
	const [accentColor, setAccentColor] = useState(parseColor('#a8ccf0').toFormat('hsb'));
	const accentHex = accentColor.toString('hex');
	const accent = accents.find(item => item.color.toLowerCase() === accentHex.toLowerCase());
	const themeStyle: CSSProperties & Record<`--${string}`, string> = {
		'--color-background': surfaces.canvas.toString('hex'),
		'--color-card': surfaces.surface.toString('hex'),
		'--color-input': surfaces.control.toString('hex'),
		'--color-accent': accentHex,
		'--color-accent-hover': accent?.hover ?? `color-mix(in srgb, ${accentHex} 80%, white)`,
		'--ui-accent-ring': `${accentHex}18`
	};
	const [message, setMessage] = useState('');
	const [search, setSearch] = useState('');
	const [privateUpload, setPrivateUpload] = useState(true);
	const [copyLink, setCopyLink] = useState(false);
	const [folderName, setFolderName] = useState('');
	const [submitted, setSubmitted] = useState(false);
	const [page, setPage] = useState(0);
	const folderError = submitted && !folderName.trim() ? 'Folder name is required.' : undefined;

	return (
		<div style={themeStyle} className="min-h-dvh bg-background">
			<main className="mx-auto max-w-6xl px-6 pb-12 pt-10 sm:px-10">
				<header className="mb-10">
					<h1 className="text-balance text-3xl tracking-tight">System design</h1>
				</header>

				<div className="mb-8 flex flex-col gap-2 rounded-xl border border-white/10 bg-[#19191c] p-3">
					<ThemeColorOptions label="Accent" value={accentColor} onChange={setAccentColor} presets={accents} />
					{(['canvas', 'surface', 'control'] as const).map(role => (
						<ThemeColorOptions
							key={role}
							label={role[0].toUpperCase() + role.slice(1)}
							value={surfaces[role]}
							onChange={color => setSurfaces(current => ({ ...current, [role]: color }))}
							presets={surfacePresets[role]}
						/>
					))}
					<Button
						className="self-start"
						variant="discreet"
						onPress={() => {
							setSurfaces(defaultSurfaces);
							setAccentColor(parseColor('#a8ccf0').toFormat('hsb'));
						}}
					>
						Reset palette
					</Button>
				</div>

				<div className="mb-10 flex flex-wrap gap-x-8 gap-y-4" aria-label="Interface palette">
					{[
						['Canvas', 'bg-background'],
						['Surface', 'bg-card'],
						['Control', 'bg-input'],
						['Accent', 'bg-accent'],
						['Error', 'bg-base-sunset-400']
					].map(([name, color]) => (
						<div key={name} className="flex items-center gap-2.5 text-xs text-default">
							<span className={`size-5 rounded-md shadow-[inset_0_0_0_1px_#ffffff20] ${color}`} />
							{name}
						</div>
					))}
				</div>

				<Specimen title="Actions">
					<div className="flex flex-wrap items-center gap-3">
						<Button variant="filled" onPress={() => setMessage('Primary action pressed.')}>
							<UploadIcon aria-hidden="true" data-slot="icon" /> Upload files
						</Button>
						<Button onPress={() => setMessage('Secondary action pressed.')}>
							<FolderPlusIcon aria-hidden="true" data-slot="icon" /> New folder
						</Button>
						<Button variant="discreet" onPress={() => setMessage('Changes cancelled.')}>
							Cancel
						</Button>
						<Button
							variant="discreet"
							isDestructive
							onPress={() => setMessage('Delete preview only. No files were deleted.')}
						>
							Delete
						</Button>
					</div>
					<div className="mt-8 flex flex-wrap items-center gap-3 border-t border-white/6 pt-6">
						<Button isDisabled>Unavailable</Button>
						<Button variant="filled" isPending>
							Uploading…
						</Button>
						<Button
							size="icon"
							aria-label="Download sample"
							onPress={() => setMessage('Download action pressed.')}
						>
							<DownloadIcon aria-hidden="true" data-slot="icon" />
						</Button>
						<span className="text-xs text-default">Disabled, pending, and icon-only</span>
					</div>
				</Specimen>

				<Specimen title="Upload actions">
					<div className="flex flex-wrap items-center gap-5">
						<ButtonGroup aria-label="Upload actions">
							<FileTrigger
								allowsMultiple
								onSelect={files => {
									if (files?.length)
										setMessage(
											`${files.length} file(s) selected. Preview only; nothing was uploaded.`
										);
								}}
							>
								<Button static variant="filled">
									<UploadIcon aria-hidden="true" data-slot="icon" />
									Upload files
								</Button>
							</FileTrigger>
							<DialogTrigger>
								<Button static variant="filled" size="icon" aria-label="Upload options">
									<Settings2Icon aria-hidden="true" data-slot="icon" />
								</Button>
								<Popover
									style={themeStyle}
									placement="bottom end"
									offset={8}
									className="max-w-[calc(100vw-32px)] rounded-2xl bg-card p-5 shadow-[0_0_0_1px_#ffffff18,0_12px_32px_#00000060]"
								>
									<Dialog className="outline-none">
										<Heading slot="title" className="mb-3 text-sm">
											Upload options
										</Heading>
										<div className="flex flex-col gap-1">
											<Switch isSelected={privateUpload} onChange={setPrivateUpload}>
												Keep files private
											</Switch>
											<Switch isSelected={copyLink} onChange={setCopyLink}>
												Copy link after upload
											</Switch>
										</div>
										<p className="mt-3 text-xs text-default">
											Preview settings for this session only.
										</p>
									</Dialog>
								</Popover>
							</DialogTrigger>
						</ButtonGroup>
						<p className="text-sm text-default">
							{privateUpload ? 'Private files' : 'Public files'} ·{' '}
							{copyLink ? 'Copy link on' : 'Copy link off'}
						</p>
					</div>
					<p className="mt-6 text-xs leading-relaxed text-default">
						Local preview. Selected files are not uploaded.
					</p>
				</Specimen>

				<Specimen title="Text & input">
					<div className="grid gap-6 sm:grid-cols-2">
						<TextField
							label="Search files"
							placeholder="Name, extension, or tag"
							value={search}
							onChange={setSearch}
							isClearable
							prefix={<SearchIcon aria-hidden="true" data-slot="icon" />}
							description={search ? `Search: ${search}` : 'Search by name, extension, or tag.'}
						/>
						<TextField
							label="Password"
							defaultValue="chibisafe"
							isRevealable
							description="Password visibility toggle."
						/>
						<TextField
							label="Instance address"
							defaultValue="files.chibisafe.app"
							isDisabled
							description="Managed by your instance administrator."
						/>
						<Form
							onSubmit={event => {
								event.preventDefault();
								setSubmitted(true);
								if (folderName.trim())
									setMessage(`Folder “${folderName.trim()}” created in preview only.`);
							}}
							className="flex flex-col gap-3"
						>
							<TextField
								label="Folder name"
								placeholder="e.g. Summer archives"
								value={folderName}
								onChange={setFolderName}
								errorMessage={folderError}
								description="Submit empty to try the error state."
							/>
							<Button type="submit" className="self-start">
								Create folder
							</Button>
						</Form>
					</div>
				</Specimen>

				<Specimen title="Preferences">
					<div className="flex max-w-md flex-col gap-3">
						<Switch isSelected={privateUpload} onChange={setPrivateUpload}>
							Keep files private by default
						</Switch>
						<Switch isSelected={copyLink} onChange={setCopyLink}>
							Copy link after upload
						</Switch>
						<Switch isDisabled>Allow anonymous uploads</Switch>
					</div>
				</Specimen>

				<Specimen title="Selection & numbers">
					<div className="grid gap-6 sm:grid-cols-2">
						<CheckboxGroup label="File permissions" defaultValue={['download']}>
							<Checkbox value="download">Allow downloads</Checkbox>
							<Checkbox value="share">Allow sharing</Checkbox>
							<Checkbox value="delete" isDisabled>
								Allow deletion
							</Checkbox>
						</CheckboxGroup>
						<div className="flex flex-col gap-2">
							<Checkbox isIndeterminate>Partially selected</Checkbox>
							<Checkbox defaultSelected isDisabled>
								Selected, disabled
							</Checkbox>
							<Checkbox isInvalid>Invalid selection</Checkbox>
						</div>
						<Select label="File type" defaultSelectedKey="all">
							<SelectTrigger />
							<SelectList style={themeStyle}>
								<SelectOption id="all">All files</SelectOption>
								<SelectOption id="images">Images</SelectOption>
								<SelectOption id="videos">Videos</SelectOption>
							</SelectList>
						</Select>
						<NumberField label="Upload limit (MB)" defaultValue={100} minValue={1} maxValue={1000} />
					</div>
				</Specimen>

				<Specimen title="Table selection">
					<Table
						aria-label="Sample files"
						selectionMode="multiple"
						selectionBehavior="toggle"
						defaultSelectedKeys={['photo']}
					>
						<TableHeader>
							<TableColumn isRowHeader>Name</TableColumn>
							<TableColumn>Type</TableColumn>
							<TableColumn>Size</TableColumn>
						</TableHeader>
						<TableBody>
							<TableRow id="photo">
								<TableCell>photo.jpg</TableCell>
								<TableCell>Image</TableCell>
								<TableCell>2.4 MB</TableCell>
							</TableRow>
							<TableRow id="video">
								<TableCell>video.mp4</TableCell>
								<TableCell>Video</TableCell>
								<TableCell>18.6 MB</TableCell>
							</TableRow>
							<TableRow id="archive">
								<TableCell>archive.zip</TableCell>
								<TableCell>Archive</TableCell>
								<TableCell>6.1 MB</TableCell>
							</TableRow>
						</TableBody>
					</Table>
				</Specimen>

				<Specimen title="Menus & overlays">
					<div className="flex flex-wrap items-center gap-3">
						<Menu respectScreen={false}>
							<MenuTrigger>File actions</MenuTrigger>
							<MenuContent aria-label="Sample file actions" style={themeStyle}>
								<MenuItem onAction={() => setMessage('Copy link selected.')}>Copy link</MenuItem>
								<MenuItem onAction={() => setMessage('Download selected.')}>Download</MenuItem>
								<MenuItem isDisabled>Move to folder</MenuItem>
								<MenuItem
									isDestructive
									onAction={() => setMessage('Delete selected. No files were deleted.')}
								>
									Delete
								</MenuItem>
							</MenuContent>
						</Menu>
						<Modal>
							<Button>Open dialog</Button>
							<ModalContent aria-label="Delete file" style={themeStyle} size="sm">
								{({ close }) => (
									<>
										<ModalHeader title="Delete file" />
										<ModalBody>
											<p className="text-sm text-default">
												Delete photo.jpg? This is a local preview.
											</p>
										</ModalBody>
										<ModalFooter>
											<ModalClose>Cancel</ModalClose>
											<Button
												isDestructive
												onPress={() => {
													setMessage('Delete confirmed. No files were deleted.');
													close();
												}}
											>
												Delete
											</Button>
										</ModalFooter>
									</>
								)}
							</ModalContent>
						</Modal>
						<Sheet>
							<Button>Open sheet</Button>
							<SheetContent aria-label="Preview preferences" style={themeStyle}>
								<SheetHeader title="Preferences" />
								<SheetBody>
									<Switch isSelected={privateUpload} onChange={setPrivateUpload}>
										Keep files private
									</Switch>
									<Switch isSelected={copyLink} onChange={setCopyLink}>
										Copy link after upload
									</Switch>
								</SheetBody>
								<SheetFooter>
									<SheetClose>Done</SheetClose>
								</SheetFooter>
							</SheetContent>
						</Sheet>
						<Tooltip>
							<TooltipTrigger
								size="icon"
								aria-label="Download file"
								onPress={() => setMessage('Download action pressed.')}
							>
								<DownloadIcon aria-hidden data-slot="icon" />
							</TooltipTrigger>
							<TooltipContent>Download file</TooltipContent>
						</Tooltip>
					</div>
				</Specimen>

				<Specimen title="Navigation">
					<div className="flex flex-col gap-6">
						<Breadcrumbs aria-label="Sample folder path">
							<BreadcrumbItem href="/folders">Folders</BreadcrumbItem>
							<BreadcrumbItem>Photos</BreadcrumbItem>
						</Breadcrumbs>
						<Pagination page={page} count={125} onChange={setPage} label="Sample pagination" />
					</div>
				</Specimen>

				<Specimen title="Loading & empty states">
					<div className="flex flex-col gap-8">
						<div aria-label="Loading files" className="flex items-center gap-4">
							<Skeleton aria-hidden className="size-16 shrink-0" />
							<div aria-hidden className="flex flex-1 flex-col gap-3">
								<Skeleton className="h-4 w-2/3" />
								<Skeleton className="h-3 w-1/3" />
							</div>
						</div>
						<Table aria-label="Empty file table">
							<TableHeader>
								<TableColumn isRowHeader>Name</TableColumn>
								<TableColumn>Size</TableColumn>
							</TableHeader>
							<TableBody>{[]}</TableBody>
						</Table>
					</div>
				</Specimen>

				<footer className="flex flex-wrap items-center justify-between gap-4 border-t border-white/8 pt-6">
					<output className="text-sm text-default">{message}</output>
				</footer>
			</main>
		</div>
	);
}
