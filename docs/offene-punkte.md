# Offene Punkte

- [ ] **Beregnung an einer echten Anlage prüfen.** Starten, Stoppen und „läuft bis“ liefen bisher nur am Spielhaus. Offen ist auch, wie sich beim OS 140 die Reichweite nach vorn und hinten verteilt.
- [ ] **Die Oberfläche gibt es nur auf Deutsch.**
- [ ] **Licht nach Ecken** lässt sich nur über die Datei einrichten ([einrichtung.md](einrichtung.md#licht)), ebenso Reihenfolge und Symbole.
- [ ] **Eine gesicherte Einrichtungsdatei nimmt nichts weg,** was seitdem dazukam ([einrichtung.md](einrichtung.md#was-eine-datei-ändert)). Einen Stand ganz zurückholen kann nur die Sicherung der Datenbank.
- [ ] **Vor welcher Tür ein Rollladen hängt,** fragt Hus nicht nach. Solange es niemand sagt, fährt er auch bei offener Tür herunter ([einrichtung.md](einrichtung.md#türen-zuordnen)).
- [ ] **Ein Bildschirm an der Wand braucht einen Anbieter.** Wer nur lokale Konten hat, kann die Rolle „Anzeige“ nicht vergeben.
- [ ] **Mähroboter mit Karte** gibt es nur mit der Integration `dreame_mower`. Gebaut ist es an einem nachgespielten Mäher: Welchen Zustand ein echter bei
  einer Störung meldet und wie dicht seine Spur kommt, muss die Saison zeigen.
- [ ] **Face ID in Home Assistant** ist nicht geprüft. In der Seitenleiste im Browser sollte es gehen, in der App von Home Assistant vermutlich nicht. Dann hilft
  die eigene Adresse von Hus.
- [ ] **„Was war“ für Schalter ohne Raum.** Sie stehen nur auf „Jetzt“, und dort schaltet ein Tipp auf den Namen. Ihre Seite gibt es, nur führt noch nichts hin.
- [ ] **Eine Haustür, die nach außen aufschlägt, ist am Telefon abgeschnitten,** wenn sie oben oder unten am Grundriss liegt. Dass sie offen steht, sagen Schild und Satz.
- [ ] **Bild des laufenden Titels** in der Fernbedienung fehlt. Home Assistant gibt es nur mit Token heraus.
- [ ] **Symbole in einer Textzeile** sitzen etwas zu hoch (`Symbol.svelte` rechnet mit `--g`, das niemand setzt). Wer es behebt, rückt sie an vielen Stellen.
- [ ] **Vernetzte Rauchmelder** schlagen in jedem Raum an, und Hus nennt den zuerst, der es als Erster meldete. Wo es wirklich brennt, sagen die meisten nicht, nur bei Matter weiß Hus es.
- [ ] **Zwei Fernseher in einem Raum** aus verschiedenen Integrationen hält Hus für denselben und zeigt einen. Den anderen blendet man ein.
- [ ] **Vorhänge, Jalousien und Plissees heißen Rollladen.** Home Assistant kennt dafür eigene Klassen (`curtain`, `blind`, `shade`). In Hus stehen sie unter „Rollläden“ und sehen auch so aus. Lamellen lassen sich dort stellen und sind gezeichnet.
- [ ] **Tore und Türöffner erkennt Hus am Namen nur auf Deutsch und Englisch.** „Portail“ oder „Garageport“ sind für Hus Rollläden, bis es jemand unter „Das ist“ sagt.
- [ ] **Ein Tor ohne Rückmeldung bleibt „offen“,** wenn es zuletzt über Home Assistant aufging und jemand es am Handsender schloss. Hus kann es nicht wissen. Ein Knopf
  „Ist zu“ an der Zeile wäre eine Möglichkeit.
- [ ] **Kontakte, von denen tagelang nichts kommt,** nennt Hus nicht. Ein Kontakt mit leerer Batterie steht in Home Assistant oft für immer auf „zu“.
- [ ] **Kein echtes altes Gerät ausprobiert.** Welche Browser gehen, ist am gebauten Code abgelesen, und „Hus läuft hier nicht“ an Skripten, die
  beim Lesen abbrechen. Ein iPad mit iOS 15 würde beides zeigen.
- [ ] **Home Assistant vor 2026.12** gab es nur im Spielhaus, das sich als ältere Fassung ausgibt. Die Grenze 2022.9 steht in seinem Quelltext.
