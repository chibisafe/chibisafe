import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import {
	type Color,
	ColorArea,
	ColorField,
	ColorPicker,
	ColorSlider,
	ColorThumb,
	Dialog,
	DialogTrigger,
	Heading,
	Label,
	Popover,
	SliderTrack
} from 'react-aria-components';

const thumbClassName =
	'size-5 rounded-full border-2 border-white shadow-[0_0_0_1px_#00000080] data-[focus-visible]:outline-2 data-[focus-visible]:outline-white data-[focus-visible]:outline-offset-2';

export function ThemeColorPicker({
	label,
	value,
	onChange,
	isCustom
}: {
	readonly isCustom: boolean;
	readonly label: string;
	readonly value: Color;
	readonly onChange: (color: Color) => void;
}) {
	return (
		<ColorPicker value={value} onChange={onChange}>
			<DialogTrigger>
				<Button
					aria-label={`Custom ${label.toLowerCase()} color`}
					aria-pressed={isCustom}
					variant="discreet"
					className="gap-2 border-white/20 px-3 text-xs"
				>
					<span
						aria-hidden="true"
						className="size-4 rounded border border-white/30"
						style={{ background: value.toString('hex') }}
					/>
					Custom
				</Button>
				<Popover
					placement="bottom start"
					offset={8}
					className="z-50 w-64 max-w-[calc(100vw-32px)] rounded-xl border border-white/15 bg-[#202126] p-4 shadow-xl"
				>
					<Dialog className="flex flex-col gap-4 outline-none">
						<Heading slot="title" className="text-sm">
							{label} color
						</Heading>
						<ColorArea
							colorSpace="hsb"
							xChannel="saturation"
							yChannel="brightness"
							className="h-40 w-full rounded-md"
						>
							<ColorThumb className={thumbClassName} />
						</ColorArea>
						<ColorSlider colorSpace="hsb" channel="hue" className="flex flex-col gap-2">
							<Label className="text-xs">Hue</Label>
							<SliderTrack className="h-6 rounded-full">
								<ColorThumb className={thumbClassName} />
							</SliderTrack>
						</ColorSlider>
						<ColorField className="flex flex-col gap-2">
							<Label className="text-xs">Hex</Label>
							<Input className="min-h-11 rounded-md border border-white/25 bg-[#16171a] font-mono focus:ring-2 focus:ring-white/50" />
						</ColorField>
						<Button slot="close">Done</Button>
					</Dialog>
				</Popover>
			</DialogTrigger>
		</ColorPicker>
	);
}
