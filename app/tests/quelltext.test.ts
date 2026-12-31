/** Hinter der Fassung unter „Konto“ steht, wo ihr Quelltext liegt. Wer Hus verändert, trägt in package.json seine Adresse ein (AGPL, Abschnitt 13). */
import { beforeEach, expect, it } from 'vitest';
import paket from '../package.json' with { type: 'json' };
import { sitzung_anlegen } from '#lib/server/auth';
import { im_browser } from './browser';
import { leeren, person, rufen } from './hilfe';

const browser = im_browser();
beforeEach(leeren);

async function konto(rolle: 'alles' | 'kind') {
	const cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna', { rolle })).id)).id };
	return (await rufen('GET', '/einstellungen/konto', { cookies, daten: 'rahmen' })).daten;
}

it.each(['alles', 'kind'] as const)('Die Adresse kommt aus homepage, für jede Person mit Konto (%s)', async (rolle) => {
	expect(await konto(rolle)).toMatchObject({ fassung: paket.version, quelltext: paket.homepage });
});

it('Der Verweis steht gleich hinter der Fassung, auch bei einem Kind, das dort am wenigsten sieht', async () => {
	const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
	const { default: Konto } = await browser.laden<{ default: never }>('/src/lib/components/Konto.svelte');
	const { body } = render(Konto, { props: { data: await konto('kind') } } as never);
	const [zeile] = /Hus [\d.]+[^<]*<a [^>]*>Quelltext<\/a>/.exec(body) ?? ['fehlt'];
	expect(zeile).toContain(`Hus ${paket.version}\u00a0· <a `);
	expect(zeile).toContain(` href="${paket.homepage}"`);
});
