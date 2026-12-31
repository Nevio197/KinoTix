# Together im Internet unter Windows und macOS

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

Aus dem Projektverzeichnis lassen sich alle drei Läufe ohne Konto und Internet erneut auswerten.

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
