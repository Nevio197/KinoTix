# KinoTix für Fire TV

Die Android-App läuft eigenständig auf Fire OS ab Version 6 (Android API 25). Sie braucht Internetzugang für HTTPS-Quellen und GitHub-Updates. Die App nutzt die Android-Version von Fire OS. Vega OS verwendet ein eigenes App-Format.

Öffne die [Fire-TV-Vorabversionen](https://github.com/Nevio197/KinoTix/releases?q=firetv-v) und verwende die APK des neuesten Tags mit dem Präfix `firetv-v` für die Erstinstallation. Unter Fire OS 7 funktioniert die APK-Signaturprüfung ab KinoTix 0.1.2.

Mit dem Steuerkreuz erreichst du Mediathek, Merkliste, Suche, Together und Einstellungen. Über **Quelle hinzufügen** akzeptiert KinoTix direkte HTTPS-Videos, Medienlisten und KinoTix-Kataloge mit statischen HTML-Quellen. Die lokale Dateiauswahl hängt von den verfügbaren Apps auf dem Gerät ab. Bei der Wiedergabe blendet sich die Leiste nach kurzer Zeit aus. Mit einer Richtungstaste lässt sie sich wieder einblenden. Die mittlere Taste pausiert die Wiedergabe und setzt sie fort.

Die Suche zeigt sofort Treffer aus deiner Mediathek. Kataloge mit hinterlegtem Suchindex liefern weitere Treffer, sobald ihr Index geladen ist.

## Gemeinsam schauen und abstimmen ab 0.2.0

Öffne im angemeldeten Hauptprofil den gewünschten Titel. Wähle **Together** und den Film oder die Folge. Die andere Person öffnet **Together → Code eingeben** und übernimmt die zwölf Stellen. Der QR-Code enthält denselben Einladungslink. Jedes Gerät braucht eine eigene abspielbare Quelle. Der Raum gleicht Titelkennung, Folge, Laufzeit und eine angegebene Schnittfassung ab. Nur wenn die aktiven Teilnehmer bereit sind, startet der Gastgeber den Countdown mit OK. Unter **Wiedergabe → Together · Raum und Steuerung** kann der Gastgeber die Steuerung sperren oder wieder freigeben. **Merken und schließen** ermöglicht den Wiedereinstieg unter **Together → Letzten Raum wieder öffnen**.

Öffne für eine private Abstimmung **Together → Film-Match starten** und gib die Einladung an die zweite Person weiter. Beide bewerten die gemeinsame Auswahl über das Steuerkreuz und OK. Einzelstimmen bleiben verdeckt. Bei zwei Ja-Stimmen stehen **Together starten** und **Weitersuchen** bereit. Es werden bis zu 200 Filmkennungen abgeglichen. Die lokale Abspielprüfung erfolgt beim Eintritt in Together.

Für einen einzelnen Link mit unbekanntem Filmtitel kannst du in den Details **Titel festlegen** wählen. Trage auf beiden Geräten denselben Titel und das Jahr in Klammern ein. Bei bekannten Katalogfilmen wird die bestätigte IMDb-Kennung bevorzugt. Ein Dateiname allein wird nie zur Raumkennung.

Ab 0.2.1 prüft KinoTix die eigene Quelle beim Wiedereinstieg vor dem gemeinsamen Start erneut. Das gilt auch nach einer längeren Verbindungsunterbrechung. Ist eine Datei inzwischen verschwunden, wähle nach der Korrektur **Erneut prüfen**. Ein Kontowechsel verwirft die ausstehende Einladung des vorherigen Kontos.

Wenn dein Video in Together nachladen muss, pausiert der Raum. Ab 0.2.3 wartet die automatische Zeitsynchronisation, bis der Player wieder Daten hat. Du kannst währenddessen unter **Wiedergabe → Quelle und Qualität** eine andere Variante wählen. Sobald die neue Quelle geprüft und die Gruppe bereit ist, kann der Film weiterlaufen. Eine bewusst gewählte gemeinsame Pause bleibt bestehen.

Ab 0.2.4 prüft Together vor der Bereitschaft, ob der Player eine Videospur oder eine tatsächliche Bildgröße erkennt. Eine MP4-Datei mit reinem Ton reicht auch bei passender Laufzeit nicht aus. Ein stummer Film mit Bild ist möglich. Bei einem Quellenwechsel im Wartezimmer erlischt die bisherige Bereitschaft. Falls du die Meldung „Diese Quelle hat keine bestätigte Videospur“ siehst, korrigiere die Datei oder den Link und wähle **Erneut prüfen**.

Bei widersprüchlichen Filmangaben bleibt die eigene Wiedergabe möglich. KinoTix blendet die unklare Zuordnung für Trailer und Filmreihen aus und verwendet sie weder für Film-Match und Together noch für die Reiseübergabe. Korrigiere Titel, Jahr und IMDb-Kennung in der Medienliste oder im Katalog und aktualisiere die Quelle.

Ab 0.2.2 merkt sich KinoTix erkannte Widersprüche zwischen einer HTML-Katalogliste und der Detailseite auch nach einer Aktualisierung. Nach der Korrektur öffnest du den Titel erneut. Die Detailseite muss eine passende Kennung oder denselben Titel und dasselbe Jahr sowie eine Videoquelle liefern. Ein Suchtreffer aus der Sitemap kann die Sperre nicht aufheben. Die Sprache der Webseite allein zählt nicht als Tonspur.

## Persönliche Mediathek

- Wähle **Anpassen**, um jede Reihe zu verschieben oder auszublenden. **Standard wiederherstellen** setzt die Auswahl zurück.
- Halte den Fokus auf einem Titel, damit eine verfügbare, eindeutig zugeordnete Vorschau nach etwa zwei Sekunden stumm starten kann. Bei langsamer Verbindung bleibt das Cover bis zum ersten Videobild stehen. Unter **Einstellungen** lassen sich automatische Trailer ausschalten.
- Bestätigte Filmreihen erscheinen horizontal über weiteren Empfehlungen. Die KI-Suche vergleicht die lokalen Titel mit einem eingebetteten mehrsprachigen Modell. Sie berücksichtigt nur bestätigte Angaben für Laufzeit und Tonspur. Ein deutschsprachiger Trailer belegt keine deutsche Filmfassung. Die klassische Suche bleibt separat erreichbar.
- Die KI-Suche versteht ab 0.2.1 auch „mit deutscher Tonspur und höchstens 1h30min“ und „mehr als 120 Minuten“. Die erste Angabe schließt 90 Minuten ein, die zweite beginnt bei 121 Minuten. „Kein Deutsch“ verlangt bestätigten anderen Ton. Ein deutscher Untertitel zählt dabei nicht als Tonspur.
- Unter **Wiedergabe → Quelle und Qualität** wählst du Automatik oder eine feste Quelle und Auflösung. Der native Player verarbeitet adaptive Streams. Bei separaten Varianten begrenzt KinoTix automatische Wechsel auf dieselbe Quelle, Folge, Sprache und Fassung. Lokale Messungen beeinflussen die Reihenfolge der Quellen.
- **Wrapped** zeigt die gemessene Sehzeit und die verfügbaren Jahreskarten. Vorhandene Abspielpositionen ersetzen keine historischen Messungen. Die Abschlusskarte lässt sich freiwillig per QR-Code als Text übernehmen. Die Erfassung lässt sich in Wrapped oder unter **Einstellungen → Statistik für dieses Profil** abschalten.

## Reisepaket

Wähle **Reisemodus**, gib die Dauer in Stunden oder als Stunden und Minuten und das Budget in GB an. Bei Bedarf wählst du Titel und bevorzugte Qualität. **Paket planen** berücksichtigt ungesehene Folgen, zeigt bekannte Lücken und markiert Schätzungen mit „ca.“. Du kannst vorgeschlagene Filme oder Serien tauschen. Im Hauptprofil speichert **An PC oder Mac übergeben** nach Bestätigung Kennungen und Reisevorgaben im Konto. Die TV-App hat keine Downloadwarteschlange. Prüfe den Vorschlag am Computer, bestätige dort den Download und kontrolliere anschließend die gespeicherten Dateien. Ohne Konto bleibt die Planung lokal.

## Konto und Spielstand

Ab Version 0.1.5 öffnest du **Einstellungen → Google-Konto → Mit Handy anmelden** und scannst den QR-Code. Melde dich auf dem Handy mit demselben Google-Konto wie am Mac an. Wähle am Fernseher **Mit diesem Konto verbinden**, wenn das angezeigte Konto stimmt. Der QR-Code ist fünf Minuten gültig. Die Anmeldung im TV-Browser steht ebenfalls im Kontomenü.

Anschließend synchronisiert KinoTix Kataloge, direkte HTTPS-Videolinks und den Wiedergabestand von **Mein Profil**. Wenn du einen Videolink im angemeldeten Konto hinzufügst, erscheint der Titel auf den angemeldeten Geräten. Über **Jetzt synchronisieren** lässt sich der Abgleich sofort anstoßen. Über **Vorhandene Videolinks ins Konto übernehmen** kannst du bereits im Fire-TV-Konto gespeicherte Links nachträglich übertragen.

Ab 0.2.0 synchronisiert das Hauptprofil zusätzlich die Startseitenauswahl, ausdrücklich gespeicherte Reisevorschläge und bei eingeschalteter Statistik die gemessenen Sehintervalle. Die gemeinsame Wiedergabe überträgt keine privaten Quelladressen an andere Teilnehmer.

Merkliste, Zusatzprofile, lokale Dateien und Links mit erkennbaren Zugangsdaten bleiben auf dem jeweiligen Gerät. Als Datei importierte Medienlisten werden wie lokale Dateien behandelt.

Im Gastmodus gespeicherte Kataloge kannst du im Kontomenü ausdrücklich ins Konto übernehmen. Nach dem Abmelden öffnet sich wieder die Gastmediathek.

## Updates

KinoTix prüft beim App-Start den Fire-TV-Kanal in diesem GitHub-Repo und lädt neue APKs automatisch im Hintergrund. Unter **Einstellungen → Software-Updates** lässt sich erneut suchen. Sobald der Download geprüft ist, startet **Update installieren** den Fire-TV-Systeminstaller. Auf Fire OS 7 erfordert er eventuell die einmalige Freigabe von KinoTix als Installationsquelle und bestätigt jedes Update. Merkliste und Fortschritt bleiben in der App gespeichert.

Der Kanal verwendet eigene GitHub-Vorabversionen mit Tags `firetv-vX.Y.Z`. Er erwartet eine Datei `KinoTix-X.Y.Z-FireTV.apk` mit der von GitHub gelieferten SHA-256-Prüfsumme. Die App prüft vor der Installation zusätzlich Paketname, Versionscode und Signaturzertifikat.

## APK bauen und aktualisieren

Installiere JDK 17, die Android Platform 34 und Build-Tools 35.0.0. Setze `JAVA_HOME` und `ANDROID_SDK_ROOT`. `firetv/version.txt` ist die Fire-TV-Versionsnummer.

- `firetv/build.sh --test` baut eine lokal signierte Test-APK für Emulatoren und Debugging.
- `firetv/build.sh` baut die Release-APK in `dist/firetv/`. Dafür müssen `KINOTIX_FIRETV_KEYSTORE`, `KINOTIX_FIRETV_KEY_ALIAS`, `KINOTIX_FIRETV_STORE_PASSWORD` und `KINOTIX_FIRETV_KEY_PASSWORD` gesetzt sein. Folgeversionen brauchen denselben Signierschlüssel. Schlüssel und Passwort gehören in die private Ablage des Herausgebers.
- Die Google-Anmeldung verwendet `app/supabase.json` oder die unter `KINOTIX_FIRETV_ACCOUNT_CONFIG` angegebene Datei. Der Build übernimmt daraus nur die Projektadresse und den öffentlichen Publishable Key.
- Erhöhe für ein Update `firetv/version.txt`, baue die APK und veröffentliche sie mit dem passenden Tag als Vorabversion in diesem Repository. Markiere sie dabei nicht als neueste allgemeine Version. Teste das Upgrade aus einer älteren signierten APK mit einem vorhandenen Wiedergabestand.

Für die QR-Anmeldung im eigenen Supabase-Projekt wende die Migration `kinotix_tv_pairing` an und deploye die Edge Function `kinotix-tv-auth` mit der Einstellung aus `supabase/config.toml`. Ergänze unter **Authentication → URL Configuration → Redirect URLs** den Eintrag `https://<projekt>.supabase.co/functions/v1/kinotix-tv-auth/callback/*/*` zu den vorhandenen Adressen. [Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

Amazon beschreibt die ADB-Erstinstallation für Entwickler. Distribution über den Amazon Appstore hat einen eigenen Veröffentlichungsweg. [Fire TV über ADB verbinden](https://developer.amazon.com/docs/fire-tv/connecting-adb-to-device.html)

## Geprüfte Updates

- Im Android-TV-12-Emulator lud 0.1.0 beim Start die signierte 0.1.1 von GitHub. Nach Bestätigung im Installer war 0.1.1 installiert. Eine zuvor veränderte Wiedergabeeinstellung blieb erhalten.
- Auf einem Fire TV Stick Lite mit Fire OS 7.7.1.7 lud und prüfte 0.1.2 die signierte 0.1.3 bei einem echten App-Start. Die Geräteseite zeigte **Update installieren** an.
- Im Emulator liefen die Fernbedienungsaktionen, Spulen und Fortsetzen nach Neustart. Mit einem HTTPS-WebM-Clip wurde das Videobild verifiziert. Im früheren Test startete eine einzelne H.264-Datei nicht. Mit 0.2.0 liefen die synthetischen H.264/AAC-Videos samt Tonspuren und Untertiteln.
- Das direkte signierte Upgrade von 0.1.7 auf 0.2.0 erhielt im Android-TV-12-Emulator beide Gastprofile, die Profilwahl, die Merkliste und die gespeicherte Abspielposition.
- Über den eingebauten GitHub-Updater von 0.1.7 lud der Emulator die [veröffentlichte 0.2.0](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.0). Nach Installation über die TV-Fernbedienung blieben Merkliste und Fortschritt erhalten. Das installierte Paket hatte dieselbe SHA-256-Prüfsumme wie der GitHub-Download. Ein zweiter Test mit frischer 0.1.7 bestätigte den automatischen Download beim Start und das anschließende Update über den Systeminstaller.

Wenn GitHub beim App-Start vorübergehend unerreichbar ist, wähle unter **Einstellungen → Software-Updates** die Schaltfläche **Jetzt prüfen**. Sobald die Prüfung des Downloads abgeschlossen ist, wähle **Update installieren**. Im Testemulator musste KinoTix zunächst als Installationsquelle zugelassen werden. Anschließend führte ein erneutes **Update installieren** zur Systembestätigung.

## Umfang dieser Ausgabe

Der Katalogleser wertet HTML, eingebettete Videoelemente und in Skripten enthaltene Videolinks als Daten aus. Die gemeinsame Steuerung in Together gilt für die Wiedergabe im Raum. Eine allgemeine Fernbedienung der App vom Smartphone steht noch aus.

## TV-Prüfungen

Der [Prüfbericht je Version](../firetv/STATUS.md) unterscheidet Emulator, Paketprüfung, produktiven Kontodienst und physisches Gerät.
