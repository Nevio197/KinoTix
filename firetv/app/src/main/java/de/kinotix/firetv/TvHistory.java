package de.kinotix.firetv;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static de.kinotix.firetv.TvJson.*;

/** Append-only, idempotent intervals. Resume bookmarks and previews never feed these measurements. */
final class TvHistory {
    static final String ENABLED = "stats.enabled";
    private static final ExecutorService writes = Executors.newSingleThreadExecutor();
    private static Store instance;
    private static volatile boolean storageIssue;
    private TvHistory() {}

    static synchronized Store store(Context context) {
        if (instance == null) instance = new Store(context.getApplicationContext());
        return instance;
    }

    static boolean enabled(SharedPreferences profile) { return profile.getBoolean(ENABLED,true); }
    static boolean storageIssue() { return storageIssue; }

    interface Save { void interval(long wallTime, long elapsed); }

    /** Wall time is used only to date an interval. Duration comes from monotonic time while media is advancing. */
    static final class Meter {
        private final Save save;
        private long start, elapsed, previous = -1, media;
        Meter(Save save) { this.save = save; }

        void sample(long now, long wall, long position, boolean playing) {
            if (!playing || position < 0) { stop(); return; }
            if (previous >= 0) {
                long delta = now - previous, advance = position - media;
                if (delta > 0 && delta <= 2200 && advance > 0 && advance <= delta * 1.6 + 320) {
                    if (elapsed == 0) start = wall - delta;
                    elapsed += delta;
                    if (elapsed >= 25_000) flush();
                } else if (delta > 150 || advance < 0) flush();
            }
            previous = now;
            media = position;
        }

        void stop() { flush(); previous = -1; }
        private void flush() {
            if (elapsed >= 1000) save.interval(start,elapsed);
            elapsed = 0;
        }
    }

    static final class Session {
        final Meter meter;
        Session(TvLibrary library, TvLibrary.Title title, TvLibrary.Episode episode) {
            SharedPreferences prefs = library.options();
            String namespace = library.featureNamespace();
            Store db = store(library.context());
            int season = title.isSeries ? episode.season : 0, number = title.isSeries ? episode.episode : 0;
            boolean portable = library.canShare() && title.meta.named && season <= 999 && number <= 9999;
            // A bare link has no cross-device identity. Give it a local, random, non-exported identifier.
            String identity = title.meta.id();
            if (!title.meta.named) {
                String key = "stats.local." + TvLibrary.digest(title.id);
                identity = prefs.getString(key,"");
                if (identity.isEmpty() && enabled(prefs)) {
                    identity = "n" + TvLibrary.digest(UUID.randomUUID().toString());
                    prefs.edit().putString(key,identity).apply();
                }
            }
            final String media = identity;
            JSONArray genres = new JSONArray();
            for (String genre : title.meta.genres) {
                if (genres.length() >= 6) break;
                if (genre.matches("[A-Za-zÄÖÜäöüß0-9 &+–-]{1,40}")) genres.put(genre);
            }
            meter = new Meter((time,duration) -> {
                if (!enabled(prefs) || media.isEmpty()) return;
                JSONObject event = object("id",UUID.randomUUID().toString(),"start",time,"seconds",duration/1000d,
                        "media",media,"season",season,"episode",number,"genres",genres);
                writes.execute(() -> {
                    try { db.insert(namespace,event,portable); storageIssue = false; }
                    catch (RuntimeException full) { storageIssue = true; }
                });
            });
        }

        void tick(long position, boolean running) {
            meter.sample(SystemClock.elapsedRealtime(),System.currentTimeMillis(),position,running);
        }
        void stop() { meter.stop(); }
    }

    /** Transactions never block the playback thread, even when syncing many offline intervals. */
    static final class Store extends SQLiteOpenHelper {
        Store(Context app) { super(app,"kinotix-intervals.db",null,1); }
        @Override public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE watched (owner TEXT NOT NULL, id TEXT NOT NULL, start INTEGER NOT NULL, " +
                    "payload TEXT NOT NULL, pending INTEGER NOT NULL, PRIMARY KEY(owner,id))");
            db.execSQL("CREATE INDEX watched_time ON watched(owner,start)");
            db.execSQL("CREATE INDEX watched_sync ON watched(owner,pending,start)");
        }
        @Override public void onUpgrade(SQLiteDatabase db, int from, int to) { throw new IllegalStateException(); }

        private void drain() throws IOException {
            try { writes.submit(() -> {}).get(6, TimeUnit.SECONDS); }
            catch (InterruptedException stop) { Thread.currentThread().interrupt(); throw new IOException(); }
            catch (Exception unavailable) { throw new IOException(); }
        }

        void insert(String owner, JSONObject event, boolean pending) {
            ContentValues values = new ContentValues();
            values.put("owner",owner);
            values.put("id",string(event,"id"));
            values.put("start",event.optLong("start"));
            values.put("payload",event.toString());
            values.put("pending",pending ? 1 : 0);
            getWritableDatabase().insertWithOnConflict("watched",null,values,SQLiteDatabase.CONFLICT_IGNORE);
        }

