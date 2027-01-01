# Tests

Du brauchst dafür nur Node 26. Die Datenbank läuft im Speicher, Home Assistant spielt das
Spielhaus (`app/werkzeuge/spielhaus.ts`), und nach draußen geht nichts.

```sh
cd app
npm ci
npm test                            # alle, ein paar Minuten
npx vitest run tests/tor.test.ts    # eine Datei
npx vitest run tests/rechte.test.ts -t 'Tür öffnen, also die Falle ziehen'    # einer daraus
```

Geht dein Rechner dabei in die Knie, hilft `npm test -- --maxWorkers=1`.

## Die Uhr ist gestellt

Startet ein Test ein Spielhaus, steht davor `gestellte_zeit()` (`tests/gestellte_zeit.ts`).
Die Uhr steht dann, solange Hus rechnet, und springt danach gleich zum nächsten Wecker. Ein
Rollladen, der zwanzig Sekunden fährt, kostet nichts, und der Test verläuft jedes Mal gleich,
egal wie viel dein Rechner nebenher tut.

Los geht es immer am 12. Januar 2027 um 14 Uhr. Einen anderen Augenblick für alle setzt `UHR`,
für ein `describe` nimmst du `um('…')`:

```sh
UHR=2027-03-28T01:55:00+01:00 npm test
```

Damit ein Test auch auf einem vollen Rechner stimmt:

- `bis(() => …)` wartet auf genau das, was danach geprüft wird, nicht auf etwas, das meist
  zur selben Zeit da ist.
- Eine feste Pause taugt nur, um zu zeigen, dass nichts kommt.
- Wie lange etwas rechnet, sagt `rechenzeit()`. Was die Uhr sagt, hängt am Rechner.

## Gewürfelte Tests

Manche Tests denken sich Häuser, Dateien oder eine Viertelstunde Durcheinander aus und prüfen
Sätze, die immer stimmen müssen, etwa: Hus sagt nie „Alles zu“, solange etwas offen ist. Was
sie sich ausdenken, legt eine Zahl fest, der Startwert. Gleicher Startwert, gleicher Verlauf.

Mit `npm test` sind es immer dieselben. Scheitert einer, steht sein Startwert vorn im Fehler,
und so siehst du genau den noch einmal:

```sh
WUERFEL=17 npx vitest run tests/keine_tuer.test.ts
```

Nach einer Änderung lohnt es sich, mehr davon laufen zu lassen, als `npm test` es tut:

```sh
WUERFEL=1-50000 npx vitest run tests/keine_tuer.test.ts
WUERFEL=1-20 SCHRITTE=2000 npx vitest run tests/wuerfel.test.ts
```

Der zweite spielt Tore, Rollläden und zwei Telefone hinter einem schlechten Netz. Nicht alles,
was er findet, ist ein Fehler in Hus. Was es heißt, steht oben in der Datei.

Findet ein gewürfelter Test etwas, bekommt es einen eigenen, gewöhnlichen Test. Sonst ist es
wieder weg, sobald sich an den Würfeln etwas ändert.

## Ein neuer Weg

Kommt unter `src/routes` ein Weg, eine Seite oder eine Aktion dazu, ist
`tests/wer_darf_wohin.test.ts` rot, bis sie dort in der Tabelle steht: wer sie benutzen darf
und was man dort über den Haushalt erfährt. Für Kinder und Bildschirme an der Wand vergleicht
der Test das mit der Antwort. Die allgemeinen Schaltrechte stehen in `tests/rechte.test.ts`.
`tests/bildschirmcode.test.ts` prüft die Kopplung am Handy und Tablet. `tests/anzeigen.test.ts` prüft die
Auswahl pro Gerät, den Entzug von Freigaben und die Aufträge an das Spielhaus.

## Rot auf GitHub

Welcher Test es war und warum, steht am Ende des roten Schritts und im Pull Request an der
Zeile. Dort laufen die Tests in drei Teilen, `npx vitest run --shard=2/3` ist der zweite. Mit
derselben Fassung von Node muss es bei dir genauso rot sein. Ist es das nicht, stimmt etwas am
Test nicht: Schreib es dazu.
