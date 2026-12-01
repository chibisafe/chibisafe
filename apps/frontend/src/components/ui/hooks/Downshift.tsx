'use client';

import type { FolderWithFilesCountAndCoverImage } from '@/store/foldersMasonry';
import { inputStyles } from '@/styles/ui/input';
import { itemStyles } from '@/styles/ui/listbox';
import { FloatingPortal, autoUpdate, useFloating } from '@floating-ui/react';
import { useResizeObserver } from '@react-aria/utils';
import { useCombobox, useMultipleSelection } from 'downshift';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';

type DownshiftItem = Pick<FolderWithFilesCountAndCoverImage, 'uuid' | 'name'> & {
	readonly nearestParent?: Pick<FolderWithFilesCountAndCoverImage, 'name'> | null;
};

type DownshiftProps = {
	readonly items: readonly DownshiftItem[];
	readonly label?: string;
	onSelectionChange(uuids: string[]): void;
	readonly placeholder?: string;
};

export function Downshift(props: DownshiftProps) {
	const [inputValue, setInputValue] = useState('');
	const [selectedItems, setSelectedItems] = useState<DownshiftItem[]>([]);
	const filteredItems = useMemo(
		() =>
			props.items.filter(
				item => !selectedItems.includes(item) && item.name.toLowerCase().startsWith(inputValue.toLowerCase())
			),
		[inputValue, props.items, selectedItems]
	);

	const { refs, floatingStyles, elements, update } = useFloating();

	const containerRef = useRef<HTMLDivElement>(null);
	const [menuWidth, setMenuWidth] = useState<string | null>(null);
	const onResize = () => {
		if (containerRef.current) {
			setMenuWidth(`${containerRef.current.offsetWidth}px`);
		}
	};

	useResizeObserver({
		ref: containerRef,
		onResize
	});

	const { getSelectedItemProps, getDropdownProps, removeSelectedItem } = useMultipleSelection({
		selectedItems,
		onStateChange({ selectedItems: newSelectedItems, type }) {
			// eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
			switch (type) {
				case useMultipleSelection.stateChangeTypes.SelectedItemKeyDownBackspace:
				case useMultipleSelection.stateChangeTypes.SelectedItemKeyDownDelete:
				case useMultipleSelection.stateChangeTypes.DropdownKeyDownBackspace:
				case useMultipleSelection.stateChangeTypes.FunctionRemoveSelectedItem:
					setSelectedItems(newSelectedItems ?? []);
					props.onSelectionChange(newSelectedItems?.map(item => item.uuid) ?? []);
					break;
				default:
					break;
			}
		}
	});

	const { isOpen, getToggleButtonProps, getLabelProps, getMenuProps, getInputProps, highlightedIndex, getItemProps } =
		useCombobox({
			items: filteredItems,
			inputValue,
			selectedItem: null,
			stateReducer(_state, actionAndChanges) {
				const { changes, type } = actionAndChanges;

				// eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
				switch (type) {
					case useCombobox.stateChangeTypes.InputKeyDownEnter:
					case useCombobox.stateChangeTypes.ItemClick:
					case useCombobox.stateChangeTypes.InputBlur:
						return {
							...changes,
							...(changes.selectedItem && { isOpen: false, highlightedIndex: 0 })
						};
					default:
						return changes;
				}
			},
			onStateChange({ inputValue: newInputValue, type, selectedItem: newSelectedItem }) {
				// eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
				switch (type) {
					case useCombobox.stateChangeTypes.InputKeyDownEnter:
					case useCombobox.stateChangeTypes.ItemClick: {
						if (!newSelectedItem) break;
						const nextSelectedItems = [...selectedItems, newSelectedItem];
						setSelectedItems(nextSelectedItems);
						props.onSelectionChange(nextSelectedItems.map(item => item.uuid));
						break;
					}
					case useCombobox.stateChangeTypes.InputChange:
						setInputValue(newInputValue ?? '');
						break;
					case useCombobox.stateChangeTypes.InputBlur:
						setInputValue('');
						break;
					default:
						break;
				}
			}
		});

	useEffect(() => {
		if (isOpen && elements.reference && elements.floating) {
			return autoUpdate(elements.reference, elements.floating, update);
		}

		return () => {};
	}, [isOpen, elements, update]);

	return (
		<div className="flex flex-col gap-1">
			{props.label && (
				// biome-ignore lint/a11y/noLabelWithoutControl: <explanation>
				<label {...getLabelProps()} className="w-fit cursor-default text-sm">
					{props.label}
				</label>
			)}
			<div ref={containerRef}>
				<div
					className={twMerge(
						inputStyles(),
						'flex min-w-0 flex-1 flex-wrap gap-2 outline-0 placeholder:text-neutral-600 md:text-sm dark:placeholder:text-neutral-400',
						'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 dark:has-[:focus-visible]:outline-white'
					)}
					ref={refs.setReference}
				>
					{selectedItems.map((selectedItem, index) => (
						<div
							key={`selected-item-${
								// biome-ignore lint/suspicious/noArrayIndexKey: <explanation>
								index
							}`}
							{...getSelectedItemProps({ selectedItem, index })}
							className="flex place-items-center gap-1 border border-[#121212] bg-white px-1 py-0.5 text-sm md:text-xs dark:border-white dark:bg-[#121212]"
						>
							{selectedItem.name}{' '}
							{selectedItem.nearestParent ? `(${selectedItem.nearestParent.name})` : ''}
							<button
								onClick={event => {
									event.stopPropagation();
									removeSelectedItem(selectedItem);
								}}
								type="button"
							>
								<X aria-hidden size={16} />
							</button>
						</div>
					))}
					<div className="flex grow">
						<input
							{...getInputProps(getDropdownProps({ preventKeyAction: false }))}
							autoCapitalize="off"
							autoComplete="off"
							autoCorrect="off"
							className="min-w-0 flex-1 appearance-none rounded-none outline-0 placeholder:text-neutral-600 dark:placeholder:text-neutral-400"
							data-1p-ignore
							placeholder={props.placeholder}
							spellCheck="false"
						/>
						<button {...getToggleButtonProps()} aria-label="Toggle combobox" type="button">
							{isOpen ? <ChevronUp aria-hidden size={20} /> : <ChevronDown aria-hidden size={20} />}
						</button>
					</div>
				</div>
				<FloatingPortal>
					<div
						className="z-50 w-[--trigger-width]"
						ref={refs.setFloating}
						style={{
							...floatingStyles,
							...({
								'--trigger-width': menuWidth
							} as CSSProperties)
						}}
					>
						<ul
							{...getMenuProps({}, { suppressRefError: true })}
							className={twMerge(
								'border border-[#121212] bg-white dark:border-white dark:bg-[#121212]',
								isOpen && filteredItems.length ? 'block' : 'hidden'
							)}
						>
							{isOpen &&
								filteredItems.map((item, index) => (
									<li
										className={itemStyles({ isFocusVisible: highlightedIndex === index })}
										key={`${item.name}-${index}`}
										{...getItemProps({ item, index })}
									>
										<span id={`downshift-${index}`}>
											{item.name}{' '}
											{item.nearestParent ? (
												<span className="text-xs">({item.nearestParent.name})</span>
											) : (
												''
											)}
										</span>
									</li>
								))}
						</ul>
					</div>
				</FloatingPortal>
			</div>
		</div>
	);
}
