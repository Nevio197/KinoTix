# Together im Internet unter Windows und macOS

Am 31. Dezember 2026 liefen zwei eigenständige Electron-Player aus den gepackten Anwendungen mit unterschiedlichen temporären Konten. Der Mac mit Apple Silicon war Gastgeber und der Windows-x64-Rechner bei GitHub Actions Gast. Beide nutzten ihre eigene lokale Kopie des KinoTix-Startvideos über den normalen Videoplayer. Die Tests starteten mit vorbereiteten Anmeldesitzungen und bedienten die Oberfläche per Skript. Authentifizierung, Raumzustand und Zeitstempel kamen über HTTPS vom bereitgestellten Dienst. Die Medien blieben auf den Geräten.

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
