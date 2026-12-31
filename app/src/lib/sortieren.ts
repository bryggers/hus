/** Alle Änderungen liefern neue Listen. Die Live-Ansicht und der Vergleichsstand bleiben bis zum Sichern unberührt. */
export function verschoben<T>(l: T[], von: number, nach: number) {
	const kopie = [...l];
	kopie.splice(nach, 0, ...kopie.splice(von, 1));
	return kopie;
}
