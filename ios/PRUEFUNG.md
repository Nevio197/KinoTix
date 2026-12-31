# KinoTix für iPhone · Stand 31. Dezember 2026

## Patch 0.3.3 (10)

### Warum das iPhone im Warteraum blieb

Die Kombination aus iPhone 0.3.2 und Samsung 0.4.3 konnte mit zwei verschiedenen lokalen MP4-Dateien einen Film per Match auswählen und gemeinsam ansehen. In einer zweiten Runde gelang die gleiche Auswahl, doch das iPhone meldete den HLS-Stream vor dem Start als fehlend. Die ersten drei Segmente waren bereits ausgeliefert. Zum Zeitpunkt der fehlgeschlagenen Prüfung hatte der Player noch kein gesperrtes Segment angefordert. Der frühere Test der Pufferpause setzte erst nach der Vorbereitung des Players an und konnte diesen Fehler im Warteraum deshalb nicht erkennen.

Im Gegenversuch am echten AVPlayer meldete das geladene Objekt eine aktive Videospur, 640 × 360 Pixel und 72 Sekunden Dauer. Der separate Abruf der Dateispuren blieb bei HLS leer. Die bisherige Vorbereitung wies daraufhin das Video zurück. Die korrigierte Prüfung akzeptiert die aktive Videospur des geladenen Players und unterstützt weiterhin die Spurliste der Datei. Bei verzögerter Spurauswahl wartet sie bis zu zwölf weitere Prüfungen im Abstand von 85 ms. Die gleiche Prüfung wird erst nach der bisherigen Freigabe einer Vorschau angewendet. Die Auswahl der Trailer und die Prüfung lokaler Reisevideos bleiben unverändert.

Der isolierte Vergleich der ursprünglichen und der geänderten Vorbereitung mit AVPlayer unter macOS zeigte bei MP4 und HLS nun jeweils 72 Sekunden Dauer. Vorher scheiterte HLS. Eine reine Audiodatei im Format M4A wurde von beiden Versionen abgewiesen.

### iPhone und Samsung über den Raumdienst

Für den Vergleich dienten ein iPhone-SE-Simulator der dritten Generation mit iOS 27.0 und die Samsung-App 0.4.3 aus dem geprüften Widget in Chromium auf demselben Mac. Der iPhone-Test startet den nativen Player aus einer Testkopie der unveränderten App-Quellen und steuert die Aktionen über den App-Code. Am Fernseher übernimmt ein Testadapter die Tasten der Fernbedienung. Zwei getrennte Testkonten verwenden den echten Raumdienst im Internet. Jede Seite spielt eigenes synthetisches Material mit 72 Sekunden Laufzeit. Die gemeinsame Filmkennung dient ausschließlich der Auswahl. Dieser Aufbau prüft die beiden Clients, ihre Zeitkorrektur und den Raumdienst. Er misst weder zwei voneinander unabhängige Internetanschlüsse noch die Ausgabe auf physischer Hardware.

Die Messung verwendet die Medienzeit des AVPlayers und des Videoplayers im Browser. Die Ergebnisse sind erst nach der Auswertung auf ganze Millisekunden gerundet. Pro TV-Probe zählt die nach lokaler Systemuhr nächstliegende iPhone-Probe, höchstens 65 ms entfernt. Die Positionen werden weder interpoliert noch auf die Servervorgabe korrigiert. Null ist das geplante Ende des ersten Countdowns. Alle Angaben zum Abstand beschreiben den absoluten Unterschied der Filmpositionen in Millisekunden. P95 bezeichnet den Wert, den mindestens 95 Prozent der Paare einhalten.

Für den Test mit Fernbedienung lagen die vorab festgelegten Zeitfenster für laufende Wiedergabe bei 1,0 bis 3,8 und 14,0 bis 18,75 Sekunden. Die Pausenfenster lagen bei 5,5 bis 6,9 und 8,5 bis 9,8 Sekunden. Die übrigen Messpunkte schließen Start, Pause, Zeitsprung und Wiederanlauf ein.

| iPhone 0.3.2 mit Samsung 0.4.3, MP4 | Paare | Median | P95 | Maximum |
|---|---:|---:|---:|---:|
| Laufende Wiedergabe | 83 | 273 | 414 | 427 |
| Pausen | 30 | 0 | 0 | 0 |
| Übergänge | 96 | 184 | 566 | 19.068 |
| Gesamt ab Start | 209 | 181 | 516 | 19.068 |

209 von 210 möglichen Paaren waren auswertbar. Der größte Abstand der Abfragezeitpunkte betrug 51 ms. Während der Ersteinrichtung des Simulators war der Rechner stark ausgelastet. Alle vier Positionsunterschiede über einer Sekunde entfielen auf den bewusst ausgelösten Sprung von 3,932 auf 23,000 Sekunden. Das iPhone zeigte das Ziel 354 ms vor der ersten entsprechenden TV-Probe. Die zwischenzeitlichen 19,068 Sekunden beschreiben die Sprungweite. Beide Seiten hielten danach die Zielposition bis zur Fortsetzung.

### Erste Gegenprobe mit iPhone 0.3.3 und Samsung 0.4.4

Beide Filmauswahlen führten über den echten Raumdienst zu einem Treffer und zur gemeinsamen Wiedergabe. Die erste Runde verwendete lokale MP4-Dateien. Die zweite verwendete eine eigene lokale HLS-Testquelle am iPhone und eine davon unabhängige MP4-Datei am TV. HLS-Segmente ab Filmsekunde sechs blieben gesperrt, bis der Raum die Pufferpause bestätigte und anschließend mindestens drei Sekunden verstrichen waren.

