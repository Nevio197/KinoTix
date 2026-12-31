# Together auf iPhone und Samsung TV

Am 31. Dezember 2026 liefen der iPhone-SE-Simulator mit AVPlayer und das entpackte Samsung-Widget in Chromium auf demselben Mac. Die Testkonten waren getrennt. Die Abstimmung, der Raum und die Zeitabfragen nutzten den bereitgestellten Dienst. Die lokale Testumgebung lieferte jedem Gerät eine eigene synthetische Videodatei. Für HLS-Tests blieben am iPhone vorübergehend Segmente aus. Es gab weder einen physischen Fernseher noch eine Messung des Schalls oder der Bildausgabe eines Displays. Die Prüfung über verschiedene Netze steht im [Desktop-Bericht](../README.md).

## Auswahlrunde und Wiedergabe

Beim ersten Versuch mit iPhone 0.3.2 und Samsung 0.4.3 funktionierten die privaten Stimmen und die gemeinsame MP4-Wiedergabe. In der HLS-Variante erkannte das iPhone die Videospur nicht, obwohl der Player ein Bildformat meldete. Der Countdown war deshalb blockiert. Diesen Fehlversuch gibt es nicht als Messreihe einer laufenden Wiedergabe.

Mit 0.3.3 und 0.4.4 liefen beide Varianten. Bei MP4 pausierte der Gast, das iPhone sprang von 3,937 auf 23 Sekunden, anschließend ging es weiter. Der Sprung wurde auf der TV-Seite 408 ms später sichtbar. In der ersten HLS-Wiederholung lief die Raumuhr nach dem letzten abspielbaren Bild noch 2,258 Sekunden weiter. Das iPhone übersprang diesen Abschnitt. Die nächste Version meldete den Stillstand früher, die letzte nutzte zusätzlich den serverseitig geprüften Zeitpunkt.

| Dateien | Paare während stabiler Wiedergabe | Median | 95. Perzentil | Maximum | Maximum in der Pause | Maximum im gesamten Lauf | Paare über 1 s im gesamten Lauf |
|---|---:|---:|---:|---:|---:|---:|---:|
| [01 MP4](01-basic.json) | 83 | 273 ms | 414 ms | 427 ms | 0 ms | 19.068 ms | 4 von 209 |
| [02 MP4](02-basic.json) | 84 | 148 ms | 249 ms | 264 ms | 1 ms | 19.063 ms | 5 von 210 |
| [02 HLS](02-hls.json) | 147 | 54 ms | 226 ms | 286 ms | 2.258 ms | 2.785 ms | 54 von 277 |
| [03 HLS](03-hls.json) | 143 | 109 ms | 260 ms | 284 ms | 676 ms | 1.218 ms | 3 von 271 |
| [04 HLS](04-hls.json) | 142 | 57 ms | 127 ms | 133 ms | 0 ms | 1.158 ms | 2 von 270 |

Beim letzten Versuch meldete das iPhone 5,826959314 Sekunden mit der aktuellen Raumrevision. Die Antwort kam nach 59 ms und bestätigte genau diese Position. Bis der TV die Pause erhielt, lief er weiter. Er korrigierte das zuletzt beobachtete Bild von 6,917 auf 5,750 Sekunden zurück. Damit wiederholten sich **rund 1,17 Sekunden am TV**. Auf dem iPhone blieb die Bildfolge durchgehend aufsteigend. Das letzte dort vor dem Stillstand gelesene Bild lag bei 5,792 Sekunden, das nächste bei 5,917 Sekunden. Trotz gleicher Playerposition bis auf weniger als eine Millisekunde lagen die letzten Bildzeitstempel in der Pause somit **rund 42 ms** auseinander. Die ersten bewegten Bildproben nach Wiederaufnahme kamen am TV 182 ms und am iPhone 249 ms nach dem vereinbarten Zeitpunkt.

## Nachrechnen

Das [Vergleichsskript](../../../scripts/compare-ios-tv.cjs) liest nur die relativen Messwerte dieses Verzeichnisses. Null ist der geplante Startzeitpunkt, berechnet als Median aus 36 Abfragen während des Countdowns. Für jede TV-Probe sucht das Skript die nächste iPhone-Probe im überlappenden Zeitraum mit höchstens 65 ms Abstand. Die Tabelle verwendet den direkten Unterschied der Playerpositionen, ohne rechnerische Anpassung. Das Skript meldet zusätzlich nur einmal verwendete iPhone-Proben, bei denen beide Player aktiv waren und die gleiche Raumrevision hatten. In Lauf 04 erfüllen alle 142 Paare der beiden Spielabschnitte diese engere Bedingung.

Die Zeitfenster sind in Sekunden ab Start angegeben, jeweils einschließlich Anfang und ohne Endpunkt. Bei MP4 umfasst die Spielzeit 1 bis 3,8 und 14 bis 18,75, die Pause 5,5 bis 6,9 und 8,5 bis 9,8. Bei HLS umfasst die Spielzeit 1 bis 5,5 und 16 bis 24,75, die Pufferpause 9,5 bis 10,5 in Lauf 02 und 8 bis 9 in Lauf 03 und 04. Alle übrigen Proben zählen zum Gesamtwert und separat zu den Übergängen. Bei HLS 04 wurde zusätzlich die Bildzeit aus AVPlayerItemVideoOutput und dem Browser-Videoframe ausgelesen. Bei einem stehenden Player kann der letzte Bildwert älter als die letzte Zeitabfrage sein.

```sh
node scripts/compare-ios-tv.cjs
```
