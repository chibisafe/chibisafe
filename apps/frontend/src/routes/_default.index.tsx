import { HomeUploader } from '@/components/HomeUploader';
import { SiteLogo } from '@/components/SiteLogo';
import { UploadQueue } from '@/components/library/UploadQueue';
import { Link } from '@/components/ui/Link';
import { UploadQueueProvider } from '@/hooks/useUploadQueue';
import { useViewer } from '@/hooks/useViewer';
import { openAPIServer } from '@/lib/openAPIServer';
import { PUBLIC_INDEX } from '@/utils/crawling';
import { sharingMetadata, staticSharingImage } from '@/utils/sharingMetadata';
import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { ArrowRight, Blocks, CodeXml, Container, Link2, Tags, Upload, Users } from 'lucide-react';
import type { ReactNode } from 'react';

const homeSettings = createServerFn().handler(async () => {
	try {
		const { data } = await openAPIServer.GET('/api/v1/settings');
		return {
			minimalist: data?.useMinimalHomepage?.value === true,
			maxSize: data?.uploadMaxSize?.value,
			guestEnabled: data?.anonymousUploadsEnabled?.value
		};
	} catch {
		// The public homepage is available even if instance settings cannot be loaded.
	}
	return null;
});

export const Route = createFileRoute('/_default/')({
	loader: () => homeSettings(),
	head: ({ match }) => {
		const metadata = sharingMetadata({
			title: 'chibisafe | A home for your files',
			url: `${match.context.siteOrigin}/`,
			image: staticSharingImage(match.context.siteOrigin)
		});
		return {
			...metadata,
			meta: [{ name: 'robots', content: PUBLIC_INDEX }, ...metadata.meta]
		};
	},
	component: Home
});

const communityLinks = [
	{ label: 'GitHub', href: 'https://github.com/chibisafe/chibisafe' },
	{ label: 'Discord', href: 'https://discord.gg/5g6vgwn' },
	{ label: 'Patreon', href: 'https://patreon.com/pitu' }
];

const features = [
	{
		icon: Upload,
		title: 'Drop it. Keep it.',
		description:
			'Images, videos, documents, and everything in between. Drop your files into your library and keep creating.'
	},
	{
		icon: Tags,
		title: 'A little more organized.',
		description:
			'Bring related files together in folders. Add tags to find the right thing, even when it belongs in more than one place.'
	},
	{
		icon: Link2,
		title: 'Good things are shared.',
		description: 'Send a file link or share a folder. Give your files a home, then let them go places.'
	},
	{
		icon: Blocks,
		title: 'Big files. Small chunks.',
		description:
			'Chunked uploads split large files into manageable pieces, with progress and retries to keep things moving.'
	},
	{
		icon: Container,
		title: 'Your server. Your rules.',
		description:
			'Run your own instance with Docker. Keep your files on infrastructure you control and make chibisafe your own.'
	},
	{
		icon: Users,
		title: 'Room for everyone.',
		description:
			'Invite your people and manage users, permissions, and storage quotas from one administration dashboard.'
	}
];

function Home() {
	const viewer = useViewer();
	const settings = Route.useLoaderData();
	const minimalist = settings?.minimalist ?? false;
	const uploader = viewer?.permissions.canUploadFiles ? (
		<HomeUploader maxSize={settings?.maxSize} minimalist={minimalist} />
	) : !viewer && settings?.guestEnabled === true ? (
		<UploadQueueProvider guest>
			<HomeUploader guest maxSize={settings.maxSize} minimalist={minimalist} />
			<UploadQueue guest />
		</UploadQueueProvider>
	) : null;
	const minimalistContent = uploader ? (
		<div className="w-full max-w-160">{uploader}</div>
	) : !viewer && settings?.guestEnabled === false ? (
		<div className="max-w-sm text-center">
			<h1 className="text-balance text-xl font-semibold text-highlight">Got files to drop?</h1>
			<p className="mt-2 text-pretty text-sm leading-relaxed text-default">
				This chibisafe instance doesn’t allow anonymous uploads. Sign in to add files to your library.
			</p>
		</div>
	) : null;
	return (
		<div
			className={`relative isolate mx-auto w-full max-w-7xl px-2 antialiased sm:px-6 lg:px-10${minimalist ? ' flex flex-1 flex-col' : ''}`}
		>
			<header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4 sm:py-6">
				<Link href="/" variant="unset" aria-label="chibisafe home" className="flex min-h-11 items-center gap-3">
					<SiteLogo className="size-10" />
					<span className="text-xl font-semibold tracking-tight">chibisafe</span>
				</Link>
				<nav aria-label="Main navigation" className="contents">
					<div className="order-last flex basis-full items-center gap-6 sm:order-none sm:ml-auto sm:basis-auto">
						{communityLinks.map(({ label, href }) => (
							<Link
								key={label}
								href={href}
								target="_blank"
								rel="noopener noreferrer"
								variant="unset"
								className="flex min-h-11 items-center text-sm text-default hover:text-highlight"
							>
								{label}
							</Link>
						))}
					</div>
					<Link
						href="/dashboard"
						variant="unset"
						className="flex min-h-11 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 text-sm font-medium hover:bg-white/10"
					>
						{viewer ? 'Dashboard' : 'Sign in'}
						<ArrowRight aria-hidden className="size-4" />
					</Link>
				</nav>
			</header>
			<main className={minimalist ? 'grid flex-1 place-items-center px-2 py-8 sm:py-12' : undefined}>
				{minimalist ? minimalistContent : <HomeLanding uploader={uploader} />}
			</main>
			<footer className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-white/10 py-7 text-xs">
				<p className="flex flex-wrap items-center gap-x-1 text-default">
					Built with{' '}
					<span role="img" aria-label="love">
						❤️
					</span>{' '}
					by{' '}
					<Link
						href="https://github.com/pitu"
						target="_blank"
						rel="noopener noreferrer"
						variant="unset"
						className="inline-flex min-h-11 items-center text-highlight hover:text-accent"
					>
						Pitu
					</Link>
					and{' '}
					<Link
						href="https://github.com/icrawl"
						target="_blank"
						rel="noopener noreferrer"
						variant="unset"
						className="inline-flex min-h-11 items-center text-highlight hover:text-accent"
					>
						Crawl
					</Link>
				</p>
				<nav aria-label="Community" className="flex flex-wrap gap-x-6">
					{communityLinks.map(({ label, href }) => (
						<Link
							key={label}
							href={href}
							target="_blank"
							rel="noopener noreferrer"
							variant="unset"
							className="flex min-h-11 items-center text-default hover:text-highlight"
						>
							{label}
						</Link>
					))}
				</nav>
			</footer>
		</div>
	);
}

