# Konten und Synchronisierung mit Supabase

KinoTix speichert Gastkataloge und den Gastverlauf auf dem Gerät. Nach der Google-Anmeldung lädt die App Kataloge, direkte HTTPS-Videolinks und den Wiedergabestand aus dem eigenen Supabase-Konto. Neue Kataloge und Videolinks, die du im Konto hinzufügst, erscheinen auf den verbundenen Geräten. Ein Katalog, der im Gastmodus eingerichtet wurde, lässt sich über **Einstellungen → Kataloge → Lokale Kataloge ins Konto übernehmen** kopieren. Beim Abmelden öffnet KinoTix wieder den Gastbereich.

Auf Fire TV liegen An- und Abmeldung, der manuelle Abgleich und die Katalogübernahme unter **Einstellungen → Google-Konto**. Der Fire TV nutzt denselben Dienst und speichert seine eigene Anmeldung verschlüsselt im Android-Keystore. [Fire TV einrichten](https://github.com/Nevio197/KinoTix/blob/codex/fire-tv/docs/FIRE-TV.md)

## Eigenes Projekt einrichten

1. Im [Supabase-Dashboard](https://supabase.com/dashboard) ein Projekt für KinoTix anlegen. Die Projektregion passend zum Nutzerkreis auswählen.
2. Die [Datenbankmigrationen](../supabase/migrations) im Projekt anwenden. Sie erstellen die Sync-Tabelle und beschränken den Zugriff auf die Zeilen des angemeldeten Kontos. Der automatische RLS-Trigger bleibt für Datenbankoperationen aktiv.
3. In Google Cloud eine OAuth-Webanwendung anlegen und die in Supabase **Authentication → Providers → Google** angezeigte Callback-URL als Weiterleitungs-URI eintragen. Google-Client-ID und Client-Secret in Supabase hinterlegen. Der Client fragt nur die Google-Anmeldung an.
4. Unter **Authentication → URL Configuration → Redirect URLs** `http://127.0.0.1:*/kinotix/auth/*` zulassen. Beim Anmelden öffnet die Desktop-App den Standardbrowser. Der lokale Callback übernimmt einmalig den Autorisierungscode, der mit PKCE an diesen Anmeldeversuch gebunden ist.
5. Für einen lokalen Build `app/supabase.json` erstellen. Dort die Projekt-URL und den Publishable Key eintragen. Für GitHub-Builds dieselben beiden Werte als Variablen `SUPABASE_URL` und `SUPABASE_PUBLISHABLE_KEY` hinterlegen.

```json
{
  "url": "https://projekt-id.supabase.co",
  "publishableKey": "sb_publishable_BEISPIEL"
}
```

Der Publishable Key ist für Desktop-Clients vorgesehen. Die Datenbank prüft zusätzlich die Sitzung und den Eigentümer jeder Zeile. Google-Client-Secret, Datenbankpasswort und `service_role` bleiben in der Administrationsumgebung. Die Desktop-App speichert das Supabase-Sitzungstoken verschlüsselt auf dem Gerät.

[Google-Anmeldung einrichten](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) · [Weiterleitungsadressen](https://supabase.com/docs/guides/auth/redirect-urls) · [Zugriff pro Konto](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Was auf dem Server liegt

- Supabase Auth verwaltet die Google-Identität des Nutzers und seine Anmeldung.
- Katalogeinträge enthalten den vom Nutzer importierten Namen, die Adresse und die Leseregeln. Es gibt keinen vorinstallierten Katalog. Katalogadressen dürfen keine Zugangsdaten enthalten.
- Direkte HTTPS-Videolinks enthalten die Adresse und den Titel. URLs mit erkennbaren Zugangsdaten, lokale Dateipfade und von Katalogen aufgelöste Streamadressen bleiben auf dem Gerät.
- Wiedergabestände enthalten Medienkennung, Position und Abschlussstatus. Bei Katalogtiteln wird zusätzlich eine Titelreferenz gespeichert, damit die Folge auf dem zweiten Gerät unter **Weiterschauen** erscheint.
- Änderungen werden lokal zwischengespeichert und beim nächsten Sync zusammengeführt. Eine ältere Änderung überschreibt keinen neueren Stand. Beim Entfernen eines Katalogs wird ein Löschvermerk synchronisiert.
- Der Wiedergabestand von **Mein Profil** wird synchronisiert. Weitere Profile und Merklisten bleiben auf dem Gerät. KinoTix hostet keine Videos.

## Handy-Anmeldung auf Windows

Die Desktop-App verwendet denselben PKCE-Kopplungsdienst wie die TV-App. Das konfigurierte Projekt benötigt die Migration für TV-Kopplung, die Edge Function `kinotix-tv-auth` und deren Callback-URL in den erlaubten Auth-Weiterleitungen. Am PC wird das Konto erst nach Bestätigung der angezeigten E-Mail-Adresse gespeichert.

## Zusammen schauen und zusätzliche Profildaten ab Desktop 0.5.0

Die vier Migrationen für KinoTix Together werden nach den vorhandenen Migrationen in der Reihenfolge ihrer Zeitstempel eingespielt.

1. [Tabellen, Rollen und zwei RPCs](../supabase/migrations/20261231161816_kinotix_together_v1.sql)
2. [Pufferzustand und Countdown beim Springen](../supabase/migrations/20261231180104_kinotix_together_buffering.sql)
3. [Erneute Quellenprüfung im Wartezimmer](../supabase/migrations/20261231183406_kinotix_together_lobby_reentry.sql)
4. [Gemeinsame Pause am letzten abspielbaren Bild](../supabase/migrations/20261231204631_kinotix_together_stall_position.sql)

Bei einer Pufferpause kann ein steuerberechtigter Player die zuletzt abgespielte Position `position` in Sekunden mit der bei der Messung gültigen Revision `rev` melden. Die Gruppe wartet dort, wenn die Revision noch aktuell ist und die Position höchstens drei Sekunden zurückliegt. Sie darf weder vor dem letzten gesetzten Zeitpunkt noch in der Zukunft liegen. Für ältere Player ohne Revision, veraltete Messungen und Gäste bei gesperrter Steuerung friert der Dienst die aktuelle Raumzeit ein. Fehlen Daten weiterhin, kann beim Wiederanlaufen in diesen Fällen ein Abschnitt fehlen. Ein manueller Sprung während der Pause bleibt maßgeblich.

Die bisherigen Tabellen für Konten, Kataloge und Positionen bleiben unverändert. Das private Schema `kinotix_social` enthält Räume, Teilnehmer, Anfragelimits, Profildaten und Zeitintervalle. Alle fünf Tabellen haben RLS, ohne direkten Tabellenzugriff für App-Rollen. Das Schema gehört weder in die Liste der exportierten REST-Schemas noch in eine Realtime-Publikation. Die öffentlichen Funktionen `kinotix_room` und `kinotix_profile` laufen mit den Rechten des Aufrufers. Nur angemeldete Konten können sie aufrufen. Die internen Funktionen prüfen `auth.uid()`, Mitgliedschaft und Aktion, bevor sie Daten lesen oder ändern. Einzelne Befehle nutzen eine Sperre auf dem Raum und eine Revisionsnummer. [Nachrichten und Messung der Serverzeit](TOGETHER-API.md)

- Die Zuordnung zum Konto ist für das Hauptprofil eindeutig. Zusatzprofile und Gäste speichern lokal. Die Reihenfolge und Sichtbarkeit der Startreihen werden abgeglichen. Der jüngste Stand der Anordnung gilt.
- Der persönliche Reiseplan enthält Kennungen, Staffel, Folge, Qualität, Zeit- und Speicherrahmen. Die Übertragung erfordert eine bewusste Auswahl. Jeder Rechner löst die Kennungen lokal auf, prüft das Budget und verlangt vor dem Laden eine Bestätigung.
- Die Statistik sendet bei aktiver Erfassung kurze Wiedergabeintervalle mit eigener Kennung, Start, Dauer, Titelkennung, Staffel, Folge und Genres. Erneute Übertragung derselben Kennung erzeugt keine zweite Zeile. Die Auswertung zählt Überschneidungen einmal. Ohne Erfassung werden keine Zeitintervalle abgeglichen. Bestehende Daten bleiben bestehen. Die Quellenbewertung bleibt lokal.
- Beim Matching werden bis zu 200 Filmkennungen zur Bestimmung der Schnittmenge im Raum hinterlegt. Nur gemeinsame Treffer und die eigenen Stimmen werden angezeigt. Raumantworten verwenden Sitzplätze statt E-Mail-Adressen oder Kontokennungen. Ein Titelhash ist eine Zuordnungshilfe und keine Verschlüsselung des Filmtitels.
- Einladungen verfallen nach zwei Stunden, Räume nach zwölf Stunden. Der Dienst verweigert abgelaufenen Räumen den Zugriff und räumt sie beim Erstellen weiterer Räume auf. Die Apps verwenden authentifizierte Abfragen mit einer Pause nach Fehlern. Dadurch entstehen laufende Datenbank- und Übertragungsanfragen.
- Die Funktion [kinotix-netcheck](../supabase/functions/kinotix-netcheck/index.ts) prüft die Sitzung bei einer Verbindungsprobe. Sie liefert die Zeit und speichert keine Quellen. Nur URL und veröffentlichbarer Schlüssel gehören in die App. Beim Anmelden werden reguläre Sitzungen verwendet.

Für die Serverprüfung enthält [test-rooms.mjs](../scripts/test-rooms.mjs) einen wiederholbaren Test mit vier getrennten Konten. Der Aufrufer stellt isolierte, kurzlebige Testanmeldungen und eine Funktion für die beiden RPCs bereit. Die optionale Verwaltungsfunktion für künstlich abgelaufene Einladungen und Uhrzeiten wurde nur an einer lokalen Testdatenbank eingesetzt. Zugangsdaten gehören nicht ins Testprotokoll.
