# KinoTix 0.3.3 für iPhone

Die native App benötigt iOS 17 oder neuer. Der öffentliche Xcode-Build verwendet die Kennung `de.kinotix.ios` und die Buildnummer 10. Bereits importierte Dateien, Merkliste und Fortschritt bleiben beim Update mit derselben App-Kennung erhalten. Die App vor dem Update auf dem Gerät lassen.

## Änderungen in 0.3.3

- Together erkennt bei HLS-Streams auch Videospuren, die erst im geladenen Player verfügbar sind. Dadurch kann das iPhone nach einem Film-Match Bereitschaft melden. Reine Tondateien bleiben ausgeschlossen.
- Wenn die Wiedergabe beim Nachladen stehen bleibt, meldet das iPhone die erreichte Filmzeit früher an den Raum. Mit dem aktualisierten Raumdienst setzen beide Geräte nach dem Laden an dieser Stelle fort. Ein bereits weitergelaufener Player kann beim Eintreffen der Pause kurz zurückspringen.
- Die gleiche Prüfung gilt für HLS-Vorschauen aus bereits bestätigten Katalogdaten. Die Zuordnung zum Film, die Trennung von Vorschau und Hauptfilm und die bisherige Begrenzung der Vorschau bleiben unverändert.

## Änderungen in 0.3.2

- Zeigen Katalogliste und Titelseite unter derselben Adresse unterschiedliche Filme, sperrt KinoTix den Eintrag für Vorschauen, KI-Suche, Film-Match und Together. Die Merkliste und der bisherige Wiedergabestand bleiben gespeichert. Nach der Korrektur im Katalog ziehst du die Startseite zum Aktualisieren nach unten oder öffnest den Titel erneut.
- Vergibt der Katalog die Adresse dauerhaft an einen anderen Film, beginnt dieser ohne den alten Wiedergabestand. Möchtest du den neuen Film dort merken, entferne den früheren Eintrag zuerst über seine eigene Seite aus der Merkliste.
- Vor einer Ja-Stimme und beim Start eines gemeinsamen Treffers prüft KinoTix die gewählte Titelseite. Ändert sich dabei die Filmkennung, kannst du die gemeinsame Auswahl aktualisieren. Bei einer fehlenden Verbindung kannst du es später erneut versuchen.
- Muss der Player während Together Daten nachladen, erkennt die App den Stillstand vor dem automatischen Zeitabgleich. Nach dem Laden setzt der Raum die gemeinsame Wiedergabe fort.
- Der Zusatz „2004“ in „Shrek 2 2004“ bestätigt zusammen mit dem lokalen Filmverzeichnis das Erscheinungsjahr. Bei „Blade Runner 2049“ bleibt die Zahl Teil des Titels. Meldet eine Quelle ausdrücklich „kein Deutsch“, zählt eine ältere deutsche Tonspur nicht als Treffer.

## Änderungen in 0.3.1

- Widersprechen sich IMDb-Kennung und der eindeutige Titel mit Erscheinungsjahr, hält KinoTix den Eintrag aus Film-Match und Together heraus. Das verhindert auch eine falsche Filmreihe oder Vorschau. Die lokale Datei bleibt in der Mediathek.
- Einladungen verfallen in der App beim Abmelden. Wenn du eine Lobby wieder öffnest, prüft das iPhone deine Fassung erneut. Nach einer längeren Verbindungsunterbrechung kann der Server diese Prüfung erneut anfordern.
- Die KI-Filmsuche versteht „mit deutscher Tonspur, höchstens 1h30min“, „maximal 1 Stunde 30 Minuten“ und „mehr als 120 Minuten“. Bei „kein Deutsch“ zeigt sie nur Titel mit bekannter Tonspur an, für die keine deutsche Spur gemeldet wurde. Deutsche Untertitel allein zählen in keinem dieser Fälle als deutsche Tonspur.

## Installation und Aktualisierung

