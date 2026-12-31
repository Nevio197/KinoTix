package de.kinotix.firetv;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.TrafficStats;
import android.os.SystemClock;

import org.json.JSONObject;

import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import static de.kinotix.firetv.TvJson.*;

/** Select a suitable source once; adapt only between variants of that source. */
final class TvQuality {
    static final class Choice {
        final TvLibrary.Source source;
        final TvLibrary.Variant variant;
        final String language, edition, key;
        final int slot;
        final boolean adaptive;

        Choice(TvLibrary.Source source, TvLibrary.Variant variant, TvLibrary.Title title, int slot) {
            this.source = source;
            this.variant = variant;
            this.slot = slot;
            language = !variant.language.isEmpty() ? variant.language : !source.language.isEmpty() ? source.language
                    : title.meta.languages.size() == 1 ? title.meta.languages.get(0) : "";
            edition = !variant.edition.isEmpty() ? variant.edition
                    : !source.edition.isEmpty() ? source.edition : title.meta.edition;
            URI uri = URI.create(variant.url);
            String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
            adaptive = path.endsWith(".m3u8") || path.endsWith(".mpd");
            String host = uri.getHost();
            key = host == null || !"https".equals(uri.getScheme()) ? "" :
                    "score:" + TvLibrary.digest(host.toLowerCase(Locale.ROOT) + "|" + slot);
        }

        boolean sameVersion(Choice other) {
            return language.equals(other.language) && TvMeta.normalize(edition).equals(TvMeta.normalize(other.edition));
        }

        String label() {
            String height = adaptive ? "Adaptiv" : variant.height > 0 ? variant.height + "p" : "Original";
            return source.name + " · " + height + (language.isEmpty() ? "" : " · " + language.toUpperCase(Locale.ROOT))
                    + (edition.isEmpty() ? "" : " · " + edition);
        }

        double mbps(long durationMs) {
            if (variant.bitrate > 0) return variant.bitrate / 1_000_000d;
            if (variant.bytes > 0 && durationMs > 0) return variant.bytes * .008 / durationMs;
            return estimate(variant.height);
        }
    }

    static double estimate(int height) {
        if (height <= 360) return .80;
        if (height <= 480) return 1.35;
        if (height <= 720) return 2.75;
        if (height <= 1080) return 5.5;
        if (height <= 1440) return 9.5;
        return 18;
    }

    private static final String QUALITY_KEY = "quality.v1:";
    private final Context context;
    private final SharedPreferences prefs;
    private final String preference;
    final List<Choice> choices = new ArrayList<>();
    private final Set<Integer> blocked = new HashSet<>();
    private final Map<Integer,Long> cooldown = new HashMap<>();
    private final Map<String, JSONObject> history = new HashMap<>();
    private Choice current;
    private long opened, started, firstFrame, stalledAt, waiting, sampledAt, lastBytes, stableAfter, backoff;
    private long played, mediaPosition, lastStall, bufferedMs, measuredDuration, previousDuration;
    private int sampledPercent, bufferPercent, stalls, lastAutoFrom = -1, currentIndex;
    private double speed;
    private boolean manual, counted, faultLocal;

    TvQuality(TvLibrary library, TvLibrary.Title title, TvLibrary.Episode episode) {
        context = library.context();
        prefs = library.options();
        preference = QUALITY_KEY + TvLibrary.digest(title.id);
        JSONObject selected = read(prefs.getString(preference, ""));
        int manualSlot = selected.optInt("slot", -1);
        int manualHeight = selected.optInt("height", -1);
        String manualKey = string(selected, "key");
        long now = System.currentTimeMillis();
        List<Choice> leaders = new ArrayList<>();
        Map<Integer, List<Choice>> groups = new HashMap<>();
        for (int i = 0; i < episode.sources.size(); i++) {
            TvLibrary.Source source = episode.sources.get(i);
            List<Choice> group = new ArrayList<>();
            for (TvLibrary.Variant variant : source.variants) {
                Choice item = new Choice(source, variant, title, i);
                group.add(item);
                if (!history.containsKey(item.key)) {
                    history.put(item.key, read(item.key.isEmpty() ? "" : prefs.getString(item.key, "")));
                }
            }
            if (group.isEmpty()) continue;
            group.sort(Comparator.comparingInt((Choice c) -> c.adaptive ? Integer.MAX_VALUE : c.variant.height).reversed());
            groups.put(i, group);
            leaders.add(group.get(0));
        }
        if (leaders.isEmpty()) return;
        Choice baseline = leaders.get(0);
        if (!title.meta.languages.isEmpty()) {
            for (Choice choice : leaders) if (title.meta.languages.get(0).equals(choice.language)
                    && (title.meta.edition.isEmpty() || title.meta.edition.equalsIgnoreCase(choice.edition))) {
                baseline = choice;
                break;
            }
        }
        final Choice match = baseline;
        int runs = prefs.getInt("source.samples", 0) + 1;
        prefs.edit().putInt("source.samples", runs % 100_000).apply();
        boolean explore = runs % 8 == 0 && leaders.size() > 1;
        leaders.sort(Comparator.comparingDouble((Choice c) -> {
            if (!c.sameVersion(match)) return -1000;
            JSONObject stats = history.get(c.key);
            double score = score(stats, c.variant.height, now);
            long age = Math.max(0, now - stats.optLong("updated"));
            if (explore && age > 600_000) score += 12 + Math.min(5, age / 86_400_000d);
            return score;
        }).reversed());
        for (Choice leader : leaders) choices.addAll(groups.get(leader.slot));
        for (int i = 0; i < choices.size(); i++) {
            Choice c = choices.get(i);
            if (manualSlot == c.slot && manualHeight == c.variant.height && manualKey.equals(c.key)
                    && string(selected,"language").equals(c.language)
                    && string(selected,"edition").equals(TvMeta.normalize(c.edition))) {
                manual = true;
                Collections.swap(choices, 0, i);
                break;
            }
        }
    }

