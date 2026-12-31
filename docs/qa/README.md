# Together im Internet unter Windows und macOS

Der ergänzende [Gruppentest mit allen fünf Plattformen](gruppe/README.md) vergleicht jeweils vier gleichzeitig laufende Player im selben Raum.

Am 31. Dezember 2026 liefen zwei eigenständige Electron-Player aus den gepackten Anwendungen mit unterschiedlichen temporären Konten. Der Mac mit Apple Silicon war Gastgeber und der Windows-x64-Rechner bei GitHub Actions Gast. Beide nutzten in den ersten drei Läufen ihre eigene lokale Kopie des KinoTix-Startvideos, ab dem vierten Lauf ein nummeriertes Testvideo. Die Tests starteten mit vorbereiteten Anmeldesitzungen und bedienten die Oberfläche per Skript. Authentifizierung, Raumzustand und Zeitstempel kamen über HTTPS vom bereitgestellten Dienst. Die Medien blieben auf den Geräten.

| Durchlauf | Stabile Paare | Median | 95. Perzentil | Maximum | Unkorrigiertes stabiles Maximum | Während absichtlicher Störung |
|---|---:|---:|---:|---:|---:|---:|
| [Erster Test](https://github.com/Nevio197/KinoTix/actions/runs/53013891943) | 54 | 37 ms | 193 ms | 207 ms | 227 ms | 17,508 s |
| [Erholung länger beobachtet](https://github.com/Nevio197/KinoTix/actions/runs/53015467028) | 123 | 34 ms | 93 ms | 100 ms | 84 ms | 17,796 s |
| [0.5.0 mit erneuter Prüfung im Wartezimmer](https://github.com/Nevio197/KinoTix/actions/runs/53018373435) | 126 | 90 ms | 237 ms | 254 ms | 299 ms | 17,788 s |

## Versuchsablauf

Der [Test](../../scripts/room-pair.electron.cjs) wartet auf zwei bestätigte Quellen. Nach dem Countdown pausiert der Gast. Der Gastgeber springt auf 16 Sekunden. Der Gast setzt fort. Der Gastgeber sperrt die Steuerung und ein Gastbefehl wird abgewiesen. Anschließend unterbindet der Test die Raumabfragen des Gastes für gut drei Sekunden. Der Gastgeber springt währenddessen auf Sekunde 3 zurück. Der Gast holt nach dem Verbindungsaufbau den aktuellen Zustand nach und übernimmt beim Austritt des Gastgebers. Die Störung betrifft die Raumverbindung. Die lokale Videodatei bleibt lesbar.

Im dritten Lauf kamen 267 Positionsmessungen und 1.151 Videoframes vom Mac sowie 271 Messungen und 1.104 Frames vom Windows-Rechner. Aus 264 zugeordneten Paaren blieben 116 laufende und 10 pausierte Paare im stabilen Abschnitt. 73 davon lagen nach der Wiederverbindung. Einschließlich der Sprungübergänge lag die unkorrigierte Differenz bei noch als online gemeldeten Clients kurzzeitig bei bis zu 15,345 Sekunden. Über alle Paare einschließlich Ausfall lag der ungefilterte Median bei 0,109 Sekunden und das 95. Perzentil bei 16,574 Sekunden.

## Auswertung

Die Dateien enthalten relative Zeiten und numerische Messwerte. Für beide Clients wurde derselbe Zeitpunkt abgezogen. `ms + delta` ergibt die geschätzte Raumzeit. `pos` ist die tatsächliche Abspielposition des Videos. `rev` ist die Revision des Raums und `at` der Serverzeitpunkt des neuen Zustands. Die Uhrkorrektur verwendet bevorzugt Anfragen mit niedriger Laufzeit.

Das [Vergleichsskript](../../scripts/compare-rooms.cjs) verwendet Messpunkte nur einmal und lässt höchstens 80 ms Abstand zwischen zwei Messzeitpunkten zu. Der frühere Messpunkt wird um die verstrichene Zeit mit der gemessenen Abspielgeschwindigkeit fortgeschrieben. Ein pausierter Player bleibt stehen. Stabil heißt gleiche Revision, beide verbunden und auf beiden Seiten mindestens 1,5 Sekunden seit beobachtetem Wechsel, Wiederverbindung und Startzeitpunkt. Die Tabelle nennt zusätzlich die unkorrigierten Abstände.

Aus dem Projektverzeichnis lassen sich die ersten drei Läufe ohne Konto und Internet erneut auswerten. Die Befehle für die längeren Versuche stehen jeweils unter dem Ergebnis.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-1.json docs/qa/windows-1.json
node scripts/compare-rooms.cjs docs/qa/mac-2.json docs/qa/windows-2.json
node scripts/compare-rooms.cjs docs/qa/mac-3.json docs/qa/windows-3.json
```

## Zehn Minuten mit nummerierten Videobildern

Im [vierten Lauf](https://github.com/Nevio197/KinoTix/actions/runs/53021221008) nutzten beide Rechner die App-Archive aus den öffentlich von 0.4.11 auf 0.5.0 aktualisierten Installationen. Die Testprozesse luden die Archive mit derselben Electron-Version wie KinoTix. Ein [selbst erzeugtes Video](https://github.com/Nevio197/KinoTix/blob/41d98fe0eb167665d7503beb40cd2acbb4a7ee2b/scripts/generate-clock.cjs) trug in jedem Bild eine 14-Bit-Nummer und zwei Kontrollfelder. Der [Messablauf](https://github.com/Nevio197/KinoTix/blob/41d98fe0eb167665d7503beb40cd2acbb4a7ee2b/scripts/room-pair.electron.cjs) las die Streifen direkt aus dem dekodierten H.264-Bild im Videoelement. Das 640 × 360 Pixel große Video läuft mit 24 Bildern pro Sekunde. Es enthält keine Tonspur. Beide Geräte hielten eine eigene Datei vor.

Der Mac erfasste 2.540 Bildnummern, Windows 2.554. Alle Kontrollfelder waren lesbar. Aus 1.686 Messpaaren erfüllten 1.568 die obige Bedingung für die stabile Phase, darunter 1.556 während laufender Wiedergabe. Die längere Beobachtung nach der Wiederverbindung umfasste 598 Sekunden. Ein direktes Bildpaar kann durch die Messzeitpunkte allein bis zu 80 ms Abstand haben.

| Vergleich nach dem Einpendeln | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 12 ms | 19 ms | 111 ms |
| Bildnummer mit Zeitkorrektur | 35 ms | 74 ms | 118 ms |
| Bildnummer ohne Zeitkorrektur | 42 ms | 125 ms | 167 ms |
| Bildnummer nach Wiederverbindung, 1.515 stabile Paare mit Zeitkorrektur | 35 ms | 73 ms | 89 ms |

Der kombinierte Ausfall und Rücksprung erzeugte kurzzeitig bis zu 17,667 Sekunden Bildunterschied. Über alle Messungen nach noch als online gemeldeten Antworten einschließlich Sprüngen lag das unkorrigierte Bildmaximum bei 708 ms. Die Zahlen beziehen sich auf die beiden Testumgebungen. Sie messen weder die physische Ausgabe der Monitore noch Lautsprecherlatenz oder die Unterbrechungen bei unterschiedlich langsamen Videoanbietern.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-4.json docs/qa/windows-4.json
node scripts/compare-rooms.cjs docs/qa/mac-4.json docs/qa/windows-4.json --pictures
```

Die Dateien enthalten ausschließlich relative Zeitstempel, Abspielzustände, Bildnummern und numerische Messwerte. Im Bildmodus ist die Position die Nummer `pic` geteilt durch 24. Im normalen Modus bleibt sie die vom Player gemeldete Zeit `pos`.

## Auswahlrunde und Wiedergabe mit den öffentlichen Updates auf 0.5.1

Im [fünften Lauf](https://github.com/Nevio197/KinoTix/actions/runs/53025224502) kamen die Programmarchive aus den tatsächlich von 0.5.0 auf 0.5.1 aktualisierten Installationen zum Einsatz. Im [automatisierten Ablauf](https://github.com/Nevio197/KinoTix/blob/94aa2e80c5b8fa5b4443468f5ce5f86382976b58/scripts/room-pair.electron.cjs) eröffnete die Mac-App über die Schaltfläche eine Auswahlrunde. Der Gast trat unter Windows per Einladungslink im Eingabefeld bei. Die Pfeiltasten lösten die Abstimmung aus. Nur ein Film war auf beiden Seiten vorhanden. Das Ja des Macs blieb verborgen. Windows stellte den Film zurück, wechselte zur Startseite und öffnete die Runde erneut. „Später“ blieb erhalten. Erst das zweite Ja erzeugte den Treffer, von dem der Gast beide Player zur Quellenprüfung führte.

Nach dem Countdown liefen die gleichen Steuerungs- und Ausfallprüfungen wie im vierten Lauf. Ein gesperrter Gastbefehl wurde abgewiesen. Nach Rücksprung und Wiederverbindung lief die Messung noch 609,8 Sekunden. Beim Verlassen des Macs wurde der Windows-Gast zum Gastgeber. Die Zeitmessung las auf dem Mac 2.549 von 2.549 Bildnummern, auf Windows 2.550 von 2.551. Einmal war beim Sprung im Windows-Player gerade kein Bild verfügbar. Insgesamt gab es 1.525 Paare, davon 1.407 stabil. 1.398 stabile Paare lagen in laufender Wiedergabe, neun in Pausen.

| Vergleich nach dem Einpendeln | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 2 ms | 9 ms | 31 ms |
| Bildnummer mit Zeitkorrektur | 56 ms | 91 ms | 113 ms |
| Bildnummer ohne Zeitkorrektur | 42 ms | 125 ms | 167 ms |
| Nach Wiederverbindung, 1.355 stabile Bildpaare mit Zeitkorrektur | 58 ms | 91 ms | 113 ms |

Der beobachtete ungefilterte Abstand zwischen den Bildern erreichte während des absichtlichen Ausfalls und Rücksprungs 17,833 Sekunden. Während des Sprungübergangs betrug der Abstand bei noch als online gemeldeten Antworten bis zu 14,875 Sekunden. Beide Größen beziehen sich auf die absichtliche Änderung der Position während des laufenden Tests. Der größte Abstand der Abfragezeitpunkte stabiler Paare war 79,9 ms.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-5.json docs/qa/windows-5.json
node scripts/compare-rooms.cjs docs/qa/mac-5.json docs/qa/windows-5.json --pictures
```

## Windows wartet auf ein HLS-Segment in 0.5.2

Im [sechsten Lauf](https://github.com/Nevio197/KinoTix/actions/runs/53029133411) aktualisierten beide Installationen selbstständig von 0.5.1 auf 0.5.2. Der Mac öffnete die MP4-Datei. Windows öffnete dasselbe nummerierte Video als HLS mit echten MPEG-TS-Segmenten über den [lokalen Testserver im Player](https://github.com/Nevio197/KinoTix/blob/7f2877cfd454ef6143acf7d356b667a562af7ede/scripts/room-pair.electron.cjs). Die Testlogik hielt ab dem fünften Segment die Antwort zurück. Sie gab sie 4,7 Sekunden nach Überschreiten von 7,5 Sekunden Abspielposition wieder frei. Der Windows-Player meldete die Pufferpause bei 7,9 Sekunden einmal und nahm sie einmal zurück. Der Mac hielt an und beide setzten gemeinsam fort.

Zur Auswahl, zurückgestellten Stimme, Wiederaufnahme und gegenseitigen Zustimmung kamen die Gastpause ab Sekunde 17, der Sprung auf Sekunde 25 im pausierten Zustand, die Sperre und ein abgewiesener Gastbefehl. Bei einer 3,35 Sekunden langen Unterbrechung der Raumverbindung des Gastes sprang der Gastgeber von über 35 Sekunden auf Sekunde 3. Die Messung nach Wiederverbindung lief weitere 610,4 Sekunden. Zum Schluss übernahm Windows die Gastgeberrolle.

Auf dem Mac waren alle 2.770 Bildnummern lesbar, auf Windows alle 2.763. Von 1.856 Bildpaaren erfüllten 1.701 die Kriterien für die stabile Phase. Davon entfielen 1.666 auf laufende Wiedergabe und 35 auf Pausen.

| Vergleich nach dem Einpendeln | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 2 ms | 31 ms | 814 ms |
| Bildnummer mit Zeitkorrektur | 57 ms | 90 ms | 875 ms |
| Bildnummer ohne Zeitkorrektur | 42 ms | 125 ms | 875 ms |
| Laufende Wiedergabe, Bildnummer mit Zeitkorrektur | 57 ms | 89 ms | 768 ms |
| Nach Wiederverbindung, 1.472 stabile Bildpaare mit Zeitkorrektur | 59 ms | 89 ms | 108 ms |

Der größte Abstand im eingependelten Zustand trat bei der Pufferpause auf. Während des absichtlichen Ausfalls und Rücksprungs lag der ungefilterte Abstand bei bis zu 32,75 Sekunden. Bei noch als online gemeldeten Antworten einschließlich Sprüngen waren es bis zu 8,083 Sekunden.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-6.json docs/qa/windows-6.json
node scripts/compare-rooms.cjs docs/qa/mac-6.json docs/qa/windows-6.json --pictures
```

## Dauerhafter Ausfall der ersten Quelle in 0.5.3

Im [siebten Lauf](https://github.com/Nevio197/KinoTix/actions/runs/53031543804) luden die installierten Versionen 0.5.2 über ihre jeweiligen öffentlichen Kanäle die 0.5.3. Für [Film-Match und Together](https://github.com/Nevio197/KinoTix/blob/dc95ce770c0094fb8b90705f3ba4d7a566cc6c23/scripts/room-pair.electron.cjs) liefen die Programmarchive der aktualisierten Installationen. Der Windows-Gast stellte den gemeinsamen Film per Tastatur zurück und öffnete die Runde erneut. Anschließend wurde die lokale Testdatei zweimal entfernt. Ohne die Datei kam weder eine Ja-Stimme noch der Aufruf des Treffers durch. Nach der Rückkehr der Datei gelang jeweils die zuvor gesperrte Aktion.

Der Gastgeber am Mac erhielt aus der eigenen HLS-Quelle ab dem fünften Segment keine Daten mehr. Der Gast unter Windows verwendete seine eigene MP4-Datei. Der Mac meldete bei 7,9 Sekunden die Pufferpause und Windows hielt an. 12,791 Sekunden nach Überschreiten der Testmarke bei 7,5 Sekunden stand die Ersatzdatei auf dem Mac an der gemeinsamen Position bereit. Die Wiedergabe lief auf beiden Rechnern weiter. Die erste Quelle blieb bis zur sichtbaren Positionierung der zweiten gesperrt. Anschließend folgten Pause, Sprung, Fortsetzen und Sperren. Ein unzulässiger Gastbefehl wurde abgewiesen. Während die Raumverbindung des Gastes getrennt war, sprang der Gastgeber zurück. Am Ende übernahm Windows die Gastgeberrolle.

Die Kontrolle las auf dem Mac 2.832 von 2.833 Bildnummern. Beim Quellenwechsel war der Decoder einmal mit der Positionierung beschäftigt. 118 ms nach dieser Stichprobe war Bild 204 der Ersatzdatei bei Sekunde 8,514 lesbar. Auf Windows waren 2.827 von 2.829 Bildnummern messbar. Die zwei fehlenden Messungen fielen auf das Springen zur Sekunde 25 und den Abgleich bei der Rückkehr ins Netz. Die tatsächliche Bildschirmdarstellung zwischen den Stichproben bleibt unbekannt.

| Vergleich nach dem Einpendeln | Messpaare | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 1.685 | 5 ms | 100 ms | 623 ms |
| Dekodierte Bilder mit Zeitkorrektur | 1.684 | 38 ms | 124 ms | 667 ms |
| Dekodierte Bilder ohne Zeitkorrektur | 1.684 | 42 ms | 167 ms | 667 ms |
| Nur während der Wiedergabe mit Zeitkorrektur | 1.587 | 37 ms | 113 ms | 606 ms |
| Nach Wiederverbindung mit Zeitkorrektur | 1.390 | 34 ms | 74 ms | 98 ms |

Der größte eingependelte Abstand entfiel auf das Standbild während der Pufferpause. Der ungefilterte Spitzenwert über alle 1.838 Bildpaare lag beim absichtlichen Rücksprung während des Ausfalls bei 32,75 Sekunden. Bei noch als online gemeldeten Antworten einschließlich Sprüngen waren es bis zu 8,083 Sekunden. Die Sekundengrenze bezieht sich auf den eingependelten Zustand.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-7.json docs/qa/windows-7.json
node scripts/compare-rooms.cjs docs/qa/mac-7.json docs/qa/windows-7.json --pictures
node scripts/compare-rooms.cjs docs/qa/mac-7.json docs/qa/windows-7.json --pictures --wide
```

### Zeitliche Abdeckung der langen Läufe

In der langen Phase erfasst jeder Client ungefähr alle 255 ms ein Bild. Liegen beide Abtastungen um mehr als 80 ms versetzt, kann die Paarbildung für eine Weile ganz aussetzen, obwohl beide Messreihen weiterlaufen. Bei Lauf 7 beobachtete der Gast nach dem Netzverlust noch 610,056 Sekunden. Die größte zeitliche Lücke zwischen stabilen Paaren dieser Phase betrug im ursprünglichen Vergleich 50,328 Sekunden.

Als Gegenprobe erlaubt `--wide` bis zu 140 ms Abstand zwischen zwei Messzeitpunkten. Dabei bleiben Zeitkorrektur, einmalige Zuordnung, Wartezeit von 1,5 Sekunden und alle übrigen Kriterien unverändert. In jedem der vier langen Läufe betrug der größte zeitliche Abstand zwischen zwei so gebildeten stabilen Bildpaaren nach Wiederverbindung höchstens 514 ms. Die gemessenen Höchstwerte des Bildversatzes blieben in beiden Auswertungen gleich.

| Lauf | Stabile Bildpaare bis 80 ms | Stabile Bildpaare bis 140 ms | Größter Bildversatz | Stabile Zeitspanne nach Wiederverbindung bis 140 ms | Maximaler Versatz danach |
|---|---:|---:|---:|---:|---:|
| 4 | 1.568 | 2.408 | 118 ms | 608,5 s | 89 ms |
| 5 | 1.407 | 2.419 | 113 ms | 608,3 s | 113 ms |
| 6 | 1.701 | 2.589 | 875 ms | 608,8 s | 108 ms |
| 7 | 1.684 | 2.662 | 667 ms | 608,5 s | 98 ms |

## Zwei Folgen, Gastgeberwechsel und privater Abgleich in 0.5.3

Im [achten Lauf](https://github.com/Nevio197/KinoTix/actions/runs/53033600228) stammten beide Programmarchive aus direkten Updates von 0.4.11 auf 0.5.3. Beide Kataloge enthielten [zwei synthetische Folgen](https://github.com/Nevio197/KinoTix/blob/d62436314d2713d90dd3ecb98a137b84d0e239af/scripts/room-episodes.cjs) mit je 660 Sekunden Laufzeit. Die lokalen Kennungen und Dateinamen unterschieden sich. Die erste Windows-Quelle hatte dieselbe Länge und dasselbe nummerierte Bild wie die Mac-Quelle, war aber als andere Schnittfassung gekennzeichnet. Die App sperrte den Start, bis der Gast zur passenden Fassung wechselte. Bis zum Countdown blieben Abspielstand und Wrapped unverändert.

Der Mac verließ die laufende Folge. Windows übernahm und sperrte die Steuerung. Der zurückkehrende Mac holte die Wiedergabe auf und durfte den Film nicht steuern. Für Folge zwei prüften beide die Quelle erneut und beobachteten den Countdown. Windows pausierte, sprang auf Sekunde 42 und setzte fort. Während einer unterbrochenen Raumverbindung am Mac sprang Windows auf Sekunde 15. Am Ende gab Windows die Gastgeberrolle an den Mac zurück.

Alle 2.201 Messungen vom Mac und 2.224 von Windows lieferten eine lesbare Bildnummer. Von 2.170 Bildpaaren blieben 1.978 nach dem Einpendeln, davon 1.951 laufend und 27 pausiert.

| Vergleich nach dem Einpendeln | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 3 ms | 73 ms | 284 ms |
| Bildnummer mit Zeitkorrektur | 16 ms | 88 ms | 291 ms |
| Bildnummer ohne Zeitkorrektur | 42 ms | 125 ms | 292 ms |
| Nach Wiederverbindung, 1.771 stabile Bildpaare mit Zeitkorrektur | 15 ms | 41 ms | 60 ms |

Während des kombinierten Ausfalls und Rücksprungs waren die Bilder bis zu 32,458 Sekunden auseinander. Einschließlich der Sprungübergänge und Folgenwechsel erreichte der ungefilterte Abstand 34,958 Sekunden. Die stabile Messung nach Wiederverbindung deckte 209,5 Sekunden mit maximal 2,094 Sekunden zwischen zwei Paaren ab. Die Gegenprobe bis 140 ms ergab 1.977 stabile Paare mit höchstens 293 ms Bildversatz.

Der Windows-Client setzte den Statistikabgleich bei laufender Raumverbindung aus und übertrug anschließend die zurückgestellten Messungen. Der Jahresstand stieg von 294 Sekunden und fünf Folgen auf 537 Sekunden und sieben Folgen, die fünf Filme blieben unverändert. Zwei weitere Abgleiche erzeugten keine Doppelzählung. Der Mac des anderen Kontos bekam den Reiseplan nicht. Ein frischer Mac-Testclient mit dem Windows-Konto erhielt beim ersten Versuch unter hoher Systemlast die gespeicherte Startseite, Messungen und beide Planpositionen, die vollständige Prüfung des lokalen Pakets schlug jedoch fehl. Die genaue Ursache blieb offen. Zwei Wiederholungen mit je neuem Profil und neuen Datei-IDs bestätigten die Startseite samt ausgeblendeten Reihen, dieselben Wrapped-Summen und zwei lokal dekodierbare 360p-Folgen mit zusammen 1.320 Sekunden im Plan für sechs Stunden und 15 GB.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-8.json docs/qa/windows-8.json
node scripts/compare-rooms.cjs docs/qa/mac-8.json docs/qa/windows-8.json --pictures
node scripts/compare-rooms.cjs docs/qa/mac-8.json docs/qa/windows-8.json --pictures --wide
```

## Zurückgewiesene Tondatei und gemeinsames Anhalten in 0.5.4

Im [neunten Lauf](https://github.com/Nevio197/KinoTix/actions/runs/53037040757) arbeiteten die beiden Player nach dem Update von 0.5.3 auf 0.5.4. Der [Test im aktualisierten Programmarchiv](https://github.com/Nevio197/KinoTix/blob/97f11031ba9d5f0183897d54511359232cf70edd/scripts/room-pair.electron.cjs) begann mit der privaten Auswahlrunde. Der Gast unter Windows wählte zunächst „Später“, öffnete die Runde erneut und versuchte ein Ja bei fehlender Datei. Nach Wiederherstellung der Datei entstand der gemeinsame Treffer. Bei erneut entfernter Datei blieb dessen Start gesperrt.

Dann lag am selben Ort eine abspielbare, 660 Sekunden lange Tondatei ohne Videospur. Die Dauer stimmte exakt mit der des Films überein. Das Bild fehlte, der Gast blieb als nicht bereit gekennzeichnet und der Mac konnte den Countdown nicht starten. In einem ersten Versuch hatte die Teststeuerung den Player beim Wechsel selbst geschlossen und anschließend den zuvor sichtbaren Knopf im geschlossenen Player gesucht. Im erneuten Lauf blieb die App geöffnet. Nach dem Zurücklegen der Videodatei und „Quelle erneut prüfen“ sahen beide Player 640 × 360 Pixel. Bis zum Countdown erfolgte kein Schreibzugriff auf den persönlichen Wiedergabestand.

Auf dem Mac blieb das fünfte HLS-Segment aus. Der Abstand zwischen dem angehaltenen Videoplayer und der vom Server bestätigten Position betrug auf volle Millisekunden gerundet 0 ms. Der Windows-Gast wartete. 12,639 Sekunden nach Überschreiten der Testmarke bei 7,5 Sekunden war die MP4-Ersatzquelle an der gemeinsamen Position geladen. Erst nach der Positionierung und der sichtbaren Wiedergabe der Ersatzquelle gab der Test die ursprüngliche Quelle wieder frei. Es folgten die Gastpause, der Sprung auf Sekunde 25, die Fortsetzung durch den Gast und die Sperre. Während einer 3,35 Sekunden langen Unterbrechung der Raumverbindung am Gast sprang der Gastgeber zurück auf Sekunde drei.

Der Mac las alle 2.845 und Windows alle 2.846 Bildnummern. Die Player lieferten insgesamt 2.240 zugeordnete Bildpaare. Der Gast spielte noch bis mindestens 8,725 Sekunden, bevor die Pufferpause bei 7,894 Sekunden wirkte. Er wiederholte damit rund 0,83 Sekunden. Nach dem Anhalten blieb am Mac Bild 188 und am Gast Bild 189 sichtbar. Die beiden Player meldeten dieselbe Zeit. Der größte eingependelte Abstand entstand unmittelbar vor der Pufferpause, als das Bild des Mac bereits stand. Am Ende übernahm Windows die Gastgeberrolle und verließ den Raum geordnet.

| Vergleich nach dem Einpendeln | Messpaare | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 2.087 | 6 ms | 21 ms | 636 ms |
| Dekodierte Bilder mit Zeitkorrektur | 2.087 | 16 ms | 67 ms | 672 ms |
| Dekodierte Bilder ohne Zeitkorrektur | 2.087 | 42 ms | 83 ms | 750 ms |
| Nur während der Wiedergabe mit Zeitkorrektur | 1.979 | 16 ms | 72 ms | 672 ms |
| Pausen | 108 | 42 ms | 42 ms | 42 ms |
| Nach Wiederverbindung mit Zeitkorrektur | 1.777 | 15 ms | 35 ms | 55 ms |

Beim absichtlichen Rücksprung während des Ausfalls betrug der ungefilterte Abstand bis zu 32,917 Sekunden. Online einschließlich der Sprünge waren es bis zu 8,125 Sekunden. Im Standardvergleich mit 80 ms Toleranz entstand nach Wiederverbindung durch den Versatz der Abtastzeitpunkte eine 100,339 Sekunden lange Zuordnungslücke. Die Gegenprobe mit 140 ms Toleranz ergab insgesamt 2.681 stabile Bildpaare, davon 2.370 nach Wiederverbindung über 608,491 Sekunden. Die größte zeitliche Lücke dieser Phase betrug dann 514 ms. Beide Höchstwerte blieben gleich, 672 ms insgesamt und 55 ms nach dem Wiederverbinden.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-9.json docs/qa/windows-9.json
node scripts/compare-rooms.cjs docs/qa/mac-9.json docs/qa/windows-9.json --pictures
node scripts/compare-rooms.cjs docs/qa/mac-9.json docs/qa/windows-9.json --pictures --wide
```

## Zwei Kopien und Wiedereinstieg mit 0.5.5

Im [elften Durchlauf](https://github.com/Nevio197/KinoTix/actions/runs/53042083134) nutzten beide Player die öffentlichen Updates von 0.5.4 auf 0.5.5. Der [Ablauf](https://github.com/Nevio197/KinoTix/blob/6d0a302deea13e7cf5e9dc0cbbf5614c0ca2188a/scripts/room-pair.electron.cjs) verband zwei getrennte Konten über zwei Netze. Windows stellte den Vorschlag in Film-Match zurück, öffnete die Runde erneut und sah seine eigene Entscheidung. Ohne erreichbare Kopie war ein Ja gesperrt. Als nur der zweite Bibliothekseintrag wieder erreichbar war, erhielten beide ihren Treffer. Beim erneuten Entfernen blieb der Start über diesen Treffer gesperrt.

Nach dem Öffnen durch den Mac verweigerte der Raum die Bereitschaft der Windows-Quelle, die trotz gleicher Laufzeit nur Ton enthielt. Mit der reparierten Datei, erneuter Prüfung und einem weiteren Beitritt ins Wartezimmer wurden beide bereit. Der gemeinsame Countdown startete. Auf dem Mac fehlte danach das fünfte HLS-Segment. Der Server hielt bei 7,896 Sekunden an. Der Windows-Player lief bis mindestens 9,229 Sekunden weiter und wiederholte damit rund 1,33 Sekunden. Vom Überschreiten der Testmarke bei 7,5 Sekunden bis zur geladenen Ersatzquelle am Mac vergingen 12,641 Sekunden. Die MP4 erschien erst an der gemeinsamen Position.

Auf die Pause durch den Gast folgten Sprung auf Sekunde 25, Fortsetzen durch den Gast, Sperren der Steuerung und ein abgewiesener Gastbefehl. Während einer unterbrochenen Raumverbindung am Gast sprang der Gastgeber zurück auf Sekunde drei. Nach der Wiederverbindung liefen die Player noch gut zehn Minuten weiter. Anschließend übernahm der Windows-Gast den Raum. Alle 2.835 Bildnummern am Mac und 2.831 unter Windows waren lesbar. Die 1.883 zeitlich zugeordneten Paare enthalten auch Ausfall und Übergänge.

| Vergleich nach dem Einpendeln | Messpaare | Median | 95. Perzentil | Maximum |
|---|---:|---:|---:|---:|
| Playerposition mit Zeitkorrektur | 1.728 | 15 ms | 109 ms | 456 ms |
| Dekodierte Bilder mit Zeitkorrektur | 1.728 | 15 ms | 62 ms | 523 ms |
| Dekodierte Bilder ohne Zeitkorrektur | 1.728 | 42 ms | 125 ms | 583 ms |
| Laufendes Bild mit Zeitkorrektur | 1.633 | 15 ms | 67 ms | 523 ms |
| Pausen | 95 | 42 ms | 42 ms | 42 ms |
| Nach Wiederverbindung mit Zeitkorrektur | 1.431 | 13 ms | 37 ms | 53 ms |

Über den absichtlichen Rücksprung während des Ausfalls hinweg betrug die größte ungefilterte Differenz 32,792 Sekunden. Auch unmittelbar beim Wiederverbinden waren es noch bis zu 30,208 Sekunden. Diese Übergänge zählen nicht als eingependelte Wiedergabe. Bei der üblichen zeitlichen Zuordnung mit bis zu 80 ms Abstand entstand eine Zuordnungslücke von 66,206 Sekunden. Mit bis zu 140 ms Abstand ergaben sich 2.662 stabile Bildpaare mit 523 ms Maximum. Davon entfielen 2.366 auf 608,512 Sekunden nach Wiederverbindung. Die größte Zuordnungslücke dieser Phase betrug dann 514 ms und der größte Bildabstand 59 ms.

```sh
node scripts/compare-rooms.cjs docs/qa/mac-11.json docs/qa/windows-11.json
node scripts/compare-rooms.cjs docs/qa/mac-11.json docs/qa/windows-11.json --pictures
node scripts/compare-rooms.cjs docs/qa/mac-11.json docs/qa/windows-11.json --pictures --wide
```
