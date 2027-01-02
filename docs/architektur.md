# Architektur

## Bausteine

```
Home Assistant ──WebSocket──> lib/server/ha/leitung.ts   eine Verbindung, von selbst wieder da
                                      │
                              lib/server/haus.ts         das Haus im Speicher
                                │           │
              lib/server/ha/modell.ts     lib/server/live.ts ──SSE /live──> lib/live.svelte.ts
              rein: Räume, Geräte,                                          das Haus im Browser
              Zustände in Hus’ Sprache                                             │
                                                                                   │
Home Assistant <── lib/server/schalten.ts <──────────── POST /schalten ────────────┘
                   Positivliste, Rollen, Türsperre, Face ID
                          ▲
Integration, Skripte ─────┘ /api/v1/ mit Schlüssel, Ereignisse über lib/server/ereignisse.ts
```

**Der Zustand gehört Home Assistant.** Hus hält ihn nur im Speicher. In der
Datenbank steht, was Home Assistant nicht weiß: Konten, Passkeys, Geräte für Mitteilungen,
andere Namen, Abläufe, das Protokoll. Ohne sie geht in Hus nichts, denn bei jeder Anfrage sieht es dort
nach, ob die Sitzung noch gilt. Home Assistant läuft daneben weiter.

## Die Leitung

Der Server hält eine WebSocket-Verbindung zu Home Assistant und hört nur auf die
Entities, die er zeigt (`subscribe_entities`). Der Token verlässt ihn nie.
Startet Home Assistant noch, wartet Hus, bis es ganz oben ist: Vorher fehlt die
Hälfte der Entities. Alle 25 Sekunden fragt es nach einem Lebenszeichen. Bleibt das aus,
lässt es die Leitung sofort fallen, ohne auf den Abschied der Gegenseite zu warten: Ein
hängendes Home Assistant legt nicht auf, und Hus sagte sonst weiter „Alles zu“.

Als App spricht Hus über den Unix-Socket des Supervisors mit Home Assistant. Der Socket gehört
root. Deshalb reicht s6 ihn im Container über einen zweiten Socket an die Gruppe `hus` weiter.
WebSocket und HTTP nehmen denselben Weg über `/core`. Nur wenn der Supervisor keinen Socket
bereitstellt, nutzt Hus TCP mit dessen Token.

Was das Haus neu baut, läuft nacheinander (`lib/server/schlange.ts`): einlesen, umbauen nach einer
Änderung in den Einstellungen, neu verbinden. Überholte ein altes Einlesen ein neues, gälte „Nur mit
Face ID“ wieder nicht. Solange jemand in den Einstellungen etwas ändert (`nacheinander` in `anpassen.ts`), liest Hus auch nicht neu ein:
Hieße dort danach etwas anders, stünde die Änderung unter dem alten Namen. Erst wird zugehört, dann gelesen, und das alte Zuhören endet erst, wenn das
neue steht. Gelingt es nicht, versucht Hus es nach drei Sekunden wieder, und dann immer seltener, zuletzt einmal in der Minute: Vielleicht hat
Home Assistant nur zu viel zu tun. Woran es lag, steht solange unter „Technik“ neben „Verbunden“.

**Einen Token, den Home Assistant ablehnt, versucht Hus genau zweimal.** Jede falsche Anmeldung zählt dort, und ist eine Grenze
eingestellt (`login_attempts_threshold`), sperrt es danach den ganzen Rechner aus, samt allem, was sonst noch darauf läuft. Weiter geht es mit einem
neuen Token, nach „Erneut versuchen“ unter „Technik“, dann ein einziges Mal, oder nach einem Neustart von Hus. Auch was nur nachsieht,
„Technik“ beim Öffnen und `GET /api/v1/verbund`, zeigt so einen Token nicht noch einmal her (`nachsehen()` in
`lib/server/ha/zugang.ts`). Merkt es als Erstes, dass er nicht gilt, zählt die Leitung das mit. Im Blatt „Adresse und Token“ geht es nur mit einem
neuen weiter. Antwortet Home Assistant gar nicht, zählt dort auch nichts: Dann bleibt es bei den dreißig Sekunden.

**Antwortet Home Assistant, sagt Hus nicht „antwortet nicht“.** Zu `leitung: 'getrennt'` kommt dann `woran`: `token`, `token_app` (als App
in Home Assistant ist der Token bei jedem Start neu, dort hilft ein Neustart) oder `unlesbar`, wenn eine Frage nicht bekannt ist, etwas
anderes kommt als erwartet oder es Hus gar nicht erst hereinlässt. Was es genau war, steht nur unter „Technik“ und im Log, dort einmal. Lesen lässt
es sich selten von selbst wieder, und jeder Versuch holt alles, deshalb wartet Hus dann nach den ersten fünf Mal fünf Minuten. Die Sätze stehen in
`lib/leitungssatz.ts`. Eine Seite, die noch von vor einem Update offen ist, kennt `woran` nicht und sagt „antwortet nicht“.

**Lässt es Hus nicht herein, sagt das kein WebSocket:** Es kommt nur keiner zustande, wie bei einem Rechner, der aus ist. Dann fragt Hus über HTTP
nach, ohne Token (`abgewiesen()`). 403 heißt, dass Home Assistant den Rechner ausgesperrt hat, 400 auf alles, dass es dem Proxy davor nicht traut.
Ein solcher Versuch holt nichts, deshalb bleibt es bei dreißig Sekunden. Kommen Seiten durch und nur keine WebSockets, heißt es weiter „antwortet nicht“.

**Welche Fassung** Hus braucht, steht in `lib/zugang.ts` (`MINDESTENS`). Geprüft wird sie, wenn jemand den Zugang einträgt, und jedes Mal, ehe Hus
nach dem Verbinden etwas liest: Einen aus der `.env` hat sonst niemand geprüft. Seit 2022.9 nennt Home Assistant im Register zu jeder Entity ihre
Nummer. Ohne sie verlöre ein Tor, das nur Hus als Tor kennt, beim Umbenennen seinen Schutz (`lib/server/umbenannt.ts`). Einzelne Entities
abonnieren (`subscribe_entities`) geht seit 2022.4, Etagen kennt das Register seit 2024.3. Fehlen nur die, liegt das ganze Haus auf einer. Scheitert die
Frage nach ihnen an etwas anderem, liest Hus lieber gar nicht: Sonst stellte es alle Räume um. Das Spielhaus gibt sich auf Wunsch als
ältere Fassung aus (`npm run dev:ha -- --version=2022.3.0`) und kennt dann nicht, was es damals nicht gab.

**Nicht jede Änderung im Register ist eine** (`lib/server/ha/register.ts`). Ein Chromecast kann nur beim Abspielen vorspulen, und Home Assistant
schreibt das jedes Mal ins Register. Läse Hus dann alles neu, kostete jeder Film zweimal das ganze Haus, dort und auf jeder offenen Seite.

- **Ohne Folge** bleibt, was dort nur sagt, was etwas kann, wie es aussieht oder wie es einsortiert ist: `supported_features`, `capabilities`,
  Symbole, Zweitnamen, Kategorien, an Geräten auch die Firmware, an Sensoren, wie viele Stellen sie haben (`options`). Es ist eine Liste von dem, was
  nichts ausmacht. Alles, was sie nicht nennt, zählt, auch `options` überall sonst: Dort steht, welcher Schalter hinter einem Tor steckt.
