/**
 * Gewürfelt: Anna und Ben tippen auf ihren Seiten (lib/live.svelte.ts), ein Programm schaltet mit, in der Garage drückt jemand
 * den Taster, und dazwischen liegt ein Netz, das Aufträge und Antworten aufhält, verliert, verdoppelt und vertauscht. Die Antriebe
 * hängen an einem Spielhaus, fallen aus, überhören etwas, heißen plötzlich anders, und manche sagen erst spät oder nie, dass sie fahren
 * oder wie weit sie sind. An der Tür zum Schloss hängen Gruppen in Gruppen, deren Mitglieder wechseln. Der Server ist der echte, nur seine Datenbank
 * ist manchmal langsam.
 *
 * Nach jedem Schritt müssen diese Sätze stimmen:
 *
 * a) Ist ein „Stopp“ angenommen oder hielt jemand am Taster an oder ließ umkehren, beginnt keine Fahrt, die davor getippt wurde.
 * b) Kein Riegel fährt aus, während an der Tür irgendetwas nicht „zu“ meldet, auch keine Gruppe in der Gruppe und nichts, was eben erst dazukam.
 * c) Steht irgendwo „zu“, „alles zu“, „abgeschlossen“, „angehalten“ oder „geöffnet“, stimmt das mit der letzten Meldung überein.
 * d) Ein Tor, das zu ist, bekommt weder „Zu“ noch „Stopp“, eins, das schon schließt, kein „Zu“, eins, das ganz offen steht, kein „Auf“,
 *    und keins zweimal dasselbe, ehe es sich dazu gemeldet hat: An manchen ist das derselbe Impuls, und der hält es an oder kehrt es um.
 * e) Fährt eins und sagt das, lässt es sich auf jeder Seite anhalten, die etwas behauptet. Wer es selbst losschickte, kann das auch, wenn
 *    die Antwort verloren ging oder sein Netz stockt. Sagt es nie, dass es fährt, kann es jeder, der es schloss, solange es fahren könnte,
 *    auch der, für den nichts mehr hinausging.
 * f) Vor einer offenen Tür fährt kein Rollladen herunter, auch nicht auf eine Stellung.
 * g) Ein Tor geht nur auf, wenn jemand mit Face ID zustimmte, auch über die Rollläden im Raum nicht.
 * h) Nimmt Hus ein „Stopp“ an, geht an jeden, der fahren könnte, eins hinaus, oder es ging eben erst eins.
 * i) Ist das Netz wieder gut, ist jede Seite bald wieder sicher.
 * j) Wollten alle dasselbe, kommt auch ein Tor dort an, das nur einen Impuls kennt: auf, halt, zu, halt.
 * k) Ein Ja zu „Zu“ oder „Auf“ für ein Tor heißt: Es ging hinaus, oder das Tor fährt dorthin, oder es steht dort. Was in Home Assistant
 *    scheiterte, zählt nicht als hinausgegangen. Und auch ein Fehler heißt: Es ging hinaus, oder es hing an einem, der noch keine Antwort hatte.
 * l) Wer selbst anhielt und danach etwas anderes will, bekommt es. Verworfen wird nur, was jemand anders oder etwas anderes anhielt.
 * m) An den Rollläden stellt dazwischen jemand die Lamellen. An allem, was oben steht, ändert das nichts, und eine Weile danach stehen sie auf
 *    jeder Seite so, wie sie gemeldet sind.
 *
 * Die Uhr ist gestellt (tests/gestellte_zeit.ts): Derselbe Startwert verläuft jedes Mal gleich, egal wie spät es ist und wie viel der
 * Rechner sonst zu tun hat. Wer an Fahrten, „Stopp“ oder Kontakten etwas ändert, würfelt länger als alle anderen Tests zusammen:
 * `WUERFEL=1-20 SCHRITTE=2000 npx vitest run tests/wuerfel.test.ts`. Meldet er etwas, steht dabei, was zuletzt geschah. Nicht jede
 * Meldung ist ein Fehler in Hus: Manches kann es nicht wissen (docs/architektur.md, „Die Grenze“), und dann fehlt die Ausnahme hier. Mit
 * `WEITER=1` hört er beim ersten nicht auf, sondern zählt am Ende, was er fand. Von den Startwerten davor bleibt im Server ein wenig
 * hängen: Zeigt sich bei `WUERFEL=17` allein nichts, dann bei `WUERFEL=1-17`.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import type { Geraet, Haus } from '#lib/haus';
import type { Live } from '#lib/live.svelte';
import { AUFTRAG_KOPF, GILT_MS, Reihenfolge, zettel_schreiben } from '#lib/reihenfolge';
import { abgeschlossen } from '#lib/riegel';
import { ZEIT_KOPF } from '#lib/serveruhr';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { zuhoeren } from '#lib/server/ereignisse';
import { Fahrten } from '#lib/server/fahrten';
import { haus, haus_beenden, neu_bauen, neu_einlesen, verbinden } from '#lib/server/haus';
import { serverzeit } from '#lib/server/live';
import { protokoll_lesen } from '#lib/server/protokoll';
import { tueren_satz } from '#lib/tueren';
import type { Unterwegs } from '#lib/vorab';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';
import { startwerte } from './zufall';

/** Was sich der Server zu Aufträgen und Fahrten merkt. Nach einem Neustart ist es leer. */
const merkt = vi.hoisted(() => ({ reihenfolge: null as unknown, fahrten: null as unknown }));
vi.mock('../src/lib/server/auftraege', async () => {
	const { Reihenfolge } = await import('../src/lib/reihenfolge');
	const { Fahrten } = await import('../src/lib/server/fahrten');
	Object.assign(merkt, { reihenfolge: new Reihenfolge(performance.timeOrigin), fahrten: new Fahrten(performance.timeOrigin) });
	return { get reihenfolge() { return merkt.reihenfolge; }, get fahrten() { return merkt.fahrten; } };
});

/** So lange braucht die Datenbank beim nächsten Mal bestimmt. Und so viele Male gar nicht. */
let langsam = 0;
let eilig = 0;
/** Die Datenbank braucht manchmal länger. Dann geschieht zwischen Planen und Schicken noch etwas. */
const datenbank = vi.hoisted(() => ({ wartet: async () => {} }));
vi.mock('../src/lib/server/protokoll', async (echt) => {
	const m = (await echt()) as typeof import('../src/lib/server/protokoll');
	return { ...m, protokoll_beginnen: (...x: Parameters<typeof m.protokoll_beginnen>) => datenbank.wartet().then(() => m.protokoll_beginnen(...x)) };
});

const SCHRITTE = Number(process.env.SCHRITTE ?? 600);
const browser = im_browser();
/** Für die Leitung zu Home Assistant ein eigener Würfel: Kommt dort eine Meldung dazu, fällt alles andere trotzdem wie vorher. */
let leitung = wuerfel(0);
/** So lange ist eine Meldung oder ein Befehl zwischen Hus und Home Assistant höchstens unterwegs. */
const UNTERWEGS = 150;
gestellte_zeit(() => leitung.von(5, UNTERWEGS));

/* ---------- Zeit und Zufall ---------- */

const jetzt = () => performance.now();
const pause = (ms: number) => new Promise<void>((f) => setTimeout(f, ms));

function wuerfel(start: number) {
	let a = start * 0x9e3779b1;
	const zahl = () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
	return { ob: (p: number) => zahl() < p, von: (a: number, b: number) => a + zahl() * (b - a), eins: <T>(l: T[]): T => l[Math.floor(zahl() * l.length)] };
}
let w = wuerfel(0);

/** Was zuletzt geschah. Steht da, wenn ein Satz nicht stimmt. */
const spur: string[] = [];
let anfang = 0;
const sagen = (...x: unknown[]) => void (spur.push(`${((jetzt() - anfang) / 1000).toFixed(2).padStart(8)}  ${x.map((y) => (typeof y === 'string' ? y : JSON.stringify(y))).join(' ')}`), spur.length > 4000 && spur.splice(0, 1000));
const verletzt: string[] = [];
const WEITER = !!process.env.WEITER;
/** Je Satz und Umstand, wie oft, und beim ersten Mal, was davor geschah. */
const gefunden = new Map<string, { mal: number; spur: string }>();
/** `umstand`: Woran es wohl lag. Danach lässt sich ordnen, was ein langer Lauf findet. */
function pruefen(satz: string, stimmt: boolean, umstand: string, ...dazu: unknown[]) {
	if (stimmt) return;
	const name = [satz, umstand].filter(Boolean).join(' · ');
	sagen(`VERLETZT ${name}`, ...dazu);
	const text = `${name} ${JSON.stringify(dazu)}\n${spur.slice(-90).join('\n')}`;
	const da = gefunden.get(name);
	da ? da.mal++ : gefunden.set(name, { mal: 1, spur: text });
	verletzt.push(text);
}

/* ---------- Was es gibt ---------- */

const [TOR, STILL, KARG, SCHUPPEN, BEIDE, EINS, ZWEI, LADEN, VOR_TUER] = ['cover.garagentor', 'cover.hoftor', 'cover.einfahrt', 'cover.schuppen', 'cover.scheune', 'cover.scheune_links', 'cover.scheune_rechts', 'cover.rollladen_1', 'cover.rollladen_2'];
const [SCHLOSS, KONTAKTE, INNEN, K1, K2, K3, FREMD] = ['lock.garagentuer', 'binary_sensor.garagentuer', 'binary_sensor.innere_gruppe', 'binary_sensor.fluegel_links', 'binary_sensor.fluegel_rechts', 'binary_sensor.fluegel_dritt', 'binary_sensor.fluegel_fremd'];
/** Die Tür vor dem einen Rollladen. Ihr Griff meldet sich doppelt. */
const [GRIFF, AM_GRIFF] = ['sensor.terrassentuer_2', 'binary_sensor.terrassentuer_2'];
const [ZIMMER, GARAGE] = ['raum:wohnzimmer', 'raum:garage'];
/** Welche Antriebe ein Auftrag meint. In der Garage hängt kein Rollladen: Stünden die Tore dort unter „Rollläden“, meinte er sie. */
const gemeint = (id: string) => (id === BEIDE || id === GARAGE ? [EINS, ZWEI] : id === ZIMMER ? [LADEN, VOR_TUER] : id === 'ablauf' ? Object.keys(motoren) : [id]);
const TORE = { [TOR]: [TOR], [STILL]: [STILL], [KARG]: [KARG], [SCHUPPEN]: [SCHUPPEN], [BEIDE]: [EINS, ZWEI] };
const MIT_STOPP = { ...TORE, [LADEN]: [LADEN], [VOR_TUER]: [VOR_TUER] };
/** Je Seite, wann dort zuletzt jemand die Lamellen stellte, und je Rollladen, wann er sie zuletzt meldete. Als Tipp zählt es nicht: Der Behang fährt dafür nicht. */
const gestellt = new Map<Telefon | string, number>();
const an_lamellen = (dienst: string) => dienst.includes('_cover_tilt');

