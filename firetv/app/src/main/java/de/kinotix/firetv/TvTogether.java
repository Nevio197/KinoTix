package de.kinotix.firetv;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static de.kinotix.firetv.MainActivity.*;
import static de.kinotix.firetv.TvJson.*;

/** D-pad presentation and local playback preflight for Together and matching. */
final class TvTogether implements TvRoom.Listener, AutoCloseable {
    private final MainActivity ui;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService resolver = Executors.newSingleThreadExecutor();
    private final Runnable tick = this::align;
    private final Map<String,TvLibrary.Title> films = new LinkedHashMap<>();
    private final Set<String> dismissed = new HashSet<>();
    private TvRoom room;
    private Future<?> lookup;
    private TvLibrary.Title preferred;
    private long requestNumber, submitted, lastIssue, loadedDuration;
    private String loadedKey = "", submittedEdition = "", displayed = "", pendingInvite = "";
    private String bannerCode = "", bannerContent = "";
    private LinearLayout banner;
    private TextView bannerStatus, members;
    private boolean verified, missing, suspended, buffering, hasPlayed;
    private AlertDialog roomDialog;

    TvTogether(MainActivity ui) { this.ui = ui; }
    boolean active() { return room != null; }
    boolean recordingAllowed() { return !active() || hasPlayed; }
    private TvRoom.State state() { return room == null ? null : room.state(); }

    void dashboard() {
        if (active()) return;
        ui.createPage(Page.TOGETHER, "KinoTix Together");
        if (!ui.library.canShare()) {
            boolean profile = ui.library.isAccountLibrary();
            ui.margin(ui.body, ui.text(profile ? "Wechsle zu „Mein Profil“, um einen privaten Raum zu öffnen."
                    : "Melde dich mit deinem eigenen Konto an. Jeder spielt den Film aus seiner eigenen Mediathek.",
                    19, MUTED, false), 10);
            Button login = ui.button(profile ? "Profile öffnen" : "Mit Google anmelden",
                    profile ? ui::showProfiles : ui::showAccount);
            ui.buttonRow(ui.body, login, ui.button("Zurück", ui::showHome));
            ui.focus(login);
            return;
        }
        ui.margin(ui.body, ui.text("Öffne einen Film oder eine Folge und wähle „Together“. "
                + "Geteilt werden nur Kennungen, Bereitschaft und Steuerbefehle.", 18, MUTED, false), 6);
        TvLibrary owner = ui.library;
        Button join = ui.button("Code eingeben", () -> ui.prompt("Raum beitreten", "12 Stellen oder Einladungslink",
                pendingInvite, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS,
                value -> { if (owner == ui.library) join(value); }));
        Button browse = ui.button("Film auswählen", ui::showHome);
        Button matching = ui.button("Film-Match starten", this::startMatch);
        ui.buttonRow(ui.body, join, browse, matching);
        String saved = ui.library.options().getString(TvRoom.SAVED, "");
        if (saved != null && !saved.isEmpty()) {
            Button resume = ui.button("Letzten Raum wieder öffnen", () -> {
                if (active() || owner != ui.library || !owner.canShare()) return;
                begin();
                room.restore(saved);
            });
            ui.actionLine(ui.body, resume);
        }
        ui.margin(ui.body, ui.text("Beim Film-Match stimmt ihr verdeckt mit Ja, Nein oder Später ab. "
                + "Nur übereinstimmende Ja-Stimmen werden sichtbar.", 17, MUTED, false), 17);
        ui.focus(join);
        if (!pendingInvite.isEmpty()) {
            String code = pendingInvite;
            pendingInvite = "";
            roomDialog = new AlertDialog.Builder(ui).setTitle("Privatem Raum beitreten?")
                    .setMessage(formatCode(code) + "\nBeim Film-Match gleicht KinoTix eure Filmkennungen ab.")
                    .setNegativeButton("Abbrechen", null)
                    .setPositiveButton("Beitreten", (d, i) -> { if (owner == ui.library) join(code); }).show();
        }
    }

    void invite(String value) {
        String code = TvRoom.code(value);
        if (code.isEmpty()) return;
        if (active() || ui.player != null) {
            ui.showError("Beende zuerst die laufende Wiedergabe oder den aktuellen Raum.");
            return;
        }
        pendingInvite = code;
        dashboard();
    }

