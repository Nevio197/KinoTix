package de.kinotix.firetv;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

import static de.kinotix.firetv.TvJson.*;

/** Verified public metadata enriches existing local titles, never creates playable entries. */
final class TvFilms {
    private static final Map<String, JSONObject> BY_IMDB = new HashMap<>();
    private static final Map<String, JSONObject> BY_NAME = new HashMap<>();
    private static final Set<String> AMBIGUOUS = new HashSet<>();
    private TvFilms() {}

    static String asset(Context context, String file, int limit) throws IOException {
        try (InputStream in = context.getAssets().open(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0;) {
                if (out.size() + n > limit) throw new IOException("Die Metadaten sind zu groß.");
                out.write(buffer, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static synchronized void load(Context context) {
        if (!BY_IMDB.isEmpty()) return;
        try {
            JSONArray data = new JSONArray(asset(context, "film-data.json", 2_000_000));
            for (int i = 0; i < data.length(); i++) {
                JSONObject row = data.optJSONObject(i);
                String imdb = TvMeta.imdb(string(row, "imdb"));
                if (imdb.isEmpty() || number(row, "year", 1888, 2100) == 0) continue;
                BY_IMDB.put(imdb, row);
                index(row, string(row, "title"));
                JSONArray names = list(row, "names");
                for (int k = 0; k < names.length(); k++) index(row, names.optString(k));
            }
        } catch (IOException | JSONException ignored) {
            // Missing assets disable enrichment. The user's own library stays accessible.
        }
    }

    private static void index(JSONObject row, String name) {
        if (name.isEmpty()) return;
        String key = TvMeta.normalize(name) + "|" + row.optInt("year");
        JSONObject previous = BY_NAME.put(key, row);
        if (previous != null && !string(previous, "imdb").equals(string(row, "imdb"))) AMBIGUOUS.add(key);
    }

    static TvMeta enrich(String title, TvMeta meta) {
        if (!meta.named) return meta;
        String key = TvMeta.normalize(TvMeta.baseTitle(title, meta.year)) + "|" + meta.year;
        JSONObject facts = meta.imdb.isEmpty() ? (AMBIGUOUS.contains(key) ? null : BY_NAME.get(key))
                : BY_IMDB.get(meta.imdb);
        if (facts == null || meta.year > 0 && meta.year != facts.optInt("year")) return meta;
        return meta.merge(title, TvMeta.parse(title, facts, true));
    }

    static Iterable<JSONObject> all() { return java.util.Collections.unmodifiableCollection(BY_IMDB.values()); }

    static JSONObject facts(TvMeta meta) {
        JSONObject entry = BY_IMDB.get(meta.imdb);
        return entry == null || entry.optInt("year") != meta.year ? null : entry;
    }

    static String trailer(TvLibrary.Title title) {
        if (!title.meta.named || title.isSeries) return null;
        JSONObject film = facts(title.meta);
        JSONObject clip = film == null ? null : film.optJSONObject("trailer");
        String url = string(clip, "url");
        if (url.isEmpty() || string(clip, "source").isEmpty()) return null;
        try {
            URI parsed = URI.create(url);
            if (!"https".equals(parsed.getScheme()) || parsed.getHost() == null || parsed.getUserInfo() != null) return null;
            for (TvLibrary.Episode episode : title.episodes) {
                for (TvLibrary.Source source : episode.sources) for (TvLibrary.Variant variant : source.variants) {
                    URI movie = URI.create(variant.url);
                    if (parsed.getHost().equalsIgnoreCase(movie.getHost()) && parsed.getPath().equals(movie.getPath())) return null;
                }
            }
            return url;
        } catch (IllegalArgumentException badUrl) { return null; }
    }
}
