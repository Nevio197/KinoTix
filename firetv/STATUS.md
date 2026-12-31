# KinoTix für Fire TV 0.2.4

## Öffentliches Update auf 0.2.4 vom 31. Dezember 2026

Die [GitHub-Vorabversion firetv-v0.2.4](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.4) enthält die [signierte Android-APK für Fire TV](https://github.com/Nevio197/KinoTix/releases/download/firetv-v0.2.4/KinoTix-0.2.4-FireTV.apk). Kurz nach Freigabe war der Download schon erreichbar, während die GitHub-Liste noch 0.2.3 als höchste passende Version auswies. Bei der Folgeprüfung mit den Kopfzeilen der TV-App war 0.2.4 die höchste unter 13 passenden Fire-TV-Versionen aus 32 Veröffentlichungen. Dateiname, Downloadziel, Größe und SHA-256 stimmten. Der unabhängige Download war bytegleich mit dem lokalen Paket, die Signaturen v2 und v3 waren gültig.

Zwei getrennte Android-TV-12-Emulatoren prüften nacheinander den eingebauten Updater. Beide Ausgangsversionen fanden und luden das öffentliche Paket selbstständig. Die Bedienung führte per Steuerkreuz von **Einstellungen → Software-Updates → Update installieren** über die Android-Bestätigung **Update** bis **Open**.

- **0.2.3 → 0.2.4** lief auf einer Kopie der bisherigen Testinstallation mit vorhandener Freigabe als Installationsquelle. Das Hauptprofil blieb aktiv, das Reiseprofil blieb erhalten. Die vollständigen Bildschirmaufnahmen der Startseite und der beiden Profile waren jeweils vor und nach dem Update bytegleich. Die Merkliste und **Weiterschauen** zeigten den Testfilm „flower“ weiter bei 0:02 von 0:05.
- **0.1.7 → 0.2.4** lief ohne Zwischenversion auf einem frischen Emulator. Der Test legte den Film im Hauptprofil auf die Merkliste, spielte ihn bis 0:02 von 0:05 ab und wechselte ins neu angelegte Reiseprofil. Android verlangte zunächst die Freigabe für KinoTix als Installationsquelle. Nach Bestätigung und erneutem **Update installieren** blieb das Reiseprofil aktiv und frei vom persönlichen Fortschritt des Hauptprofils. Der Wechsel zurück ins Hauptprofil zeigte den gemerkten Film und den unveränderten Fortschritt. Die temporäre Installationsfreigabe wurde anschließend auf den Ausgangswert zurückgesetzt.

Die Ausgangspakete entsprachen jeweils der unten dokumentierten SHA-256. In beiden Fällen blieben die Erstinstallationszeiten unverändert. Android meldete Version 0.2.4, Code 2004 und den Systeminstaller. Die installierte APK stimmte jeweils per SHA-256 mit dem öffentlichen Paket überein. Unter Software-Updates stand „KinoTix ist aktuell.“ Beide Prüfungen fanden ohne physische Fire-TV-Hardware statt.

## Pausenposition nach Aktualisierung des Raumdienstes vom 31. Dezember 2026

Zwei weitere Durchläufe mit der instrumentierten 0.2.4 auf Android TV 12 bestanden jeweils alle 21 Prüfungen. Im echten Together-Raum spielte der Gastgeber ein synthetisches HLS-Video. Das zweite Testkonto beobachtete die Raumschnittstelle ohne eigenen Decoder. Der Testadapter hielt die nächsten Segmente zurück und verzögerte die Puffermeldung um weitere 650 ms. Dadurch war die lokale Position deutlich von der beim Eintreffen rechnerisch erreichten Raumzeit zu unterscheiden. Beide Meldungen bezogen sich auf Revision 1.

| Lauf | Gemeldet | Raumzeit ohne Halt | Pausenposition beider Konten | Lokale Folgeprobe | Pufferzeit bei Messung | Nach Fortsetzung |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 9,341 s | 10,403 s | 9,341 s | 9,423 s | 2,693 s | 9,986 s |
| 2 | 7,569 s | 8,641 s | 7,569 s | 7,569 s | 2,667 s | 8,119 s |

Der Dienst übernahm beide vom Player gemeldeten Positionen exakt. Die spätere lokale Probe lag im ersten Lauf 82 ms weiter, im zweiten Lauf war sie identisch. Die Gegenstelle bestätigte jeweils die Pause und die anschließende Wiedergabe. Nach Freigabe der Segmente spielte der Android-Player auf derselben Quelle weiter. Die Messung nach mindestens 500 ms Fortschritt ergab 563 und 550 ms gegenüber der lokalen Folgeprobe. In beiden Läufen gab es nur eine Bereitschaftsmeldung, eine Pufferpause und keinen korrigierenden Zeitsprung. Der Versuch prüft die vom Player gemeldete Zeit, keine Einzelbildübereinstimmung zweier Geräte.

## Videoprüfung im Wartezimmer und Pufferposition vom 31. Dezember 2026

Das neutrale Paket KinoTix-0.2.4-FireTV.apk hat die App-ID de.kinotix.firetv, Versionscode 2004 und 21.329.100 Byte. SHA-256 97d42e8009aab6b41c956ad613fdad803f21dafd0f75813917ba61cfce3eb69f. Die APK-Signaturen v2 und v3 verwenden weiter dasselbe Zertifikat wie 0.1.7 und 0.2.0 bis 0.2.3. Programmcode und Ressourcen stimmen bytegenau mit dem instrumentierten Paket überein. Das separate Prüfprogramm und die Testfilme sind im Release nicht enthalten.

Für den Vorher-Nachher-Vergleich wurden drei jeweils 90 Sekunden lange MP4-Dateien aus demselben synthetischen Film erzeugt. Eine enthielt ausschließlich AAC-Ton, eine H.264-Bild und AAC-Ton, die dritte ausschließlich H.264-Bild. ffprobe und der Android-Player bestätigten die Spuren unabhängig. Der lokale Testadapter lieferte alle drei Fälle als video/mp4. Auf Android TV 12 meldete der native Player für beide Dateien mit Ton jeweils 90.023 ms, für das Video ohne Ton 90.000 ms.

Die instrumentierte 0.2.3 mit identischem Programmcode zum veröffentlichten Paket bestätigte im Wartezimmer selbst bei null erkannten Videospuren die Bereitschaft. Beim manuellen Wechsel blieb die frühere Bereitschaft während der Ladezeit erhalten. Zehn Prüfbedingungen schlugen fehl. Der erste Korrekturversuch lehnte zwar die reine Audiodatei ab, aber auch ein echtes HLS-Video, für das Android bei der Vorbereitung keine Videospur auflistete.

0.2.4 verlangt für Together eine vom aktuellen Player bestätigte Videospur oder eine positive Bildbreite und Bildhöhe aus dem Decoder. Die App verwirft den Nachweis beim Wechsel der Quelle und nimmt eine frühere Bereitschaft im Wartezimmer zurück. Eine verfügbare Ersatzquelle muss zur Sprache und Fassung passen. Die reine Audioquelle blieb auch nach erneuter Raumabfrage gesperrt. Ein Film ohne Ton lieferte nach dem Countdown ein Videobild. Die lokale Einzelwiedergabe erhält keine zusätzliche Bedingung.

Bei einer Pufferpause nimmt die App die aktuelle Raumrevision zusammen mit der lokalen Position in Sekunden in die Warteschlange auf. Die HLS-Gegenprobe mit zurückgehaltenen Segmenten meldete bei Revision 2 exakt die gemessenen 8,132 Sekunden. Innerhalb von 1.650 ms Pufferpause erfolgte kein automatischer Sprung. Der Wechsel per Steuerkreuz und die Rückkehr einer ausgefallenen Quelle ohne Wechsel wurden getrennt geprüft.

Auf dem isolierten Android-TV-12-Emulator bestanden nach der Aktualisierung von 0.2.3 auf 0.2.4 insgesamt 165 lokale Prüfungen. Darunter waren 62 zur Videoprüfung, 58 zu Pufferpausen und 45 unter anderem zu Raumsteuerung, Profilen, Tonspurwahl, Untertiteln, manuellem Qualitätswechsel und Abbruch.

Zusätzlich bestanden 49 Prüfungen mit zwei kurzlebigen Testkonten und dem echten Raumdienst. Die Gegenstelle sah die fehlende Bereitschaft, und der Dienst lehnte einen verfrühten Start ab. Nach dem Austausch der Audiodatei unter derselben Adresse, **Erneut prüfen** und dem Start über die Fernbedienung erschien nach dem Countdown ein Videobild. Im separaten HLS-Lauf bestätigte die Gegenstelle die Pause und Fortsetzung. Der Player meldete bei Revision 1 die Position 7,263 Sekunden. Die nachfolgende lokale Probe ergab 7,320 Sekunden. Die Pufferzeit betrug 1.889 ms ohne automatischen Sprung. Das zweite Konto beobachtete die Raumschnittstelle ohne eigenen Decoder. Die Proben belegen die gesendete Position und Revision, keine bestimmte serverseitige Korrektur des Zeitankers. Physische Fire-TV-Hardware war nicht beteiligt.

## Öffentliches Update auf 0.2.3 vom 31. Dezember 2026

Die [GitHub-Vorabversion firetv-v0.2.3](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.3) enthält die [signierte Android-APK für Fire TV](https://github.com/Nevio197/KinoTix/releases/download/firetv-v0.2.3/KinoTix-0.2.3-FireTV.apk). Der öffentliche GitHub-Abruf mit den Kopfzeilen der TV-App ergab zwölf geeignete Fire-TV-Pakete unter 29 Veröffentlichungen. 0.2.3 war die höchste geeignete Version. Dateiname, Downloadziel, Größe und SHA-256 stimmten. Der unabhängig heruntergeladene Inhalt entsprach bytegenau der lokalen APK. Die Signaturen v2 und v3 waren gültig.

Zwei getrennte Android-TV-12-Emulatoren prüften nacheinander den eingebauten Updater. In beiden Fällen stand unter **Einstellungen → Software-Updates** ohne manuelle Updatesuche „Version 0.2.3 ist bereit zur Installation.“ Die Bedienung erfolgte per Steuerkreuz über **Update installieren**, die Android-Systemabfrage **Update** und anschließend **Open**.

- **0.2.2 → 0.2.3** lief auf einer Kopie der bisherigen Testinstallation. Ihr Ausgangspaket hatte die unten dokumentierte Prüfsumme der veröffentlichten 0.2.2. Die bestehende Freigabe als Installationsquelle blieb unverändert. Die Bildschirmaufnahmen der Startseite und der Profilliste waren jeweils vor und nach dem Update bytegleich. Das Hauptprofil blieb aktiv, das Reiseprofil blieb vorhanden. Der gemerkte Testfilm „flower“ stand unter **Weiterschauen** weiter bei zwei der fünf Sekunden.
- **0.1.7 → 0.2.3** lief direkt auf einer neu angelegten Testinstanz. Die Ausgangsdatei entsprach der veröffentlichten 0.1.7 mit Code 1007 und SHA-256 73356c1484aabd411ee0d53ad4fb5afba32e48ceccbb916ad7211fdf8b3d02b0. Im Hauptprofil wurde der Testfilm gemerkt und bei zwei der fünf Sekunden pausiert. Das anschließend erstellte Reiseprofil war während des Updates aktiv. Android verlangte die einmalige Freigabe von KinoTix als Installationsquelle. Nach dem Update blieb das Reiseprofil aktiv und zeigte keinen übernommenen Spielstand. Der Wechsel zurück zum Hauptprofil bestätigte dort die Merkliste und den Spielstand von zwei der fünf Sekunden. Anschließend wurde die Freigabe auf den Ausgangswert zurückgesetzt.

Android meldete bei beiden Wegen Version 0.2.3, Code 2003, den Systeminstaller und die jeweils unveränderte Erstinstallationszeit. Beide installierten APKs hatten die unten angegebene SHA-256-Prüfsumme. Die aktualisierte App zeigte „Version 0.2.3 · KinoTix ist aktuell.“ Beide Emulatoren wurden beendet. Ein physischer Fire TV und dessen herstellerspezifischer Installationsdialog waren nicht Teil dieser Prüfung.

## Pufferpausen und Quellenwechsel vom 31. Dezember 2026

Das neutrale Paket KinoTix-0.2.3-FireTV.apk hat die App-ID de.kinotix.firetv, Versionscode 2003 und 21.329.100 Byte. SHA-256 1a6bb42dcd79f9ba7753fdb4046ab26a6ac3d198a1ae58dc38d42ba534555d90. Die APK-Signaturen v2 und v3 verwenden dasselbe Zertifikat wie 0.1.7 und 0.2.0 bis 0.2.2. Programmcode, Startfilm und Ressourcen stimmen bytegenau mit der instrumentierten App überein. Das Prüfprogramm, die Testvideos und die Zugangsdaten sind vom Release getrennt.

Der native Player meldet eine Pufferung sofort an Together. Solange er auf Daten wartet, setzt die automatische Zeitkorrektur aus. Eine gemeinsame Pause lässt die 25-Sekunden-Frist für eine nicht antwortende Quelle weiterlaufen. Beim Wechsel verwirft die App die alte Puffermeldung. Der neue Decoder bekommt eine eigene Bildausgabe, weil der vorige Decoder bei einem hängenden Netzabruf seine Ausgabe noch belegen kann. Erst nach der neuen Quellenprüfung meldet KinoTix erneut Bereitschaft.

Auf der instrumentierten 0.2.2 blieb beim Wechsel per Steuerkreuz eine kontrolliert ausgelöste Pufferpause des WebM-Players bestehen. Zwei Meldungen erreichten den Testraum, die Wiedergabe setzte nicht fort. Ein zweiter Test hielt nach zwölf Sekunden Videomaterial die folgenden HLS-Segmente zurück. Android meldete selbst einen Pufferengpass. Vor der Antwort des Raums sprang der Player automatisch. Beim anschließenden Wechsel kam keine Segmentanfrage an der Ersatzquelle an. Android meldete eine bereits belegte Bildausgabe. Eine erste Korrektur der Puffermeldung und der Zeitkorrektur allein behob den Fehler der Bildausgabe nicht.

Auf 0.2.3 bestanden 107 lokale Prüfungen auf einem isolierten Android-TV-12-Emulator. Davon entfielen 52 auf den WebM-Kontrollfall, den HLS-Wechsel per Steuerkreuz und die Rückkehr der ursprünglichen HLS-Quelle. In allen drei Fällen blieb es bei einer Puffermeldung, ohne automatischen Sprung während der Pause. Die ursprüngliche Quelle musste für den Wechsel nicht wieder verfügbar sein. Die weiteren 55 Prüfungen betrafen unter anderem die Raumsteuerung, den Profilwechsel, Tonspuren und Untertitel, die manuelle und automatische Qualitätswahl, eine abweichende Schnittfassung und den Abbruch eines hängenden Ladevorgangs.

Zusätzlich bestanden 20 Prüfungen mit zwei kurzlebigen Testkonten am echten Raumdienst. Der native Player spielte einen synthetischen HLS-Film aus dem separaten Prüfprogramm. Der Testrechner vermittelte die Aktionen per HTTPS und verzögerte die Zustellung der Pufferbestätigung an die TV-App. Nach 1.981 ms Pufferung war kein automatischer Sprung aufgetreten. Beim Wechsel über das Steuerkreuz wurde die Ersatzquelle geladen. Die beobachtete Wiedergabe lief von 8.228 auf 8.767 ms weiter. Das zweite Konto bestätigte die gemeinsame Pause und die anschließende Fortsetzung über die Raumschnittstelle. Es hatte keinen eigenen Player. Der Test belegt weder die Bildsynchronität zweier Decoder noch das Verhalten auf einem physischen Fire TV.

## Öffentliches Update auf 0.2.2 vom 31. Dezember 2026

Die [GitHub-Vorabversion firetv-v0.2.2](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.2) enthält die [signierte Android-APK für Fire TV](https://github.com/Nevio197/KinoTix/releases/download/firetv-v0.2.2/KinoTix-0.2.2-FireTV.apk). Der unabhängige Download stimmte bytegenau mit dem lokal gebauten Paket überein. Beide APK-Signaturen wurden bestätigt. Der öffentliche GitHub-Abruf mit den Kopfzeilen der TV-App lieferte 0.2.2 als höchste geeignete Version mit korrektem Dateinamen, Downloadziel, Dateigröße und SHA-256.

Der isolierte Android-TV-12-Emulator startete mit der veröffentlichten Version 0.2.1 und deren bestätigter Prüfsumme. Ohne manuelle Updatesuche erschien unter **Einstellungen → Software-Updates** die Meldung „Version 0.2.2 ist bereit zur Installation.“ Auf diesem Klon war KinoTix bereits als Installationsquelle zugelassen. Die Freigabe blieb unverändert. Mit dem Steuerkreuz wurden **Update installieren**, die Systemabfrage **Update** und anschließend **Open** bestätigt.

Android meldete anschließend Version 0.2.2, Code 2002 und den Systeminstaller. Die installierte APK hatte exakt die unten dokumentierte SHA-256-Prüfsumme. Die Erstinstallationszeit blieb gleich, die Bildschirmaufnahmen der Startseite und der Profilliste waren jeweils bytegleich. Das aktive Hauptprofil, das Reiseprofil, die Merkliste und der Testspielstand von zwei der fünf Sekunden waren erhalten. Die App meldete „Version 0.2.2 · KinoTix ist aktuell.“ Der Emulator wurde danach beendet.

## HTML-Kataloge und Suchindex vom 31. Dezember 2026

Das neutrale Paket KinoTix-0.2.2-FireTV.apk hat die App-ID de.kinotix.firetv, Versionscode 2002 und 21.329.100 Byte. SHA-256 fc74f4eb4ae2ec2b501f986512d0a1af10f2ba6e31a18fceaede6a9ac5b133f0. Die Signaturen v2 und v3 verwenden dasselbe Zertifikat wie 0.1.7, 0.2.0 und 0.2.1. Der Programmcode und die Ressourcen stimmten bytegleich mit der instrumentierten App überein. Das Release enthält weder den separaten Testadapter noch das Prüfprogramm.

KinoTix speichert die zuletzt gelesene HTML-Karte getrennt von den Daten der Detailseite. Weichen bestätigte Kennungen oder Erscheinungsjahre voneinander ab, bleiben Trailer, Filmreihe, Match, Together und die Übernahme der widersprüchlichen Laufzeit und Tonspur gesperrt. Eine vorhandene Quelle lässt sich weiterhin allein abspielen. Die Sperre gilt für dieselbe Katalogkennung und denselben Pfad auch nach einem Neustart, über einen alten Suchtreffer, nach erneuter Aktualisierung oder wenn eine Karte vorübergehend fehlt.

Zur erneuten Freigabe müssen die aktuelle Karte und eine frisch geladene Detailseite mit Videoquelle dieselbe IMDb-Kennung oder denselben Titel und dasselbe Jahr bestätigen. Ein veraltetes Ergebnis einer noch laufenden Anfrage kann eine neuere Katalogliste nicht überschreiben. Der bloße Dateiname in einer Sitemap liefert keine Filmkennung. Die App ruft Detailseiten erst bei Bedarf ab. Ein noch unentdeckter Fehler des Anbieters kann daher vor dem ersten Öffnen einer Karte sichtbar sein.

Die Sprache des HTML-Dokuments und allgemeine Sprachangaben aus strukturierten Seitendaten gelten nicht als Audioangaben. Der HTML-Import nutzt ausdrücklich deklarierte Tonspuren. Beim Upgrade werden alte, nicht mehr sicher zuordenbare Sprachangaben für HTML-Titel verworfen. Ein erneuter Abruf übernimmt bestätigte Angaben. Eigene Medienlisten bleiben erhalten.

Der Vergleich mit der instrumentierten 0.2.1 reproduzierte 58 fehlgeschlagene von 103 gezielt ausgewählten Einzelbedingungen. Mehrere Bedingungen betreffen jeweils dieselbe Ursache. Der Testkatalog verband „Shrek 2“ von 2004 in der Liste mit „Harry Potter und der Gefangene von Askaban“ von 2004 und tt0304141 auf der Detailseite. Getestet wurden unter anderem ein zwischengespeicherter Sitemap-Treffer, abweichende und doppelte Karten, nicht erreichbare Seiten, fehlende Videos, mehrdeutige IMDb-Angaben, eine Aktualisierung während der Detailabfrage und die erneute Freigabe. Die HTML- und XML-Daten lieferte ein lokaler Testadapter an die reguläre Importlogik.

Auf 0.2.2 waren alle 103 Einzelbedingungen und die Abschlussprüfung erfolgreich. Zusätzlich bestanden alle 59 Prüfungen für Kennungen, Sprach- und Laufzeitfilter. Beide Läufe nutzten ein isoliertes Android-TV-12-Testgerät mit einem Kern und 1 GB Speicher. Bei hoher Last meldete der Emulator vorübergehend nicht reagierende Google-Dienste und den TV-Launcher. Es gab in diesen beiden Läufen keinen entsprechenden Fehler der KinoTix-App.

Beim ersten Migrationslauf schlug eine kombinierte Prüfung von Sperre und Merkliste fehl. Die Instrumentierung beendete den Altprozess unmittelbar nach asynchronen Schreibaufträgen. Der erste Lauf erlaubte keine sichere Zuordnung des Fehlers. Für die Wiederholung bestätigte das Prüfprogramm den Schreibabschluss beider Dateien und prüfte Sperre und Merkliste separat. Der App-Code blieb dabei unverändert.

Für den Wiederholungslauf auf einem eigenen Android-TV-12-Emulator mit zwei Kernen und 1,25 GB Speicher wurden die auf dem Gerät gespeicherten Testdaten unabhängig vor der Installation kontrolliert. Die instrumentierte 0.2.1 enthielt die Sperre, den Merklisteneintrag und die fälschlich aus der Seite abgeleitete deutsche Tonspur eines zweiten Testfilms. Nach dem Upgrade auf 0.2.2 blieb die Erstinstallationszeit gleich. Die Sperre und der Merklisteneintrag blieben bestehen, die unbelegte Sprache entfiel und nach Katalogkorrektur mit erneuter Prüfung wurde die Zuordnung wieder freigegeben. Alle fünf Vorbedingungen und sieben Nachprüfungen waren erfüllt. Damit bestanden 175 Prüfungen einschließlich der Vorbereitung auf 0.2.1. Die früheren signierten Pakete blieben unverändert. Ein physischer Fire TV war an diesen Prüfungen nicht beteiligt.

## Öffentliches Update auf 0.2.1 vom 31. Dezember 2026

Die [GitHub-Vorabversion firetv-v0.2.1](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.1) ist mit der [signierten APK für Android-basierte Fire-TV-Geräte](https://github.com/Nevio197/KinoTix/releases/download/firetv-v0.2.1/KinoTix-0.2.1-FireTV.apk) veröffentlicht. Das öffentliche GitHub-Verzeichnis enthielt 0.2.1 als höchste geeignete Fire-TV-Version. Dateiname, Downloadziel, Größe und SHA-256 stimmten. Der unabhängige Download war bytegleich mit dem lokal gebauten Paket und bestätigte die APK-Signaturen v2 und v3.

Für den Test des eingebauten Updaters startete eine weitere isolierte Android-TV-12-Instanz mit der veröffentlichten Version 0.2.0 und deren unten angegebener SHA-256-Prüfsumme. Sie erkannte 0.2.1 beim App-Start automatisch und meldete ohne manuelle Updatesuche unter **Einstellungen → Software-Updates** die Installationsbereitschaft. Mit dem Steuerkreuz wurden **Update installieren**, die einmalig erforderliche Freigabe von KinoTix als Installationsquelle im Testemulator, die Installation und **Öffnen** bestätigt.

Android meldete anschließend Version 0.2.1, Code 2001 und den System-Paketinstaller. Die installierte APK hatte die unten angegebene SHA-256-Prüfsumme. Die Erstinstallationszeit blieb gleich. Vorher und nachher waren die Bildschirmaufnahmen der Startseite und der Profilliste jeweils bytegleich. Das Hauptprofil blieb aktiv, das zweite Profil blieb vorhanden, der Testfilm stand in der Merkliste und zeigte weiterhin zwei der fünf Sekunden unter **Weiterschauen**. Unter **Software-Updates** war „Version 0.2.1 · KinoTix ist aktuell.“ sichtbar. Die Installationsfreigabe wurde anschließend auf den Ausgangswert zurückgesetzt und der Emulator beendet.

## Korrekturen und Upgrade vom 31. Dezember 2026

Das neutrale Paket KinoTix-0.2.1-FireTV.apk hat die App-ID de.kinotix.firetv, Versionscode 2001 und 21.329.100 Byte. SHA-256 aae181e5262f5aee848b256458d144154f0ccd297a0abecd427000e1c51271a8. Die Zertifikatsprüfung der APK-Signaturen v2 und v3 ergab dieselbe Signaturidentität wie bei 0.1.7 und 0.2.0. Der Paketinhalt enthält den Startfilm und die drei abgestimmten Datendateien. Testprogramm, Testvideos, private Schlüssel und Testzugänge sind vom Release getrennt.

Die direkte Aktualisierung einer separaten Kopie der signierten 0.2.0 auf 0.2.1 unter Android TV 12 behielt die Erstinstallationszeit bei. Vor und nach der Installation waren das aktive Hauptprofil, das zweite Profil, die Merkliste und der Testspielstand von zwei der fünf Sekunden identisch. Android meldete Code 2001 und die oben angegebene Prüfsumme der installierten Datei.

### Filmangaben und KI-Suche

Der Vergleichslauf mit der instrumentierten 0.2.0 scheiterte bei 34 von 42 gezielt ausgewählten Bedingungen. Bei „Shrek 2“ von 2004 mit der Kennung tt0304141 zeigte er fälschlich Daten zu „Harry Potter und der Gefangene von Askaban“. Die neue Version erkennt den Widerspruch zur korrekten Kennung tt0298148 und sperrt die Zuordnung für Trailer, Filmreihe, Matching, Raumstart und Reiseübergabe. Dieselbe Regel gilt bei mehreren verschiedenen IMDb-Kennungen. Die lokale Wiedergabe bleibt zugänglich. Bereits falsch angereicherte Einträge werden beim Einlesen geprüft. Nach einer Korrektur der Medienliste ist die bestätigte Zuordnung wieder nutzbar.

Konkrete Angaben an der Variante oder Quelle haben Vorrang vor der allgemeinen Katalogsprache. „English (Deutsch Untertitel)“ belegt englischen Ton. Die Suche nach „kein Deutsch“ verlangt einen bestätigten anderen Ton. „Höchstens 1h30min“ und „maximal 1 Stunde 30 Minuten“ schließen 90 Minuten ein. „Über 120 Minuten“ und „mehr als 120 Minuten“ schließen 120 Minuten aus. Der erweiterte Prüflauf zu Kennungen und Filtern umfasst 59 bestandene Prüfungen einschließlich Grenzwerten, unbekannten Laufzeiten, Serien und korrigierten Katalogangaben.

### Wiedereinstieg vor dem Start

Die explizite Rückkehr über „Letzten Raum wieder öffnen“ sendet einmalig das boolesche Feld rejoin. Regelmäßige Raumabfragen lassen es weg. Das angemeldete Konto verwirft beim Wechsel eine ausstehende eigene Einladung. Eine aus dem Gastmodus begonnene Anmeldung kann den Link nach Bestätigung weiterverwenden.

Zwei voneinander isolierte Android-TV-Clients mit getrennten Testkonten und eigenen Videokopien prüften die Rückkehr aus der Raumliste, per Einladung und nach 16,5 Sekunden ohne Raumabfrage am laufenden Raumdienst. Während einer absichtlich angehaltenen Quellenprüfung meldete der Server in allen drei Fällen recheck und ready=false. Der Gastgeber konnte noch nicht starten. Im dritten Fall war die Datei inzwischen entfernt. Die Prüfung meldete missing, bis die eigene Quelle wiederhergestellt und erneut geladen wurde.

### Tests des signierten Paketstands

Der Vergleich zwischen der Test-APK und dem Release ergab eine bytegleiche ausführbare Datei classes.dex sowie identische Daten und Ressourcen. Unterschiede bestanden beim Manifest und der Signatur. Auf der Test-APK bestanden 212 Einzelprüfungen einschließlich der laufenden Trailerwiedergabe. Acht davon prüften zusätzlich die Korrektur des falsch zugeordneten Films in einem Gastprofil. Die Detailansicht zeigte die Warnung, das lokale Testvideo ließ sich per Steuerkreuz starten und nach der Korrektur stimmte die IMDb-Kennung für Film-Match. Beim erneuten Laden waren der Favorit und der zuvor gemessene Wiedergabestand erhalten. Am produktiven Profildienst bestanden 25 Prüfungen mit einem Testkonto an zwei isolierten TV-Instanzen. Die maßgeblichen [Prüfszenarien](tests/README.md) verwenden eine getrennte Testanwendung und eigene Testdaten.

Mit drei parallelen Emulatoren trat ein Absturz des QEMU-Prozesses während des Abbruchtests auf. Der erneute Lauf mit höchstens zwei gleichzeitig gestarteten TV-Emulatoren bestand den Abbruchtest. In einem ersten WebM-Lauf hatte die Testanwendung nach einer festen Wartezeit von 2,2 Sekunden zu früh geprüft. Sie wartet nun höchstens 7,5 Sekunden auf laufende Wiedergabe mit abgeschlossener Positionierung. Dieselbe Positionsgrenze bleibt bestehen. Ein echter Fire TV und dessen konkret installierte Fire-OS-Version waren nicht Teil dieser Tests.

### Zeitmessung mit zwei TV-Instanzen

Im abschließenden Lauf mit der endgültigen App bestanden alle 36 Funktionsprüfungen für Together und Film-Match. Beide Android-TV-Instanzen liefen bei 1280 × 720 auf demselben Mac am selben Internetanschluss. Andere Simulatortests waren beendet. Die Geräte verwendeten zwei getrennte Konten und eigene Kopien desselben Testvideos. Der Raumdienst war direkt über das Internet erreichbar. Die Mess- und Bestehensregeln blieben unverändert.

Nach den jeweils ersten drei Sekunden ergab der optische Vergleich von 80 Bildpaaren mit Android PixelCopy einen Median von 79,5 ms und ein Maximum von 218 ms. Alle Bildpaare waren auswertbar. Kein Messpunkt fiel in einen unterbrochenen Abspielzustand. Die korrigierten Playerwerte lagen bei 87 ms im Median und 250 ms maximal. Die unveränderten Android-Positionsmeldungen lagen maximal 247 ms auseinander.

| Phase | Maximaler Bildversatz nach drei Sekunden |
|---|---:|
| Gemeinsamer Start | 217 ms |
| Sprünge und Fortsetzen | 96 ms |
| Nach dem simulierten Pufferstopp | 204 ms |
| Nach der WLAN-Unterbrechung | 49 ms |
| Wiederöffnen des gemerkten Raums | 195 ms |
| Beitritt während der Wiedergabe | 178 ms |
| Zweite Folge | 137 ms |
| Film nach dem Match | 218 ms |

Vor dem Einpendeln waren 124 von 126 Bildpaaren auswertbar. Der Median lag bei 108 ms. Bei der ersten Probe 27 ms nach der WLAN-Rückkehr war das frühere Standbild noch 7.806 ms älter. Die nächste Probe bei 227 ms zeigte 123 ms Versatz. Beim ersten Start und beim Folgenwechsel fehlte je ein Bildpaar vor dem ersten gültigen Videobild. Die Daten belegen keine Verbindung über zwei unabhängige Internetanbieter.

### Weitere Messungen und Lastgrenzen

Ein erster Durchlauf während der Patchentwicklung bestand 36 Funktionsprüfungen für Together und Film-Match. Nach den jeweils ersten drei Sekunden ergab der optische Vergleich von 80 Bildpaaren einen Median von 104 ms und ein Maximum von 494 ms. Die korrigierten Playerpositionen lagen maximal 496 ms auseinander. Vor dem Einpendeln betrug das Maximum bei 105 auswertbaren Bildpaaren 931 ms. Bei den 110 Playerabfragen gab es vor dem Einpendeln einen Wert über einer Sekunde mit 1.022 ms.

Ein weiterer Lauf mit der endgültigen App und hoher Last auf dem gemeinsamen Testrechner scheiterte. In fünf abgeschlossenen Phasen waren nach dem Einpendeln 45 von 50 Bildpaaren auswertbar. Beim Wiederbeitritt lag ein Bildpaar mit 1.059 ms über dem Ziel. Nach einem Sprung erreichten zwei korrigierte Playerwerte 1.189 und 1.334 ms. Acht Abfragen fielen in unterbrochene Abspielzustände, darunter laufende Korrektursprünge. Der größte Abstand zwischen Messabfragen stieg von 316 auf 906 ms.

Erst danach meldete QEMU, dass beide virtuellen CPU-Kerne und die Hauptschleife mehr als 15 Sekunden lang nicht reagierten. Der Emulatorprozess beendete sich. Diese 15 Sekunden sind ein Ausfall der Testumgebung. Die vorher gemessenen Abweichungen bleiben eigenständige Befunde. Nach dem Neustart ließen sich beide Clients mit demselben fortbestehenden Raum verbinden, die zwei Teilnehmer prüfen und beide Plätze regulär freigeben.

Bei einer Wiederholung während anderer gleichzeitiger Simulatortests stoppten beide QEMU-Instanzen. Bis zum Ausfall waren vier Phasen abgeschlossen. 38 von 40 Bildpaaren waren nach dem Einpendeln auswertbar. Der größte gemessene Bildversatz betrug 674 ms. Nach der Netzrückkehr überschritten zwei korrigierte Playerwerte die Sekundengrenze mit einem Maximum von 1.337 ms. Die beiden abgebrochenen Läufe gelten als fehlgeschlagen.

## Archiv der Version 0.2.0

### Paketstand

Die Android-App trägt weiterhin die ID de.kinotix.firetv. Die Versionsnummer steigt von 0.1.7 mit Code 1007 auf 0.2.0 mit Code 2000. Der Stand enthält den zuvor lokal vorbereiteten Startfilm mit Überspringen. Mindestversion ist Android API 25. Die APK ist für Android-basierte Fire-TV-Geräte bestimmt.

Das signierte Paket KinoTix-0.2.0-FireTV.apk umfasst 21.325.004 Byte. Seine SHA-256-Prüfsumme ist 4cda2cef37e41c09767f05cd008b4970e762a4238cc24d6552007eff1cf04bf8. Die APK-Signaturen v2 und v3 stimmen beim Zertifikat mit der von GitHub bezogenen 0.1.7 überein. Zertifikat SHA-256 a13dfdab9821d663becaf2de9b68dbfce39d735a3d801311ff2b93d1c6d7520a.

Das direkte Update einer vorhandenen 0.1.7 auf das signierte Paket lief in Android TV 12 erfolgreich. Das zweite lokal angelegte Profil blieb aktiv. Nach dem Wechsel zum ersten Profil waren der Testfilm in der Merkliste und der Stand von zwei der fünf Sekunden erhalten. Die Startanimation ließ sich überspringen. Das Release enthält die drei abgestimmten Datendateien und keinen Testzugang.

### Veröffentlichtes Update vom 31. Dezember 2026

Die [GitHub-Vorabversion firetv-v0.2.0](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.0) ist mit der [signierten APK](https://github.com/Nevio197/KinoTix/releases/download/firetv-v0.2.0/KinoTix-0.2.0-FireTV.apk) veröffentlicht. Das öffentliche GitHub-Verzeichnis enthielt die richtige Version, Dateigröße und SHA-256-Prüfsumme. Ein separater Download war bytegleich mit dem lokal gebauten Paket und bestätigte beide Signaturen.

Der eingebaute Updater lief auf einer zweiten, getrennten Installation von 0.1.7 im Android-TV-12-Emulator. Die installierte Ausgangsdatei entsprach dem veröffentlichten Paket von 0.1.7 mit SHA-256 73356c1484aabd411ee0d53ad4fb5afba32e48ceccbb916ad7211fdf8b3d02b0. Beim ersten Start unmittelbar nach dem Hochfahren meldete die App einen fehlgeschlagenen GitHub-Abruf. Über **Einstellungen → Jetzt prüfen** fand sie anschließend 0.2.0, lud das Update und prüfte es selbst.

Mit dem Steuerkreuz wurden **Update installieren**, die einmalig erforderliche Freigabe von KinoTix als Installationsquelle im Testemulator und die Bestätigung im Android-Installer ausgeführt. Nach **Öffnen** lagen der Testfilm in der Merkliste und der Fortschritt von zwei der fünf Sekunden weiterhin vor. Android bestätigte Version 0.2.0, Code 2000, den System-Paketinstaller und dieselbe Erstinstallationszeit. Die installierte APK hatte die oben dokumentierte SHA-256-Prüfsumme. Beim nächsten Start meldete die App **KinoTix ist aktuell**. Die Freigabe als Installationsquelle wurde im Emulator anschließend auf den Ausgangszustand zurückgesetzt.

Eine weitere, frisch eingerichtete 0.1.7 startete erst nach der erfolgreichen Netzwerkprüfung von Android. Die App lud 0.2.0 beim Start automatisch herunter und zeigte ohne manuelle Updatesuche **Version 0.2.0 ist bereit zur Installation**. Auch hier führte die Bestätigung im Systeminstaller zu Version 0.2.0 mit identischer Prüfsumme. Der überspringbare Startfilm wurde angezeigt. Beide eingebauten Updateprüfungen liefen direkt über GitHub ohne den DNS-Hilfsdienst der Raumtests.

### Funktionen und Prüfungen

Der abschließende Lauf der [TV-Prüfungen](tests/README.md) umfasste 141 Einzelprüfungen, 25 Prüfungen am produktiven Profilabgleich und 29 Prüfungen für Together und Matching. Alle bestanden. Die Prüfung mit der Fernbedienung umfasste die Größen 960 × 540 und 1920 × 1080 im Emulator.

| Funktion | Ergebnis und Grenzen |
|---|---|
| 01 Trailer | Die deutsche Askaban-Vorschau lief stumm nach Verweilen auf der Karte. Plausibilitätsprüfung von Titel, Typ und HTTPS-Ziel, tatsächlicher Videostart, Abbruch, Abschalten und Ausschluss aus dem Verlauf wurden geprüft. 39 deutsche Trailerseiten sind zugeordnet. Bis zum ersten Videobild oder bei fehlender Zuordnung bleibt das Cover stehen. |
| 02 Startseite | Fünf Reihen, Umsortieren, Ein- und Ausblenden, Standard, nächste ungesehene Folge und getrennte Profile geprüft. Synchronisiert wird das angemeldete Hauptprofil. |
| 03 Filmreihen | Über die Suche und die Detailansicht im Testkatalog zeigte Askaban die Teile 1, 2, 4, 5, 6, 7 und 8 in dieser Reihenfolge. Darunter standen separate Empfehlungen. Reihen erfordern bestätigte Daten und lokal vorhandene Titel. |
| 04 Farben | Dominante Farbe, Mindestkontrast und Rückfall auf die Standardfarben bei transparentem Bild geprüft. Die App speichert berechnete Paletten zwischen. |
| 05 Qualität | Echter Wechsel zwischen H.264/AAC mit 720p und 360p. Der manuelle Wechsel per Steuerkreuz erhielt Pause, Zeit, englischen Ton und deutsche Untertitel. Zwei simulierte Pufferereignisse führten zur automatischen Herabstufung. Eine 55-Sekunden-Ersatzfassung für 30 Sekunden führte zurück zur ursprünglichen Variante. Die Aufstiegsentscheidung ist mit Messwerten getestet. Adaptive Streams bleiben beim nativen Player. |
| 06 Reise | Sechs Stunden und 15 GB, Vorrang für ungesehene Folgen, Lücken, Schätzungen, Austauschen und zu knapper Speicher geprüft. Das TV-Hauptprofil übergab die Planung über den Kontodienst an einen zweiten Testclient. Download und lokale Dateiprüfung erfolgen auf einem kompatiblen Computer. |
| 07 KI-Suche | Lokale Vektorsuche mit 947 Einträgen und 64 Dimensionen auf Basis von MiniLM. Getestet mit der Interstellar-Anfrage und harten Sprach- und Laufzeitfiltern. Der Datenbestand mit 171 Filmen ergänzt die eigene Mediathek. Unbekannte Angaben erfüllen keinen Pflichtfilter. Es gibt keine externe KI-Anfrage. |
| 08 Together | Der Raumdienst lief über das Internet. Die zwei Android-TV-Instanzen hatten eigene Konten und eigene Medien. Ergebnisse und Messverfahren stehen unten. |
| 09 Matching | Schnittmenge, private Abstimmung, Wiedereinstieg, gleichzeitige Ja-Stimmen und Wechsel vom bestätigten IMDb-Treffer direkt in den Filmraum bestanden. Pro Teilnehmer werden bis zu 200 Kennungen abgeglichen. Der persönliche Player prüft die Quelle vor dem gemeinsamen Start. |
| 10 Wrapped | Gemessene Wiedergabe, Pausen, Sprünge, doppelte und überlappende Ereignisse, Jahreswechsel, Marathon, Offline-Nachtrag, wiederholter Abruf und Deaktivierung geprüft. Nur tatsächlich erfasste Intervalle zählen. Die Abschlusskarte kann freiwillig per QR-Code als Text übernommen werden. |
| 11 Quellen | Wertung von Qualität, Anlaufzeit, Unterbrechungen, Fehlern und Erfolg, zeitlicher Abbau und manuelle Wahl geprüft. Die lokale Statistik verwendet einen Hash aus Anbieterhost und Quellenposition. Private Links und Tokens gehören nicht in die Statistik. Die Einstufung lokaler Netzfehler ist von Android-Netzsignalen abhängig. |

### Together im Detail

Die zwei isolierten TV-Instanzen unter Android TV 12 verwenden je eine eigene synthetische Kopie des Videos. Der produktive Raumdienst übermittelt Steuerdaten und die Raumzeit. Beide Testkonten waren zeitlich begrenzt. Ein lokaler CONNECT-Proxy half nur im Testprozess bei zeitweiligen DNS-Störungen. Die TLS-Prüfung erfolgte Ende zu Ende im Android-Client.

Der Test belegte die Ablehnung eines nicht eingeladenen Kontos. Eine fehlende Quelle und eine abweichende Laufzeit von 55 statt 90 Sekunden verhinderten den Start. Geprüft wurden Countdown, Pause und Sprung durch den Gast, konkurrierende Sprünge, Sperre und Freigabe durch den Gastgeber, Pufferstopp über einen simulierten Player-Callback, echte WLAN-Unterbrechung im Gastemulator, Rückkehr, später Beitritt, Folgenwechsel, neue Bereitschaftsprüfung sowie die Übernahme beim Verlassen durch den Gastgeber. Die anschließende private Filmabstimmung führte mit der gemeinsamen IMDb-Kennung bis zur Wiedergabe.

#### Messung am Freigabekandidaten

Das Testvideo codiert in jedem der 1.350 H.264-Bilder eine Bildnummer. Android PixelCopy liest sie aus der tatsächlich ausgegebenen Videofläche. Je Phase wurden zuerst drei Sekunden separat protokolliert und danach zehn Bildpaare ausgewertet. Zeitunterschiede zwischen den Abfragen wurden anhand der abgeglichenen Raumuhr berücksichtigt.

| Phase | Maximaler Bildversatz nach drei Sekunden |
|---|---:|
| Gemeinsamer Start | 376 ms |
| Nach konkurrierenden Sprüngen | 570 ms |
| Nach dem Pufferstopp | 344 ms |
| Nach der WLAN-Unterbrechung | 623 ms |
| Wiederöffnen des gemerkten Raums | 687 ms |
| Beitritt während der Wiedergabe | 768 ms |
| Zweite Folge | 431 ms |
| Film nach dem Match | 773 ms |

Alle 80 eingependelten Bildpaare blieben unter einer Sekunde. Der Median betrug 322 ms, das Maximum 773 ms. Der korrigierte Zeitvergleich des Players lag bei 333 ms im Median und 775 ms maximal. Die unveränderten Android-Positionsmeldungen lagen maximal 826 ms auseinander. Keine dieser 80 Proben fiel in einen unterbrochenen Abspielzustand.

In den jeweils ersten drei Sekunden gab es unter 123 Abfragen 121 auswertbare Bildpaare. Der Median betrug 243 ms. Direkt nach der Netzrückkehr zeigte die erste Bildprobe bei 22 ms noch das 8.033 ms ältere Standbild des Gastgeräts. Bei 220 ms lag der Bildversatz bei 150 ms. Die zwei fehlenden Bildpaare fielen vor die Ausgabe eines gültigen Videobilds.

#### Frühere Fehler und offene Prüfungen

- Ein früherer WebM-Lauf erreichte nach dem Einpendeln 290 ms im Median und maximal 953 ms anhand von 70 Positionspaaren. Bei späteren H.264-Läufen sprang die von Android gemeldete Abspielzeit vereinzelt zurück. Ein früher optischer Lauf überschritt nach einem künstlichen Pufferstopp mit 1.092 ms bei einem von 80 Bildpaaren das Ziel. Der Player prüft solche Rücksprünge jetzt kurz und korrigiert anhaltenden Stillstand anhand der Raumzeit. Manuelle Sprünge setzen diese Prüfung zurück.
- Beim Abbruch einer HTTPS-Quelle mit gestörter Namensauflösung blockierte die Freigabe des nativen Players die Oberfläche. Die Freigabe läuft jetzt im Hintergrund. Zurück und der nachfolgende Start einer lokalen Quelle wurden erneut geprüft.
- Der Test für einen manuellen Qualitätswechsel wartete zunächst immer 1,8 Sekunden und prüfte gelegentlich vor dem Laden. Der Test wartet jetzt auf den tatsächlich vorbereiteten Decoder und den abgeschlossenen Sprung. Drei Wiederholungen und die abschließende Prüfrunde bestanden.
- Beide Emulatoren liefen auf demselben Mac am selben Internetanschluss. Ein gemeinsamer Abend über verschiedene Internetanbieter, eine systematische Drosselung realer adaptiver Streams und ein physischer Fire TV bleiben unbestätigt. Geräte mit Vega OS benötigen ein anderes Paketformat.
