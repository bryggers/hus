/**
 * Zahlen über Hus selbst im Textformat von Prometheus (docs/monitoring.md).
 * Über das Haus stehen hier keine: Die hat Home Assistant. Zwei Wege, einer
 * genügt, sonst steht alles doppelt da:
 *
 * - Hus schickt sie jede Minute an `METRIK_URL` (VictoriaMetrics nimmt das so).
 * - Prometheus holt sie unter `/metrics` ab, mit Schlüssel (hooks.server.ts).
 */
import { METRIK_URL } from '$app/env/private';
import type { Art } from '#lib/haus';
import { mit_zugang } from './abruf';
import { offene_programme } from './ereignisse';
import { VERSION } from './fassung';
import { alle_ablaeufe, haus, laeufe, zahl_der_abrisse, zahl_der_entities } from './haus';
import { offene_stroeme } from './live';
import { grund } from './log';
import { stumme } from './uebersicht';

/* ---------- Was beim Schalten zusammenkommt ---------- */

/** Obere Grenzen in Sekunden. Unter 0,1 fühlt sich ein Lichtschalter sofort an. */
const GRENZEN = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const dauer = { faecher: GRENZEN.map(() => 0), summe: 0, zahl: 0 };
const schaltungen = new Map<string, number>();

/** Einmal geschaltet: Art des Geräts, ob Home Assistant es angenommen hat, und wie lange die Antwort brauchte. */
export function geschaltet(art: Art, ok: boolean, sekunden: number) {
	const k = `{art="${art}",ergebnis="${ok ? 'ok' : 'fehler'}"}`;
	schaltungen.set(k, (schaltungen.get(k) ?? 0) + 1);
	if (!ok) return;
	GRENZEN.forEach((g, i) => void (sekunden <= g && dauer.faecher[i]++));
	dauer.summe += sekunden;
	dauer.zahl++;
}

/* ---------- Der Text ---------- */

type Metrik = { name: string; art: 'gauge' | 'counter' | 'histogram'; hilfe: string; werte: [zusatz: string, wert: number][] };

/** Label-Wert für das Textformat. */
const wert = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');

function sammeln(): Metrik[] {
	const h = haus();
	const g = Object.values(h.geraete);
	const eine = (name: string, hilfe: string, n: number, art: Metrik['art'] = 'gauge'): Metrik => ({ name, art, hilfe, werte: [['', n]] });
	const ablaeufe = alle_ablaeufe();
	return [
		{ name: 'hus_info', art: 'gauge', hilfe: 'Immer 1, die Fassung steht im Label', werte: [[`{version="${wert(VERSION)}"}`, 1]] },
		eine('hus_metriken_zeitstempel', 'Wann diese Zahlen entstanden, in Sekunden seit 1970', Math.floor(Date.now() / 1000)),
		eine('hus_home_assistant_verbunden', '1, wenn die Leitung zu Home Assistant steht', h.leitung === 'ja' ? 1 : 0),
		eine('hus_home_assistant_abrisse_total', 'Wie oft sie seit dem Start von Hus abgerissen ist', zahl_der_abrisse(), 'counter'),
		eine('hus_raeume', 'Räume, die Hus zeigt', h.raeume.length),
		eine('hus_geraete', 'Geräte, die Hus zeigt', g.length),
		eine('hus_geraete_stumm', 'Geräte davon, die sich nicht melden', stumme(h).length),
		eine('hus_entities', 'Entities in Home Assistant', zahl_der_entities()),
		eine('hus_offene_seiten', 'Offene Seiten von Hus', offene_stroeme()),
		eine('hus_offene_programme', 'Programme, die auf Ereignisse hören, etwa die Integration', offene_programme()),
		{ name: 'hus_schaltungen_total', art: 'counter', hilfe: 'Handgriffe über Hus je Art, und ob Home Assistant sie angenommen hat', werte: [...schaltungen] },
		{
			name: 'hus_schalten_sekunden',
			art: 'histogram',
			hilfe: 'Vom Auftrag bis zur Bestätigung von Home Assistant',
			werte: [...GRENZEN.map((x, i): [string, number] => [`_bucket{le="${x}"}`, dauer.faecher[i]]), ['_bucket{le="+Inf"}', dauer.zahl], ['_sum', Math.round(dauer.summe * 1000) / 1000], ['_count', dauer.zahl]]
		},
		{ name: 'hus_ablauf_haengt', art: 'gauge', hilfe: 'Punkte, die bei einem laufenden Ablauf nicht geklappt haben', werte: ablaeufe.map((a) => [`{ablauf="${wert(a.id)}"}`, laeufe.kurz(a).haengt.length]) },
		{
			name: 'hus_ablauf_laeufe_total',
			art: 'counter',
			hilfe: 'Beendete Läufe je Ablauf und wie sie ausgingen',
			werte: ablaeufe.flatMap((a) => (['fertig', 'haengt'] as const).map((e): [string, number] => [`{ablauf="${wert(a.id)}",ergebnis="${e}"}`, laeufe.zaehler.get(a.id)?.[e] ?? 0]))
		}
	];
}

export const metriken_text = () =>
	sammeln()
		.filter((m) => m.werte.length)
		.flatMap((m) => [`# HELP ${m.name} ${m.hilfe}`, `# TYPE ${m.name} ${m.art}`, ...m.werte.map(([zusatz, n]) => `${m.name}${zusatz} ${n}`)])
		.join('\n') + '\n';

export function metriken_starten() {
	if (!METRIK_URL) return;
	const { url, kopf } = mit_zugang(METRIK_URL);
	const senden = () =>
		void fetch(url, { method: 'POST', headers: kopf, body: metriken_text(), signal: AbortSignal.timeout(8000) })
			.then((r) => r.ok || console.warn(`Hus: Zahlen nicht angenommen (${r.status}).`))
			.catch((e) => console.warn('Hus: Zahlen nicht geschickt:', grund(e)));
	setTimeout(senden, 15_000).unref();
	setInterval(senden, 60_000).unref();
}
