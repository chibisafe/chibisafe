'use client';

import { UploadFilesButton } from '@/components/UploadFilesButton';
import { Button } from '@/components/ui/Button';
import { ButtonGroup } from '@/components/ui/ButtonGroup';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { TextField } from '@/components/ui/TextField';
import { Tooltip, TooltipContent } from '@/components/ui/Tooltip';
import { type FileSort, type FileView, fileSortOptions } from '@/utils/filesBrowser';
import { ArrowDownUp, ChevronDown, LayoutGrid, List, Search } from 'lucide-react';
import type { ReactNode } from 'react';

export function UploadsToolbar({
	search,
	onSearchChange,
	sort,
	onSortChange,
	view,
	onViewChange,
	folderUuid,
	tagUuid,
	children,
	canUpload = true,
	showUpload = true,
	showSearch = true
}: {
	readonly children?: ReactNode;
	readonly folderUuid?: string;
	readonly tagUuid?: string;
	readonly canUpload?: boolean;
	readonly showSearch?: boolean;
	readonly showUpload?: boolean;
	readonly search: string;
	readonly onSearchChange: (value: string) => void;
	readonly sort: FileSort;
	readonly onSortChange: (value: FileSort) => void;
	readonly view: FileView;
	readonly onViewChange: (value: FileView) => void;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2 overflow-x-auto pb-1 sm:gap-3 md:flex-nowrap">
			{showSearch && (
				<TextField
					aria-label="Search files"
					placeholder="Search files…"
					type="search"
					prefix={<Search aria-hidden data-slot="icon" />}
					isClearable
					value={search}
					onChange={onSearchChange}
					className="min-w-32 flex-1 max-md:basis-full"
				/>
			)}
			<div className="flex items-center gap-2 sm:gap-3">
				<Menu respectScreen={false}>
					<MenuTrigger
						aria-label={`Sort files: ${fileSortOptions.find(option => option.id === sort)?.label}`}
						className="shrink-0 justify-between whitespace-nowrap max-sm:size-11 max-sm:justify-center max-sm:p-0"
						static
					>
						<ArrowDownUp aria-hidden data-slot="icon" />
						<span className="hidden xl:inline">
							{fileSortOptions.find(option => option.id === sort)?.label}
						</span>
						<ChevronDown aria-hidden className="hidden sm:block" data-slot="icon" />
					</MenuTrigger>
					<MenuContent
						aria-label="Sort files"
						classNames={{ popover: 'rounded-xl border-white/10 bg-card dark:bg-card shadow-floating' }}
						selectionMode="single"
						selectedKeys={[sort]}
						disallowEmptySelection
						onAction={key => {
							const option = fileSortOptions.find(option => option.id === key);
							if (option) onSortChange(option.id);
						}}
					>
						{fileSortOptions.map(option => (
							<MenuItem
								key={option.id}
								id={option.id}
								shouldCloseOnSelect
								className="rounded-lg bg-transparent dark:bg-transparent text-highlight dark:text-highlight hover:bg-white/5 dark:hover:bg-white/5 focus-visible:bg-white/5 dark:focus-visible:bg-white/5 [&>[data-slot=checked-icon]]:bg-accent [&_[data-slot=checked-icon]>svg]:text-base-neutral-900"
							>
								{option.label}
							</MenuItem>
						))}
					</MenuContent>
				</Menu>
				<ButtonGroup aria-label="File view">
					{(
						[
							{ id: 'masonry', label: 'Masonry view', icon: LayoutGrid },
							{ id: 'list', label: 'List view', icon: List }
						] as const
					).map(({ id, label, icon: Icon }) => (
						<Tooltip key={id} delay={250}>
							<Button
								aria-label={label}
								aria-pressed={view === id}
								size="icon"
								static
								variant="outline"
								className={
									view === id
										? 'z-10 bg-accent/10 text-accent ring-1 ring-inset ring-accent/70'
										: 'text-default'
								}
								onPress={() => onViewChange(id)}
							>
								<Icon aria-hidden data-slot="icon" />
							</Button>
							<TooltipContent>{label}</TooltipContent>
						</Tooltip>
					))}
				</ButtonGroup>
			</div>
			<div className="ml-auto flex items-center gap-2 sm:gap-3">
				{children}
				{showUpload && <UploadFilesButton isDisabled={!canUpload} folderUuid={folderUuid} tagUuid={tagUuid} />}
			</div>
		</div>
	);
}