    boolean pendingLogin() { return !pendingInvite.isEmpty() && ui.library.canShare(); }

    void accountChanged() {
        // A guest may sign in to accept a link. An existing account cannot
        // leave its pending invitation behind for a later account on this TV.
        if (ui.accountId != null) pendingInvite = "";
        reset();
    }

    void startTitle(TvLibrary.Title title, int season) {
        if (title.meta.conflicted) { ui.showError(TvMeta.CONFLICT_MESSAGE); return; }
        if (!ui.library.canShare()) { dashboard(); return; }
        if (!title.meta.named) {
            ui.showError("Diese Einzeldatei hat keine bestätigte Titelkennung. Wähle einen Katalogtitel "
                    + "oder gib der Einzeldatei unter „Titel festlegen“ eine eindeutige Bezeichnung.");
            return;
        }
        List<TvLibrary.Episode> available = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        for (TvLibrary.Episode episode : title.episodes) {
            if (title.isSeries && season != episode.season) continue;
            available.add(episode);
            labels.add(title.isSeries ? "Staffel " + episode.season + " · Folge " + episode.episode : title.title);
        }
        if (available.isEmpty()) { ui.showError("Hier fehlt eine abspielbare Folge."); return; }
        TvLibrary owner = ui.library;
        roomDialog = new AlertDialog.Builder(ui).setTitle("Privaten Raum erstellen")
                .setItems(labels.toArray(new String[0]), (dialog, index) -> {
                    if (active() || owner != ui.library || !owner.canShare()) return;
                    begin();
                    preferred = title;
                    room.create(media(title, available.get(index)));
                }).show();
    }

    static JSONObject media(TvLibrary.Title title, TvLibrary.Episode episode) {
        return title.meta.media(title.isSeries ? episode.season : 0, title.isSeries ? episode.episode : 0);
    }

    static Map<String,TvLibrary.Title> candidates(List<TvLibrary.Title> library) {
        Map<String,TvLibrary.Title> titles = new LinkedHashMap<>();
        Set<String> identified = new HashSet<>();
        for (TvLibrary.Title title : library) {
            if (!title.isSeries && title.meta.named && !title.meta.imdb.isEmpty()) identified.add(title.meta.alias);
        }
        for (TvLibrary.Title title : library) {
            if (title.isSeries || !title.meta.named) continue;
            if (title.meta.imdb.isEmpty() && identified.contains(title.meta.alias)) continue;
            titles.putIfAbsent(title.meta.id(),title);
        }
        return titles;
    }

    private void prepareCandidates() {
        films.clear();
        films.putAll(candidates(ui.library.titles()));
    }

    private void join(String value) {
        if (!ui.library.canShare() || active()) return;
        if (TvRoom.code(value).isEmpty()) { ui.showError("Die Einladung braucht zwölf Stellen."); return; }
        begin();
        prepareCandidates();
        room.join(value, films.keySet());
    }

    private void startMatch() {
        if (!ui.library.canShare() || active()) return;
        prepareCandidates();
        if (films.isEmpty()) {
            ui.showError("Für ein Match brauchst du Filme aus einem Katalog oder einer benannten Medienliste. "
                    + "Einzeldateien und Serien werden ausgelassen.");
            return;
        }
        int count = Math.min(200, films.size());
        TvLibrary owner = ui.library;
        roomDialog = new AlertDialog.Builder(ui).setTitle("Private Auswahlrunde")
                .setMessage(count + " Filmkennungen zum Abgleich verwenden? Deine Einzelstimmen bleiben geheim. "
                        + "KinoTix überträgt weder Videolinks noch Dateien.")
                .setNegativeButton("Abbrechen", null)
                .setPositiveButton("Runde starten", (d, i) -> {
                    if (active() || owner != ui.library || !owner.canShare()) return;
                    begin();
                    prepareCandidates();
                    room.match(films.keySet());
                }).show();
    }

    private void begin() {
        String owner = ui.accountId;
        room = new TvRoom(p -> new JSONObject(ui.account.request(owner, "POST", TvRoom.RPC, object("p", p))), this);
        ui.createPage(Page.TOGETHER, "Raum wird geöffnet …");
        Button close = ui.button("Abbrechen", this::back);
        ui.buttonRow(ui.body, close);
        ui.focus(close);
    }