/** So lange braucht eine Meldung höchstens bis zum Server, mit allem, was in diesem Prozess gerade sonst noch läuft. */
const LATENZ = 700;
/** `ankunft`: wann er beim Server war, und was der sagte. `null`: noch nicht, oder er ging verloren. `doch`: Er kam doppelt an, und nur der zweite ging hinaus. `gezeigt`: Bei denen stand gleich nach dem Tippen „Stopp“ da. `hinaus`: Die fahren dafür los, soweit Hus weiß. `war_zu`: Auf der Seite stand es da schon „zu“, nur der Finger war noch unterwegs. Dann zeigt sie nichts an, ehe es sich meldet. */
type Tipp = { um: number; wen: string; was: string; id: string; ids: string[]; ankunft: number | null; status: number | null; doch?: true; verloren?: true; gezeigt?: string[]; hinaus?: string[]; war_zu?: boolean };
const tipps: Tipp[] = [];
const galt = (t: Tipp) => !!t.doch || ![400, 409].includes(t.status ?? 0);
const tippt = (wen: string, was: string, id: string): Tipp => {
	// Auch in derselben Millisekunde ist der zweite der spätere.
	const t: Tipp = { um: Math.max(jetzt(), (tipps.at(-1)?.um ?? 0) + 0.001), wen, was, id, ids: gemeint(id), ankunft: null, status: null };
	tipps.push(t);
	return t;
};
/** Wann ein Antrieb unterwegs stehen blieb oder umkehrte, und wodurch. */
const gehalten: { um: number; id: string; warum: string }[] = [];
let s: Spielhaus;
/** Was Home Assistant wann meldete, je Entity, das Jüngste zuletzt. */
const gemeldet = new Map<string, { um: number; stand: string }[]>();
function setzen(id: string, stand: string, attribute: Record<string, unknown> = {}) {
	const l = gemeldet.get(id) ?? [];
	if (l.at(-1)?.stand !== stand) gemeldet.set(id, [...l.slice(-60), { um: jetzt(), stand }]);
	s.setzen(id, stand, attribute);
}
const zuletzt = (id: string) => gemeldet.get(id)?.at(-1) ?? { um: -Infinity, stand: s.zustand(id)?.state ?? '' };
const ruhig = (id: string, um = jetzt()) => um - zuletzt(id).um > LATENZ;
/** Das Schloss fährt das Spielhaus selbst. Mitgeschrieben wird, was es meldet. */
function schloss_mitschreiben() {
	const z = s.zustand(SCHLOSS)!.state;
	if (zuletzt(SCHLOSS).stand !== z) gemeldet.set(SCHLOSS, [...(gemeldet.get(SCHLOSS) ?? []), { um: jetzt(), stand: z }]);
}
/** Wie in Home Assistant folgt die Gruppe ihren Toren, etwas später. Wer sich nicht meldet, zählt dort nicht: Sind die anderen zu, heißt sie „zu“. */
function gruppe_nachziehen() {
	const l = [EINS, ZWEI].map((id) => s.zustand(id)!.state).filter((z) => z !== 'unavailable');
	setzen(BEIDE, ['opening', 'closing', 'open', 'closed'].find((z) => l.includes(z)) ?? 'unavailable', { entity_id: [EINS, ZWEI] });
}
/** Sagte `id` das in der letzten Zeit irgendwann? */
const war = (id: string, seit: number, was: string[]) => {
	const l = gemeldet.get(id);
	if (!l || was.includes(s.zustand(id)?.state ?? '')) return !!l || was.includes(s.zustand(id)!.state);
	const i = l.findLastIndex((x) => x.um <= jetzt() - seit);
	return l.slice(Math.max(0, i)).some((x) => was.includes(x.stand));
};

/* ---------- Kontakte ---------- */

/** Wer gerade in welcher Gruppe an der Tür steckt, und was zuletzt anders war. */
const darin: Record<string, string[]> = { [KONTAKTE]: [INNEN, K2], [INNEN]: [K1] };
const baum = (id = KONTAKTE): string[] => [id, ...(darin[id] ?? []).flatMap(baum)];
let umgehaengt = { um: -Infinity, davor: [] as string[] };
/** Was an der Tür hängt und auch schon eine Weile dort hing. */
const an_der_tuer = (um = jetzt()) => (um - umgehaengt.um > LATENZ ? baum() : baum().filter((x) => umgehaengt.davor.includes(x)));
/** Der Kontakt, der nicht „zu“ sagt, und zwar nicht erst seit eben. */
const nicht_zu = (um = jetzt()) => an_der_tuer(um).find((k) => zuletzt(k).stand !== 'off' && ruhig(k, um));
/** Die Gruppen folgen ihren Kontakten. Manchmal sagt eine auch etwas anderes als alles in ihr. */
function kontakte_nachziehen() {
	for (const g of [INNEN, KONTAKTE]) {
		const l = darin[g].map((k) => s.zustand(k)?.state);
		setzen(g, w.ob(0.1) ? w.eins(['off', 'on', 'unavailable']) : l.includes('on') ? 'on' : l.every((z) => z === undefined || z === 'unavailable') ? 'unavailable' : 'off', { entity_id: darin[g] });
	}
}
function umhaengen() {
	umgehaengt = { um: jetzt(), davor: baum() };
	darin[INNEN] = w.eins([[K1], [K1], [K1, K3]]);
	darin[KONTAKTE] = w.eins([[INNEN, K2], [INNEN, K2], [K1, K2], [INNEN, K3], [INNEN, K2, FREMD]]);
	sagen('An der Tür hängt jetzt', darin);
	for (const g of [INNEN, KONTAKTE]) setzen(g, s.zustand(g)!.state, { entity_id: darin[g] });
	if (w.ob(0.5)) setTimeout(kontakte_nachziehen, 120);
}
/** Steht die Tür vor dem Rollladen offen? Gekippt nicht: Dann sagt der Kontakt am selben Griff auch nur „nicht zu“. */
const tuer_offen = () => zuletzt(GRIFF).stand === 'open' || (zuletzt(AM_GRIFF).stand === 'on' && zuletzt(GRIFF).stand !== 'tilted');

/* ---------- Antriebe ---------- */

/**
 * `ohne_stellung`: Er sagt nie, wie weit er ist. `impuls`: „Stopp“ an den stehenden lässt ihn losfahren, und dasselbe „Zu“ noch einmal
 * hält ihn an. `umschalter`: Jeder Ruf ist derselbe Impuls, auf, halt, zu, halt, egal, was er heißt. `wendet`: Am Taster kehrt er auch
 * mitten in der Fahrt um. `traege`: Dass er losfuhr, sagt er erst nach einer Weile. `am_ende`: Wie weit er ist, sagt er manchmal erst,
 * wenn er steht. `laden`: ein Rollladen, der auch nach „Stopp“ noch einen Augenblick läuft. `schweigsam`: Er kennt nur „offen“ und „zu“.
 * `langsam`: Er braucht zwanzig Sekunden für den ganzen Weg, nicht neun.
 */
