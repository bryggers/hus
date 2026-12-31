import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Hus öffnet mit dem Haus, wie es gerade ist. */
export const load: PageServerLoad = () => {
	redirect(307, '/jetzt');
};