- **iPhone mit Xcode**. Öffne `KinoTix.xcodeproj`, wähle das Schema **KinoTix**, dein Entwicklungsteam und das angeschlossene iPhone. Verwende bei einem Update dasselbe Team und dieselbe Bundle-ID wie bei der früheren Installation.
- **Gerätepaket**. `KinoTix-0.3.3-iPhone-unsigned.ipa` enthält den ARM64-Build. Zur Installation muss die App mit einem passenden Apple-Zertifikat und einem gültigen Geräteprofil signiert werden. GitHub liefert hier keine automatische Installation.
- **Simulator**. Entpacke `KinoTix-0.3.3-iOS-Simulator.zip` und ziehe `KinoTix.app` in einen gestarteten iPhone-Simulator. Das ZIP enthält ARM64 und x86_64. Die Simulatorausgabe nutzt eine neutrale Schlüsselbund-Kennung. Beim Wechsel vom früheren Simulatorarchiv kann eine erneute Anmeldung erforderlich sein.
- Ein mit einem Personal Team erstelltes Entwicklungsprofil ist zeitlich begrenzt. Für TestFlight ist ein entsprechendes Apple-Entwicklungskonto mit Zugang zu App Store Connect nötig. [Apple-Kontotypen](https://developer.apple.com/help/account/basics/about-your-developer-account) und [TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/) erklären die Möglichkeiten.

## Konto und Mediathek

Über **+** importierst du eigene Videos, Videolinks oder eine Katalogdefinition. Der Gastmodus speichert auf dem iPhone. Unter **Einstellungen → Mit Google anmelden** öffnet sich die Anmeldung im Browser. Bestätige das angezeigte Konto nach der Rückkehr zur App.

Das angemeldete Hauptprofil gleicht Kataloge, übertragbare Videolinks, Fortschritt, die Reihen der Startseite, freigegebene Reisepakete und aktivierte Wrapped-Intervalle ab. Zusätzliche Profile legst du unter **Einstellungen → Profile** an. Sie übernehmen beim Anlegen nur die Katalogdefinitionen. Merkliste, Fortschritt und Statistik sind separat. Lokale Dateien und die Bewertung von Quellen bleiben auf dem iPhone.

## Zusammen ansehen

1. Melde dich auf jedem Gerät mit einem eigenen Konto an. Beide Seiten brauchen eine eigene abspielbare Fassung.
2. Öffne die Titelseite und tippe auf **Together starten**. Bei Serien kannst du auch direkt neben einer Folge das Symbol mit zwei Personen antippen.
3. Teile in **Together → Einladung teilen** den Link, QR-Code oder zwölfstelligen Code. Der Empfänger bestätigt den Beitritt in der App. Fehlt die passende Quelle, kann er seinen eigenen Katalog durchsuchen.
4. Sobald die aktiven Teilnehmer bereit sind, startet der Gastgeber den Countdown. Mit **Nur ich steuere** kann er die gemeinsame Bedienung einschränken.
5. Über die Schließen-Taste geht es zurück in den Raum. **Zum Player** stellt den aktuellen gemeinsamen Stand wieder her. **Raum verlassen** beendet deine Teilnahme. Nach einem Neustart steht **Zurück in den Raum** bereit, solange die Mitgliedschaft gültig ist.

## Film-Match und Reisemodus

Öffne **Together**, starte eine Auswahlrunde und lade die zweite Person ein. Wische nach rechts für **Ja**, nach links für **Nein** und nach oben für **Später**. Die Tasten darunter funktionieren ebenfalls. Zwei Ja-Stimmen geben **Together starten** und **Weitersuchen** frei.

Öffne auf der Startseite **Reisemodus**. Stelle Dauer, Speicherrahmen und Qualität ein. Wähle bei Bedarf Filme oder Serien aus und tippe **Paket vorschlagen**. Mit den Pfeilen tauschst du einen Titel aus. Über die Übergabe an den Computer speicherst du einen Vorschlag für dasselbe Hauptprofil. Dort werden die verfügbaren Quellen, Größen und der freie Platz erneut geprüft. Erst danach bestätigst du den Download auf Windows oder Mac. Bereits importierte Dateien prüft das iPhone lokal und lässt sie bei der Kontoübergabe aus.

## Vorschau, Suche und Statistik

Ein verifizierter Trailer startet per **Trailer ansehen** stumm auf der Titelseite. Die Vorschau endet beim Verlassen des sichtbaren Bereichs oder beim Start des Players. Automatische Vorschauen gibt es auf dem iPhone nicht. Der getrennte Startclip lässt sich in den Einstellungen ausschalten.

Die **KI-Filmsuche** vergleicht Inhalte lokal mit einem kompakten mehrsprachigen Vektormodell. Sie verwendet die bereits bekannte Mediathek. Unbekannte Laufzeiten und Tonspuren können harte Filter nicht erfüllen. Ein deutschsprachiger Trailer belegt keine deutsche Tonspur des Hauptfilms. Die **Titelsuche** durchsucht zusätzlich die eingerichteten Kataloge.

**Wrapped** verwendet ab dieser Version gemessene Wiedergabeintervalle. Die Erfassung lässt sich pro Profil ausschalten. Nur die Abschlusskarte ist zum freiwilligen Teilen vorgesehen.

## Entwickeln und prüfen

Der Build liest die Projektadresse und den öffentlichen Supabase-Schlüssel aus `app/supabase.json`. Über `KINOTIX_IOS_ACCOUNT_CONFIG` lässt sich eine gleich strukturierte Datei angeben. Das Buildskript übernimmt ausschließlich `url` und `publishableKey`. Ohne gültige Konfiguration funktioniert der lokale Gastmodus. Die zusätzlichen RPCs `kinotix_room` und `kinotix_profile` müssen im gemeinsamen Projekt eingerichtet sein.

Öffentliche Pakete entstehen mit `python3 ios/scripts/package-release.py` aus dem Repository-Stamm. Das Skript benötigt Xcode, die konfigurierte App und SwiftSoup. Es prüft beide Archive nach dem Entpacken und schreibt sie in `dist/ios/`. Private Profile und persönliche Signaturen sind von dieser Paketierung ausgeschlossen.

Der [Prüfbericht](PRUEFUNG.md) enthält Bedien- und Integrationstests, Together-Messdaten sowie die Grenzen der Geräteprüfung.