        JSONArray pending(String owner) throws IOException {
            drain();
            JSONArray rows = new JSONArray();
            try (Cursor found = getReadableDatabase().query("watched",new String[]{"payload"},
                    "owner=? AND pending=1",new String[]{owner},null,null,"start","100")) {
                while (found.moveToNext()) rows.put(read(found.getString(0)));
            }
            return rows;
        }

        void merge(String owner, JSONArray sent, JSONArray incoming) throws IOException {
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                for (int i = 0; i < incoming.length(); i++) {
                    JSONObject e = incoming.optJSONObject(i);
                    if (e == null || !string(e,"id").matches("[a-fA-F0-9-]{36}")
                            || !string(e,"media").matches("(?:tt[0-9]{7,12}|n[a-f0-9]{64})")
                            || e.optLong("start") < 1 || e.optDouble("seconds",0) < 1
                            || e.optDouble("seconds") > 300) throw new IOException();
                    insert(owner,e,false);
                }
                ContentValues done = new ContentValues();
                done.put("pending",0);
                for (int i = 0; i < sent.length(); i++)
                    db.update("watched",done,"owner=? AND id=?",new String[]{owner,string(sent.optJSONObject(i),"id")});
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
        }

        Summary year(String owner, int year) throws IOException {
            drain();
            Summary summary = new Summary(year);
            SQLiteDatabase database = getReadableDatabase();
            try (Cursor oldest = database.rawQuery("SELECT min(start) FROM watched WHERE owner=?",new String[]{owner})) {
                if (oldest.moveToFirst() && !oldest.isNull(0)) summary.oldest = oldest.getLong(0);
            }
            try (Cursor found = database.query("watched",new String[]{"payload"},"owner=? AND start>=? AND start<?",
                    new String[]{owner,Long.toString(summary.from-300_000),Long.toString(summary.to)},null,null,"start,id")) {
                while (found.moveToNext()) summary.add(read(found.getString(0)));
            }
            return summary;
        }
    }

    static final class Summary {
        final int year;
        final long from, to;
        long oldest, start, end, watchedMs;
        int marathon;
        final Set<String> movies = new HashSet<>(), episodes = new HashSet<>();
        final Map<String,Long> genres = new LinkedHashMap<>(), days = new LinkedHashMap<>();
        private final Calendar clock = Calendar.getInstance();
        private String prior = "";
        private int previousSeason, previousEpisode, run;

        Summary(int year) {
            this.year = year;
            clock.clear();
            clock.set(year,Calendar.JANUARY,1);
            from = clock.getTimeInMillis();
            clock.add(Calendar.YEAR,1);
            to = clock.getTimeInMillis();
        }

        private static void increment(Map<String,Long> counts, String key, long amount) {
            Long before = counts.get(key);
            counts.put(key,(before == null ? 0 : before)+amount);
        }

        static List<String> leaders(Map<String,Long> counts) {
            List<String> keys = new ArrayList<>(counts.keySet());
            keys.sort((a,b) -> Long.compare(counts.get(b),counts.get(a)));
            return keys.subList(0,Math.min(keys.size(),3));
        }

        // Process in chronological order. A duplicate or concurrent interval only contributes uncovered time.
        void add(JSONObject event) {
            long raw = event.optLong("start"), length = Math.round(event.optDouble("seconds",0)*1000);
            long begin = Math.max(Math.max(raw,from),end), until = Math.min(to,raw+length);
            String media = string(event,"media");
            if (media.isEmpty() || length <= 0 || length > 300_000 || until <= begin) return;
            if (start == 0) start = begin;
            watchedMs += until-begin;
            JSONArray tags = list(event,"genres");
            Set<String> unique = new HashSet<>();
            for (int i = 0; i < tags.length(); i++) {
                String genre = tags.optString(i);
                if (!genre.isEmpty() && unique.add(genre.toLowerCase(Locale.ROOT))) increment(genres,genre,until-begin);
            }
            for (long position = begin; position < until;) {
                clock.setTimeInMillis(position);
                String day = String.format(Locale.GERMANY,"%02d.%02d.",clock.get(Calendar.DAY_OF_MONTH),clock.get(Calendar.MONTH)+1);
                clock.add(Calendar.DAY_OF_MONTH,1);
                clock.set(Calendar.HOUR_OF_DAY,0);
                clock.set(Calendar.MINUTE,0);
                clock.set(Calendar.SECOND,0);
                clock.set(Calendar.MILLISECOND,0);
                long limit = Math.min(until,clock.getTimeInMillis());
                if (limit <= position) limit = until;
                increment(days,day,limit-position);
                position = limit;
            }
            int season = event.optInt("season"), episode = event.optInt("episode");
            if (season > 0 && episode > 0) {
                episodes.add(media + ":" + season + ":" + episode);
                if (!media.equals(prior) || begin-end > 1_800_000) run = 1;
                else if (season != previousSeason || episode != previousEpisode) {
                    boolean next = season == previousSeason ? episode == previousEpisode+1
                            : season == previousSeason+1 && episode == 1;
                    run = next ? run+1 : 1;
                }
                marathon = Math.max(marathon,run);
            } else { movies.add(media); run = 0; }
            prior = media;
            previousSeason = season;
            previousEpisode = episode;
            end = until;
        }
    }
}
