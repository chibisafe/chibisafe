import { Button } from '@/components/ui/Button';
import type { SourceFilters } from '@/utils/fileSource';
import { X } from 'lucide-react';

export function SourceFilterChips({
	value,
	onChange
}: {
	readonly value: SourceFilters;
	readonly onChange: (value: SourceFilters) => void;
}) {
	const chips = [
		{
			key: 'source',
			label: `Source${value.source?.kind === 'exact' ? ' (exact)' : ' contains'}`,
			text: value.source?.value
		},
		{
			key: 'sourceCreator',
			label: `Creator${value.sourceCreator?.kind === 'exact' ? ' (exact)' : ' contains'}`,
			text: value.sourceCreator?.value
		},
		{ key: 'sourceDomain', label: 'Domain', text: value.sourceDomain }
	] as const;
	if (!chips.some(chip => chip.text)) return null;
	return (
		<div aria-label="Active source filters" className="mt-3 flex min-w-0 flex-wrap gap-2">
			{chips
				.filter(chip => chip.text)
				.map(chip => (
					<Button
						key={chip.key}
						static
						className="min-h-11 max-w-full"
						aria-label={`Remove ${chip.label.toLowerCase()} filter: ${chip.text}`}
						onPress={() => onChange({ ...value, [chip.key]: undefined })}
					>
						<span className="truncate text-sm">
							<span className="text-muted-foreground">{chip.label}: </span>
							{chip.text}
						</span>
						<X aria-hidden className="size-3.5 shrink-0" />
					</Button>
				))}
		</div>
	);
}
