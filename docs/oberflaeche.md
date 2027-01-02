# Oberfläche

Grundlage ist Apple HIG, Bausteine und Maße kommen aus Styr, Pleje und Vink. Vier
Bereiche: am iPhone als schwebende Kapsel, ab 768 px als Seitenleiste.

## Wenn der Start hängen bleibt

Hast du Hus auf diesem Gerät schon einmal über die eigene HTTPS-Adresse geöffnet,
prüft die App nach acht Sekunden ohne Antwort, ob der Server erreichbar ist.
Antwortet er, darf die Seite weiterladen. Scheitert die Prüfung oder dauert sie
länger als fünf Sekunden, erscheint „Keine Verbindung“. Hus versucht es von
selbst wieder, auch wenn du zur App zurückkehrst. „Erneut versuchen“ lädt die
Seite sofort neu. In der Seitenleiste von Home Assistant übernimmt Home Assistant
den Start.

## Zwei Farben mit fester Bedeutung

- **Gelb ist Licht** und immer eine Fläche. In den Listen in drei Stufen nach Helligkeit und
  Zahl der Lampen, im Grundriss so, wie es fällt. Auch eine rote Lampe leuchtet dort gelb.
- **Orange heißt „steht offen“**, immer als Zeichen und Wort. Innentüren bleiben
  grau, sie zählen nicht. Eine Tür mit „Nur melden, wenn alle weg sind“ bleibt es,
  solange jemand zu Hause ist: Die in den Garten steht im Sommer den ganzen Tag offen.
  Auf „Jetzt“ heißt es dann aber nicht „Alles zu“, und unter „Türen“ steht sie wie immer.
  Das ist auch nachts so, und abgeschlossen sein muss sie dann ebenso wenig. Jedes andere Schloss gehört ab
  21 Uhr zu. Klemmt ihres, steht das nachts trotzdem auf „Jetzt“.

