import { ChibisafeLogo } from '@/components/svg/ChibisafeLogo';
import { EyeOff, Image as ImageIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import satori, { type Font } from 'satori';
import sharp from 'sharp';

export const SHARING_CARD_SIZE = { width: 1200, height: 630 } as const;
const COVER_WIDTH = 540;
const FOREGROUND = '#f6f7fb';
const MUTED = '#909daf';

export type SharingCard =
	| { kind: 'site' }
	| { kind: 'album'; name: string; filesCount: number; isNSFW?: boolean; cover?: Uint8Array };

function imageData(bytes: Uint8Array): string {
	return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}

// All artwork and fonts are local. Rendering never fetches assets or uses system fonts.
const logo = sharp(Buffer.from(renderToStaticMarkup(<ChibisafeLogo />)))
	.png()
	.toBuffer()
	.then(imageData);
const backgrounds = new Map<string, Promise<string>>();

function atmosphericBackground(kind: 'site' | 'album' | 'album-cover'): Buffer {
	// Rasterize the light/texture layer separately: SVG filters are not Satori CSS features.
	const shapes =
		kind === 'site'
			? `<g filter="url(#soft)" opacity=".35"><rect x="-120" y="-95" width="355" height="230" rx="36" fill="#46506c" transform="rotate(-25 80 20)"/><rect x="1040" y="500" width="235" height="270" rx="32" fill="#43465e" transform="rotate(-28 1100 550)"/></g>`
			: kind === 'album'
				? `<g transform="translate(865 55) rotate(12)" opacity=".1"><rect width="370" height="460" rx="48" fill="#344151"/><rect x="42" y="85" width="285" height="310" rx="28" fill="#101923"/><circle cx="248" cy="155" r="28" fill="#536177"/><path d="M42 330 132 220 200 300 258 235 327 330V395H42Z" fill="#425168"/></g>`
				: '';
	return Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><defs><radialGradient id="light"><stop stop-color="${kind === 'site' ? '#283040' : '#303c4b'}"/><stop offset="1" stop-color="#141b23"/></radialGradient><radialGradient id="shade"><stop stop-color="#0c1017" stop-opacity="0"/><stop offset="1" stop-color="#090d14" stop-opacity=".62"/></radialGradient><filter id="soft"><feGaussianBlur stdDeviation="14"/></filter><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter></defs><rect width="1200" height="630" fill="#141b23"/><ellipse cx="220" cy="40" rx="1100" ry="900" fill="url(#light)"/>${shapes}<rect width="1200" height="630" fill="url(#shade)"/><rect width="1200" height="630" filter="url(#grain)" opacity=".025"/></svg>`
	);
}

function Box({ children, style }: { children?: ReactNode; style?: CSSProperties }) {
	return <div style={{ display: 'flex', ...style }}>{children}</div>;
}

function FolderArtwork({ size = 200 }: { size?: number }) {
	return (
		<svg role="img" aria-label="Album" width={size} height={size} viewBox="0 0 200 200" fill="none">
			<defs>
				<linearGradient id="folder" gradientUnits="userSpaceOnUse" x1="20" y1="15" x2="180" y2="185">
					<stop stopColor="#78869b" />
					<stop offset="1" stopColor="#4e5b6e" />
				</linearGradient>
			</defs>
			<path
				d="M15 42C15 28 25 18 39 18H85C96 18 101 23 106 32L112 43H160C175 43 185 53 185 68V157C185 173 175 182 160 182H40C25 182 15 172 15 157Z"
				fill="url(#folder)"
			/>
			<rect x="53" y="77" width="96" height="75" rx="13" fill="#263241" opacity=".7" />
			<circle cx="123" cy="101" r="10" fill="#8998ad" />
			<path d="m57 144 28-32 23 26 13-15 26 29H66C61 152 58 149 57 144Z" fill="#8998ad" />
		</svg>
	);
}

// Reuse the application's icon set. Flatten React's forwardRef icons to SVG assets for Satori.
const fileIcon = `data:image/svg+xml;base64,${Buffer.from(
	renderToStaticMarkup(<ImageIcon color={MUTED} size={38} strokeWidth={1.6} />)
).toString('base64')}`;
const eyeOffIcon = `data:image/svg+xml;base64,${Buffer.from(
	renderToStaticMarkup(<EyeOff color="white" size={37} strokeWidth={1.7} />)
).toString('base64')}`;

function SensitiveBadge({ overCover = false }: { overCover?: boolean }) {
	return (
		<Box
			style={{
				alignItems: 'center',
				gap: 16,
				padding: overCover ? '20px 28px' : '13px 23px',
				borderRadius: 50,
				backgroundColor: overCover ? 'rgba(18, 15, 22, 0.65)' : '#79323f',
				fontSize: 27,
				letterSpacing: 2,
				color: overCover ? '#fff' : '#ffe4e8'
			}}
		>
			{overCover ? (
				<img src={eyeOffIcon} width={37} height={37} alt="" />
			) : (
				<Box
					style={{
						width: 30,
						height: 30,
						borderRadius: 30,
						alignItems: 'center',
						justifyContent: 'center',
						backgroundColor: '#ffd1d8',
						color: '#79323f',
						fontWeight: 600,
						fontSize: 25
					}}
				>
					!
				</Box>
			)}
			NSFW
		</Box>
	);
}

function SiteLayout({ logo, siteName }: { logo: string; siteName: string }) {
	return (
		<Box
			style={{
				width: 1200,
				height: 630,
				flexDirection: 'column',
				alignItems: 'center',
				justifyContent: 'center',
				paddingBottom: 20
			}}
		>
			<img src={logo} width={220} height={230} alt="" />
			<Box
				style={{
					display: 'block',
					maxWidth: 1080,
					fontSize: 82,
					fontWeight: 600,
					letterSpacing: -4,
					lineHeight: 1.08,
					marginTop: 28,
					textAlign: 'center',
					lineClamp: 2,
					textOverflow: 'ellipsis',
					wordBreak: 'break-word'
				}}
			>
				{siteName}
			</Box>
			<Box style={{ fontSize: 22, letterSpacing: 8, color: '#a5afc0', marginTop: 18 }}>
				YOUR FILES, YOUR SPACE
			</Box>
		</Box>
	);
}

function AlbumLayout({
	card,
	cover,
	siteName
}: {
	card: Extract<SharingCard, { kind: 'album' }>;
	cover?: string;
	siteName: string;
}) {
	const split = Boolean(cover);
	const count = `${new Intl.NumberFormat('en-US').format(card.filesCount)} ${card.filesCount === 1 ? 'file' : 'files'}`;
	return (
		<Box style={{ width: 1200, height: 630 }}>
			{cover ? (
				<Box style={{ position: 'absolute', top: 0, left: 0, width: COVER_WIDTH, height: 630 }}>
					<img src={cover} width={COVER_WIDTH} height={630} alt="" />
					<Box
						style={{
							position: 'absolute',
							top: 0,
							left: 0,
							width: COVER_WIDTH,
							height: 630,
							backgroundImage: 'linear-gradient(90deg, rgba(0,0,0,0.04), rgba(0,0,0,0.12))',
							alignItems: 'center',
							justifyContent: 'center',
							borderRight: '1px solid rgba(255,255,255,0.1)'
						}}
					>
						{card.isNSFW && <SensitiveBadge overCover />}
					</Box>
				</Box>
			) : (
				<Box style={{ position: 'absolute', top: 195, left: 94 }}>
					<FolderArtwork size={210} />
				</Box>
			)}
			<Box
				style={{
					position: 'absolute',
					left: split ? 600 : 380,
					top: 0,
					width: split ? 540 : 750,
					height: 530,
					flexDirection: 'column',
					justifyContent: 'center',
					alignItems: 'flex-start',
					paddingTop: 20
				}}
			>
				<Box style={{ fontSize: 23, letterSpacing: 7, color: MUTED, marginBottom: 18 }}>ALBUM</Box>
				<Box
					style={{
						display: 'block',
						width: '100%',
						fontSize: split ? 62 : 64,
						fontWeight: 600,
						letterSpacing: -2,
						lineHeight: 1.14,
						lineClamp: 2,
						textOverflow: 'ellipsis',
						wordBreak: 'break-word'
					}}
				>
					{card.name.trim() || 'Untitled album'}
				</Box>
				<Box style={{ alignItems: 'center', gap: 18, marginTop: 29, fontSize: 33, color: MUTED }}>
					<img src={fileIcon} width={38} height={38} alt="" />
					{count}
				</Box>
				{card.isNSFW && (
					<Box style={{ marginTop: 32 }}>
						<SensitiveBadge />
					</Box>
				)}
			</Box>
			<Box
				style={{
					display: 'block',
					position: 'absolute',
					left: split ? 600 : 55,
					bottom: 42,
					width: split ? 540 : 1090,
					fontSize: 25,
					fontWeight: 600,
					letterSpacing: -1,
					color: '#8d99aa',
					lineClamp: 1,
					textOverflow: 'ellipsis',
					wordBreak: 'break-word'
				}}
			>
				{siteName}
			</Box>
		</Box>
	);
}

/** Returns only a flattened PNG. Sensitive source bytes never leave the rendering pipeline. */
export async function renderSharingCard(card: SharingCard, fonts: Font[], siteName: string): Promise<Buffer> {
	const backgroundKind = card.kind === 'album' && card.cover ? 'album-cover' : card.kind;
	if (!backgrounds.has(backgroundKind))
		backgrounds.set(backgroundKind, sharp(atmosphericBackground(backgroundKind)).png().toBuffer().then(imageData));
	const background = await backgrounds.get(backgroundKind)!;
	const displayName = Array.from(siteName).slice(0, 512).join('');
	let cover: string | undefined;
	if (card.kind === 'album' && card.cover) {
		let image = sharp(card.cover, { limitInputPixels: 16_000_000, animated: false })
			.rotate()
			.resize(COVER_WIDTH, 630, { fit: 'cover', position: 'centre' });
		if (card.isNSFW) {
			// Pixelate first so blur cannot leave recognizable detail in a high-contrast source.
			const concealed = await image.resize(18, 21, { fit: 'cover' }).png().toBuffer();
			image = sharp(concealed)
				.resize(COVER_WIDTH, 630, { kernel: 'cubic' })
				.blur(28)
				.modulate({ brightness: 0.65, saturation: 0.55 });
		}
		cover = imageData(await image.png().toBuffer());
	}
	const svg = await satori(
		<Box
			style={{
				...SHARING_CARD_SIZE,
				position: 'relative',
				fontFamily: 'Inter, Noto Sans, Noto Sans CJK JP',
				color: FOREGROUND,
				backgroundColor: '#141b23',
				borderRadius: 28,
				overflow: 'hidden'
			}}
		>
			<img src={background} width={1200} height={630} alt="" style={{ position: 'absolute', left: 0, top: 0 }} />
			{card.kind === 'site' ? (
				<SiteLayout logo={await logo} siteName={displayName} />
			) : (
				<AlbumLayout card={card} cover={cover} siteName={displayName} />
			)}
			<Box
				style={{
					position: 'absolute',
					top: 0,
					left: 0,
					...SHARING_CARD_SIZE,
					borderRadius: 28,
					border: '1px solid rgba(255,255,255,0.1)'
				}}
			/>
		</Box>,
		{ ...SHARING_CARD_SIZE, fonts }
	);
	return sharp(Buffer.from(svg)).flatten({ background: '#141b23' }).png().toBuffer();
}
