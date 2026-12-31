# Aufgabe für das MacBook

## 31. Dezember 2026 · Desktop 0.5.5

Die Pakete für beide Kanäle stammen aus `c804a41`. Alle 140 automatisierten Tests im [Windows-Build](https://github.com/Nevio197/KinoTix/actions/runs/53040962172) und 159 Mac-Tests bestanden. Hinzu kamen Durchläufe der gepackten Oberflächen für Katalog, Bedienung und Downloads. Bei der Prüfung der Downloads wurde eine abgeschnittene MP4 mit gültigem Vorspann und abspielbarem Anfang erkannt. Der verkürzte Inhalt einer 30 Sekunden langen Datei und eine reine Tondatei wurden auch im über den Updater installierten Mac-Paket abgewiesen. Der gültige Vergleichsfilm ließ sich öffnen.

- **Mac-Update**. Aus 0.4.11 und 0.5.4 aktualisierte der reguläre Mac-Kanal zwei getrennte Testinstallationen. Beide starteten als 0.5.5 mit eigenem Prozess und Fenster, behielten die alte App als Sicherung und übernahmen zwei Profile, Merkliste, Abspielstand und drei Downloads. Beim nächsten Start ohne Katalog liefen die lokalen Dateien und der Wechsel zur nächsten Folge. Beim Beenden eines Testplayers protokollierte Chromium einmal eine fehlende Grafikressource. Die Prüfung der Offline-Folge und die Entfernung der Testdateien liefen dabei bis zum Ende. Die persönliche Installation wurde nicht ersetzt.
- **Windows-Update**. Der [öffentliche Updater auf Windows x64](https://github.com/Nevio197/KinoTix/actions/runs/53042083134) wechselte von 0.5.4 auf 0.5.5. Die bisherigen Profile, Merkliste, Position und drei Offline-Dateien blieben in der aktualisierten App erhalten. Der Updater aus 0.4.11 prüfte unter nachgebildeter Windows-Umgebung auf dem Mac das Manifest und lud die vollständige EXE. Ein direkter Installationslauf von 0.4.11 auf 0.5.5 auf Windows wurde nicht ausgeführt. Nach dem [gemeinsamen Filmabend](qa/README.md#zwei-kopien-und-wiedereinstieg-mit-055) prüfte die aktualisierte Windows-App HLS und die gedrosselte Datei. Sie wechselte nach 6,7 Sekunden herunter auf 360p und bei 46,5 Sekunden zurück auf 720p. Englischer Ton und deutsche WebVTT-Untertitel blieben ausgewählt.
- **Pakete**. Die beiden signierten Manifeste ließen sich mit den bisherigen Schlüsseln prüfen. Das Universal-ZIP aus beiden Aktualisierungen und das erneut geladene DMG stimmten mit den gebauten Exemplaren überein. Das DMG enthielt arm64 und x86_64, die App bestand die lokale Signaturprüfung. Beide Desktop-Pakete enthalten die 64 geprüften Programmdateien und das erwartete Startvideo. Die [Paketliste](qa/PAKETE.md) zeigt Größe und Prüfsumme jeder öffentlichen Datei. Apple-Notarisierung, Windows-Authenticode und ein Start auf einem Intel-Mac fehlen weiterhin.
- **Suche und Wiedergabe**. Der stumme deutsche Trailer zu Teil drei startete am Mac nach 2,861 Sekunden einschließlich Verweilzeit. Die Hauptreihe zeigte 1, 2, 4, 5, 6, 7, 8, danach folgte eine separate Empfehlung. Acht Fenstergrößen, Startreihen, Profilwechsel und Abschalten der Vorschau wurden geprüft. Die Qualitätsprüfung mit gedrosseltem Abruf im Desktop-Quellstand schaltete nach 6,7 Sekunden von 720p auf 360p und bei 46,6 Sekunden zurück. Englischer Ton und deutsche WebVTT-Untertitel blieben ausgewählt. Die automatische Auswahl berücksichtigte bei zwei Testdateien die deutsche Kinofassung, obwohl die englische Datei weniger Speicher benötigte.
- **Reisemodus**. Das Beispiel mit sechs Stunden und 15 GB ergab acht Folgen in Staffelreihenfolge. Geprüft wurden Tausch, Bestätigung, Offline-Prüfung, Neustart ohne Katalog und fehlende Datei. Auch eine zuvor pausierte Aufgabe unterliegt beim Start des Pakets dem bestätigten Budget. Für eine vollständige Prüfung aller Bilder ist die Stichprobe ungeeignet.

## 31. Dezember 2026 · Desktop 0.5.4

Beide Desktop-Releases basieren auf `6b5d4db`. Der [Windows-Build](https://github.com/Nevio197/KinoTix/actions/runs/53036556709) bestand 110 Tests und die Mac-Ausgabe 129 Tests. Die gepackten Player prüften zusätzlich Kataloge, Bedienung und Downloads. Bei einer gleich langen Audio-Datei blieb die Bereitschaft aus. Ein erneuter Versuch im Raum prüfte den Inhalt noch einmal. Eine geeignete Videoquelle ließ sich automatisch verwenden. Beim manuellen Wechsel von einer funktionierenden zu einer fehlerhaften Quelle zog die App die Bereitschaft bis zur Wiederherstellung der alten Quelle zurück.

- **Windows-Updater**. Der [direkte Sprung von 0.4.11 auf 0.5.4](https://github.com/Nevio197/KinoTix/actions/runs/53037286216) öffnete die aktualisierte App mit beiden Profilen, Merkliste, Abspielposition und drei lokalen Downloads. Nach einem weiteren Neustart spielten die Dateien auch ohne Katalog ab. Der gedrosselte Abruf schaltete nach 6,7 Sekunden herunter und bei 46,5 Sekunden wieder hoch. Das signierte Manifest, die EXE-Prüfsumme, alle 63 Programmdateien im Installer und der bisherige Updateschlüssel wurden mit dem erwarteten Stand verglichen.
- **Mac-Updater**. Die beiden öffentlichen Versionen 0.4.11 und 0.5.3 als getrennte Testinstallationen luden die ZIP-Datei, aktualisierten sich beim Beenden und behielten die bisherige App als Sicherung. Die neue Version startete jeweils mit eigenem Prozess und Renderfenster. Beide Profile, die Merkliste, der Abspielstand und alle drei Downloads blieben erhalten. Ohne Katalog spielten die gespeicherten Dateien ab. Beide Archive und die App-Dateien stimmten mit dem getesteten Paket überein. Das erneut heruntergeladene DMG bestand die Prüfungen von Abbild, Signatur und beiden Prozessorarchitekturen. Der praktische Start erfolgte auf Apple Silicon.
- **Vorschau und Katalog**. Im Mac-Paket startete der stumme deutsche Trailer zu Teil drei nach 2,942 Sekunden einschließlich Wartezeit. Der Player erkannte 640 × 480 Pixel und 98,2 Sekunden. Die Reihe zeigte 1, 2, 4, 5, 6, 7, 8. Die separate Empfehlung, acht Fenstergrößen, widersprüchliche Metadaten, Profilwechsel, Abschalten der Vorschau und Statistik wurden geprüft.
- **Wiedergabe**. Im Mac-Paket wechselte die automatische Auflösung unter Drosselung nach 6,7 Sekunden auf 360p und bei stabiler Verbindung nach 46,7 Sekunden auf 720p. Englischer Ton und deutsche WebVTT-Untertitel blieben ausgewählt. Bei der Wiederaufnahme um Sekunde 16 war das erste sichtbare Bild der Ersatzquelle bei 16,022 Sekunden. In der zusätzlichen Gegenprobe mit zwei angemeldeten Playern blieb der frühere Abspielstand bei 120 Sekunden erhalten, bis bei passender Fassung tatsächlich abgespielt wurde.

## 31. Dezember 2026 · Desktop 0.5.3

Der [Windows-Build](https://github.com/Nevio197/KinoTix/actions/runs/53030705570) bestand 107 Tests und die Mac-Ausgabe 126. Hinzu kamen die automatisierten Bedienabläufe im Paket. Die 63 geprüften Programmdateien im öffentlichen Windows-Installer und in der Universal-App entsprachen dem [Quellstand](https://github.com/Nevio197/KinoTix/tree/3ead6f0986e08661162ba340d55b1c49238049c9). Bei den Windows-Textdateien wurde der Zeilenumbruch vereinheitlicht. Die bisherigen öffentlichen Schlüssel akzeptierten die signierten Manifeste. Der [Paketbericht](qa/PAKETE.md) enthält die einzelnen Downloads und die SHA-256-Werte.

- **Windows-Updater**. Beim [direkten Sprung von 0.4.11 auf 0.5.3](https://github.com/Nevio197/KinoTix/actions/runs/53031850498) lud die öffentlich installierte App die neue EXE selbst. Nach dem Schließen aktualisierte sie sich, öffnete wieder ein Fenster und behielt zwei Testprofile, die Merkliste, den Abspielstand und drei Testdownloads. Der installierte Player wechselte bei 6,7 Sekunden von 720p auf 360p und bei 46,5 Sekunden zurück auf 720p. Die Zielposition beim Quellenwechsel stimmte ebenso wie auf dem Mac auf 22 ms genau.
- **Mac-Updater**. Die beiden öffentlich bezogenen Versionen 0.5.2 und 0.4.11 starteten in eigenen temporären Verzeichnissen auf Apple Silicon. Beide luden das ZIP von GitHub, installierten beim Beenden die neue App und behielten die alte als Sicherung. Die vollständige Signaturprüfung beider App-Paare und die Datenträgerprüfung des erneut heruntergeladenen DMG waren erfolgreich. Die installierten Programmarchive waren bytegleich mit dem lokalen Build. Beide Fensterprozesse starteten mit eigenen Testdaten und beendeten sich sauber. Zwei Profile, Merkliste, Abspielstand und drei Testdownloads blieben bei beiden Wegen erhalten. Weiterschauen ohne Katalog, nächste Folge und Löschen der Testdateien gelangen ohne Medienanfrage im Netz.
- **Vorschau und Katalog**. Im Mac-Paket startete der deutsche Trailer zu Teil 3 von Harry Potter nach 2,863 Sekunden einschließlich Wartezeit. Der Player dekodierte zehn Bilder bei 640 × 480 Pixeln, stumm und ohne Eintrag in Verlauf oder Wrapped. Die gemeldete Laufzeit betrug 98,2 Sekunden. Bei den übrigen deutschen Zuordnungen wurden Seitentitel, Videoformat und der Dateianfang geprüft. Die Detailseite bestand die Kontrolle in acht Fenstergrößen.
- **Fassungen und Qualität**. Bei einer Zielposition von 16 Sekunden war das erste sichtbare Ersatzbild im MP4-Test bei 16,000 Sekunden und im HLS-Test bei 16,022 Sekunden. Die Rückkehr zur vorherigen Fassung bei fehlender manueller HLS-Stufe war erfolgreich. Bei gedrosseltem Datentransfer wechselte der Mac von 720p bei 6,7 Sekunden zu 360p und bei 46,7 Sekunden zurück. Englischer Ton und deutsche Untertitel blieben ausgewählt.
- **Zwei Mac-Prozesse mit getrennten Konten**. Bei Film-Match fehlte die lokale Datei vor der Ja-Stimme und anschließend vor dem Start des Treffers. Beide Aktionen wurden abgewiesen. Die Runde blieb bestehen und ließ sich nach Rückkehr der Datei starten. Bei dauerhaft fehlenden HLS-Segmenten stand die MP4-Ersatzquelle nach 12,876 Sekunden zur Verfügung. 377 eingependelte Bildpaare lagen höchstens 917 ms auseinander, davon 269 Paare in laufender Wiedergabe mit höchstens 696 ms Abstand. Die Versuche über zwei Netze stehen im [Together-Protokoll](qa/README.md).
- **Diagnosemeldungen**. Im Mac-Pakettest erschienen bei deaktivierter Grafikbeschleunigung zwei Chromium-Meldungen zu nicht mehr vorhandenen Bildspeichern. Beim direkten Updateversuch meldete macOS einmal einen ungültigen Wert für die Prozessdrosselung. Die Wiedergabe, der Wechsel zur nächsten Folge und die Offline-Prüfungen liefen in beiden Fällen zu Ende. Ein Test auf einem Intel-Mac steht aus.

## 31. Dezember 2026 · Direkte Updates auf 0.5.2

Der [Windows-Build](https://github.com/Nevio197/KinoTix/actions/runs/53028287247) bestand 102 automatisierte Tests. Auf dem Mac waren es 121. Hinzu kamen jeweils die Prüfungen im gepackten Player. Der heruntergeladene Windows-Installer und das öffentliche Mac-Paket enthielten die 63 geprüften Programmdateien aus dem [Quellstand](https://github.com/Nevio197/KinoTix/tree/f5cca1fb0093b1191982d7cb3e20d7bde6e1a6bc). Beide alten Update-Schlüssel bestätigten die neuen Manifeste. Der Mac-Test prüfte außerdem beide Architekturen, das DMG und die ad-hoc signierten Programme.

- **Windows x64**. Im [direkten Versuch ab 0.4.11](https://github.com/Nevio197/KinoTix/actions/runs/53029442203) lud der installierte Player die EXE von GitHub. Das Update lief beim Schließen, die neue App startete und übernahm beide Profile, Merkliste, Abspielstand und drei Testdownloads. Im getrennten Videotest wechselte der Player bei 6,7 Sekunden zu 360p und bei 61,9 Sekunden zurück zu 720p. Die zusätzliche Prüfung von 0.5.1 auf 0.5.2 lief vor dem [gemeinsamen Filmabend](qa/README.md).
- **Mac mit Apple Silicon**. Sowohl die öffentliche 0.4.11 als auch die 0.5.1 installierten das ZIP von GitHub beim Beenden und sicherten die vorige App. Der Erstversuch mit dem Testordner unter Dokumente blieb beim erneuten Start vor dem Renderer hängen. Auch 0.4.11 blockierte dort. Die Stichproben beider Prozesse zeigten einen wartenden Dateizugriff. Die genaue Ursache ist offen. Dieselbe aktualisierte App mit einer Kopie der Testdaten startete aus einem eigenen temporären Verzeichnis und beendete sich fehlerfrei. Der vollständige Direktversuch ab 0.4.11 lief dort vom ersten Start bis zum Offline-Test am selben Ort. Bei beiden Upgrades blieben die Daten erhalten. Es wurden keine persönlichen Installationen ersetzt.
- **Qualitätsautomatik auf dem Mac**. Im ersten Durchlauf bei hoher Systemlast gelang die Hochstufung innerhalb der 60 Sekunden nach der Herabstufung nicht. Bei der instrumentierten Wiederholung gelang sie bei 45,7 Sekunden, im vollständigen Pakettest bei 46,2 Sekunden. Englischer Ton und deutsche Untertitel blieben ausgewählt.
- **Gegenprobe beim Quellenwechsel**. Bei einem dauerhaften Ausfall von HLS wechselte 0.5.2 im lokalen Zweierlauf nach rund 12,8 Sekunden zur MP4-Ersatzquelle. Während die Gruppe wartete, zeigte der neue Decoder bei einer Messung das Anfangsbild des Films. Das ergab kurz 8,5 Sekunden Bildabstand. In laufender Wiedergabe lag der größte eingependelte Abstand bei 670 ms. Der Abschnitt zu 0.5.3 beschreibt die Korrektur und die Wiederholung.

## 31. Dezember 2026 · Windows und macOS 0.5.1

Der [Windows-Build](https://github.com/Nevio197/KinoTix/actions/runs/53023284830) bestand 95 automatisierte Tests und die Prüfung des gepackten Players. Das Mac-Paket bestand 114 Tests einschließlich der Mac-spezifischen Updateprüfungen. Auf beiden Systemen liefen Katalog, Oberfläche, Reiseplanung, Downloadwarteschlange und Offline-Neustart. Die Windows-EXE und die Mac-App stimmen für die 63 geprüften Programmdateien mit dem markierten Quellstand überein. Unter Windows wurden plattformspezifische Zeilenumbrüche berücksichtigt. Beide Update-Manifeste ließen sich mit dem bisherigen Vertrauensschlüssel der jeweiligen Plattform prüfen.

Die unmodifizierte Mac-App 0.5.0 aus dem ersten automatischen Update erhielt ein eigenes Testverzeichnis mit zwei Profilen, Merkliste, Abspielposition und drei Downloads. Die App lud beim Start das neue ZIP von GitHub, prüfte es und installierte 0.5.1 beim regulären Beenden. Ihre lokale Sicherung enthielt 0.5.0. Beide Apps bestanden die vollständige Signaturprüfung. Das heruntergeladene ZIP und das installierte Programmarchiv stimmten bytegenau mit den geprüften lokalen Exemplaren überein. Das separat von GitHub geladene DMG bestand zusätzlich die Datenträgerprüfung. Nach dem erneuten Start blieben die Daten erhalten. Weiterschauen ohne Katalog, Aufruf der nächsten Folge und anschließendes Entfernen der Testdateien gelangen ohne einzigen Medienabruf im Netz.

Auf dem Mac wechselte der Player bei gedrosseltem Datentransfer nach 6,7 Sekunden von 720p zu 360p und bei stabiler Verbindung nach 46,8 Sekunden zurück. Englischer Ton und deutsche WebVTT-Untertitel blieben erhalten. Ein unpassender Schnitt wurde beim Probeladen verworfen. Ein separater HLS-Test prüfte die Automatik, die manuelle Stufenwahl und das Rückgängigmachen eines unpassenden Quellenwechsels.

Im [Windows-Updatetest](https://github.com/Nevio197/KinoTix/actions/runs/53025224502) wurde 0.5.0 auf einem frischen Windows-x64-Rechner installiert. Die alte App lud 0.5.1 selbst herunter und aktualisierte sich beim Schließen. Nach dem Wiederöffnen bestätigte der Test beide Profile, die Merkliste, die Abspielposition und alle drei Offline-Dateien. Die aktualisierte App bestand anschließend den privaten Film-Match- und [Together-Test](qa/README.md) mit dem Mac über getrennte Netze sowie getrennte HLS- und Dateiversuche mit 720p, 360p und erneuter Hochstufung auf 720p.

Die Windows-Version wird über das [stabile Release](https://github.com/Nevio197/KinoTix/releases/tag/v0.5.1) und die Universal-App über das [separate Mac-Release](https://github.com/Nevio197/KinoTix/releases/tag/mac-v0.5.1) verteilt. Der Mac-Test lief auf Apple Silicon. Beide Architekturen sind im Paket enthalten. Authenticode für Windows, Apple-Notarisierung und ein Test auf einem Intel-Mac bleiben offen.

## 31. Dezember 2026 · Veröffentlichung von 0.5.0

Unter [Windows x64](https://github.com/Nevio197/KinoTix/actions/runs/53019751216) und unter macOS wurden isolierte Installationen der veröffentlichten 0.4.11 mit zwei Testprofilen, Favorit, Abspielposition und drei Downloads angelegt. Beide alten Apps bezogen 0.5.0 über ihren öffentlichen Updatekanal und installierten beim Beenden die neue Version. Unter macOS blieb die Vorgängerversion im eigenen Installationsordner als Sicherung erhalten. Nach dem Neustart ließen sich die gesicherten Videos ohne Katalog weiterschauen und die nächste Folge öffnen. Persönliche Anwendungsordner blieben unangetastet.

Der [Together-Test](qa/README.md) über verschiedene Netzwerke umfasst sowohl Playerpositionen als auch nummerierte Videobilder. [iPhone und macOS](qa/iphone/README.md) und [Fire TV und macOS](qa/fire-tv/README.md) wurden zusätzlich auf demselben Testrechner kombiniert.

## Archiv

## 31. Dezember 2026 · Windows und macOS 0.4.11

[Windows-Installer und Update-Dateien](https://github.com/Nevio197/KinoTix/releases/tag/v0.4.11) · [Windows-Build mit Testprotokoll](https://github.com/Nevio197/KinoTix/actions/runs/52994032859) · [Mac-Ausgabe vom 22. Dezember](https://github.com/Nevio197/KinoTix/releases/tag/mac-v0.4.11)

- **Windows x64** – 45 Node-Tests und der Electron-Netzwerktest bestanden. Der Build prüfte das gepackte Programm aus `win-unpacked` mit Electron 45.3.2. Die EXE enthält den erwarteten x64-Player, das Intro und die Kontokonfiguration. Das Update-Manifest ist signiert. Für den Installer ist kein Authenticode-Zertifikat hinterlegt.
- **macOS** – 64 Node-Tests und der Electron-Netzwerktest bestanden. Der gemeinsame Programmstand wurde auf Apple Silicon mit einer separaten Test-App und einem leeren Profil geprüft. Die veröffentlichte Mac-Ausgabe bleibt unverändert.
- **Beide Systeme** – Ein lokaler Testkatalog lieferte ein Video in einer Film- und einer Serienansicht. Geprüft wurden das Startintro, die Qualitätsauswahl, sechs Fensterbreiten, Pause, Fortsetzen per HTTP-Teilabruf, Warteschlange und Vorschaubilder. Nach einem Neustart ohne Katalog und Testserver liefen die lokale Wiedergabe, das Fortsetzen an der gespeicherten Position, die nächste Folge und das Entfernen der Downloads.
- **Update von Windows 0.4.10** – Der Updater und der öffentliche Schlüssel aus dem bisherigen Installer wurden in einem isolierten Test auf dem Mac verwendet. Der Updater hat die Signatur akzeptiert, den öffentlichen Installer vollständig geladen, Größe und SHA-256 geprüft und die Installation als bereit gemeldet. Die Installation auf einem Windows-PC sowie ein Live-Abgleich zwischen zwei Geräten stehen aus.

## 22. Dezember 2026 · Mac-Vollversion 0.4.11

- **Gebaut und installiert** – Das Universal-Paket mit der Kennung `de.kinotix.desktop` läuft auf diesem Apple-Silicon-Mac unter `/Applications/KinoTix.app`. Die Versionsanzeige und der Reiter Downloads wurden dort geprüft. Die 41 Programmdateien entsprechen dem Quellstand. Update- und Kontokonfiguration stimmen mit der Vorgängerversion überein. Die vorherige Version wurde lokal gesichert.
- **Paketprüfung** – `dist/KinoTix-0.4.11-macOS-universal.dmg` hat die Prüfsummenprüfung bestanden. Die Anwendung im eingebundenen DMG entspricht der installierten App. Ad-hoc-Signatur gültig, keine Apple-Notarisierung. Intel-Architektur im Paket vorhanden, kein Lauf auf einem Intel-Mac.
- **Tests** – Alle 64 Node-Tests und der bestehende Electron-Netzwerktest bestanden. Der neue Test mit Electron 45.3.2 und einem selbst erzeugten H.264-Clip hat Größenwahl, Warteschlange, Pause, Teilabruf, Vorschaubilder, sechs Fensterbreiten und Offline-Wiedergabe geprüft. Nach dem Prozessneustart ohne Katalog und Testserver funktionierten die gespeicherte Position, der Wechsel zur nächsten Folge und das vollständige Entfernen der Testdateien. Der Test lief auch mit dem installierten `app.asar`.
- **Live-Prüfung** – Katalogdaten für Film und Serie, Größen der drei Varianten und HTTP-Teilantworten wurden überprüft. Die vollständigen Downloads stammen aus dem lokalen Test. Ein separater Lasttest übertrug 2 GiB generierte Daten in eine Datei. Der Cache des separaten Testprofils blieb bei 16 KiB.
- **Update von 0.4.10** – Die Testkopie stammt aus der ZIP-Datei des öffentlichen Mac-Releases. Die SHA-256-Prüfsumme stimmt mit der von GitHub überein. Mit lokal bereitgestellten Release-Daten prüfte der bisherige Updater das signierte Manifest und die ZIP-Datei. Der Installationshelfer tauschte die App beim Beenden des Testprozesses aus und behielt die vorherige Version. Beide Pakete bestanden die Signaturprüfung.
- **Erneute Prüfung** – Alle 64 Node-Tests bestanden. Der erneute Electron-Start in der Testumgebung scheiterte bei der macOS-Fensterinitialisierung. Das installierte `app.asar` war bytegleich mit dem zuvor unter Electron geprüften Paket.
- **Release-Kanal** – Nur `mac-v0.4.11` als GitHub-Pre-Release verwenden. Die vier Dateien sind DMG, ZIP, Update-Manifest und Signatur. Der Abruf über den öffentlichen Kanal kann erst nach Veröffentlichung geprüft werden. Windows und die separate Mac-Testversion bleiben unverändert.

### Download-Test wiederholen

`ELECTRON` muss auf das Electron-Programm aus der Buildversion zeigen. Das Skript benötigt ein neues leeres Testverzeichnis. Ohne `KT_PACKAGE` prüft es die Dateien aus `app/`. Zum Testen des Pakets aus dem Repository-Stamm ausführen.

```sh
node --test scripts/*.test.cjs
qa="$(mktemp -d)"
export QA_VIDEO="$qa/clip.mp4" QA_OUT="$qa"
export KT_PACKAGE="$PWD/dist/mac-universal/KinoTix.app/Contents/Resources/app.asar"
ffmpeg -v error -f lavfi -i "testsrc2=s=640x360:r=24:d=25" -f lavfi -i "sine=f=430:d=25" \
  -c:v libx264 -preset fast -crf 22 -movflags +faststart -c:a aac -b:a 64k "$QA_VIDEO"
"$ELECTRON" --user-data-dir="$qa/profile" scripts/downloads.electron.cjs
QA_RESTART=1 "$ELECTRON" --user-data-dir="$qa/profile" scripts/downloads.electron.cjs
```

## Stand vom 20. Dezember 2026 · Desktop 0.4.10

Eine HTTP-301-Antwort beim Laden einer Playerseite führte unter Electron 45.3.2 zu `Redirect was cancelled`. KinoTix übergibt jetzt jedes Weiterleitungsziel einzeln an die vorhandene Prüfung für HTTPS, erlaubte Hosts und DNS. Bei einer Browserprüfung hält die App weiterhin an. Die Suche übernimmt bei übereinstimmender Titel-ID die Serienangabe aus dem aktiven Profil.

| Plattform | Gebaut und installiert | Geprüft |
| --- | --- | --- |
| macOS | Universal-App für arm64 und x86_64, lokal auf Apple Silicon installiert. DMG und ZIP geprüft, Ad-hoc-Signatur gültig. | 52 Tests bestanden. Film und Serie im eigenen Player mit kopiertem Testprofil gestartet. 1080p, 720p, 360p, Positionswechsel, Pause, Vollbild, Escape, Suche und Fortsetzen nach Neustart geprüft. |
| Windows | Vorabtest mit Electron x64 in einer temporären Windows-VM. Den Installer baut GitHub Actions beim Tag `v0.4.10`. | 31 Tests für Katalog, Quellenwechsel und Netzwerk bestanden. Lokale Weiterleitung und Zeitüberschreitungen in Electron geprüft. Der Player setzte eine Testdatei an der gespeicherten Position fort. |

Der Updater aus Mac-Version 0.4.9 hat das signierte Manifest von 0.4.10 geprüft und das Paket in einer lokalen Testkopie für die Installation vorbereitet. Der [Windows-Kanal](https://github.com/Nevio197/KinoTix/releases/tag/v0.4.10) und der [Mac-Kanal](https://github.com/Nevio197/KinoTix/releases/tag/mac-v0.4.10) haben getrennte Release-Tags. Die Mac-App ist nicht von Apple notarisiert. Der geräteübergreifende Test der Synchronisierung steht noch aus.

Die Tests laufen mit `node --test scripts/*.test.cjs`. Zusätzlich prüft `electron scripts/catalog-fetch.electron.cjs` den Netzwerkzugriff mit einem lokalen HTTP-Server. Dafür die Electron-Version aus `windows/build-config.cjs` verwenden.

## Ursprünglicher Testauftrag

Teste **KinoTix 0.4.4** aus diesem Quellcode auf macOS. Verwende für Release-Tests die App-ID `de.kinotix.desktop` und die eigenen Zugangsdaten für Signierung und Notarisierung.

## 1. Eigenen Player prüfen

1. Im Repo-Ordner Node.js 24 nutzen und diese Befehle ausführen.

   ```sh
   npm ci --ignore-scripts --prefix app
   npm ci --ignore-scripts --prefix windows
   npm run mac --prefix windows
   ```

2. Die App aus `dist/` öffnen. Im Fenster muss die Hauptnavigation sichtbar bleiben. Unter ihr liegt das Video mit eigenen einblendbaren Bedienelementen. Im Vollbild sollen diese Bedienelemente gleich aussehen und die Zeitleiste benutzbar bleiben. Escape prüfen.
3. Eine eigene MP4-Datei abspielen. Lautstärke im Fenster und im Vollbild ändern, auch stumm schalten, die App beenden und neu starten. Danach Pegel und gespeicherten Wiedergabestand prüfen.
4. Die [Beispielliste](../examples/medienliste.json) mit eigenen Testvideos in den dort genannten Dateien nachstellen und importieren. In derselben Folge Quelle und Qualität wechseln. Zeitposition, Pause und Lautstärke sollen erhalten bleiben. Zur nächsten Folge wechseln und den automatischen Countdown einmal abbrechen.
5. Bild-in-Bild öffnen und schließen. Den Schlaftimer auf **Nach diesem Video** setzen und prüfen, dass am Ende keine weitere Folge startet.
6. Mit zu den Testvideos passenden Marken prüfen, dass Intro und Abspann springen, Rückgängigmachen wirkt und eine Abspannszene abgespielt wird. Prüfe auch ein Video ohne Marken. [Zeitmarken und Importformat](ZEITMARKEN.md)
7. In der Mediathek nach angefangener Wiedergabe die große Karte unter **Weiterschauen** prüfen. Sie zeigt Restlaufzeit und Fortschritt. Startseite, Titelansicht und Dialoge an einem kleinen Fenster sowie im Vollbild prüfen.
8. Beim Darüberfahren über die Zeitleiste die Bildvorschau prüfen. Mit zwei AAC-Tonspuren die Sprache wechseln. Eine absichtlich unbrauchbare erste Quelle mit einer intakten zweiten Quelle testen. Folge, Position, Pause, Qualität und bevorzugte Tonspur sollen beim Wechsel erhalten bleiben.
9. Unter **Hinzufügen** einen direkten Videolink, einen HTTPS-Link zu einem KinoTix-Katalog und eine einfache Webseite prüfen. Die ersten beiden lassen sich übernehmen. Für die Webseite erscheint ein Hinweis. Über die gemeinsame Dateiauswahl je eine Videodatei, Medienliste und Katalogdatei testen.
10. Mit einem frischen Profil unter **Einstellungen → Verbindung** den Modus **Automatisch** prüfen. Einen HTTPS-Testkatalog laden, dessen Name über das System-DNS nicht aufgelöst wird, aber über verschlüsseltes DNS erreichbar ist. Katalog, Suche und Wiedergabe prüfen. Der Verbindungsdialog soll jetzt sicheres DNS als aktiv anzeigen. Anschließend die Modi **System-DNS** und **Immer sicheres DNS** jeweils nach einem Neustart prüfen.
11. Mit einem Katalog prüfen, dass Startseite, Karten und Titelansicht die zugehörigen Cover anzeigen. Verwende für den Test eine Titelkarte mit einem Logo vor dem eigentlichen, verzögert geladenen Cover.

## 2. Google-Konto und Gastmodus prüfen

- Erst Gastmodus testen und nach Neustart Fortschritt und Merkliste prüfen. Der Gastverlauf bleibt auf dem jeweiligen Rechner.
- Mit dem [Supabase-Projekt für KinoTix](SUPABASE.md) auf Mac und Windows dasselbe Testkonto anmelden. Auf Windows eine eigene Katalogdatei importieren, auf dem Mac denselben Katalog öffnen. Eine Folge auf Windows abspielen, synchronisieren und unter **Weiterschauen** auf dem Mac fortsetzen.
- In einem zusätzlichen lokalen Profil abspielen und prüfen, dass dessen Fortschritt auf diesem Gerät bleibt. Zum synchronisierten Verlauf über **Mein Profil** zurückwechseln. Abmelden, ein zweites Testkonto testen und nach dem Abmelden den Gastverlauf prüfen.
- Die Supabase-Projekt-URL und den Publishable Key in `app/supabase.json` für den Testbuild ablegen. Das Google-Client-Secret bleibt bei Supabase.

## 3. Signierung und Updates prüfen

- Der Mac-Build ist für Apple Silicon und Intel als Universal-App konfiguriert. Den nativen Test und die Hardware dokumentieren.
- Sobald Developer-ID-Signatur und Notarisierungszugang verfügbar sind, DMG und ZIP signiert bauen. Richte die Mac-Freigabe im öffentlichen KinoTix-Repo gemäß README ein.
- Zwei Testversionen mit verifizierbaren Updates erstellen. Ältere App öffnen, im Hintergrund laden lassen, regulär beenden und wieder öffnen. Versionsnummer und vorhandene lokale Daten prüfen. Zum Release gehören die Installer, das signierte Windows-Manifest `kinotix-windows-x64.json` samt `.sig` und für macOS `latest-mac.yml`.
- Ergebnis und offene Punkte im Repo festhalten. Die Windows-Funktionsprüfung lief mit Testvideos. Der Google-Login und die erste Synchronisierung liefen auf Windows gegen Supabase live. Der native Mac-Test, der Abgleich zwischen beiden Geräten und der Mac-Update-Test sind offene Aufgaben.
