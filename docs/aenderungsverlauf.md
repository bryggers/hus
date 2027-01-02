# Änderungsverlauf

Neue Einträge oben, `- JJJJ-MM-TT: **Titel.** Text`.

- 2027-01-02: **0.28.4 · Musik in offenen Räumen.** Die Wellen des HomePods und das Licht des Fernsehers enden im Grundriss nur noch an Wänden. Ein doppelter Tipp trifft auch im ersten Blatt keinen Knopf. Die Einträge darunter beschreiben alles einzeln.

- 2027-01-02: **Doppelt getippt.** Wer beim Öffnen eines Blatts doppelt tippt, trifft auch im ersten Blatt nach dem Laden keinen Knopf darin.

- 2027-01-02: **Musik in offenen Räumen.** Die Wellen des HomePods laufen im Grundriss in den nächsten Raum weiter, wenn keine Wand dazwischen steht. Das Licht des Fernsehers auch.

- 2027-01-02: **0.28.3 · Türen bei großer Schrift und besser lesbare Knöpfe.** „Öffnen“ und „Schließen“ liegen bei großer Schrift nicht mehr übereinander. Hauptknöpfe sind im Dunkeln kräftig und beim Warten grau. Die Einträge darunter beschreiben alles einzeln.

- 2027-01-02: **Rückfragen und Feldnamen.** Nach Escape gilt schon der erste Tipp auf die Rückfrage. VoiceOver nennt Felder in Blättern mit ihrem vollen Namen, etwa „Nachtruhe von“.

- 2027-01-02: **Türen und Tore bei großer Schrift.** „Öffnen“ und „Schließen“ haben untereinander genug Platz. Die Treffflächen überlappen sich nicht.

- 2027-01-02: **Die Suche mit der Tastatur finden.** Ein Rahmen zeigt, wenn du mit Tab, ⌘F oder Strg+F in die Suche springst. Der graue Text hebt sich deutlicher ab.

- 2027-01-02: **Bewegung reduzieren.** Die Zeichen der Leiste bleiben dann auch beim Drücken gleich groß.

- 2027-01-02: **Fehler leichter lesen.** Die Anmeldung und die Eingabefelder zeigen Fehler im selben Rot wie andere Störungen.

- 2027-01-02: **Anmelden und Sichern.** Die Knöpfe bleiben auch im Dunkeln kräftig. Beim Warten werden sie grau, ebenso beim Start eines Ablaufs und beim Laden des Rückblicks.

- 2027-01-02: **Schalten in der Zeile.** Die Knöpfe für Geräte, Rollläden, Lamellen und Apps heben sich mit einem leichten Schieferton vom Hintergrund ab.

- 2027-01-02: **Zeichen in Listen.** Die Kästchen sind 29 Punkte breit. Die Trennlinien beginnen dort, wo der Text beginnt.

- 2027-01-01: **0.28.2 · Freigaben und Hauszustand in Home Assistant.**
  - Neue Verbindungen zu Home Assistant lesen zunächst nur den Hauszustand. Unter „Einstellungen › Technik › Freigaben“ erlaubst du je Zugang Abläufe, Rollläden, Sicherheitsereignisse, Passkey-Änderungen und Namen einzeln.
  - Für die Rückverbindung wählst du in Home Assistant „Nur anzeigen“ oder „Anzeigen und steuern“. Bereits verbundene Konten behalten ihre Rechte.
  - Die Integration prüft, ob du das Haus verlassen kannst. Sie zeigt unter anderem gekippte Fenster, offene Außentüren und Tore, nicht abgeschlossene Schlösser, die längste Öffnungsdauer sowie laufende Maschinen und Abläufe. Für jede Maschine gibt es „Läuft“. Assist beantwortet dazu drei neue Fragen.

- 2027-01-01: **0.28.1 · Home Assistant ohne Schlüsselkopie verbinden.** Öffne **Einstellungen › Technik › Integration einrichten**. Gib in Home Assistant die Adresse von Hus ein und lass das Schlüsselfeld leer. Vergleiche die sechsstellige Zahl in beiden Apps und bestätige den Zugriff. In Hus muss ein Erwachsener den Zugriff erlauben.

- 2027-01-01: **0.28.0, eigene Ansichten für Tablets und Monitore.**
  - Unter „Einstellungen › Bildschirme“ kannst du jedes Gerät mit einem Code verbinden und seine Ansicht wählen. Bestehende Küchenmonitore behalten ihre Ansicht.
  - Neu sind Flur, Küche, Lichtplan, Nacht, Garage, Waschküche und Wohnzimmer. Die Ansichten passen sich dem Hoch- und Querformat an.
  - Du bestimmst je Bildschirm, wer unter „Unterwegs“ erscheint und wann Hus zur Nachtansicht wechselt.
  - Im Lichtplan und im Wohnzimmer kannst du einzelne Lampen und Rollläden freigeben. Neue Bildschirme zeigen nur an.

