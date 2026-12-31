/** Wie lange ein Tür- oder Fensterkontakt schweigen darf. Manche melden sich nur, wenn sich die Tür bewegt. */
export const MELDETAGE = [1, 3, 7, 14, 30, 0];
export const NACH_TAGEN = 3;
export const meldetage = (w: unknown) => (typeof w === 'number' && MELDETAGE.includes(w) ? w : undefined);