| Messbereich im ersten Durchlauf von 0.3.3 | Paare | Median | P95 | Maximum |
|---|---:|---:|---:|---:|
| MP4, laufende Wiedergabe | 84 | 148 | 249 | 264 |
| MP4, Pausen | 30 | 1 | 1 | 1 |
| MP4, Übergänge | 96 | 145 | 19.063 | 19.063 |
| MP4, gesamt ab Start | 210 | 131 | 387 | 19.063 |
| HLS, laufende Wiedergabe | 147 | 54 | 226 | 286 |
| HLS, Pufferpause | 11 | 2.258 | 2.258 | 2.258 |
| HLS, Übergänge | 119 | 211 | 2.334 | 2.785 |
| HLS, gesamt ab Start | 277 | 70 | 2.258 | 2.785 |

Bei MP4 lagen 210 von 211 Probenpaaren innerhalb der Toleranz, der größte Zeitversatz der Abfragen betrug 64 ms. Die TV-Fernbedienung löste Pause und Fortsetzen aus. Beide Player zeigten in der Pause 3,937 Sekunden. Alle fünf Positionsunterschiede über einer Sekunde entfielen auf den bewusst ausgelösten Sprung auf Sekunde 23, den der Fernseher 408 ms nach dem iPhone erreichte.

Bei HLS lagen alle 277 Paare innerhalb der Toleranz, der größte Zeitversatz der Abfragen betrug 51 ms. Die Zeitfenster für laufende Wiedergabe waren 1,0 bis 5,5 und 16,0 bis 24,75 Sekunden. Die Pufferpause wurde zunächst bei 9,5 bis 10,5 Sekunden verglichen. Das iPhone stand nach 6,112 Sekunden bei 5,876 Sekunden Filmzeit. Die Raumantwort bestätigte die Pufferpause nach 8,240 Sekunden. Der Fernseher pausierte nach 8,759 Sekunden bei 8,134 Sekunden Filmzeit. Nach Freigabe der Segmente bei 11,344 Sekunden übersprang der Player am iPhone 2,258 Sekunden bis zum gemeinsamen Zeitanker. Die Player liefen nach 12,478 und 12,538 Sekunden wieder. Im letzten stabilen Zeitfenster betrug der höchste gemessene Unterschied 76 ms.

Die Lücke beim Wiederanlauf gab den Anlass, die Pufferpause bei einem bestätigten Stillstand früher zu melden und die genaue Filmzeit zusammen mit dem Stand der Raumsteuerung zu übermitteln. Die nachfolgenden Prüfungen beziehen sich auf diese Anpassung.

### Gegenproben mit früherer Meldung und gemeinsamer Filmposition

Bei laufender Wiedergabe meldet das iPhone einen bestätigten Stillstand frühestens nach 300 ms, falls der Player wartet oder der Puffer leer ist. Ohne diese Zusatzinformation wartet es mindestens 480 ms. Beim Anlaufen sowie nach einem Sprung lässt es bis zur Meldung mindestens 1,2 Sekunden Zeit. Jede tatsächliche Bewegung der Filmzeit setzt die Prüfung zurück. Die App erfasst die Position des Players und die Versionsnummer des Raumzustands im selben Moment.

Der Test mit der frühen Meldung lief zunächst am bisherigen Raumdienst und dem ersten Samsung-Paket 0.4.4. Anschließend wurde derselbe Test mit dem aktualisierten Raumdienst und dem endgültigen Samsung-Paket 0.4.4 wiederholt. Beide verwendeten die gleiche iPhone-Wiedergabelogik und einen neuen Film-Match. Für den Vergleich lagen die stabilen Zeitfenster weiterhin bei 1,0 bis 5,5 und 16,0 bis 24,75 Sekunden. Die Pause wurde wegen der früheren Erkennung vor beiden Versuchen auf 8,0 bis 9,0 Sekunden festgelegt. Die übrigen Messpaare ab dem geplanten Start bis zum Ende der gemeinsamen Messzeit zählen zu den Übergängen.

| HLS mit iPhone 0.3.3 und Samsung 0.4.4 | Paare | Median | P95 | Maximum |
|---|---:|---:|---:|---:|
| Bisheriger Dienst, laufende Wiedergabe | 143 | 109 | 260 | 284 |
| Bisheriger Dienst, Pufferpause | 11 | 676 | 676 | 676 |
| Bisheriger Dienst, Übergänge | 117 | 170 | 769 | 1.218 |
| Bisheriger Dienst, gesamt ab Start | 271 | 119 | 676 | 1.218 |
| Aktualisierter Dienst, laufende Wiedergabe | 142 | 57 | 127 | 133 |
| Aktualisierter Dienst, Pufferpause | 11 | 0 | 0 | 0 |
| Aktualisierter Dienst, Übergänge | 117 | 38 | 708 | 1.158 |
| Aktualisierter Dienst, gesamt ab Start | 270 | 49 | 147 | 1.158 |

Im ersten Vergleich blieben von der vorherigen Lücke von 2,258 Sekunden noch 676 ms. Das iPhone stand bei 5,880 Sekunden, der Raum bei 6,556 Sekunden. Alle 271 TV-Proben innerhalb der gemeinsamen Messzeit ließen sich zuordnen. Der höchste Zeitversatz der Abfragen betrug 52 ms.