- 2027-01-01: **0.27.0, Maschinen und Sensoren in der App einrichten.**
  - Unter „Einstellungen › Maschinen“ kannst du Waschmaschine, Trockner und Spülmaschine hinzufügen, ändern und entfernen. Deine Mitteilungen bleiben im Konto.
  - Du kannst die Messsteckdose wechseln oder den Status der Maschine wählen. Meldet sie eine Endzeit, zeigt Hus diese auch bei einer Messsteckdose an.
  - Backofen, Dampfgarer, Kaffeemaschine, Gartenpumpe und USV lassen sich direkt in Hus einrichten.

- 2026-12-31: **0.26.0, die Wandanzeige in der App einrichten.**
  - Unter „Einstellungen › Bildschirme“ wählst du die Sensoren für Tank oder Akku, Reichweite und Kraftstoffpreis.
  - Meldet der gewählte Sensor oder Schalter, dass die Tonnen draußen stehen, verschwindet die Erinnerung an die Müllabfuhr.
  - Unter „Unterwegs“ wählst du, wer mit Bild und Aufenthaltsort an der Wand erscheint. Du kannst Bilder zuschneiden und Ortsnamen ändern. Ohne Auswahl bleibt „Unterwegs“ aus.

- 2026-12-31: **0.25.0, Klingel, Kamera und Paketablage in der App einrichten.**
  - Unter „Einstellungen › Klingel und Kamera“ wählst du den Klingeltaster und die Tür, an der jemand aufmacht.
  - Du kannst jeder Kamera einen Personensensor zuordnen und den Ort in der Mitteilung angeben.
  - Wählst du eine Tür als Paketablage, meldet Hus zum Beispiel „Paket im Schuppen“, wenn niemand zu Hause ist und die Tür nach dem Klingeln kurz aufgeht.

- 2026-12-31: **0.24.0, Torkontakt, Sonnenschutz und Endzeiten in Home Assistant.**
  - Wählst du beim Garagentor den Kontakt aus, erkennt Hus auch, wenn du das Tor mit dem Handsender schließt. Bei Funkantrieben ohne eigene Rückmeldung brauchst du zum Schließen weiter den Passkey.
  - Unter „Das ist“ kannst du zwischen Rollladen, Vorhang, Jalousie, Plissee und Rollo wechseln. Mit „Automatisch“ übernimmt Hus wieder die Angaben aus Home Assistant.
  - Die Hus-Integration zeigt in Home Assistant, wann Waschmaschine, Trockner oder Spülmaschine voraussichtlich fertig sind. Nach der Freigabe für Assist kannst du fragen „Wann ist die Waschmaschine fertig?“

- 2026-12-31: **0.23.0, App-Start, Sonnenschutz und Fernseher.**
  - Bleibt Hus beim Öffnen über die eigene HTTPS-Adresse hängen, prüft die App die Verbindung. Ist der Server nicht erreichbar, zeigt sie „Keine Verbindung“ und versucht es von selbst wieder. Eine langsame Seite darf weiterladen.
  - Im Raum und im Grundriss erkennst du Vorhänge, Jalousien und Plissees. Den Vorhang ziehst du zur Seite. Steht die zugeordnete Tür offen, schließt Hus ihn nicht.
  - Zwei Fernseher im selben Raum lassen sich einzeln bedienen. Hus fasst Einträge nur zusammen, wenn sie in Home Assistant eine Gerätekennung teilen.

- 2026-12-31: **0.22.1, Rauchalarm, Schalter und Haustüren.**
  - Schlagen Rauchmelder in mehreren Räumen an, steht auf „Jetzt“ und an der Wand „Rauchalarm, Ort unbekannt“. Auf „Jetzt“ siehst du darunter, welche Melder anschlagen. Erkennt ein Melder den Rauch selbst und geben die anderen den Alarm nur weiter, nennt Hus den Raum.
  - Auf „Jetzt“ öffnet ein Tipp auf den Namen eines Schalters die Seite mit „Was war“, auch bei Schaltern ohne Raum. Geschaltet wird rechts.
  - Haustüren, die nach außen öffnen, bleiben auch am Rand des Grundrisses ganz im Bild. Beim Öffnen bleibt der Plan an seinem Platz.
  - Das Entwicklungswerkzeug für Datenbankänderungen nutzt jetzt esbuild 0.28.2. Die Datenbank bleibt unverändert.

- 2026-12-31: **0.22.0, Licht nach Ecken, Sortieren und Wandbildschirm.**
  - Unter „Bearbeiten › Licht nach Ecken“ lassen sich Lampen gemeinsam dimmen und zu einem Regler zusammenfassen.
  - Räume und Geräte lassen sich in den Einstellungen sortieren. Im Geräteblatt kannst du ein Symbol wählen oder Hus auswählen lassen.
  - Unter „Einstellungen › Personen“ kannst du ein Tablet mit eigenem Passwort für die Wandansicht einladen. Es kann nichts schalten.