    static double score(JSONObject stats, int height, long now) {
        double freshness = Math.pow(.5, Math.max(0, now - stats.optLong("updated")) / (5d * 86_400_000d));
        double ok = stats.optDouble("success", 0);
        double bad = stats.optDouble("failures", 0);
        double signal = ((ok + 1) / (ok + bad + 2) - .5) * 10
                - Math.min(3, stats.optDouble("startMs", 0) / 2500d)
                - Math.min(2, stats.optDouble("stalls", 0) * .5)
                - Math.min(3, stats.optDouble("wait", 0) / 3500d);
        return signal * freshness + Math.min(.6, Math.max(0, height) / 2000d);
    }

    boolean automatic() { return !manual; }

    void choose(int index) {
        manual = index >= 0;
        blocked.clear();
        lastAutoFrom = -1;
        cooldown.clear();
        if (!manual) { prefs.edit().remove(preference).apply(); return; }
        Choice selected = choices.get(index);
        JSONObject data = object("slot",selected.slot,"key",selected.key,"height",selected.variant.height,
                "language", selected.language, "edition", TvMeta.normalize(selected.edition));
        prefs.edit().putString(preference, data.toString()).apply();
    }

    void begin(int index) {
        current = choices.get(index);
        currentIndex = index;
        opened = stableAfter = sampledAt = SystemClock.elapsedRealtime();
        started = firstFrame = stalledAt = waiting = lastStall = played = measuredDuration = readyAt = 0;
        stalls = 0;
        sampledPercent = bufferPercent = -1;
        mediaPosition = bufferedMs = -1;
        lastBytes = rxBytes();
        speed = 0;
        counted = faultLocal = false;
    }

    void playing(boolean play) {
        if (play && started == 0) started = SystemClock.elapsedRealtime();
        if (!play) resetSampling();
    }

    void frame() {
        if (firstFrame == 0) firstFrame = SystemClock.elapsedRealtime();
    }

    void resetSampling() {
        stableAfter = sampledAt = SystemClock.elapsedRealtime();
        mediaPosition = bufferedMs = -1;
        sampledPercent = bufferPercent = -1;
        lastBytes = rxBytes();
    }

    void progress(int percent) {
        if (percent >= 0 && percent <= 100) bufferPercent = percent;
    }

    void buffer(boolean waitingNow) {
        long now = SystemClock.elapsedRealtime();
        if (waitingNow) {
            if (stalledAt == 0) {
                stalledAt = lastStall = now;
                stalls++;
                if (!connected()) faultLocal = true;
            }
        } else if (stalledAt > 0) {
            waiting += now - stalledAt;
            stalledAt = 0;
        }
        stableAfter = now;
    }

