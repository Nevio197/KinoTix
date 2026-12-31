# KinoTix · Entwicklungsstand

## Nutzbare Versionen

| Plattform | GitHub-Release und Quelle | Was auf dem Gerät möglich ist |
|---|---|---|
| Windows x64 | [0.5.5](https://github.com/Nevio197/KinoTix/releases/tag/v0.5.5) · [Quellstand](https://github.com/Nevio197/KinoTix/tree/v0.5.5) | Installationsprogramm und integriertes Update mit bisherigem Vertrauensschlüssel. Kein Authenticode-Zertifikat. |
| macOS | [0.5.5](https://github.com/Nevio197/KinoTix/releases/tag/mac-v0.5.5) · [Quellstand](https://github.com/Nevio197/KinoTix/tree/mac-v0.5.5) | Universal-DMG und integriertes ZIP-Update im Mac-Kanal. Ad hoc signiert, ohne Apple-Notarisierung. Getestet auf Apple Silicon. Die Intel-Komponente wurde im Paket geprüft. |
| iPhone | [0.3.3 (10)](https://github.com/Nevio197/KinoTix/releases/tag/ios-v0.3.3) · [Prüfbericht](https://github.com/Nevio197/KinoTix/blob/codex/ios/ios/PRUEFUNG.md) | Simulator-ZIP und unsignierte ARM64-IPA. Entwicklungsinstallation mit zugelassener Signatur erforderlich. Kein öffentliches Direktupdate oder TestFlight-Build. |
| Fire TV | [0.2.4](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.4) · [Prüfbericht](https://github.com/Nevio197/KinoTix/blob/codex/fire-tv/firetv/STATUS.md) | Signierte APK für Android-basierte Geräte ab API 25. Die App erkennt das Update. Android verlangt eine Bestätigung am Gerät. |
| Samsung TV | [0.4.5](https://github.com/Nevio197/KinoTix/releases/tag/samsung-v0.4.5) · [Prüfbericht](https://github.com/Nevio197/KinoTix/blob/codex/samsung-s95f/samsung/STATUS.md) | Tizen ab 9.0. Öffentliches unsigniertes WGT, Entwicklerinstallation mit passendem Autoren- und Geräteprofil. Kein selbst installierender Kanal. |

Die Windows-Version ist das reguläre GitHub-Release. Die übrigen Plattformen haben eigene als Vorabversion markierte Kanäle. Die angegebenen Pakete wurden nach Veröffentlichung heruntergeladen und mit den geprüften Ausgaben verglichen. Persönlich signierte Gerätepakete bleiben außerhalb von GitHub. Die [elf Paketdateien und ihre Prüfsummen](qa/PAKETE.md) sind einzeln verlinkt.

## Funktionsmatrix

In jeder Zelle steht der geprüfte Umfang der implementierten und als Paket veröffentlichten Funktion. **PC** bezeichnet automatisierte Tests mit dem gepackten Player auf Windows x64 bzw. macOS. **Sim** bezeichnet iOS-Simulator und Swift-Tests, **Emu** den Android-TV-Emulator, **Web** das gebaute Tizen-Widget in Chromium. Tests einzelner Funktionen fanden teilweise in früheren Builds derselben Versionsreihe statt. Die Berichte nennen die Einzelstände. Ein Stern kennzeichnet einen eingeschränkten Umfang. Offene Geräteprüfungen stehen unter der Tabelle.

| Funktion | Windows x64 | macOS | iPhone | Fire TV | Samsung TV |
|---|---|---|---|---|---|
| 01 Trailer | PC · Maus | PC · Maus, deutscher Trailer | Sim · Touch | Emu · Fokus | Web · Fokus |
| 02 Startseite | PC · Profil | PC · Profil und Abgleich | Sim · Profil und Abgleich | Emu · Profil und Abgleich | Web · Profil und Abgleich |
| 03 Reihen und Vorschläge | PC · Askaban | PC · Askaban | Sim · Askaban | Emu · Askaban | Web · Askaban |
| 04 Farben | PC · Cover | PC · Cover | Sim · Bilddaten | Emu · Kontrast | Web · Kontrast |
| 05 Automatik | PC · HLS und Dateien | PC · HLS und Dateien | Sim · AVPlayer | Emu · Varianten* | Web · AVPlay-Testadapter* |
| 06 Reise | PC · Download und Prüfung | PC · Download und Prüfung | Sim · Plan und Import* | Emu · Plan* | Web · Plan* |
| 07 KI-Suche | PC · lokal | PC · lokal | Sim · Filter* | Emu · Filter* | Web · lokal |
| 08 Together | PC · Internet | PC · Internet | Sim · Fassungen* | Emu · Fassungen* | Web · zwei Player* |
| 09 Film-Match | PC · Tastatur | PC · Tastatur | Sim · Stimmen und Wiedereinstieg | Emu · Steuerkreuz | Web · Pfeiltasten |
| 10 Wrapped | PC · Karten | PC · Karten und Abgleich | Sim · Teilen | Emu · QR | Web · QR |
| 11 Quellenwahl | PC · Rangfolge und Ausweichquelle | PC · Rangfolge und Ausweichquelle | Sim · Fassungen* | Emu · Fassungen* | Web · Rangfolge |

### Was die Prüfungen abdecken

- [Anleitung für den Filmabend, die Auswahlrunde und den Reisemodus](ANLEITUNG-0.5.md). Die Bedienwege und Grenzen der anderen Plattformen stehen in den verlinkten Zweigen.
- [Windows und Mac 0.5.5](MAC-AUFTRAG.md) bestanden 140 bzw. 159 automatisierte Tests. Auf beiden Systemen wurde die öffentliche Installation aus 0.5.4 aktualisiert. Der Mac wechselte zusätzlich direkt von 0.4.11 auf 0.5.5. Zwei Profile, Merkliste, Abspielstand und drei lokale Downloads blieben erhalten. Beide Desktop-Pakete wiesen eine unvollständige MP4 mit noch abspielbarem Anfang zurück.
- [Alle fünf Plattformen im selben privaten Raum](qa/gruppe/README.md). Mac und Windows 0.5.4 liefen mit dem Samsung-Widget 0.4.4 und zunächst dem Fire-TV-Emulator 0.2.4, dann mit dem iPhone-Simulator 0.3.3. Nach dem Einpendeln betrug der größte Bildabstand der vier gleichzeitigen Player in der ersten Gruppe 410 ms bei 444 Vergleichen und in der zweiten 227 ms bei 611 Vergleichen. Die Spitzen beim Springen und Pausieren sind gesondert ausgewiesen.
- [Windows und Mac mit 0.5.4](https://github.com/Nevio197/KinoTix/actions/runs/53037040757). Nach dem Update von 0.5.3 sperrten die Player den Gruppenstart bei einer gleich langen Tondatei. Nach der Reparatur lief die gemeinsame Wiedergabe. Als beim Mac ein Videosegment ausblieb, hielt der Raum bei dessen Bildposition an und der Windows-Gast wiederholte rund 0,83 Sekunden. In der [Messung der dekodierten Bilder](qa/README.md#zurückgewiesene-tondatei-und-gemeinsames-anhalten-in-054) erreichten 2.087 eingependelte Bildpaare einen Median von 16 ms und ein Maximum von 672 ms. Während des absichtlichen Ausfalls mit Rücksprung waren es bis zu 32,917 Sekunden. In den gut zehn Minuten nach dem Wiederverbinden waren es maximal 55 ms. Beide Updater wurden zusätzlich direkt von 0.4.11 auf 0.5.4 geprüft.
- [Serienabend Windows ↔ Mac](https://github.com/Nevio197/KinoTix/actions/runs/53033600228). Nach dem direkten Update von 0.4.11 auf 0.5.3 prüften beide Player unterschiedliche Fassungen gleicher Dauer, einen späten Wiedereintritt, zwei Gastgeberwechsel, den Folgenwechsel und eine Netzunterbrechung. Bei 1.978 stabilen Bildpaaren lag das Maximum bei 291 ms. Der [Bericht](qa/README.md) nennt auch den ersten fehlgeschlagenen und zwei erfolgreichen Abgleichtests von Reiseplan, Startseite und Wrapped.
- [Desktop-Updates und Wiedergabe](MAC-AUFTRAG.md). Die Tests umfassen die alten Profile, Merkliste, Abspielposition, drei echte Testdownloads, Neustart ohne Katalog, acht Fenstergrößen, gedrosselte Übertragung, manuelle Wahl, Tonspur und Untertitel. Der [Windows-Build 0.5.4](https://github.com/Nevio197/KinoTix/actions/runs/53036556709) bestand 110 automatisierte Tests, das Mac-Paket 129. Beide Versionen sperrten den Countdown für eine reine Tondatei. Beim Wechsel zu einer Datei ohne Bild nahm die App die Bereitschaft zurück. Mit der wiederhergestellten Bildquelle war der Start erneut möglich.
- [Zeitmessungen Windows ↔ Mac](qa/README.md). Zwei verschiedene Konten und Netze, jeweils eine eigene Quelle. In [0.5.3](https://github.com/Nevio197/KinoTix/actions/runs/53031543804) lagen die dekodierten Bilder bei 1.684 stabilen Paaren im Median 38 ms und maximal 667 ms auseinander. Nach der Wiederverbindung betrug das Maximum 98 ms. Während der unterbrochenen Verbindung und eines bewussten Rücksprungs lag der kurzzeitige Abstand bei bis zu 32,75 Sekunden. Weitere kombinierte Prüfungen unter demselben Internetzugang liefen mit [iPhone ↔ Mac](qa/iphone/README.md) und [Fire TV ↔ Mac](qa/fire-tv/README.md). Diese Tests verwenden synthetische Videos. Eine reale TV-Ausgabe und der Tonversatz von Lautsprechern bleiben ungemessen.
- Für den [Raumdienst](SUPABASE.md) wurden vier versionierte Migrationen eingespielt. Vier getrennte Konten prüften in 118 authentifizierten Anfragen unter anderem unberechtigten Zutritt, überholte Befehle, verdeckte gleichzeitige Stimmen, Versionskonflikte, Pufferpausen mit und ohne aktuelle Bildposition und Profiltrennung. Im Testlauf betrug die Antwortzeit im Median 66 ms, im 95. Perzentil 92 ms. Beide neuen Schnittstellen lehnten anonyme Zugriffe mit HTTP 401 ab. Die künstlich vorgerückte Einladungsfrist wurde in einer isolierten Datenbank geprüft. Die bestehenden Kontodaten und die bisherige Synchronisierung bleiben nutzbar.
- Die Reihenfolge für **Harry Potter und der Gefangene von Askaban** war bei vollständigem Testkatalog auf allen fünf Plattformen **1, 2, 4, 5, 6, 7, 8**. Die weitere Empfehlungsreihe bleibt separat. Für **6 Stunden und 15 GB** wurden an beiden Computern acht ungesehene Folgen à 45 Minuten vorgeschlagen. Tauschen, ausdrückliche Bestätigung, Offline-Prüfung und das Erkennen einer fehlenden Datei wurden getestet.

### iPhone und Fernseher

- **iPhone 0.3.3**. 38 Swift-Tests, ein eigener AVPlayer-Medientest, neun Bedienungstests und ein direktes Update im iPhone-SE-Simulator aus 0.3.2. Die 14 Dateien, die persönliche Position, beide Profile, die Merkliste, der Reiseplan, die Startseite und die drei Wrapped-Ereignisse blieben erhalten. Beim Fortsetzen stieg der Fortschritt von 12,5 auf 20,195 Sekunden. Einen HLS-Stillstand prüften sowohl der isolierte AVPlayer-Test als auch die [zwei gemeinsam verbundenen Player](qa/ios-tv/README.md) mit dem echten Raumdienst. Unter 0.3.2 war der Start bei fehlenden HLS-Metadaten ausgefallen. Mit 0.3.3 erkannte das iPhone die aktive Videospur und wartete bei einem gestoppten Segment. Nach dem Einpendeln betrug der maximale Zeitabstand 133 ms. Weitere Prüfungen mit dem realen Dienst und dem großen iPhone-Simulator stehen im iOS-Bericht. Das kurz veröffentlichte ältere Simulatorarchiv 0.3.0 mit einer eingebetteten Entwickler-Teamkennung wurde von GitHub entfernt. Es enthielt keine privaten Schlüssel. Die neuen öffentlichen Archive wurden erneut geprüft.
- **Fire TV 0.2.4**. 165 lokale und 49 Prüfungen mit dem Raumdienst auf einem Android-TV-12-Emulator. Zwei weitere HLS-Läufe gegen den erweiterten Dienst bestanden 42 Prüfungen. Bei ausbleibenden Segmenten hielten der Raum und das zweite, per Schnittstelle verbundene Konto an der gemeldeten Position von 9,341 bzw. 7,569 Sekunden. Die Quelle setzte ohne korrigierenden Sprung fort. Die App erkannte die neue Version sowohl aus 0.1.7 als auch aus 0.2.3. Nach Bestätigung im Systeminstaller waren beide aktualisierten APKs bytegleich mit dem öffentlichen Paket 0.2.4. Beide Profile, die Merkliste und der Abspielstand blieben erhalten.
- **Samsung 0.4.5**. 79 Prüfungen im gebauten Widget, zwölf Szenarien mit dem Dienst, sechs Aktualisierungen aus 0.3.0 und 0.4.0 bis 0.4.4 direkt auf 0.4.5 im Browserspeicher. Gleich lange, ausdrücklich verschiedene Schnittfassungen wurden abgewiesen. Mit der richtigen Datei war die erneute Prüfung erfolgreich. Zwei Chromium-Player lagen nach dem Nachladen 55 ms auseinander. Bei einer früheren [gemeinsamen Pufferpause mit dem iPhone-Simulator](qa/ios-tv/README.md) lagen die letzten Bildzeitstempel 42 ms auseinander. Bis zum Empfang der Pause lief der TV zunächst weiter und wiederholte dann rund 1,17 Sekunden.

### Bekannte Fehler in den veröffentlichten Apps und lokale Arbeitsstände

- **iPhone 0.3.3** kann Zeitspannen, ausgeschlossene Tonspuren und Untertitel falsch auswerten. Bei „zwischen 90 und 120 Minuten“ kann ein zu kurzer Film erscheinen. Widersprüche zwischen Liste und Detailseite werden vor der Anzeige nicht durchgängig neu geprüft. Angaben zur Schnittfassung direkt an einer Quelle können in Together übersehen werden. Bei ähnlich langen Fassungen die eigene Quelle vor dem Start prüfen. Die lokale Überarbeitung **0.3.4 (11)** kompiliert. Für 18 Zeitformen und elf Sprachkombinationen gibt es isolierte Prüfungen. Die Abnahme mit Simulator, Gerät, Aktualisierung und Paket steht aus. Es gibt keine Veröffentlichung dieses Kandidaten.
- **Fire TV 0.2.4** kann bei Zeitspannen, Sprachalternativen, Ausschlüssen und Untertiteln falsche Treffer liefern. Gemeinsam angebotene Varianten können bei Together und Reiseplanung zur falschen Schnittfassung führen. Ein Wechsel der Auflösung kann die gewählte Ton- oder Untertitelspur verlieren. Der lokale Testbau **0.2.5** bestand zwölf von 13 Prüfgruppen. Die Gruppe zur Katalogidentität scheiterte am erwarteten Ausgangseintrag. Ursache und Gesamtfreigabe sind offen. Kein Release dieses Kandidaten.
- Für beide Versionen gilt bei mehreren Fassungen als Vorsichtsmaßnahme, im eigenen Katalog die passende Fassung eindeutig auszuwählen. Eine Versionsangabe allein am einzelnen Stream ist in diesen beiden veröffentlichten Apps kein verlässlicher Schutz.

### Grenzen und offene Arbeit

1. **Hardware**. Auf dem physischen iPhone, Fire TV und Samsung TV stehen Installation, Anmeldung, Eingabe, längere Wiedergabe und ein kompletter Updateversuch aus. Auf Tizen waren AVPlay und Schlüsselspeicher durch Testadapter vertreten. Android TV prüfte den Auflösungswechsel zwischen Dateien mit simulierten Pufferereignissen und den Quellenwechsel bei einem echten ausbleibenden HLS-Segment. Bei zwei überlasteten Emulatorläufen gab es auch Abweichungen über einer Sekunde und Abbrüche. Der erfolgreiche Android-Doppellauf mit 0.2.1 erreichte maximal 218 ms Bildabstand nach dem Einpendeln. Ein echter Intel-Mac fehlt ebenfalls.
2. **Reise**. Windows und Mac laden über die bestehende Warteschlange und halten 512 MiB Reserve frei. iPhone und Fernseher übergeben den Plan über das Hauptprofil. Das iPhone prüft auch bereits importierte lokale Dateien. Die Ziel-App prüft erneut und verlangt vor dem Laden eine Bestätigung. Trotz MP4-Prüfung und Dekodierprobe kurz vor Ende können einzelne beschädigte Stellen unentdeckt bleiben.
3. **Katalog**. Für 171 Filme stehen gemeinsame Metadaten mit 28 Hauptreihen und 41 Trailer-Zuordnungen bereit. Bei allen 39 deutschen Trailerseiten ließen sich die Zuordnung und der Anfang einer MP4-Datei bestätigen. Beim Askaban-Test in 0.5.5 am Mac spielte der stumme deutsche Trailer nach 2,86 Sekunden einschließlich der Wartezeit. Die anderen 38 wurden dabei nicht vollständig abgespielt. Verfügbarkeit und Zuordnung hängen vom Anbieter ab. Titel ohne sichere Daten können fehlen. Bei widersprüchlichen Karten und Detailseiten bleibt die Zuordnung gesperrt. Verneinte Tonspuren gelten nicht als Beleg für die gesuchte Sprache. Die KI-Suche nutzt 947 lokal vorberechnete mehrsprachige Vektoren mit 64 Dimensionen. Das begrenzt seltene Formulierungen. Keine Suchanfrage geht an einen externen KI-Dienst. Laufzeit- und Sprachfilter verlangen bestätigte Angaben.
4. **Räume und Profile**. Für Together und Film-Match ist je Person ein eigenes angemeldetes Hauptprofil nötig. Film-Match gleicht bis zu 200 Kennungen pro Person ab. Windows und Mac prüfen vor dem Ja und nochmals beim Start des Treffers die eigene Datei oder den Katalogeintrag. Der Player prüft die tatsächliche Abspielbarkeit vor dem Countdown. Unterschiedlich geschnittene Kopien ohne Versionsangabe und mit praktisch identischer Dauer können ununterscheidbar bleiben. Gast- und Zusatzprofile bleiben lokal. Wrapped berücksichtigt nur tatsächliche neue Messintervalle, die Erfassung kann auf jedem Gerät abgeschaltet werden.
5. **Betrieb**. Die lokale Suche benötigt keinen kostenpflichtigen KI-Zugang. Während eines gemeinsamen Abends fragen die Apps den Raum regelmäßig per HTTPS ab. Datenbank, Netzwerk, Paketdownloads und Builds nutzen die vorhandenen Dienstkontingente. Eine Kostenfreiheit bei beliebigem Verkehr ist damit nicht belegt.

## Ausgangslage am 31. Dezember 2026

Die folgende Bestandsaufnahme beschreibt den Stand vor der Umsetzung.

| Nr. und Funktion | Windows x64 | macOS | iPhone | Fire TV | Samsung Tizen |
|---|---|---|---|---|---|
| 01 Trailer | Cover | Cover | Touch fehlt | Fokus fehlt | Fokus fehlt |
| 02 Startseite | Feste Reihen | Feste Reihen | Feste Reihen | Feste Reihen | Feste Reihen |
| 03 Reihen und Empfehlungen | Keine Reihen-IDs | Keine Reihen-IDs | Offen | Offen | Offen |
| 04 Farben | Statisch | Statisch | Statisch | Statisch | Statisch |
| 05 Qualität | Manuell | Manuell | Erste Quelle | MediaPlayer | Lokale Vorarbeit |
| 06 Reise | Warteschlange | Warteschlange | Planung fehlt | Planung fehlt | Planung fehlt |
| 07 KI-Suche | Textindex | Textindex | Textsuche | Textindex | Textsuche |
| 08 Together | Offen | Offen | Offen | Offen | Offen |
| 09 Matching | Offen | Offen | Offen | Offen | Offen |
| 10 Wrapped | Nur Positionen | Nur Positionen | Nur Positionen | Nur Positionen | Nur Positionen |
| 11 Quellen | Ausweichquelle | Ausweichquelle | Offen | Auswahl | Ausweichquelle |

### Ursprüngliche Auslieferung und Tests

- Windows und Mac starten bei main 5758ed6, GitHub v0.4.11 und mac-v0.4.11. Windows x64 per Tag und GitHub Actions mit signiertem Manifest. Mac lokal universal mit bestehendem Schlüssel für die Updates, ZIP, DMG, Manifest und Signatur als separates Pre-Release. Node, Electron mit eigenen Videos, Offline-Neustart, frühere Updater und Installationskopie sind verfügbar.
- iPhone startet bei codex/ios 5ec3bdd und den lokalen Änderungen. Simulator, Gerätetarget und Entwicklungsidentität verfügbar. Kein öffentlicher iOS-Autoupdater im Repo. Signierbare Pakete und TestFlight getrennt prüfen.
- Fire TV startet bei codex/fire-tv 2fc8112 mit lokaler 0.1.8. Letzte GitHub-APK firetv-v0.1.7. Android-TV-Emulator, Build-Tools und gleicher APK-Schlüssel verfügbar. Der Installer benötigt die Systembestätigung.
- Samsung TV startet bei codex/samsung-s95f 711b742 und lokalen Änderungen bis 0.3.0. Tizen-SDK und Geräteprofil lokal. Kein öffentlicher WGT-Updater. Gerätebezogene Zertifikate bleiben privat. Webtests, Paketprüfung und AVPlay-Doppel separat vom Fernseher dokumentieren.
- Alle Plattformen behalten App-Kennung, lokale Profile und bestehende Synchronisation. Die alten Arbeitskopien bleiben erhalten. Keine privaten Kataloge, Geräteprofile oder Schlüssel ins Git-Repository.

### Ursprüngliche Arbeitspakete

1. Authentifizierte Räume mit verbindlicher Serverzeit, privaten Stimmen und unabhängigen Clients. Vertrag in [TOGETHER-API.md](TOGETHER-API.md). Kein öffentlicher Realtime-Kanal. Zunächst Migration sowie Last-, Zugriffstests und Zeitmessung.
2. Tatsächliche Katalogdaten haben teils nur Titel, Poster und Jahr, teils IMDb. Es fehlen verlässlich Trailer, Reihenfolge, Version, Laufzeit und Audiosprache. Kuratierte ID-Zuordnungen, explizite Metadaten und lokale semantische Vektoren ergänzen. Unbekannte Werte nicht als Treffer werten.
3. Profilgebundene Startseite, Reiseübergabe und echte Betrachtungsintervalle getrennt von kinotix_sync. Keine rückwirkenden Spielzeiten aus vorhandenen Positionen errechnen.
4. Integration, Bedienung und Wiederanlauf pro Plattform, anschließend signierte Kanäle prüfen und tatsächliche Veröffentlichung mit Downloadprüfung dokumentieren.