- **Labels** liest Hus für diese eine Entity nach. Zu sehen ist davon nichts, aber ein Skript, das alles mit dem Label „Türen“ meint, kommt damit an ein
  Schloss mehr, und dann fragt sein [Ablauf](#abläufe-libablaufts-libserverlaufts) nach Face ID.
- **Was etwas kann, sagt auch sein Zustand,** und den hört Hus bei allem, was es zeigt. Hört ein Rollladen auf, unterwegs anhalten zu können, steht das
  gleich da. Ist etwas dadurch etwas anderes (`koennen()` in `modell.ts`), etwa ein Apple TV, der erst verbunden sagt, dass er Apps hat, baut Hus neu, aus
  dem, was es schon weiß. Deshalb hört es auch auf jeden Apple TV, den es noch für einen HomePod hält, auf den zweiten Eintrag eines Fernsehers, auf jedes
  Wetter und auf Sensoren, die wie ein Fenstergriff klingen. Wer etwas Neues daran erkennt, was es kann, trägt es dort ein.
- **Alles andere liest Hus neu ein,** drei Sekunden nach der ersten Änderung. Häuft es sich, werden es bis zu sechzig: Manche Integration legt ihre
  Entities alle paar Sekunden neu an. Sind es sechzig, steht im Log, was sich zuletzt änderte, einmal, bis es zehn Minuten ruhig war. Was ein Mensch
  ändert, Namen, Räume, Klassen, zählt für sich: Es darf in zehn Minuten zwanzigmal gleich sein, wartet nie auf das, was von selbst kommt und geht, und
  hält auch kein neues Gerät auf.

Offene Seiten bekommen über `/live` zuerst das ganze Haus, danach nur Änderungen,
gesammelt über 60 ms, weil eine Szene zwanzig Lampen auf einmal schaltet. Bleibt
der Puls aus, öffnet der Browser die Leitung neu, auch nach dem Aufwachen: iOS
friert die App im Hintergrund ein, ohne die Verbindung zu beenden. Nach drei Sekunden dort schließt
der Browser sie selbst und hält die Uhr an, denn niemand sieht zu. Endet die Sitzung, endet
die Leitung mit. Steht die Seite nur offen und schickt zwei Tage lang nichts, endet sie auch: Beim
Wiederkommen bekommt der Browser Sitzung und Cookie neu, sonst flöge ein Tablet irgendwann heraus.
Die Wand fragt nebenbei jede Minute etwas ab, ihre Leitung reißt deshalb nie.

**Beim Öffnen** wartet der Service Worker acht Sekunden auf die erste Antwort für die Seite. Dann fragt er alle acht Sekunden
`/gesundheit` ohne Zwischenspeicher ab. Nur die Antwort `ok` ohne Umleitung zählt. Fehlt sie nach fünf Sekunden oder kommt ein Fehler,
bricht er die Anfrage für die Seite ab. Kommt die Seite zuerst, endet die Prüfung. Eine eigene Fehlerseite von Hus bleibt erhalten
(`x-sveltekit-page`). Bei einem Netzfehler oder einem Fehler des Proxys von 502 bis 504 erscheint „Keine Verbindung“.
Die Seite prüft nach einer, drei und sechs Sekunden, danach alle 15 Sekunden und beim Wiederkommen. Sie lädt die ursprüngliche
Adresse neu, sobald der Server antwortet. Lädt schon eine andere Seite, wartet Hus auf sie. Das gilt nur für Seiten,
die der Browser über GET von derselben Herkunft abruft.

**Eine stockende Leitung liefert alles nach, nur zu spät.** Jedes Ereignis trägt deshalb als Kennung (`id:`), wann
es beim Server losging. Ist es älter als drei Sekunden, zeigt der Browser es zwar, aber es hebt weder das Band
„Keine Verbindung“ auf, noch gilt danach etwas als geprüft. Wie spät es beim Server ist, sagt die Leitung selbst
(`lib/serveruhr.ts`). Kam auf einer neuen Leitung schon das Erste zu spät, weiß der Browser das nicht und fragt
an ihr vorbei (`/gesundheit`, Kopf `x-hus-zeit`), bis eine Antwort binnen drei Sekunden da ist: nach einer Sekunde wieder, dann in
wachsenden Abständen bis zehn. Kommt auf einer stehenden Leitung etwas zu spät an, holt er sie nach denselben Pausen neu, falls bis dahin
nichts Frisches kam. Das Nächste käme auf einer stillen sonst erst mit dem Puls in zwanzig Sekunden, und so lange stünde „Keine
Verbindung“ da.

**Die Adresse** (`lib/zugang.ts`, `lib/server/ha/zugang.ts`): Ohne „http://“ davor sieht Hus bei einer aus dem Heimnetz nach, wie
Home Assistant dort antwortet, mit http und mit https, unter 8123 und unter 80: Den nehmen seit 2026.8 neue Installationen von Home
Assistant OS. Gefragt wird ohne Token nach `/manifest.json`, denn eine Anfrage ohne Token an `/api/` zählt drüben als falsche Anmeldung. Erst wer sich
dort als Home Assistant ausweist, bekommt den Token, und einen schon gesicherten nur die Adresse, für die er gesichert ist. Draußen ist es
immer https, damit er nie unverschlüsselt durchs Internet geht. Findet Hus nichts, sagt es, woran es liegt: Ein Container kennt weder
`.local` noch das `localhost` des Rechners, auf dem er läuft, und mit 400 antwortet Home Assistant allem, was über einen Proxy kommt, dem es
nicht traut.

## Das Modell (`lib/server/ha/modell.ts`)

Aus Bereichen, Etagen, Geräten, Entities und Zuständen wird der Bauplan. Das
meiste erkennt Hus selbst:

- **Fenstergriffe** mit drei Stellungen (`closed`, `tilted` oder `tilt`, `open`) gehen vor dem
  Kontakt am selben Gerät. So gibt es „gekippt“.
- **Lichtgruppen:** Heißen die Mitglieder wie die Gruppe („Esstisch 1“ bis „3“),
  zeigt Hus die Gruppe, sonst die Mitglieder. Hat nur die Gruppe einen Raum, steht sie für alle darin, auch durch Gruppen
  hindurch: Sonst fehlte beides, und der Satz sagte „alles aus“. Dasselbe gilt für Rollläden, Markisen und Thermostate. Eine
  Gruppe aus ZHA oder deCONZ nennt ihre Lampen nicht. Heißt sie wie ihr Raum und hängen dort zwei Lampen aus derselben Integration,
  fehlt sie, sonst bleibt sie stehen.
- **Fernseher:** Ein Apple TV ist, was sein Modell so nennt, sonst, was Apps starten kann. Ein HomePod kann das nicht. Alle anderen
  sagen es mit der Klasse `tv` und haben keine Fernbedienung (`ohne_fernbedienung`). Hus fasst Einträge zusammen, wenn sie im
  Geräteregister dieselbe `device_id` haben oder unter `identifiers` ein Paar aus Integration und Kennung teilen. Name und Raum
  spielen dafür keine Rolle. Vorrang hat die eigene Auswahl in Hus, sonst der Eintrag, der ein- und ausschalten kann, bei Gleichstand
  die eigene Integration (`fernseher_rang`). Ein Apple TV bleibt eigenständig.
- **Sonnenschutz.** Erst wenn die Prüfung auf Tore, Fenster und Markisen ergeben hat, dass der Antrieb ein `rollladen` ist,
  bestimmt `behang_von` aus der Klasse in Home Assistant die Darstellung. `behang` gilt auch für die Wand und den Rückblick.
  Die Steuerung, die Rechte und die Prüfung der Tür davor richten sich weiter nach der Art `rollladen`.
- **Was jemand in den Einstellungen sucht und Hus nicht zeigt,** steht in `lib/server/ha/ohne_art.ts`: Geräte ohne eine Entity,
  für die es hier eine Art gibt. Was dort zur Diagnose oder zum Einstellen zählt, macht aus einem Lautsprecher keinen Schalter. Liegt es nicht an der Art, steht der Grund
  dabei (`weil`): eine Maschine, die niemand eingetragen hat, eine Entity, die dort deaktiviert ist, ein Zähler, den Hus nur aus dem Energie-Dashboard nimmt, oder
  etwas, das Hus schon liest.
- **Ein Schalter, den Home Assistant als Licht anzeigt** (`switch_as_x`), ist hier eine Lampe. Den Bereich des Schalters übernimmt Home Assistant dabei nicht, Hus schon: An
  einem Relais mit zwei Kanälen steht er oft nur am Schalter, und ohne Raum fehlte die Lampe.
- **Leuchtmittel**, die im Grundriss einzeln hängen, kennt Hus nur dort (`lib/server/leuchten.ts`).
  Es hört auf jedes, denn eine Gruppe meldet nur einen Mittelwert und merkt nicht immer, wenn
  eins hängen bleibt. In Listen, beim Zählen und in der Schnittstelle bleibt es bei der Lampe.
  Beim Sichern gehen nur die geänderten Felder hinaus: Zwei, die gleichzeitig Verschiedenes
  einstellen, nehmen sich nichts weg. Welcher Stand der neuere ist, sagt seine Nummer (`leuchten_stand`), nicht die
  Reihenfolge, in der er ankommt.
- **Leuchtkraft:** Aus Modell und Artikelnummer im Geräteregister wird die Angabe des Herstellers
  (`leuchtmittel.ts`). Steht eine Nummer für verschieden helle Lampen, sagt Hus nichts, und zwei Lampen
  an einem Gerät bekommen auch keine. Gespeichert wird nur, was jemand anders eingestellt hat, und das
  gilt auch nach einem Tausch. Ohne gilt von selbst das neue Leuchtmittel, wenn Hus es kennt.
- **Weißton und Farbe** einer Lampe stehen in Kelvin (`kelvin`) oder als Farbton und Sättigung (`farbe`), nie beides, und was sie kann, in `weiss` und `farbig`. Kann eine nur Farben, mischt Home Assistant den
  Weißton daraus und bekommt ihn als Farbe zurück. In Hus steht er trotzdem in Kelvin (`als_weiss`).
  Kelvin sind auf zehn gerundet: Eine Automation, die das Licht dem Tag angleicht, schickte sonst dauernd etwas an alle offenen Seiten.
- **Gruppen aus Toren oder Fenstern** nennt Home Assistant „zu“, auch wenn sich eins davon
  nicht meldet oder gerade aufgeht. Bei Hus ist eine erst zu, wenn alle zu sind, und sie fährt,
  sobald eins fährt. Es zählt, was die Mitglieder selbst sagen. Was die Gruppe über sich sagt, zählt nur für eins, das
  schweigt: Sie hinkt hinterher oder bleibt an „schließt“ hängen. Meldet sich eins nicht oder fehlt es ganz, sagt Hus, dass sich
  die Gruppe nicht meldet, und nennt es (`Geraet.fehlt`): Vielleicht stand es eben noch offen. Wer eins abbaut, nimmt es aus der
  Gruppe. Fällt die Gruppe selbst aus, merkt sich Hus ihre Mitglieder, denn Home Assistant nennt sie solange nicht mehr.
- **Eine Torgruppe macht ihre Antriebe zu Toren.** Oft hat in Home Assistant nur die Gruppe die Klasse `garage`, und für sich sähe jeder
  Antrieb darin aus wie ein Rollladen. Zu sehen ist dann nur die Gruppe, denn erst sie sagt, was es ist. Blendet sie jemand aus, stehen
  sie selbst als Tore da. Steckt dagegen in einer Gruppe aus Rollläden auch ein Tor, bleiben die Rollläden darin welche.
- **Die Tür an Schloss und Rollladen** (`Geraet.kontakt`): Dazu zählt, was in der Einrichtung steht, bei einer Gruppe jedes
  Mitglied und jede Gruppe dazwischen, und der zweite Kontakt am selben Gerät, wenn ein Griff sich doppelt meldet, mit drei Stellungen und als Kontakt.
  Sagt einer „offen“, ist sie offen. Nur neben „gekippt“ am selben Griff heißt das „an“ des einfachen Kontakts auch
  „gekippt“, mehr als „nicht zu“ kennt er nicht. Meldet sich einer nicht, steht sein Name in `fehlt`, und niemand weiß,
  ob sie zu ist. Der Server rechnet das aus, Seite, Ablauf und Schalten lesen es nur (`lib/riegel.ts`, `lib/vorab.ts`). Dieselbe
  Rechnung gilt für die Zeile der Tür und jeden Satz: Widersprechen sich zwei Kontakte, ist sie nirgends zu. Nur wenn der eine am
  Griff schweigt, genügt für die Tür selbst der andere.
- **Alter der Meldung** (`lib/server/ha/meldepause.ts`). Hus liest `last_seen` am Kontakt oder an einem eindeutigen Sensor desselben Geräts.
  Sonst zählt `last_reported` aus `get_states`. Das Abo meldet nur Änderungen. Sie können einen Stand bestätigen, ihr Ausbleiben beweist nichts.
  Bei Berichten ab einem Tag prüft Hus stündlich mit `get_states` nach und übernimmt nur die Meldezeiten passender Zustände aus derselben Verbindung.
  Fehlen beide Zeiten, löst ein altes `last_changed` allein keine Warnung aus. Ein Griff kann sich auf zwei Wegen melden. In einer Gruppe zählt jeder Flügel für sich.
  Ab der Frist (`angaben.meldetage`, normalerweise drei Tage) trägt `ueberfaellig` die letzte Meldezeit. Ein altes „zu“ gilt als unbekannt.
  Ein altes „offen“ sperrt die Fahrt nach unten weiter.
- **Was niemand gemeldet hat, ist nicht zu.** Hus hört nur auf einen Teil von Home Assistant (`zuhoeren()`). Von allem anderen kennt es den
  Stand vom letzten Einlesen, und der ist womöglich von heute Morgen. An Türen und in Gruppen zählt er deshalb nicht: Kommt ein Kontakt
  neu in die Gruppe an der Tür, gilt er vom selben Augenblick an, und hört Hus noch nicht auf ihn, meldet er sich so lange nicht.
- **Temperatur und Feuchte eines Raums** kommen von dem Sensor, den jemand in Hus gewählt hat, sonst von dem, der in Home Assistant am Bereich steht, sonst von dem mit der
  kürzesten Kennung im Raum. Was Kühlschrank, Gefrierfach, Ofen, Wasser oder ein Gerät von innen misst (`NICHT_DER_RAUM`), rät Hus nie,
  und drinnen auch keinen Außenfühler. Wählen lässt es sich trotzdem.
- **Heizung oder Klima:** Kann ein Gerät kühlen (`hvac_modes`), ist es eine Klimaanlage. Sie sagt, was sie tut (`hvac_action`: heizt, kühlt, entfeuchtet, lüftet, taut ab), und wenn sie gerade nichts tut oder es nicht
  sagt, worauf sie steht. Ein Heizkörper sagt nur, dass er heizt. Nennt Home Assistant statt eines Ziels zwei (`heat_cool`), sind es Grenzen (`spanne`), und beide gehen zusammen hinaus.
  Alle Grade sind die von Home Assistant, Hus rechnet nichts um. In Fahrenheit zählen ganze.
- **Lamellen** an Jalousie und Raffstore (`ha/lamellen.ts`): Meldet ein Antrieb, wie sie stehen, oder kann er sie drehen, steht das neben seiner Stellung (`neigung`, 100 offen, 0 zu), und `neigbar` sagt, ob auf
  jedes Prozent oder nur ganz auf und ganz zu. Meist sind es die Zahlen von Home Assistant. Lamellen, die über die Mitte hinaus drehen, sind dort aber etwa bei 50 offen und an beiden Enden zu (SwitchBot, Lutron, Velux).
  Home Assistant nennt dazu, wo offen ist (`open_tilt_position`), und Hus rechnet um, beim Lesen und beim Schicken. Eine ältere Fassung sagt es nicht: Dann steht an so einer „50 %“, wo sie offen ist.
- **Eine Gruppe** mittelt in Home Assistant nur, wie weit die Lamellen stehen, und sagt nicht, wo sie offen sind. Sind sich ihre Antriebe darin einig, nimmt Hus es von ihnen
  (`antrieb_zustand()`), sonst gilt 100. Im Verlauf hebt Home Assistant auch das nicht auf, deshalb gibt der Rückblick es dazu (`immer`).
- **Mancher Antrieb meldet eine Fahrt, wenn sich nur die Lamellen drehen,** etwa von Shelly. Dass er danach steht, ist kein „Stopp“ (`stellt_lamellen()` in `fahrten.ts`), sonst gälte ein Tipp nicht,
  der dabei noch unterwegs war.
- **Dreht ein Antrieb nichts als Lamellen** (`nur_lamellen`), hängt für Hus der Behang immer unten, und „Auf“, „Zu“ und „Stopp“ gehen an die Aktionen für die Lamellen: Die gewöhnlichen lehnt Home
  Assistant dort ab. Auch ein Terrassendach aus Lamellen gehört dazu, das dort Markise heißt.
- **Namen** verlieren den Raum: „Bad Decke“ heißt im Bad „Decke“.
- **Diagnose, Konfiguration und Ausgeblendetes** bleibt weg. Öffnungen ohne Raum
  werden trotzdem gezeigt: Lieber eine zu viel, als dass „Alles zu“ nicht stimmt. Was an einem Auto, einer Wallbox, einer Tierklappe
  oder einer Waschmaschine hängt, gehört nicht zum Haus und kommt nur auf Wunsch (`nicht_am_haus()`, nach der Integration).
- **Hinter einem Schalter** kann eine Maschine stecken (`Begleiter`): Dann hört Hus auch darauf, ob sie arbeitet, was
  sie zieht, ob sie sich abgeschaltet hat und welches Programm sie durchläuft. „Seit“ meint in dem Fall die Maschine, nicht den Schalter. Hängt an
  `nur_wenn`, ob er zu sehen ist, baut Hus das Haus neu, sobald sich das ändert. An die Wand geht kein Schalter hinaus, sondern
  nur die Maschine dahinter (`als_maschine` in `lib/server/fuer_die_wand.ts`).
- Schalter, Skripte und Kalender kommen nur auf Wunsch, Kameras auch. Ebenso Szenen, die nicht im
  Register stehen: Die legt meist eine Automation an, um sich das Licht von vorher zu merken.

Abweichungen stehen in `raum` und `geraet`, nur was anders ist.

**Wird etwas in Home Assistant umbenannt, zieht alles mit um** (`lib/server/umbenannt.ts`). Gespeichert ist es unter der Kennung, und
die lässt sich dort ändern, die Nummer im Register (`id`) nicht. Hus merkt sie sich in `kennung` zu allem, was es irgendwo nennt, und
zu jedem Antrieb. Heißt beim Einlesen etwas unter derselben Nummer anders, ersetzt es die alte Kennung überall, auch wenn es beim
Umbenennen nicht lief: in jedem Feld und jedem Schlüssel von `geraet`, `raum`, `ablauf`, `fertig_meldung` und `einstellung`. Ein neues
Feld mit einer Entity zieht damit von selbst um, eine neue Tabelle gehört dort dazu. Im Protokoll bleibt stehen, was damals war.

**Lässt sich nichts zuordnen, gilt das Vorsichtige,** bis jemand etwas anderes einstellt, und im Log steht, warum:

- **Neu an der Stelle von etwas, das nur mit Face ID ging.** Hat eine Integration ihre Entities neu angelegt oder jemand das Gerät
  getauscht, gibt es die alte Nummer nicht mehr. Dann erbt, was neu ist unter demselben Namen, oder neu am selben Gerät aus derselben
  Integration: Ein Antrieb wird zum Tor (`art: tor`), ein Schalter geht nur mit Face ID. Was daneben schon da war, bleibt, was es ist.
- **Home Assistant sagt nicht mehr, dass ein Antrieb ein Tor ist.** Seine Klasse fehlt, oder die Gruppe, die es als Einzige wusste, ist
  gelöscht oder nennt ihn nicht mehr, etwa weil sie noch seinen alten Namen führt. Es bleibt eins (`art: tor`). Nennt Home Assistant statt
  `garage` eine andere Klasse, gilt die. Woran es das sagte, steht in `kennung.wegen`. Was in Hus eingetragen oder nur vermutet ist, steht
  dort nicht: Ändert das jemand, gilt es auch.
- **Eine Tür, ein Fenster, ein Schloss oder Tor ist ein anderes als vorher und heißt nur so.** Dass das davor ausgeblendet, eine Innentür
  oder in einem verborgenen Raum war, gilt dafür nicht. Sonst hieße es „Alles zu“, während der neue Kontakt an der Haustür „offen“ meldet.

Lässt sich das nicht speichern, gilt es trotzdem, und Hus versucht es jede Minute wieder.

### Was Home Assistant nicht sagt (`lib/server/ha/erkennen.ts`)

Einem Antrieb fehlt dort oft die Klasse, an einem Shelly heißt auch das Garagentor `shutter`, und was die Szene einer anderen Integration
tut, steht nirgends. Dann rät Hus, und zwar **auf die vorsichtige Seite**: Ein Rollladen, der nach Face ID fragt, ist lästig. Ein
Garagentor, das ein Kind mit einem Tipp öffnet und das in „Alles zu“ fehlt, ist es nicht. Woran Hus es sieht, steht im Blatt des Geräts,
und dort lässt es sich ändern oder bestätigen. Mehr Schutz geht ohne Nachfrage, weniger nur mit „Bist du es?“.

| Was | Dafür hält es Hus |
|---|---|
| `cover` mit Klasse `garage`, `gate` oder `door` | immer etwas, das nur mit Face ID aufgeht, egal was in Hus eingestellt ist. Stimmt es nicht, ist es in Home Assistant falsch |
| `cover` mit einem klaren Namen („Hoftor“, „Kipptor“, „Schranke“, „Pforte“, „Garage Door“, „Portail“, „Garageport“), auch nur in Hus oder in der Kennung, ohne den Bereich davor | ein Tor, **auch gegen die Klasse**. „Anzeigen als: Rollladen“ in Home Assistant hilft dagegen nicht: Ob es jemand so gewählt hat oder die Integration jeden so nennt, steht nicht in der Liste, die Hus liest. Es hilft „Das ist“ in Hus |
| `cover` ohne Klasse, oder mit einer, die ihre Integration jedem Antrieb gibt (`IMMER_ROLLLADEN`, etwa Shelly) | ein Tor auch dann, wenn es „Garage“, „Hofeinfahrt“ oder wie ein Eingang heißt („Haustür“, „Kellertür“) oder in einer Garage hängt, außer dort steht Rollladen dabei. „Terrassentür“ ist nur ohne Klasse eins: Am Relais heißt so eher der Rollladen davor |
| `cover`, zu dem auch das nichts sagt („Kanal 2“) | ein Rollladen, aber einer, nach dem Hus fragt (`antrieb_klar()` in `lib/einstellungen.ts`) |
| Eine Gruppe aus Antrieben | ein Tor nur bei einem klaren Namen. „Garage“ allein genügt nicht, sonst wären die Rollläden darin auf einmal Tore |
| `cover` mit Klasse `window` | ein Fenster mit Antrieb, außer bei `zwave_js` und `somfy_mylink`: Die nennen auch Rollläden so, da zählt der Name |
| `cover` mit Klasse `awning`, oder es heißt Markise | eine Markise |
| Schalter und Helfer, die nach Türöffner klingen („Summer“, „Kellertür öffnen“, „Torrelais“, „Door Opener“) oder bloß „Haustür“ heißen | „Nur mit Face ID“, auch wenn sie nur in einer Szene stecken. Es genügt einer ihrer Namen: Hängt am selben Relais das Treppenlicht, steht das oft in der Kennung. „Stern Haustür“ und „Pumpe Gartentor“ sind keine |
| Szene ohne `entity_id` | „Nur mit Face ID“, und sie steht nicht von selbst da. Ausgenommen sind Integrationen, die nur Licht kennen, etwa Hue |
| Tür, die nach Kühlschrank, Waschmaschine, Schrank oder Briefkasten klingt, im Namen oder am Modell | die Tür eines Geräts (`Kandidat.am_geraet`). Sie zählt nicht und steht nicht von selbst da. Ein Fenster und alles, was „Haustür“ oder „Kellertür“ heißt, zählt trotzdem |
| Dieselbe bei SmartThings, Tuya, Matter und Xiaomi, die beides kennen | dasselbe auch, wenn am selben Gerät ein Programm oder eine Restzeit hängt. Bei MQTT müssen es zwei sein, die keine andere Maschine nennen: Dort meldet sich auch mancher selbst gebaute Kasten |
| Dieselbe, wenn jemand den Kontakt umbenannt hat, in Hus oder in Home Assistant | was der neue Name sagt, nicht der des Geräts: Vielleicht hängt der Sensor längst am Balkon. „Tür“ allein sagt nichts |
| `binary_sensor` mit Klasse `moisture`, der nach Regen, Wassertank, Blumenerde oder Luftfeuchte klingt | kein Melder, außer er heißt auch „Wassermelder“ oder „Leck“. Bei Rauch, Gas und Kohlenmonoxid zählt der Name nie |
| Die zweite Entity eines vernetzten Rauchmelders bei Matter (`interconnected_smoke_alarm`) | ein Melder ohne Raum: Sie sagt nur weiter, dass ein anderer anschlägt |
| `vacuum` aus `litterrobot` | nichts, das ist ein Katzenklo |
| Kontakt ohne Klasse, Griff ohne `options` | nichts. Er steht zur Wahl (`Kandidat.ohne_klasse`), denn dahinter kann alles stecken, und mancher Haushalt hat davon Hunderte |

- **Namen und Kennungen von Toren und Türöffnern** prüft Hus einzeln. Neben Deutsch und Englisch kennt es Begriffe auf
  Dänisch, Norwegisch, Schwedisch, Niederländisch, Französisch, Italienisch, Spanisch, Portugiesisch und Polnisch.
  „Garageport“ und `garage_port` meinen ein Tor. „Garageportlys“ meint die Beleuchtung. „Port“ allein genügt nicht.
- **Einmal erkannt, bleibt es dabei** (`lib/server/erkannt.ts`). Was Hus am Namen oder am Raum als Tor, Fenster, Markise oder Türöffner
  erkannt hat, merkt es sich in der Einstellung `erkannt`. Heißt es in Home Assistant danach nur noch „Links“ oder hängt es in einem anderen
  Bereich, nähme das sonst den Schutz still mit weg. Fenster und Markisen merkt es sich auch, wenn Home Assistant selbst sie so nennt: Steht
  dort auf einmal keine Klasse mehr, bleiben sie es, wie oben die Tore. Es endet, wenn hier jemand etwas anderes sagt, oder wenn Home
  Assistant dem Antrieb eine andere Klasse gibt und die dort etwas sagt. In der Einrichtungsdatei steht es nicht: Ein neues Hus erkennt es
  selbst.
- **Ein Fenster mit Antrieb ist ein Tor in der Form eines Fensters** (`art: tor`, `form: fenster`). Damit gilt jede Regel für Tore von
  selbst: Face ID, Protokoll, „Alles zu“, nie zusammen mit den Rollläden. Nur Symbol, Wort und Platz sind die eines Fensters (`ist_tor()`),
  und wie jedes andere darf es offen stehen, solange jemand da ist (`nur_weg`).
- **Eine Markise** fährt nie mit den Rollläden, denn „auf“ heißt bei ihr ausgefahren, auch bei Sturm. Kinder fahren sie nicht. Eine Tür davor
  hat sie nicht: Sie fährt auch ein, wenn die offen steht.
- **Eine Tür mit Antrieb** (Klasse `door`) bekommt die Form einer Tür und bleibt sonst ein Tor.
- **Hängt an einem Schloss genau ein Türkontakt** (am selben Gerät, wie bei Nuki), ist es seine Tür (`tuer`). `angaben.tuer: false` heißt:
  Es soll keine haben. Einen aus demselben Raum nimmt Hus nicht von selbst. Die Tür heißt wie ihr Schloss, ohne das Wort dafür
  (`tuername()` in `lib/riegel.ts`): „Haustürschloss offen“ klänge, als wäre nicht abgeschlossen.
- **Steckt in einer Szene oder Gruppe etwas, das nur mit Face ID geht,** fragt sie auch, und in ihrem Blatt steht, was es ist (`darin`). Das ist
  oft ein Schalter, den Hus gar nicht zeigt.
- **Zeigt Home Assistant einen Schalter als etwas anderes an** („Anzeigen als“, `switch_as_x`), zählt das mehr als sein Name: Als Licht ist er
  kein Türöffner, auch wenn er „Garagentoröffner“ heißt, als Schloss oder Tor immer einer. Szenen nennen oft weiter den Schalter dahinter.
  Hat jemand am Schalter selbst „Nur mit Face ID“ eingeschaltet, gilt das auch für das, was für ihn steht: Ein Licht wird hier dann zum Schalter,
  ein Antrieb zum Tor (`geschuetzt_dahinter` in `modell.ts`). Sonst schaltete ein Kind über die Lampe, was ihm am Schalter verwehrt ist.
- **Taster zeigt Hus nicht** (`button`, `input_button`), aber ein Skript drückt sie vielleicht: „Tür öffnen“ an der Sprechanlage etwa. Für sie
  gelten dieselben Namen wie für Schalter, und kommt ein Skript daran, fragt es nach Face ID.
- **Nachfragen** (`lib/server/nachfragen.ts`) sagt, was davon einmal jemand durchgehen sollte: Kontakte, die nach Tür oder Fenster klingen,
  Antriebe, bei denen Hus es nur am Namen sieht oder einen Rollladen bloß annimmt, Türen, die wohl ins Nebenzimmer führen, und welcher Kontakt
  zu einem Schloss passt. Bei sichtbaren Rollläden mit Behang und möglichen Kontakten fragt Hus nach der Tür davor, bis die
  Zuordnungen feststehen oder jemand „So stimmt es“ wählt. Die ausdrückliche Antwort „keine Tür“ speichert Hus als `angaben.tuer: false`.

### Was nur angenommen ist

Ein Funkmotor meldet sich nicht zurück. Home Assistant nennt dann den Stand, den es zuletzt schickte (`assumed_state`), oder `unknown`.

- **Angenommen ist nie „zu“** (`Geraet.vermutet`): Vielleicht war jemand am Handsender. `stand` ist dann `null`, am Schloss `zu`, „Alles
  zu“ heißt es nicht, und im Satz steht „Hoftor unbekannt“. „Offen“ gilt vorsichtshalber.
- **Am einzelnen Tor** kann ein Öffnungskontakt den Stand melden (`angaben.torkontakt`). Ein bestätigtes „zu“ ersetzt eine Vermutung des Antriebs.
  Eine Fahrt oder ein gemeldetes „offen“ hat Vorrang. Ein ausgefallener, überfälliger oder nur geschätzter Kontakt bestätigt kein „zu“.
  Der Kontakt ersetzt keine Rückmeldung des Motors für die Bedienung (`impuls`). Vor dem Senden prüft Hus jedes Tor erneut.
  Der Tagesrückblick fügt die Meldungen von Antrieb und Kontakt in zeitlicher Reihenfolge zusammen. „Was war“ zeigt die Befehle an den Funkantrieb.
  `angaben.behang` ändert nur die Darstellung eines Sonnenschutzes. Die Tür davor (`angaben.tuer`) wird nie von selbst zum Torkontakt.
- **Ohne Rückmeldung stehen beide Richtungen zur Wahl.** An Tor und Schloss fragt auch das Schließen nach Face ID, und Programme dürfen es nicht: Kennt der
  Antrieb nur einen Impuls, öffnet „Schließen“ ein geschlossenes Tor.
- **Ein Rollladen mit `unknown` ist nicht weg,** nur sein Stand ist unbekannt. Er fährt und hält an wie jeder andere. Vor einer offenen Tür
  gilt er als oben, also fährt er nicht herunter.
- **Was der Antrieb nicht kann** (`supported_features`), gibt es nicht: ohne `STOP` keinen Knopf „Stopp“ (`ohne_stopp`), ohne `SET_POSITION`
  keine Prozente (`ohne_stellung`). Bei „50 %“ für den Raum bleibt er stehen, und Hus sagt es. Nennt Home Assistant nichts, gilt er als
  vollständig.
- **In einer Gruppe** zählt `unknown` als Schweigen, solange es von einem anderen darin jemand weiß: „Zu“ schließt dann den offenen Flügel
  und lässt den stummen in Ruhe, auch für Programme.
- **An einer Gruppe aus Schlössern** sagt Home Assistant nicht, dass es einen ihrer Riegel nur annimmt, an Antrieben und Lampen schon. Hus
  sieht deshalb selbst nach (`nimmt_an()`), sonst hieße sie „abgeschlossen“.
- **`unknown` ist oft nur kurz.** Nach einem Neustart sagt es auch ein Tor, das sich sonst zurückmeldet. „Seit gestern zu“, „Alles erledigt“
  und ein „Stopp“ mitten in der Fahrt überstehen das deshalb wie einen Aussetzer (`sagt_nichts()` in `lib/haus.ts`). Kommt es gleich nach
  `opening` oder `closing`, fährt der Antrieb für Hus weiter, bis er wieder etwas sagt, höchstens 75 Sekunden: „Stopp“ geht hinaus, und das
  Protokoll wartet, wie es ausgeht. Nur bei einem, der schon vor der Fahrt `unknown` hieß, ist sie damit zu Ende: So endet an manchem Relais
  ohne Kalibrierung jede (`server/fahrten.ts`).
- **Nach dem Tipp** sieht so ein Tor zwanzig Sekunden lang unterwegs aus. Danach stehen „Öffnen“ und „Schließen“ wieder da und „Stopp“ daneben,
  solange es noch fahren könnte, also so lange, wie auch der Server die Fahrt für möglich hält.
- **„Hat nicht reagiert“ heißt es nie,** und im Protokoll bleibt „Schließen angefordert, nicht bestätigt“. In „Was war“ steht „sollte
  zugehen“: Der Verlauf kennt nur, was Home Assistant annahm.

### Wann „Alles zu“ dasteht

`nach_aussen()` in `lib/haus.ts` nennt, was dafür zählt: Tore, Fenster mit Antrieb, Türen und Fenster ohne die Innentüren, und die Tür an
einem Schloss, auch wenn ihr Kontakt ausgeblendet ist. Die Wand bekommt keine Schlösser, sondern nur diese Tür (`mit_tuer` in
`lib/server/fuer_die_wand.ts`). Kennt Hus nichts davon, heißt es nur „Alles aus“, unter „Türen“ steht nur etwas über
die Schlösser, die Wand schweigt und `alles_zu` ist `null`. Meldet sich von allen keine (`taub()` in `lib/jetzt.ts`), heißt es auch nicht „sonst
alles zu“, sondern „Von keiner Tür und keinem Fenster kommt gerade eine Meldung.“ So sieht es aus, wenn in Home Assistant die Integration nicht lädt,
an der alle Kontakte hängen. Hat ein Schloss gerade die Falle gezogen und keinen Kontakt, gilt seine Tür so lange als
offen. Grün ist „abgeschlossen“ nur mit einem Kontakt, der „zu“ sagt: Ohne einen weiß Hus vom Riegel, aber nicht von der Tür.

**Seit wann:** Home Assistant stellt die Uhr jedes Zustands bei einem Neustart
zurück. Hus merkt sich die Zeiten darüber hinweg und liest sie nach dem eigenen
Start im Verlauf nach. Weiß es niemand, steht kein „seit“ da.

## Schalten (`lib/server/schalten.ts`)

`planen()` (`lib/server/plan.ts`) macht aus einem Wunsch (`{ id, was, wert?, text? }`) Aktionen für Home
Assistant. Es gehen nur Geräte, die Hus zeigt, und nur die Handgriffe ihrer Art.
Eine Aktion aus der Anfrage reicht Hus nie durch.

**Mehrere Lampen auf einmal** (`ecke:<raum>/<name>`, `regler:<raum>/<name>`) nennt der Auftrag selbst: in `ziele`, oder in `werte`, wie hell jede wird (`true`: nur an). In der Einrichtung
sieht der Server dafür nicht nach, es gilt, was beim Tippen dastand. Geprüft wird jede einzeln. Was keine Lampe ist oder was Hus nicht zeigt, fällt heraus. Je Wert geht ein Aufruf
hinaus. Das Verhältnis rechnet die Seite (`lib/raumlicht.ts`), denn nur sie weiß, wie es beim Aufsetzen des Fingers war. Programme können das nicht.

Hinaus geht alles durch `ausfuehren()`. Dort sieht Hus unmittelbar vor dem Ruf noch einmal nach
(`letzter_blick()`), ob Einlass dabei ist, welches Tor noch offen steht, ob die Tür am Schloss zu ist und
ob der Auftrag noch gilt: Bei allem, was öffnet, stehen zwischen Planen und Schicken Face ID und der Eintrag ins Protokoll,
und in der Zeit kann das Tor schon aufgehen oder jemand anhalten. Dafür liest es die
Meldungen selbst, mit der Gruppenliste von jetzt, und nichts, was vorher jemand ausgerechnet hat.

**Ein verspäteter Auftrag bewegt nichts mehr** (`lib/reihenfolge.ts`). Hält das Netz „Schließen“ auf
und „Stopp“ kommt vorher an, führe das Tor sonst Sekunden später doch noch los. Jeder Tipp trägt
deshalb einen Zettel im Kopf der Anfrage (`x-hus-auftrag`): welche offene Seite ihn gab, der
wievielte es dort ist und bis wann er gilt. Das sind fünf Sekunden ab dem Loslassen des Fingers, bei Tasten
für den Fernseher zehn. Hielt iOS die App mitten im Tipp an, ist er danach entsprechend älter, und was vor
dem Schlafen getippt wurde, gilt nach dem Aufwachen nicht mehr. Der Server führt ihn nicht aus und antwortet mit 409, wenn

- seine Zeit um ist oder er von vor dem Start des Servers stammt,
- er etwas bewegt und seine Zeit fehlt oder weiter reicht, als je ein Tipp gilt: Dann weiß niemand, wie alt er ist,
- dieselbe Seite für dasselbe Gerät schon etwas Jüngeres geschickt hat. Ein Auftrag für den ganzen Raum
  lässt nur dieses eine Gerät aus. „Alle zu“ zählt dabei nur für die Rollläden, die mitfahren, „Stopp“ für jeden im Raum,
- jemand das Gerät inzwischen angehalten hat, egal von wo, oder es unterwegs stehen blieb. **Jeder gemeldete Halt unterwegs ist eine
  Grenze:** Was davor getippt wurde, gilt nicht mehr, ob ihn ein „Stopp“, der Taster in der Garage, ein Schalter an der Wand oder eine
  Automation auslöste. Kehrt es um, ohne dass Hus es wollte, zählt das auch. Nennt ein Tor seine Stellung nicht, ist nach dem Auffahren
  nicht zu sehen, ob es oben ist oder jemand es anhielt, also gilt es genauso. Kein Halt ist es, wenn einer unten oder oben ankommt oder
  dort, wohin Hus ihn schickte. Steht einer bis zu drei Sekunden nach einem „Stopp“, gehört der Halt dem, der es tippte: Was der danach
  will, etwa gleich „Zu“, meinte er auch so und gilt, für alle anderen ist es eine Grenze wie jede. Eine Szene sperrt ein Halt an etwas, das sie laut Home Assistant bewegt, einen Ablauf jeder: Was ein
  Skript tut, weiß Hus nicht. Kommt ein „Stopp“ doppelt an, zählt es einmal, und jede Seite hat ihr eigenes,
- derselbe schon hinausging. Manchmal schickt ein Browser etwas auf einer neuen Leitung noch einmal. Dann steht `doppelt` dabei, und die
  Seite weiß: Es fährt, nur die Antwort kam auf die andere Anfrage.

„Stopp“ selbst wird nie zu alt und braucht keine Zeit. Gilt dafür schon etwas Neueres, sagt Hus, dass es nicht angehalten
hat. Tippen zwei Personen verschiedene Dinge, gilt beides, wie es ankommt. Fragt Hus nach Face ID, zählen die fünf
Sekunden ab der Zustimmung. Programme haben keinen Zettel, was sie schicken, gilt vom Ankommen an, und wer es war, sagt der Name ihres
Schlüssels. Fehlt er an einem
Auftrag aus der Oberfläche, ist die Seite von vor einem Update: Dann geht nur „Stopp“, und Hus bittet, neu zu laden.
Beginnt er nicht mit `2`, schätzte die Seite die Uhrzeit noch nach der des Geräts, und was etwas bewegt, geht auch nicht.

**Was ein Antrieb gerade tut**, hält `lib/server/fahrten.ts` je Antrieb fest, und zwar zweierlei nebeneinander: was er zuletzt meldete,
und wohin Hus ihn schickte, solange er sich dazu noch nicht gemeldet hat. Keins ändert das andere. Sagt er, dass er fährt, fährt er, bis
er etwas anderes sagt, auch wenn er inzwischen ein neues Ziel oder einen neuen Namen bekam oder sich einen Augenblick nicht meldete. Sagt er
noch einmal dasselbe, etwa weil Home Assistant nach dem Verbinden alles noch einmal schickt, ist nichts geschehen.

- „Stopp“ geht hinaus, wenn er nach dem einen oder dem anderen fahren könnte, an jeden Antrieb einzeln und an alle zugleich. Scheitert es bei
  einem, halten die anderen, und Hus nennt ihn.
- Nur dasselbe „Stopp“ geht nicht gleich noch einmal hinaus: nicht vor einer Sekunde, und solange Home Assistant auf das erste nicht
  antwortet, nicht vor zwei. Gezählt wird, seit es hinausging, eine späte Antwort verlängert nichts. Für die nächste Fahrt gilt sofort ein neues.
- Steht er schon, wo er hin soll, fährt er nicht los. Rührt sich einer nach dem Losschicken gar nicht, könnte er bis zu 75 Sekunden lang
  fahren, nach einem „Stopp“ noch zehn.
- Ging eben ein „Stopp“ hinaus, gilt die Fahrt davor drei Sekunden lang als beendet, auch wenn er noch nicht sagt, dass er steht. Ein „Zu“
  gleich danach schickt ihn also neu los und zählt als nächste Fahrt. Meldet er danach immer noch, dass er fährt, tat er es trotzdem.
  Bis dahin hängt ein zweites „Zu“ am ersten und nicht an dem, was er noch von der alten Fahrt sagt.
- Nennt ein Rollladen unterwegs keine Stellung, gilt beim Hochfahren sein Ziel als Höhe, sonst sähe er unten aus, bis er oben ankommt.
- Jede Fahrt, die er meldet, bekommt eine Nummer (`Geraet.fahrten`), und solange er noch fährt, steht dort eine halbe weniger. Die Antwort
  auf einen Auftrag nennt die von davor. Daran sieht die Seite je Antrieb, ob die Fahrt zu diesem Tipp noch kommt, läuft oder schon vorbei
  ist, auch wenn Losfahren und Halt in einer Meldung ankamen und sie ihn nie fahren sah. In einer Gruppe wartet sie auf jeden, deshalb
  steht dort auch, wer noch nie fuhr, mit 0. Kam es zu
  einer Fahrt nicht, weil ihn jemand gleich zurückschickte oder anhielt, zählt die Nummer trotzdem weiter: Sonst stünde bei dem, der sie
  wollte, noch eine Minute lang „Stopp“ da.

Unter „Zuletzt“ steht erst „Stopp angefordert“. „Angehalten“ heißt es, wenn jeder Antrieb still steht und die Gruppe das auch
sagt, „fuhr weiter“, wenn das belegt ist, etwa weil einer unten ankam. Genauso „Öffnen“, „Schließen“, „Aufschließen“ und „Abschließen
angefordert“, bis das Gerät es bestätigt, und Programme hören nur davon. Sagt bis zur Frist niemand, wie es ausging, steht „nicht bestätigt“
dahinter: nach einem „Stopp“ 75 Sekunden, sonst zehn Minuten.

**Die Grenze:** Weiß Hus nicht, ob ein Antrieb fährt, geht „Stopp“ im Zweifel hinaus. Kennt er nur einen Impuls und steht doch,
fährt er damit los. Das betrifft Antriebe, die ihre Fahrten nie melden, die ersten 75 Sekunden nach einem Start von Hus und
die Zeit, nachdem ein Befehl hinausging und nicht ankam. An ein Tor, das sich nie zurückmeldet, geht es nur, wenn Hus es eben selbst
losschickte: Sonst öffnete es sich vielleicht, ohne dass jemand zugestimmt hat. Hus sagt dann, dass nichts hinausging. Auch einer, der es sonst gleich sagt, fährt dann vielleicht, und nur die Meldung
hängt: Ein fahrendes Tor, das sich nicht anhalten lässt, wäre schlimmer als ein stehendes, das losfährt, während jemand davor auf den
Knopf sieht. Ein Tor, das sich gar nicht meldet, lässt sich auch nicht anhalten: Home Assistant reicht an ein `unavailable` nichts weiter.
Hus sagt dann, welches es ist, statt so zu tun. Nennt ein Tor seine Stellung nie, gilt „offen“ als ganz offen, und „Öffnen“ schickt nichts,
auch wenn es nur halb offen steht: Der Impuls führe es sonst vielleicht zu. Bekommt ein Rollladen unterwegs ein neues Ziel, genau während er
am alten ankommt oder ihn jemand am Schalter anhält, fährt er gleich noch einmal los. Meldet er das erst nach Sekunden, steht so lange kein
„Stopp“ da. Schicken zwei Personen einen trägen Antrieb binnen drei Sekunden los, halten ihn an und schicken ihn wieder los, fehlt es auf der
Seite genauso lange. Der Server rechnet damit und gibt es weiter. Startet Hus neu, während ein Rollladen hochfährt, der seine Höhe erst am
Ende sagt, hält es ihn bis dahin für unten: „Zu“ bleibt vor der offenen Tür gesperrt, eine Stellung dazwischen geht durch.

**Wie spät es beim Server ist**, weiß die Seite nur von ihm. Sie rechnet mit der Uhr weiter, die seit dem Laden läuft
(`performance.now()`): Die des Geräts springt vielleicht. Am iPhone steht aber auch sie, solange es schläft. Gleich nach
dem Laden und nach dem Aufwachen gilt die Zeit deshalb als unbekannt, bis die Leitung sie sagt. Licht und Heizung gehen
trotzdem sofort hinaus. Was etwas bewegt, wartet darauf höchstens zwei Sekunden und geht danach nicht mehr hinaus.

| Regel | Warum |
|---|---|
| Vor einer offenen Tür fährt kein Rollladen herunter | sonst steht jemand draußen. Gekippt sperrt nicht. Und wer beim Tippen deshalb nicht mitdurfte, fährt auch nicht mit, wenn die Tür inzwischen zu ist. Fährt er gerade hoch, gilt das schon, wenn er noch 0 % meldet, und schickte ihn eben jemand auf 30 % oder nennt er unterwegs keine Stellung, gilt er bis dorthin als oben. Meldet sich keiner ihrer Kontakte, bleibt er bei „Alle zu“ oben. Wer genau diesen schließt, sieht hin, und dann fährt er. Anhalten und Hochfahren gehen immer |
| Lamellen drehen sich auch vor einer offenen Tür (`neigung`) | sie sperren niemanden aus. Gestellt wird oft gleich nach „Zu“ oder „Stopp“, deshalb zählt das nicht als etwas Jüngeres: Kommt das „Stopp“ davor erst danach an, hält es trotzdem an. Andersherum gilt ein älterer Wert für die Lamellen nicht mehr. Fährt der Behang noch, bleibt „Stopp“ auf der Seite stehen, und was der Antrieb dann mit den Lamellen macht, ist seine Sache: Mancher hält dafür an |
| Ist die Tür nicht zu, schließt das Schloss nicht ab, auch wenn sich einer ihrer Kontakte nicht meldet | der Riegel führe ins Leere, und das Schloss hielte sich für zu (`lib/riegel.ts`). Ein Kontakt am Schloss zählt auch, wenn ihn jemand in Hus ausgeblendet hat. Im Satz steht, welcher fehlt |
| Ein geschlossenes Tor bekommt weder „Zu“ noch „Stopp“ | manche Antriebe kennen nur einen Impuls und führen damit auf. In einer Gruppe zählt jeder für sich, und wer sich nicht meldet, bleibt in Ruhe. Ging „Öffnen“ hinaus, geht beides, bis Home Assistant das Tor nicht mehr „zu“ nennt, höchstens zehn Sekunden |
| „Stopp“ geht nicht an einen Antrieb, der steht | derselbe Impuls ließe manches Tor wieder losfahren, und mancher Rollladen führe auf seine Lieblingsstellung: wenn zwei zugleich anhalten, jemand vor Schreck zweimal tippt oder „Schließen“ noch im Netz hängt. Von einer Seite geht es nur an einen, der fahren könnte. Ein Programm weiß vielleicht mehr, ihm hält Hus nur entgegen, was ganz sicher steht |
| Dasselbe geht an ein Tor nur einmal hinaus | der zweite Impuls hielte es an oder führe es zurück, und viele Garagentore kennen nur den einen. Fährt es schon dorthin, steht es ganz offen, oder schickte Hus es eben erst dorthin und es hat sich dazu noch nicht gemeldet, geht nichts hinaus, egal, wer es war: Zwei tippen zugleich, einer sieht nach dem Aufwachen noch den alten Knopf, oder jemand anders öffnete, während Face ID wartete. Die Antwort klingt wie ein Erfolg. Rührt es sich fünf Sekunden lang nicht, darf ein zweiter Tipp es noch einmal versuchen, sonst wirkte der Knopf tot. Hing der zweite nur am ersten (`schon`), glaubt seine Seite das zehn Sekunden lang und sagt dann, was das Tor meldet: Vielleicht hielt es jemand am Taster an, ehe es sich rührte, und davon weiß Hus nichts. Das gilt nur für eins, das sonst meldet, wenn es fährt. Kennt es nur „offen“ und „zu“, fährt es vielleicht noch, und „Stopp“ bleibt so lange da wie beim ersten. Nach einem „Stopp“ oder wenn Home Assistant einen Fehler meldete, geht es gleich, auch wenn niemand weiß, ob es trotzdem fährt: Was scheiterte, verschluckt keinen Tipp. Hat Home Assistant auf den ersten noch nicht geantwortet, wartet der zweite auf dieselbe Antwort, sonst hieße es „ja“, und danach scheitert er. „Ganz offen“ heißt ab 95 % oder ohne Angabe. Für Rollläden gilt das nicht, die bekommen ein Ziel |
| Dass es um ein Tor geht, sagt der Auftrag, und unmittelbar vor dem Ruf noch einmal die Gruppen von jetzt | in Home Assistant hat vielleicht nur die Gruppe die Klasse `garage`, und vielleicht erst seit eben |
| „An“ im Raum nimmt die Lampen, die zuletzt brannten | sonst flutet ein Tipp das ganze Zimmer |
| Ein Tor oder Schloss, das sich nicht zurückmeldet, schließt nur mit Face ID | sein Stand ist nur angenommen, und „Schließen“ öffnet es vielleicht ([oben](#was-nur-angenommen-ist)) |
| „Tür öffnen“ (`oeffnen`) gibt es, wo das Schloss auch die Falle zieht, und immer nur mit Face ID | nach „Aufschließen“ bleibt eine Tür mit Knauf von außen zu, danach nicht mehr. Es steht auf der Seite des Schlosses und nicht neben „Aufschließen“. An einer Gruppe steht es nur, wenn jedes Schloss darin es kann: Home Assistant behauptet es von jeder und scheitert dann an dem, das es nicht kann |
| Verlangt ein Schloss einen Code, sagt Hus vor Face ID, dass er in Home Assistant fehlt | ohne Standardcode lehnt Home Assistant jeden Handgriff ab. Hus merkt sich nur, ob es einen gibt, den Code selbst nie |
| Kinder schalten Licht, Rollläden und Szenen | Rolle am Konto (`lib/rollen.ts`) |
| Gäste kommen nur herein, solange der Gäste-Modus an ist | `lib/server/gaeste.ts`: geprüft bei jeder Anfrage (`hooks.server.ts`), an der offenen Leitung (`live.ts`) und vor jeder Mitteilung (`push.ts`). Im Zweifel ist zu |
| Was der Haushalt auf „nur zeigen“ stellt, schaltet niemand | Einstellungen › Technik. Schließen geht immer, außer bei einem Tor oder Schloss, das sich nicht zurückmeldet: Es öffnet damit vielleicht. Unter „Türen“ steht dann, warum dort kein Knopf ist |
| Ein Schlüssel öffnet weder Schloss noch Tor | dafür braucht es ein Gesicht |

Der Browser zeigt die Wirkung sofort (`lib/vorab.ts`) und nimmt sie zurück, wenn
Home Assistant sie nicht bestätigt: „Decke Garage hat nicht reagiert.“ Reagiert sie danach doch noch,
geht der Satz weg. Meldet ein Antrieb selbst, dass er fährt, gilt nur noch, was er sagt, auch wenn jemand anders ihn
anhält oder umkehren lässt. Hängt der Tipp noch im Netz, war es jemand anders: Dann ist so lange zu sehen, was er meldet, und danach
wieder „Stopp“, denn die eigene Fahrt kommt vielleicht erst noch. Die Dauer zählt die Uhr, die seit dem Laden läuft, die des Geräts springt vielleicht.

Angenommen ist nicht angehalten: Nach dem Tipp pulsiert „Stopp“ weiter und lässt sich noch einmal tippen, bis eine Meldung
sagt, dass er steht. Meldet er seine Fahrten nie, oder kam auf „Schließen“ nur ein Fehler zurück, bleibt es noch zehn Sekunden
da. So lange heißt es am Tor „wird angehalten …“ und nicht „schließt gerade“: Das wäre geraten. Sagt es nach drei Sekunden selbst noch, dass
es fährt, steht wieder das da. Bleibt ein schließendes Tor so offen stehen, sagt es der Hinweis unten: „Garagentor steht offen.“ Wer
beim Doppeltippen „Stopp“ traf, ginge sonst weg. Ob es gerade die alte Fahrt ist oder schon die nach dem Tipp, entscheidet die Seite an
ihrer Nummer, nicht an der Richtung. Von selbst schickt die Seite nie ein zweites. Schlief das Gerät dazwischen, zählt die Zeit mit, die es schlief.

War die App im Hintergrund oder riss die Leitung ab, auch nur kurz, ist erst mit dem nächsten ganzen, frischen Haus wieder sicher, wie es
steht (`live.sicher`). Die Uhrzeit allein genügt nicht. Bis dahin
steht bei Toren, Schlössern, Türen und Fenstern „wird geprüft …“ (`components/Zugang.svelte`), und Hus behauptet auch
nicht, dass etwas nicht reagiert hat. Kennt es nichts davon, sondern nur Licht, gibt es nichts zu prüfen (`live.geprueft`).

Lampen und Heizung schicken eins nach dem anderen, und zwar nur den letzten Wert, bei einer Lampe je einen für Helligkeit und Farbe. Weiter geht es mit der
Antwort, sobald das Gerät den Wert zeigt, spätestens nach zwei Sekunden. Rollläden, Tor und Schloss warten nie.

Antwortet Hus selbst nicht, gibt der Browser nach 25 Sekunden auf (`FRIST_MS` in `lib/netz.ts`), sagt
es und liest das Haus neu. Genauso, wenn die Verbindung auf dem Rückweg abreißt, ein Proxy davor mit 502 antwortet oder nur die halbe
Antwort ankommt: Vielleicht fährt es längst, also bleibt „Stopp“ da, bis das ganze Haus neu da ist. „Nichts geschehen“ heißt es nur, wenn
Hus das selbst sagt. Von selbst schickt er nie etwas ein zweites Mal. Die Frist gilt je Aufruf:
Wie lange jemand für Face ID braucht oder ein Rollladen fährt, zählt nicht mit.

**Es gilt, was beim Aufsetzen des Fingers dastand** (`lib/griff.ts`). Bleibt das Tor stehen, wird aus „Stopp“ von
selbst „Schließen“. Liegt der Finger da schon auf dem Knopf, tut er nichts. Was etwas bewegt oder löscht, nimmt
nach so einem Wechsel eine gute halbe Sekunde lang gar nichts an, sonst träfe es der zweite Tipp eines Doppeltipps.
Geht mit dem ersten Tipp gleich der ganze Knopf oder seine Zeile, gilt dort so lange auch nichts anderes: Der zweite Tipp auf „Alle
aus“ öffnete sonst die Zeile, die nachrückt. „Stopp“ geht immer. Jeder Knopf, der wechselt, was er tut, braucht `use:griff`,
`tests/griff.test.ts` sieht nach.

**„Rückgängig“ nach „Alle aus“** (`lib/server/rueckgaengig.ts`): Bevor das Licht ausgeht, merkt sich der Server für zwanzig
Sekunden, wie hell jede Lampe war, in einer Gruppe jedes Leuchtmittel. Der Browser bekommt eine Nummer und schickt nur die
zurück (`licht_zurueck`), nie eine Lampe oder Helligkeit. Sie gilt einmal und nur für die Person, die ausgeschaltet hat. Wurde eine
Lampe danach heller oder ging wieder an, hat sie jemand angefasst, und sie bleibt, wie sie ist. An eine Gruppe als Ganzes geht es nur,
wenn genau das in ihr steckt, was gebrannt hat, sonst an die einzelnen Leuchtmittel. Riss die Leitung zu Home Assistant ab, gilt keine
Nummer mehr: Was in der Zeit war, weiß niemand. Zwei Tipps kurz nacheinander zählen als einer, sonst käme nur zurück, was beim
zweiten noch an war. Einer, den Home Assistant abgelehnt hat, zählt nicht. Programme bekommen keine Nummer.

## Face ID (`lib/server/passkey.ts`)

Aufschließen und Tor öffnen verlangen einen Passkey mit Prüfung der Person. Der
Server stellt eine Aufgabe, die 90 Sekunden, einmal und nur für diesen Handgriff
an diesem Gerät gilt. Ein entsperrtes iPhone auf dem Tisch genügt also nicht.

Den ersten Passkey legt jede Person selbst an, nur auf dem Gerät, nicht per QR-Code und nicht
auf einem Sicherheitsschlüssel. Jeden weiteren und das Entfernen muss ein vorhandener bestätigen, sonst könnte
sich jemand mit einer fremden Sitzung selbst freischalten. Ist das Gerät weg, setzt eine
andere erwachsene Person zurück (Einstellungen › Personen), und damit ist es überall
abgemeldet. Ist sonst niemand da, geht es am Server
([installation.md](installation.md#ausgesperrt)).

Ein Passkey gilt nur unter der Adresse, unter der er entstand (`passkey.seite`). Wer Hus
auch in Home Assistant öffnet, hat dafür einen eigenen, wenn der Browser es dort kann.

Scheitert der Browser, sagt er es auf Englisch. Das steht nur in der Konsole, auf der Seite steht ein eigener Satz
(`lib/passkey.ts`). Hat das Gerät selbst nichts, womit es den ersten anlegen könnte, etwa ein Rechner mit Sicherheitsschlüssel
oder ein Telefon ohne Bildschirmsperre, bricht er ab wie jemand, der es sich anders überlegt. Hus fragt ihn dann, ob es das
kann, und sagt, womit es geht. Vorher fragt es nicht: Ein falsches Nein nähme jemandem den Weg.

**In der Oberfläche heißt er wie auf dem Gerät davor:** Face ID, Touch ID, Fingerabdruck, Windows Hello, sonst Passkey
(`passkey_wort()` in `lib/geraet.ts`). Das Wort kommt aus dem User-Agent, denn den kennen Server und Browser. Die Seiten bekommen es mit ihren Daten
(`page.data.passkey_wort`): Einen Speicher im Modul teilten sich auf dem Server alle, die gerade fragen. Sätze vom Server sagen
„mit Passkey“, und `als_aktion` und `als_antwort` (`lib/server/fehler.ts`) setzen dort das Wort ein. Im Log, unter „Zuletzt“ und für
Programme bleibt es „Passkey“, das liest nicht nur ein Gerät. Im Code und in dieser Doku heißt die Sache weiter Face ID.

**Was Einlass gibt** (`gibt_einlass()` in `ha/modell.ts`): Schlösser, Garagen, Tore, Türen
mit Antrieb, die Alarmanlage, jede Gruppe und Szene, in der so etwas steckt, und was
jemand auf „Nur mit Face ID“ gestellt hat. Eine Gruppe aus Home Assistant nennt nur ihre
Mitglieder, nicht, was darunter ist, und ein Antrieb nicht, dass er zu einer Torgruppe gehört. Hus sieht deshalb bei
jedem Auftrag selbst nach, nach unten und nach oben, auch in Gruppen, die es nicht zeigt. Nennt Home Assistant etwas selbst Tor, ändert
die `art` aus der Einrichtung daran nichts, sonst ginge es als Rollladen mit einem Tipp auf. Sah es nur Hus am Namen, gilt, was jemand
bestätigt hat. Szenen fragen immer, denn Home Assistant sagt nicht, ob sie öffnen oder schließen.

**Was ein Skript oder ein Schalter tut, weiß Hus nicht.** Klingt ein Schalter nach Türöffner, fragt er von selbst. Alles
andere, was eine Tür öffnet, gehört auf „Nur mit Face ID“. Dann gilt dasselbe wie beim Schloss, auch in Szenen und
hinter einem Ablauf. `angaben.freigabe: false` heißt: Jemand hat bestätigt, dass es keine Tür öffnet.

**Ein Ablauf fragt von selbst,** wenn sein Skript an ein Schloss, ein Tor, die Alarmanlage oder etwas kommt, das nur mit Face ID geht
(`lib/server/ablaufschutz.ts`). Hineinsehen darf Hus nicht, aber was mit einem Skript zusammenhängt, sagt Home Assistant auch ohne
Administratorrechte (`search/related`): Entities, Geräte und ganze Räume, Etagen und Labels. Ob es dort öffnet oder schließt, sagt es
nicht, also zählt beides. Gefragt wird bei jedem Start neu, denn dass jemand das Skript ändert, meldet dort niemand. Antwortet Home
Assistant nicht oder nennt es zu dem Skript gar nichts, etwa weil es nur ein anderes aufruft, gilt Face ID. Kam es einmal an so etwas
heran, bleibt es am Ablauf stehen (`ablauf.freigabe`): Sonst genügte es, das Öffnen in ein zweites Skript auszulagern, und danach
startete er mit einem Tipp, ohne dass es jemand erführe. Dass Home Assistant nur gerade nicht antwortet, zählt dafür nicht. Was jemand
selbst einstellt, geht vor, und Abwählen fragt „Bist du es?“. Hinter einem anderen Skript fängt es von vorn an.

**Steht dasselbe Skript als Knopf in einem Raum,** gilt dort dasselbe, auch für Kinder und Programme. Was jemand am Skript einstellt, gilt
auch für jeden Ablauf davor. Was Hus selbst sah, steht deshalb nicht dort, sondern in `erkannt.ts`, sonst fragte auch ein Ablauf wieder,
an dem es jemand abgewählt hat.

**Ins Protokoll** kommt mit Namen und für 90 Tage, was öffnet, abschließt, ein Tor anhält, Kameras schaltet,
einen Ablauf startet oder Face ID einrichtet. Was nur mit Face ID auf- oder angeht, steht dort, bevor es hinausgeht, mit „nicht
bestätigt“, und wird erst mit der Antwort eine gewöhnliche Zeile. Reißt die Leitung ab,
während das Schloss aufgeht, steht es trotzdem da. Lässt es sich nicht aufschreiben, etwa weil die Festplatte voll ist, bleibt es
zu, und Hus sagt, woran es liegt. „Garagentor geschlossen“ heißt es erst, wenn das Tor
selbst sagt, dass es zu ist, bis dahin „Schließen angefordert“. Hält es jemand an, bleibt es dabei.

**Schließen, abschließen, ausschalten und „Stopp“ warten nicht auf das Protokoll,** auch nicht, wo Hus dafür nach Face ID fragt. Sie
gehen zuerst hinaus und werden daneben aufgeschrieben: Auf einer vollen Platte ließe sich das Haus sonst nicht mehr zuschließen. Aus demselben Grund scheitert keine
Anfrage daran, dass sich eine Sitzung nicht verlängern oder nicht vermerken lässt, wann ein Schlüssel zuletzt benutzt wurde oder jemand
in Home Assistant zuletzt da war.

## „Bist du es?“ (`lib/server/bestaetigen.ts`)

**Wer jemandem Zugang gibt, bestätigt es:** einladen, Rolle „Alles“, Schlüssel, Link zum
neuen Passwort, Face ID zurücksetzen, Anmeldung ändern, das erste Face ID. Sonst lüde sich
jemand mit einem entsperrten iPhone vom Tisch selbst ein, richtete auf dem eigenen Gerät
Face ID ein und schlösse damit auf.

Gefragt wird nach Face ID, sonst nach dem Passwort. Wer beides nicht hat, meldet sich beim
Anbieter neu an, und der muss sagen, dass das eben war (`auth_time`). Durchgewinkt zu werden
beweist nichts, und dass Hus ihn gebeten hat, neu zu fragen, auch nicht: Die Bitte steht in
der Adresse, und die lässt sich unterwegs kürzen. Kündigt ein Anbieter `auth_time` gar nicht
an, geht das erste Face ID ohne Rückfrage, sonst käme die Person nie zu einem.

Wer das erste lokale Konto anlegt, hat dabei gerade das Passwort vergeben. Das zählt einmal
für den Beginn der ersten Passkey-Einrichtung. Hus merkt sich dafür nur den Hash der Sitzungs-ID,
die Adresse und die Uhrzeit im Arbeitsspeicher. Nach zehn Minuten, nach einem Neustart oder
wenn es schon einen Passkey gibt, fragt Hus wieder. Anmelden und andere Bestätigungen
verlängern die Frist nicht. Für eingeladene Personen gilt die Ausnahme nicht.

Wegnehmen geht ohne, außer es trifft andere Erwachsene: Sonst würfe das entsperrte iPhone
alle anderen hinaus. Wer entfernt oder zum Kind wird, verliert auch, was er selbst
ausgestellt hat: Einladungen, Passwort-Links, Schlüssel. Entfernen sich zwei gleichzeitig
gegenseitig, bleibt eine Person übrig.

**Wer die Einrichtung ändert, bestätigt es, wenn die Änderung Türen betrifft.** Hus baut das Haus
dafür probeweise mit und ohne die Änderung (`probeplan()`) und fragt, wenn sich danach etwas
Neues blind schalten ließe, ein Tor ohne Face ID aufginge oder „Alles zu“ eine Tür übersähe. Dahin führen viele Wege: ein
Skript einblenden, „Nur mit Face ID“ ausschalten, auch wenn das Skript selbst verborgen ist und
nur hinter einem Ablauf steckt, eine Tür verbergen, zur Innentür machen, in einen verborgenen
Raum stecken, ein Tor zum Rollladen erklären. Immer gefragt wird, wer eine Einrichtung lädt, ein anderes
Skript hinter einen Ablauf legt oder Hus mit einem anderen Home Assistant verbindet. Bei all
dem genügt eine Bestätigung aus den letzten zehn Minuten (`sitzung.bestaetigt_am`), sonst
fragte es beim Einrichten dauernd. „Nur mit Face ID“ ausschalten fragt auch an einem Schalter, den Hus gar nicht zeigt: Vielleicht
kommt das Skript eines Ablaufs daran, und der fragte nur deshalb.

**Grenzen:**

- Hus schützt den Weg über Hus. Wer in Home Assistant angemeldet ist, kann dort weiter alles.
- Ein Schalter, dem man den Türöffner nicht anhört („Relais 3“) und der nicht auf „Nur mit Face ID“ steht, öffnet die Tür mit
  einem Tipp, auch in einer Szene.
- Bei einem Skript sieht Hus nicht alles: Was es über ein anderes (`action: script.…`), eine Automation oder eine Vorlage
  erreicht, nennt Home Assistant nicht. Genauso wenig, was es mit `entity_id: all` auf einmal schaltet (`cover.open_cover` fährt damit auch das
  Garagentor auf) oder über `scene.apply` stellt. Tut es sonst nichts, fragt Hus lieber. Und nennt es einen ganzen Raum und dazu etwas Einzelnes darin, ist nicht zu erkennen, dass
  der Raum gemeint war. Im Blatt steht dann nur, dass Hus nichts sieht, was öffnet, und nicht, dass es nichts gibt.
- Ein Tor, das in Home Assistant `shutter` heißt und einen Namen wie „Kanal 2“ trägt, ist für Hus ein Rollladen, außer es hängt in der
  Garage und an einer Integration, die alles so nennt. Unter „Türen durchgehen“ fragt Hus danach, wenn es die Klasse dort für nichtssagend hält.
- Namen erkennt Hus auf Deutsch und Englisch. „Portail“ oder „Garageport“ sagen ihm nichts.
- Wer jemandem die Rechte nimmt, sieht am besten auch unter **Einstellungen › Technik**
  nach: Welche Adressen und Gruppen ohne Einladung hereindürfen, bleibt stehen, auch wenn
  die Person es selbst eingetragen hat.

## Kameras (`lib/server/kamera.ts`, `lib/film.ts`)

Home Assistant gibt Bilder nur mit dem Token heraus, und der verlässt den Server nie. Deshalb holt Hus
sie und reicht sie weiter. Jede Anfrage, auch jedes Stück vom Livebild, prüft neu: eine Sitzung mit der
Rolle „Alles“, eine Kamera, die Hus zeigt, und ihr Schalter ist an. Ein Schlüssel für die Schnittstelle
hilft dabei nicht. Gespeichert wird nichts. Ein Standbild liegt eine knappe Sekunde im Speicher, damit
mehrere offene Seiten die Kamera nur einmal fragen. Meldet sich der Schalter nicht, gibt es kein Bild.

**Standbilder** verkleinert Home Assistant (`camera_proxy` mit `width` und `height`). Der Browser holt das
nächste erst, wenn das letzte da ist. Kommen dieselben Bytes noch einmal, zählt es nicht als neues: Manche
Kamera schickt bei einer Störung ihr letztes Bild.

**Das Livebild** kommt als HLS: eine Liste und Stücke von einer Sekunde. Hus reicht nur diese Dateien
durch und setzt sie im Browser selbst zusammen (Media Source). Gäbe es die Liste dem Player, liefe es
nicht überall: Chrome und Firefox kennen HLS oft nicht, und Apples Player bleibt ohne HTTP/2 am ersten
Bild hängen, etwa in Home Assistant. Zum Anfangen braucht Home Assistant bis zu zehn Sekunden, bis dahin
kommt jede Sekunde ein Standbild.

**„live“** ist gerechnet, nicht angenommen. Der Film trägt seine eigene Zeit, daraus folgt das Alter des
gezeigten Bilds, meist zwei Sekunden. Ab sechs steht es statt „live“ da, nach weiteren acht kommen wieder
Standbilder. Außerdem muss seit dem Anfang etwas Neues angekommen sein: Fällt eine Kamera aus, hält Home
Assistant ihre letzten Sekunden weiter bereit.

Bei Standbildern bleibt es, wenn der Browser den Film nicht kann (iPhones vor iOS 17.1), Home Assistant
ihn nur in langen Stücken liefert (`ll_hls: false`) oder er dreimal nicht zustande kam. Ein Tipp auf das
Bild versucht es noch einmal.

## HomePods (`lib/server/ha/musik.ts`)

In der Integration `apple_tv` erkennt Hus den HomePod am Modell im Geräteregister. Der Eintrag aus
`music_assistant` zählt nur als zweite Quelle, wenn ihn der Haushalt beim [HomePod](einrichtung.md#homepods)
eingetragen hat. Beide melden Änderungen für dasselbe Gerät.

Bei zwei Meldungen zählt zuerst die Wiedergabe, dann Laden, dann Pause. Bei Gleichstand zählt der HomePod.
Ein ruhender Zweiteintrag kann einen ausgefallenen HomePod nicht für erreichbar erklären. Die Anzeige im Plan hängt
allein an `playing`. Fehlt der Titel, darf die zweite Quelle ihn ergänzen, wenn auch sie gerade spielt.

Die Quelle, die den Stand meldet, liefert auch Lautstärke und Tasten (`supported_features`).
`planen()` wählt das Ziel und den Dienst. Der Plan folgt erst der Rückmeldung. Für die Rolle „Anzeige“
gibt `fuer_die_wand.ts` nur die Zuordnung zum Plan und den Zustand weiter.

Für die Wellen schneidet `schallfeld()` in `lib/musik.ts` die Fläche aus, die man vom HomePod aus sieht.
`waende()` in `lib/flaechen.ts` liefert dafür die Wände der Etage. Wo zwei Räume ohne Wand ineinander übergehen,
bleibt eine Lücke. Strahlen zu beiden Seiten jedes Wandendes treffen auf die jeweils erste Wand.
`Schall.svelte` zeichnet darin die Wellen mit dem eingestellten Radius. Dieselbe Zeichnung steht im
Grundriss, im Raumausschnitt, an der Wand und als stumme Vorschau im Geräteblatt.

## Apps auf dem Apple TV (`lib/server/apps.ts`)

- **Name und Kennung:** Der Zustand in Home Assistant nennt nur Namen (`source_list`). Die Kennung, `com.netflix.Netflix`, steht in den Medien (`media_player/browse_media`,
  `apps`). Hus fragt je Fernseher einmal nach jedem Verbinden und wieder, wenn sich seine Liste ändert. Gemerkt wird die Kennung, gestartet mit dem Namen: Benennt ein Anbieter
  seine App um, steht sie trotzdem noch da, und heißt sie auf zwei Fernsehern verschieden, ist es eine. Ersetzt er sie durch eine neue mit demselben Namen, gilt die neue. Nennt
  Home Assistant keine Kennung oder steht in einer Datei nur der Name, gilt der, bis Hus die Kennung weiß.
- **Bilder nur auf Wunsch:** Ohne `APP_BILDER=an` fragt Hus nie bei Apple, dann stehen die Namen da. Was schon in der Datenbank liegt, zeigt es trotzdem weiter: Ein Haus, das
  seine Bilder hat, soll nach dem Aktualisieren nicht anders aussehen.
- **Das breite Bild** kennt Apples Suche nicht. Es steht auf der Seite der App im App Store (`?platform=tv`), als Vorschau für Links (`og:image`). Hus liest davon nur den
  Anfang, bis es da ist. Apples eigene Apps haben dort nur das quadratische vom iPhone, und Musik, TV und Fotos führt der Store unter einer anderen Kennung (`IM_STORE`).
- **Das quadratische** kommt aus der Suche (`itunes.apple.com/lookup`). Es gilt auch, solange die Seite nicht antwortet. Ein breites ersetzt es nie: Baut Apple die Seite um,
  bleibt, was da ist.
- **Geholt wird im Hintergrund,** höchstens vier zugleich, und erst nach dreißig Tagen wieder, ohne Bild am nächsten Tag. Ging bei Apple etwas schief, versucht Hus es nach sechs
  Stunden noch einmal. Darf es die Fernseher nur zeigen, fragt es nicht. Sind die Bilder nicht lesbar, steht das im Log, und das Haus läuft ohne sie.
- **Sichern:** `apps.stand` steigt mit jeder Änderung an der Auswahl um genau eins. Die Seite schickt mit, von welchem Stand sie weiß. Ist er inzwischen höher, war jemand
  schneller, und der Server nimmt es nicht. Der Inhalt allein sagt das nicht: Was jemand ändert und wieder zurücknimmt, sieht danach aus wie davor. Die Antwort nennt immer, was
  jetzt gilt, so weiß es die Seite auch, wenn die Live-Leitung gerade schweigt (`apps_gesichert` in `lib/live.svelte.ts`).
- **Nur von Apple:** Die Adresse eines Bildes kommt aus einer fremden Seite. Hus nimmt sie nur, wenn sie auf Apples Bilderdienst zeigt, und nur WebP, JPEG und PNG bis 500 kB.
- **Im Browser** liegt es unter `/fernbedienung/bilder/<Kennung>?v=…`. `v` kommt aus dem Bild selbst, deshalb darf er es behalten.

Die Tests spielen Apple nach und fragen nie dort (`tests/apps.test.ts`).

## Abläufe (`lib/ablauf.ts`, `lib/server/lauf.ts`)

Ein Skript in Home Assistant kann mittendrin abbrechen, ohne dass es jemand
merkt. Hus prüft danach den echten Zustand gegen eine Liste. Was hängt, bekommt
„Erneut versuchen“. Meldet sich eine Lampe gar nicht, gilt sie als aus, ein Schloss, das sich
nicht meldet, nie als zu, und was Hus nicht mehr zeigt, auch nicht. „Abgeschlossen“ ist eine
Tür mit Kontakt erst, wenn der auch „zu“ sagt.

**Geprüft wird auf dem Server**, jede Sekunde, solange ein Ablauf läuft, und bei jeder
Änderung. So fällt auch auf, was hängt, wenn keine Seite offen ist. Hus hört dafür auf das
Skript selbst (`last_triggered`) und merkt einen Start auch, wenn er von Siri, einem Taster
oder einer Automation kam. Was einmal gestimmt hat, als es dran war, bleibt erledigt: Wer
danach wieder Licht macht, hat den Ablauf nicht kaputt gemacht. Die Seite nennt es für sich,
„Danach wieder anders“.

Der Stand eines Laufs steht nur im Speicher. Startet Hus mittendrin neu, prüft es weiter
und meldet nicht noch einmal, was schon hing. Ist ein Lauf vorbei, bleibt bis zum nächsten
sein Ergebnis, mit den Geräten, an denen es lag (`davor`). Nach einem Neustart ist es leer, und
ändert jemand die Punkte, auch.

**Die Seite urteilt nicht selbst.** Das Haus im Browser nimmt vorweg, was man gerade geschaltet
hat, und daraus würde sonst ein Haken, bevor es stimmt. Sie zeigt den Stand vom Server und sucht
die Geräte dazu im bestätigten Haus (`live.bestaetigt`). Die Punkte kommen mit dem Stand, damit sie
auch nach einer Änderung in den Einstellungen zu den Nummern passen.

„Erneut versuchen“ steht nur, wo Hus etwas ausrichten kann: nicht an einem Fenster, nicht an etwas, das sich
nicht meldet, und nicht an einem Tor, das gerade zufährt.

Nennen zwei Punkte dasselbe Gerät, gilt der spätere, sobald er dran ist und stimmt: „Lichter aus“,
dann „Nachtlicht an“.

## Mähroboter (`lib/server/maeher.ts`, `lib/server/ha/dreame.ts`)

Home Assistant kennt von einem Mäher fünf Zustände: mäht, fährt heim, Pause, Station, Fehler. Wo er ist, was ihm fehlt und wo er gemäht hat,
weiß nur seine Integration. Bei `dreame_mower` hört Hus deshalb zusätzlich mit, über dieselben Fragen wie deren eigene Karte im Dashboard:

| Frage | Was kommt |
|---|---|
| `dreame_mower/map/subscribe` | `geometry` (sein Rasen), `path` (die Spur dieser Runde) und `status` (Ort, Richtung, Akku, Fortschritt, Fehlercodes) |
| `dreame_mower/work_log/subscribe` | das Fahrtenbuch, ohne Bahnen |
| `dreame_mower/work_log/details` | eine Runde mit Bahnen und allem, was dazwischenkam |

Der Benutzer von Hus braucht dafür keine Adminrechte. Eine feste Schnittstelle ist das nicht. Passt etwas nicht, fehlt es, und Hus zeigt den Mäher wie
jeden anderen. Kennt eine ältere Fassung die Fragen nicht, steht das im Log. Lädt die Integration neu, hört Hus nach einer Minute wieder mit.
Bis dahin gilt, was er zuletzt sagte, aber nur, solange Home Assistant nichts anderes meldet.

**Was ihm fehlt,** steht in den Codes, die er gerade meldet, nicht im Zustand: Steckt er fest, heißt er dort manchmal weiter „mowing“. Übersetzt sind nur die,
bei denen jemand zu ihm muss (`FEHLT`). Über manche hilft er sich selbst hinweg (`VIELLEICHT`), die zählen erst, wenn er steht. Verschleiß und Wartung zählen nie. Was er nur einmal meldet, gilt, bis er wieder fährt, in der Station ist oder ihn jemand anfasst
(hochgehoben, angehalten, Deckel offen). Geht er gleich danach aus, bleibt es stehen.

**Die Karte** kommt in Millimetern und zählt nach oben, Hus schickt sie in Zentimetern weiter. Das Drehen und Verschieben auf das Blatt macht der Browser
(`aufs_blatt`). Punkte, die auf der Linie liegen, fallen weg: Eine ganze Runde sind gut 15 kB. Gerechnet wird in Stücken, sonst hielte ein sehr großer Umriss den
Server auf, und mit ihm Schloss und Tor.

**Mehrere Karten:** Auf welcher er ist, sagt `maps` im `status`, sonst zählt die aus `geometry`. Seine Spur gehört zu der, auf der er sie fuhr, auch wenn ihn danach
jemand umträgt. Im Fahrtenbuch trägt jede Runde die Nummer der ersten Karte. Welche es wirklich war, erkennt Hus am Umriss (`welche`).

**An die offenen Seiten** geht der Ort mit dem Gerät, höchstens einmal in der Sekunde. Die Spur geht getrennt, alle sechs Sekunden und nur, was dazukam (`rasen`
in der Änderung: Bis `ab` bleiben die Bahnen). Womit verglichen wird, ist genau das, was zuletzt hinausging.

**Seit wann:** Hus merkt sich, wann ihm etwas zu fehlen begann, und wann die Runde anfing. Startet Home Assistant dazwischen neu, zählt es von vorn, dann
gilt weiter das Gemerkte. Meldet er sich nicht, bleibt drei Tage lang stehen, was zuletzt galt. Kommt Hus erst dazu, wenn er schon schweigt, zählt, was die
Integration noch weiß. Hat auch sie nach einem Neustart nichts mehr, steht nichts da.

In Programmen (`GET /api/v1/haus`) fehlt ein stummer Mäher unter `stumm`: Er ist den ganzen Winter aus, und kaputt ist er deshalb nicht.

**Falle:** Flächen aus dem Fahrtenbuch nicht zusammenzählen. Setzt er eine Runde fort, zählt die neue das schon Gemähte noch einmal mit.

## Melder (`lib/melder.ts`)

`binary_sensor` mit den Klassen `smoke`, `gas`, `carbon_monoxide` und `moisture`, dazu `alarm_control_panel`, sind eine eigene Art. Sie lässt sich nur ansehen:
`planen()` kennt für sie keinen Handgriff, auch nicht zum Quittieren.

- **Solange nichts ist, geht der Melder zwar an die Seiten, zu sehen ist er nirgends.** `anschlagende()` ist die einzige Stelle, die fragt, ob etwas ist.
- **Ob die Alarmanlage scharf ist, verlässt den Server nicht.** Hus kennt von ihr nur `pending` und `triggered`, sonst fehlt auch das „seit“.
- **Schweigt einer,** steht er weder im Satz noch unter `stumm`. Die Batterie überwacht Home Assistant.
- **Einen Raum bringt er nicht in die App,** und in einem ausgeblendeten schlägt er trotzdem an.
- **Bei Gruppen** zählen die einzelnen Melder.
- **Weiterleitungen** (`weitergesagt`) fallen weg, sobald eine direkte Meldung derselben Art vorliegt. Kennt Home Assistant nur die Weiterleitung,
  zeigt Hus den Alarm ohne Raum.
- **Rauchmelder** zählen je Raumkennung einmal. Ohne Raum zählt jeder direkte Melder einzeln. Bleiben mehrere Meldungen, fasst `alarme()` sie im Satz
  und an der Wand zu „Rauchalarm, Ort unbekannt“ zusammen. Die früheste Meldung bestimmt die Uhrzeit. Fehlt eine Zeit, entfällt das „seit“.
  Die einzelnen Zeilen und die Raumansicht zeigen weiterhin, welche Melder anschlagen.

## Sonne (`lib/sonne.ts`)

Den Stand rechnet Hus aus Datum und Ort, geprüft gegen `sun.sun` auf ein Hundertstel Grad. Der Server sieht alle
Viertelminute nach und schickt den offenen Seiten Richtung, Höhe und wie viel davon durch die Wolken kommt, auf ein halbes Grad
gerundet, und nur, solange etwas durchkommt. Den Ort liest er aus Home Assistant und schickt ihn nicht mit. Ungefähr ließe er sich
aus der Sonne zurückrechnen, aber das sieht nur, wer angemeldet ist.

**Ob sie scheint, sagen die Module auf dem Dach.** Liefern sie mindestens 80 Prozent von dem, was bei klarem Himmel zu erwarten
wäre, scheint die Sonne, unter 45 Prozent nicht. Dazwischen blendet Hus. Steht die Sonne hinter dem Dach, sehen die Module sie
nicht, dann zählt das Wetter. Genauso, wenn ihr Wert seit zwanzig Minuten steht. Weiß es niemand, zeigt Hus keine: Lieber fehlt
ein Fleck, als dass bei Regen einer daliegt. Genauso ohne `himmel` im Grundriss, denn ohne Norden wäre jeder falsch.

**Gerechnet wird in Flächen,** nicht in Feldern wie bei den Lampen: Alle Strahlen sind parallel, also ist jeder Fleck ein
Vieleck, und es genügt, an den Ecken der Wände nachzusehen, wie weit ein Strahl kommt. Das ist schnell genug für den Server, die
Flecken stehen deshalb schon in der ersten Antwort.

## Rückblick (`lib/rueckblick.ts`, `lib/server/rueckblick.ts`)

Ein Tag kommt mit einer Frage aus dem Verlauf von Home Assistant und wird auf dem Server in die Sprache von Hus übersetzt: je
Gerät eine Spur, ab welcher Sekunde es wie stand. Das sind für einen Tag rund 50 kB. Der Browser baut daraus für jeden Zeitpunkt
das ganze Haus (`haus_um`), und dieselben Blätter zeichnen es wie auf „Jetzt“. Räume, Lampen und ihre Plätze sind die von heute.

**Wer zu Hause war, geht nicht hinaus,** nur ob jemand da war. Weiß Home Assistant es von einer Person nicht, heißt es auch nicht
„Keiner da“. Kinder bekommen den Rückblick nicht, und was Home Assistant zu einem Fehler sagt, bleibt im Log: Es könnte eine Person
nennen.

**Was der Verlauf nicht kennt, ist unbekannt,** nie so wie heute. Der Mähroboter fehlt deshalb ganz. Eine Lücke von mehr als zehn Minuten beendet, was davor war:
„Garagentor offen“ reicht nur bis dorthin. Er reicht zehn Tage zurück; hebt Home Assistant weniger auf, sind die ältesten leer.

Gelesen wird immer nur ein Tag auf einmal, fertige bleiben im Speicher, die letzten drei. Nach einem Umbau der Räume oder einem
anderen Home Assistant gilt davon nichts mehr.

## Klingel (`lib/server/klingel.ts`)

Es zählt nur der Wechsel, nie der Zustand: Meldet sich der Kontakt nach einem Aussetzer zurück oder schickt Home Assistant nach einem Neustart das letzte Ereignis noch
einmal, hat niemand geklingelt. Hus merkt sich die Zeit und vergisst sie, sobald die Tür aufgeht. Stand sie schon offen, gilt das nicht. Wie lange es dasteht, entscheidet die Ansicht.

## Mitteilungen (`lib/server/push.ts`, `lib/server/fertig.ts`, `lib/push.ts`)

Web Push, wie in Vink. `an_person()` schickt an jedes Gerät, auf dem diese Person es eingeschaltet
hat, wirft nichts und sagt, auf wie vielen es ankam. Zwei Anlässe gibt es: Eine Maschine ist fertig, oder
es tut sich etwas an [Klingel, Kamera und Türen](#klingel-kamera-türen-libabwesendts-libserverabwesendts).

**Erst vormerken, dann schicken.** Wann eine fertig ist, sagt `stand().ende` (`lib/durchgang.ts`) oder sie selbst (`selbst().ende`, `lib/selbst.ts`),
gerechnet wird einmal in der Minute. `fertig_melden()` schreibt dann je Person und Maschine auf, wann
das war, und schickt, was offen ist. So wartet es über die Nachtruhe und einen Neustart, und ein
Durchgang meldet sich nur einmal: Fing er vor dem zuletzt gemeldeten Schluss an, ist es derselbe.

**Nur, was stimmt.** Sah Hus das Ende nicht, etwa weil das Abpumpen fehlte, wartet es zwanzig Minuten
und nennt keine Uhrzeit. Fehlten um den Schluss herum Werte, weil die Steckdose schwieg oder Home Assistant
neu startete, stand vielleicht nur die Trommel: Dann zählt er erst, wenn die Maschine auch danach drei
Minuten still steht (`nach_luecke()`). Das gilt nur für die Mitteilung, an der Wand und in der App steht,
was da ist. Läuft die Maschine schon wieder, kommt nichts. Kennt Hus sie erst von weniger als fünf Durchgängen, wartet es zehn Minuten (`NEULING_S`): Eine Pause
zum Einweichen sieht beim ersten Mal aus wie das Ende.

**Lieber keine als zwei.** Lehnt der Push-Dienst ab oder kommt keine Verbindung zustande, versucht es Hus
jede Minute wieder, höchstens einen Tag. Stand die Verbindung und blieb nur die Antwort aus, hat er sie
vielleicht schon, dann bleibt es bei dem einen Mal.

**Zwei Schalter.** Ob ein Gerät Mitteilungen bekommt, hängt am Gerät (`push_anmeldung`), denn das
erlaubt nur, wer davor sitzt. Welche Maschine sich meldet (`fertig_meldung`) und wann Nachtruhe ist
(`benutzer.ruhe_von`, `ruhe_bis`), gehört der Person und gilt auf allen ihren Geräten. Auch Kinder
können es einschalten, ein Bildschirm an der Wand nicht.

**Nur an die Push-Dienste der Browser** (Apple, Google, Mozilla, Microsoft, `push_geraet.ts`). Hus fragt
dort von selbst an, und hinter jeder anderen Adresse könnte ein Gerät im Haus stecken.

**Der Kontakt** (`VAPID_SUBJECT`), den sie verlangen, geht nicht ungeprüft hinaus. Eine bloße E-Mail-Adresse bekommt
`mailto:` davor. Einen Namen, den es nur zu Hause gibt, nimmt Apple nicht an, und mit ihm keine Mitteilung: Dann nennt
Hus die Projektseite.

**„An“ heißt, dass auch der Server das Gerät kennt.** Hat der Push-Dienst es abgemeldet, merkt der
Browser davon nichts, und es käme nie etwas an. Der Schalter fragt deshalb bei jedem Öffnen nach.

**Mit der Anmeldung enden die Mitteilungen:** beim Abmelden, Entfernen, Zurücksetzen von Face ID, nach
einem neuen Passwort, und wenn aus der Person ein Bildschirm wird. Läuft die Sitzung nur ab, bleiben
sie. Wer sich darauf verlässt, öffnet Hus vielleicht monatelang nicht.

**Ein Tipp führt zur Sache.** Die Mitteilung nennt ihr Ziel selbst (`navigate`), sonst bliebe ein
offenes Hus am iPhone stehen, wo es war. Verschluckt iOS den Tipp trotzdem, bietet Hus sie beim
Wiederkommen an („Zuletzt gemeldet: …“). Was davon noch gilt, weiß der Server.

In Home Assistant gibt es keine, dort liefert niemand den Service Worker aus.

### Klingel, Kamera, Türen (`lib/abwesend.ts`, `lib/server/abwesend.ts`)

[Klingel und Kamera](einrichtung.md#klingel-und-kamera) liest die Zuordnungen aus den Einstellungen und den Angaben am Gerät (`lib/server/besuch.ts`).
Vor dem Sichern prüft Hus die Bestätigung der Person und vergleicht die Zuordnung mit dem Stand beim Öffnen. Andere Felder am Gerät bleiben erhalten.
Für „Rückgängig“ merkt sich Hus pro Person die letzte entfernte Zuordnung höchstens zehn Minuten lang. Ist der Sensor inzwischen anders vergeben, bleibt die neue Zuordnung bestehen.
Eine andere Klingel verwirft das alte Klingeln und noch wartende Meldungen dazu. Wechselt der Personensensor, verwirft Hus die wartende Meldung der betroffenen Kamera.
Entfällt eine Ablage, während die Tür offen ist, zählt die Öffnung als Türmeldung.

Die `Wache` bekommt jede Meldung aus Home Assistant, merkt sich, was davor war, und sagt, was sich zu melden lohnt. Hinaus geht es sofort, auch in
der Nachtruhe, an alle Erwachsenen, die es nicht abgestellt haben. Kinder sehen die Schalter nicht.

**Ob jemand da ist,** sagen die Personen in Hus und `zone.home`, denn dort zählt auch, wen Hus nicht zeigt (`lib/haus.ts › anwesenheit`). „Jetzt“ hält sich
an dieselbe Antwort (`Haus.anwesend`). Fehlt von einer Person der Ort und sind alle
anderen weg, heißt es „Vermutlich ist niemand zu Hause“, auch wenn sie in Home Assistant gar keine Ortung hat und in Hus deshalb nicht steht. Hat sie jemand
selbst ausgeblendet, zählt sie nicht. Fehlt er von allen, melden sich weder Türen noch Kamera, sonst schlüge Hus nach jedem
Neustart von Home Assistant Alarm.

**Türen und Fenster,** nur wenn niemand da ist: „Haustür geöffnet. Niemand ist zu Hause.“

- **Je Besuch eine.** Geht dieselbe Tür binnen zehn Minuten wieder auf, bleibt es still. Das Schließen meldet Hus nicht: Der Tipp
  öffnet „Türen“, dort steht, was gerade offen ist.
- **Tore zählen nicht.** Wer mit dem Auto kommt, öffnet eins, bevor sein Handy sagt, dass er da ist. Innentüren auch nicht, und keine Fenster mit
  Antrieb: Die öffnet oft eine Automation, gerade wenn niemand da ist.
- **Ein Aussetzer verschluckt nichts:** Meldet sich eine Tür offen zurück, die davor zu war, ging sie inzwischen auf. Das gilt auch,
  wenn die Leitung zu Home Assistant weg war.
- **Ein Paket** ist es, wenn es klingelt und binnen fünf Minuten eine Tür aufgeht, hinter der Boten etwas ablegen (`angaben.paket`). Hus wartet, bis
  sie wieder zu ist, und schickt eine Mitteilung statt zwei. Nach zwei Minuten ist es keiner mehr, dann meldet sie sich wie jede andere.

**Die Klingel** sagt nur, dass es geklingelt hat. Wer binnen zwei Minuten noch einmal klingelt, ohne dass jemand aufmacht, ist derselbe. Ist jemand da, wählt
jede Person: sofort, nach zwanzig Sekunden, wenn dann noch niemand aufgemacht hat, oder nie.

**Eine Person vor der Kamera** (`angaben.person`) meldet sich einmal je Besuch, egal vor welcher Kamera.

- **Drei Bilder von diesem Moment** holt Hus gleich, nach anderthalb und nach drei Sekunden (`server/momente.ts`). Bis jemand die Mitteilung antippt, ist
  sie meist wieder weg, live sähe man einen leeren Garten. Die Bilder liegen nur im Arbeitsspeicher, einen Tag lang, und nur Erwachsene bekommen sie.
- **Kurz nach dem Klingeln** wartet Hus anderthalb Minuten: Legt der Bote ein Paket ab oder geht eine Tür auf, kommt nur das.
- **Ist jemand da,** meldet Hus sie nur nachts, von 21 bis 6 Uhr, und nicht, wenn in den zehn Minuten davor eine Tür oder ein Tor aufging: Dann ist es
  jemand von hier. Statt „Niemand ist zu Hause“ steht dann da, wie es um die Türen steht.

**Ein Thermostat, das heizt, wenn es nicht soll,** meldet sich beim Anlaufen und beim Ende (`lib/heizung.ts`), an alle Erwachsenen, auch nachts und wenn jemand da ist.
Ein Tipp öffnet „Jetzt“. Dort steht „Ausschalten“, wenn das Thermostat es unterstützt und die Person es schalten darf.

- **Ob es heizt** kommt aus `angaben.heizt` (Sensor `on`) oder aus der Leistung am Stecker ab `angaben.heizt_ab`. Sonst gilt `hvac_action` des Thermostats.
- **Drei Minuten** muss es laufen, bis Hus es sagt, **fünf Minuten** aus sein, bis es „aus“ sagt: Ein Regler, der taktet, meldet sich nicht.
- **Nach einem Neustart** von Hus sagt es nichts zu einer Heizung, die schon lief, und danach auch kein „aus“ mit einer Dauer, die nicht stimmt.
- Mitteilung „an“ und „aus“ teilen eine Marke (`heizung-<id>`), „aus“ ersetzt also „an“ auf dem Gerät. Wer eine Heizung abstellt, bekommt eine Zeile in `fertig_meldung` mit ihrer Kennung.

**Eine Maschine an einem Schalter,** etwa eine Pumpe, meldet sich, wenn sie Hilfe braucht (`lib/aufsicht.ts`), egal ob jemand da ist. Ein Tipp öffnet „Jetzt“. Wer schalten darf, sieht dort „Einschalten“ oder „Ausschalten“. Gefragt sind die Sensoren selbst: Was Hus zeigt, sagt beim Not-Aus nicht, ob sie trotzdem läuft.

- **Not-Aus** (`angaben.stoerung`): sofort, in der Nachtruhe erst danach, und nur, wenn er dann noch besteht. Vorbei ist er erst nach zwei Minuten: Springt er hin und her, bleibt es bei einer Mitteilung. In diesen zwei Minuten holt Hus auch nichts nach.
- **Dauerlauf** (`angaben.dauerlauf`, in Stunden): sofort, auch nachts. Bei einer Pumpe kann ein Leck dahinterstecken. War der Sensor dazwischen weg, zählt es von vorn.
- **Nach einem Neustart** von Hus meldet sich nur, was in den zehn Minuten davor anfing. Älteres steht auf „Jetzt“. Was wegen der Nachtruhe wartete, ist dann vergessen.
- **Zeigt Hus sie nicht** (`nur_wenn`), meldet sie sich auch nicht.

**Zurücknehmen geht nur in Firefox.** Safari verlangt, dass jeder Push etwas zeigt, zählt die ohne und meldet das Gerät nach dem dritten ab. Der Zähler geht nie
zurück (WebKit, `maxSilentPushCount`). Schließen lässt sich eine Mitteilung dort erst 30 Sekunden nach dem Zeigen. Macht jemand auf, bekommt also nur Firefox einen Push,
der „Es hat geklingelt“ wegnimmt (`zuruecknehmen()`). Auf allen anderen verschwindet es mit der nächsten Mitteilung aus Hus (`weg`) oder wenn jemand Hus öffnet (`lib/angetippt.ts`).

**Ist der Push-Dienst nicht zu erreichen,** versucht es Hus jede Minute wieder, zwölf Stunden lang, bei der Klingel sechs Minuten, wenn jemand da ist. Kommt sie erst deutlich
später an, steht dabei, wann es war (`spaet`): Das Handy schreibt nur dazu, wann sie ankam.

Wer etwas abstellt, bekommt eine Zeile in `fertig_meldung`, mit einem Schalter aus `lib/abwesend.ts` statt einer Kennung. Eine Pumpe steht dort mit ihrer Kennung.

## Strom (`lib/strom.ts`, `lib/stromgraph.ts`, `lib/server/strom.ts`, `lib/server/stromquellen.ts`)

Die Quellen kommen aus dem Energie-Dashboard von Home Assistant, die Werte aus
VictoriaMetrics (`VM_URL`) oder dem Verlauf. Je Zeitschritt bleiben kleinster und
größter Wert, nie ein Mittel, sonst verschwindet der Wasserkocher.

- **Alle Quellen zählen:** jeder Tarif, jedes Dach, jeder Speicher. Schweigt ein Zähler oder ein Speicher, weiß niemand die Summe. Schweigt ein Wechselrichter, zählen die anderen weiter: Viele schlafen nachts.
- **Am Netz** hat im Dashboard seit 2026.3 jeder Zähler seine Zeile. Vorher standen Bezug, Einspeisung und, seit 2025.12, Leistung in drei Listen (`flow_from`, `flow_to`, `power`). Hus liest beides.
- **Was es nicht mehr gibt, zählt nicht:** Nach einem Zählertausch bleibt der alte oft im Dashboard stehen, damit die alten Tage bleiben. Auf seinen Sensor wartet Hus nicht, die sieben Tage zählen ihn mit. Im Log steht einmal, welcher es ist. Taucht er auf, liest Hus neu ein.
- **Der Verbrauch** ist Netz plus Sonne plus Speicher (positiv heißt, er gibt ab). Misst ein Zähler das ganze Haus (`home`), gilt der.
- **Einheiten** (`lib/einheit.ts`): Leistung rechnet Hus aus W, kW und MW in Watt um, Kilowattstunden rechnet Home Assistant in der Statistik. Was in etwas anderem misst, zeigt Hus nicht, auch nicht als Teil
  einer Summe. In VictoriaMetrics heißt eine Reihe nach ihrer Einheit, etwa `kW_value`, so schreibt es die InfluxDB-Integration.
- **Ist der Schalter eines Geräts aus,** zählt seine Leistung als null: Manche Stecker melden die letzte Null nicht. Hat das Gerät mehrere Schalter, nimmt Hus den, der so heißt wie der Sensor, sonst keinen. Misst der Sensor
  danach noch Neues, hängt es nicht an diesem Schalter, und die Messung gilt.

## Uhrzeiten (`lib/zeit.ts`, `lib/server/zeitzone.ts`)

Es gilt überall die Zeitzone des Hauses, auch auf einem Gerät, das gerade woanders ist: `TZ`, sonst die aus Home Assistant, sonst Europe/Berlin. Die Seiten bekommen sie mit dem Haus (`Haus.zeitzone`). Kein Baustein nennt
eine Zone selbst und keiner formatiert ohne sie, beides ginge am Mac in Berlin gut und fiele nie auf. Wer eine Form braucht, die es noch nicht gibt, nimmt `datum()`.

## Durchgänge (`lib/durchgang.ts`, `lib/server/durchgaenge.ts`)

Unter [Einstellungen › Maschinen](einrichtung.md#maschinen) wählt man Status, Leistung und Endzeit. Beim Wechsel der Hauptkennung zieht
`lib/server/maschinen.ts` die persönlichen Mitteilungen und die Prüfungen in Abläufen in derselben Transaktion um.
Bei Kaffeemaschinen und Pumpen bleibt der Schalter mit seiner Freigabe bestehen, auch wenn man die Zuordnung entfernt.

Ob Spülmaschine, Waschmaschine und Trockner laufen, erkennt Hus an der Leistung ihrer Steckdose (`angaben.leistung`) oder am Status der Maschine.
Eine Endzeit (`angaben.fertig_um`) nach dem Beginn des laufenden Durchgangs hat Vorrang vor der Schätzung. Auch wenn die Steckdose die Hauptkennung ist,
zählt der Beginn des Durchgangs. Der Zeitpunkt der letzten Änderung der Leistung wäre dafür zu spät.

- **Die letzten zehn Stunden** hält es im Speicher: nach jedem Verbinden aus dem Verlauf von Home Assistant, danach aus den Meldungen. Einmal in der Minute rechnet es daraus neu, und von
  vorn. Nur die Uhrzeit, die dasteht, merkt es sich. Nach einem Neustart spielt es dafür die letzten acht Minuten nach. Waren sich die Vorbilder
  darin nicht fünf Minuten lang einig, kennt es die genaue nicht mehr und schätzt neu. Es rechnet auch nach jedem Neueinlesen, und das löst in Home Assistant schon ein Sensor aus,
  der seinen Namen wechselt. Für die fünf Minuten zählt jede trotzdem nur einmal (`minute`). Hinaus geht nur, was sich ändert.
- **Vorbilder** sind höchstens 200 frühere Durchgänge je Maschine, als Watt je Minute. Sie kommen einmal nach dem Start aus VictoriaMetrics, als Rohwerte (`/api/v1/export`), und jeder, der zu
  Ende geht, kommt dazu. Verglichen wird der Logarithmus: Ob eine 2000 oder 2200 W zieht, ist egal, ob 5 oder 50, nicht.
- **Waschmaschine und Trockner** vergleicht es Minute für Minute (`schaetzen()`). Die letzte halbe Stunde zählt doppelt und darf sich um acht Minuten verschieben, weil kaltes Wasser länger
  braucht, bis es heiß ist. Die fünf ähnlichsten sagen, wie lange noch.
- **Bei der Spülmaschine** darf jede Minute länger oder kürzer dauern (`schaetzen_gedehnt()`, dynamic time warping), weil sich ihre Abschnitte um bis zu einer halben Stunde verschieben. Was länger her
  ist, zählt immer weniger. Die 25 ähnlichsten stimmen ab, die näheren mit mehr Gewicht. Gleicht sie keinem, gibt es keine neue Uhrzeit, auch keine ungefähre. Trocknet dieselbe Maschine plötzlich länger, braucht es rund zwanzig Durchgänge, bis die neuen in der Mehrzahl sind. Bei der Waschmaschine traf dieser Vergleich
  schlechter, deshalb hat jede ihren.
- **Die ungefähre** (`fertig_etwa`, an der Wand „bis ca. 16:50“) schätzt es, wenn sich die 25 nicht einig sind, ohne das äußerste Zehntel an jedem Rand aber höchstens eine Stunde auseinander liegen. Sie ist die Mitte
  der 40 ähnlichsten, und mit je 30 Tagen Alter zählt eines nur noch gut ein Drittel (`VERBLASST`): Im Winter dauert dasselbe Programm länger, und unter den ähnlichsten sind immer auch welche aus dem Sommer.
  Verschwindet eine genaue Uhrzeit wieder, bleibt sie als ungefähre stehen (`war`): Sie stimmt dann öfter als eine neue Schätzung. Auch eine
  geschätzte bleibt, wenn die 25 zwischendurch weiter auseinander liegen. Sonst käme und ginge sie. Beides gilt nur für dieselbe Ladung (`seit`): Wer beim Trocknen umräumt und gleich neu
  startet, sähe sonst das Ende der alten.
- **Tür oder Abpumpen?** Beides ist ein kurzer Ausschlag, während sie trocknet. Drei Minuten danach sieht Hus nach, wie viele Vorbilder so viel Watt beim Trocknen zogen und wie viele nach dem Ende
  (`trocknet()`). Zogen sie es nicht deutlich öfter beim Trocknen, war es das Ende. Beim Start geht Hus die Vorgeschichte deshalb zweimal durch: erst gilt jeder Ausschlag als das Ende, und dann weiß es, was
  sie wann zieht. Kurz die Tür geöffnet, bevor etwas läuft, ist auch noch kein Anfang.
- **Gelernt wird, sobald Hus ein Ende gesehen hat,** auch wenn es die Maschine da schon für fertig hielt. Pumpt sie später ab als erwartet, steht das im Log.
- **Ein Wert, der zehn Minuten still steht, während sie arbeitet,** ist eine verlorene Meldung. Ab da weiß es niemand (`NaN`), und das bleibt so bis in die Rechnung: Zu einer Lücke lässt sich kein
  Abstand messen. Ein Durchgang mit Lücke ist kein Vorbild, und einer, von dem Hus den Anfang nicht sah, auch nicht. Schwieg die Steckdose, während sie schon arbeitete, gibt es für diesen keine Uhrzeit (`mittendrin()`).
- **Ohne Verbindung rechnet es nicht.** Es sähe sonst aus, als wäre gerade alles fertig, und Hus würde auch noch daraus lernen.
- **Im Log** steht nach jedem Durchgang, wann er fertig war und was zuletzt angesagt war. So sieht man mit der Zeit, wie gut es stimmt.

**Die Grenzen (`REGELN`) sind an je einer Maschine gemessen.** Woran eine andere sie verfehlt, liest `eigenart()` (`lib/eigenart.ts`) aus demselben Verlauf wie die Vorbilder:

| Was | Woran Hus es sieht | Was dann gilt |
|---|---|---|
| `ab` | Nach dem Programm steht sie eine halbe Stunde und länger bei mehr Watt, als die Regel für Stillstand hält, oder zehn Minuten lang bei ein und demselben Wert, und dann kommt nichts mehr. In vier von zehn Durchgängen, und jedes Mal sind es etwa gleich viele | Arbeit beginnt ein Viertel darüber |
| `pause` | Dreimal stand sie an derselben Stelle im Programm still, auf zehn Sekunden gleich lang und höchstens zwanzig Minuten. Ist dort auch ein anderes Programm zu Ende, braucht es viermal. Stimmt es nur auf eine Minute, fünfmal, und aufgehört haben darf sie dort nie | Bis zu dieser Stelle wartet Hus so lange. Danach und am Schluss gilt die Regel |
| `geht_aus` | Zwei von drei Durchgängen enden unter einem halben Watt | Das ist ihr Ende und kein Abbruch. Ein Abbruch ist, was nicht halb so lange dauerte wie die anderen und nicht noch zweimal genauso lang vorkam |
| `leise` | Fast kein Strom sah aus wie das Ende, und dann ging es doch weiter, bei der Waschmaschine binnen drei Minuten. Bei der Spülmaschine binnen hundert, dafür in vier von zehn Durchgängen und jedes Mal nach gleich vielen | Fast kein Strom heißt nicht, dass sie fertig ist, auch null nicht |
| `pumpt` | Bei einer leisen Spülmaschine war es nur ein kurzer Ausschlag: das Abpumpen | Danach ist sie fertig. Bleibt es aus, fünf Minuten nach dem spätesten bisher |
| `pumpt_nicht` | In zwei von drei Durchgängen rührt sich die Spülmaschine nach der letzten Arbeit nicht mehr | Eine halbe Stunde Stille genügt statt hundert Minuten |
| `heizt` | Die Spülmaschine erreicht nie 1000 Watt, etwa an 120 Volt | Heizen beginnt entsprechend früher |

Alles muss mindestens dreimal vorgekommen sein, gezählt werden die letzten dreißig Durchgänge. Passt die Regel, kommt nichts heraus, und es wird gerechnet wie zuvor. Bleibt eine Steckdose ab und zu stehen, sieht das auch nach einem hohen
Stillstand aus, aber jedes Mal nach einem anderen. Im Log steht, was anders ist.

**Pause oder nächste Ladung?** Geht es gleich nach einem Ende weiter, hat die Maschine eingeweicht, oder jemand hat nachgelegt. Eine Maschine steht immer an derselben Stelle still und immer gleich lang. Ein Mensch ist mal nach vier Minuten da und mal
nach zehn, und nach der letzten Ladung kommt nichts mehr. Deshalb zählen Stelle und Länge, und die Pause gilt nur bis zu dieser Stelle: Sonst liefen am Waschtag zwei Ladungen in eine. Wo es regelmäßig gleich weitergeht und Hus noch nicht weiß, warum,
wartet die Mitteilung, und es steht keine Uhrzeit da (`vertraut()`).

**Was Hus gelernt hat, prüft es nach.** In den ersten zehn Durchgängen liest es nach jedem den Verlauf noch einmal, danach jede Woche, und jeden Tag, solange es eine Maschine anders behandelt als die Regel. Was sich bei jedem Durchgang zeigen müsste,
gilt nur weiter, wenn der Verlauf es noch zeigt oder weniger als fünf Durchgänge hat, etwa nach dem Urlaub. Eine Pause bleibt, bis ihr etwas widerspricht, denn sie steckt vielleicht in einem Programm, das gerade niemand wählt. Ändert sich etwas, gelten die alten Vorbilder nicht mehr.

**Nicht erkannt wird** ein Knitterschutz, bei dem sich die Trommel nach dem Ende alle ein, zwei Minuten weiterdreht: Dann kommt die Mitteilung erst danach. Bevor etwas dreimal vorkam,
hilft nur die Wartezeit: Pausen von mehr als zehn Minuten und eine Spülmaschine, die beim Trocknen weniger als 1,2 Watt zieht, melden sich so lange zu früh. Und wer beim Nachlegen dreimal auf zehn Sekunden genau gleich schnell war, dem hält Hus das
ein paar Tage lang für eine Pause.

**Ohne Strom** sagt es die Maschine selbst (`lib/selbst.ts`, `lib/server/selbst.ts`): Jede Integration hat eigene Wörter für „läuft“, „fertig“ und „abgebrochen“, Hus kennt die von Home Connect, Miele, SmartThings, LG, Whirlpool und
Electrolux. Es liest nach jedem Verbinden zehn Stunden zurück, damit es auch dann noch weiß, wann sie anfing, wenn es selbst oder Home Assistant neu startete.

## Was war (`lib/server/was_war.ts`, `lib/server/ha/ursachen.ts`)

Hus schreibt nicht mit. Öffnet jemand die Seite zu einem Gerät, liest es zweimal in Home Assistant nach, nur zu diesem Gerät:

- **Verlauf** (`history/history_during_period`): jeder Zustand, auch „meldet sich nicht“, aber keine Ursache.
- **Logbuch** (`logbook/get_events`): die Ursache, aber nur so weit zurück, wie die Liste reicht. An einer Lampe mit
  Bewegungsmelder sind das Stunden statt aller Tage.

Das Logbuch allein genügt nicht: Startet Home Assistant neu, steht der erste Zustand danach darin wie jeder andere, und eine Lampe, die als
„aus“ wiederkommt, sähe aus, als hätte sie jemand ausgeschaltet. Lag dazwischen ein Aussetzer, ist es deshalb kein Ereignis. Steht das Gerät
danach anders da, sagt Hus genau das: „meldete sich nicht, 14:02 bis 14:04, danach aus“. Bricht es mitten in einer Fahrt ab, „öffnet“ das Tor
nicht weiter, sondern „fing an zu öffnen“ und „meldet sich nicht mehr“. In einer Gruppe aus Toren oder Fenstern zählt auch der Verlauf der
Mitglieder: Fällt ein offenes aus, nennt Home Assistant die Gruppe „zu“, und zugegangen ist nichts.

Beide lesen dieselbe Zeit aus derselben Zeile der Datenbank. Eine Ursache gehört deshalb nur zu der Änderung mit genau dieser Zeit. Passt
keine oder passen zwei, ist sie nicht bekannt.

Zusammen dürfen beide fünf Sekunden brauchen, sonst steht dort, dass es sich gerade nicht lesen lässt. Von selbst fragt die Seite nur
noch einmal, wenn sich am Gerät etwas tut, sieben Sekunden danach: Vorher hat Home Assistant es noch nicht aufgeschrieben. Und die Maus
lädt sie nicht vor (`vorladen` in `Zeile.svelte`).

**Was als Ursache dasteht** (`context_…` im Logbuch), und nur, was belegt ist. Was ein Auslöser ist, sagt seine Klasse in Home Assistant
oder das Modell, das Zigbee2MQTT dort einträgt („Hue dimmer switch“), nie sein Name:

| Home Assistant nennt | Hus schreibt |
|---|---|
| Automation, ausgelöst von einem Taster oder Bewegungsmelder | „Taster Flur“, „Bewegungsmelder“, mit Raum, wenn es ein anderer ist |
| Automation, ausgelöst von etwas anderem | „Automation: Sonnenuntergang“, „Uhrzeit“, „Anwesenheit“, „Garagentor“, sonst nur „Automation“ |
| HomeKit | „Home-App“, auch wenn es Siri war: Unterscheiden lässt es sich nicht |
| den Benutzer, als der Hus angemeldet ist | „Hus“, wenn ihn sonst niemand benutzt (`auth/refresh_tokens`). Gibt es zu ihm noch eine andere Anmeldung, etwa weil jemand das eigene Konto eingetragen hat, „Hus oder Home Assistant“. Als App in Home Assistant auch, denn den Benutzer des Supervisors teilen sich alle Apps |
| einen anderen Benutzer | „in Home Assistant“ |
| nichts davon | „Ursache nicht bekannt“, etwa ein Schalter an der Wand oder ein Handsender. An Fenstern, Türen und Maschinen nichts (`VON_HAND`) |

**Nie steht da, welche Person es war.** Was hinausgeht, sind fertige Worte: keine Kennung, kein Benutzer. Beim Namen nennt Hus als Auslöser
nur Tore, Türen, Fenster, Rollläden und Lampen, die es ohnehin zeigt, so wie sie überall heißen. Automationen, Skripte, Helfer, Telefone und
Personen bleiben ungenannt, auch wenn jemand sie als Licht eingerichtet hat, denn darin steckt oft ein Mensch („Anna kommt heim“, „Bens
iPhone“). Heißt ein Raum wie jemand aus dem Haushalt, fehlt er beim Taster. Das Protokoll unter „Türen“ ist davon unberührt. Personen, Kameras und was Hus nicht zeigt, haben keine Seite, sonst wäre sie ein Weg an jeden Verlauf.

**Kinder** kommen nicht hin, auch nicht über die Adresse (`darf_was_war`). Home Assistant wird für sie gar nicht erst gefragt.

**Hus zieht keinen Schluss.** Home Assistant schreibt alles, was in den fünf Sekunden nach einem Befehl geschieht, diesem Befehl zu. Passt
beides nicht zusammen, ging das Tor also auf, nachdem „Schließen“ kam, steht dort „kurz nach „Schließen“ aus der Home-App“. Bei einer
Automation nennt das Logbuch den Befehl nicht. Geht dieselbe Lampe binnen fünf Sekunden nach demselben Auslöser an und wieder aus, steht beim
zweiten Mal „kurz nach Taster“: Vielleicht war es noch ein Druck, vielleicht der Schalter an der Wand.

Wie viele Tage Home Assistant aufhebt, sagt es nicht. Üblich sind zehn, Hus fragt höchstens nach 31.

## Pflege (`lib/pflege.ts`, `lib/server/pflege.ts`)

Was zu pflegen ist, weiß Pleje. Hus fragt es über Home Assistant, mit den Aktionen, die dessen Integration mitbringt:

| Aktion | Wofür |
|---|---|
| `pleje.get_tasks`, `pleje.get_material` | alles auf einmal, gelesen erst, wenn jemand die Seite eines Geräts öffnet |
| `pleje.complete_task` | abhaken |
| `pleje.undo_completion` | „Rückgängig“ |

So braucht Hus weder Adresse noch Schlüssel. Ob es Pleje gibt, sieht es am Register: Gehört dort keine Entity zu `pleje`, fragt es gar nicht erst.

**Dasselbe Gerät** erkennt man nicht an der Kennung aus Home Assistant. Eine Spülmaschine ist dort zweimal da, einmal als Steckdose, die Hus zeigt, und einmal
als Zähler ihrer Läufe, nach dem sich Pleje richtet. Gleich ist nur der Name, und deshalb schlägt Hus es nur vor und wartet auf ein Ja. Es zählt der ganze Name:
„Garage“ steckt auch in „Kühlschrank Garage“. An Fenstern, Rollläden und Lampen fragt es nie, denn „Fenster“ meint in Pleje alle im Haus.
Gespeichert wird nur die Nummer (`angaben.pflege`), nichts von dem, was Pleje dazu sagt.

**Wer sie sieht,** entscheidet `darf_pflege` in `lib/server/formular.ts`: alle Erwachsenen, oder mit `OIDC_GRUPPEN_PFLEGE` nur, wer beim Anbieter in einer dieser
Gruppen ist. Was er zuletzt sagte, steht in `benutzer.gruppen`, geschrieben beim Anmelden und beim täglichen Abgleich (`abgleich.ts`). War er dabei gestört, gilt das
Alte weiter. Nennt er keine Gruppen mehr oder ist jemand ohne ihn angemeldet, gibt es keine Pflege: Dass jemand zu wenig sieht, fällt auf, zu viel nicht. Für wen sie
nicht gilt, den lehnen auch die Aktionen ab, und Hus fragt Pleje für ihn nicht.

**Abhaken** geht nicht durch `schalten.ts`, denn es bewegt nichts im Haus. Streng ist es trotzdem: Davor liest Hus frisch nach, und es gilt nur, was an diesem
Gerät gerade dran ist. „Rückgängig“ bekommt eine eigene Nummer, die einmal gilt, zehn Minuten lang und nur für den, der abgehakt hat. Mit der aus Pleje ließe
sich sonst jeder alte Eintrag löschen. Mit `SCHALTEN=aus` geht beides nicht.

Haken zwei fast zugleich ab, macht Pleje daraus einen Eintrag, und zurücknehmen kann ihn nur, wer zuerst da war.

**Woran ein Fehler lag,** steht im `translation_key`, den die Integration mitschickt. Nur `api_error` heißt: Pleje selbst hat abgelehnt, die Aufgabe oder den Eintrag
gibt es dort so nicht mehr. Beim Zurücknehmen ist das Ziel dann erreicht. Ist die Integration nicht geladen, kommt dieselbe Art Fehler mit einem anderen Schlüssel, und
es ist nichts geschehen.

**Das Material kann allein fehlen,** denn Pleje wartet dabei auf Styr. Die Liste der Geräte ist dann nicht vollständig, und Hus schließt daraus nichts: Es hält kein
Gerät für gelöscht und schlägt keins vor.

**Schweigt Pleje,** wartet eine Seite höchstens drei Sekunden darauf, und die nächsten zwanzig fragt Hus nicht wieder. Für das Material gilt das für sich, denn
dafür fragt Pleje erst Styr. Die Einstellungen warten nie: Welche Geräte es in Pleje gibt, holt erst das Blatt eines Geräts. Bestätigt Pleje ein „erledigt“
nicht, sagt Hus genau das und liest neu. Eingetragen sein kann es trotzdem.

## Einrichtung als Datei (`lib/server/einrichtung.ts`, `einrichtung_pruefen.ts`)

Was darin stehen kann und wie eine Datei ergänzt, was da ist, beschreibt [einrichtung.md](einrichtung.md#was-eine-datei-ändert). `einrichtung_pruefen.ts` prüft und führt
zusammen, ohne Datenbank und ohne Home Assistant: Aus dem Stand von jetzt und der Datei wird der Stand von danach. Geschrieben wird nur, was sich unterscheidet, in einem Zug.

- **Getrennt ergänzt wird nur, was für sich stehen kann.** Die Räume einer Etage gehören zusammen, sonst lägen sie nach der Hälfte übereinander. Dasselbe gilt für eine Leuchte und
  das Licht eines Raums.
- **Eine gesicherte Datei lässt sich immer wieder laden,** egal, was seitdem geschah (`tests/einrichtung_wuerfeln.test.ts`). Nur zu viel darf es zusammen nicht werden. Was an einem Gerät nicht mehr passt, weil
  die Regeln strenger geworden sind, steht gar nicht erst darin. Passt umgekehrt etwas von vorher nicht mehr zu dem, was die Datei sagt, geht es mit. Ein Raum, den sie auf einer anderen Etage nennt, zieht um.
  Und eine Etage in Zeilen, die ihre Spalten von `spalten` neben `etagen` hatte oder die drei von selbst, bekommt sie eingetragen, sobald dort eine andere Zahl steht. Alles davon steht vorher da.
- **`null` nimmt an jeder Stelle etwas weg.** Bis zur Prüfung bleibt der Name mit `undefined` stehen, sonst fiele ein vertippter nie auf. Steht irgendwo nur `null`, geht es dort Feld für Feld, auch wo sonst das
  Ganze gilt: `"auto": { "preis": null }` nähme sonst das ganze Auto weg.
- **Die Vorschau** (`vorschau.ts`) vergleicht dieselben zwei Stände, auch das, was in einem Raum, einer Liste oder einem Punkt steckt: Das gilt im Ganzen, und wer es neu schreibt, vergisst leicht etwas. Jedes Feld
  hat dort ein Wort. `tests/zusammenfuehren.test.ts` nimmt aus einer vollen Einrichtung jede Stelle einmal weg, und keine darf still verschwinden. Beim Laden steht die Vorschau fest, bevor etwas geschrieben ist.
- **Was es nicht gibt** (`fremdes.ts`), nennt Hus auch, wenn es auf `null` steht und hier nie eingestellt war. Sonst hieße es, das gelte schon, und das Gerät mit dem richtigen Namen wäre noch da.
- **Geladen wird, was die Vorschau zeigte.** Der Browser liest die Datei einmal (`eingelesen()` in `lib/geladen.ts`) und schickt beide Male dasselbe. Eine, die jemand inzwischen im Editor gesichert hat, gäbe er
  nicht mehr heraus.
- **„Rückgängig“** merkt sich beide Stände, nur im Speicher und zehn Minuten lang. Zurück kommt, was noch so dasteht, wie es geladen wurde. Was inzwischen jemand geändert hat, bleibt. Kam die Antwort nicht an und
  dieselbe Person lädt dieselbe Datei noch einmal, bekommt sie noch einmal dieselbe Antwort, mit „Rückgängig“.
- **Auf der Kommandozeile** (`werkzeuge/einrichtung.ts`) gelten dieselben Regeln. Dafür liegt `src/lib` mit im Abbild, und `werkzeuge/aufloesen.ts` bringt Node bei, `#lib/…` zu finden. Die
  Dateien dafür dürfen nichts von SvelteKit brauchen, sonst startet das Werkzeug nicht (`tests/werkzeug_einrichtung.test.ts`).

## Schnittstelle (`/api/v1/`, `lib/server/api_v1.ts`)

Für die Integration in Home Assistant und eigene Skripte, Vertrag in [api.md](api.md).
Sie nennt nur, was Home Assistant nicht selbst weiß. Ein Schlüssel öffnet nur `/api/` und
`/metrics`, und dort gilt nur er: Mit einer Sitzung bekäme ein Kind über die Schnittstelle,
was ihm die Oberfläche nicht zeigt. Entschieden wird das am Weg, den SvelteKit nimmt
(`event.route.id`), nicht am Pfad, `/%61pi/…` ist derselbe. Ein Schlüssel endet mit der
Person, die ihn angelegt hat, und offene Ereignisströme enden mit ihm. „Alles zu“ heißt es
nur, wenn sich auch alle melden, sonst `null`.

Für Waschmaschine, Trockner und Spülmaschine enthält `/api/v1/haus` auch im Ruhezustand einen Eintrag. Geht die Verbindung verloren, sind Lauf und Endzeit unbekannt.
Zur nächsten Endzeit wertet Hus die Übersicht neu aus. Ist die Zeit abgelaufen, weckt das Ereignis `haus` die Integration, auch wenn die Maschine schweigt.

Gibt die Integration Hus den Zugang zu Home Assistant, löst sie nur einen ab, dessen Token
dort nicht mehr gilt. Einer, der gerade nicht antwortet, bleibt: Sonst genügte ein Neustart
von Home Assistant, um Hus auf ein falsches Haus zeigen zu lassen. Trennen kann sie nur, was
derselbe Schlüssel verbunden hat. Und antwortet drüben etwas ganz anderes, versucht Hus es
weiter, statt zu enden.

## Anmeldung

Wie in Styr und Pleje. OIDC spricht Hus selbst und hält eigene Sitzungen. Das Licht muss
sich auch schalten lassen, wenn der Anbieter gerade nicht antwortet. Eine Sitzung endet nach
90 Tagen ohne Benutzung, verlängert wird höchstens einmal am Tag.

Schreibende Anfragen nimmt Hus nur von der eigenen Seite an (`hooks.server.ts`), nicht nur bei
Formularen, und erst, wenn sie ganz da sind: Wer die Köpfe schickt und den Rest später, gälte
sonst noch als angemeldet, nachdem jemand ihn entfernt hat. Wer nicht angemeldet ist, schickt
höchstens 100 kB.

**Unter der falschen Adresse** geht deshalb nichts, was etwas ändert, schon das erste Konto nicht:
`ORIGIN` nennt eine andere. Vor der Anmeldung sagt es die Seite und schreibt die Zeile für die
`.env` dazu (`AdressHinweis.svelte`). Wer nach einem Umzug noch angemeldet ist, liest beim Schalten,
wo es weitergeht (`anfrage_ablehnen()` in `ingress.ts`). Im Log steht es je Adresse einmal.

**Aus den Einstellungen** (`lib/server/anmeldung.ts`, Tabelle `anmeldung`) geht vor
`OIDC_*`. Drei Dinge gelten dabei immer: Gesichert wird nur, was der Anbieter beantwortet.
Niemand sperrt sich selbst aus. Und `LOKALE_KONTEN=an` steht über allem, damit wieder
hineinkommt, wer an den Server darf; `werkzeuge/konto.ts` gibt dort auch dem ein Passwort,
der noch keins hatte. Das Client-Secret geht nur an den Anbieter, für den es
eingetragen wurde.

**Der Weg zum Anbieter** (`lib/server/anbieter.ts`, aus Pleje). Jeder will es etwas anders:

- Das Secret geht im Formular mit. Weist er Hus damit ab, versucht es Hus einmal in der Kopfzeile, so will es
  Authelia ab Werk, und bleibt bei dem, was ging.
- Beim Sichern fragt Hus mit einem erfundenen Refresh-Token nach. Lehnt er nur das ab, stimmt das Secret.
- Bietet er `offline_access` oder `groups` an und erlaubt es Hus dann nicht, geht es noch einmal mit weniger,
  zuletzt ohne beides. Wozu es losging (Einladung, Verbinden, „Bist du es?“), reist mit. Ohne das eine fehlt nur
  der tägliche Abgleich, ohne das andere kennt Hus die Gruppen nicht, aber wer schon ein Konto hat, kommt herein.
- Von einem gesperrten Konto nennt Authelia nur noch die Kennung. Name, E-Mail und Gruppen bleiben dann, wie sie waren.
  Nennt er sonst etwas, nur keinen Namen, bleibt allein der Name stehen.
- Wechselt jemand den Anbieter, während sich jemand anmeldet, zählt die Anmeldung nicht: Dieselbe `sub` wäre
  beim neuen jemand Fremdes.

Das Profilbild holt der Server. Bei manchen Anbietern trägt jeder seine Adresse selbst ein, deshalb führt ein
Anbieter im Internet damit nicht ins Haus, auch nicht über eine Umleitung (`bild_abruf.ts`). Nach fünf
Megabyte ist Schluss, und die Anmeldung wartet höchstens zwei Sekunden darauf.

**Die Bremse gegen Passwortraten** (`passwort.ts`) zählt je Name und Absender: Wer nur den Namen kennt, sperrt
niemanden zu Hause aus. Dazu kommt eine höhere Grenze je Name von überall. Bei IPv6 aus dem Internet zählt der ganze
Anschluss (`absender.ts`).

**Woran es lag,** steht im Log und, wo jemand etwas tun kann, auch auf der Seite (`woran.ts`): „fetch failed“
allein hilft niemandem. Kommt ein Zertifikat von einer eigenen Stelle, führt der Satz zu `NODE_EXTRA_CA_CERTS`.
Benutzer und Passwort aus einer Adresse kommen dabei nie mit.

**Kinder** erkennt Hus an ihrer Gruppe beim Anbieter, und sie bleiben es, auch wenn die
Einladung mehr sagt. Nennt er keine Gruppen, obwohl eine für Kinder eingestellt ist, fängt man
als Kind an: Zu wenig zu dürfen fällt auf, zu viel nicht. War er nur gestört, bittet Hus um
einen neuen Versuch.

**Ein Bildschirm an der Wand** hat die Rolle „Anzeige“. Ein eigenes Konto bekommt er [per Einmalcode, mit Passwort oder über einen Anbieter](installation.md#ein-bildschirm-an-der-wand).
`lib/server/bildschirmcode.ts` hält die acht Ziffern fünf Minuten im Speicher. Ein Erwachsener bestätigt den Code an der Adresse des Tablets.
Der Browser mit dem passenden Cookie hat dann eine Minute Zeit, seine Sitzung abzuholen. Das Konto entsteht mit der Bestätigung.
Nach Verlust der Sitzung entfernt ein Erwachsener das alte Code-Konto und verbindet das Gerät neu.
Die Einladung für eine Anzeige lässt sich nur lokal einlösen. Der Server übernimmt die Rolle aus der Einladung. Eine Anzeige bleibt auch nach Passwortwechsel oder Entfernung und Wiederaufnahme eine Anzeige.
Die Lesewege stehen in `hooks.server.ts` (`ANZEIGE`). Der Bildschirm bekommt
statt des ganzen Hauses, was `lib/server/fuer_die_wand.ts` durchlässt, auch in den Änderungen danach. Beides sind Listen von dem, was geht. Etwas Neues ist für ihn also zu, bis es jemand einträgt.

Die Auswahl pro Konto liegt unter `anzeige:<id>` in der Tabelle `einstellung`. Fehlt sie, bleibt der bisherige Küchenmonitor erhalten.
Neue Konten bekommen immer eine eigene Auswahl ohne Personen und Schaltrechte. Die Einrichtung zum Herunterladen enthält sie nicht.
Nach dem Sichern schließt Hus die Ereignisströme dieses Kontos. Beim Wiederverbinden liest der Server die Auswahl neu.

Nur `POST /wand/schalten` erlaubt der Anzeige Aufträge. `lib/server/anzeigen.ts` prüft bei jedem Tipp Ansicht, Etage,
Nachtzeit, Gerät und erlaubten Befehl. Danach gelten die Reihenfolge und die Schutzregeln der normalen Schaltwege.
Andere Wege zum Schalten bleiben für die Rolle gesperrt.

**Wer unterwegs ist,** erfährt er nur von Personen, die der Haushalt dafür nennt (`lib/server/unterwegs.ts`), mit `/wand/daten`, ohne Namen und Entity. Die Bilder holt Hus unter `/wand/bild/<nr>` aus Home Assistant, sein Token und
der Weg dorthin bleiben auf dem Server. Ort und Zeit rechnet `lib/unterwegs.ts` aus dem Verlauf: `last_changed` beginnt nach jedem Neustart von Home Assistant neu.

Unter **Einstellungen › Bildschirme** bearbeiten Erwachsene `auto`, `muell` und `unterwegs` aus der [Einrichtung](einrichtung.md#nur-für-einen-bildschirm-an-der-wand).
`lib/server/bildschirme.ts` prüft die Auswahl beim Sichern gegen die Quellen aus Home Assistant und den Stand beim Öffnen.
Die Vorschau unter `/einstellungen/bildschirme/bild/<id>` ist nur für Erwachsene. Die Wand bekommt eine Nummer und eine Kennung, die zur Person und zum Bild passen muss.
Nach Änderungen verwirft die offene Wand alte Daten und fragt neu. Eine verspätete Antwort darf weder einen alten Preis noch Bild oder Ort einer entfernten Person zurückbringen.

Auch ein unbeaufsichtigter Bildschirm muss nach einem Ausfall wieder zu `/wand` finden.

- Hus fragt den Anbieter vorher, ob er antwortet. Sonst stünde dort die Fehlerseite des Browsers, und von der kommt niemand zurück.
- Kann er Geräte ohne Eingabe anmelden (`OIDC_ANZEIGE_FLOW`), geht es zuerst dorthin.
- Dass es um einen Bildschirm geht, merkt sich ein eigenes Cookie (`hus_wand`). State und Ziel gelten nur zehn Minuten.
- Jeder Fehler auf diesem Weg lädt nach einer halben Minute neu, auch wenn die Datenbank noch hochfährt.
- Auf der Seite selbst: neu laden, wenn die Sitzung endet, eine neue Fassung da ist, die Skripte nicht ankamen oder das Zeichnen scheitert. Ein stehen gebliebenes
  „Alles zu“ wäre schlimmer als gar keins. Kommt eine Viertelstunde lang nichts Neues, verschwinden Temperaturen und Wetter,
  und genauso oft schickt der Server das ganze Haus noch einmal.
- Was beim Anbieter selbst hängen bleibt, sieht Hus nicht. Dagegen hilft nur ein Programm auf dem Rechner dahinter ([installation.md](installation.md#ein-bildschirm-an-der-wand)).

Eine Person ist beim Anbieter `issuer` **und** `sub`. Unter einem anderen Anbieter wäre
dieselbe `sub` jemand Fremdes. Ein vorhandenes Konto verbindet man mit einem Beleg, der
zehn Minuten, einmal und nur für diese Person gilt.

## Sicherung (Dienst `sicherung` in `docker/docker-compose.yml`)

Er sichert nachts und spielt zurück. Sein Programm steht ganz in der Compose-Datei, damit zum Installieren eine Datei
genügt. Es ist dasselbe wie in [Pleje](https://github.com/bryggers/pleje/blob/main/app/werkzeuge/sicherung.sh), mit einer
Zeile mehr: Was in `BEIM_ZURUECKSPIELEN` steht, läuft über den alten Stand, bevor er gilt. Scheitert es, bleibt alles, wie es war.

**In Hus endet dabei jede Sitzung,** und offene Einladungen und Links für ein neues Passwort gelten nicht mehr. Käme nach
einem verlorenen Handy der Stand von gestern zurück, wäre es sonst wieder angemeldet, und dahinter hängt eine Haustür. Entfernte
Personen, Rollen und Face ID kommen dagegen zurück wie damals: Welcher Stand davon der richtige ist, weiß nur der Haushalt.

**Token, Client-Secret und Refresh-Tokens stehen im Klartext in der Datenbank,** also auch in jeder Sicherung. Hus braucht sie nach
einem Neustart, ohne dass jemand etwas eintippt. Verschlüsselt läge der Schlüssel dazu gleich daneben. Schützen lassen sich deshalb
nur die Dateien ([installation.md](installation.md#was-in-einer-sicherung-steckt)). Sitzungen, Schlüssel für Programme und Links
stehen nur als Hash da, Passwörter mit Argon2id.

## In Home Assistant (`lib/server/ingress.ts`, `lib/pfad.ts`)

Als App läuft Hus hinter Ingress, unter `/api/hassio_ingress/<token>/`. Wer davorsitzt,
sagt Home Assistant in Kopfzeilen. Hus glaubt sie nur, wenn die Verbindung vom Supervisor
kommt, geprüft am Socket und nicht an einer Kopfzeile. Hat der keine Adresse mehr, weil die
Gegenseite gleich wieder aufgelegt hat, ist es niemand Vertrautes. Jede Adresse in der
Oberfläche läuft über `pfad()`, sonst zeigt sie dort ins Leere.

Ob eine Anfrage von derselben Seite kommt, sagt hier am besten der Browser selbst
(`Sec-Fetch-Site`). Ohne ihn zählt der Name, den Home Assistant weitergibt. Manche Proxys davor
lassen den Port weg oder nennen nur einen inneren Namen.

Wer in Home Assistant nur zusehen darf, kommt nicht herein: Hus schaltet mit dem Zugang des
Supervisors, und damit dürfte er plötzlich mehr als dort. Das erste Konto entsteht nur dort:
Der Port steht im selben Netz auch jedem anderen Container offen.

Bestätigen muss etwas nur, wer auch draußen einen Zugang hat, mit dem Passwort. Wer keins hat,
sondern Face ID unter der direkten Adresse oder ein Konto beim Anbieter, kann es nur dort:
Beides lässt sich in Home Assistant nicht einbetten. Wer Hus allein in Home Assistant benutzt,
hat nichts Weiteres, was er zeigen könnte.