Im letzten Vergleich übernahm der Raum die tatsächlich erreichte Position von 5,827 Sekunden. Alle 270 TV-Proben innerhalb der gemeinsamen Messzeit ließen sich zuordnen. Der höchste Zeitversatz der Abfragen betrug 57 ms. Bei den stabil laufenden Videos lag der Unterschied durchgehend unter einer Sekunde. Zwei Messpaare während der Störung lagen darüber. Der Fernseher hatte noch bis 6,985 Sekunden weitergespielt und korrigierte die Wiedergabe beim Eintreffen der Pause um 1,158 Sekunden zurück. Dieser kurze Rücksprung am TV war sichtbar an den Bildzeitstempeln. Beide Player hielten danach die gleiche Position.

| Ablauf im letzten Versuch | Zeit seit dem vorgesehenen Start |
|---|---:|
| Filmzeit am iPhone steht | 6,137 s |
| iPhone sendet die Pufferpause | 6,388 s |
| iPhone sieht die bestätigte Pause | 6,465 s |
| TV hält am gemeinsamen Zeitpunkt | 7,209 s |
| Testserver gibt die Segmente frei | 9,514 s |
| Erstes zurückgehaltenes Segment ausgeliefert | 9,600 s |
| iPhone meldet Ende der Pufferpause | 9,813 s |
| Geplanter gemeinsamer Wiederanlauf | 10,536 s |
| Erste fortgeschrittene Filmposition am TV | 10,718 s |
| Erste weitergelaufene Bildzeit am iPhone | 10,785 s |

Am iPhone wurden mit AVPlayerItemVideoOutput insgesamt 233 Zeitstempel neu gelieferter Videobilder erfasst. Das letzte erfasste Bild vor dem Stillstand lag am iPhone bei 5,792 Sekunden und das während der Pause angezeigte Bild des TV-Testclients bei 5,750 Sekunden. Der Unterschied der Bildzeitstempel betrug damit 42 ms, obwohl die Player dieselbe Filmposition meldeten. Die ersten vier danach lagen bei 5,917, 6,000, 6,083 und 6,167 Sekunden. Es gab in den erfassten Bildzeiten keinen Rücksprung. Die erste weitergelaufene Probe am iPhone lag 249 ms nach dem geplanten gemeinsamen Wiederanlauf und 67 ms nach der entsprechenden TV-Probe. Erfasst wurden Stichproben der dekodierten Bilder und der Browser-Wiedergabe. Aussagen zur Verzögerung von Displays oder Lautsprechern lassen sich daraus nicht ableiten.

### Lokale Regression

38 lokale Swift-Tests und die separat aktivierte Medienprüfung mit dem echten AVPlayer bestanden. Die neue Prüfung bestätigt, dass eine tatsächlich abspielbare, reine Tondatei keinen Filmstart erlaubt. Weitere Fälle decken Anlauf, Sprung, kurze Verzögerung, bestätigten Stillstand, die aktuelle Raumversion und den Ausschluss einer Episode als Vorschau ab. Der HLS-Test durchläuft jetzt die Prüfung im Warteraum und übergibt denselben vorbereiteten AVPlayer an die Wiedergabe. Erst danach überprüft er die Pufferpause beim Ausbleiben des vierten Segments. Der frühere reine iPhone-Paartest und der Abruf von Internettrailern wurden für diesen Patch nicht wiederholt.

### Pakete und Aktualisierung

Die freigegebene Simulator-App 0.3.2 (9) und die neue 0.3.3 (10) wurden direkt aus den beiden ZIPs entpackt. Die Prüfroutine verglich alle entpackten Dateien mit den jeweiligen Paketen. Nach dem ersten Start mit synthetischen Testdaten wurde 0.3.3 ohne Deinstallation installiert. Beide Startansichten zeigten den Testfilm und die Fortsetzung. Alle 14 lokalen Videoeinträge waren weiterhin erreichbar. Die Dateiprüfsummen, die Filmkennung, 12,5 Sekunden Fortschritt, die Merkliste mit einem Eintrag, ein Zusatzprofil, die Startseitenreihenfolge, der Reiseplan und drei Wrapped-Ereignisse stimmten überein.

Nach der ZIP-Prüfung bestanden neun lokale Oberflächentests im Debug-Build aus demselben Quellstand. Sie deckten unter anderem Profile, Einladungen, Suche, Filmreihen, Reiseplanung, Wiedergabe und Wrapped ab. Der Player setzte bei 12,5 Sekunden fort und speicherte 20,195 Sekunden. Ein viertes Wrapped-Ereignis kam hinzu. Dateien, Zusatzprofil und Reiseplan blieben dabei unverändert.

Die neutrale ARM64-IPA für das iPhone und das universelle Simulator-ZIP für ARM64 und x86_64 wurden getrennt von der privaten Entwicklungs-IPA geprüft. Das private Paket wurde mit demselben Apple-Team, derselben App-Kennung und denselben registrierten Geräten wie die vorherige Version signiert. Es bleibt lokal. Die neun früheren Pakete der Versionen 0.3.0 bis 0.3.2 blieben unverändert. Eine Installation auf echter Hardware oder über TestFlight erfolgte nicht.

## Patch 0.3.2 (9)

Zehn neue Regressionstests prüfen die Filmzuordnung und das Verhalten bei wechselnden HTML-Listen, XML-Suchindizes und Detailseiten. Alle Katalogantworten kommen aus den Testdaten. Die Testprofile haben eigene temporäre Verzeichnisse. Die Tests verändern keine persönlichen Konten und keine eingerichteten Mediatheken.

