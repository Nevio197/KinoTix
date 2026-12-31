package de.kinotix.firetv;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

import static de.kinotix.firetv.TvJson.*;

/**
 * Authenticated, serialized room commands. The server owns ordering and playback.
 * Clients never send a path, media URL, provider name, email or playback history.
 */
final class TvRoom implements AutoCloseable {
    static final String RPC = "/rest/v1/rpc/kinotix_room";
    static final String SAVED = "together.room.v1";
    private static final Pattern ID = Pattern.compile("tt[0-9]{7,12}|n[a-f0-9]{64}");
    private static final Pattern ROOM = Pattern.compile("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}");
    private static final Pattern CODE = Pattern.compile("[A-F0-9]{12}");

    interface Transport { JSONObject call(JSONObject p) throws Exception; }

    interface Listener {
        void onState(State state, String operation);
        void onProblem(String reason, boolean terminal);
        void onLeave();
    }

    static final class Clock {
        long correction;
        long best = Long.MAX_VALUE;
        long last;
        void update(long serverMs, long sent, long received) {
            long rtt = received - sent;
            if (rtt < 0 || serverMs <= 0) return;
            long sample = serverMs - (sent + rtt / 2);
            if (best == Long.MAX_VALUE || received - last > 30_000 || rtt + 200 < best / 2) {
                best = rtt;
                correction = sample;
            } else {
                best = Math.min(best + 2, rtt);
                if (rtt <= best + 150) correction += Math.round((sample - correction) * .30);
            }
            last = received;
        }
        long now(long elapsed) { return elapsed + correction; }
    }

    static final class Goal {
        final long target;
        final long delay;
        final float speed;
        final boolean play, seek;
        Goal(State s, long serverTime, long position) {
            delay = s.playing ? Math.max(0, s.at - serverTime) : 0;
            play = s.playing && delay == 0;
            target = s.position + (play ? Math.max(0, serverTime - s.at) : 0);
            long drift = target - position;
            seek = Math.abs(drift) > (play ? 800 : 180);
            speed = !play || seek || Math.abs(drift) <= 200 ? 1f : drift < 0 ? .96f : 1.04f;
        }
    }

    static final class State {
        final String room, code, mediaKey;
        final JSONObject media, votes, self;
        final JSONArray members, items, matches;
        final boolean host, locked, playing, matching, started;
        final long position, at, rev, now, expires;

        State(JSONObject row) throws JSONException {
            room = string(row, "room");
            if (!ROOM.matcher(room).matches()) throw new JSONException("Ungültige Raum-ID.");
            host = row.optBoolean("host");
            locked = row.optBoolean("locked");
            String invitation = string(row, "code");
            code = host && CODE.matcher(invitation).matches() ? invitation : "";
            String mode = string(row, "mode");
            if (!"watch".equals(mode) && !"match".equals(mode)) throw new JSONException("Unbekannter Raummodus.");
            matching = mode.equals("match");
            rev = row.getLong("rev");
            now = row.getLong("now");
            expires = row.optLong("expires");
            at = row.optLong("at", now);
            position = Math.round(row.optDouble("position", 0) * 1000);
            playing = row.optBoolean("playing");
            started = row.optBoolean("started", playing || position > 0);
            media = matching ? null : checkedMedia(row.getJSONObject("media"));
            mediaKey = matching ? "match" : media.toString();
            members = list(row, "members");
            JSONObject me = null;
            for (int i = 0; i < members.length(); i++) {
                JSONObject member = members.getJSONObject(i);
                if (member.optBoolean("me")) me = member;
            }
            if (me == null || rev < 0 || position < 0 || position > 86_400_000L || now <= 0) {
                throw new JSONException("Ungültiger Raumzustand.");
            }
            self = me;
            votes = row.optJSONObject("votes") == null ? new JSONObject() : row.optJSONObject("votes");
            items = list(row, "items");
            matches = list(row, "matches");
        }

        boolean mayControl() { return host || !locked; }
        boolean ready() { return self.optBoolean("ready"); }

        boolean allReady() {
            int count = 0;
            for (int i = 0; i < members.length(); i++) {
                JSONObject member = members.optJSONObject(i);
                if (member == null || !member.optBoolean("online")) continue;
                count++;
                if (!member.optBoolean("ready") || member.optBoolean("buffering")) return false;
            }
            return count >= 2;
        }