    @Override public void onState(TvRoom.State s, String op) {
        if (!ui.library.canShare()) { reset(); return; }
        if (!s.room.equals(ui.library.options().getString(TvRoom.SAVED, ""))) {
            ui.library.options().edit().putString(TvRoom.SAVED, s.room).apply();
        }
        if (s.matching) {
            if ("state".equals(op) && displayed.isEmpty()) {
                prepareCandidates();
                room.refreshTitles(films.keySet());
            }
            renderMatch(s);
            return;
        }
        if (!s.mediaKey.equals(loadedKey) || verified && !s.started && !s.ready()
                && "recheck".equals(string(s.self,"reason"))) {
            open(s);
            return;
        }
        if (members != null) members.setText(s.people(true));
        if ("ready".equals(op) && loadedDuration > 0) verified = s.ready();
        if (!s.ready()) verified = false;
        if (!verified && loadedDuration > 0 && !"version".equals(string(s.self, "reason"))
                && SystemClock.elapsedRealtime() - submitted >= 2200) reportReadiness();
        if (verified && s.self.optBoolean("buffering") != buffering && ui.player != null) {
            room.buffer(buffering, ui.player.getPositionMs());
        }
        align();
    }

    private void open(TvRoom.State s) {
        long request = ++requestNumber;
        if (lookup != null) lookup.cancel(true);
        handler.removeCallbacks(tick);
        if (roomDialog != null) roomDialog.dismiss();
        ui.releasePlayer();
        loadedKey = s.mediaKey;
        loadedDuration = submitted = 0;
        verified = missing = buffering = hasPlayed = false;
        banner = null;
        members = null;
        displayed = "";
        ui.createPage(Page.TOGETHER, "Eigene Quelle wird geprüft …");
        members = ui.text(s.people(true), 18, MUTED, false);
        ui.margin(ui.body, members, 8);
        Button close = ui.button("Raum verlassen", this::back);
        ui.buttonRow(ui.body, close);
        ui.focus(close);
        TvLibrary source = ui.library;
        TvLibrary.Title chosen = preferred;
        preferred = null;
        lookup = resolver.submit(() -> {
            List<TvLibrary.Title> choices = new ArrayList<>();
            if (chosen != null && chosen.meta.matches(s.media, chosen.isSeries)) choices.add(chosen);
            for (TvLibrary.Title title : source.titles()) {
                if (chosen != null && chosen.id.equals(title.id) || !title.meta.matches(s.media, title.isSeries)) continue;
                choices.add(title);
            }
            Set<String> known = new HashSet<>();
            for (TvLibrary.Title title : choices) if (!title.meta.imdb.isEmpty()) known.add(title.meta.imdb);
            boolean selectedHere = chosen != null && !choices.isEmpty() && choices.get(0) == chosen;
            boolean ambiguous = !selectedHere && (known.size() > 1 || choices.size() > 1 && known.isEmpty());
            if (selectedHere && known.size() > 1) choices.subList(1,choices.size()).clear();
            if (!ambiguous) for (TvLibrary.Title item : choices) {
                if (Thread.currentThread().isInterrupted()) return;
                try {
                    TvLibrary.Title title = source.details(item);
                    if (!title.meta.matches(s.media, title.isSeries)) continue;
                    int season = Math.max(1, s.media.optInt("season"));
                    int episode = Math.max(1, s.media.optInt("episode"));
                    for (TvLibrary.Episode row : title.episodes) {
                        if (row.season != season || row.episode != episode) continue;
                        TvLibrary.Episode playable = source.resolve(title, row);
                        if (playable.sources.isEmpty()) continue;
                        handler.post(() -> {
                            if (request != requestNumber || !active() || ui.library != source) return;
                            members = null;
                            ui.openResolved(title, playable, true);
                            align();
                        });
                        return;
                    }
                } catch (IOException | RuntimeException ignored) { /* Try the next verified local source. */ }
            }
            handler.post(() -> {
                if (request == requestNumber && active()) missing(ambiguous
                        ? "Mehrere Titel passen. Wähle den richtigen Film in deiner Mediathek."
                        : "Film oder Folge in deiner Mediathek nicht verfügbar. Es wird kein fremder Videolink verwendet.");
            });
        });
    }