- Dieselbe Adresse liefert in der Liste „Shrek 2“ von 2004 und als Detailseite „Harry Potter und der Gefangene von Askaban“ von 2004. Getestet wurden ein Jahresattribut, der Text „Shrek 2 2004“, ein Eintrag ohne Jahr, doppelte Listenzeilen, widersprüchliche strukturierte Angaben und eine Detailseite ohne abspielbare Quelle. Die Prüfung umfasst auch den separaten Abruf des Covers. „Blade Runner 2049“, „1984“ und „2012“ behalten ihre Titel.
- Bei einem Widerspruch sind die Quellen für KI-Suche, Trailer, Film-Match und Together gesperrt. Vor einer Ja-Stimme und beim Start eines Matches prüft die App die angeforderte Quelle. Die protokollierten Anfragen an den simulierten Raumdienst zeigen bei widersprüchlichen Daten die Korrektur der Auswahl und nach der Reparatur die erfolgreiche Stimme und Startanforderung.
- Ein älteres Gastprofil mit Favorit, bereits abgerufener Titelseite und 27 Sekunden Fortschritt sowie ein frisch angelegtes Zusatzprofil prüfen die Speicherung. Die Sperre gilt über einen Neustart hinweg. Nach übereinstimmenden Angaben erscheinen Titel und bisherige Position wieder. Bei einer tatsächlich neu belegten Katalogadresse startet der andere Film ohne die frühere Position. Der alte Favorit bleibt gespeichert.
- Zwei zusätzliche Gegenproben öffneten einen alten Favoriten, bevor die Startseite den Katalog geladen hatte. Beide schlugen zunächst fehl. Der Katalogclient prüft jetzt auch bei diesem Einstieg die aktuelle Liste und berücksichtigt eine zurückgezogene Sprachangabe.
- Über den XML-Index gefundene Titel lassen sich auch dann erneut prüfen, wenn sie nie in der Startseitenliste vorkommen. Eine Wiederbelegung der Adresse kann den alten Favoriten nicht löschen. Erst nach dem bewussten Entfernen des alten Eintrags kann der neue Film dort gespeichert werden. Die beiden zugehörigen Tests schlugen vor diesen Korrekturen fehl.
- Eine ausdrücklich ausgeschlossene Tonspur überschreibt widersprechende Listen- und Zwischenspeicherdaten. Geprüft wurden „kein Deutsch“, „keine deutsche Tonspur“, „nicht auf Deutsch“, „ohne deutsche Tonspur“, „no German“, strukturierte Audiodaten und die erneute Bestätigung einer deutschen Spur nach einer Korrektur.

Die App prüft die beim jeweiligen Abruf verfügbaren Daten. Eine noch nie geöffnete Detailseite kann von der Liste abweichen. KinoTix ruft bei der Auswahlrunde keine komplette Mediathek über das Netz ab. Bei einer manuellen Aktualisierung prüft die App bis zu fünf zuvor gesperrte Listenzeilen erneut. Ein einzelner Titel kann auch über seine Detailansicht erneut geprüft werden.

### Unterbrochene HLS-Wiedergabe in Together

Eine lokale Testquelle hielt die HLS-Segmente ab Sekunde sechs zurück. Der echte AVPlayer lief mit der iPhone-Wiedergabelogik und einer simulierten Antwort des Raumdienstes. Bei der ersten Gegenprobe unter macOS sprang der Player durch die automatische Zeitkorrektur bis auf 14,418 Sekunden, ohne eine Pufferpause zu melden. Die App prüft jetzt vor einem Korrektursprung, ob die Medienzeit tatsächlich fortschreitet. Eine Pause durch die Raumsteuerung und der Countdown gelten dabei nicht als Störung.

Im erfolgreichen Gegenversuch blieb der Player an der Lücke. Der Raum erhielt eine einzelne Pausenmeldung. Erst danach gab der Testserver die fehlenden Segmente frei. Der Player meldete genau einmal das Ende des Nachladens und spielte über Sekunde 8,5 hinaus weiter. Die zugehörige Prüfung ist in die lokale Medienprüfung mit dem Skript `ios/tests/verify-media.py` integriert.

Der dritte erfolgreiche AVPlayer-Gegenversuch unter macOS enthält [113 relative Messpunkte](tests/together-buffer-032-mac.csv). Nach 6,301 Sekunden stand der Player bei 5,876 Sekunden Filmzeit. Der Raum bestätigte die Pufferpause nach 8,210 Sekunden. Der Testserver gab die Segmente nach 8,237 Sekunden frei. Nach 8,573 Sekunden war das Nachladen im Raum aufgehoben. Die Messung endete nach 10,123 Sekunden mit laufendem Player bei 8,552 Sekunden Filmzeit. Der Raumstatus beschreibt die serverseitige Freigabe einschließlich des gemeinsamen Countdowns. Die Wiedergabezeit misst der Player selbst.

Der [iOS-Lauf auf dem iPhone-SE-Simulator mit 113 Messpunkten](tests/together-buffer-032-ios.csv) bestätigte das Verhalten mit der nativen App. Bei 6,287 Sekunden stand der Player bei 5,876 Sekunden Filmzeit. Die Pufferpause war nach 8,182 Sekunden aktiv. Der Testserver gab die Segmente nach 8,193 Sekunden frei. Nach 8,525 Sekunden war der Pufferstatus aufgehoben. Nach 10,022 Sekunden spielte der Film bei 8,516 Sekunden weiter. Die Messung belegt den Ablauf mit einer simulierten Raumantwort. Sie misst keine Latenz zwischen zwei Geräten im Internet.

