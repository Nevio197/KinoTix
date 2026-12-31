# Fünf Plattformen in einem privaten Together-Raum

Am 31. Dezember 2026 liefen in zwei Netzen nacheinander zwei Gruppen mit je vier Playern. Der Mac, der [Windows-Testrechner](https://github.com/Nevio197/KinoTix/actions/runs/53038752501) und der Samsung-Player blieben durchgehend im Raum. Der Android-TV-Emulator verließ die erste Gruppe. Erst nach dessen Abschaltung startete der iPhone-Simulator und trat dem laufenden Film bei. Das hält die Ergebnisse beider Gruppen getrennt. Es liefen höchstens vier Player gleichzeitig.

## Aufbau

| Plattform | Ausführung | Bildmessung |
|---|---|---|
| [macOS](mac.json) | Apple Silicon, öffentliches Update 0.4.11 → 0.5.4 | HTML-Video und Canvas |
| [Windows](windows.json) | GitHub Actions, Windows x64, öffentliches Update 0.4.11 → 0.5.4 | HTML-Video und Canvas |
| [Samsung TV](samsung.json) | 0.4.4 aus dem entpackten WGT in Chromium | HTML-Video und Canvas |
| [Fire TV](firetv.json) | 0.2.4 im Android-TV-12-Emulator mit separater Teststeuerung | PixelCopy |
| [iPhone](ios.json) | 0.3.3 im iPhone-Simulator mit separater Teststeuerung | AVPlayer und dekodierte Pixel |

Die beiden Desktop-Tests öffneten das aktualisierte Programmarchiv mit dem zur App gehörenden Electron und einem isolierten Datenordner. Die beiden TV-Tests und der iPhone-Test liefen auf demselben Mac. Der Windows-Rechner nutzte einen anderen Internetzugang. Die fünf vorübergehenden Konten verbanden sich mit dem bereitgestellten Raumdienst. Es gab keine gemeinsame Dateifreigabe über den Raum. Jeder Client bezog das nummerierte Testvideo aus seinem eigenen Katalog. Die Testdatei enthielt ausschließlich synthetische Bildmarken mit 24 Bildern pro Sekunde, 640 × 360 Pixeln und 660 Sekunden Laufzeit. Ein bekannter Filmdatensatz diente der Zuordnung über die lokalen Kataloge hinweg.

## Erster Abschnitt mit beiden TV-Playern

Der [Gastgeber am Mac](https://github.com/Nevio197/KinoTix/blob/673120572f763a2ee445689aa98f5030a2c555c7/scripts/room-group.cjs) wartete auf alle vier bestätigten Videodateien und startete den Countdown. Bei ungefähr zehn Sekunden pausierte er und sprang im Stand auf Sekunde 32. Beim Sprung meldete Android zunächst schon 32 Sekunden, während PixelCopy noch Bild 239 und der Player den laufenden Suchvorgang meldete. 89 ms später zeigte auch der Decoder Bild 768. Die Messung erfasst beide Beobachtungen. Nach dem Fortsetzen folgte ein Sprung von Sekunde 48 auf Sekunde 80 und die Sperre der Bedienung für Gäste. Bei Sekunde 109 trat der Fire-TV-Player geordnet aus.

Von den 610 Android-Messungen der ersten Gruppe lagen 23 vor dem ersten lesbaren Bild. Danach waren alle Bildmarken lesbar. Android meldete 55 verworfene Bilder, davon 47 beim Korrigieren der Pause und acht beim Sprung auf Sekunde 80. Der Zähler nahm in der stabilen Phase nicht weiter zu.

## Später Einstieg mit dem iPhone

Während der Film bei gesperrter Steuerung weiterlief, nahm das iPhone den freien Platz ein. Bei der ersten Abfrage meldete der AVPlayer noch null Sekunden und lieferte kein Bild. Die Raumzeit lag bei 150,673 Sekunden. 84 ms nach dieser ersten Abfrage lieferte der Decoder bereits Bild 3.617. Eine Messung ab Öffnen der App oder ab Eingabe des Codes würde auch die Vorbereitungszeit einschließen. Auf das verspätete Beitreten folgten eine gemeinsame Pause bei 170,430 Sekunden und ein Sprung auf Sekunde 225. Bei der Pause korrigierte die iPhone-Uhr rund 596 ms zurück.

Das erste Bild erschien 633 ms nach der Beitrittsanfrage und 282 ms nach der Beitrittsbestätigung. Der Windows-Gast konnte während der Sperre keinen Sprung auslösen. Bei Sekunde 255 öffnete der Gastgeber die Steuerung wieder für alle. Windows hielt die Gruppe bei 258,401 Sekunden an und setzte sie fort. Beim letzten Stopp korrigierte die iPhone-Uhr rund 671 ms zurück. Am Ende verließen Samsung und iPhone den Raum. Danach stieg der Mac aus. Windows übernahm die Gastgeberrolle und verließ als letzter Teilnehmer den Raum.

## Auswertung

Die Zeitangaben in den Dateien sind relativ zum ersten Countdown-Ziel. Jeder Client ermittelte seine Zeitdifferenz zum Server aus den Raumantworten. Zu jeder Mac-Messung zählt nur die jeweils nächste Messung der anderen Geräte mit höchstens 80 ms Abstand zum Mac. Jede Stichprobe wird höchstens einmal verwendet. Zwei andere Geräte können daher bis zu 160 ms auseinander abgetastet worden sein.

Der Abstand einer Gruppe ist die größte minus die kleinste Bildnummer, umgerechnet in Zeit. Für den zeitkorrigierten Wert wird jede laufende Position mit der gemessenen Abspielgeschwindigkeit auf den letzten Abtastzeitpunkt der Gruppe fortgeschrieben. Ein eingependelt gewerteter Vergleich erfordert auf allen Geräten dieselbe Revision, denselben Wiedergabestatus, Verbindung zum Raum und mindestens 1,5 Sekunden seit beobachteter Zustandsänderung bzw. Zeitanker. Die Prüfung umfasst auch stehen gebliebene Bilder. Unlesbare Marken werden als fehlend gezählt. Der Test misst dekodierte Bilder. Er erfasst weder die Latenz physischer Bildschirme noch den Versatz des Tons.

| Gruppe | Gemeinsame Messspanne | Eingependelte Bildvergleiche | Median | 95. Perzentil | Maximum | Ohne Zeitkorrektur maximal |
|---|---:|---:|---:|---:|---:|---:|
| Mac, Windows, Samsung, Fire TV | 66,083 s | 444 | 42 ms | 293 ms | 410 ms | 375 ms |
| Mac, Windows, Samsung, iPhone | 86,663 s | 611 | 173 ms | 215 ms | 227 ms | 292 ms |
| Mac, Windows, Samsung einschließlich Gerätewechsel | 194,324 s | 1.423 | 96 ms | 185 ms | 372 ms | 375 ms |
| Mac und Windows einschließlich Gerätewechsel | 194,792 s | 1.432 | 60 ms | 166 ms | 335 ms | 292 ms |

Die letzten beiden Zeilen werten dieselben Messreihen noch einmal aus. Die vier Zeilen dürfen nicht addiert werden. Bei den Vierergruppen lag die größte Lücke zwischen zugeordneten Messungen bei 233 bzw. 466 ms. Unter den eingependelten Vergleichen waren 31 bzw. 55 Pausenbilder mit maximal 42 bzw. 0 ms Abstand. Die höchsten Abstände der eingependelten Playeruhren betrugen 401 bzw. 206 ms.

**Übergänge**. In der ersten Gruppe waren 547 der 566 Vergleichszeitpunkte vollständig mit Bildmarken belegt. Bei neun davon überschritt der unkorrigierte Bildabstand eine Sekunde, fünf beim Sprung im Stand und vier beim Sprung während der Wiedergabe. Die Spitze lag bei 32,042 Sekunden. In der zweiten Gruppe waren 733 von 735 vollständig. Zwei lagen beim Sprung auf Sekunde 225 über einer Sekunde mit maximal 54,583 Sekunden Abstand. Ein weiteres Mal waren es bei der letzten Gastpause 1,042 Sekunden. Nach dem Einpendeln überschritt keine Gruppe eine Sekunde.

| Decoder | Abfragen | Lesbare Bildnummern |
|---|---:|---:|
| Mac | 1.673 | 1.673 |
| Windows | 1.660 | 1.659 |
| Samsung | 2.147 | 2.146 |
| Fire TV | 610 | 587 |
| iPhone | 1.101 | 1.100 |

Ein Standbild kann in mehreren aufeinanderfolgenden Abfragen denselben Wert ergeben. Beim iPhone gab es 931 neu gelieferte Bilder. Bei allen 931 stimmte die aus dem Bild ausgelesene Nummer mit dem Zeitstempel überein. Vor dem ersten dekodierten Bild geht der noch uninitialisierte iPhone-Zeitwert von null Sekunden in den ungefilterten Uhrenvergleich ein. Das erklärt dort den Höchstwert von 150,606 Sekunden.

## Selbst nachrechnen

Im Projektverzeichnis ohne Anmeldung und ohne Zugriff auf den Raumdienst ausführen. Die Option `--phases` liefert zusätzlich die Einzelabschnitte.

```sh
node --test scripts/compare-group.test.cjs
node scripts/compare-group.cjs
node scripts/compare-group.cjs --phases
node scripts/compare-group.cjs docs/qa/gruppe mac windows
```

[Längere Internetmessungen auf Windows und Mac](../README.md) · [Prüfstand aller Plattformen](../../AUFTRAG-STATUS.md)