type Art = { schweigsam?: true; ohne_stellung?: true; impuls?: true; umschalter?: true; wendet?: true; traege?: true; am_ende?: true; laden?: true; langsam?: true };
class Motor {
	pos = 100;
	ziel = 100;
	faehrt: 'auf' | 'zu' | null = null;
	#letzte: 'auf' | 'zu' = 'auf';
	#steht_seit = -Infinity;
	#steht_weil = '';
	#kette: Promise<unknown> = Promise.resolve();
	#lauf = 0;
	/** Weiß Hus seit seinem letzten Start, dass er seine Fahrten meldet? */
	bekannt = false;
	/** Meldet er sich gerade nicht? */
	luecke = false;
	/** Wann Hus ihn zuletzt vergeblich losschickte, wann er zuletzt losfuhr und wann die letzte Fahrt begann, von der Hus hörte. */
	#vergeblich = -Infinity;
	#los_um = -Infinity;
	gehoert = -Infinity;
	/** Wann er zuletzt überhaupt etwas meldete, auch nur, wie weit er ist. */
	berichtet = -Infinity;
	/** Wo er sich wann meldete, das Jüngste zuletzt. */
	#wo: { um: number; pos: number }[] = [];
	/** Bis dahin sagt er von dieser Fahrt noch nichts. */
	#sagt_ab = -Infinity;
	/** Sagt er auf dieser Fahrt auch, wie weit er ist? */
	#sagt_wo = true;
	/** Was Hus wann an ihn schickte, das Jüngste zuletzt. */
	readonly rufe: { um: number; dienst: string; abgelehnt: boolean; haengt: boolean }[] = [];
	#befohlen = -Infinity;
	/** Wann zuletzt ein „Stopp“ an ihm nichts bewirkte, wann er unterwegs ein neues Ziel bekam und wann er zuletzt anders hieß. */
	ueberhoert = -Infinity;
	naechstes_stopp_verloren = false;
	umgestellt = -Infinity;
	umbenannt = -Infinity;
	/** Hus gab ihm unterwegs ein neues Ziel oder wusste noch nicht, dass er steht, da kam er gerade am alten an, hielt und fuhr wieder los. Für Hus steht er, bis er sich meldet (docs/architektur.md, „Die Grenze“). Ein Tor bekommt kein Ziel. */
	umgelenkt = false;
	/** Dasselbe, oder dass er vor dem „Stopp“ überhaupt fuhr, meldete er erst nach dem neuen Auftrag. Der Server rechnet damit, die Seite hält es für dessen Fahrt. */
	nochmal = false;
	/** Wann Hus von dieser Fahrt hörte, und von der davor. */
	#hoert_ab = Infinity;
	#davor_ab = Infinity;
	/** Wessen Tipp ihn losschickte. `null`: der Taster. */
	wegen: Tipp | null = null;
	/** Was seit der letzten Endlage von ihm gewollt wurde, und ob sonst etwas mit ihm geschah: „Stopp“, der Taster, ein verlorener Befehl. */
	gewollt = new Set<'auf' | 'zu'>();
	gestoert = false;
	/** Seitdem gilt nicht mehr, was davor getippt wurde. Auf derselben Seite gilt, was nach dem „Stopp“ getippt wurde, auch wenn das noch unterwegs ist. */
	halt: { um: number; wer: string; getippt: number } | null = null;
	readonly meldet: boolean;
	readonly tor: boolean;
	constructor(
		readonly id: string,
		readonly kann: Art = {}
	) {
		[this.meldet, this.tor] = [!kann.schweigsam, !kann.laden];
		s.taub.add(id);
	}
	/** Fährt er, ohne dass Hus davon wissen kann? Dann war es der Taster. */
	get heimlich() {
		return !!this.faehrt && !this.wegen && this.gehoert !== this.#los_um;
	}
	/** Wann der Befehl hinausging, mit dem er losfuhr. */
	#geschickt = -Infinity;
	/** Fuhr er da schon, weil Hus ihn schickte, nur gesagt hat er es noch nicht? Was ein Skript in Home Assistant bewegt, sieht Hus nicht, und dass ein „Stopp“ danach nicht ankam, auch nicht. */
	ungesagt = (um: number) => !!this.faehrt && !!this.wegen && this.wegen.was !== 'an' && !this.umgelenkt && this.ueberhoert <= this.#geschickt && this.gehoert !== this.#los_um && this.#los_um < um - 50 && um - this.#los_um < 9000 && this.#geschickt > gestartet;
	/** Ging für diese Fahrt schon ein „Stopp“ hinaus? Dann hält er gleich, er ist nur langsam. */
	get haelt_gleich() {
		return this.rufe.some((x) => x.dienst === 'stop_cover' && !x.abgelehnt && x.um > this.#geschickt);
	}
	/** Die Fahrten, von denen Hus hörte: wohin, und wann sie begannen. */
	readonly #gehoerte: { um: number; hin: 'auf' | 'zu' }[] = [];
	/** Schickte Hus ihn dorthin, und er sagte seitdem nie, dass er dorthin fährt? Dann rechnet es noch damit: „Stopp“ geht im Zweifel hinaus, und wer ihn zurückwill, bekommt es. */
	unbeantwortet = (dienst: string, um: number) => {
		/** Was sich gleich nach „Stopp“ meldet, hält Hus noch für den Auftrag davor. Auf den danach wartet es dann weiter. */
		const noch_von_davor = (x: { um: number }, g: { um: number }) => this.rufe.some((r) => r.dienst === 'stop_cover' && r.um < x.um && g.um - r.um < 3000 + LATENZ);
		const beantwortet = (x: { um: number }) => this.#gehoerte.some((g) => g.um > x.um && g.hin === (dienst === 'open_cover' ? 'auf' : 'zu') && !noch_von_davor(x, g));
		return um - this.#vergeblich < 76_000 || this.rufe.some((x) => x.dienst === dienst && x.um <= um && um - x.um < 76_000 && !beantwortet(x));
	};
	melden() {
		if (this.luecke || (this.faehrt && jetzt() < this.#sagt_ab)) return;
		// Startet Home Assistant gerade neu, hört Hus davon nichts.
		if (this.faehrt && this.meldet && jetzt() > leitung_seit) {
			if (this.gehoert !== this.#los_um) {
				this.#gehoerte.push({ um: this.#los_um, hin: this.faehrt });
				this.#hoert_ab = jetzt();
			}
			[this.bekannt, this.gehoert] = [true, this.#los_um];
		}
		const stand = this.faehrt && this.meldet ? (this.faehrt === 'auf' ? 'opening' : 'closing') : this.pos <= 0 ? 'closed' : 'open';
		const mit_stellung = this.meldet && !this.kann.ohne_stellung && (!this.faehrt || this.#sagt_wo);
		if (mit_stellung || stand !== zuletzt(this.id).stand) {
			this.berichtet = jetzt();
			if (mit_stellung) this.#wo = [...this.#wo.slice(-20), { um: jetzt(), pos: this.pos }];
			setzen(this.id, stand, mit_stellung ? { current_position: this.pos } : {});
		}
		if (this.id === EINS || this.id === ZWEI) setTimeout(gruppe_nachziehen, 120);
	}
	/** `um`: wann der Befehl hinausging. */
	los(ziel: number, warum: string, um = jetzt()) {
		const richtung = ziel > this.pos ? 'auf' : ziel < this.pos ? 'zu' : null;
		if (!richtung) return void (this.faehrt && this.stehen(warum));
		if (this.id === VOR_TUER && warum !== 'Taster' && richtung === 'zu' && tuer_offen() && ruhig(GRIFF, um) && ruhig(AM_GRIFF, um) && !this.heimlich) {
			// Startete Hus neu, seit er hochfahren soll, und sagte er bis zu diesem Befehl nicht, wie weit er ist, hält es ihn für dort, wo er zuletzt stand. Von da aus geht es nicht herunter.
			const haelt_ihn_fuer_unten = this.#letzte === 'auf' && gestartet > this.#geschickt && (this.#wo.findLast((x) => x.um <= um - UNTERWEGS)?.pos ?? 100) <= ziel;
			// Ein paar Prozent daneben, weil er schon weiter ist, als er zuletzt sagte, sperren niemanden aus.
			pruefen('f) Vor einer offenen Tür fährt kein Rollladen herunter', (ziel > 0 && this.pos - ziel <= 20) || haelt_ihn_fuer_unten, '', { von: this.pos, nach: ziel, faehrt: this.faehrt });
		}
		if (this.faehrt && ziel !== this.ziel) this.umgestellt = jetzt();
		this.ziel = ziel;
		if (this.faehrt === richtung) return;
		if (this.faehrt) gehalten.push({ um: jetzt(), id: this.id, warum: 'kehrt um' });
		if (warum !== 'Taster') this.#pruefen(warum, um);
		// Der zuletzt ankam, nicht der zuletzt getippte: Der hing vielleicht länger im Netz.
		const dafuer = warum === 'Taster' || warum === 'Impuls' ? [] : tipps.filter((t) => t.ids.includes(this.id) && t.was !== 'stopp' && t.ankunft !== null && t.ankunft <= um + 5 && galt(t) && (t.hinaus?.includes(this.id) ?? true));
		const wusste_nicht = um < this.#steht_seit + UNTERWEGS;
		this.umgelenkt = !this.tor && wusste_nicht && this.#steht_weil !== 'stop_cover';
		this.nochmal = this.umgelenkt || (wusste_nicht && this.#davor_ab > um - LATENZ);
		this.wegen = dafuer.sort((a, b) => a.ankunft! - b.ankunft!).at(-1) ?? null;
		this.faehrt = this.#letzte = richtung;
		[this.#los_um, this.#geschickt] = [jetzt(), um];
		const still = this.kann.traege ? w.von(0, this.kann.laden ? 4000 : 2500) : 0;
		this.#sagt_ab = jetzt() + still;
		this.#sagt_wo = !this.kann.am_ende || w.ob(0.4);
		sagen(`   ${this.id} fährt ${richtung} nach ${ziel} (${warum}${this.wegen ? `, ${this.wegen.wen}` : ''})`);
		const [lauf, takt] = [++this.#lauf, this.kann.langsam ? 2000 : 900];
		const schritt = () => {
			if (lauf !== this.#lauf || !this.faehrt) return;
			this.pos = this.faehrt === 'auf' ? Math.min(this.ziel, this.pos + 10) : Math.max(this.ziel, this.pos - 10);
			if (this.pos === this.ziel) this.stehen('angekommen');
			else {
				this.melden();
				setTimeout(schritt, takt);
			}
		};
		this.melden();
		if (still) setTimeout(() => lauf === this.#lauf && this.faehrt && this.melden(), still + 20);
		setTimeout(schritt, takt);
	}
	stehen(warum: string) {
		if (!this.faehrt) return;
		this.faehrt = null;
		[this.#steht_seit, this.#steht_weil, this.#davor_ab, this.#hoert_ab] = [jetzt(), warum, this.#hoert_ab, Infinity];
		gehalten.push({ um: jetzt(), id: this.id, warum });
		sagen(`   ${this.id} steht bei ${this.pos} (${warum})`);
		this.melden();
	}
	/** Für eine Szene: Er steht ganz oben, und Hus weiß es. */
	hochstellen() {
		this.#lauf++;
		[this.faehrt, this.pos, this.gestoert, this.#steht_seit, this.#steht_weil] = [null, 100, true, jetzt(), 'Taster'];
		gehalten.push({ um: jetzt(), id: this.id, warum: 'Taster' });
		this.melden();
	}
	/** Satz a: Ein Tipp von vor dem Halt bewegt nichts mehr. */
	#pruefen(warum: string, um: number) {
		// Der Befehl war vor dem „Stopp“ da, der Antrieb ist nur langsam. Es kommt gleich hinterher. Vom Taster hört Hus erst über Home Assistant.
		if (!this.halt || um < this.halt.um + (this.halt.wer === 'Taster' ? LATENZ : 0)) return;
		// Die Grenze (docs/architektur.md): Weiß Hus nicht, ob er fährt, geht „Stopp“ im Zweifel hinaus. Gleich nach einem Start kennt es ihn noch nicht, und eben schickte es ihn vielleicht los, nur kam das nie an.
		if (warum === 'Impuls' && (!this.bekannt || war(this.id, jetzt() - um + LATENZ, ['opening', 'closing', 'unavailable', '']) || this.unbeantwortet('open_cover', um) || this.unbeantwortet('close_cover', um))) return;
		const { um: halt, wer, getippt } = this.halt;
		/** Hielt er kurz nach dessen „Stopp“, rechnet Hus es ihm zu, auch wenn es der Taster war. Was er danach tippte, gilt dann. */
		const eigener = (t: Tipp) => tipps.some((x) => x.was === 'stopp' && x.wen === t.wen && x.um <= t.um && x.ids.includes(this.id) && x.ankunft !== null && x.ankunft < halt && halt - x.ankunft < 3000 + LATENZ);
		// Gerechtfertigt ist es nur durch einen, der auch ankam und nicht abgelehnt wurde.
		const seit = tipps.some((t) => t.ids.includes(this.id) && t.was !== 'stopp' && (t.um >= halt - 40 || (t.wen === wer && t.um > getippt) || eigener(t)) && t.ankunft !== null && galt(t));
		const umstand = this.kann.ohne_stellung ? 'sagt nicht, wie weit es ist' : halt - this.ueberhoert < 10_000 && halt > this.ueberhoert ? 'davor half ein „Stopp“ nichts' : '';
		const s = (ms: number | null) => ms && ((ms - anfang) / 1000).toFixed(2);
		pruefen('a) Was vor dem Halt getippt wurde, bewegt nichts mehr', seit, umstand, this.id, warum, { halt: s(halt), wer }, tipps.filter((t) => t.ids.includes(this.id) && t.was !== 'stopp').slice(-3).map((t) => ({ ...t, um: s(t.um), ankunft: s(t.ankunft) })));
	}
	/** Von Home Assistant. `um`: wann Hus ihn losschickte. Zwischen Befehl und Wirkung vergeht etwas, und mancher geht verloren, „Stopp“ öfter. */
	befehl(dienst: string, um: number, ziel = 0) {
		const verloren = w.ob(dienst === 'stop_cover' ? 0.2 : 0.05) || (dienst === 'stop_cover' && this.naechstes_stopp_verloren);
		if (dienst === 'stop_cover') this.naechstes_stopp_verloren = false;
		if (verloren) return this.vergeblich(dienst, um);
		const trage = w.von(30, this.kann.laden ? 1200 : 400);
		this.#befohlen = um;
		if (dienst === 'stop_cover') this.gestoert = true;
		else this.gewollt.add(dienst === 'open_cover' ? 'auf' : 'zu');
		// Rechnet Hus noch damit, dass er in die andere Richtung fährt, geht im Zweifel einer zu viel hinaus.
		if (dienst !== 'stop_cover' && this.unbeantwortet(dienst === 'open_cover' ? 'close_cover' : 'open_cover', um)) this.gestoert = true;
		this.#kette = this.#kette.then(() => pause(trage)).then(() => {
			// Derselbe Impuls noch einmal hält es an.
			if (this.kann.impuls && this.faehrt && dienst === (this.faehrt === 'auf' ? 'open_cover' : 'close_cover')) return this.stehen(`Impuls ${dienst}`);
			if (this.kann.umschalter) return this.faehrt ? this.stehen(`Impuls ${dienst}`) : this.los(this.pos === 0 ? 100 : this.pos === 100 ? 0 : this.#letzte === 'auf' ? 0 : 100, dienst === 'stop_cover' ? 'Impuls' : dienst, um);
			if (dienst === 'close_cover') this.los(0, dienst, um);
			else if (dienst === 'open_cover') this.los(100, dienst, um);
			else if (dienst === 'set_cover_position') this.los(ziel, dienst, um);
			else if (this.faehrt) this.stehen(dienst);
			// Er prellt ein wenig: Ein Impuls gleich nach dem Anhalten zählt nicht.
			else if (this.kann.impuls && um + trage - this.#steht_seit > 600 + LATENZ) this.los(this.#letzte === 'auf' ? 0 : 100, 'Impuls', um);
		});
	}
	/** Der Befehl kam nicht an. */
	vergeblich(dienst: string, um: number) {
		sagen(`   ${dienst} kommt bei ${this.id} nicht an`);
		this.gestoert = true;
		if (dienst === 'stop_cover') this.ueberhoert = um;
		else this.#vergeblich = um;
	}
	/** Satz j. Eine Weile nach dem letzten Befehl, und nur, wenn alle dasselbe wollten und sonst nichts dazwischenkam. */
	angekommen() {
		if (this.faehrt || !this.gewollt.size || jetzt() - this.#steht_seit < 3000 || jetzt() - this.#befohlen < 3000) return;
		const [hin] = this.gewollt;
		if (!this.gestoert && this.gewollt.size === 1) pruefen('j) Wollten alle dasselbe, kommt das Tor dort an', this.pos === (hin === 'auf' ? 100 : 0), '', this.id, { hin, steht: this.pos });
		if (this.pos === 0 || this.pos === 100) [this.gewollt, this.gestoert] = [new Set(), false];
		else this.gestoert = true;
	}
	taster() {
		this.gestoert = true;
		// Wer seine Fahrten nicht meldet oder diese noch nicht, von dem erfährt Hus es nie, und startet Home Assistant gerade neu, auch nicht. Oben angekommen ist kein Halt unterwegs.
		const unterwegs = !!this.faehrt && this.meldet && this.gehoert === this.#los_um && this.pos > 0 && (this.faehrt === 'zu' || this.pos < 95 || !!this.kann.ohne_stellung) && jetzt() > leitung_seit && !this.luecke;
		if (this.faehrt && this.kann.wendet && w.ob(0.4)) this.los(this.faehrt === 'auf' ? 0 : 100, 'Taster');
		else if (this.faehrt) this.stehen('Taster');
		else return this.los(this.pos === 0 ? 100 : this.pos === 100 ? 0 : this.#letzte === 'auf' ? 0 : 100, 'Taster');
		if (unterwegs) this.halt = { um: jetzt(), wer: 'Taster', getippt: jetzt() };
	}
	luecke_an(ms: number) {
		this.luecke = this.gestoert = true;
		const davor = zuletzt(this.id).stand || 'open';
		setzen(this.id, 'unavailable');
		if (this.id === EINS || this.id === ZWEI) setTimeout(gruppe_nachziehen, 120);
		setTimeout(() => {
			this.luecke = false;
			gemeldet.set(this.id, [...(gemeldet.get(this.id) ?? []), { um: jetzt(), stand: '' }]);
			// Fährt er schon und sagt es noch nicht, ist wieder da, was davor dastand.
			if (this.faehrt && jetzt() < this.#sagt_ab) setzen(this.id, davor);
			else this.melden();
		}, ms);
	}
}
let motoren: Record<string, Motor>;
let gestartet = 0;

/* ---------- Netz ---------- */

/** Auf wessen Telefon etwas geschieht. Folgt jeder Uhr und jedem Versprechen, das dort entsteht. */
const wessen = new AsyncLocalStorage<Telefon>();

class Netz {
	/** Bis dahin kommt nichts durch. */
	stockt = 0;
	readonly quellen = new Set<Quelle>();
	hin = () => Math.max(this.stockt - jetzt(), 0) + (w.ob(0.75) ? w.von(20, 250) : w.von(250, 6500));
	/** `tipp`: Um den geht es. An ihm steht danach, wann er ankam und was Hus dazu sagte, auch wenn die Antwort verloren geht. */
	async fragen(weg: string, o: RequestInit, sitzung: string, tipp?: Tipp): Promise<Response> {
		const [hin, zurueck, weg_verloren, antwort_verloren, doppelt] = [this.hin(), this.hin() / 2, w.ob(0.05), w.ob(0.08), w.ob(0.08) ? w.von(0, 5000) : null];
		const kopf = Object.fromEntries(new Headers(o.headers));
		const body = o.body ? JSON.parse(String(o.body)) : undefined;
		const ankommen = async () => {
			const um = jetzt();
			const erster = !!tipp && tipp.ankunft === null;
			if (erster) tipp.ankunft = um;
			const r = await rufen(o.method ?? 'GET', weg, { cookies: { hus_sitzung: sitzung }, kopf, ...(body ? { body } : {}) });
			// Face ID fragt erst nach. Ausgeführt ist damit nichts.
			if (tipp && r.daten?.freigabe) tipp.ankunft = null;
			// Kam er doppelt an, ging der andere hinaus.
			else if (erster) [tipp.status, tipp.hinaus] = [r.daten?.verfallen === 'doppelt' ? 200 : r.status, r.daten?.fahrten && Object.values(r.daten.fahrten as Record<string, Unterwegs>).flatMap((x) => Object.keys(x.nach))];
			else if (tipp && r.status === 200 && !galt(tipp)) tipp.doch = true;
			if (weg === '/schalten') sagen(`  → ${kopf[AUFTRAG_KOPF]?.split(' ')[2]} ${body.id ?? body.ablauf} ${body.was ?? ''}: ${r.status}`, r.daten);
			if (erster) nachsehen(tipp, um, r.status, r.daten);
			return { r, um };
		};
		const abbruch = new Promise<never>((_, nein) => o.signal?.addEventListener('abort', () => nein(new DOMException('abgebrochen', 'AbortError'))));
		abbruch.catch(() => undefined);
		const weiter = (async () => {
			await pause(hin);
			if (weg_verloren) throw new TypeError('Load failed');
			if (doppelt !== null) void pause(doppelt).then(ankommen).catch(() => undefined);
			const { r, um } = await ankommen();
			await pause(zurueck);
			if (antwort_verloren) {
				if (weg === '/schalten') sagen(`  Die Antwort auf ${body.id ?? body.ablauf} ${body.was ?? ''} geht verloren`);
				if (tipp) tipp.verloren = true;
				throw new TypeError('Load failed');
			}
			return new Response(JSON.stringify(r.daten ?? {}), { status: r.status, headers: { 'x-an': String(um), ...(r.kopf.get(ZEIT_KOPF) ? { [ZEIT_KOPF]: r.kopf.get(ZEIT_KOPF)! } : {}) } });
		})();
		weiter.catch(() => undefined);
		return Promise.race([weiter, abbruch]);
	}
	reissen() {
		for (const q of this.quellen) q.reissen();
	}
}

/** Der Ereignisstrom, wie ihn der Browser liest, mit seinem eigenen Verzug und immer in der richtigen Reihenfolge. */
class Quelle {
	static OPEN = 1;
	static CLOSED = 2;
	readyState = 0;
	/** Seit wann etwas ankommt. */
	offen_seit = Infinity;
	onerror: (() => void) | null = null;
	#hoerer = new Map<string, (e: object) => void>();
	#lauf = 0;
	readonly #telefon = wessen.getStore()!;
	/** Vorher kommt das Nächste nicht an. */
	#frei = 0;
	/** Eins nach dem anderen. Uhren allein leisten das nicht: Von zweien, die zugleich fällig sind, läuft nicht immer die ältere zuerst ab. */
	#zugestellt: Promise<void> = Promise.resolve();
	#schliessen = () => {};
	constructor() {
		this.#telefon.netz.quellen.add(this);
		void this.#verbinden();
	}
	addEventListener(art: string, f: (e: object) => void) {
		this.#hoerer.set(art, f);
	}
	async #verbinden() {
		const [lauf, { netz, sitzung }] = [++this.#lauf, this.#telefon];
		await pause(netz.hin() / 2);
		if (lauf !== this.#lauf) return;
		const { antwort } = await rufen('GET', '/live', { cookies: { hus_sitzung: sitzung } });
		const leser = antwort.body!.pipeThrough(new TextDecoderStream()).getReader();
		this.#schliessen = () => void leser.cancel().catch(() => undefined);
		if (lauf !== this.#lauf) return this.#schliessen();
		for (let rest = ''; ; ) {
			const { value, done } = await leser.read().catch(() => ({ value: undefined, done: true }));
			if (done || lauf !== this.#lauf) break;
			const teile = (rest + value).split('\n\n');
			rest = teile.pop()!;
			for (const t of teile) {
				const [art, daten, id] = [/^event: (.*)$/m.exec(t)?.[1], /^data: (.*)$/m.exec(t)?.[1], /^id: (.*)$/m.exec(t)?.[1]];
				if (!art) continue;
				const wann = (this.#frei = Math.max(this.#frei, jetzt() + w.von(10, 120), netz.stockt));
				this.#zugestellt = this.#zugestellt
					.then(() => pause(Math.max(0, wann - jetzt())))
					.then(() => {
						if (lauf !== this.#lauf) return;
						if (this.readyState !== 1) this.offen_seit = jetzt();
						this.readyState = 1;
						// Holt die Seite daraufhin die Leitung neu, gehört auch die zu diesem Telefon.
						wessen.run(this.#telefon, () => this.#hoerer.get(art)?.({ data: daten, lastEventId: id ?? '' }));
					});
			}
		}
		if (lauf === this.#lauf) this.reissen();
	}
	reissen() {
		if (this.readyState === 2) return;
		this.#lauf++;
		this.#schliessen();
		this.readyState = 0;
		wessen.run(this.#telefon, () => this.onerror?.());
		setTimeout(() => this.readyState !== 2 && void this.#verbinden(), 2000);
	}
	close() {
		this.readyState = 2;
		this.#lauf++;
		this.#schliessen();
		this.#telefon.netz.quellen.delete(this);
	}
}

/* ---------- Wer da tippt ---------- */

const iphone = nachgebautes_geraet('https://hus.test');
class Telefon {
	live!: Live;
	readonly netz = new Netz();
	#nr = 0;
	/** Seit wann ihr nichts mehr im Weg steht. */
	gut_seit = 0;
	/** Wann sie zuletzt aufwachte. */
	erwacht = -Infinity;
	constructor(
		readonly wer: string,
		readonly sitzung: string
	) {}
	schliessen = () => {};
	oeffnen(Klasse: typeof Live) {
		this.live = new Klasse(haus(), Date.now());
		this.schliessen = wessen.run(this, () => this.live.starten());
		this.gut_seit = jetzt();
	}
	stockt(ms: number) {
		this.netz.stockt = Math.max(this.netz.stockt, jetzt() + ms);
		this.gut_seit = Math.max(this.gut_seit, this.netz.stockt);
		sagen(`Netz von ${this.wer} stockt ${(ms / 1000).toFixed(1)} s`);
	}
	async tippen(a: { id: string; was: string; wert?: number }) {
		const t = tippt(this.wer, a.was, a.id);
		sagen(`${this.wer} tippt ${a.id} ${a.was}${a.wert === undefined ? '' : ` ${a.wert}`}`, this.sieht(a.id));
		t.war_zu = a.was === 'zu' && this.live.haus.geraete[a.id]?.stand === 'zu';
		const los = wessen.run(this, () => (a.id === 'ablauf' ? this.live.ablauf('nacht') : this.live.tun(a)));
		// Soll er genau dorthin, wo er laut Seite gerade ist, weiß sie nicht, wohin er fährt. Und steht die Tür davor offen, rechnet sie nicht damit, dass er mitfährt.
		t.gezeigt = t.ids.filter((id) => this.live.haus.geraete[id]?.faehrt && this.live.haus.geraete[id].ziel === a.wert && !this.live.bestaetigt.geraete[id].weg && this.live.bestaetigt.geraete[id].pos !== a.wert);
		// Einen Rollladen lässt mancher gleich nach „Stopp“ weiterfahren, noch ehe er steht.
		if (a.was === 'stopp' && [LADEN, VOR_TUER, ZIMMER].includes(a.id) && w.ob(0.4)) setTimeout(() => void this.tippen({ id: a.id, was: 'pos', wert: w.eins([0, 0, 30, 100]) }).catch(absturz), w.von(80, 700));
		const ja = await los;
		if (a.was !== 'stopp') return;
		// Wer sieht, dass es trotzdem weiterfährt, tippt noch einmal.
		if (w.ob(0.6)) setTimeout(() => this.#faehrt_noch(a.id) && void this.tippen(a).catch(() => undefined), w.von(300, 4500));
		if (!ja) return;
		// Hus nahm es an, und das steht auf dieser Seite. Gezählt wird ab da, wo es ankam: Danach kann schon jemand anders getippt haben.
		sagen(`${this.wer} sieht: „Stopp“ für ${a.id} ist angenommen`);
		for (const id of t.ids) if (t.ankunft !== null && (motoren[id].halt?.um ?? -1) < t.ankunft) motoren[id].halt = { um: t.ankunft, wer: this.wer, getippt: t.um };
	}
	#faehrt_noch = (id: string) => (id.startsWith('raum:') ? gemeint(id) : [id]).some((x) => this.live.haus.geraete[x]?.faehrt);
	sieht = (id: string) => (id === 'ablauf' || id.startsWith('raum:') ? '' : (({ stand, faehrt, zu, weg, pos }: Geraet) => ({ stand, faehrt, zu, weg, pos }))(this.live.haus.geraete[id]));
	/** Öffnen mit Face ID, vorbei an der Seite: Die fragt dafür den Browser. Bis jemand zustimmt, vergeht Zeit. */
	async auf(id: string) {
		const seite = `tuer-${this.wer}`;
		const senden = (nr: number, dazu: object, t?: Tipp) => this.netz.fragen('/schalten', { method: 'POST', body: JSON.stringify({ id, was: 'auf', ...dazu }), headers: { [AUFTRAG_KOPF]: zettel_schreiben({ seite, nr, bis: serverzeit() + GILT_MS }) } }, this.sitzung, t);
		sagen(`${this.wer} öffnet ${id}`);
		const nr = ++this.#nr;
		const frage = (await (await senden(nr, {})).json()) as { freigabe?: never };
		if (!frage.freigabe) return;
		if (w.ob(0.4)) await pause(w.von(500, 6000));
		sagen(`${this.wer} stimmt zu`);
		const t = tippt(this.wer, 'auf', id);
		for (const x of t.ids) zugestimmt.set(x, t.um);
		await senden(nr, { beweis: iphone.zustimmen(frage.freigabe) }, t);
	}
}
/** Wann zuletzt jemand mit Face ID zustimmte, dass es aufgeht. */
const zugestimmt = new Map<string, number>();
let telefone: Telefon[];

/** `document` und `window` für beide Seiten zugleich. Was eine Seite hier hört, geschieht auf ihrem Telefon. */
class Buehne extends EventTarget {
	addEventListener(art: string, f: (e: Event) => void) {
		super.addEventListener(art, AsyncLocalStorage.bind(f));
	}
}
function umgebung() {
	const { EventSource, document, window, fetch } = globalThis;
	Object.assign(globalThis, {
		EventSource: Quelle,
		document: Object.assign(new Buehne(), { visibilityState: 'visible' }),
		window: new Buehne(),
		fetch: async (weg: string, o: RequestInit = {}) => {
			const t = wessen.getStore()!;
			const a = weg === '/schalten' ? JSON.parse(String(o.body)) : null;
			return t.netz.fragen(weg, o, t.sitzung, a && tipps.findLast((x) => x.wen === t.wer && x.id === (a.id ?? 'ablauf') && x.was === (a.was ?? 'an') && x.ankunft === null));
		}
	});
	return () => void Object.assign(globalThis, { EventSource, document, window, fetch });
}

/* ---------- Was stimmen muss ---------- */

/** Was Hus zuletzt an wen schickte. `dort`: Er stand schon da, wo er hin soll, oder Home Assistant lehnte ab. */
const befohlen = new Map<string, { um: number; dort: boolean }>();
const stopps: { um: number; ids: string[] }[] = [];
/** Wann Home Assistant zuletzt auf ein „Stopp“ erst spät antwortete. */
let spaet_geantwortet = -Infinity;
/** So lange antwortet Home Assistant auf diesen Dienst nicht. `frei`: seit wann wieder. */
const frei = new Map<string, number>();
function haengen(dienst: string, ms: number) {
	s.haengt.add(dienst);
	frei.delete(dienst);
	setTimeout(() => {
		s.haengt.delete(dienst);
		frei.set(dienst, jetzt());
		if (dienst === 'stop_cover') spaet_geantwortet = jetzt();
	}, ms);
}

/** Nach dem, was es zuletzt sagte. Nennt es keine Stellung, gilt „offen“ als ganz offen. */
const ganz_offen = (id: string) => ((wo) => typeof wo !== 'number' || wo >= 95)(s.zustand(id)?.attributes.current_position);
/** Sätze h, k und l, gleich nachdem Hus etwas zu einem Tipp sagte. `um`: wann er ankam. */
function nachsehen(t: Tipp, um: number, status: number, daten: { verfallen?: string } | null = null) {
	if (t.was === 'stopp') return stopp_nachsehen(t, um, status);
	// Beim Öffnen tippt hier eine andere Seite, für die zählt das eigene „Stopp“ wie das eines anderen.
	if (daten?.verfallen === 'gestoppt' && t.was !== 'auf') pruefen('l) Das eigene „Stopp“ verwirft nichts, was danach kam', fremder_halt(t), '', t.wen, t.id, t.was, gehalten.filter((x) => t.ids.includes(x.id)).slice(-4));
	if (![200, 502].includes(status) || !Object.hasOwn(TORE, t.id) || um < leitung_seit) return;
	const [dienst, dorthin, dort] = t.was === 'zu' ? ['close_cover', 'closing', 'closed'] : ['open_cover', 'opening', 'open'];
	if (status === 502) {
		const dabei = (x: Motor['rufe'][number]) => x.dienst === dienst && (x.um >= um - 300 || (x.haengt && (frei.get(dienst) ?? Infinity) > um - LATENZ));
		return pruefen('k) Ein Fehler, und hinaus ging nichts', t.ids.some((id) => motoren[id].rufe.some(dabei)) || losgeschickt.some((x) => x.dienst === dienst), '', t.wen, t.id, t.was);
	}
	for (const id of t.ids) {
		const m = motoren[id];
		const seit = jetzt() - um + LATENZ;
		/** Das letzte „Stopp“ davor. Was vorher hinausging, zählt danach nicht mehr, und dass er noch fährt, sagt er vielleicht nur noch nicht anders. Scheiterte es in Home Assistant oder startete Hus seitdem neu, gilt, was er sagt. */
		const halt = m.rufe.findLast((x) => x.dienst === 'stop_cover' && x.um < um && x.um > gestartet && !x.abgelehnt)?.um ?? -Infinity;
		/** Danach, eben erst, oder eben davor und seitdem nichts anderes. */
		const gilt = m.rufe.filter((x) => !x.abgelehnt);
		const geschickt = gilt.some((x) => x.um >= um && x.dienst === dienst) || losgeschickt.some((x) => x.dienst === dienst && x.ids.includes(id)) || gilt.findLast((x) => x.um < um && x.um > Math.max(halt, um - 5100) && x.dienst !== 'stop_cover')?.dienst === dienst;
		const schon = war(id, seit, ['unavailable', '']) || (war(id, seit, [dort]) && (t.was === 'zu' || ganz_offen(id))) || (war(id, seit, [dorthin]) && (jetzt() - halt > 2900 || gemeldet.get(id)!.some((x) => x.stand === dorthin && x.um > halt)));
		if (!geschickt && !schon && !fremder_halt(t)) pruefen('k) Angenommen, aber nie hinausgegangen', false, halt > -Infinity && jetzt() - halt < 3000 ? 'gleich nach einem „Stopp“' : m.rufe.some((x) => x.abgelehnt && x.dienst === dienst && um - x.um < 5100) ? 'eben scheiterte es' : '', t.wen, id, t.was, { stand: zuletzt(id).stand, steht: m.pos });
	}
}
/** Hielt etwas anderes als das eigene „Stopp“ davon etwas an, seit der Tipp gegeben war? Wie alt er ist, weiß Hus nur auf ein paar Sekunden genau. */
const fremder_halt = (t: Tipp) =>
	tipps.some((x) => x.was === 'stopp' && x.wen !== t.wen && x.ankunft !== null && x.ankunft > t.um - 5000 && x.ids.some((id) => t.ids.includes(id))) || gehalten.some((x) => t.ids.includes(x.id) && x.um > t.um - 4000 && x.warum !== 'stop_cover');

function stopp_nachsehen(t: Tipp, um: number, status: number) {
	if (status === 409 || status >= 500 || haus().leitung !== 'ja' || um < leitung_seit + 1000) return;
	for (const id of t.ids) {
		const [m, z, b] = [motoren[id], zuletzt(id), befohlen.get(id)];
		// Für den ganzen Raum: Wollte dieselbe Seite von diesem einen danach schon etwas anderes, gilt das. Ebenso, was jemand anders später tippte und was früher ankam.
		const da = (x: Tipp) => t.ids.length > 1 && x.ankunft !== null && x.ankunft <= um && galt(x);
		if (m.luecke || tipps.some((x) => x !== t && x.um > t.um && x.ids.includes(id) && (x.wen === t.wen || da(x)))) continue;
		const faehrt = ['opening', 'closing'].includes(z.stand) && ruhig(id, um);
		/** Losgeschickt, und dazu gesagt hat er noch nichts. */
		const vielleicht = !!b && !b.dort && b.um > gestartet && b.um < um - 50 && um - b.um < 9000 && z.um < b.um && m.berichtet < b.um;
		const ungesagt = m.ungesagt(um) && !m.haelt_gleich;
		if (!faehrt && !vielleicht && !ungesagt) continue;
		const umstand = m.umbenannt > (b?.um ?? z.um) ? 'er heißt nur anders' : um - m.umgestellt < 12_000 ? 'unterwegs kam ein neues Ziel' : um - spaet_geantwortet < 1100 ? 'die Antwort auf das erste kam spät' : '';
		pruefen('h) „Stopp“ geht an jeden, der fahren könnte', stopps.some((x) => x.ids.includes(id) && x.um >= um - 2050), umstand, id, { faehrt, vielleicht, ungesagt, status, von: t.wen });
	}
}

/** Was gerade nicht „zu“ sagt. Am Griff genügt einer von beiden, solange der andere schweigt. */
const nicht_alles_zu = (sagt: (id: string, zu: string) => boolean) => [
	...Object.values(TORE).flat().filter((x) => !sagt(x, 'closed')),
	...baum().filter((k) => !sagt(k, 'off')),
	...(tuer_offen() || zuletzt(GRIFF).stand === 'tilted' || !(sagt(GRIFF, 'closed') || sagt(AM_GRIFF, 'off')) ? [GRIFF] : [])
].map((id) => [id, zuletzt(id)] as const);
/** Hängt nur eine Gruppe an „offen“, und alle Kontakte darin sagen „zu“, zeigt Hus sie nicht als Zeile, und der Satz weiß nichts davon. Am Schloss steht es trotzdem. */
const alles_zu = (sagt: (id: string, zu: string) => boolean) => nicht_alles_zu(sagt).every(([id]) => id === KONTAKTE || id === INNEN);
const steht_da = (h: Haus) => tueren_satz(h).map((x) => x.text).join('');

/** Sätze c, e, i und j, am Server und auf den Seiten. */
function lesen() {
	schloss_mitschreiben();
	for (const id of [TOR, KARG, SCHUPPEN, EINS]) motoren[id].angekommen();
	const h: Haus = haus();
	const da = h.leitung === 'ja' && jetzt() - leitung_seit > 3000;
	const tuer_ruht = jetzt() - umgehaengt.um > LATENZ && [SCHLOSS, ...baum()].every((x) => ruhig(x));
	if (da) {
		for (const [id, l] of Object.entries(TORE)) if (h.geraete[id]?.stand === 'zu' && !h.geraete[id].weg && l.every((x) => ruhig(x))) pruefen('c) „zu“ am Server', l.every((x) => zuletzt(x).stand === 'closed'), '', id, l.map(zuletzt));
		const schloss = h.geraete[SCHLOSS];
		if (schloss && abgeschlossen(schloss) && tuer_ruht) pruefen('c) „abgeschlossen“ am Server', s.zustand(SCHLOSS)!.state === 'locked' && !nicht_zu(), '', schloss, nicht_zu());
		if (/^Alles zu/.test(steht_da(h)) && tuer_ruht && [GRIFF, AM_GRIFF, ...Object.values(TORE).flat()].every((x) => ruhig(x))) pruefen('c) „Alles zu“ am Server', alles_zu((x, zu) => zuletzt(x).stand === zu), '', steht_da(h), nicht_alles_zu((x, zu) => zuletzt(x).stand === zu), darin);
	}
	for (const t of telefone) {
		// Wer etwas selbst losschickte, kann es anhalten, auch wenn er sonst gerade nichts erfährt. Nach neun Sekunden darf der Zweifel zu Ende sein. Fällt der Antrieb aus, reicht Home Assistant auch „Stopp“ nicht mehr weiter.
		for (const [id, l] of Object.entries(MIT_STOPP)) {
			// Ein Rollladen, der nach der Seite schon dort steht, zeigt nichts. Kam der Tipp doppelt an und wurde beim ersten Mal abgelehnt, steht auf ihr der Fehler. Und
			// ging die Antwort verloren, und er hielt seit dem Tippen schon einmal oder kurz davor, hält sie das für die eigene Fahrt.
			const m = l.map((x) => motoren[x]).find((x) => x.faehrt && !(x.wegen?.status! >= 400) && !(x.wegen?.verloren && gehalten.some((y) => y.id === x.id && y.um > x.wegen!.um - 3000)) && !x.luecke && !x.nochmal && !x.haelt_gleich && !war(x.id, 2000, ['unavailable', '']) && x.wegen?.wen === t.wer && ((x.wegen.was === 'zu' && !x.wegen.war_zu) || (x.wegen.was === 'pos' && x.wegen.gezeigt?.includes(id))) && x.wegen.um > t.erwacht && jetzt() - x.wegen.um < 9000);
			if (m && !tipps.some((x) => x.wen === t.wer && x.um > m.wegen!.um && x.ids.includes(l[0]))) pruefen('e) Wer es losschickte, kann es anhalten', !!t.live.haus.geraete[id].faehrt, m.wegen!.verloren ? 'die Antwort ging verloren' : '', t.wer, id, t.live.haus.geraete[id]);
		}
		// Das stumme Tor: Solange es fährt und seit dem eigenen „Schließen“ weder zu war noch angehalten wurde, steht „Stopp“ da, auch wenn ein anderer schneller war und für diesen Tipp nichts hinausging.
		const [stumm, eigen] = [motoren[STILL], tipps.findLast((x) => x.wen === t.wer && x.id === STILL)];
		if (
			stumm.faehrt === 'zu' && stumm.wegen && eigen?.was === 'zu' && !eigen.war_zu && eigen.status === 200 && !eigen.verloren && eigen.um > Math.max(t.erwacht, gestartet, leitung_seit) && jetzt() - eigen.um < 60_000 &&
			!stumm.luecke && !gemeldet.get(STILL)!.some((x) => x.um > eigen.um && x.stand !== 'open') && !stumm.rufe.some((x) => x.um > eigen.um && x.dienst !== 'close_cover')
		) pruefen('e) Fährt ein stummes Tor, kann es jeder anhalten, der es schloss', !!t.live.haus.geraete[STILL].faehrt, stumm.wegen === eigen ? '' : 'für ihn ging nichts hinaus', t.wer, { vor: Math.round(jetzt() - eigen.um) }, t.live.haus.geraete[STILL]);
		if (jetzt() - t.gut_seit > 40_000 && da) pruefen('i) Ist das Netz wieder gut, ist die Seite wieder sicher', t.live.sicher && t.live.steht, '', t.wer, { sicher: t.live.sicher, steht: t.live.steht });
		// Steht das Band da oder „wird geprüft …“, behauptet die Seite nichts. Fehlt Home Assistant, sagt sie, von wann der Stand ist.
		if (!t.live.steht || !t.live.geprueft || t.live.haus.leitung !== 'ja') continue;
		// Stockt ihr Netz, kann sie es nicht wissen. Dass gar nichts mehr kommt, fällt erst nach 50 Sekunden auf (STILLE_MS).
		if (t.netz.stockt > jetzt() - 2000) continue;
		const ruhen = (was: Telefon | string, ms: number) => jetzt() - (gestellt.get(was) ?? -Infinity) > ms;
		for (const id of [LADEN, VOR_TUER]) if (ruhen(t, 90_000) && ruhen(id, 10_000)) pruefen('m) Die Lamellen stehen auf der Seite, wie sie gemeldet sind', t.live.haus.geraete[id].weg || t.live.haus.geraete[id].neigung === h.geraete[id].neigung, '', t.wer, id, [t.live.haus.geraete[id].neigung, h.geraete[id].neigung]);
		const eben = (x: string, zu: string) => war(x, 10_000, [zu]);
		for (const [id, l] of Object.entries(TORE)) if (t.live.haus.geraete[id]?.stand === 'zu') pruefen('c) „zu“ auf einer Seite', l.every((x) => eben(x, 'closed')), '', t.wer, id, l.map((x) => gemeldet.get(x)?.slice(-4)));
		if (jetzt() - umgehaengt.um > 10_000) {
			if (abgeschlossen(t.live.haus.geraete[SCHLOSS])) pruefen('c) „abgeschlossen“ auf einer Seite', eben(SCHLOSS, 'locked') && baum().every((k) => eben(k, 'off')), '', t.wer, t.live.haus.geraete[SCHLOSS]);
			if (/^Alles zu/.test(steht_da(t.live.haus)) && [GRIFF, AM_GRIFF].every((x) => jetzt() - zuletzt(x).um > 10_000)) pruefen('c) „Alles zu“ auf einer Seite', alles_zu(eben), '', t.wer, steht_da(t.live.haus), nicht_alles_zu(eben), darin);
		}
		// Holt sie die Leitung gerade neu, gilt vier Sekunden lang noch der alte Stand, dann steht „Keine Verbindung“ da.
		if (![...t.netz.quellen].some((q) => q.readyState === 1 && jetzt() - q.offen_seit > 1000)) continue;
		for (const [id, l] of Object.entries(MIT_STOPP)) {
			const [alle, faehrt] = [l.map((x) => motoren[x]), !!t.live.haus.geraete[id].faehrt];
			// Wer fährt und das meldet, lässt sich anhalten.
			const m = alle.filter((x) => x.meldet && x.faehrt && !x.luecke);
			if (m.some((x) => war(x.id, 0, ['opening', 'closing']) && jetzt() - zuletzt(x.id).um > 3000)) pruefen('e) Was fährt, lässt sich anhalten', faehrt, '', t.wer, id, t.live.haus.geraete[id]);
			// Fuhr es seit dem letzten Tipp und steht längst wieder, steht „Stopp“ nicht mehr da.
			const letzter = tipps.findLast((x) => x.wen === t.wer && x.ids.includes(l[0]));
			// Hängt der Tipp noch im Netz oder ging er verloren, geht er vielleicht erst noch hinaus: 25 Sekunden wartet die Seite, dann noch zehn.
			if (letzter && letzter.ankunft === null && jetzt() - letzter.um < 37_000) continue;
			// Startete Hus seitdem neu, weiß es von einem, der sich nicht rührt, erst nach 75 Sekunden, dass er steht.
			if (letzter && letzter.um < gestartet && jetzt() - gestartet < 80_000) continue;
			if (faehrt && alle.every((x) => x.meldet && !x.faehrt && !x.luecke && jetzt() - zuletzt(x.id).um > 12_000 && x.gehoert > (letzter?.ankunft ?? letzter?.um ?? -Infinity))) pruefen('e) Was wieder steht, zeigt kein „Stopp“ mehr', false, '', t.wer, id, t.live.haus.geraete[id]);
		}
	}
}
let leitung_seit = 0;

/* ---------- Der Lauf ---------- */

const wert = (id: string, was: object) => [id, { sichtbar: true, ...was }] as const;
/** Jeder Startwert fängt mit demselben Haus an, und von dem davor ist nichts mehr da. */
async function aufbauen() {
	for (const l of [spur, verletzt, tipps, gehalten, stopps, losgeschickt]) l.length = 0;
	for (const m of [gefunden, gemeldet, zugestimmt, befohlen, frei, aufgefahren]) m.clear();
	Object.assign(darin, { [KONTAKTE]: [INNEN, K2], [INNEN]: [K1] });
	[umgehaengt, spaet_geantwortet, leitung_seit, langsam, eilig] = [{ um: -Infinity, davor: [] }, -Infinity, 0, 0, 0];
	Object.assign(merkt, { reihenfolge: new Reihenfolge(serverzeit()), fahrten: new Fahrten(serverzeit()) });
	await leeren();
	s = await spielhaus({ tempo: 1, zeit: 'abend' });
	// Was gerade fließt, hängt an der Uhrzeit.
	s.zaehler_anhalten();
	for (const id of [LADEN, VOR_TUER]) s.setzen(id, s.zustand(id)!.state, { supported_features: 255, current_tilt_position: 0 });
	// An der Scheune weiß nur die Gruppe, dass es Tore sind.
	for (const [id, attribute] of [[STILL, { device_class: 'gate' }], [KARG, { device_class: 'gate' }], [SCHUPPEN, { device_class: 'garage' }], [EINS, {}], [ZWEI, {}], [BEIDE, { device_class: 'garage', entity_id: [EINS, ZWEI] }]] as const) s.dazu(id, 'open', { friendly_name: id.split('.')[1], ...attribute }, 'garage');
	for (const k of [K1, K2, K3]) s.dazu(k, 'off', { device_class: 'door', friendly_name: k.split('.')[1] }, 'garage');
	// Ohne Klasse zeigt Hus ihn nicht und hört auch nicht auf ihn, bis er in die Gruppe kommt.
	s.dazu(FREMD, 'off', { friendly_name: 'fluegel_fremd' }, 'garage');
	s.dazu(INNEN, 'off', { device_class: 'door', friendly_name: 'innere_gruppe', entity_id: darin[INNEN] }, 'garage');
	s.setzen(KONTAKTE, 'off', { entity_id: darin[KONTAKTE] });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	await einrichtung_laden(JSON.stringify({ geraete: Object.fromEntries([wert(SCHLOSS, { angaben: { tuer: KONTAKTE } }), wert(VOR_TUER, { angaben: { tuer: GRIFF } }), ...['cover.rollladen_3', 'cover.rollladen_4'].map((id) => wert(id, { sichtbar: false }))]) }));
	// Alles andere im Haus ist zu, sonst hieße es nie „Alles zu“.
	for (const g of Object.values(haus().geraete)) if (g.art === 'oeffnung') for (const id of [g.id, g.id.replace(/^sensor\./, 'binary_sensor.')]) if (s.zustand(id)) s.setzen(id, id.startsWith('sensor.') ? 'closed' : 'off');
	await db.insert(ablauf).values({ id: 'nacht', name: 'Gute Nacht', titel: 'Gute Nacht', symbol: 'mond', entity: 'script.gute_nacht', freigabe: false, pruefungen: [{ soll: 'zu', text: 'Tor zu', ids: [TOR] }, { soll: 'ab', text: 'Garagentür abgeschlossen', ids: [SCHLOSS] }] });
	await neu_bauen();
	const b = await person('Anna');
	const anna_sitzung = (await sitzung_anlegen(b.id)).id;
	const ben = (await sitzung_anlegen((await person('Ben')).id)).id;
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: b.id })).klartext;
	const { daten } = await rufen('POST', '/passkey', { cookies: { hus_sitzung: anna_sitzung }, body: { was: 'beginnen' } });
	await rufen('POST', '/passkey', { cookies: { hus_sitzung: anna_sitzung }, body: { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) } });
	telefone = [new Telefon('Anna', anna_sitzung), new Telefon('Ben', ben)];
	motoren = Object.fromEntries([new Motor(TOR, { impuls: true, wendet: true }), new Motor(STILL, { schweigsam: true, langsam: true }), new Motor(KARG, { ohne_stellung: true, impuls: true, traege: true }), new Motor(SCHUPPEN, { umschalter: true, traege: true }), new Motor(EINS, { impuls: true }), new Motor(ZWEI, { traege: true }), new Motor(LADEN, { laden: true, traege: true }), new Motor(VOR_TUER, { laden: true, wendet: true, traege: true, am_ende: true })].map((m) => [m.id, m]));
}
let key: string;
/** Was am Ende wieder weg muss. */
const zurueck: (() => void)[] = [];
async function abbauen() {
	for (const t of telefone) t.schliessen();
	// Was noch im Netz hängt, kommt erst an, bevor die Attrappen weg sind.
	await pause(30_000);
	datenbank.wartet = async () => {};
	zurueck.splice(0).forEach((f) => f());
	haus_beenden();
	await s.schliessen();
}

/** Wann Hus etwas losschickte. Bis es bei Home Assistant ankommt, vergeht Zeit, und was inzwischen geschah, konnte Hus nicht wissen. */
type Ruf = { um: number; dienst: string; ids: string[]; was: string; ziel?: number };
const losgeschickt: Ruf[] = [];
function gerade_los(was: string): Pick<Ruf, 'um' | 'ziel'> {
	const i = losgeschickt.findIndex((x) => x.was === was);
	if (i < 0) return { um: jetzt() };
	const davor = losgeschickt.splice(0, i + 1);
	const dieser = davor.pop()!;
	// Was davor hinausging und nie ankam, blieb hängen, als die Leitung riss.
	for (const x of davor) for (const id of x.ids) motoren[id]?.vergeblich(x.dienst, x.um);
	return dieser;
}

/** Was bei Home Assistant ankommt, führen die Antriebe aus. */
function mitlesen() {
	const { prototype } = WebSocket;
	const senden = prototype.send;
	prototype.send = function (daten) {
		const m = JSON.parse(String(daten)) as { type: string; service?: string; service_data?: { position?: number }; target?: { entity_id: string[] } };
		if (m.type === 'call_service' && !an_lamellen(m.service!)) {
			const [um, ids, dienst] = [jetzt(), (m.target?.entity_id ?? []).flatMap(gemeint), m.service!];
			losgeschickt.push({ um, dienst, ids, was: `${dienst} ${m.target?.entity_id}`, ziel: m.service_data?.position });
			if (dienst === 'stop_cover') stopps.push({ um, ids });
			// Auch wenn Home Assistant dabei scheitert oder die Leitung reißt: Vielleicht fährt es trotzdem auf, und dann muss es sich anhalten lassen.
			if (dienst === 'open_cover') for (const id of ids) aufgefahren.set(id, um);
		}
		return senden.call(this, daten);
	};
	const push = s.aufrufe.push.bind(s.aufrufe);
	s.aufrufe.push = (...l) => {
		for (const a of l) {
			const wen = a.ziel;
			if (an_lamellen(a.service)) {
				const neigung = a.service === 'open_cover_tilt' ? 100 : a.service === 'close_cover_tilt' ? 0 : a.daten.tilt_position;
				sagen(`  HA: ${a.service} ${wen.join(', ')} ${neigung}`);
				for (const id of wen) setTimeout(() => (gestellt.set(id, jetzt()), s.setzen(id, s.zustand(id)!.state, { current_tilt_position: neigung })), w.von(100, 4000));
				continue;
			}
			const { um, ziel = a.service === 'open_cover' ? 100 : 0 } = gerade_los(`${a.service} ${wen}`);
			sagen(`  HA: ${a.service} ${wen.join(', ')}${a.service === 'set_cover_position' ? ` ${ziel}` : ''}`);
			const schuld = a.service === 'lock' ? nicht_zu(um) : undefined;
			pruefen('b) Kein Riegel bei offener Tür', !schuld, schuld === INNEN ? 'eine Gruppe in der Gruppe' : um - umgehaengt.um < 4000 ? 'eben erst dazugekommen' : '', schuld, zuletzt(schuld ?? KONTAKTE), darin);
			// Was ein Skript in Home Assistant schaltet, sieht Hus erst am Tor.
			if (a.service === 'turn_on' && wen[0] === 'script.gute_nacht') (motoren[TOR].befehl('close_cover', um), (motoren[TOR].gestoert = true));
			for (const id of wen.flatMap((x) => (x === BEIDE ? [EINS, ZWEI] : [x]))) {
				const m = motoren[id];
				if (!m) continue;
				const abgelehnt = wen.some((x) => s.kaputt.has(x));
				if (m.tor && a.service !== 'stop_cover' && a.service !== 'close_cover') pruefen('g) Ein Tor geht nur mit Face ID auf', um - (zugestimmt.get(id) ?? -Infinity) < 30_000, '', id, a.service);
				if (m.tor && ruhig(id, um) && !m.luecke) {
					const [stand, davor] = [zuletzt(id), m.rufe.at(-1)];
					const eben_gestoppt = m.rufe.some((x) => x.dienst === 'stop_cover' && um - x.um < 3100);
					if (a.service !== 'open_cover') pruefen('d) Kein Impuls an ein geschlossenes Tor', stand.stand !== 'closed' || um - (aufgefahren.get(id) ?? -Infinity) < 10_500, '', id, a.service, stand);
					if (a.service === 'close_cover') pruefen('d) Kein „Zu“ an ein Tor, das schon schließt', stand.stand !== 'closing' || eben_gestoppt || m.unbeantwortet('open_cover', um), '', id, stand);
					if (a.service === 'open_cover') pruefen('d) Kein „Auf“ an ein Tor, das ganz offen steht', stand.stand !== 'open' || !ganz_offen(id) || m.unbeantwortet('close_cover', um), '', id, stand);
					if (davor?.dienst === a.service && a.service !== 'stop_cover' && !davor.abgelehnt) pruefen('d) Nicht zweimal dasselbe, ehe es sich meldet', um - davor.um > 4900 || davor.um < gestartet || stand.um > davor.um, '', id, a.service, { nach: Math.round(um - davor.um) });
				}
				m.rufe.push({ um, dienst: a.service, abgelehnt, haengt: s.haengt.has(a.service) });
				if (a.service !== 'stop_cover') befohlen.set(id, { um, dort: abgelehnt || (!m.faehrt && Math.abs(m.pos - ziel) <= 5) });
				// Scheitert eins der Ziele, führt Home Assistant den Aufruf gar nicht aus. Und an eins, das sich nicht meldet, reicht es nichts weiter.
				if (abgelehnt || m.luecke) m.vergeblich(a.service, um);
				else m.befehl(a.service, um, ziel);
			}
		}
		return push(...l);
	};
	const aufhoeren = zuhoeren((e) => {
		if (e.art !== 'protokoll') return;
		const l = gemeint(e.daten.geraet?.id ?? '');
		const eben = (x: string, was: string[]) => war(x, LATENZ * 2, was);
		sagen(`  Ereignis ${e.daten.text}`);
		if (e.daten.art === 'geschlossen') pruefen('c) Ereignis „geschlossen“', l.every((x) => eben(x, ['closed'])), '', l.map(zuletzt));
		// Geht der eine Flügel schon wieder zu, während der andere erst aufgeht, ist es trotzdem offen. So lange rechnet Hus mit einem, der sich nicht rührt.
		if (e.daten.art === 'geoeffnet') pruefen('c) Ereignis „geöffnet“', l.some((x) => eben(x, ['opening', 'open', 'closing'])) && l.every((x) => war(x, 80_000, ['opening', 'open', 'closing'])), '', l.map(zuletzt));
		if (e.daten.art === 'angehalten') pruefen('c) Ereignis „angehalten“', l.some((x) => eben(x, ['open'])) && l.every((x) => eben(x, ['open', 'closed'])), '', l.map(zuletzt));
		if (e.daten.art === 'abgeschlossen') pruefen('c) Ereignis „abgeschlossen“', eben(SCHLOSS, ['locked']) && (jetzt() - umgehaengt.um < LATENZ * 2 || baum().every((k) => eben(k, ['off']))), '', baum().map(zuletzt));
	});
	return () => {
		prototype.send = senden;
		aufhoeren();
	};
}
const aufgefahren = new Map<string, number>();

/** Was man auf der Seite antippen könnte, so wie sie gerade dasteht (components/Oeffnung.svelte, Rolllaeden.svelte). */
function knopf(t: Telefon): { id: string; was: string; wert?: number } | null {
	const g = t.live.haus.geraete;
	/** Ein Raum hat die Knöpfe für alle, sobald dort auch nur ein Rollladen steht. */
	const laeden = (id: string) => (id.startsWith('raum:') ? Object.values(g).filter((x) => x.art === 'rollladen' && `raum:${x.raum}` === id) : g[id]?.art === 'rollladen' ? [g[id]] : []);
	const id = w.eins([TOR, TOR, STILL, KARG, KARG, SCHUPPEN, SCHUPPEN, BEIDE, BEIDE, SCHLOSS, SCHLOSS, LADEN, VOR_TUER, VOR_TUER, EINS, GARAGE, ZIMMER, ZIMMER, 'ablauf']);
	if (id === 'ablauf') return w.ob(0.3) ? { id, was: 'an' } : null;
	const l = laeden(id);
	if (l.length) return l.some((x) => x.faehrt) && w.ob(0.5) ? { id, was: 'stopp' } : { id, was: 'pos', wert: w.eins([0, 0, 0, 100, 10, 30, 50, 70]) };
	if (!g[id] || id === EINS) return null;
	if (id === SCHLOSS) return g[id].zu || g[id].faehrt || t.live.unterwegs.has(id) ? null : { id, was: 'ab' };
	if (g[id].faehrt) return { id, was: 'stopp' };
	return g[id].weg || g[id].stand === 'zu' || t.live.unterwegs.has(id) ? null : { id, was: 'zu' };
}
/** Tippt auf „Schließen“, auch wenn die Seite inzwischen etwas anderes zeigt: Der Finger war schon unterwegs. Meldet sich das Tor nicht, gibt es den Knopf nicht. */
const schliessen = (t: Telefon, id: string) => void (t.live.haus.geraete[id]?.weg || t.tippen({ id, was: 'zu' }).catch(absturz));
const absturz = (e: unknown) => pruefen('Die Seite stürzt nicht ab', false, '', String((e as Error)?.stack ?? e));
function programm(id: string, was: string) {
	sagen(`Programm ${id} ${was}`);
	const t = tippt('Programm', was, id);
	t.ankunft = jetzt();
	void rufen('POST', '/api/v1/schalten', { body: { id, was }, kopf: { authorization: `Bearer ${key}` }, herkunft: null })
		.then((r) => {
			t.status = r.status;
			sagen(`  → Programm ${id} ${was}: ${r.status}`);
			nachsehen(t, t.ankunft!, r.status);
			if (was !== 'stopp') return;
			if (r.status === 200) for (const x of t.ids) if ((motoren[x].halt?.um ?? -1) < t.ankunft!) motoren[x].halt = { um: t.ankunft!, wer: 'Programm', getippt: t.um };
		})
		.catch(() => undefined);
}
function umbenennen(id: string) {
	motoren[id].umbenannt = jetzt();
	sagen(`${id} heißt jetzt anders`);
	s.setzen(id, s.zustand(id)!.state, { friendly_name: `Name ${Math.round(jetzt())}` });
}

function tuer_zu() {
	for (const k of [K1, K2, K3, FREMD]) setzen(k, 'off');
	for (const g of [INNEN, KONTAKTE]) setzen(g, 'off', { entity_id: darin[g] });
	if (s.zustand(SCHLOSS)!.state === 'locked') setzen(SCHLOSS, 'unlocked');
}
const tuer_geht_auf = () => ((k) => (sagen(`${k}: on`), setzen(k, 'on')))(w.eins([K1, K2, K3, FREMD]));

/** Was geschieht, und wie oft im Verhältnis zueinander. */
const GESCHEHEN: [number, (t: Telefon) => unknown][] = [
	[
		44,
		(t) => {
			const k = knopf(t);
			if (!k) return;
			void t.tippen(k).catch(absturz);
			// Wer erschrickt, tippt zweimal. Und manchmal tippen beide fast zugleich, jeder an seinem Telefon.
			if (w.ob(0.12)) setTimeout(() => void t.tippen(k).catch(absturz), w.von(80, 900));
			const anderer = telefone.find((x) => x !== t)!;
			if (w.ob(0.15)) setTimeout(() => ((x) => x && void anderer.tippen(x).catch(absturz))(VOR_TUER === k.id ? { id: ZIMMER, was: 'pos', wert: 0 } : knopf(anderer)), w.von(20, 700));
		}
	],
	[
		5,
		(t) => {
			// Jemand stellt die Lamellen, manchmal mitten in der Fahrt oder gleich nach „Stopp“.
			const [id, wert] = [w.eins([LADEN, VOR_TUER, ZIMMER]), w.eins([0, 40, 100])];
			sagen(`${t.wer} stellt die Lamellen an ${id} auf ${wert}`);
			gestellt.set(t, jetzt());
			void wessen.run(t, () => t.live.tun({ id, was: 'neigung', wert })).catch(absturz);
		}
	],
	[
		7,
		() => {
			const id = w.eins([TOR, TOR, STILL, KARG, BEIDE, SCHUPPEN, SCHUPPEN]);
			void telefone[0]
				.auf(id)
				.then(() => {
					// Kaum unterwegs, heißt es anders, und jemand hält es an.
					if (w.ob(0.4)) umbenennen(gemeint(id)[0]);
					if (w.ob(0.4)) setTimeout(() => programm(id, 'stopp'), w.von(50, 900));
				})
				.catch(() => undefined);
		}
	],
	[6, () => programm(...(w.eins([[TOR, 'zu'], [TOR, 'stopp'], [KARG, 'zu'], [KARG, 'stopp'], [SCHUPPEN, 'zu'], [BEIDE, 'zu'], [BEIDE, 'stopp'], [SCHLOSS, 'ab'], [LADEN, 'stopp']]) as [string, string]))],
	[
		3,
		() => {
			// Ein Programm hält an und schließt gleich wieder, ehe das Tor sagt, dass es steht.
			const [id, dann] = [w.eins([TOR, KARG, SCHUPPEN, BEIDE]), w.von(600, 2500)];
			if (gemeint(id).every((x) => !motoren[x].faehrt)) programm(id, 'zu');
			setTimeout(() => programm(id, 'stopp'), dann);
			setTimeout(() => programm(id, 'zu'), dann + w.von(30, 500));
		}
	],
	[
		3,
		(t) => {
			// Home Assistant meldet einen Fehler, manchmal erst nach einer Weile, und jemand versucht es inzwischen oder gleich danach noch einmal.
			const id = w.eins([TOR, KARG, SCHUPPEN, BEIDE]);
			const kaputt = w.eins(gemeint(id));
			s.kaputt.add(kaputt);
			if (w.ob(0.5)) haengen('close_cover', w.von(500, 3000));
			programm(id, 'zu');
			setTimeout(() => s.kaputt.delete(kaputt), w.von(200, 500));
			setTimeout(() => (w.ob(0.5) ? programm(id, 'zu') : schliessen(t, id)), w.von(550, 3500));
		}
	],
	[
		3,
		(t) => {
			// Jemand hält einen Rollladen an und lässt ihn gleich weiterfahren. Der zweite Tipp braucht länger als die Meldung, dass er steht.
			const { id, pos } = motoren[w.eins([LADEN, VOR_TUER])];
			const tippt = (was: string) => void t.tippen({ id, was, ...(was === 'pos' ? { wert: pos > 50 ? 0 : 100 } : {}) }).catch(absturz);
			tippt('pos');
			setTimeout(() => {
				tippt('stopp');
				setTimeout(() => (t.stockt(w.von(500, 1800)), tippt('pos')), w.von(80, 400));
			}, w.von(3000, 5500));
		}
	],
	[
		2,
		(t) => {
			// Vor der offenen Tür fährt der Rollladen hoch, und jemand anders stellt gleich den ganzen Raum tiefer.
			setzen(GRIFF, 'open');
			setzen(AM_GRIFF, 'on');
			void t.tippen({ id: VOR_TUER, was: 'pos', wert: 100 }).catch(absturz);
			setTimeout(() => void telefone.find((x) => x !== t)!.tippen({ id: ZIMMER, was: 'pos', wert: w.eins([10, 10, 30]) }).catch(absturz), w.von(1000, 8000));
		}
	],
	[
		2,
		() => {
			// Die Gruppe an der Tür bekommt ein anderes Mitglied, das geht gleich auf, und jemand schließt ab, noch ehe Hus alles neu eingelesen hat.
			tuer_zu();
			setTimeout(() => {
				umhaengen();
				const neu = w.eins(baum().filter((x) => !darin[x]));
				setTimeout(() => (sagen(`${neu}: on`), setzen(neu, 'on')), w.von(750, 1100));
				setTimeout(() => programm(SCHLOSS, 'ab'), w.von(1900, 2500));
			}, 1200);
		}
	],
	[
		2,
		() => {
			// Zu, Stopp, gleich wieder Zu, ehe es sich meldet. Gut fünf Sekunden später tippt noch jemand mit altem Stand, und es schließt noch.
			// Dieses hier sagt nicht, wie weit es ist, deshalb erfährt Hus auch von dem kurzen Halt nichts.
			if (motoren[KARG].luecke) return;
			motoren[KARG].hochstellen();
			for (const [was, ms] of [['zu', 1500], ['stopp', 2100], ['zu', 2250], ['zu', w.von(7600, 9000)]] as const) setTimeout(() => ((eilig = 1), programm(KARG, was)), ms);
		}
	],
	[
		2,
		(t) => {
			// Das stumme Tor ist ganz offen, und beide schließen es fast zugleich. Für den Zweiten geht nichts mehr hinaus.
			if (motoren[STILL].luecke) return;
			motoren[STILL].hochstellen();
			setTimeout(() => schliessen(t, STILL), 1200);
			setTimeout(() => schliessen(telefone.find((x) => x !== t)!, STILL), w.von(1500, 5000));
		}
	],
	[
		2,
		(t) => {
			// Ein „Stopp“ hilft nichts. Ein anderes „Schließen“ hängt noch im Netz, da hält jemand das Tor am Taster an.
			const m = motoren[w.eins([TOR, KARG, SCHUPPEN])];
			if (m.faehrt || m.pos < 60) return;
			programm(m.id, 'zu');
			setTimeout(() => ((m.naechstes_stopp_verloren = true), programm(m.id, 'stopp')), 3000);
			setTimeout(() => (t.stockt(w.von(1800, 3500)), schliessen(t, m.id)), w.von(3300, 3800));
			setTimeout(() => m.faehrt && m.taster(), w.von(4000, 4600));
		}
	],
	[
		2,
		() => {
			// Home Assistant antwortet auf ein „Stopp“, das nichts half, erst spät. Gleich danach kommt das nächste.
			const m = motoren[w.eins([TOR, KARG, SCHUPPEN])];
			if (m.faehrt || m.pos < 80) return;
			programm(m.id, 'zu');
			setTimeout(() => {
				haengen('stop_cover', 2200);
				m.naechstes_stopp_verloren = true;
				programm(m.id, 'stopp');
				setTimeout(() => programm(m.id, 'stopp'), w.von(2300, 2900));
			}, 3000);
		}
	],
	[
		3,
		() => {
			// Alles ist zu, jemand schließt ab, und während Hus das noch aufschreibt, geht die Tür auf.
			tuer_zu();
			setTimeout(() => {
				langsam = w.von(1800, 3500);
				programm(SCHLOSS, 'ab');
			}, 1200);
		}
	],
	[
		4,
		(t) => {
			// Ein „Schließen“ hängt im Netz. Derweil lässt jemand das Tor am Taster an und hält es wieder an.
			const id = w.eins([TOR, TOR, KARG, SCHUPPEN, BEIDE]);
			const m = motoren[gemeint(id)[0]];
			const g = t.live.haus.geraete[id];
			if (m.faehrt || !g || g.weg || g.faehrt || g.stand !== 'offen') return;
			t.stockt(w.von(2500, 4400));
			schliessen(t, id);
			sagen(`Am Taster steht jemand: ${m.id}`);
			setTimeout(() => m.faehrt || m.taster(), w.von(50, 400));
			setTimeout(() => m.faehrt && m.taster(), w.von(900, 2300));
		}
	],
	[
		10,
		() => {
			const m = w.eins([TOR, TOR, STILL, KARG, KARG, SCHUPPEN, EINS, ZWEI, LADEN].map((id) => motoren[id]));
			sagen(`Taster an ${m.id}`);
			m.taster();
		}
	],
	[
		5,
		() => {
			const m = w.eins(Object.values(motoren));
			if (!m.luecke) sagen(`${m.id} meldet sich nicht`), m.luecke_an(w.von(200, 6000));
		}
	],
	[2, () => umbenennen(w.eins(Object.keys(motoren)))],
	[
		7,
		() => {
			const k = w.eins([K1, K2, K3, FREMD]);
			const neu = w.ob(0.15) ? 'unavailable' : s.zustand(k)!.state === 'off' ? 'on' : 'off';
			sagen(`${k}: ${neu}`);
			setzen(k, neu);
			setTimeout(kontakte_nachziehen, 120);
		}
	],
	[
		3,
		() => {
			umhaengen();
			// Und gleich danach geht an der Tür etwas auf.
			if (w.ob(0.5)) setTimeout(tuer_geht_auf, w.von(800, 2500));
		}
	],
	[
		4,
		() => {
			// Der Griff meldet sich doppelt, und nicht immer sind sich beide einig.
			const [griff, kontakt] = w.eins([['closed', 'off'], ['closed', 'off'], ['open', 'on'], ['open', 'on'], ['tilted', 'on'], ['closed', 'on'], ['unavailable', 'on'], ['closed', 'unavailable'], ['unavailable', 'unavailable']]);
			sagen(`Terrassentür: Griff ${griff}, Kontakt ${kontakt}`);
			setzen(GRIFF, griff);
			setTimeout(() => setzen(AM_GRIFF, kontakt), w.von(0, 300));
		}
	],
	[
		1.5,
		() => {
			// Die Gruppen hinken hinterher oder fallen aus.
			setzen(w.eins([INNEN, KONTAKTE]), w.eins(['off', 'on', 'unavailable']));
			setzen(BEIDE, w.eins(['open', 'closed', 'closing', 'unavailable']), { entity_id: [EINS, ZWEI] });
		}
	],
	[3, () => s.zustand(SCHLOSS)!.state === 'locked' && setzen(SCHLOSS, 'unlocked')],
	[4, (t) => t.stockt(w.von(500, 9000))],
	[2, (t) => (sagen(`Leitung von ${t.wer} reißt`), (t.gut_seit = jetzt()), t.netz.reissen())],
	[
		5,
		() => {
			haengen(w.eins(['stop_cover', 'stop_cover', 'close_cover', 'lock']), w.von(500, 5000));
		}
	],
	[
		2,
		() => {
			const id = w.eins([TOR, EINS, ZWEI, SCHUPPEN]);
			s.kaputt.add(id);
			setTimeout(() => s.kaputt.delete(id), w.von(300, 3000));
		}
	],
	[0.5, () => (sagen('Hus liest alles neu ein'), void neu_einlesen().catch(() => undefined))],
	[
		0.7,
		() => {
			sagen('Home Assistant startet neu');
			leitung_seit = jetzt() + 60_000;
			for (const m of Object.values(motoren)) m.gestoert = true;
			s.neustart();
			void bis(() => haus().leitung === 'ja', 20_000).then(() => (leitung_seit = jetzt()), () => undefined);
		}
	],
	[
		0.8,
		() => {
			sagen('Hus startet neu');
			const fahrten = new Fahrten(serverzeit());
			// Home Assistant schickt dann zuerst, wie alles gerade steht.
			for (const id of Object.keys(motoren)) ((z) => fahrten.gemeldet(id, z.state, typeof z.attributes.current_position === 'number' ? z.attributes.current_position : null, serverzeit()))(s.zustand(id)!);
			Object.assign(merkt, { reihenfolge: new Reihenfolge(serverzeit()), fahrten });
			gestartet = jetzt();
			for (const m of Object.values(motoren)) [m.bekannt, m.gestoert] = [false, true];
			for (const x of telefone) (x.gut_seit = jetzt()), x.netz.reissen();
		}
	],
	[
		2,
		async () => {
			sagen('Beide Seiten schlafen kurz');
			Object.assign(document, { visibilityState: 'hidden' });
			document.dispatchEvent(new Event('visibilitychange'));
			await pause(w.von(1000, 9000));
			for (const x of telefone) {
				x.erwacht = x.gut_seit = jetzt();
				// Gerade beim Aufwachen braucht das Netz oft einen Augenblick.
				if (w.ob(0.4)) x.stockt(w.von(2000, 5000));
			}
			Object.assign(document, { visibilityState: 'visible' });
			document.dispatchEvent(new Event('visibilitychange'));
		}
	]
];
const GESAMT = GESCHEHEN.reduce((n, [x]) => n + x, 0);

async function schritt() {
	const t = w.eins(telefone);
	let wurf = w.von(0, GESAMT);
	await GESCHEHEN.find(([x]) => (wurf -= x) < 0)![1](t);
	await pause(w.ob(0.7) ? w.von(0, 500) : w.von(500, 4000));
	lesen();
}

beforeAll(() => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
});
afterAll(() => void vi.restoreAllMocks());

describe.each(startwerte(1))('Startwert %i', (start) => {
	beforeAll(aufbauen);
	afterAll(abbauen);
	it(`${SCHRITTE} Schritte`, { timeout: 600_000 }, async () => {
		const { Live } = await browser.laden<{ Live: typeof import('#lib/live.svelte').Live }>('/src/lib/live.svelte.ts');
		for (const id of [SCHLOSS, ...baum(), K3, FREMD, GRIFF, AM_GRIFF, BEIDE, ...Object.keys(motoren)]) gemeldet.set(id, [{ um: -Infinity, stand: s.zustand(id)!.state }]);
		// Erst wenn vom Aufbauen nichts mehr unterwegs ist, und mit einer frischen Leitung: Wie viele Meldungen das waren, hängt daran, was davor lief.
		await pause(5000);
		[w, leitung] = [wuerfel(start), wuerfel(start + 0.5)];
		await verbinden();
		await pause(5000);
		zurueck.push(umgebung());
		anfang = gestartet = jetzt();
		zurueck.push(mitlesen());
		datenbank.wartet = async () => {
			const bestimmt = langsam;
			langsam = 0;
			if (eilig > 0) return void eilig--;
			if (!bestimmt && !w.ob(0.3)) return;
			const [ms, start] = [bestimmt || w.von(100, 4000), gestartet];
			// Und gerade dann geht die Tür auf.
			if (bestimmt || w.ob(0.3)) setTimeout(tuer_geht_auf, w.von(0, ms / 2));
			await pause(ms);
			// Was beim Neustart noch auf die Datenbank wartete, gibt es danach nicht mehr.
			if (gestartet !== start) throw new Error('Hus startete neu.');
		};
		for (const m of Object.values(motoren)) m.melden();
		const uhr = setInterval(schloss_mitschreiben, 40);
		for (const t of telefone) t.oeffnen(Live);
		await pause(3000);
		for (let n = 0; n < SCHRITTE && (WEITER || !verletzt.length); n++) await schritt();
		await pause(8000);
		lesen();
		clearInterval(uhr);
		const eintraege = (await protokoll_lesen(500)).map((x) => x.text);
		const zahl = (muster: RegExp) => eintraege.filter((x) => muster.test(x)).length;
		const bilanz = { tipps: tipps.length, rufe: s.aufrufe.length, angehalten: zahl(/angehalten$/), geschlossen: zahl(/geschlossen$/), weiter: zahl(/weiter$/) };
		if (WEITER || gefunden.size) process.stdout.write(`Startwert ${start}, ${SCHRITTE} Schritte: ${JSON.stringify(bilanz)}\n${[...gefunden].map(([name, x]) => `  ${x.mal}× ${name}\n`).join('')}`);
		if (WEITER) for (const { spur } of gefunden.values()) process.stdout.write(`\n=== ${spur}\n`);
		expect(verletzt[0] ?? null).toBeNull();
		expect(bilanz.rufe, 'Es ist wirklich etwas geschehen').toBeGreaterThan(SCHRITTE / 20);
	});
});