Zur Gegenkontrolle während der hohen Auslastung des Simulators liefen 23 ausgewählte Swift-Tests in einer getrennten macOS-Testkopie erfolgreich. Sie nutzten die gemeinsame Katalog-, Profil- und Raumlogik mit isoliertem Kontozugriff und ohne die iOS-Oberfläche. Diese Prüfung zählt nicht zusätzlich zur iOS-Suite.

### Installation, Daten und Oberflächentests

Auf dem isolierten iPhone SE der dritten Generation mit iOS 27.0 liefen 35 lokale Swift-Tests und die separate Medienprüfung mit dem AVPlayer fehlerfrei. Ein vorangegangener Lauf wurde bei sehr hoher Rechnerlast abgebrochen. Für den vollständigen Durchlauf liefen die einzelnen Prüfungen nacheinander. Der Test eines echten Raumdienstes und die Vorschau aus dem Internet wurden für diesen Patch ausgelassen.

Die beiden fertigen Simulator-ZIPs wurden entpackt und die Apps nacheinander installiert, zuerst 0.3.1 (8), anschließend 0.3.2 (9) ohne Deinstallation. Die gespeicherten Testdaten ließen sich nach beiden Starts öffnen. Alle 14 synthetischen lokalen Videoeinträge waren erreichbar, die Prüfsummen der Dateien stimmten überein. Filmkennung, 12,5 Sekunden Fortschritt, ein Favorit, ein zusätzliches Profil, die Startseitenreihenfolge, der Reiseplan und drei Wrapped-Ereignisse blieben unverändert.

Nach dem ZIP-Upgrade liefen alle neun lokalen Oberflächentests im Debug-Build aus demselben Quellstand. Sie prüften die Titelseite und Filmreihe, Empfehlungen, klassische und natürliche Suche mit Sprach- und Laufzeitgrenzen, Together als Gast, den Einladungslink, die Startseiten- und Reiseansicht, lokale Wiedergabe mit Fortsetzen, den Profilwechsel und Wrapped. Die Wiedergabe kam von 12,5 auf 20,187 Sekunden. Anschließend enthielt Wrapped vier Ereignisse. Eine weitere Kontrolle bestätigte unveränderte Videodateien, Profile und Reiseplanung. Der isolierte Simulator wurde nach Abschluss entfernt.

Das Simulator-ZIP enthält ARM64 und x86_64. Die unsignierte ARM64-IPA für iOS ab 17 benötigt zur Installation eine passende Apple-Signatur. Beide Pakete sind von der privaten Entwicklungs-IPA getrennt. Ihre Kennungen und die enthaltenen Dateien wurden kontrolliert. Die Prüfsummen der sechs früheren Pakete für 0.3.0 und 0.3.1 blieben gleich. Eine Prüfung auf einem physischen iPhone oder über TestFlight erfolgte nicht.

## Patch 0.3.1 (8)

Getestet mit Xcode 27.3 und iOS 27.0 auf isolierten Simulatoren für iPhone SE (3. Generation) und iPhone 17 Pro Max. Die Mindestversion bleibt iOS 17. Es erfolgte keine Installation auf einem physischen Gerät.

- Vier zusätzliche lokale Tests zeigten vor der Korrektur Fehler bei der Filmzuordnung, den Laufzeitgrenzen, den Sprachfiltern und der Trennung offener Einladungen. Anschließend bestanden diese Tests und zwei weitere für den Katalogparser und die Lobby. Für Debug-Builds verwenden die App und beide Testziele dieselbe aktive Architektur.
- Der Testkatalog enthielt „Shrek 2“ von 2004 zusammen mit `tt0304141` für „Harry Potter und der Gefangene von Askaban“ sowie einen zweiten Eintrag mit zwei abweichenden IMDb-Attributen. Die widersprüchlichen Titel erhalten keine gemeinsame Kennung, keine Filmreihe und keine zugewiesene Vorschau. Die korrekten IDs und gültige Übersetzungen bleiben nutzbar.
- Bestätigte Audiosprachen, „English (Deutsch Untertitel)“, „kein Deutsch“, Sprachvarianten wie „mit deutscher Tonspur“ sowie Titel mit fehlenden Angaben sind im Test enthalten. 90 Minuten liegen noch innerhalb von „höchstens 1h30min“ und „maximal 1 Stunde 30 Minuten“. „Über 120 Minuten“ und „mehr als 120 Minuten“ beginnen bei 121 Minuten. Auch Mindestdauer und Obergrenze in derselben Anfrage wurden geprüft.
- Bei einer gespeicherten Lobby sendet das iPhone `rejoin` nur für den ersten Abruf. Im simulierten Verbindungsabbruch forderte der Dienst eine erneute Prüfung mit `recheck` an. AVPlayer lud die lokale Datei erneut, bevor die App Bereitschaft meldete. Normale Abrufe behielten den vorbereiteten Player. Abmelden und direkter Kontowechsel löschten die ausstehende Einladung. Ein vor der ersten Anmeldung eingegangener Link blieb verfügbar.
- 24 lokale XCTest-Fälle bestanden. Getrennt bestanden die drei Tests mit zusätzlichen Voraussetzungen für HLS und Tonspuren, zwei echte Trailer sowie den gemeinsamen Filmabend mit zwei Testkonten. In den einzelnen Testläufen übersprang XCTest die Fälle ohne vorbereitete Testdaten.
- Für den Live-Test gingen zwei native Simulatoren am selben Internetanschluss über den Raumdienst von Film-Match in Together. Beide spielten eine synthetische, lokal gespeicherte Datei ab. Nach derselben Methode wie unten ergaben sich bei 100 stabilen Messpaaren 0,027 s Median, 0,067 s im 95. Perzentil und 0,083 s Maximum. Der größte Abstand der Abtastzeitpunkte lag bei 0,074 s. Gegenüber dem berechneten Serverziel betrug die größte Abweichung 0,257 s. Beim angeforderten Sprung um 20 Sekunden stieg die größte Playerdifferenz kurzfristig auf 20,150 s. Die [anonymisierten Messdaten](tests/together-031.csv) lassen sich mit `python3 ios/tests/compare-playback.py --csv ios/tests/together-031.csv` auswerten.