function HomeLanding({ uploader }: { readonly uploader: ReactNode }) {
	return (
		<>
			<section
				className={`relative isolate grid items-center lg:grid-cols-[1.35fr_1fr] ${uploader ? 'gap-8 py-8 sm:gap-12 sm:py-16 lg:py-24' : 'gap-12 py-16 sm:py-24 lg:py-28'}`}
			>
				<div>
					<p className="mb-6 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
						Open source. Self hosted. Yours.
					</p>
					<h1 className="text-balance text-4xl font-semibold leading-[1.12] tracking-[-0.045em] sm:text-5xl xl:text-6xl">
						<span className="font-semibold text-accent">chibisafe</span> is a beautiful home for all your
						files.
					</h1>
					<p className="mt-7 max-w-lg text-pretty text-base leading-relaxed text-default sm:text-lg">
						A fast, open-source vault to upload, organize, and share anything you want to keep. Self hosted,
						built around your files, and ready to make your corner of the cloud feel like home.
					</p>
					{!uploader && (
						<div className="mt-9 flex flex-wrap items-center gap-4">
							<Link
								href="/dashboard"
								variant="unset"
								className="flex min-h-12 items-center gap-3 rounded-lg bg-accent px-5 text-sm font-medium text-background transition-colors hover:bg-accent-hover [&_svg_*]:text-background"
							>
								Open your dashboard
								<ArrowRight aria-hidden className="size-4" />
							</Link>
							<Link
								href="https://github.com/chibisafe/chibisafe"
								target="_blank"
								rel="noopener noreferrer"
								variant="unset"
								className="flex min-h-12 items-center gap-2 px-2 text-sm text-default hover:text-highlight"
							>
								<CodeXml aria-hidden className="size-4" />
								Explore the source
							</Link>
						</div>
					)}
				</div>
				{uploader ?? (
					<div className="relative isolate order-first mx-auto flex aspect-square w-full max-w-72 items-center justify-center sm:max-w-sm lg:order-none lg:max-w-md">
						<div
							aria-hidden
							className="pointer-events-none absolute inset-[-8%] -z-10 rounded-full bg-[radial-gradient(ellipse_at_center,color-mix(in_srgb,var(--color-accent)_14%,transparent)_0%,color-mix(in_srgb,var(--color-accent)_5%,transparent)_40%,transparent_70%)]"
						/>
						<SiteLogo
							className="h-auto w-4/5"
							defaultClassName="-rotate-6 drop-shadow-[0_24px_32px_rgba(0,0,0,0.3)]"
						/>
					</div>
				)}
			</section>
			<section
				aria-label="Made for your everyday files"
				className="grid gap-x-10 gap-y-12 border-t border-white/10 py-12 sm:grid-cols-2 sm:py-16 lg:grid-cols-3 lg:gap-y-14"
			>
				{features.map(({ icon: Icon, title, description }) => (
					<article key={title}>
						<Icon aria-hidden className="mb-5 size-6 text-accent" strokeWidth={1.5} />
						<h2 className="text-balance text-lg font-semibold">{title}</h2>
						<p className="mt-3 text-pretty text-sm leading-7 text-default">{description}</p>
					</article>
				))}
			</section>
			<section
				aria-labelledby="open-source-heading"
				className="flex flex-col gap-7 border-t border-white/10 py-12 sm:py-16 lg:flex-row lg:items-center lg:justify-between lg:gap-16"
			>
				<div className="max-w-2xl">
					<p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
						Made to be yours
					</p>
					<h2
						id="open-source-heading"
						className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl"
					>
						Open source. Open possibilities.
					</h2>
					<p className="mt-4 text-pretty text-sm leading-7 text-default">
						Read the code, host it yourself, or help shape what comes next. chibisafe is built in the open
						by people who care about having a place of their own for their files.
					</p>
				</div>
				<Link
					href="https://github.com/chibisafe/chibisafe"
					target="_blank"
					rel="noopener noreferrer"
					variant="unset"
					className="flex min-h-12 w-fit shrink-0 items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-5 text-sm hover:bg-white/10"
				>
					<CodeXml aria-hidden className="size-5" />
					Find us on GitHub
					<ArrowRight aria-hidden className="size-4" />
				</Link>
			</section>
		</>
	);
}
