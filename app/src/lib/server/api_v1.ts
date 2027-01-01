/**
 * Gemeinsames für `/api/v1/` (docs/api.md): Antworten und Fehler in einer Form,
 * Eingaben prüfen. Einlass und Schlüsselbereich prüft hooks.server.ts.
 */
import { json, type RequestEvent } from '@sveltejs/kit';
import { von_selbst } from '#lib/ablauf_form';
import { EingabeFehler } from './fehler';
import { HaFehler } from './ha/leitung';
import { alle_ablaeufe, gibt_einlass, haus, jetzt_s, laeufe, reichweite } from './haus';
import { fuers_log } from './log';
import { namen_mitgeben, programm, type Wer } from './protokoll';
import type { Ablauf } from './db/schema';

/** Wickelt einen Handler ein: Ergebnis als JSON, EingabeFehler mit seinem Status. */
export const antworten =
	<E extends RequestEvent>(f: (e: E) => Promise<unknown>) =>
	async (e: E): Promise<Response> => {
		try {
			return json(await f(e), { headers: { 'cache-control': 'no-store' } });
		} catch (x) {
			if (x instanceof EingabeFehler) return json({ fehler: x.message }, { status: x.status });
			if (x instanceof HaFehler) return json({ fehler: x.message }, { status: 503 });
			console.error(`Hus: ${e.request.method} ${e.route?.id ?? '?'}: ${fuers_log(x)}`);
			return json({ fehler: 'Das ging gerade nicht. Einzelheiten stehen im Log von Hus.' }, { status: 500 });
		}
	};

/** Wer etwas tut. Hierher kommt nur, wer einen Schlüssel hat (hooks.server.ts). */
export const wer = ({ locals }: RequestEvent): Wer => programm(locals.schluessel!);

export async function koerper(request: Request): Promise<Record<string, unknown>> {
	const text = await request.text();
	if (!text.trim()) return {};
	try {
		const d: unknown = JSON.parse(text);
		if (d && typeof d === 'object' && !Array.isArray(d)) return d as Record<string, unknown>;
	} catch {
		// unten
	}
	throw new EingabeFehler('Bitte ein JSON-Objekt senden.');
}

/**
 * Fragt dieser Ablauf nach Face ID, startet ihn kein Programm (schalten.ts › ablauf_starten). Damit Home Assistant dafür gar keinen Knopf
 * zeigt, steht es dabei. Woran sein Skript kommt, fragt Hus höchstens einmal in der Minute.
 */
const FRISCH_MS = 60_000;
const gefragt = new Map<string, { am: number; wert: Promise<boolean> }>();
async function nur_in_hus({ entity, freigabe }: Ablauf): Promise<boolean | null> {
	if (haus().leitung !== 'ja') return null;
	if (gibt_einlass(entity)) return true;
	if (freigabe !== null) return freigabe;
	const da = gefragt.get(entity);
	if (da && Date.now() - da.am < FRISCH_MS) return da.wert;
	const wert = reichweite(entity).then(von_selbst, () => true);
	gefragt.set(entity, { am: Date.now(), wert });
	return wert;
}

/** Ein Ablauf, wie ihn Programme sehen. */
export async function ablauf_json(a: Ablauf, e: RequestEvent) {
	const [namen, nur_hier] = await Promise.all([e.locals.schluessel!.freigaben?.namen ?? namen_mitgeben(), nur_in_hus(a)]);
	return { ...laeufe.json(a, haus(), jetzt_s(), (w) => (namen ? (w?.name ?? null) : null)), nur_in_hus: nur_hier };
}

export const ablaeufe_json = (e: RequestEvent) => Promise.all(alle_ablaeufe().map((a) => ablauf_json(a, e)));
