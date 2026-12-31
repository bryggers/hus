import type { RequestHandler } from './$types';

const symbol = (basis: string, datei: string, px: number, mehr = {}) => ({ src: `${basis}/${datei}`, sizes: `${px}x${px}`, type: 'image/png', ...mehr });

export const GET: RequestHandler = ({ locals: { ingressPfad: b } }) =>
	new Response(
		JSON.stringify(
			{
				name: 'Hus',
				short_name: 'Hus',
				description: 'Licht, Rollläden, Türen und Strom im Haus',
				lang: 'de',
				start_url: `${b}/jetzt`,
				scope: `${b}/`,
				display: 'standalone',
				orientation: 'any',
				background_color: '#f2f2f7',
				theme_color: '#f2f2f7',
				icons: [symbol(b, 'symbol-180.png', 180), symbol(b, 'symbol-192.png', 192), symbol(b, 'symbol-512.png', 512), symbol(b, 'symbol-512-maskierbar.png', 512, { purpose: 'maskable' })]
			},
			null,
			2
		),
		{ headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' } }
	);
