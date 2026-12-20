# Aufgabe für das MacBook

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