- 2026-12-31: **0.21.0, Rollläden, Türkontakte und Tore.**
  - Unter „Türen durchgehen“ fragt Hus beim Einrichten, welche Rollläden vor einer Tür hängen. Steht die zugeordnete Tür offen, bleibt der Rollladen oben.
  - Nach drei Tagen ohne Meldung warnt Hus auf „Jetzt“ und unter „Türen“, wenn Home Assistant die Meldezeit kennt. Die Frist lässt sich je Kontakt ändern oder ausschalten. Ein altes „zu“ reicht weder für „Alles zu“ noch zum Abschließen. Beim Schließen aller Rollläden bleibt der davor oben.
  - Hus erkennt Namen für Tore und Türöffner in neun weiteren Sprachen. „Portail“ und „Garageport“ fahren nicht mit den Rollläden mit. Zum Öffnen braucht es eine Freigabe.

- 2026-12-31: **0.20.1, erste Schritte.**
  - Nach dem ersten Verbinden mit Adresse und Token zeigt Hus dein Haus auf „Jetzt“. Wenn du die Verbindung später änderst, bleibst du unter „Technik“.
  - Wer das erste Konto mit Passwort angelegt hat, kann innerhalb von zehn Minuten den ersten Passkey einrichten, ohne das Passwort erneut einzugeben. Das gilt einmal in derselben Sitzung unter derselben Adresse.
  - „Grundriss zurechtrücken“ zeigt die nächste offene Etage und öffnet direkt ihren Plan. „Der Grundriss stimmt so“ bestätigt alle Etagen.
  - Bei „Räume ohne Etage“ erklärt Hus im Grundriss, wie du die Zimmer zuordnest.
  - Im Kontoformular stehen „Dein Name“ und „Dein Benutzername“, auch bei einer Einladung.
- 2026-12-31: **0.20.0, erste öffentliche Fassung.** Hus entstand für einen einzelnen Haushalt und ist jetzt so weit, dass jeder es betreiben kann:
  - **Grundriss** aus den Räumen und Etagen in Home Assistant, mit Licht, Rollläden, Türen und Sonne. Geraten ist er sofort da, zurechtgerückt wird er in der App, und wer Maße hat, trägt sie ein.
  - **Erste Schritte:** was nach dem Verbinden noch fehlt, eins nach dem anderen. Dazu gehört „Türen durchgehen“, damit „Alles zu“ stimmt.
  - **Schalten:** Licht einzeln oder nach Ecken, mit Farbe und Weißton, Rollläden samt Lamellen, Heizung und Klima, Szenen. Schloss und Tor öffnen nur mit Face ID, Fingerabdruck oder einem anderen Passkey.
  - **Melder** für Rauch, Wasser, Gas und die Alarmanlage: Schlägt einer an, steht es überall ganz oben.
  - **Abläufe** wie „Gute Nacht“: Hus sieht danach nach, was wirklich stimmt, auch wenn ein Taster den Anfang machte.
  - **Kameras** live, eine **Fernbedienung** für Apple TV, andere Fernseher an und aus, der **Mähroboter** dort, wo er gerade fährt, und der Saugroboter.
  - **Beregnung** mit Regnern im Grundriss und einer Laufzeit am Gardena-Ventil. **HomePods** zeigen im Grundriss, wo Musik läuft.
  - **Energie:** die Stromkurve, auch mit Speicher, und welches Gerät wann lief.
  - **Mitteilungen,** wenn Wasch- oder Spülmaschine fertig ist, wenn es klingelt, wenn eine Kamera jemanden sieht, wenn eine Tür aufgeht, während niemand zu Hause ist, wenn eine Pumpe sich abschaltet oder zu lange läuft und wenn eine Heizung an- oder ausgeht.
  - **Rückblick** auf einen Tag, und auf der Seite eines Geräts, was zuletzt mit ihm war. Bei Licht, Rollläden, Tor und Schloss steht oft auch, wodurch.
  - **An der Wand:** eine Ansicht für einen Bildschirm, den niemand anfasst. Dort steht auch, bis wann eine Maschine noch läuft, und auf Wunsch, wer unterwegs ist.
  - **Anmeldung** mit lokalen Konten, über OpenID Connect oder in der Seitenleiste von Home Assistant. Kinder dürfen weniger. Wer zur Gästegruppe gehört, hat nur im Gäste-Modus Zugang. Beim Zurückspielen [neuer Sicherungen](installation.md) verfallen offene Einladungen, Passwortlinks und Sitzungen.
  - **Schnittstelle** und `/metrics`, dazu eine [Integration für Home Assistant](https://github.com/bryggers/hus-homeassistant).