### Bedienung, Aktualisierung und Pakete

- Der direkte Weg von 0.2.3 (6) auf 0.3.1 (8) und der Weg über 0.3.0 (7) wurden mit dem endgültigen, entpackten Simulator-ZIP geprüft. Beim ersten parallelen Anlauf war der Rechner stark ausgelastet. Die Abschlusstests liefen nacheinander. Alle 14 synthetischen Testfilme blieben bytegleich und an ihren aktuellen Speicherorten erreichbar. Der Favorit, die ursprüngliche Medienkennung, 12,5 Sekunden Fortschritt, das Zusatzprofil, die Anordnung der Startseite, ein Reiseplan und drei Wrapped-Intervalle blieben erhalten. Es wurden ausschließlich isolierte Gastprofile verwendet.
- Alle zehn XCUITests bestanden auf einer isolierten Kopie der aktualisierten Testmediathek im Simulator für iPhone 17 Pro Max. Darunter waren die manuell eingegebenen Sprach- und Laufzeitfilter, die Suche über das Interstellar-Beispiel, die Filmreihe, der Profilwechsel, die Reiseplanung und die stumme Vorschau. Die Wiedergabe setzte bei 12,5 Sekunden fort, der gespeicherte Stand lag anschließend bei rund 20,288 Sekunden und die Zahl der gemessenen Intervalle stieg von drei auf vier. Die 14 Videodateien, das Zusatzprofil und der Reiseplan blieben erhalten.
- Die alte Simulatorausgabe 0.3.0 enthielt im eingebetteten App-Bezeichner die lokale Apple-Teamkennung. Die Ad-hoc-Signatur allein zeigte sie nicht. Die neue Paketierung prüft die Binärdatei beider Architekturen und verwarf die alte Ausgabe im Gegenversuch. Ohne App-Bezeichner scheiterte die Schlüsselbundprüfung. Der neutrale Bezeichner `de.kinotix.ios` bestand den isolierten Test mit Abbruch, zweimaliger Anmeldung, Wiederherstellung und Abmeldung. Die zugehörigen Einträge beider Prozessorvarianten im endgültigen ZIP stimmen bytegenau mit dem erfolgreichen Testbuild überein. Im Simulator kann beim Wechsel eine erneute Anmeldung erforderlich sein.
- Die öffentliche Geräte-IPA enthält ARM64 und keine Signatur oder Berechtigungen eines persönlichen Entwicklungsteams. Die Simulator-App enthält ARM64 und x86_64. Die separate private Entwicklungs-IPA wurde mit der bisherigen Kennung und Gerätezuteilung exportiert. Das geprüfte Entwicklungsprofil läuft am 7. Januar 2027 ab. Die drei vorherigen lokalen 0.3.0-Pakete blieben bytegleich.

## Vorherige Ausgabe

**Version 0.3.0 (7)** auf Basis des iOS-Zweigs mit dem lokalen Startclip. Der öffentliche Gerätebuild enthält ARM64, die Simulatorausgabe ARM64 und x86_64. Die Prüfung erfolgte mit Xcode 27.3, der Laufzeit iOS 27.0 und zwei isolierten Simulatoren für iPhone SE (3. Generation) und iPhone 18 Pro Max. Die Mindestversion des Builds ist iOS 17. Es gab keinen Test auf iOS 17 oder einem physischen iPhone.

## Funktionsstand