    void missing(String reason) {
        if (!active() || state() == null) return;
        ui.releasePlayer();
        verified = false;
        missing = true;
        loadedDuration = 0;
        room.ready(0, "");
        ui.createPage(Page.TOGETHER, "Quelle fehlt");
        ui.margin(ui.body, ui.text(reason, 18, MUTED, false), 8);
        members = ui.text(state().people(true), 18, TEXT, true);
        ui.margin(ui.body, members, 12);
        Button retry = ui.button("Erneut prüfen", () -> open(state()));
        ui.buttonRow(ui.body, retry, ui.button("Titel zuordnen", this::choose),
                ui.button("Verlassen", this::back));
        ui.focus(retry);
    }

    private void choose() {
        TvRoom.State s = state();
        if (s == null || s.matching) return;
        List<TvLibrary.Title> titles = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (TvLibrary.Title title : ui.library.titles()) {
            if (title.isSeries != (s.media.optInt("season") > 0) || !title.meta.named) continue;
            titles.add(title);
            names.add(title.title + (title.provider.isEmpty() ? "" : " · " + title.provider));
        }
        if (titles.isEmpty()) { ui.showError("In deiner Mediathek sind keine passenden Titel."); return; }
        new AlertDialog.Builder(ui).setTitle("Titel prüfen")
                .setItems(names.toArray(new String[0]), (dialog, index) -> {
                    if (state() == null || !state().mediaKey.equals(s.mediaKey)) return;
                    TvLibrary.Title candidate = titles.get(index);
                    if (!candidate.meta.matches(s.media, candidate.isSeries) && !candidate.meta.imdb.isEmpty()) {
                        ui.showError("Die Filmkennung stimmt nicht mit dem Raum überein.");
                        return;
                    }
                    TvLibrary source = ui.library;
                    long request = ++requestNumber;
                    lookup = resolver.submit(() -> {
                        try {
                            TvLibrary.Title title = source.details(candidate);
                            handler.post(() -> {
                                if (!active() || requestNumber != request) return;
                                if (!title.meta.matches(s.media, title.isSeries)) {
                                    ui.showError("Die Filmkennung stimmt nicht mit dem Raum überein.");
                                    return;
                                }
                                preferred = title;
                                open(state());
                            });
                        } catch (Exception error) {
                            handler.post(() -> {
                                if (requestNumber == request && active()) ui.showError("Die Titeldetails sind nicht erreichbar.");
                            });
                        }
                    });
                }).show();
    }

    void prepared(long durationMs, String edition) {
        if (state() == null || state().matching) return;
        if (durationMs <= 0) { missing("Die Laufzeit der Fassung ist nicht messbar."); return; }
        loadedDuration = durationMs;
        submittedEdition = edition;
        verified = false;
        reportReadiness();
    }

    void reloading() {
        if (state() == null || state().matching) return;
        // A ready lobby member can change source before the countdown.
        // Keep the host from starting on a previous decoder's confirmation.
        if (!state().started && (state().ready() || loadedDuration > 0)) room.ready(0, "");
        verified = false;
        // The old decoder can no longer clear its own stall once it is
        // detached. The new source's ready response clears it on the server.
        buffering = false;
        loadedDuration = 0;
        handler.removeCallbacks(tick);
    }

    private void reportReadiness() {
        if (!active() || suspended || missing || loadedDuration <= 0 || state() == null
                || !state().mediaKey.equals(loadedKey) || ui.player == null || !ui.player.ready()
                || !ui.player.hasVideoTrack()) return;
        submitted = SystemClock.elapsedRealtime();
        room.ready(loadedDuration, submittedEdition);
    }

    void onBuffer(boolean value) {
        if (state() == null || !verified || ui.player == null || buffering == value) return;
        buffering = value;
        room.buffer(value, ui.player.getPositionMs());
    }

    boolean command(String op, long positionMs) {
        if (!active()) return false;
        TvRoom.State s = state();
        if (s == null || s.matching || !verified || !room.connected()) {
            notifyOnce("Die gemeinsame Wiedergabe ist noch nicht bereit.");
            return true;
        }
        if (!s.started) {
            if (!s.host) notifyOnce("Der Gastgeber startet den Filmabend.");
            else if ("play".equals(op)) room.control("start", 0);
            else notifyOnce("Starte zuerst den gemeinsamen Countdown.");
        } else {
            room.control(op, positionMs);
        }
        return true;
    }

    void change(TvLibrary.Title title, TvLibrary.Episode episode) {
        if (state() == null || !state().mayControl()) { notifyOnce(TvRoom.explain("forbidden")); return; }
        preferred = title;
        room.change(media(title, episode));
    }

