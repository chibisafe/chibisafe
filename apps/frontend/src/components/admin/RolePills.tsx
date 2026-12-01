import type { components } from '@/utils/openapiSchema';

export function RolePills({ roles }: { readonly roles: readonly components['schemas']['RoleSummary'][] }) {
	if (!roles.length) return <p className="text-sm text-muted-foreground">No roles assigned.</p>;

	return (
		<ul aria-label="Assigned roles" className="flex flex-wrap gap-2">
			{roles.map(role => (
				<li
					key={role.uuid}
					className="max-w-full rounded-md bg-accent/10 px-3 py-2 text-sm whitespace-normal text-accent [overflow-wrap:anywhere]"
				>
					{role.name}
				</li>
			))}
		</ul>
	);
}