| Nr. | Funktion | Umsetzung und Nachweis |
|---|---|---|
| 01 | Trailer | Bewusster Aufruf per Touch. Eigener stummer AVPlayer, Titelabgleich und gesperrte Hauptvideo- und Folgenlinks. Von 171 Referenzfilmen haben 39 einen geprüften deutschen Trailerseiteneintrag und zwei einen direkt zugeordneten Trailer. Den Videoabruf prüft die App bei Bedarf. Im Simulator liefen der deutsche Trailer zu Harry Potter 3 und der Trailer zu Sintel. Kein Anspruch auf ständige Erreichbarkeit aller 41 Zuordnungen. |
| 02 | Startseite | Fünf Reihen, Verschieben, Sichtbarkeit und Rücksetzen. Lokale Zusatzprofile und Gast bleiben getrennt. Das Hauptprofil synchronisiert die Reihen. UI-Tests für den Editor und den Profilwechsel, Persistenztest für Reihenfolge und Sichtbarkeit, Live-Test der Profil-RPC. |
| 03 | Filmreihen | Eindeutige IMDb-Kennung oder exakter Name mit Jahr. Bei Harry Potter 3 war die Reihenfolge im vollständigen Testkatalog 1, 2, 4, 5, 6, 7, 8. Unter der Reihe stehen andere Vorschläge. Der Einzeltest schließt Dopplungen und Spin-offs in der Hauptreihe aus. Die normale Empfehlung bleibt bei Einzelfilmen sichtbar, wenn passende Alternativen bekannt sind. |
| 04 | Gestaltung | Asynchrone Stichprobe des Covers und Speicher für bis zu 80 Farbergebnisse. Die Ansicht verwirft veraltete Farbergebnisse und verwendet ohne verwertbares Bild die Standardfarben. Automatische Prüfung von Rot, Blau, transparenten und defekten Bilddaten. Die Screenshots des lokalen Testkatalogs zeigen die Ersatzdarstellung ohne Cover. |
| 05 | Qualität | AVPlayer regelt HLS selbst. Manuelle Obergrenze und Rückkehr zur Automatik am verzögerten lokalen HLS-Stream geprüft. Progressive Varianten bleiben in derselben Gruppe, haben kompatible Metadaten und eine kontrollierte Laufzeit. Echte Player-Tests bestätigten Pause, Zeit, englische Tonspur und deutsche Untertitel beim Wechsel. Durchsatz, Puffer, Unterbrechungen und Wechselabstände wurden zusätzlich mit kontrollierten Messwerten getestet. |
| 06 | Reisemodus | Planung und erneute Prüfung importierter Dateien auf dem iPhone. Dauer, Budget, Auswahl, Folgenlücken, Austausch und Überschlagswerte. Testfall mit 6 Stunden und 15 GB sowie Übergabe an die Profil-RPC. Katalogtitel und Downloads werden auf dem Zielcomputer erneut geprüft und bestätigt. Die frühere iPhone-Version hatte keine eigene Downloadwarteschlange. |
| 07 | KI-Suche | Lokale Vektorsuche mit 947 Einträgen und 64 Dimensionen aus dem gemeinsamen mehrsprachigen Modell. Im Test mit bestätigter deutscher Tonspur ergab die Interstellar-Anfrage Gravity mit 91 Minuten. Bei fehlender Tonspur blieb die Trefferliste leer. Klassische Suche, harte Filter, unbekannte Laufzeiten und doppelte Anbieter geprüft. Die Abdeckung hängt von den verfügbaren Metadaten und dem kompakten Wortschatz ab. |
| 08 | Together | Private Räume, Code, Link, QR-Code, lokale Vorprüfung, Countdown, Hostrecht, gemeinsame Steuerung, Puffer- und Wiederverbindungslogik, Folgenwechsel und Gastgeberwechsel. Zwei echte Konten und die produktive HTTPS-Schnittstelle wurden mit zwei separaten AVPlayer-Prozessen getestet. Messung siehe unten. |
| 09 | Film-Match | Gemeinsame Schnittmenge aus bis zu 200 eindeutigen Filmen, IMDb vor Titel/Jahr, Wisch- und Tastenbedienung. Zwei unterschiedliche Erstentscheidungen, Wiederbeitritt, beidseitiges Ja und Umwandlung des IMDb-Treffers in einen Filmabend wurden über den Server geprüft. Die Wischgeste im angemeldeten Zustand wurde nicht auf echter Hardware geprüft. |
| 10 | Wrapped | Reale Bewegung des Players und verstrichene Zeit, pro Profil deaktivierbar, getrennte Ereignis-IDs und Nachlieferung. Tests für Pause, Sprung, Jahrwechsel, doppelte Ereignisse und deaktivierte Statistik. Alle sechs Karten und die Schaltfläche zum Teilen wurden auf beiden Displaygrößen erreicht. Es wurde keine Karte an Dritte gesendet. |
| 11 | Quellen | Nur lokale aggregierte Werte unter gehashten Quellenkennungen. Startzeit, erreichbare Qualität, Erfolg, Fehler und Nachladen fließen mit zeitlichem Verfall ein. Einheitstests für fehlendes Netz, manuelle Wahl und Erholung. Ein realer AVPlayer-Test wechselte nach einer defekten Startquelle zur nächsten und verweigerte eine unpassende Laufzeit. |

## Together-Messung

Zwei getrennte Simulatoren nutzten jeweils eine eigene lokale Kopie eines synthetischen H.264-Testvideos. Der Dateiname bildete im Test die verifizierte Kennung `tt0304141` ab. Der Film selbst wurde weder übertragen noch für den Test benötigt. Die beiden kurzlebigen Konten wurden nur im XCTest-Transport verwendet. Der Test durchlief das öffentliche HTTPS-Backend mit zwei Sitzungen, allerdings über denselben physischen Internetanschluss. Ein Abend über zwei unabhängige Anschlüsse, zwei echte Telefone oder einen iPhone- und einen TV-Client bleibt separat zu prüfen.

Der Test erfasste Positionen relativ zum gemeinsamen Startzeitpunkt. Für jede Probe von A wurde die zeitlich nächstgelegene Probe von B verwendet, sofern der Abstand höchstens 180 ms betrug und beide online waren. Nach Countdown, Pause bei Sekunde 3, Sprung bei 6, Fortsetzung bei 9, Unterbrechung des Gastclients von 16 bis 19 und Wiederverbindung wurden die Zeitfenster 1,5–3, 4,75–6, 7,7–9, 10,8–16 und 21–24 Sekunden ausgewertet.

| Messwert im abgeschlossenen Lauf | Ergebnis |
|---|---:|
| Messpaare nach dem Einpendeln | 105 |
| Größter zeitlicher Abstand innerhalb eines Paares | unter 61 ms |
| Median der Playerdifferenz | 0,025 s |
| 95. Perzentil | 0,134 s |
| Größte Playerdifferenz | 0,144 s |
| Größte Abweichung vom jeweils berechneten Serverziel | 0,262 s |
| Größte Playerdifferenz einschließlich Übergängen | 20,092 s |