        String people(boolean multiLine) {
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < members.length(); i++) {
                JSONObject person = members.optJSONObject(i);
                if (person == null) continue;
                if (i > 0) out.append(multiLine ? "\n" : "   •   ");
                if (person.optBoolean("me")) out.append("Du");
                else out.append("Gast ").append(person.optInt("seat"));
                if (person.optBoolean("host")) out.append(" (Host)");
                String reason = string(person, "reason");
                if (!person.optBoolean("online")) out.append(" · offline");
                else if (matching) out.append(" · online");
                else if (person.optBoolean("buffering")) out.append(" · lädt");
                else if ("version".equals(reason)) out.append(" · andere Fassung");
                else if ("missing".equals(reason)) out.append(" · Quelle fehlt");
                else out.append(person.optBoolean("ready") ? " · bereit" : " · prüft");
            }
            return out.toString();
        }
    }

    static JSONObject checkedMedia(JSONObject media) throws JSONException {
        String id = string(media, "id");
        String alias = string(media, "alias");
        if (alias.isEmpty()) alias = id;
        int season = media.getInt("season"), episode = media.getInt("episode");
        if (!ID.matcher(id).matches() || !ID.matcher(alias).matches() || season < 0 || season > 999
                || episode < 0 || episode > 9999 || (season == 0) != (episode == 0)) {
            throw new JSONException("Ungültige Titelkennung.");
        }
        return object("id", id, "alias", alias, "season", season, "episode", episode);
    }

    static String code(String text) {
        if (text == null || text.length() > 80) return "";
        String value = text.trim().toUpperCase(Locale.ROOT);
        if (value.startsWith("KINOTIX://JOIN/")) value = value.substring("KINOTIX://JOIN/".length());
        value = value.replace("-", "").replace(" ", "");
        return CODE.matcher(value).matches() ? value : "";
    }

    static String explain(String error) {
        switch (error) {
            case "denied": return "Kein Zugang. Prüfe die Einladung und dein Konto.";
            case "expired": return "Die Einladung oder der Raum ist abgelaufen.";
            case "full": return "Der Raum ist schon voll.";
            case "invalid": return "Diese Auswahl ist nicht verfügbar.";
            case "conflict": return "Ein anderer Befehl war schneller. Der Raum wurde abgeglichen.";
            case "waiting": return "Warte, bis alle mit einer passenden Quelle bereit sind.";
            case "forbidden": return "Das darf gerade nur der Gastgeber.";
            case "limit": return "Bitte warte kurz vor dem nächsten Versuch.";
            default: return "Together ist gerade nicht erreichbar.";
        }
    }

    private final Transport transport;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ArrayDeque<JSONObject> queue = new ArrayDeque<>();
    private final Clock clock = new Clock();
    private final Runnable heartbeat = this::poll;
    private final Runnable timeout = this::tooSlow;
    private State state;
    private long generation;
    private boolean busy, closed, suspended, leaving;
    private int failures;

    TvRoom(Transport transport, Listener listener) {
        this.transport = transport;
        this.listener = listener;
    }

    State state() { return state; }
    boolean connected() { return !closed && !suspended && !leaving && state != null && failures == 0
            && SystemClock.elapsedRealtime() - clock.last < 4_500; }
    long now() { return clock.now(SystemClock.elapsedRealtime()); }

    private static JSONArray items(Iterable<String> keys) {
        Set<String> seen = new HashSet<>();
        JSONArray values = new JSONArray();
        for (String key : keys) {
            if (values.length() == 200) break;
            if (ID.matcher(key).matches() && seen.add(key)) values.put(key);
        }
        return values;
    }

    void create(JSONObject media) {
        try { begin(object("op","create","mode","watch","media",checkedMedia(media))); }
        catch (JSONException problem) { listener.onProblem(explain("invalid"), true); }
    }

    void match(Iterable<String> keys) { begin(object("op","create","mode","match","items",items(keys))); }

    void join(String invite, Iterable<String> keys) {
        String clean = code(invite);
        if (clean.isEmpty()) { listener.onProblem("Gib den zwölfstelligen Einladungscode ein.", true); return; }
        begin(object("op","join","code",clean,"items",items(keys)));
    }

    void restore(String room) {
        if (!ROOM.matcher(room).matches()) { listener.onProblem(explain("invalid"), true); return; }
        // Only the explicit return from the saved room list invalidates the
        // old lobby readiness. Polling below must never set this flag.
        begin(object("op","state","room",room,"rejoin",true));
    }

    private void begin(JSONObject first) {
        if (state != null || busy || closed) return;
        enqueue(first);
    }

    void vote(String id, String vote) {
        if (state == null || !state.matching || !ID.matcher(id).matches()
                || !("yes".equals(vote) || "no".equals(vote) || "later".equals(vote))) return;
        enqueue(object("op","vote","room",state.room,"id",id,"vote",vote));
    }

    void refreshTitles(Iterable<String> keys) {
        if (state != null && state.matching) enqueue(object("op","items","room",state.room,"items",items(keys)));
    }

    void watch(String id) {
        if (state != null && state.matching && ID.matcher(id).matches()) {
            enqueue(object("op","watch","room",state.room,"id",id));
        }
    }

    void ready(long durationMs, String edition) {
        if (state == null || state.matching) return;
        boolean ready = durationMs > 0;
        enqueue(object("op","ready","room",state.room, "media",state.media,
                "ready",ready, "duration",ready ? durationMs / 1000d : null,
                "edition",ready ? TvMeta.editionHash(edition) : null));
    }

    void control(String op, long positionMs) {
        if (state == null || state.matching || !connected()) return;
        if (!op.equals("start") && !op.equals("play") && !op.equals("pause") && !op.equals("seek")) return;
        if (!state.mayControl() || op.equals("start") && !state.host) {
            listener.onProblem(explain("forbidden"), false);
            return;
        }
        if (op.equals("start") && !state.allReady()) {
            listener.onProblem(explain("waiting"), false);
            return;
        }
        enqueue(object("op",op,"room",state.room,"rev",state.rev,"position",Math.max(0, positionMs) / 1000d));
    }

    void lock() {
        if (state != null && state.host && connected()) {
            enqueue(object("op","lock","room",state.room,"rev",state.rev,"locked",!state.locked));
        }
    }

    void change(JSONObject media) {
        if (state == null || !connected() || !state.mayControl()) return;
        try { enqueue(object("op","change","room",state.room,"rev",state.rev,"media",checkedMedia(media))); }
        catch (JSONException problem) { listener.onProblem(explain("invalid"), false); }
    }

    void buffer(boolean buffering, long positionMs) {
        if (state != null && !state.matching && state.ready()) {
            // Capture the revision together with the local clock before
            // queuing, so a later room seek cannot retarget a stale stall.
            enqueue(object("op","buffer","room",state.room,"buffering",buffering,
                    "position",Math.max(0, positionMs) / 1000d,"rev",buffering ? state.rev : null));
        }
    }

    void suspend() {
        if (closed) return;
        suspended = true;
        main.removeCallbacks(heartbeat);
        main.removeCallbacks(timeout);
        queue.clear();
    }

    void resume() {
        if (closed || !suspended) return;
        suspended = false;
        if (!busy) poll();
    }

    void leave() {
        if (closed || leaving) return;
        if (state == null) { close(); listener.onLeave(); return; }
        leaving = true;
        suspended = false;
        queue.clear();
        enqueue(object("op","leave","room",state.room));
    }

    private void enqueue(JSONObject request) {
        if (closed || suspended) return;
        main.removeCallbacks(heartbeat);
        if (queue.size() >= 12) return;
        queue.addLast(request);
        next();
    }

    private void poll() {
        if (state == null || closed || busy || suspended || leaving) return;
        enqueue(object("op","state","room",state.room));
    }

    private void next() {
        if (busy || closed || suspended) return;
        main.removeCallbacks(heartbeat);
        JSONObject request = queue.pollFirst();
        if (request == null) {
            if (state == null || leaving) return;
            int delay = failures == 0 ? (state.matching || !state.started ? 1200 : 720)
                    : Math.min(4000, 550 * (1 << Math.min(3, failures)));
            main.postDelayed(heartbeat, delay);
            return;
        }
        busy = true;
        final long ticket = generation;
        main.postDelayed(timeout, 4000);
        worker.execute(() -> {
            long sent = SystemClock.elapsedRealtime();
            JSONObject row;
            try { row = transport.call(request); }
            catch (Exception unavailable) { row = null; }
            long received = SystemClock.elapsedRealtime();
            JSONObject result = row;
            main.post(() -> {
                if (closed || generation != ticket) return;
                main.removeCallbacks(timeout);
                busy = false;
                handle(request, result, sent, received);
                next();
            });
        });
    }

    private void tooSlow() {
        if (!closed && !suspended && busy && state == null && !leaving) {
            listener.onProblem("Der Verbindungsaufbau dauert länger. Prüfe bei Bedarf das Netzwerk.",false);
        } else if (!closed && !suspended && busy && state != null && !leaving) {
            failures++;
            listener.onProblem("Verbindung unterbrochen. KinoTix verbindet sich erneut …", false);
        }
    }

    private void handle(JSONObject request, JSONObject row, long sent, long received) {
        String op = string(request, "op");
        if (op.equals("leave")) {
            boolean failed = row == null || !row.optBoolean("ok");
            close();
            listener.onLeave();
            if (failed) listener.onProblem("Lokal beendet. Der Server konnte den Ausstieg noch nicht bestätigen.", false);
            return;
        }
        if (leaving) return;
        if (row == null) {
            failures++;
            if (state == null) listener.onProblem(explain(""), true);
            else {
                queue.clear();
                listener.onProblem("Verbindung unterbrochen. KinoTix verbindet sich erneut …", false);
            }
            return;
        }
        String error = string(row, "error");
        if (!row.optBoolean("ok") && !error.equals("conflict")) {
            boolean terminal = state == null || error.equals("expired") || error.equals("denied");
            if (terminal) close();
            listener.onProblem(explain(error), terminal);
            return;
        }
        try {
            State reply = new State(row);
            if (state != null && (!state.room.equals(reply.room) || reply.rev < state.rev)) return;
            clock.update(reply.now, sent, received);
            state = reply;
            failures = 0;
            if (!suspended) listener.onState(reply, op);
            if (error.equals("conflict")) {
                queue.clear();
                listener.onProblem(explain("conflict"), false);
            }
        } catch (JSONException malformed) {
            failures++;
            listener.onProblem("Die Raumantwort war unvollständig.", state == null);
        }
    }

    @Override public void close() {
        if (closed) return;
        closed = true;
        generation++;
        queue.clear();
        main.removeCallbacksAndMessages(null);
        worker.shutdownNow();
    }
}