    private boolean connected() {
        try {
            ConnectivityManager manager = (ConnectivityManager)context.getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkCapabilities capabilities = manager.getNetworkCapabilities(manager.getActiveNetwork());
            return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (RuntimeException unavailable) { return false; }
    }

    private static long rxBytes() {
        try { return TrafficStats.getUidRxBytes(android.os.Process.myUid()); }
        catch (RuntimeException unavailable) { return -1; }
    }

    private void write(boolean success, boolean failed) {
        if (current == null || current.key.isEmpty() || faultLocal || !connected()) return;
        long now = System.currentTimeMillis();
        JSONObject old = history.get(current.key);
        long age = Math.max(0, now - old.optLong("updated"));
        double weight = Math.pow(.5, age / (5d * 86_400_000d));
        double smooth = old.has("updated") ? .72 * weight : 0;
        long latency = firstFrame == 0 ? 0 : Math.max(0, firstFrame - (started == 0 ? opened : started));
        long prepare = readyAt > 0 ? Math.max(0, readyAt - opened) : 0;
        JSONObject data = object("updated",now, "height",current.variant.height,
                "success",Math.min(20, old.optDouble("success",0) * weight + (success ? 1 : 0)),
                "failures",Math.min(20, old.optDouble("failures",0) * weight + (failed ? 1 : 0)),
                "stalls",old.optDouble("stalls",0) * smooth + stalls * (1-smooth),
                "wait", old.optDouble("wait",0) * smooth + waiting * (1-smooth),
                "startMs",old.optDouble("startMs",0) * smooth + (latency + prepare) * (1-smooth));
        history.put(current.key,data);
        prefs.edit().putString(current.key, data.toString()).apply();
    }

    void finish(boolean failure) {
        if (current == null) return;
        if (stalledAt > 0) buffer(false);
        boolean enough = played >= 12_000 || measuredDuration > 0 && played >= .75 * measuredDuration;
        if (failure || enough || stalls > 0) write(enough && !counted, failure);
        current = null;
    }

    private long readyAt;
    int ready(long duration) {
        readyAt = SystemClock.elapsedRealtime();
        measuredDuration = duration;
        if (lastAutoFrom != -1 && (duration <= 0 || Math.abs(previousDuration - duration) > 1200)) {
            return undo();
        }
        return -1;
    }

    int undo() {
        if (lastAutoFrom < 0) return -1;
        blocked.add(currentIndex);
        int restore = lastAutoFrom;
        lastAutoFrom = -1;
        backoff = SystemClock.elapsedRealtime() + 60_000;
        current = null;
        return restore;
    }

    /** Return a different height within this exact episode, source, audio and edition, or -1. */
    int evaluate(long position, long duration, boolean playing, boolean stalled) {
        if (current == null || duration <= 0 || !playing && !stalled) return -1;
        long now = SystemClock.elapsedRealtime();
        long elapsed = now - sampledAt;
        if (elapsed < 950) return -1;
        long progress = position - mediaPosition;
        if (mediaPosition >= 0 && playing && progress > 0 && progress < elapsed * 1.6 && elapsed < 3000) {
            played += Math.min(elapsed, progress);
        }
        sampledAt = now;
        mediaPosition = position;
        if (played >= 20_000 && !counted) { write(true,false); counted = true; }
        if (firstFrame > 0 && played >= 5000) lastAutoFrom = -1;
        if (manual || current.adaptive || current.variant.height == 0 || duration - position < 12_000) return -1;
        long received = rxBytes();
        double measured = received >= 0 && lastBytes >= 0 && received > lastBytes
                ? (received - lastBytes) * .008 / elapsed : 0;
        lastBytes = received;
        if (bufferPercent >= 0 && sampledPercent >= 0 && bufferPercent > sampledPercent && bufferPercent < 100) {
            double ratio = (bufferPercent - sampledPercent) * duration / (100d * elapsed);
            if (measured == 0 && ratio < 12) measured = current.mbps(duration) * ratio;
        }
        sampledPercent = bufferPercent;
        if (measured > .02) speed = speed == 0 ? measured : .72 * speed + .28 * measured;
        bufferedMs = bufferPercent < 0 ? -1 : Math.max(0, duration * bufferPercent / 100 - position);
        if (now < backoff || !connected()) return -1;
        int low = -1, high = -1;
        for (int i = 0; i < choices.size(); i++) {
            Choice option = choices.get(i);
            if (option.source != current.source || !current.sameVersion(option) || blocked.contains(i)
                    || cooldown.getOrDefault(i, 0L) > now || option.adaptive || option.variant.height == 0) continue;
            if (option.variant.height < current.variant.height
                    && (low < 0 || option.variant.height > choices.get(low).variant.height)) low = i;
            if (option.variant.height > current.variant.height
                    && (high < 0 || option.variant.height < choices.get(high).variant.height)) high = i;
        }
        int direction = direction(bufferedMs, speed, current.mbps(duration),
                high < 0 ? Double.POSITIVE_INFINITY : choices.get(high).mbps(duration),
                (now - lastStall < 18_000 ? stalls : 0), stalledAt > 0 ? now - stalledAt : 0,
                now - stableAfter, now - opened, duration - position);
        int next = direction < 0 ? low : direction > 0 ? high : -1;
        if (next < 0) return -1;
        if (direction < 0) cooldown.put(currentIndex, now + 55_000);
        previousDuration = duration;
        lastAutoFrom = currentIndex;
        backoff = now + (direction < 0 ? 12_000 : 25_000);
        return next;
    }

    static int direction(long bufferedMs, double mbps, double currentMbps, double higherMbps, int stalls,
                         long waitingMs, long stableMs, long activeMs, long remainingMs) {
        if (remainingMs < 12_000 || activeMs < 4500) return 0;
        boolean thin = bufferedMs >= 0 && bufferedMs < 4500;
        if (waitingMs >= 1350 || stalls >= 2 || thin && mbps > 0 && mbps < currentMbps * .88) return -1;
        if (activeMs >= 40_000 && stableMs >= 36_000 && remainingMs > 30_000 && stalls == 0
                && bufferedMs >= 18_000 && mbps > higherMbps * 1.65) return 1;
        return 0;
    }
}