Der letzte Wert entstand beim Sprung von rund 3 auf 23 Sekunden, bevor die zweite App den Befehl empfangen hatte. Der Ein-Sekunden-Zielwert gilt für die stabilen Zeitfenster. Mit `python3 ios/tests/compare-playback.py` lassen sich die Ergebnisse aus den [anonymisierten Messwerten](tests/together-samples.csv) reproduzieren. Die Datei enthält relative Zeiten, den Wiedergabe- und Verbindungszustand, die Revision sowie die letzte Anfragelaufzeit in Millisekunden. Persönliche Kennungen und Medienadressen fehlen bewusst.

Der vollständige Lauf prüfte außerdem einen abgewiesenen Raumzugriff, unpassende Dauer und Schnittfassung, die erneute Bereitschaft, die Sperre von Gastbefehlen, beide Pufferzustände sowie den Wechsel zu einer fehlenden Folge und die Übergabe der Gastgeberrolle. Bei Vorläufen kam es zu verspäteten Statusantworten, verpassten Befehlen und Zeitüberschreitungen. Drei externe Dienste waren vorübergehend schon bei der DNS-Auflösung über 15 Sekunden nicht erreichbar. Eine ausstehende Statusabfrage kann jetzt für eine Nutzeraktion abgebrochen werden. Ein kontrollierter Test prüft das mit einer künstlich um vier Sekunden verzögerten Antwort. Nach Wiederherstellung der Verbindung lief der vollständige Test durch. Bei langen Ausfällen bleibt das gemeinsame Abspielen eingeschränkt.

## Lokale Prüfung und Update

- Die reguläre XCTest-Suite umfasst 18 lokale Fälle. Drei zusätzliche Tests benötigen vorbereitete Medien oder kurzlebige Testkonten. Der Anmeldeablauf mit Abbruch, zweimaligem Anmelden, neuem Client, Schlüsselbund, paralleler Erneuerung und Abmelden verwendet isolierte simulierte HTTP-Antworten. Eine echte Anmeldung mit einem persönlichen Google-Konto wurde nicht durchgeführt.
- Die XCUITests nutzten eine isolierte Mediathek mit synthetischen Dateien. Geprüft wurden Startseite, Reisemodus, Profile, die Suche mit und ohne bekannte Audiosprache, Detailansicht, stumme Vorschau, Wiedergabe und Wrapped. Der Aufruf eines Einladungslinks führte im Gastmodus zur Anmeldeaufforderung in Together.
- Für den Mediencheck erzeugt `python3 ios/tests/verify-media.py --device <Simulator-UDID>` aus eigenen Testmustern zwei Varianten und HLS-Segmente. Er benötigt ffmpeg und einen gestarteten isolierten iPhone-Simulator. Die Segmente werden ausschließlich über die lokale Loopback-Adresse bereitgestellt. Beim sofortigen Auslesen der AVPlayer-Auswahl war das Ergebnis einmal noch leer. Der Test wartet jetzt auf die tatsächlich übernommene Ton- und Untertitelwahl. Drei aufeinanderfolgende Läufe bestanden.
- Nach Installation von 0.2.3 (6) und anschließend der aus dem Release-ZIP entpackten Version 0.3.0 (7) blieben 14 importierte Titel, der gemerkte Testfilm, rund 35,636 Sekunden Wiedergabestand, ein Zusatzprofil, die Startseitenreihen und drei Messintervalle erhalten. Der Inhalt der importierten Testdatei blieb bytegleich. Bei verschobenem Sandbox-Pfad wird die Datei wieder dem bisherigen Fortschritt zugeordnet. Ein weiterer Test prüft die tatsächliche Wiedergabe und das Fortschreiben der Zeit nach dem Verschieben.
- Das öffentliche IPA wurde für ARM64 ohne Gerätesignatur gebaut. Das Simulatorarchiv wurde entpackt, auf Signatur und Ressourcen geprüft und gestartet. Eine separat signierte Entwicklungsversion mit der bisherigen privaten Kennung wurde mit Xcode archiviert und lokal als Geräte-IPA exportiert. Signatur, bisherige App-Kennung, Entwicklungsteam, Gerätezuordnung und das Ablaufdatum 7. Januar 2027 wurden nach dem Entpacken geprüft. Der damals verwendete Prüfschritt erkannte die eingebettete Teamkennung im Simulator nicht. Die Korrektur ist oben bei 0.3.1 beschrieben. Für eine Installation auf echter Hardware sind ein verbundenes registriertes Gerät und eine gültige Signatur nötig.

## Für die nächste Prüfung

Mit zwei physischen Geräten und getrennten Anschlüssen die Google-Anmeldung, eine weitere Auswahlrunde per Wischgeste, eine vollständige Folge mit Übergang zur nächsten verfügbaren Folge, gesperrte Steuerung und einen echten Netzwechsel prüfen. Die Übergabe eines Reisepakets auch mit einem real eingerichteten Zielcomputer bis zur Offline-Wiedergabe durchspielen. Vor einer weiteren Ausgabe die gemeinsamen Dateien `film-data.json`, `film-model.json` und `FILM-NOTICES.txt` aus dem Desktop-Zweig abgleichen. Nur die beiden öffentlichen Dateien aus `dist/ios/` gehören in die GitHub-Veröffentlichung.
