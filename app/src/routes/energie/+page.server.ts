import type { PageServerLoad } from './$types';
import { grund } from '#lib/server/log';
import { kurve, strom_bereit } from '#lib/server/strom';

/** Die zwölf Stunden gleich mit der Seite; die anderen Bereiche holt sie selbst (`/strom`). */
export const load: PageServerLoad = async () => {
	if (!strom_bereit()) return { bereit: false, kurve: null };
	return {
		bereit: true,
		kurve: await kurve('12h').catch((e) => {
			console.warn('Hus: Stromkurve nicht gelesen:', grund(e));
			return null;
		})
	};
};