    void ended(TvLibrary.Title title, TvLibrary.Episode next, boolean autoplay) {
        TvRoom.State s = state();
        if (s == null || !s.host) return;
        if (autoplay && next != null) change(title, next);
        else if (ui.player != null) room.control("pause", ui.player.duration());
    }

    private void align() {
        handler.removeCallbacks(tick);
        TvRoom.State s = state();
        TvPlayer player = ui.player;
        if (s == null || s.matching || player == null || suspended || missing) return;
        String status;
        String label = null;
        long interval = 240;
        if (!room.connected()) {
            player.hold();
            status = "Wiederverbinden …";
        } else if (!player.ready() || !verified || !s.ready()) {
            player.hold();
            status = "version".equals(string(s.self, "reason"))
                    ? "Andere Fassung · Quelle wechseln" : "Laufzeit und Fassung prüfen …";
        } else if (!s.started) {
            player.hold();
            status = s.host ? (s.allReady() ? "Alle bereit · mit OK starten" : "Warten auf die Gruppe")
                    : "Bereit · Gastgeber startet";
            label = s.host ? "Start" : "Warten";
        } else {
            TvRoom.Goal goal = new TvRoom.Goal(s, room.now(), player.getPositionMs());
            if (goal.play) hasPlayed = true;
            player.align(goal);
            if (goal.delay > 0) {
                interval = Math.min(120, Math.max(8, goal.delay));
                status = "Start in " + ((goal.delay + 999) / 1000) + " …";
            } else if (!goal.play) {
                status = "Gemeinsame Pause";
            } else {
                status = "";
            }
        }
        if (status.isEmpty()) {
            player.banner(null, null);
        } else {
            String code = !s.started && s.host ? s.code : "";
            if (banner == null || !bannerCode.equals(code)) {
                banner = ui.row();
                banner.setBackground(ui.panel(0xee211c30, 0x553f3355, 16));
                banner.setPadding(ui.dp(14), ui.dp(10), ui.dp(14), ui.dp(10));
                bannerCode = code;
                if (!code.isEmpty()) banner.addView(qr(code, 142));
                bannerStatus = ui.text("", 16, TEXT, false);
                bannerStatus.setGravity(Gravity.CENTER);
                bannerStatus.setMaxLines(6);
                bannerStatus.setPadding(ui.dp(12), 0, ui.dp(12), 0);
                banner.addView(bannerStatus, new LinearLayout.LayoutParams(ui.dp(445), -2));
                bannerContent = "";
            }
            String value = (code.isEmpty() ? "KinoTix Together" : "Raum   " + formatCode(code))
                    + "\n" + status + "\n" + s.people(false)
                    + (s.locked ? "\nSteuerung nur durch den Gastgeber" : "");
            if (!bannerContent.equals(value)) {
                bannerContent = value;
                bannerStatus.setText(value);
            }
            player.banner(banner, label);
        }
        if (player == ui.player) handler.postDelayed(tick, interval);
    }

    void info() {
        TvRoom.State s = state();
        if (s == null) return;
        LinearLayout panel = ui.row();
        panel.setPadding(ui.dp(24), ui.dp(14), ui.dp(24), ui.dp(12));
        if (!s.code.isEmpty()) panel.addView(qr(s.code, 150));
        TextView content = ui.text((s.code.isEmpty() ? "" : "Code   " + formatCode(s.code) + "\n")
                + s.people(true) + "\n" + (s.locked ? "Nur der Gastgeber steuert" : "Alle dürfen steuern"),
                17, TEXT, false);
        content.setPadding(ui.dp(14), 0, 0, 0);
        panel.addView(content, new LinearLayout.LayoutParams(0, -2, 1));
        panel.setBackgroundColor(BACKGROUND);
        AlertDialog.Builder dialog = new AlertDialog.Builder(ui).setTitle("KinoTix Together")
                .setView(panel).setNegativeButton("Schließen", null)
                .setNeutralButton("Verlassen", (d, index) -> back());
        if (s.host && !s.matching) {
            dialog.setPositiveButton(s.locked ? "Alle steuern" : "Nur ich steuere",
                    (d, index) -> { if (active()) room.lock(); });
        }
        roomDialog = dialog.show();
    }

