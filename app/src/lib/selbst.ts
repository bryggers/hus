/**
 * Maschinen, die selbst sagen, was sie tun: über Home Connect, Miele, SmartThings und andere, oder über einen eigenen Sensor, der nur an und aus kennt.
 * Jede Integration hat dafür ihre eigenen Wörter. Rein und getestet.
 */
import type { Ende } from './durchgang';

const worte = (...l: string[]) => new Set(l.flatMap((x) => x.split(' ')));
const FERTIG = worte('finished finish done end ended complete completed end_of_cycle running_end cleaning_is_done program_ended wrinkle_care wrinkle_prevent cook_complete', 'fertig beendet');
const ABGEBROCHEN = worte('aborting aborted cancel canceled cancelled error failure exception alarm program_interrupted hard_stop_or_error power_fail power_failure', 'abgebrochen fehler');
const LAEUFT = worte(
	'on running run starting ending pause paused user_paused in_use working actionrequired rinse_hold smart_grid_pause',
	'wash washing prewash pre_wash air_wash rinse rinsing spin spinning soaking dry drying night_dry dehumidifying continuous_dehumidifying sanitizing steam steam_softening softening refreshing cooling cool_down detecting weight_sensing pre_drain add_drain',
	'cook cooking cooking_in_progress preheat preheating fast_preheat preheat_complete preheating_is_done time_hold_preheat heating superheating stone_heating searing warming defrosting proofing',
	'cleaning autocleaning sterilize internal_care presteam dispensing draining sensing detergent_amount display_loadsize checking_turbidity frozen_prevent_running smart_grid_run',
	'an läuft laeuft wäscht spült trocknet pausiert'
);
const RUHT = worte(
	'on off idle inactive ready stop stopped none initial standby setting default sleep locked power_on power_off not_connected',
	'programmed reserved reservation waiting_to_start delayedstart delayed_start delay_wash delay_countdown delay_paused scheduled_start smart_delay ready_to_start',
	'aus bereit inaktiv wartet gestoppt'
);
/** SmartThings und Whirlpool: `ai_wash`, `cycle_rinsing`, `running_maincycle`. */
const AUCH = /^(ai|cycle|running)_/;

/** `null`: Das weiß gerade niemand. */
export type Lage = 'laeuft' | 'fertig' | 'abgebrochen' | 'ruht' | null;
export function lage(id: string, zustand: string): Lage {
	const s = zustand.trim().toLowerCase();
	if (!s || s === 'unavailable' || s === 'unknown') return null;
	if (FERTIG.has(s)) return 'fertig';
	if (ABGEBROCHEN.has(s)) return 'abgebrochen';
	// Miele sagt „on“, wenn jemand nur eingeschaltet hat. Ob etwas läuft, sagt dort ein anderes Wort.
	if (s === 'on' && id.startsWith('sensor.')) return 'ruht';
	return LAEUFT.has(s) || AUCH.test(s) ? 'laeuft' : 'ruht';
}

/** Ein Wort, das hier nicht steht. Ob sie läuft, weiß dann niemand, und „aus“ wäre geraten. Eine Zahl ist keins: Dort sagt es der Strom. */
export const fremdes_wort = (id: string, zustand: string): string | null => (lage(id, zustand) === 'ruht' && !RUHT.has(zustand.trim().toLowerCase()) && Number.isNaN(Number(zustand)) ? zustand.trim() : null);

/** Ein Zustand und seit wann, wie im Verlauf von Home Assistant. */
export type Meldung = { s: string; lu: number };
/** Kennt sie kein Wort für „fertig“, muss sie so viele Sekunden still sein: Mancher eigene Sensor hängt am Strom und fällt in jeder Pause kurz aus. */
const STILL_S = 180;
/** Und so lange muss sie gelaufen sein. Kürzer hat jemand nur eingeschaltet. */
const MINDESTENS_S = 900;

/** Läuft sie, seit wann, und wann sie zuletzt zu Ende ging. `null`: Das hat Hus nicht gesehen, oder jemand hat abgebrochen. `erkannt`: ab wann das feststand. */
export function selbst(id: string, meldungen: Meldung[], jetzt: number): { von: number | null; ende: (Ende & { erkannt: number }) | null } {
	let [von, ende]: [number | null, ReturnType<typeof selbst>['ende']] = [null, null];
	/** Sie hat aufgehört, ohne zu sagen, dass sie fertig ist. */
	let still: { um: number; gesehen: boolean } | null = null;
	let stumm = false;
	const schluss = (s: { um: number; gesehen: boolean }, erkannt: number) => {
		ende = { von: von!, ...s, erkannt };
		[von, still] = [null, null];
	};
	const war_es = (bis: number) => {
		if (still && bis - still.um >= STILL_S) still.um - von! >= MINDESTENS_S ? schluss(still, still.um + STILL_S) : ([von, still] = [null, null]);
	};
	for (const { s, lu } of meldungen) {
		const x = lage(id, s);
		if (x === null) {
			stumm = true;
			continue;
		}
		war_es(lu);
		if (x === 'laeuft') {
			if (von === null) [von, ende] = [lu, null];
			still = null;
		} else if (von !== null) {
			if (x === 'fertig') schluss(still ?? { um: lu, gesehen: !stumm }, lu);
			else if (x === 'abgebrochen') [von, still] = [null, null];
			else still ??= { um: lu, gesehen: !stumm };
		}
		stumm = false;
	}
	war_es(jetzt);
	return { von, ende };
}
