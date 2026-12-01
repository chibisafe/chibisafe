import { ThemeColorPicker } from '@/components/style/ThemeColorPicker';
import { type Color, Label, Radio, RadioGroup, parseColor } from 'react-aria-components';

export function ThemeColorOptions({
	label,
	value,
	onChange,
	presets
}: {
	readonly label: string;
	readonly value: Color;
	readonly onChange: (color: Color) => void;
	readonly presets: readonly { name: string; color: string }[];
}) {
	const hex = value.toString('hex');
	const selected = presets.find(preset => parseColor(preset.color).toString('hex') === hex);
	return (
		<div className="flex flex-wrap items-center gap-2">
			<RadioGroup
				value={selected?.color ?? ''}
				onChange={color => onChange(parseColor(color).toFormat('hsb'))}
				orientation="horizontal"
				className="flex flex-wrap items-center gap-2"
			>
				<Label className="w-16 text-xs text-default">{label}</Label>
				<div className="flex flex-wrap gap-1">
					{presets.map(option => (
						<Radio
							key={option.name}
							value={option.color}
							className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-transparent px-3 text-xs text-default outline-offset-2 data-[selected]:border-white/20 data-[selected]:bg-white/5 data-[selected]:text-highlight data-[focus-visible]:outline-2 data-[focus-visible]:outline-white hover:bg-white/5"
						>
							<span
								aria-hidden="true"
								className="size-3 rounded-full shadow-[0_0_0_1px_#ffffff30]"
								style={{ backgroundColor: option.color }}
							/>
							{option.name}
						</Radio>
					))}
				</div>
			</RadioGroup>
			<ThemeColorPicker label={label} value={value} onChange={onChange} isCustom={!selected} />
			<output aria-live="off" className="font-mono text-xs text-default">
				{hex}
			</output>
		</div>
	);
}