Alles andere ist ruhig. Akzent ist Schiefer `#3D5573`, dunkel `#A9BDD6`. Rot steht nur da, wo es eilt: ein [Melder](#melder), ein Schloss, das klemmt, ein vergessener
Backofen, ein Stromausfall.

## Suche, Knöpfe und Zeichen

In den Einstellungen springt ⌘F oder Strg+F in die sichtbare Suche, am iPad und Mac auch links neben der geöffneten Seite. Bei Tab und beim Tastenkürzel bekommt die ganze Kapsel einen Rahmen. Ist ein Blatt offen, sucht das Kürzel nur darin.

Fehlermeldungen nutzen dasselbe Rot wie Störungen, „verbunden“ und erledigte Schritte dasselbe Grün. Ob eine Tür offen steht, zeigt weiter das eigene Orange des Hauses.

Der Hauptknopf trägt weiße Schrift auf kräftigem Schiefer. Bei erhöhtem Kontrast im Dunkeln ist die Schrift dunkel auf hellem Grund. Solange Hus auf eine Antwort wartet, ist der Knopf grau. Das gilt auch beim Start eines Ablaufs und während der Rückblick lädt.

Die Knöpfe in den Zeilen sind leicht schieferblau. Bei normaler Schrift sind sie 34 Punkte hoch, die Trefffläche reicht oben und unten je sechs Punkte weiter. „Stopp“ bleibt auch während des Wartens bedienbar.

Die Zeichen links in einer Zeile stehen in einem 29 Punkte breiten Kästchen. Bei größerer Schrift wächst es bis auf 52 Punkte. Trennlinien und Knöpfe unter dem Text rücken mit.

## Ansichten

| Ansicht | Inhalt |
|---|---|
| **Jetzt** | ein Satz, der Grundriss, was offen oder am Laufen ist mit Knopf (fährt das Tor, heißt er „Stopp“), [Musik](#musik), Szenen, Fernseher, was kommt, wer da ist. Sind alle weg: wer wo ist, Schloss, Kameras, und brennt noch Licht, „Alle aus“, das auch, wenn Hus nicht weiß, wer da ist. Zu Hause steht Licht nur im Satz: Da brennt eben welches. Am iPhone stehen über dem Grundriss die Fernseher, nach denen gerade jemand greift ([mehr](#fernseher-ganz-oben)) |
| **Räume** | nach Etage. Ein Tipp auf die Lampe schaltet das Zimmer, einer auf die Zeile öffnet es |
| **Ein Raum** | sein Stück vom Grundriss, das Licht als Schieber, auf Wunsch nach Ecken zusammengefasst ([mehr](#licht-nach-ecken)), [Musik](#musik), seine Kamera, Sonnenschutz, Markisen, Szenen, Fernseher, Heizung (kann ein Gerät auch kühlen, heißt es „Klima“, [mehr](#heizung-klima-fernseher)), Fenster und Türen, Beregnung, Geräte. „Bearbeiten“ führt zu seinen Einstellungen |
| **Türen** | Tor und Schloss zuerst, dann nach Etage. Drei oder mehr geschlossene desselben Raums in einer Zeile. Darunter die Kameras mit kleinem Bild |
| **Eine Kamera** | auf dem ganzen Schirm und immer dunkel, unten die anderen |
| **Rückblick** | ein Tag im Zeitraffer: der Grundriss, wie er damals aussah, darunter der Tag als Leiste zum Ziehen und was war. Von „Jetzt“ ganz unten, nur für Erwachsene |
| **Energie** | Stromkurve und auf derselben Achse, welches Gerät wann lief ([mehr](#energie)) |
| **Fernbedienung** | Apple TV wie in der Remote-App, darunter die Apps, die man ausgesucht hat ([mehr](#apps-in-der-fernbedienung)) |
| **Ablauf** | seine Schritte mit Symbol und Wort, darunter das Haus. Was hängt, was sonst offen steht, was danach wieder anders ist, was noch von selbst kommt. Läuft keiner, wie der letzte ausging |
| **Der Mähroboter** | was er gerade tut, wo er ist, und seine letzten sechs Runden mit dem, was ihn aufhielt ([mehr](#mähroboter)) |
| **Der Saugroboter** | was er gerade tut, „Starten“ und „Zur Station“ ([mehr](#saugroboter)) |
| **Ein Gerät** | wie es dasteht und was zuletzt mit ihm war, mit der Ursache ([mehr](#was-war)) |
| **An der Wand** | `/wand` für Tablets und Monitore, mit wählbarer Ansicht und Bedienung ([mehr](#an-der-wand)) |
| **Einstellungen** | eine Suche über alles, das eigene Konto, Leuchten, Abläufe, Personen und Technik, darunter die Räume nach Etage ([mehr](#einstellungen)) |

**Links in andere Apps** bekommen `onclick={nach_safari}` (`lib/nach_safari.ts`): Vom Home-Bildschirm aus
öffnete iOS sie sonst in einem Fenster innerhalb von Hus, ohne die Anmeldung aus Safari. Direkt in eine
andere App vom Home-Bildschirm führt in iOS kein Link.

## Energie

- **In der Kurve** geht es über der Null ins Netz (grün) und darunter kommt es heraus (blau), dazu die Sonne als gelbe Linie. Ein Speicher ist eine dünne graue: oben, wenn er abgibt, unten, wenn er lädt. Ruht er, ist dort keine.
- **Darüber stehen nur Zahlen, die in diesem Haus etwas sagen.** Ohne Solaranlage fehlen „Sonne“ und „ins Netz“, und es bleibt, was das Haus verbraucht hat. Es kam ja alles aus dem Netz. Mit Speicher kommen „geladen“ und „entladen“ dazu.
- **Ohne Verbindung zu Home Assistant** behauptet die Seite nicht, es gäbe keinen Zähler.

## Der Grundriss

Das Haus von oben, wie im Bauplan: je Etage ein Blatt, dazu eins für draußen mit Dach,
Garage und Garten. Zu sehen ist eins. Am iPhone wischt man zum nächsten, und die Punkte darunter zeigen, welches vorn liegt.
Am iPad und am Mac wechselt es die Leiste darüber, dort steht auch, ob Licht brennt und was offen ist. Wie viele Lampen es sind, sagt nur der Satz ganz oben. Auf einem hohen Schirm stehen
alle untereinander. Ein Tipp öffnet den Raum. Er schaltet nichts, sonst sitzt beim Vertippen
jemand im Dunkeln.

- **Licht:** Um jede Lampe, die brennt, liegt ihr Schein, gedimmt schwächer. Der ganze Raum
  wird umso heller, je mehr zusammen an ist. Draußen laufen zwei Scheine nebeneinander nur
  ineinander, sonst gäbe es an jeder Hausecke einen grellen Fleck. Wände halten das Licht auf,
  durch offene Türen und das offene Tor fällt es hinaus. Weiß niemand, wo eine Lampe hängt, leuchtet sie aus der Mitte,
  und zwar so, dass man auch eine gedimmte noch sieht. Möbel und Schrift richten sich nach dem
  Licht. Eine Arbeitsplatte über Eck hat überall denselben Ton, mit allem, was darauf steht, sonst zerfiele sie in ihre Teile. Die Lampen selbst sind hier nicht zu sehen. Unterm Dach sieht man den Schein nicht, dort steht eine gelbe Lampe im Schild.
- **Sonne:** Scheint sie, fällt sie durch die Fenster, aus der Richtung und so tief in den Raum wie in Wirklichkeit, mit dem
  Schatten der Fensterrahmen darin. Der Rest des Bodens ist dann einen Ton dunkler, draußen werfen Haus und Garage Schatten.
  Ein Rollladen hält sie auf, so weit er unten ist. Zieht eine Wolke davor, blendet sie aus. Sie ist blasser als eine Lampe,
  damit beides zugleich lesbar bleibt. Nachbarhäuser und Bäume kennt Hus nicht.
- **Offen:** Fenster, Türen und Tor sind an ihrer Stelle aufgeschlagen oder gekippt, in
  Orange, und im Schild steht das Wort dazu. Für Außentüren bleibt im Grundriss, im Raum und im Planer Platz für den offenen Flügel.
  So bleibt die Tür ganz im Bild und beim Öffnen rückt der Plan nicht zur Seite.
- **Vor dem Glas** siehst du einen Vorhang mit zwei Stoffbahnen, eine Jalousie an schrägen Lamellen und ein Plissee an den Falten im Zickzack.
  Öffnest du den Vorhang, wird die Mitte frei. Bei Jalousien, Plissees und Rollos wird die Linie dünner, bei Rollläden werden die Lücken größer.
  Stehen unten die Lamellen offen, fällt so viel Sonne ins Zimmer wie bei einem halb geöffneten Rollladen.
- **Was läuft, ist kräftiger gezeichnet:** Waschmaschine, Trockner, Spülmaschine, und eine Kaffeemaschine, solange sie brüht.
  Steht die Maschine nicht im Plan, kommt ihr Symbol ins Schild.
- **Ein HomePod** zeigt [Schallwellen](#musik), solange er spielt. VoiceOver sagt im Raum und bei der Etage „Musik läuft“.
- **Ein Fernseher** leuchtet: Von der Scheibe fällt bläuliches Licht ins Zimmer, bis zur nächsten Wand und nicht um die Ecke. Es flimmert,
  solange etwas läuft. Bei Pause, im Rückblick und mit „Bewegung reduzieren“ steht es still. Blau ist es, weil Gelb nur Licht ist.
- **Von einem anderen Bildschirm** ist auf Wunsch nur der Schein zu sehen, etwa von einer Anzeige über einer Tür: Als Gerät läge sie im Plan auf der Tür. Ein kleiner Schirm
  leuchtet im selben Verhältnis weniger weit als ein Fernseher. Er leuchtet auch leiser, denn meist ist er den ganzen Tag an. Flimmern kann er nur,
  wenn Hus ihn als Fernseher kennt und darauf etwas läuft. Vorgelesen wird er wie ein Fernseher.
- **Ein Melder**, der anschlägt, steht weiß auf Rot im Schild seines Raums, vor dem Namen: Der hat auch im kleinsten Zimmer noch Platz.
- **Ein Backofen**, der heizt, glüht rot. Dann sagt der Satz auf „Jetzt“ nicht „alles aus“, und ist keiner da, steht der Ofen
  als Warnung ganz oben.
- **Eine USV** steht nur da. Ist der Strom weg, wird ihr Akku orange, und „Jetzt“ sagt es zuerst: „Strom ist weg“, seit wann und wann
  Hus selbst ausgeht. Wie voll sie ist, steht im Raum, nicht im Plan.
- **Eine Pumpe** steht im Plan, solange Hus ihren Schalter zeigt: blau, wenn sie fördert, orange, wenn sie sich
  selbst abgeschaltet hat. Auf „Jetzt“ steht sie nur in diesen beiden Fällen.
- **Regner** sieht man erst, wenn ihre Zone läuft: Dann ist blau, was sie beregnen. Häuser liegen darüber. Wo sie stehen, zeigt nur die Seite, auf der man sie setzt.
- **Innentüren** sind grau. Mit Kontakt sind sie zu oder offen, ohne Kontakt stehen sie offen
  mit ihrem Bogen, wie im Bauplan. Eine offene Schiebetür steht neben dem Loch vor der Wand.
- **Schilder** liegen nie auf Möbeln. Wird es eng, fällt erst die Temperatur weg, dann der
  Name. VoiceOver liest immer alles vor, je Raum einen Satz: „Wohnzimmer, 3 Lichter an, Fenster offen, 21,5 Grad“
  (`raum_stand` in `lib/hausbild.ts`). Wände, Möbel und Lampen im Bild gibt es für VoiceOver nicht.
- **Ein Maßstab** für alle Etagen: Beim Wechseln bleiben die Außenwände stehen. Hat jemand in der App links oder oben etwas angebaut, liegen
  die Etagen an der Treppe übereinander. Draußen zeigt das Blatt den Garten, und das Haus darf aus dem Bild ragen.
- **Gewischt** wird, indem der Browser rollt (`scroll-snap`), mit dem Schwung und dem Gummiband von iOS, immer eine Etage weiter. Hoch und runter rollt dabei die Seite. Kommt man
  aus einem Zimmer zurück oder dreht das Telefon, bleibt die Etage vorn. Ganz oben auf der Seite lädt Herunterziehen neu, und das nimmt sich den Finger schon nach zwei Pixeln: Ein
  Daumen, der im Bogen ansetzt, bewegte in Safari dann gar nichts. Über dem Grundriss zählt deshalb erst nach acht, wohin er will, oder nach vier, wenn es fast senkrecht geht (`lib/blaettern.ts`).
- **Rote Ziegel** (`ziegel`) sind nur bei Tag rot. Im Dunkeln bleibt das Dach blau, dort soll das Licht auffallen. Mit dem Orange für
  „offen“ verwechselt man sie nicht: Auf dem Dach steht nie etwas in Orange.
- **Ecken sind eckig**, wie im Plan. Rund sind nur Möbel.

| Datei | Was |
|---|---|
| `lib/grundriss.ts` | aus Haus und Einrichtung werden Blätter |
| `lib/vorschlag.ts` | was Hus selbst setzt: Aufteilung, Türen, Fenster, Treppe, Möbel |
| `lib/moebel.ts` | die Möbel von oben, und was in welches Zimmer gehört |
| `lib/flaechen.ts` | Rechnen mit Rechtecken und Wänden |
| `lib/hausbild.ts` | was in einem Zimmer los ist |
| `lib/leuchten.ts` | welche Lampen es gibt, wo sie hängen, wie hell sie gerade sind |
| `lib/licht.ts`, `lib/schein.ts` | wohin das Licht fällt, und was davon liegen bleibt |
| `lib/sonne.ts` | wo die Sonne steht, ob sie scheint, und wohin sie durch die Fenster fällt |
| `lib/bildschirm.ts` | wohin das Licht eines Fernsehers oder anderen Bildschirms fällt |
| `lib/maeher.ts` | der Mähroboter: seine Karte auf dem Blatt, und was er tut, in Worten |
| `lib/lichtfarben.ts`, `lib/leinwand.ts` | welche Farbe daraus wird, und das Bild auf dem Boden |
| `components/Hausbild.svelte`, `Blatt.svelte` | Wischen, Leiste und Wechsel, ein Blatt |
| `lib/blaettern.ts` | ob ein Finger wischt oder an der Seite zieht, und welches Blatt vorn liegt |
| `components/Raumplan.svelte`, `Leuchtpunkte.svelte` | das Zimmer oben auf seiner Seite, die Lampen darauf |
| `lib/planer.ts`, `components/Planer.svelte` | Zimmer verschieben, Wände ziehen |
| `lib/umraeumen.ts` | was aus Haus und Plan wird, wenn eine Etage anders liegt oder ein Raum umzieht, für Seite und Server dasselbe |
| `lib/planentwurf.svelte.ts` | was im Editor geschah und noch nicht gesichert ist, und „Rückgängig“ |

**Gerechnet wird im Browser**, auf Feldern von fünf Zentimetern. Je Lampe entsteht einmal eine
Karte, wie hell sie jedes Feld macht; danach zählt Hus nur noch zusammen. Neu gerechnet wird
erst, wenn eine Tür auf- oder zugeht oder jemand eine Lampe versetzt. Der Server schickt den
Plan ohne Licht, es geht beim Öffnen an.

**Ohne Grundriss** in der Einrichtung kommt der Flur in die Mitte, die anderen Zimmer stehen
nach ihrer Reihenfolge links und rechts, der große Raum darunter. Was in einem Zimmer steht,
erkennt Hus am Namen. Wie man das eigene Haus einträgt, steht in
[einrichtung.md](einrichtung.md#grundriss).

## Den Grundriss zurechtrücken

Hus kennt nur die Namen der Zimmer, wo sie liegen, rät es. Unter Einstellungen › Grundriss (`routes/einstellungen/grundriss`, `components/Planer.svelte`)
schiebt man sie dorthin, wo sie sind:

- **Ein Tipp wählt ein Zimmer.** Mit dem Finger lässt es sich erst dann ziehen, sonst rollte die Seite nicht mehr, sobald er auf dem Plan liegt. Mit der Maus
  geht es sofort. In der Mitte greift man immer das Zimmer: Die Griffe an den Wänden reichen höchstens ein Viertel hinein, auch in ein kleines. Liegt ein Griff über
  einem schmalen Nachbarn, wählt ein Tipp darauf den Nachbarn.
- **Ziehen setzt es um:** in der Mitte eines anderen tauschen die beiden, am Rand rückt es daneben, außerhalb des Hauses wird es ein Anbau. An den Griffen wandern
  die Wände. Was beim Loslassen herauskäme, steht schon beim Ziehen da. Am Rand des Schirms rollt die Seite nach, und am Telefon quer passt der Plan ganz darauf.
- **Der Plan hat nie Löcher.** Was ein Zimmer größer wird, wird sein Nachbar kleiner, und wo eins weggeht, auch auf eine andere Etage, rückt nach, wer genau daneben
  passt (`lib/planer.ts`). Nur ein Anbau, der über das Haus hinausragte, hinterlässt nichts zum Nachrücken. Schmaler als 90 cm wird keins, und keine Wand läuft in ein
  drittes Zimmer.
- **Gemessen wird bei jedem Handgriff am Plan von vorher,** nicht an dem, was gerade zu sehen ist: Sonst liefe das Ziel unter dem Finger davon.
- **Ohne Ziehen geht alles auch:** Breite und Tiefe als Zahl, „Platz tauschen“, „Daneben setzen“ mit Zimmer und Seite oder außen ans Haus, die Etage, die Wand eines
  Fensters. So kommt auch hin, wer eine Tastatur oder VoiceOver benutzt. Was jemand tippt, gilt auf den Zentimeter, beim Ziehen sind es fünf.
- **Auf welcher Etage ein Raum liegt, sagt Home Assistant,** oder wer es hier oder auf der Seite des Raums (Einstellungen › Raum) anders wählt. Wählt jemand die aus Home
  Assistant, gilt wieder das. Zieht ein Raum dort um, steht er auch hier auf seiner neuen Etage.
- **Leerer Platz** heißt ein Zimmer, das der Plan nennt und Hus gerade nicht zeigt, weil es verborgen ist oder in Home Assistant fehlt. Es bleibt liegen, ohne Namen, und rückt
  mit. Ein Tipp darauf bietet an, es aus dem Grundriss zu nehmen.
- **Fenster und Haustür bleiben an ihrer Wand,** sobald auf einer Etage jemand etwas verschoben hat (`seiten` im Plan). Woanders hin wandert nur, was dort keinen Platz mehr hat.
  Wird die Wand kurz, werden sie schmaler, und nähme die Haustür in der Mitte einem Fenster den letzten Platz, rückt sie zur Seite. Die Haustür steht im Flur, in dem ihr Kontakt liegt, sonst im ersten mit einer Außenwand.
- **Möbel verschwinden, solange ein Zimmer gewählt ist.** Danach stehen sie ohnehin anders. Türen, Treppe und Möbel setzt Hus immer selbst.
- **Gesichert wird beim Loslassen,** und „Rückgängig“ nimmt Schritt für Schritt zurück, auch einen Umzug, bis genau das wieder gesichert ist, was es vorher war. Scheitert eine
  Sicherung, geht nur sie verloren. Hat inzwischen jemand anders etwas verschoben, gilt das, und Hus sagt es (`lib/planentwurf.svelte.ts`).
- **Was in der Einrichtungsdatei mehr nennt als Zimmer,** etwa Türen oder Möbel, fasst die Seite nicht an: Beim Sichern ginge es verloren. Eine Etage, auf der ein Zimmer um die
  Ecke geht, auch nicht, das kann der Editor nicht. Steht das ganze Haus so in der Datei, heißt die Kachel in den Einstellungen „Leuchten“ und führt gleich dorthin.

Mehr als drei Blätter: Dann steht am Telefon unter dem Plan, welches vorn liegt, und in der Leiste heißen die Etagen „1. OG“ statt „1. Obergeschoss“. Im Editor sind
ihre Namen nie kleiner als 11 px, ein zu langer endet mit „…“.

## Türen durchgehen

„Alles zu“ stimmt nur, wenn Hus weiß, was nach draußen führt. Eine Seite in den Einstellungen (`routes/einstellungen/tueren`, zu finden über die Suche und aus den ersten
Schritten) stellt dafür alles zusammen, woran es hängt. Vorn steht, was Hus nicht weiß:

- **Fehlen in Hus:** Kontakte, die nach Tür oder Fenster klingen, denen in Home Assistant aber die Klasse fehlt. Auch „nicht zeigen“ ist dort eine Antwort, danach fragt niemand mehr.
- **Wohl innen:** Türen, die ihrem Namen oder ihrem Raum nach nur in ein anderes Zimmer führen. Bis jemand antwortet, zählen sie mit.
- **Antriebe:** was ein Tor, ein Fenster oder eine Markise ist, und woran Hus das sieht. Rollläden, die in Home Assistant so heißen, als Klasse oder mit Namen, stehen nur als Zahl darunter. Nennt sie nur ihr Relais so, stehen sie einzeln da.
- **Torkontakte** für einzelne Tore. Dieselbe Auswahl steht beim Tor unter „Kontakt am Tor“. Im Haus zählt nur das Tor, auch wenn der Kontakt selbst zu sehen ist.
- **Rollläden, Vorhänge, Jalousien, Plissees und Rollos** mit einer Auswahl pro Antrieb, auch wenn die Art schon feststeht. Kontakte aus demselben Raum stehen oben. Ein Griff mit zwei Meldungen steht nur einmal da. „Keine Tür“ zählt als Antwort. Wer nur Lamellen drehen kann, braucht keine Zuordnung.
- **Schlösser:** welche Tür zu welchem gehört. Hängt im selben Raum wohl die richtige, steht sie in der Auswahl oben (`tuer_vorschlag` in `lib/server/nachfragen.ts`).
- **An Geräten und Schränken:** Kühlschrank, Waschmaschine, Briefkasten. Sie zählen nicht, bis jemand es anders sagt.
- **Nach draußen, Innen:** der Rest. Fenster sind nur eine Zahl, sie führen nie in ein anderes Zimmer.
- **Nicht zu sehen:** Türen, Fenster und Tore, die nicht mitzählen, mit dem Grund: hier ausgeblendet, der Raum ausgeblendet, in Home Assistant ausgeblendet. Ohne sie fände niemand einen Irrtum.
  Sagt bei einem Kontakt nicht einmal der Name etwas, steht darunter nur, wie viele es sind.

Was in welchen Abschnitt gehört, steht in `lib/durchgehen.ts`. Der Stand jeder Tür springt mit, auch unter „Fehlen in Hus“. So findet man heraus, welche „Kontakt 3“ ist. Was weniger schützt als vorher, fragt „Bist du es?“, wie überall.

Hat ein Kontakt die eingestellte Frist überschritten, steht auf „Jetzt“ und unter „Türen“, wann er sich zuletzt gemeldet hat. Ein altes „zu“ zählt als fehlende Meldung. „Ohne Meldung warnen“ steht am Kontakt im Raum unter „Bearbeiten“.

## Erste Schritte

In einem neuen Haushalt steht auf „Jetzt“, was noch zu tun ist, höchstens drei Zeilen auf einmal (`components/ErsteSchritte.svelte`, `lib/server/schritte.ts`): verbinden,
Geräte ohne Raum, Räume ohne Etage, unklare Türen und Rollläden ohne Zuordnung, der Grundriss, Face ID, jemanden einladen, eine Maschine eintragen. Jede Zeile ergibt sich aus dem Stand und
verschwindet von selbst. Schlägt ein [Melder](#melder) an, fehlt die Karte so lange. Gespeichert wird nur, was sich nicht ablesen lässt: dass stimmt, was Hus bei den Türen und im Plan geraten hat, und dass niemand mehr etwas davon sehen will. Das gilt
dann für alle. Baut Hus das Haus um, weil sich in Home Assistant oder an einem anderen Gerät etwas getan hat, holt eine offene Seite die Schritte neu (`Haus.bau`).

Nach dem ersten erfolgreichen Verbinden mit Adresse und Token öffnet sich „Jetzt“. Wer die
Verbindung später ändert, bleibt unter „Technik“. Bei einem Fehler bleiben die Eingaben stehen.

„Räume ohne Etage“ öffnet den Plan mit einem Hinweis auf die Etagenwahl unter dem angetippten
Zimmer. „Grundriss zurechtrücken“ führt zur nächsten bearbeitbaren Etage mit mehreren Zimmern,
für die Hus noch keinen gespeicherten Plan hat. Gibt es mehrere Etagen, steht die nächste
schon in der Zeile. „Der Grundriss stimmt so“ bestätigt alle Etagen auf einmal.

Ein Schritt verspricht nur, was hier geht: Bescheid geben kann Hus nur über https und nicht in der Seitenleiste von Home Assistant, dort heißt es „Sehen, wenn die Wäsche fertig ist“. Einen Passkey legt der Browser nur über https und nur unter einem Namen an (`passkey_geht()` in `lib/geraet.ts`). Unter `http://192.0.2.7:3200` heißt der Schritt deshalb „Hus über https öffnen“, wenn es ein Schloss oder Tor gibt. Dasselbe sagen die Seite „Türen“, das Konto und die Meldung beim Tippen, statt zu einem Knopf zu schicken, der dort nicht geht.

## Licht nach Ecken

Von Haus aus hat jede Lampe ihren Schieber. In einem Raum mit vielen Lampen sucht man da lange, und „auf dem Sofa ist es zu hell“ sind drei
davon. Im Raum unter [Bearbeiten › Licht nach Ecken](einrichtung.md#licht) stellst du ein, welche Lampen zusammengehören.

- **Ein Regler für mehrere Lampen,** die immer zusammen gehen, etwa drei Pendel über einem Tisch oder alle Strahler im Flur. Er sieht aus wie der einer Lampe.
- **Eine Ecke** fasst Regler zusammen. Ihre Kacheln liegen zu zweit nebeneinander, so wie die Ecken im Raum. Der Winkel rechts öffnet ein Blatt mit den einzelnen Reglern.
- **Die Reihe darunter** sagt, in welchen anderen Räumen noch Licht brennt, und ein Tipp macht es dort aus. Sie heißt „Oben“ oder „Unten“, wenn alle höher oder alle tiefer liegen.
  Ein dunkles Feld tut nichts, sonst ginge im Kinderzimmer aus Versehen das Licht an. Ein Nachtlicht zählt nicht und bleibt an. Hus erkennt es am Symbol `mond`, und das bekommt
  von selbst jede Lampe, die „Nachtlicht“ heißt.

Dabei gilt:

- **Eine Ecke steht im Mittel ihrer Regler, die brennen.** Was sich nicht dimmen lässt, zählt dabei nicht mit. Beim Dimmen bleibt das Verhältnis der Lampen, bis die hellste ganz hell ist, dann holen die anderen auf (`lib/raumlicht.ts`).
  Was aus ist, bleibt aus. Brennt nur, was sich nicht dimmen lässt, steht „an“ da, und Wischen tut nichts.
- **Herunter und wieder herauf ergibt dasselbe Licht.** Die Seite merkt sich, wovon aus jemand gezogen hat, und rechnet immer von dort (`lib/lichtgriff.ts`), solange es noch so brennt, wie
  sie es zuletzt gestellt hat. Sonst verschöbe jeder gerundete Zwischenwert das Verhältnis. Hat es jemand anders verstellt, am Taster oder mit einer Szene, gilt das neue.
- **Aus und wieder an** bringt in einer Ecke das Licht von vorher, auch nach „Alle aus“ auf derselben Seite. Was davor aus war, bleibt aus. Hat inzwischen jemand anders eine der Lampen
  geschaltet oder ist die Seite neu geladen, macht ein Tipp alle an. Ein Regler für mehrere Lampen macht immer alle an.
- **Auf 0 gezogen,** kennen die Lampen selbst nur noch den letzten Zwischenwert. Ein Tipp auf die Kachel oder auf den einzelnen Regler im Blatt bringt sie so hell wieder wie vor dem Ziehen,
  „An“ für den ganzen Raum nicht.
- **Abgebrochen heißt: wie davor.** Übernimmt das System die Geste oder setzt ein zweiter Finger auf, geht zurück, was beim Ziehen schon hinausging. Nur eine blasse
  Farbe kommt kräftiger wieder: Hus stellt Farben immer voll ein.
- **Das Blatt verdeckt den Plan nicht** (`components/Halbblatt.svelte`). Es bleibt auch am iPad und am Mac unten und dunkelt nichts ab. Liegt der Plan nicht frei, rückt die Seite.
  Der gewählte Regler ist im Plan hervorgehoben, und ein Tipp auf eine Lampe dort wählt sie aus, auch in einer anderen Ecke. So findet man die, die blendet.
- **Weißton und Farbe** gibt es für jede Lampe, die sie kann: Ein Punkt rechts in ihrer Kachel zeigt sie und öffnet das Blatt. Alle Lampen ohne Ecke teilen sich eins.
- **Die Bänder** gelten dem Regler, den man zuletzt angefasst hat. Ein Tipp auf das Band wählt, seitlich ziehen auch. Nach unten zieht der Finger das Blatt zu. Der Punkt am Regler zeigt, was die Lampe sagt; ist sie aus, bleibt er leer. Hat eine Szene einen Weißton als Farbe eingestellt, steht er trotzdem als Weißton da (`als_weiss()`). Im Plan bleibt Licht gelb, die Farbe trägt nur der Punkt.
- **Eine Lampe, die niemand zugeordnet hat,** bekommt ihren eigenen Schieber. So fehlt keine, nur weil sie neu ist.

## Tore, Schlösser, Rollläden

- **„Alles zu“ steht nur da, wenn Hus eine Tür, ein Tor oder ein Fenster nach draußen kennt.** Sonst heißt es „Alles aus.“, und unter
  „Türen“ steht nur etwas über die Schlösser.
- **Meldet sich keine einzige,** heißt es „Von keiner Tür und keinem Fenster kommt gerade eine Meldung.“ und nicht „14 Meldungen fehlen, sonst alles zu“. An der Wand
  steht dann „Türen und Fenster unbekannt“. Genauso steht „alles aus“ nur da, solange sich jede Lampe meldet, sonst „eine Lampe meldet sich nicht“. Brennt eine, fehlt
  das: Dann behauptet der Satz ja nicht, dass alles aus ist.
- **„Alles aus“ meint nicht nur Licht.** Ist ein Schalter an, den Hus zeigt, oder läuft ein Fernseher, heißt es „kein Licht an“, und sind alle weg, steht da, was noch an ist:
  „Alles zu, Heizlüfter an.“ (`sonst_an()` in `lib/jetzt.ts`). Was nur bereitsteht, oft kurz läuft (`leise`) oder einen `zweck` hat, zählt nicht. Ein Apple TV zählt erst, wenn er etwas spielt:
  In Home Assistant heißt er oft noch „an“, wenn er schläft.
- **Ein Knopf steht rechts in der Zeile, zwei liegen am iPhone gleich breit darunter.** Bei großer Schrift stehen die Knöpfe untereinander. Zwei sind es, wenn niemand weiß, wie es steht, und bei einer
  Markise, die halb draußen ist. Fährt so ein Tor vielleicht noch, kommt „Stopp“ als dritter dazu. Was der Antrieb nicht kann, hat keinen Knopf: Am fahrenden Tor ohne „Stopp“ steht nur, was es tut.
- **Mit Torkontakt** steht auch nach einer Fahrt mit dem Handsender „offen“ oder „zu“ am Tor. Fehlt der Kontakt, zeigt Hus das an. Bei ausgefallenem Antrieb fehlen die Knöpfe, der Kontakt meldet die Stellung weiter.
- **Meldet sich ein Tor ohne Kontakt nicht zurück,** ist sein Zeichen blass, und daneben steht „zuletzt geschlossen, ob es zu ist, meldet niemand“. Darunter
  steht, warum dort auch das Schließen nach Face ID fragt, und warum es gar keinen Knopf gibt, wenn Öffnen in Hus ausgeschaltet ist.
- **Ein Fenster mit Antrieb** sieht aus wie ein Fenster und steht bei den Fenstern, mit „Öffnen“ und „Schließen“.
- **Eine Markise** hat ihre eigene Zeile, mit „Ausfahren“ und „Einfahren“. „Auf“ hieße bei ihr das Gegenteil vom Rollladen daneben.
- **Vorhänge, Jalousien, Plissees und Rollos** erkennt Hus an der Geräteklasse und am Namen in Home Assistant.
  Unter „Das ist“ kannst du die Art ändern. „Automatisch“ zeigt in Klammern, was Hus von selbst erkennt. Hängen im Raum verschiedene Arten,
  steht „Sonnenschutz“ über den Fenstern und unter jedem Fenster die Art. Die Knöpfe gelten für alle zusammen.
  Ein Tipp wählt ein Fenster aus, ein zweiter hebt die Auswahl auf. Zum Öffnen ziehst du den Vorhang links oder rechts nach außen,
  zum Schließen zur Mitte. Jalousien, Plissees, Rollos und Rollläden ziehst du hoch und herunter. Der Türschutz gilt für alle.
- **Ein Rollladen, der nur ganz auf und ganz zu kennt,** lässt sich nicht ziehen. Statt der Prozente steht „Stopp“ in der Mitte, blass, solange er
  steht: Käme der Knopf erst beim Losfahren, rückten die anderen beiden unter dem Finger weg. Sagt er nie, wie weit er offen ist, hängt er
  blass im Rahmen, weder oben noch unten, und darunter steht „unbekannt“.
- **Unten mit offenen Lamellen ist nicht „zu“.** An Jalousie und Raffstore steht dann „Lamellen offen“ oder „Lamellen 40 %“, wo mehr Platz ist „Zu, Lamellen offen“, und in der Front sind sie so
  gezeichnet. Sagt der Antrieb nichts über sie, bleibt es bei „zu“.
- **Gestellt werden Lamellen** auf einem Band unter den drei Knöpfen, links zu, rechts offen. Es gilt wie die Knöpfe für den ausgewählten, sonst für alle im Raum, die es können, auch für einen, vor dem die Tür offen
  steht. Stehen sie verschieden, hat es keinen Griff. Geschickt wird erst beim Loslassen, sonst liefe der Motor bei jedem Zwischenwert neu an. Kennt der Antrieb nur ganz auf und ganz zu, sind es zwei Knöpfe.
- **Hat ein Antrieb nur Lamellen,** gelten „Auf“, „Stopp“ und „Zu“ für sie, und hochziehen lässt sich nichts.
- **Ein Schloss ohne Türkontakt** heißt „abgeschlossen“, aber nie in Grün.
- **Offen ist die Tür, nicht das Schloss.** Heißt es „Haustürschloss“, steht in Sätzen „Haustür offen“ und in seiner Zeile „Tür offen“.
- **„Tür öffnen“** (die Falle ziehen) steht nur auf der Seite des Schlosses. Neben „Aufschließen“ träfe es, wer nur aufschließen will.
- **Klingt eine Tür nach Bad oder Schlafzimmer,** fragt ihre Seite einmal: „Ist das eine Innentür?“ Bis dahin zählt sie.

| Datei | Was |
|---|---|
| `lib/handgriffe.ts`, `components/Handgriffe.svelte` | welche Knöpfe gerade dastehen, und wie |
| `components/Oeffnung.svelte`, `Rolllaeden.svelte` | Tor, Schloss, Tür und Fenster als Zeile, die Front der Rollläden |
| `components/Lamellen.svelte`, `lib/lamellen.ts`, `lib/band.ts` | das Band darunter, wie Lamellen in Worten heißen, und wann beim Ziehen etwas hinausgeht |
| `lib/server/ha/erkennen.ts` | was etwas ist, wenn Home Assistant es nicht sagt ([architektur.md](architektur.md#was-home-assistant-nicht-sagt-libserverhaerkennents)) |

## Melder

Rauch, Wasser, Gas, Kohlenmonoxid und die Alarmanlage. **Solange nichts ist, sieht man davon nichts,** nur in den Einstellungen stehen sie, damit man weiß, dass Hus sie kennt.
Schlägt einer an, steht er überall zuerst, in Rot:

- **„Jetzt“ beginnt damit:** „Wasser im Keller, seit 14:12.“ Mehr sagt der Satz dann nicht, kein „Alles zu“ und keine Lichter. Darunter steht jeder in einer Zeile, noch vor dem
  Stromausfall.
- **Bei Rauchalarm in mehreren Räumen** steht auf „Jetzt“ und an der Wand „Rauchalarm, Ort unbekannt“. Darunter steht auf „Jetzt“, welche Melder anschlagen,
  etwa „Rauchmelder im Flur“. Wer zuerst meldet, sagt nichts darüber, wo es brennt. Geben die Melder den Alarm nur weiter, bleibt der Ort ebenfalls unbekannt.
  Erkennt nur ein Melder selbst Rauch und geben die anderen den Alarm weiter, nennt Hus den Raum, in dem der Melder den Rauch erkannt hat.
- **Zwei Alarme nennt der Satz**, bei mehr nur den ersten und die Anzahl der übrigen. Ein gemeinsamer Rauchalarm zählt einmal.
  Zuerst kommt Rauch, dann Kohlenmonoxid, Gas, die Alarmanlage, Wasser.
- **Im Raum** steht es vorn im Satz, in der Liste der Räume und mit Zeichen im Grundriss.
- **Die Alarmanlage** zählt nur, wenn sie auslöst oder gleich auslöst. Ob sie scharf ist, steht nirgends: Das ginge niemanden etwas an, der vor dem Bildschirm steht.
- **Schweigt ein Melder, sagt Hus nichts.** Dass eine Batterie leer ist, meldet Home Assistant, und Hus ersetzt keinen Rauchmelder.
- **Quittieren und scharf schalten geht hier nicht.** Sehen dürfen es alle, auch Kinder.

Der Raum steht im Satz, wie man ihn sagt: „im Keller“, „in der Küche“, „auf dem Dachboden“. Kennt Hus den Namen nicht, heißt es „im Raum Ida“ (`in_dem_raum` in `lib/melder.ts`).

## Heizung, Klima, Fernseher

- **Ist eine Heizung oder Klimaanlage aus,** steht „Einschalten“ da, wo sonst − und + sind. Ein neues Ziel schaltet sie nicht ein, und wer im Herbst nur 22° einstellt, friert.
- **Eine Klimaanlage** hat auch „Ausschalten“ neben dem Namen. Ihr Ziel steht dann in der Zeile darunter, wie zwei Grenzen auch.
- **Bei Heizkörpern** bleibt es bei einer Zeile. „Ausschalten“ steht über allen im Raum, so klein wie „Alle aus“ über dem Licht: Man braucht es zweimal im Jahr.
- **Was ein Gerät in Home Assistant nicht kann,** hat keinen Knopf (`ohne_an`, `ohne_aus`).
- **Zwei Fernseher im selben Raum** haben eigene Zeilen. Führt Home Assistant denselben Fernseher über zwei Integrationen, zeigt Hus bei gemeinsamer Gerätekennung eine Zeile. Ein Apple TV bleibt einzeln sichtbar.
- **Ein Fernseher, der kein Apple TV ist,** hat ein anderes Zeichen und keinen Winkel, denn eine Fernbedienung hat Hus nur für den. Darunter steht, was läuft oder welche Quelle. Manche
  lassen sich über Home Assistant nur ausschalten, dann fehlt der Knopf, solange er aus ist.

## Kameras

Auf der Seite ihres Raums steht das Bild unter dem Grundriss, alle zwei Sekunden ein neues, unter
„Türen“ klein in der Liste. Ein Tipp zeigt sie groß und live. Im Plan des Raums steht, wo sie hängt und
wohin sie schaut.

- **Sind sie aus**, steht das da, mit Knopf, und im Raum ist es nur eine Zeile: Die Lichtschalter sollen nicht nach
  unten rutschen.
- **Kommt kein neues Bild**, bleibt das letzte stehen, blasser und mit seinem Alter („vor 40 Sek.“).
- **Geladen wird nur, was zu sehen ist**, und nichts, solange Hus im Hintergrund ist.
- **Kinder** sehen keine Kameras, auch nicht im Plan.

## Mähroboter

Er fährt auf dem Blatt „Draußen“ dort, wo er wirklich ist, und schaut in seine Richtung. Alle drei Sekunden kommt sein nächster Ort, so
lange fährt er dorthin. Steht der Rasen noch hoch, ist er dunkel, gemäht ist er hell, in den Bahnen, die er fuhr. Bis Mitternacht bleibt das stehen.

- **Er ist größer als in echt,** in jedem Garten gleich groß, sonst fände ihn am Telefon niemand. In seiner Station ist er kleiner, damit er hineinpasst.
- **Orange heißt hier: Jemand muss zu ihm.** Dazu steht ein Satz da, kein Fehlercode: „sitzt fest“, „findet nicht heim“, „hat keinen Akku mehr“. Sucht er
  nur kurz seinen Weg, ist das keine Störung.
- **Auf „Jetzt“** steht er nur, wenn er unterwegs ist oder Hilfe braucht. In der Station gibt es nichts zu melden.
- **Schweigt er,** bleibt er blass stehen, wo er zuletzt war, mit der Uhrzeit. Hus sagt dann nicht, dass er noch mäht. Nach drei Tagen fehlt er ganz: Dann hat
  ihn jemand hereingeholt.
- **Seine Seite** zeigt die letzten sechs Runden. Was ihn zuerst aufhielt, steht in Orange darunter, sonst, wie lange es dauerte. Hat ihn jemand
  angehalten oder hochgehoben, steht es nicht da: Der war ja bei ihm.
- **Knöpfe gibt es keine.** Da läuft ein Messer, und im Garten spielen vielleicht Kinder. Sehen dürfen sie ihn.

| Datei | Was |
|---|---|
| `routes/maeher/[id]` | seine Seite |
| `components/Maeherrunde.svelte` | eine Runde als kleines Bild |
| `lib/server/maeher.ts`, `lib/server/ha/dreame.ts` | woher das kommt ([architektur.md](architektur.md#mähroboter-libservermaeherts-libserverhadreamets)) |

## Saugroboter

Er ist gebaut wie der Mähroboter, nur ohne Karte: Wo er gerade ist, weiß Hus nicht.

- **In seinem Raum** steht er bei den Geräten, hat er keinen, auf „Jetzt“ unter „Geräte“. Ein Tipp führt auf seine Seite.
- **Auf „Jetzt“ ganz oben** steht er nur, wenn er saugt, und in Orange, wenn er nicht weiterkommt.
- **Auf seiner Seite** stehen „Starten“ und „Zur Station“, immer nur, was gerade etwas tut. Karte, Räume und Saugstufen hat seine eigene App. Kinder sehen ihn, schicken ihn aber nicht los.

| Datei | Was |
|---|---|
| `routes/sauger/[id]` | seine Seite |
| `lib/sauger.ts` | was er tut, in Worten |

## Was war

„Das Tor steht offen, wieso?“ Eine Seite je Gerät, für Erwachsene: oben der Stand in einem Satz, darunter die letzten zwanzig
Änderungen, die neueste zuerst.

- **Hin führt der Name,** wo ein Gerät als Zeile steht, unter „Türen“, im Raum und auf „Jetzt“. Einen Winkel hat
  die Zeile am rechten Rand nur, wenn dort sonst nichts steht. Neben „Schließen“ bräche sie um.
- **Bei Schaltern** führt der Name mit dem Winkel zu „Was war“. Das gilt im Raum und auf „Jetzt“ unter „Haus“ und „Geräte“, auch für Schalter ohne Raum.
  Geschaltet wird rechts. Was dicht um den Schalter herum liegt, bis an den Rand der Zeile, zählt noch zu ihm.
  Bei „Nur zeigen“ bleibt der Verlauf erreichbar. Kinder sehen nur den gesperrten Schalter.
- **Lampen und Rollläden sind selbst der Knopf.** Deshalb steht unten in jedem Raum **Was war?**, eingeklappt, und darin jedes
  Gerät noch einmal als Zeile. Schalten geht überall wie vorher.
- **Eine Fahrt ist eine Zeile:** „ging auf“, „ging zu“. Fing das Tor an zu schließen und blieb offen, sind es zwei, und der Satz oben sagt es auch.
- **Drehte ein Raffstore nur die Lamellen** und meldete dabei, dass er fährt, steht dort „stellte die Lamellen“ und nicht „fuhr hoch“, egal, wer es war. Hing er davor halb, sieht Hus es nur am Befehl, und nach einem Taster oder einer Automation steht doch „fuhr hoch“ da. Meldet er gar keine Fahrt, steht dazu nichts: Der Verlauf kennt nur auf und zu.
- **Die Zeit** ist auf die Minute genau, mit Sekunden nur, wo zwei Zeilen dicht beieinander liegen, und ab gestern mit dem Tag.
- **Farbe** bekommt nur die neueste Zeile, und nur, solange es noch so ist: Orange, was offen steht, Gelb eine Lampe, die brennt,
  Rot ein Schloss, das klemmt.
- **An Fenstern und Türen** steht keine Ursache. Ein Kontakt meldet nur, ob auf oder zu ist, und das steht einmal darunter statt zwanzigmal.
- **An Maschinen** steht nur die Uhrzeit. Spülmaschine und Waschmaschine startet man an ihnen selbst, davon weiß Home Assistant nichts. Schaltet eine Automation, etwa eine Heizung, steht sie da.
- **Ein Schloss** zeigt darunter für sich, was an seiner Tür war. In einer Liste verdrängte sie, wodurch aufgeschlossen wurde: Sie geht viel öfter auf.

| Datei | Was |
|---|---|
| `routes/geraet/[id]` | die Seite |
| `components/WasWar.svelte` | „Was war?“ unten im Raum |
| `components/Schalterzeile.svelte` | Schalter im Raum und auf „Jetzt“, rechts schalten, der Name führt weiter |
| `lib/was_war.ts` | der Satz, die Zeiten, die Farbe |

## Pflege

Wer vor der Waschmaschine steht, sieht auf ihrer Seite auch, was an ihr zu tun ist, zwischen dem Stand und „Was war“. Es kommt aus Pleje, und gibt es das im
Haus nicht, fehlt der Abschnitt.

- **Die Worte sind die von Pleje:** „noch 12 Läufe“, „seit 6 Tagen“. Nur aus „jetzt“ wird „jetzt dran“.
- **Was überfällig ist, steht fett da, nicht farbig.** Orange heißt in Hus „offen“.
- **Abhaken** lässt sich, was Pleje „überfällig“ oder „diese Woche“ nennt, jede Aufgabe mit eigenem Knopf. Danach steht unten „Rückgängig“. Datum, Kosten und
  Notiz gibt es nur in Pleje.
- **Passt ein Name,** fragt Hus einmal: „Ist das dieses Gerät?“ Nach einem „Nein“ nicht wieder.
- **Schweigt Pleje,** steht das da, auch wenn nur das Material fehlt. Von vorhin zeigt Hus nichts: Vielleicht hat es inzwischen jemand erledigt oder nachgefüllt.
- **Kinder** sehen es nicht, auch nicht beim Mähroboter, dessen Seite sie öffnen dürfen.
- **Gilt es nur für eine Gruppe** ([installation.md](installation.md)), fehlt der Abschnitt allen anderen ohne ein Wort, ebenso die Zeile „Pflege“ in den Einstellungen.

| Datei | Was |
|---|---|
| `components/Pflege.svelte` | der Abschnitt, auf `routes/geraet/[id]`, `routes/maeher/[id]` und `routes/sauger/[id]` |
| `lib/pflege.ts`, `lib/server/pflege.ts` | woher das kommt ([architektur.md](architektur.md#pflege-libpflegets-libserverpflegets)) |

## Musik

Auf „Jetzt“ steht unter „Musik“, wo etwas läuft, lädt oder pausiert. Meldet der HomePod Titel und Interpret,
stehen sie darunter. Rechts lässt sich die Wiedergabe pausieren oder fortsetzen. Auch ein HomePod ohne Raum
steht hier, mit allen seinen Tasten.

- **Im Grundriss** gehen vom [Platz des HomePods](einrichtung.md#homepods) feine violette Wellen aus.
  Sie werden nach außen schwächer und enden an der ersten Wand. Ist der Raum zum nächsten hin offen, laufen sie
  dort weiter, ebenso das Licht des Fernsehers. Durch Türen gehen beide nicht.
  Ein Tipp auf den HomePod öffnet die Musik im Raum. Der Radius lässt sich im Geräteblatt einstellen.
- **Im Raum** kann man auch den Titel wechseln und die Lautstärke um fünf Prozentpunkte ändern. Hus zeigt die
  Tasten, die das Gerät gerade unterstützt. Ein ruhender HomePod lässt sich hier nicht starten.
- **Die Wellen** erscheinen erst, wenn der HomePod spielt, auch ohne Titel. Bei Pause, beim Laden und bei
  Verbindungsabbruch verschwinden sie. Auf dem Bildschirm an der Wand bleiben Titel und Interpret privat.
- **Wer schalten darf** stellt der Haushalt unter Einstellungen › Technik › „HomePods bedienen“ für alle Erwachsenen ein.
  Kinder sehen die Musik ohne Tasten.

## Fernseher ganz oben

Wer auf dem Sofa sitzt, will die Fernbedienung und nicht erst rollen. Am iPhone steht der Fernseher deshalb als Kachel über dem Grundriss, und ein Tipp öffnet sie. Welcher das ist und
wann, stellt der Haushalt ein ([einrichtung.md](einrichtung.md#fernseher-ganz-oben)).

- **Nur, wer selbst zu Hause ist,** sieht ihn. Welche Person in Home Assistant zu einem Konto gehört, weiß Hus vom Namen (`lib/personen.ts`). Ist das nicht eindeutig, genügt, dass jemand
  da ist. Kinder bedienen keine Fernseher und sehen keine Kachel.
- **Nur abends und bei Licht** geht auch, gut fürs Schlafzimmer. Läuft dort etwas, bleibt er stehen, wenn das Licht ausgeht, und noch eine halbe Stunde danach. „An“ genügt dafür nicht:
  Dass ein Apple TV aus ist, merkt Home Assistant manchmal erst Stunden später. Wann zuletzt etwas lief, merkt sich deshalb der Server (`Geraet.lief`). Meldet er sich mittendrin kurz
  nicht, bleibt die Kachel stehen.
- **Zwei stehen nebeneinander.** Mit kurzen Namen (`angaben.lang`) bleibt die Reihe gleich hoch, und kommt der zweite dazu, rückt darunter nichts. „Apple TV Wohnzimmer“ bricht um. Auf
  sehr schmalen Schirmen und mit großer Schrift stehen sie untereinander.
- **Kein Knopf auf der Kachel.** An und aus geht er auf der Fernbedienung. Weiter unten unter „Fernseher“ fehlt, was schon oben steht.
- **Am iPad und am Mac** bleibt es bei der Liste, auch in einem schmalen Fenster. Quer gehalten am iPhone auch.
- **VoiceOver** liest die Kachel vor dem Grundriss, so wie sie dasteht.

| Datei | Was |
|---|---|
| `lib/jetzt.ts` › `fernseher_oben` | welche gerade oben stehen |
| `components/Fernsehkacheln.svelte` | die Kacheln |

## Apps in der Fernbedienung

Auf einem Apple TV liegen leicht zwei Dutzend Apps, benutzt werden drei. Also stehen dort nur die, die jemand ausgesucht hat: zwei große, darunter vier kleine.

- **Kacheln wie auf dem Fernseher:** fünf breit, drei hoch. Darauf steht der Name, getönt im Akzent, damit sich die Apps von den weißen Tasten abheben. Mit `APP_BILDER=an`
  ist es das Bild vom Fernseher, und wer keins hat, behält den Namen, auch wenn es einmal nicht lädt oder auf sich warten lässt.
- **Die Schrift auf der Kachel** richtet sich nach deren Breite und wächst nicht mit der Textgröße, VoiceOver liest den Namen am Knopf. Auf Schirmen ab 375 px passt
  „Einstellungen“ auch auf eine kleine gerade noch in eine Zeile, Längeres wird getrennt.
- **Ein Raster:** Jede große liegt genau über zwei kleinen. Es gibt immer vier Spalten, fehlt unten eine App, bleibt ihr Platz frei. Eine dritte große ist möglich, kommt aber
  nur auf den schmalen Platz daneben: Dann ist der Unterschied zu den kleinen gering.
- **Aussuchen** (`components/AppBlatt.svelte`): oben das Ergebnis, darunter alle Apps aller Apple TVs. Ist ein Platz gewählt, kommt die App dorthin, und stand sie schon
  woanders, tauschen die beiden. Ohne nimmt sie den nächsten freien, und wer einen Haken hat, geht mit einem Tipp heraus. Der Haken sitzt über der Ecke, sonst verdeckte er
  den Namen. Sind alle belegt, sagt es der Satz darunter. Stellt jemand anders etwas auf den gewählten Platz, ist er nicht mehr gewählt.
- **Ändert sie jemand anders,** während das Blatt offen ist, zeigt es das gleich mit. Hat man selbst schon etwas geändert, bleibt der eigene Entwurf stehen, und der Satz darunter
  sagt es. Das erste „Sichern“ schickt dann nichts, sondern sagt oben, dass es das andere ersetzt. Erst das zweite tut es. Still verschwindet nichts.
- **Wer doppelt tippt, meint einmal.** Der zweite Tipp nähme gleich wieder heraus, was der erste hingestellt hat. Rückt die Liste dabei nach, gilt er auch nicht der App, die
  jetzt dort liegt.
- **Wer beim Sichern weitertippt oder etwas zurücknimmt,** behält das Blatt mit dem, was zuletzt dastand. Es geht erst zu, wenn genau das gesichert ist.
- **Meldet sich ein Fernseher nicht,** bleiben seine gewählten Apps gewählt und lassen sich herausnehmen.
- **Eine Auswahl für den ganzen Haushalt** und alle Apple TVs. Hat einer eine App nicht, rücken die anderen auf. Hat er keine davon, stehen dort alle, als hätte niemand
  gewählt.
- **Die Steuerfläche** ist mit Kacheln 30 statt 40 % der Bildschirmhöhe hoch. So steht am iPhone alles über der Leiste, nur am kleinsten rollt man noch.

| Datei | Was |
|---|---|
| `lib/apps.ts` | was wo steht, aussuchen und tauschen |
| `lib/appentwurf.svelte.ts` | was jemand im Blatt daraus macht, bis es gesichert ist: Nichts davon und nichts von jemand anderem verschwindet still |
| `components/Appkachel.svelte` | eine App mit Name oder Bild. Einem quadratischen zieht sie den Rand in die Breite |
| `lib/server/apps.ts` | welche Apps es gibt und woher ihre Bilder kommen ([architektur.md](architektur.md#apps-auf-dem-apple-tv-libserverappsts)) |

## An der Wand

Auf `/wand` erscheint die Ansicht, die du auf dem Handy unter **Einstellungen › Bildschirme** auswählst.
Die Tablet-Ansichten passen sich beim Drehen an. Für einen Monitor kannst du dieselben Ansichten verwenden.

| Ansicht | Was du siehst |
|---|---|
| Flur | Uhr, Temperaturen, offene Türen und Fenster im ganzen Haus, Grundriss einer Etage und Erinnerungen |
| Küche | Laufende Maschinen mit Fortschritt und Endzeit, soweit bekannt, dazu Strom und die nächste Müllabfuhr |
| Lichtplan | Grundriss und Liste der Räume. Ein Tipp auf einen freigegebenen Raum schaltet das Licht |
| Nacht | Gedämpfte Uhr, Raumtemperatur und wichtige Meldungen |
| Garage | Tank oder Akku, Reichweite, Tor und wie viel Strom ins Netz geht oder aus dem Netz kommt |
| Waschküche | Restzeiten und Strom. Von selbst zeigt Hus hier Waschmaschinen und Trockner, auch wenn sie gerade aus sind |
| Wohnzimmer | Grundriss, Licht, die Helligkeiten „Gedimmt“ und „Hell“ für dimmbare Lampen und einzelne Rollläden |
| Küchenmonitor (16:9) | Die bisherige Ansicht mit mehreren Etagen, Wetter und Stromkurve |

[Lampen und Rollläden gibst du einzeln frei](einrichtung.md#nur-für-einen-bildschirm-an-der-wand).
Für die Bedienung gelten im Lichtplan und im Wohnzimmer dieselben Freigaben. „Gedimmt“ stellt die gewählten
dimmbaren Lampen im Zimmer auf 30 Prozent, „Hell“ auf 100 Prozent. In der Nachtansicht bleibt bei einer
laufenden Fahrt noch „Stopp“. Ohne Verbindung verschwinden auf dem Tablet die Messwerte und die Bedienung.

### Küchenmonitor

Der Küchenmonitor (`components/Wand.svelte`, Texte und Kurve in `lib/wand.ts`) wird im Vorbeigehen gelesen.
Es gibt keine Knöpfe, nichts wechselt sich ab und alles steht immer an derselben Stelle.

- **Wenige Schriftgrößen,** dazu die Uhr. Auf einem Schirm von 60 cm Breite liest man die große (Temperaturen, Strom) bequem aus knapp sechs
  Metern. Meldungen sind ein Viertel kleiner und von dort noch zu lesen, Müll und Kleingedrucktes aus gut zwei Metern. Gezeichnet ist die Seite für
  1920 × 1080, jedes Maß in Teilen der Breite. Wer etwas dazustellt, rechnet zuerst den Abstand aus und dann die Schrift.
- **Immer dunkel,** egal wie der Rechner dahinter eingestellt ist, und mit einer eigenen Schrift: Ein kleiner Rechner hat selten eine, die man von
  weitem gern liest. Nichts bewegt sich.
- **Unter den Temperaturen** stehen die Wettervorhersage und die relative Luftfeuchtigkeit auf gleicher Höhe. Der violette Tropfen gehört zum Raum
  der Innentemperatur. Fehlen die Temperatur, die Feuchtigkeit oder die Verbindung, entfällt der Tropfen. Die Wand holt die Werte jede Minute.
- **In der Mitte steht, was zu tun ist.** Zuerst, was offen ist, dann die Tonne für morgen (ab 16 Uhr), dann eine Maschine, die auf jemanden wartet, sonst „Alles zu“, von 22 bis 5 Uhr
  „Alles zu – Gute Nacht.“ mit einem schlafenden Mond. Dass ein Ofen heizt, sieht man nur noch im Grundriss.
- **Eine Kaffeemaschine** steht nur da, wenn sie entkalkt oder sich reinigt: „Kaffeemaschine entkalkt bis etwa 08:45 Uhr“. Wartet sie dabei auf jemanden, steht das
  groß da, darunter der Handgriff: „Kaffeemaschine wartet, Wassertank füllen“. In den ersten fünf Minuten erst, wenn es zwei Minuten liegen bleibt, denn da steht noch
  daneben, wer es gestartet hat. Ein Getränk steht nicht hier: Das dauert keine zwei Minuten, und niemand muss etwas tun. Es ist nur im Plan zu sehen.
- **Rechts daneben, wer unterwegs ist,** wenn der Haushalt das [einträgt](einrichtung.md#unterwegs): ein rundes Bild, darunter die Zone aus Home Assistant oder „Unterwegs“, darunter „seit 18:41“, an anderen Tagen „seit gestern“
  oder „seit 4 Tagen“. Der Name fehlt mit Absicht. Ohne Bild steht der Anfangsbuchstabe da. Sind alle zu Hause, ist dort nichts.
  - Die Zeit gehört zu dem, was darüber steht: Ankunft in der Zone, bei „Unterwegs“ der Aufbruch. Was kürzer als drei Minuten dauert, zählt nicht, weder eine Abwesenheit noch eine Zone, an der jemand vorbeifährt.
  - Was zu tun ist, geht vor. Eine lange Meldung wird neben einer Person etwas kleiner. Sind mehrere weg, werden zuerst die Bilder kleiner. Schlägt ein Melder an, klingelt es oder fehlt die Verbindung, verschwinden sie.
- **Klingelt es,** liegt ein roter Balken über dieser Zeile, bis die Haustür aufgeht, sonst drei Minuten lang. Den gibt es sonst nur, wenn ein
  [Melder](#melder) anschlägt: Man soll ihn auch sehen, ohne hinzusehen. Der Melder steht dann ganz oben, darunter die Klingel, ein zweiter Melder oder was offen steht. „Alles zu“ entfällt.
- **Offen ist erst nach zwei Minuten orange,** vorher grau. Wer gerade hereinkommt, ist kein Anlass, und mancher Kontakt wackelt. „Alles
  zu“ verschwindet aber sofort. Es steht nur da, wenn sich jeder Kontakt nach draußen meldet.
- **Strom.** Links steht, was gerade aus dem Netz kommt oder hineingeht. Darüber steht die Leistung der Solaranlage, sobald sie Strom liefert. Unter einem Watt steht dort „<1 W Sonne“.
  Der gelbe Teil der Linie zeigt, wie viel vom aktuellen Verbrauch die Solaranlage deckt, mit einem Speicher auch, was er abgibt. Bei Einspeisung und positivem Verbrauch ist die ganze Linie gelb. Bei 0 W oder ohne Messwert bleibt sie grau.
  Rechts zeigt die Kurve die letzten zwölf Stunden. Die Skala steht fest
  und wächst erst, wenn ein Wert darüber hinausgeht: Sonst sähe jeder Toaster aus wie ein Herd.
- **Ganz unten teilen sich Müll, Maschinen und Auto vier Plätze.** Links stehen die nächsten Abholungen, je Sorte eine, darüber ein Strich in ihrer Farbe.
  Am Tag der Abholung bleibt die Tonne bis mittags stehen. Die Erinnerung am Vorabend bleibt auch dann in der Mitte, wenn unten kein Platz mehr für die Tonne ist
  ([Einstellung](einrichtung.md#muell)).
- **Waschmaschine, Spülmaschine und Trockner** behalten ihren Platz noch fünf Minuten, nachdem Hus das Ende am Strom bestätigt hat. Dann steht dort „fertig“ mit vollem Strich.
  Die erste Maschine kommt rechts neben die Tonnen, jede weitere links davon. Nach den fünf Minuten rücken die anderen nach rechts und die nächste Tonne kommt wieder.
  Läuft vorher die nächste Ladung, zeigt Hus sie sofort an. Während des Betriebs füllt sich der Strich bis zu der Uhrzeit, die darunter steht:
  „bis 14:55“ oder bei der Spülmaschine, solange Hus es nur ungefähr weiß, „bis ca. 15:20“. Weiß es noch keine [Uhrzeit](#bis-wann-eine-maschine-läuft), steht dort „läuft“.
- **Ein [Auto](einrichtung.md#auto) bleibt ganz rechts.** Daneben stehen drei Tonnen, bei einer sichtbaren Maschine zwei, bei zweien eine und bei dreien keine.
  Der weiße Strich darüber zeigt den Tankstand. Darunter stehen der Name und die Reichweite, etwa „Kombi“ und „540 km“.
  Fehlt die Reichweite, stehen dort die Prozent, fehlt auch der Tankstand, ein Strich. Hat sich das Auto eine Woche lang nicht gemeldet, wird es blass.
- **Neben dem Namen des Autos** steht auf Wunsch, was Kraftstoff gerade kostet: eine Zapfsäule, „1,65“ und ein kleines Euro-Zeichen, so grau und dünn wie die Namen, denn es steht nur am Rand. Die dritte Stelle fällt weg, statt zu runden,
  wie man es an der Tankstelle liest. Liegt der Preis im untersten Fünftel zwischen dem billigsten und dem teuersten
  der letzten zwei Wochen, wird er grün, und der leere Teil vom Tank auch: So viel ließe sich jetzt günstig nachfüllen. Weiß niemand, wie voll er ist, bleibt der Strich grau. Teuer bleibt grau, denn Rot ist hier Strom aus dem Netz.
  - Grün wird er erst, wenn es an sieben Tagen Preise gab und dazwischen mindestens drei Cent liegen. Eine Uhrzeit rät Hus nicht: Wann es billig ist, ändert sich mit den Regeln für Tankstellen.
  - Steht der Preis laut Statistik eine Woche lang still, zeigt Hus ihn nicht mehr. Dann steht nicht der Preis, sondern der Sensor.
  - Schweigt nur das Auto, bleibt der Preis kräftig, denn er kommt nicht von dort. Ohne Verbindung wird er mit blass.
  - Es ist die einzige Farbe an der Wand, neben der nicht steht, was sie heißt. Eine Meldung dazu gibt es mit Absicht nicht: In der Mitte steht nur, was zu tun ist.
- **Farben sagen hier mehr als in der App,** weil man sie von weiter weg erkennt als eine Zahl. Rot ist Strom aus dem Netz, Grün Strom ins Netz, Gelb die
  Sonne. In der Kurve deckt das Grün den Berg der Sonne zu, also ist Gelb, was das Haus davon selbst verbraucht. Draußen ist blau, drinnen violett, „Alles
  zu“ hat einen grünen Haken, und der Mond dahinter ist blasser als die Sonne. „Offen“ ist orange, weit genug weg vom Gelb. Bis auf den Preis steht immer daneben, was es heißt.
- **Die Farben sind gedämpft,** auf halbem Weg zu den Strichen über den Tonnen. Ganz kräftig wirkten sie daneben grell. Nur das Grün beim Preis ist genau so gedämpft wie die Striche, denn es steht mit ihnen in
  einer Reihe. Zu lesen bleiben alle (auf Schwarz mindestens 5,5 : 1). Kräftig sind nur noch der rote Balken und „offen“ im Plan, dort ist es bloß ein schmaler Strich.
- **Das Haus:** die Etagen übereinander, ohne Namen. Mauern und Möbel sind hier grau und nicht schieferblau, damit das Licht das Auffälligste bleibt. Was offen steht, ist aufgeschlagen wie im
  Grundriss, orange auch hier erst nach zwei Minuten.
- **Ohne Verbindung** steht das da, und alles, was vom Haus kommt, wird blass, auch das Auto. Es gelten weiter Uhr, Datum und Müll.
- **Er selbst leuchtet im Plan nicht,** auch wenn er dort eingetragen ist: Wer das liest, sieht, dass er an ist.
- **Was fehlt, ist Absicht.** Ob die Alarmanlage scharf ist, wer zu Hause ist, Namen, Kameras, Schlösser, Termine und was im Fernsehen läuft, sieht hier jeder, der davorsteht.

## Bis wann eine Maschine läuft

Meldet die Maschine unter [„Fertig um“](einrichtung.md#maschinen) eine Uhrzeit für den laufenden Durchgang, zeigt Hus sie auf fünf Minuten gerundet.
Das gilt auch, wenn Hus an der Steckdose erkennt, dass die Maschine läuft. Fehlt die Uhrzeit, vergleicht Hus den Stromverbrauch seit dem Start mit früheren Durchgängen.
Die ähnlichsten sagen, wann Schluss ist.

Die [Integration für Home Assistant](einrichtung.md#geraete) stellt diese Zeit auch für Dashboards, Automationen und Assist bereit.

- **Für eine genaue Schätzung müssen sich die Vorbilder einig sein,** und das fünf Minuten lang. Vorher heißt es „läuft“, bei der Spülmaschine ab der zehnten Minute meist „bis ca.“. Bei der Waschmaschine dürfen die fünf ähnlichsten
  zwanzig Minuten auseinander liegen. Beim Trockner hängt alles an der Wäsche, da sind es acht, und das ist meist erst so, wenn er abkühlt. Bei der Spülmaschine müssen drei
  von vieren dasselbe sagen, auf zehn Minuten genau. Ist es noch lange hin, reicht ein Achtel der Restzeit.
- **Eine Spülmaschine entscheidet oft unterwegs,** je nach Schmutz, wie lange sie wäscht und wie oft sie spült. Dann steht das Ende erst fest, wenn sie zum letzten Mal heizt, bei
  einem Programm von zweieinhalb Stunden gut eine Stunde vorher. Davor steht nur dann eine genaue da, wenn es bei den meisten ähnlichen so ausging, sonst eine ungefähre.
- **Bei der Spülmaschine steht vorher eine ungefähre Uhrzeit:** „Spülmaschine bis ca. 16:50“. Es gibt sie ab der zehnten Minute, bis die genaue feststeht. Liegen die ähnlichsten Durchgänge am Anfang noch
  mehr als eine Stunde auseinander, heißt es so lange „läuft“. Meist liegt sie höchstens eine halbe Stunde daneben. Was die Maschine zuletzt brauchte, zählt dafür mehr, denn im Winter dauert dasselbe
  Programm länger als im Sommer. Gerundet wird auf zehn Minuten, und eine neue ersetzt die alte erst, wenn sie mehr als eine Viertelstunde danebenliegt. Ist sie vorbei und die Maschine läuft noch, heißt
  es „läuft“. Eine Spanne steht dort mit Absicht nicht: „16:20–17:20“ läse sich wie ein Termin.
- **Auch ohne „ca.“ ist die Uhrzeit geschätzt.** Eine Stunde vor Schluss stimmt sie meist auf zehn Minuten. Gerundet wird auf fünf, und fünf Minuten vorher heißt es „gleich fertig“.
- **Sie zappelt nicht.** Steht eine genaue Uhrzeit da, bleibt sie, bis die neue mehr als sieben Minuten danebenliegt. Kommen Zweifel auf, geht sie, statt zu raten. Nur bei der Spülmaschine bleibt sie mit
  „ca.“ stehen, bis wieder eine genaue feststeht oder sie vorbei ist. Steht dort das Ende fest, wird sie schon ab vier Minuten berichtigt: Eine Stunde vorher stimmt sie dann meist auf fünf.
- **Fertig ist, wer nicht mehr arbeitet,** auch wenn die Anzeige am Gerät noch leuchtet und ein paar Watt zieht. Die Waschmaschine ist es nach drei stillen Minuten. Der
  Trockner auch, obwohl er die Wäsche danach noch eine halbe Stunde auflockert. Die Spülmaschine trocknet am Ende bis zu anderthalb Stunden fast ohne Strom und pumpt dann einmal
  kurz ab, erst dann ist sie so weit. Öffnet vorher jemand die Tür oder drückt etwas, schlägt der Strom auch kurz aus. Danach zieht sie aber weiter, was sie beim Trocknen zieht, also
  läuft sie noch, und die Uhrzeit bleibt stehen.
- **Hus lernt aus jedem Durchgang.** Ältere zählen nach und nach weniger: Nach einer neuen Maschine oder einem anderen Lieblingsprogramm stimmt es nach ein paar Mal wieder.
- **Keine Maschine ist wie die andere.** Hus liest aus dem Verlauf, wie viel sie im Stehen zieht, ob sie sich am Schluss selbst ausschaltet, ob sie mittendrin einweicht und ob die Steckdose kleine Werte verschweigt. Dafür muss es dreimal
  vorgekommen sein, und stimmt es nicht mehr, verlernt es das wieder. Solange Hus weniger als fünf Durchgänge kennt, wartet die Mitteilung zehn Minuten. Wer in der Zeit schon die nächste Ladung startet, bekommt keine.
- **Was es nicht weiß:** ob jemand vorher aufmacht. Dann bleibt die Uhrzeit stehen, bis sie vorbei ist. Und was in einer Lücke der Messwerte geschah. Dann steht nur „läuft“ da, ebenso, wenn sie länger läuft als alle früheren.

„Was war?“ und der Rückblick sehen in denselben Strom. Eine Uhrzeit gibt es bisher nur an der Wand.

**Ist sie fertig, kommt auf Wunsch eine Mitteilung:** „Spülmaschine ist fertig. Seit 11:35 Uhr.“ Was sich wann meldet, stellt jede Person im Konto für sich ein, und ein Tipp führt auf
die Seite der Maschine, dort steht „Fertig seit 11:35.“ ([architektur.md](architektur.md#mitteilungen-libserverpushts-libserverfertigts-libpushts)).

| Datei | Was |
|---|---|
| `lib/durchgang.ts` | alles, was dabei gerechnet wird |
| `lib/eigenart.ts` | was an einer Maschine anders ist als an der, an der die Regeln gemessen sind |
| `lib/selbst.ts` | Maschinen, die selbst sagen, was sie tun |
| `lib/server/durchgaenge.ts` | woher die Werte kommen ([architektur.md](architektur.md#durchgänge-libdurchgangts-libserverdurchgaengets)) |

## Ohne Verbindung

- **Das Band oben** (`components/Leitungsband.svelte`, Sätze in `lib/leitungssatz.ts`) sagt, was los ist, und dass alles darunter alt sein kann. Es
  unterscheidet, ob Home Assistant nicht antwortet, den Token nicht mehr kennt oder sich nicht lesen lässt. Wo jemand etwas tun kann, steht der Weg
  dorthin gleich dabei.
- **Kinder** lesen in den letzten beiden Fällen nur, dass jemand Erwachsenes nachsehen muss.
- **Der genaue Grund** steht unter „Technik“, daneben „Erneut versuchen“. Dort steht er auch, wenn die Leitung steht und Hus nur nicht mehr lesen kann, was
  sich in Home Assistant ändert: neben „Verbunden“, mit grauem Warnzeichen. Dieselben Sätze stehen mit Rat in [installation.md](installation.md#wenn-etwas-nicht-geht).
- **„Hus läuft hier nicht“** (`app.html`) verdeckt alles, wenn die App nach fünfzehn Sekunden nicht übernommen hat: Der Browser kann ihre Skripte nicht lesen,
  und „Alles zu“ bliebe für immer stehen. Dabei steht, von wann das war. Kann der Browser alles und ging nichts schief, braucht er nur länger. Dann kommt es
  erst nach einer Minute, in der auch jemand hinsah, und geht wieder, sobald die App da ist. Ohne JavaScript steht es sofort da (`noscript`).
  Vor der Anmeldung kommt es nicht, und die Wand lädt sich selbst neu.
- **Skript und Stile dazu sind in der Schreibweise von 2009.** Wer dort etwas ändert, bleibt dabei (`tests/alte_browser.test.ts`): Lesen muss es gerade der
  Browser, der alles andere nicht lesen kann.

## Einstellungen

Am iPhone kommt eine Seite nach der anderen. Ab 768 px steht die Übersicht links und bleibt dort, rechts wechselt
der Inhalt. Nur „Leuchten“ bekommt die ganze Breite.

- **Geräte ändert man in ihrem Raum.** „Bearbeiten“ steht oben rechts im Raum, in einem Ablauf und auf der Seite eines Geräts, dort öffnet es
  gleich sein Blatt. Eine Liste mit allen Geräten gibt es nicht, dafür die Suche. Sie findet auch, was Hus nicht zeigt, den Namen in Home
  Assistant und unter „Innentür“ jede Tür. Zeigt Hus ein Gerät gar nicht, sagt sie das und warum: „‚Sonos Küche‘ gibt es in Home Assistant. Diese Art Gerät zeigt Hus nicht.“
  An der Art liegt es nicht immer. Eine Waschmaschine muss man eintragen, ein Zähler gehört ins Energie-Dashboard, und eine Lampe ist dort vielleicht nur deaktiviert.
- **[Klingel und Kamera](einrichtung.md#klingel-und-kamera)** steht unter den vier Bereichen. Hier ordnen Erwachsene der Klingel einen Taster und auf Wunsch die Haustür zu,
  jeder Kamera einen Personensensor und jeder Paketablage einen Außenkontakt. Die Suche findet die Seite auch unter „Paket“. Wer welche Mitteilungen bekommt, steht im Konto.
- **[Maschinen](einrichtung.md#maschinen)** zeigt alle eingerichteten Maschinen. Hier fügst du eine hinzu, tauschst Sensoren aus oder entfernst die Maschine.
  Im Raum führt „Sensoren zuordnen“ direkt zur Maschine. „Meine Mitteilungen“ öffnet die Auswahl im eigenen Konto.
- **[Bildschirme](einrichtung.md#nur-für-einen-bildschirm-an-der-wand)** steht unter „Maschinen“. Hier verbindest du weitere Geräte, wählst ihre Ansichten, die Sensoren fürs Auto
  und woran Hus erkennt, dass die Tonnen draußen stehen. „Unterwegs“ zeigt erst nach deiner Auswahl Personen an der Wand.
  In der runden Vorschau siehst du, wie sich Ausschnitt und Helligkeit ändern. Unter „Ortsnamen“ gibst du Zonen einen kurzen Namen.
- **Sortieren** steht neben einer Etage oder einer Gerätegruppe, sobald es dort mehr als einen Eintrag gibt. Die Pfeile verschieben jeweils eine Zeile. Erst „Sichern“ übernimmt die Reihenfolge.
- **Symbol** steht im Geräteblatt, wenn es eine Auswahl gibt. „Von selbst“ zeigt daneben den Vorschlag von Hus. Bei Lampen bedeutet der Mond „Nachtlicht“.
- **Bildschirm an der Wand** steht bei den Einladungen unter „Personen“, wenn lokale Konten möglich sind. Eine Anzeige bekommt ein eigenes Konto und behält ihre Rolle.
- **„Das ist“** steht im Blatt jedes Antriebs. Zur Wahl stehen die erkannte Art des Sonnenschutzes, Tor, Fenster und Markise. Darunter steht, woran Hus es sieht und was daraus folgt
  (`antrieb_text()` in `lib/einstellungen.ts`). Vermutet Hus es nur, bestätigt ein Tipp: „Stimmt, das ist ein Tor“.
- **Fragt eine Szene nach Face ID,** weil etwas darin es tut, ist der Schalter dafür an und fest. Darunter steht, was es ist, und führt hin.
- **Kontakte ohne Klasse** stehen unter „Nicht zu sehen“. Was nicht nach Tür oder Fenster klingt, steht ganz unten für sich („Andere Kontakte“).
- **Ein Haken heißt, dass es in Hus zu sehen ist.** Ein Schalter neben „Esstisch“ sähe aus, als ginge damit die Lampe an. Nimmt
  jemand den Haken weg, bleibt die Zeile stehen, bis man das nächste Mal hereinkommt. Was Home Assistant sonst noch kennt, ist eingeklappt.
- **Fehlt auf diesem Gerät ein Passkey,** steht das oben in der Übersicht, aber nur, wo es etwas zu öffnen gibt (`etwas_zu_oeffnen()` in `lib/haus.ts`).
- **Unter „Sonst noch“** stehen Räume, die Hus nicht zeigt: „ausgeblendet“ hat sie jemand, „leer“ sind sie von selbst.
- **Zurück führt an die Stelle, von der man kam,** auch nach einem Umweg. `lib/verlauf.svelte.ts` merkt sich dafür alle Seiten
  im Verlauf, nicht nur die letzte.
- **Eine Person** ist eine Zeile, auch wenn Home Assistant sie kennt und sie ein Konto in Hus hat. Zusammen gehört, wer gleich heißt,
  oder wer sich nur am Vornamen gleicht, wenn ihn sonst niemand hat und kein Nachname widerspricht, auch nicht der in Home Assistant. Im Zweifel sind es zwei Zeilen.
  Dieselbe Regel (`lib/personen.ts`) gibt bei „Wer ist da“ das Bild.
- **Unter „Technik“** steht, was man einmal einrichtet: Home Assistant, woher das Wetter kommt, was Hus schaltet, Anmeldung, Schlüssel, die Einrichtung
  als Datei.
- **„Mit Home Assistant verbinden“** in einem leeren Hus öffnet auf „Technik“ gleich das Blatt dafür (`?verbinden`).
- **Was Hus von selbst findet, lässt sich wählen** (`components/Wahlzeile.svelte`): der Fühler eines Raums, das Wetter. Zuerst steht immer „von selbst“ und in Klammern, was das gerade ist.
- **Kinder** sehen nur ihr Konto. Jede andere Seite schickt sie dorthin (`tests/einstellungen.test.ts`).

| Datei | Was |
|---|---|
| `routes/einstellungen/+layout.server.ts` | alles, was Übersicht und Unterseiten brauchen, einmal geladen |
| `components/EinstellungenListe.svelte` | die Übersicht mit der Suche, als Seite und als linke Spalte |
| `components/Unterseite.svelte` | eine Seite darin, mit dem Weg zurück |
| `components/GeraetZeile.svelte`, `GeraetBlatt.svelte` | ein Gerät in einer Liste, und was sich an ihm einstellen lässt |
| `lib/einstellungen.ts` | Suche, Reihenfolge, Wege zurück |
| `lib/personen.ts` | wer in Home Assistant und in Hus dieselbe Person ist |

## Gesten

| Wo | Geste |
|---|---|
| Grundriss | Tippen öffnet den Raum, auf dem Mähroboter seine Seite. Am iPhone wischt man zur nächsten Etage, sonst wechselt sie die Leiste. Verschieben und vergrößern lässt er sich nicht |
| Grundriss auf der Raumseite | Ein Tipp auf eine Lampe schaltet sie, einer auf eine Kamera zeigt ihr Bild. Hängen sie eng, zählt die nächste, und ihr Name steht kurz da. Ist dort beides nicht, etwa in einem Bad, ist er nur zum Ansehen. Solange das Blatt einer Ecke offen ist, wählt ein Tipp die Lampe dort aus und schaltet nichts |
| Leuchten einstellen | Tippen wählt eine aus, Ziehen verschiebt sie, der Finger kann daneben liegen. Ein zweiter Finger bricht ab. Zurück schließt erst die Karte. Tastatur: Pfeile, mit Umschalttaste in großen Schritten |
| Kamera auf dem ganzen Schirm | Ein Tipp auf ein kleines Bild wechselt. Tastatur: Pfeile links und rechts, Escape schließt |
| Lampe, Ecke | Tippen schaltet, seitlich wischen dimmt, auch von dem Knopf aus, der rechts darin steht. Gezählt wird ab dem Aufsetzpunkt |
| Weißton und Farbe | Das Band springt dorthin, wo der Finger aufsetzt, und folgt ihm. Tastatur: Pfeile |
| Sonnenschutz | Kurz halten, dann ziehen. Beim Vorhang zur Seite, sonst hoch oder herunter. Mit der Maus auch ohne Halten. Wer gleich zieht, scrollt. Tippen wählt ihn für die drei Knöpfe aus |
| Lamellen | Das Band springt dorthin, wo der Finger aufsetzt, und folgt ihm. Hält er nur die rollende Seite an, gilt es nicht. Tastatur: Pfeile, in Schritten von fünf Prozent |
| Stromkurve | Finger oder Maus zeigt den Messwert und wer ihn zog. Tastatur: Pfeile |
| Steuerfläche | Wischen bewegt, Tippen wählt, langes Drücken öffnet das Menü. Tastatur: Pfeile, Eingabe, Leertaste, Escape |
| Seite | Herunterziehen lädt neu, `1` bis `4` wechseln die Bereiche |

Alles geht auch ohne Geste: Lampen und Rollläden sind für VoiceOver Regler, ein Doppeltipp schaltet die Lampe. Die
Steuerfläche hat vier Randtasten, die Stromkurve eine Liste mit einem Satz je Stunde.

**Erst halten, dann ziehen** (`lib/halten.ts`): Über die Rollläden scrollt man auch, und dabei soll sich keiner verstellen. Der Finger
muss deshalb erst 200 ms ruhen. Dann hebt sich der Rollladen ab, das iPhone tickt, und die Seite bleibt stehen, bis er loslässt. Hält
der Finger nur eine rollende Seite an, ist nichts darunter gemeint. Setzt irgendwo ein zweiter auf, gilt nichts mehr. Lampen brauchen
das nicht: Sie hören nur auf Wischen zur Seite.

## Wie es sich anfühlt

Bei „Bewegung reduzieren“ bleiben die Zeichen in der Leiste beim Drücken gleich groß.

Blätter, Zeilen und Seitenwechsel sollen sich verhalten wie in iOS. Dafür gibt es eigene Bausteine, die Begründung steht im
Kopf jeder Datei:

| Baustein | Wofür |
|---|---|
| `lib/zug.ts`, `lib/feder.ts`, `lib/lauf.ts` | ein Finger zieht etwas: ab wann es ein Zug ist, Tempo, Gummiband, Feder auf dem Compositor |
| `lib/dialog.ts`, `lib/blattzug.ts` | wie Blätter kommen, gehen und sich unterwegs greifen lassen |
| `lib/uebergang.ts`, `lib/ebenen.ts` | Schieben zwischen den Ebenen, die Leiste unten bleibt stehen |
| `lib/zurueck.ts`, `lib/verlauf.svelte.ts` | Zurückwischen schließt zuerst das Blatt, „‹ …“ findet die Liste wieder. Führt eine Mitteilung woandershin, gehen vorher alle Blätter zu |
| `lib/haptik.ts`, `lib/eingabe.ts` | der spürbare Tipp, die Eingabetaste |
| `lib/fokus.ts`, `lib/ansage.ts`, `lib/neues.svelte.ts`, `lib/vorlesen.ts` | VoiceOver: wohin der Fokus geht, wenn etwas geht, was angesagt wird, eine Zeile als ein Satz |
| `lib/zugang_ansage.svelte.ts` | VoiceOver: was Hus zu Tor, Schloss und Rollläden ansagt |
| `lib/griff.ts` | wechselt ein Knopf unter dem Finger, was er tut, gilt der Tipp nicht. Und wer doppelt tippt, meint einmal |
| `lib/stelle.ts` | geht „Rückgängig“, hält es seine Stelle noch eine halbe Sekunde fest: Der zweite Tipp schaltet nicht, was darunter liegt. Nur „Stopp“ verdeckt es nie, und auch der Hinweis selbst rückt darüber (`ueber_stopp()` in `lib/griff.ts`) |
| `components/Zugang.svelte` | „wird geprüft …“ an Tür und Tor, bis nach einer Pause das ganze Haus wieder da ist. Kennt Hus nur Licht, steht es nie da (`geprueft` in `lib/live.svelte.ts`) |
| `lib/seitenwechsel.ts` | ohne Netz steht da, was dort zuletzt stand, oder die App bleibt, wo sie ist |
| `lib/behutsam.ts`, `lib/still.ts` | was eine Seite im Hintergrund nachliest, darf sie nie durch einen Fehler ersetzen |
| `lib/doppelklick.ts` | ein Doppelklick gilt dem, was der erste Klick traf, und eine gehaltene Taste drückt einmal |
| `lib/fallen.ts`, `lib/frist.ts` | eine Datei, die ins Fenster fällt, ersetzt die App nicht. Ein Formular wartet höchstens 15 Sekunden auf Antwort |
| `lib/neue_fassung.ts` | nach einem Update lädt der nächste Wechsel ganz neu |

Was man dabei leicht wieder kaputtmacht:

- **Haptik** gibt iOS seit 26.5 nur, wenn der Finger selbst ein Label trifft, zu dem ein `<input switch>` gehört. Aus Code
  ausgelöst bleibt es stumm. Der Schalter muss im Label liegen, sonst tut der Knopf mit VoiceOver nichts. Und das Label muss
  den Tipp überleben: Baut ihn jemand im selben Augenblick neu, ist nichts zu spüren.
- **Der Doppeltipp auf das, was ein Blatt öffnet,** zählt 350 ms ab dem Aufgehen (`lib/dialog.ts`). Ein Tastendruck
  dazwischen hebt ihn auf: Nach Escape gilt der erste Tipp auf die Rückfrage.
- **Namen für Felder** in Blättern setzt `feldnamen` in `Formblatt.svelte` von selbst an das Feld. Einen Namen, den ein Feld
  selbst mitbringt, lässt es stehen.
- **Blätter haben `overflow: clip`,** nicht `hidden`: Sonst rollt Safari den Dialog zum Knopf mit dem Fokus, während das Blatt
  noch draußen ist, und alles kommt zu hoch herein.
- **`invalidate` ohne Netz** ersetzt die ganze Seite durch die Fehlerseite, samt dem, was in einem Blatt getippt war. Deshalb
  immer `neu_laden()` aus `lib/netz.ts` nehmen.
- **Ein laufendes Nachladen verwirft SvelteKit,** sobald das nächste beginnt oder ein Schritt im Verlauf ein Blatt schließt, und
  meldet trotzdem, es sei fertig. Wer ein Blatt zurückwischte, las dahinter weiter, was vor dem Sichern galt. `lib/still.ts` sieht
  deshalb nach, ob neue Daten da sind, wartet sonst auf das nächste oder fragt noch einmal.
  Wechselt gerade jemand die Seite, wartet es, bis er da ist. Kam das Frische nicht, versucht es `neu_laden` im Hintergrund weiter.
- **Nach dem Warten** nichts mehr aus den Daten der Seite lesen: Sie gehören dann vielleicht schon zu einer anderen.
- **Startbilder** im Kopf der Seite ohne `device-height` ([WebKit 326500](https://bugs.webkit.org/show_bug.cgi?id=326500)).

## VoiceOver

Wer nur hört, kann nicht nachsehen. Deshalb zwei Regeln, die `tests/ansage_haus.test.ts` und `tests/fokus.test.ts` festhalten:

- **Zu Tor, Schloss und Rollläden ist nur zu hören, was Home Assistant gemeldet hat** (`live.bestaetigt`). Der Knopf zeigt „Stopp“
  schon mit dem Tipp. „Garagentor schließt gerade.“ kommt erst mit der Meldung, „Garagentor zu.“ erst, wenn es zu ist. Bleibt es stehen,
  heißt es „Garagentor steht offen.“, wortgleich mit dem Hinweis unten, dann ist es nur einmal zu hören. Was andere schalten, unterbricht
  niemanden.
- **Von selbst landet der Fokus nie auf einem Knopf** (`NIE_AUF_KNOEPFE` im Rahmen). Geht, worauf er lag, bekommt ihn die nächste
  Zeile oder die Überschrift. Sonst setzte der nächste Doppeltipp vielleicht ein Tor in Bewegung. Wird aus „Stopp“ wieder
  „Schließen“, geht er vom Knopf auf die Zeile: `use:beiseite={was}` an jedem Knopf, der von selbst wechselt, was er am Haus tut.

Sonst gilt:

- **Ansagen** nur über `ansagen()`. Ein `role="status"`, das erst mit seinem Text erscheint, bleibt in Safari stumm, und derselbe Text
  zweimal auch. Es spricht immer das oberste Blatt: Was dahinter liegt, gibt es für die Vorlesestimme nicht. Ausnahme ist
  `role="alert"` für Fehler.
- **Je Handgriff eine Ansage,** erst der Fokus, dann die Ansage. Was gleich geht oder sich ändert, trägt `aria-busy`, so lange wartet
  `ansagen()`.
- **Knöpfe, die während des Sendens ruhen,** bekommen `aria-disabled`, nicht `disabled`: Sonst verlieren sie den Fokus, und VoiceOver
  beginnt wieder oben. Der zweite Tipp muss dann im Code abgefangen sein.
- **„Wirklich?“ liest der Knopf selbst vor** (`aria-live`). Beim Ausführen heißt er wieder wie zuvor, dann steht es auf `off`.
- **Die Leiste steht im Dokument nach dem Inhalt.** So liest VoiceOver von oben nach unten. Ab 768 px rückt `grid-area` sie nach links.
- **Am Schalter gibt es für Erwachsene zwei Halte.** Erst den Namen als Verweis mit dem, was das Gerät gerade tut, dann den Schalter, der nur noch seinen Namen nennt.
- **Steht ein Knopf neben einer Überschrift,** gehört er nicht hinein: `div.kopf > h2`, daneben der Knopf. Sonst liest VoiceOver ihn
  als Teil des Namens.
- **Beim Aufräumen eines Effekts** zeigt Svelte noch die alten Werte. Was danach gilt, liest man einen Augenblick später.

## Titel

In den Bereichen steht der große Titel auf der Höhe des Profilbilds, auf Unterseiten unter „‹ …“ (`Seite.svelte`). Links oben steht in den Bereichen
deshalb kein Knopf. Passt der Titel nicht neben die Knöpfe, steht er darunter. In den Einstellungen am iPad rückt ihn `Unterseite.svelte` hinauf.

## Wörter

- **„Löschen“**, wenn es danach weg ist (Ablauf, Punkt), **„entfernen“**, wenn es nur aus einer Liste geht: Eine Person lässt sich
  zurückholen, Face ID neu einrichten, eine Leuchte wieder setzen.
- **Immer derselbe Wortlaut:** „Erneut versuchen“, „… gibt es nicht mehr.“, „Link kopiert“ als Hinweis, „Einen Moment …“ und beim Laden
  „Wird geladen …“. Ohne Netz „Keine Verbindung zu Hus.“, und wenn nur die Antwort ausbleibt: „Hus antwortet nicht. Ob es ankam, ist noch unklar.“
- **Womit man aufschließt, heißt wie auf dem Gerät davor:** Face ID, Touch ID, Fingerabdruck, Windows Hello oder Passkey
  ([architektur.md](architektur.md#face-id-libserverpasskeyts)). Jeder Satz muss mit allen fünf stimmen. Das Wort steht deshalb hinter „mit“ oder „kein“ oder
  für sich, als Überschrift oder Knopf, nie mit Artikel, und danach kommt kein „es“: „Geht nur mit Fingerabdruck.“, nicht „Fragt nach Fingerabdruck.“ Passt es so
  nicht, kommt der Satz ohne aus. Darauf achtet `tests/passkey_wort.test.ts`. Zum Lesen zeigt alle: `SAETZE=an npx vitest run tests/passkey_wort.test.ts --reporter=default`.
- **Ohne Datenbank** weiß Hus nicht, wer da ist, und baut keine Seite. Dann kommt `src/error.html`: „Das hat nicht geklappt“, ohne Rahmen, ohne Skript
  und mit eigenen Stilen. Sie lädt sich alle 30 Sekunden neu, denn auf dem Home-Bildschirm fehlt der Knopf dafür.
- **„Fertig“ steht im Kopf eines Blatts rechts**, „Abbrechen“ links. Nur bei „Schlüssel“ bleibt „Fertig“ links, rechts steht dort „Anlegen“.
- **Was zusammengehört, bleibt in einer Zeile:** Zahl und Einheit, Tag und Monat, „Terrassentür 2“, „Face ID“. Der Punkt zwischen zwei Angaben
  steht am Ende einer Zeile, nicht am Anfang der nächsten. Dafür sorgt ein geschütztes Leerzeichen: bei eigenen Texten dort, wo sie entstehen, bei
  Namen, Terminen und Sätzen vom Server beim Anzeigen, in `Zeile`, `Teile`, `Hinweis` und im Titel einer Seite von selbst (`lib/umbruch.ts`). Schnittstelle, Protokoll und Datenbank bekommen ein gewöhnliches,
  dort vergleicht sie vielleicht jemand. Auf den Schildern im Grundriss steht keins, ihr Platz ist ausgemessen.
- **Silben trennt Hus erst bei großer Schrift** (`app.css`), sonst hieße ein Titel „Apple TV Wohnzim-mer“.

## Rückfragen

Was jemandem Zugang gibt, fragt nach Face ID, sonst nach dem Passwort oder führt noch
einmal zum Anbieter („Bist du es?“). Dass es mit einem Passkey schneller geht, steht nur da, wo sich einer einrichten lässt.
Abbrechen ist keine Meldung wert. Lehnt der Server etwas ab, springt ein Schalter zurück.
Eine Antwort gilt nur dem Blatt, aus dem sie kam (`lib/oeffnung.ts`): Ist inzwischen ein anderes offen, bleibt es, und ein Fehler steht unten als Hinweis.
Gibt es darin eine Adresse abzutippen oder viel zu lesen, steht er mindestens zehn Sekunden (`lib/hinweis.svelte.ts`).
Löschen und Trennen wollen einen zweiten Tipp auf denselben Knopf („Wirklich?“).

## Rückgängig

Nach „Alle aus“ steht unten zehn Sekunden „Rückgängig“, fürs ganze Haus, in einem Raum, nach dem Tipp auf seine Lampe
unter „Räume“ und in der Reihe unter den Ecken. Zurück kommt, was vorher an war, so hell wie vorher.

- **Nur Licht**, keine Szenen, Rollläden oder Schalter.
- **Woran seitdem jemand war, bleibt, wie es ist,** auch wenn es inzwischen wieder aus ist: ein Taster, eine Automation, das andere
  iPhone. Eine Lampe, die sich nicht meldet, auch.
- **Zweimal schnell auf „Alle aus“ heißt einmal.** Der Knopf ruht, solange er eben erst „An“ heißt, und auf „Jetzt“ öffnet der zweite Tipp
  nicht die Zeile, die nachrückt (`lib/griff.ts`).
- **Der Hinweis kommt, wenn Home Assistant angenommen hat,** und nicht, wenn nichts an war. Brennt alles wieder, geht er von selbst.
  Hat eine Lampe nicht reagiert, steht das da und „Rückgängig“ daneben.

Welche Lampen das sind, entscheidet der Server ([architektur.md](architektur.md#schalten-libserverschaltents)).

**Nach einer geladenen Einrichtungsdatei** steht es auch da. Vorher zeigt ein Blatt, was sie ändert (`components/DateiBlatt.svelte`): „Ändert sich“ gezählt und mit den ersten
Namen, „Fällt weg“ einzeln und immer ganz, auch wenn es in etwas anderem steckt („Dach (Dachboden)“, „1 Punkt (Garagentor)“), und „Gibt es hier nicht“ mit den ersten acht und dem, was fast genauso
heißt. Geht an einem Gerät alles weg, steht dabei, was davon schützt: die Tür dazu, dass es ein Tor ist, „Nur mit Passkey“. Ändert die Datei nichts, sagt es nur der Hinweis unten.

## Symbole

Framework7 Icons und eigene Zeichnungen in derselben Strichstärke: Fenster, Türen
und Tor in ihren Stellungen, Rollladen, Leuchten, Heizung, Geräte. Sie stehen in
`werkzeuge/symbole.ts` und werden nach `lib/symbole.ts` erzeugt. Das [Bild mit allen Namen](bilder/symbole.svg)
in der Anleitung macht danach `werkzeuge/symbolblatt.ts` neu.

Das App-Symbol zeigt ein Haus in Creme auf Schiefer, in einem Fenster brennt noch
Licht. PNGs: `werkzeuge/symbol-erzeugen.sh`, Startbilder:
`werkzeuge/startbilder-erzeugen.py`.
