import type { RequestHandler } from './$types';
import { schluessel_gilt } from '#lib/server/api_schluessel';
import { programmstrom } from '#lib/server/ereignisse';

/** Ereigniskanal für Programme (docs/api.md). Offene Seiten hören `/live`. */
export const GET: RequestHandler = ({ request, locals }) => {
	const { id } = locals.schluessel!;
	return programmstrom(request.signal, id, () => schluessel_gilt(id));
};