    private static String formatCode(String code) {
        return code.length() == 12 ? code.substring(0, 4) + " " + code.substring(4, 8) + " " + code.substring(8) : code;
    }

    private ImageView qr(String code, int width) {
        int size = ui.dp(width);
        ImageView view = new ImageView(ui);
        view.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        view.setContentDescription("Einladung für KinoTix Together");
        try {
            BitMatrix matrix = new QRCodeWriter().encode("kinotix://join/" + code, BarcodeFormat.QR_CODE, size, size);
            int[] pixels = new int[size * size];
            for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
                pixels[y * size + x] = matrix.get(x, y) ? Color.BLACK : Color.WHITE;
            }
            view.setImageBitmap(Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888));
        } catch (WriterException invalid) { view.setVisibility(View.GONE); }
        return view;
    }

    private void renderMatch(TvRoom.State s) {
        String key = s.items + "|" + s.votes + "|" + s.matches + "|" + s.people(false) + "|" + s.code + "|" + dismissed;
        if (displayed.equals(key)) return;
        displayed = key;
        ui.createPage(Page.TOGETHER, "Film-Match");
        ui.margin(ui.body, ui.text(s.people(false), 16, ACCENT, true), 4);
        List<String> score = new ArrayList<>();
        List<String> later = new ArrayList<>();
        for (int i = 0; i < s.items.length(); i++) {
            String id = s.items.optString(i);
            if (!films.containsKey(id)) continue;
            if (!s.votes.has(id)) score.add(id);
            else if ("later".equals(s.votes.optString(id))) later.add(id);
        }
        String hit = null;
        for (int i = 0; i < s.matches.length(); i++) {
            String id = s.matches.optString(i);
            if (films.containsKey(id) && !dismissed.contains(id)) { hit = id; break; }
        }
        Button leave = ui.button("Verlassen", this::back);
        Button stateButton = ui.button("Raum", this::info);
        if (s.members.length() < 2) {
            LinearLayout panel = ui.row();
            if (!s.code.isEmpty()) panel.addView(qr(s.code, 165));
            TextView invite = ui.text("Lade eine zweite Person ein.\n" + formatCode(s.code)
                    + "\nDer Code ist zwei Stunden gültig.", 20, TEXT, true);
            invite.setPadding(ui.dp(18), 0, 0, 0);
            panel.addView(invite);
            ui.margin(ui.body, panel, 12);
            ui.buttonRow(ui.body, stateButton, leave);
            ui.focus(stateButton);
            return;
        }
        if (hit != null) {
            final String id = hit;
            showCard(films.get(id), "Ihr habt ein Match!");
            Button watch = ui.button("Together starten", () -> {
                if (active()) { preferred = films.get(id); room.watch(id); }
            });
            Button next = ui.button("Weitersuchen", () -> {
                dismissed.add(id);
                if (state() != null) renderMatch(state());
            });
            ui.buttonRow(ui.body, watch, next, stateButton, leave);
            ui.focus(watch);
            return;
        }
        if (score.isEmpty() && later.isEmpty()) {
            String empty = s.items.length() == 0
                    ? "Keine gemeinsamen Filmkennungen. Prüft eure Kataloge und startet den Abgleich erneut."
                    : s.matches.length() == 0 ? "Alle bewertet. Noch kein gemeinsames Ja. Warte auf die zweite Person oder versuche eine neue Runde."
                    : "Alle Filme bewertet. Du kannst eure Treffer jederzeit wieder aufrufen.";
            ui.margin(ui.body, ui.text(empty, 19, MUTED, false), 14);
            Button again = ui.button("Abgleichen", () -> {
                prepareCandidates();
                if (active()) room.refreshTitles(films.keySet());
            });
            ui.buttonRow(ui.body, again, stateButton, leave);
            if (s.matches.length() > 0) ui.actionLine(ui.body, ui.button("Treffer zeigen", () -> {
                dismissed.clear();
                if (state() != null) renderMatch(state());
            }));
            ui.focus(again);
            return;
        }
        boolean revisit = score.isEmpty();
        String id = (revisit ? later : score).get(0);
        showCard(films.get(id), revisit ? "Zurückgestellt" : score.size() + " zur Auswahl");
        Button yes = ui.button("Ja", () -> vote(id, "yes"));
        Button no = ui.button("Nein", () -> vote(id, "no"));
        Button defer = ui.button("Später", () -> vote(id, "later"));
        if (revisit) ui.buttonRow(ui.body, yes, no, stateButton, leave);
        else ui.buttonRow(ui.body, yes, no, defer, stateButton, leave);
        if (!dismissed.isEmpty()) ui.actionLine(ui.body, ui.button("Treffer zeigen", () -> {
            dismissed.clear();
            if (state() != null) renderMatch(state());
        }));
        ui.focus(yes);
    }

    private void vote(String id, String vote) {
        if (active() && room.connected()) room.vote(id, vote);
    }

    private void showCard(TvLibrary.Title title, String note) {
        LinearLayout card = ui.row();
        card.setBackground(ui.panel(SURFACE, Color.TRANSPARENT, 14));
        card.setPadding(ui.dp(12), ui.dp(12), ui.dp(14), ui.dp(12));
        ImageView poster = new ImageView(ui);
        poster.setImageResource(R.drawable.kinotix_icon);
        card.addView(poster, new LinearLayout.LayoutParams(ui.dp(98), ui.dp(146)));
        ui.loadPoster(title.poster, poster);
        LinearLayout labels = ui.column();
        labels.setPadding(ui.dp(16), 0, 0, 0);
        labels.addView(ui.text(note, 15, ACCENT, true));
        TextView name = ui.text(title.title, 24, TEXT, true);
        name.setMaxLines(2);
        labels.addView(name);
        String meta = (title.meta.year > 0 ? title.meta.year + "   " : "")
                + (title.meta.minutes > 0 ? title.meta.minutes + " Min.   " : "")
                + android.text.TextUtils.join(" · ", title.meta.genres);
        if (!meta.isEmpty()) labels.addView(ui.text(meta, 16, MUTED, false));
        TextView summary = ui.text(title.description, 16, MUTED, false);
        summary.setMaxLines(2);
        labels.addView(summary);
        card.addView(labels, new LinearLayout.LayoutParams(0, -2, 1));
        ui.margin(ui.body, card, 10);
    }

    void back() {
        if (!active()) { ui.showHome(); return; }
        if (state() == null) { reset(); dashboard(); return; }
        roomDialog = new AlertDialog.Builder(ui).setTitle("Privaten Raum verlassen?")
                .setMessage("Zum späteren Wiedereinstieg kannst du den Raum auf diesem Gerät merken. "
                        + "Beim Verlassen wird die Gastgeberrolle gegebenenfalls weitergegeben.")
                .setNegativeButton("Abbrechen", null)
                .setNeutralButton("Merken und schließen", (d, i) -> { reset(); dashboard(); })
                .setPositiveButton("Verlassen", (d, i) -> { if (active()) room.leave(); }).show();
    }

    @Override public void onProblem(String message, boolean terminal) {
        if (terminal) {
            if (message.equals(TvRoom.explain("expired")) || message.equals(TvRoom.explain("denied"))) {
                ui.library.options().edit().remove(TvRoom.SAVED).apply();
            }
            reset();
            dashboard();
            ui.showError(message);
            return;
        }
        if (!verified && message.equals(TvRoom.explain("waiting"))) return;
        notifyOnce(message);
        align();
    }

    private void notifyOnce(String text) {
        long now = SystemClock.elapsedRealtime();
        if (now - lastIssue < 3000) return;
        lastIssue = now;
        Toast.makeText(ui, text, Toast.LENGTH_SHORT).show();
    }

    @Override public void onLeave() {
        ui.library.options().edit().remove(TvRoom.SAVED).apply();
        reset();
        dashboard();
    }

    void pause() {
        suspended = true;
        handler.removeCallbacks(tick);
        if (active()) room.suspend();
    }

    void resume() {
        suspended = false;
        if (active()) {
            room.resume();
            if (ui.player != null) ui.player.hold();
        }
    }

    void reset() {
        requestNumber++;
        if (lookup != null) lookup.cancel(true);
        if (roomDialog != null) roomDialog.dismiss();
        roomDialog = null;
        if (room != null) { room.close(); ui.releasePlayer(); }
        room = null;
        handler.removeCallbacksAndMessages(null);
        preferred = null;
        banner = null;
        members = null;
        loadedDuration = 0;
        loadedKey = displayed = "";
        films.clear();
        dismissed.clear();
        hasPlayed = verified = missing = buffering = false;
    }

    @Override public void close() {
        reset();
        resolver.shutdownNow();
    }
}
