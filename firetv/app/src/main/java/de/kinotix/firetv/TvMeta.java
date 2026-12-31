package de.kinotix.firetv;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static de.kinotix.firetv.TvJson.*;

/** Public title facts only. Never derive a room ID from a media link or local path. */
final class TvMeta {
    private static final Pattern YEAR = Pattern.compile("(?:\\s*\\((\\d{4})\\)|\\s*\\[(\\d{4})\\]|\\s+(\\d{4}))$");
    private static final Pattern IMDB = Pattern.compile("tt[0-9]{7,12}");
    private static final Pattern IMDb_LINK = Pattern.compile("(?i)^https?://(?:www\\.|m\\.)?imdb\\.com/title/(tt[0-9]{7,12})(?:/|$|[?#])");
    private static final Pattern ISO_DURATION = Pattern.compile("(?i)^PT(?:(\\d{1,2})H)?(?:(\\d{1,4})M)?(?:(\\d{1,2})S)?$");
    private static final Pattern PRIVATE = Pattern.compile("(?i)(://|[/\\\\]|[?&]([a-z_]+)=|\\b(?:www|token|authorization)[.:=])");
    private static final Pattern NORMAL = Pattern.compile("[^a-z0-9]");
    private static final Pattern EDITION = Pattern.compile("[\\p{L}0-9 '’.-]{1,60}");
    private static final Pattern CAPTION_NOTE = Pattern.compile("(?iu)\\s*\\([^()]*\\b(?:untertitel|subtitles?|subs?|ut)\\b[^()]*\\)");
    static final String CONFLICT_MESSAGE = "Die Filmangaben widersprechen sich. Prüfe Titel, Erscheinungsjahr und IMDb-Kennung.";
    final String imdb, alias, edition, collection;
    final int year, minutes, part;
    final List<String> genres, languages;
    final boolean named, conflicted;
    private final boolean audioDeclared;

    private TvMeta(String title, boolean named, String imdb, int year, int minutes, List<String> genres,
                   List<String> languages, boolean audioDeclared, String edition, String collection,
                   int part, boolean conflicted) {
        this.imdb = imdb;
        this.year = year;
        this.minutes = minutes;
        this.genres = genres;
        this.languages = languages;
        this.audioDeclared = audioDeclared;
        this.edition = edition;
        this.collection = collection;
        this.part = part;
        String normalized = normalize(baseTitle(title, year));
        this.conflicted = conflicted;
        this.named = !conflicted && named && !normalized.isEmpty() && !PRIVATE.matcher(title).find();
        alias = this.named ? "n" + TvLibrary.digest(normalized + "|" + year) : "";
    }

    // Keep playback and the local library key intact. Do not retain potentially
    // misattributed facts from an earlier release or emit an unverified alias.
    static TvMeta conflict(String title, int year) {
        return new TvMeta(title,false,"",year,0,Collections.emptyList(),Collections.emptyList(),false,"","",0,true);
    }

    boolean contradicts(TvMeta other) {
        return conflicted || other.conflicted || !imdb.isEmpty() && !other.imdb.isEmpty() && !imdb.equals(other.imdb)
                || year > 0 && other.year > 0 && year != other.year;
    }

    static int suffixYear(String title, boolean allowBare) {
        Matcher suffix = YEAR.matcher(title.trim());
        if (!suffix.find() || !allowBare && suffix.group(3) != null) return 0;
        for (int i = 1; i <= 3; i++) if (suffix.group(i) != null) {
            int year = Integer.parseInt(suffix.group(i));
            return year >= 1888 && year <= 2100 ? year : 0;
        }
        return 0;
    }

    static String normalize(String name) {
        return NORMAL.matcher(Normalizer.normalize(name.toLowerCase(Locale.ROOT).replace("ß", "ss"),
                Normalizer.Form.NFD)).replaceAll("");
    }

    static String baseTitle(String name, int actualYear) {
        String title = name.trim();
        Matcher date = YEAR.matcher(title);
        if (actualYear > 0 && date.find() && date.group().contains(Integer.toString(actualYear))) {
            return title.substring(0, date.start()).trim();
        }
        return title;
    }

    static String editionHash(String value) {
        String normalized = normalize(value);
        return normalized.isEmpty() || !EDITION.matcher(value).matches() ? null : TvLibrary.digest(normalized);
    }

    String id() { return imdb.isEmpty() ? alias : imdb; }
    String unique(String fallback) { return id().isEmpty() ? fallback : id(); }

    JSONObject media(int season, int episode) {
        if (!named || (season == 0) != (episode == 0) || season < 0 || episode < 0) {
            throw new IllegalArgumentException("Für diesen Titel fehlt eine eindeutige Film- oder Folgenkennung.");
        }
        return object("id", id(), "alias", alias, "season", season, "episode", episode);
    }

    boolean matches(JSONObject requested, boolean series) {
        if (!named || requested == null || series != (requested.optInt("season", 0) > 0)) return false;
        String wanted = string(requested, "id"), other = string(requested, "alias");
        if (!imdb.isEmpty() && IMDB.matcher(wanted).matches()) return imdb.equals(wanted);
        return alias.equals(wanted) || alias.equals(other);
    }

    static String imdb(String text) {
        if (text == null) return "";
        text = text.trim();
        if (IMDB.matcher(text).matches()) return text;
        Matcher link = IMDb_LINK.matcher(text);
        return link.find() ? link.group(1).toLowerCase(Locale.ROOT) : "";
    }

    private static List<String> tags(Object input, boolean audio) {
        JSONArray rows = input instanceof JSONArray ? (JSONArray)input : new JSONArray();
        if (input instanceof String) {
            String text = (String)input;
            if (audio) text = CAPTION_NOTE.matcher(text).replaceAll("");
            for (String value : text.split("[,;/|]", 16)) rows.put(value);
        }
        Set<String> result = new LinkedHashSet<>();
        for (int i = 0; i < Math.min(20, rows.length()) && result.size() < 12; i++) {
            if (!(rows.opt(i) instanceof String)) continue;
            String value = rows.optString(i).trim();
            if (audio) {
                value = language(value);
                if (!value.isEmpty()) result.add(value);
            } else if (value.matches("[\\p{L}0-9 &’'.-]{1,36}")) result.add(value);
        }
        return Collections.unmodifiableList(new ArrayList<>(result));
    }

    static String language(String raw) {
        if (raw == null) return "";
        String value = CAPTION_NOTE.matcher(raw).replaceAll("").trim().toLowerCase(Locale.ROOT).replace('_', '-');
        if (value.equals("deutsch") || value.equals("german") || value.equals("deu") || value.equals("ger")) return "de";
        if (value.equals("englisch") || value.equals("english") || value.equals("eng")) return "en";
        if (value.equals("französisch") || value.equals("french") || value.equals("fra")) return "fr";
        if (value.equals("spanisch") || value.equals("spanish") || value.equals("spa")) return "es";
        if (value.equals("italienisch") || value.equals("italian") || value.equals("ita")) return "it";
        return value.matches("[a-z]{2}(?:-[a-z]{2})?") ? value.substring(0, 2) : "";
    }

    private static int runtime(JSONObject row) {
        int minutes = number(row, "runtimeMinutes", 1, 1440);
        if (minutes == 0) minutes = number(row, "minutes", 1, 1440);
        if (minutes == 0) minutes = number(row, "runtime", 1, 1440);
        Matcher duration = ISO_DURATION.matcher(string(row, "duration"));
        if (minutes == 0 && duration.matches()) {
            if (duration.group(1) != null) minutes += Integer.parseInt(duration.group(1)) * 60;
            if (duration.group(2) != null) minutes += Integer.parseInt(duration.group(2));
            if (duration.group(3) != null && Integer.parseInt(duration.group(3)) > 0) minutes++;
        }
        return minutes >= 1 && minutes <= 1440 ? minutes : 0;
    }

    static TvMeta parse(String title, JSONObject row, boolean named) {
        if (row == null) row = new JSONObject();
        int year = number(row, "year", 1888, 2100);
        if (year == 0) {
            String date = string(row, "datePublished");
            if (date.matches("\\d{4}(?:-\\d{2}-\\d{2})?")) year = Integer.parseInt(date.substring(0, 4));
            // A naked trailing number can be part of a title, e.g. Blade Runner 2049.
            else year = suffixYear(title,false);
            if (year < 1888 || year > 2100) year = 0;
        }
        if (row.optBoolean("identityConflict",false)) return conflict(title,year);
        String id = "";
        for (String field : new String[]{"imdb","imdbId","sameAs"}) {
            JSONArray entries = row.optJSONArray(field);
            int count = entries == null ? 1 : entries.length();
            for (int i = 0; i < count; i++) {
                Object value = entries == null ? row.opt(field) : entries.opt(i);
                if (!(value instanceof String)) continue;
                String found = imdb((String)value);
                if (found.isEmpty()) continue;
                if (!id.isEmpty() && !id.equals(found)) return conflict(title,year);
                id = found;
            }
        }
        String cut = string(row, "edition");
        if (!EDITION.matcher(cut).matches()) cut = "";
        String collection = string(row, "collectionId");
        if (collection.isEmpty() && row.has("collection")) {
            String name = string(row, "collection");
            if (name.matches("[\\p{L}0-9 :&’'_.–-]{1,72}")) collection = normalize(name);
        }
        if (!collection.matches("[A-Za-z0-9_-]{1,72}")) collection = "";
        List<String> genres = tags(row.has("genres") ? row.opt("genres") : row.opt("genre"), false);
        Object audio = row.has("audioLanguages") ? row.opt("audioLanguages")
                : row.has("languages") ? row.opt("languages") : row.opt("language");
        boolean audioDeclared = audio instanceof JSONArray && ((JSONArray)audio).length() > 0
                || audio instanceof String && !((String)audio).trim().isEmpty();
        return new TvMeta(title, named, id, year, runtime(row), genres, tags(audio,true), audioDeclared, cut,
                collection, number(row, "part", 1, 999), false);
    }

    static TvMeta listing(String title, Element card) {
        return parse(title, object("imdb", card.attr("data-imdb"), "genres", card.attr("data-genres"),
                "year", card.attr("data-year"), "runtimeMinutes", card.attr("data-runtime-minutes"),
                "audioLanguages", card.attr("data-audio-languages")), true);
    }

    static TvMeta details(String title, Document doc, String selector, TvMeta previous) {
        String imdb = "";
        if (!selector.isEmpty()) {
            for (Element label : doc.select(selector)) for (String value : new String[]{label.attr("href"), label.attr("content"),
                    label.attr("data-imdb"), label.text()}) {
                String found = imdb(value);
                if (found.isEmpty()) continue;
                if (!imdb.isEmpty() && !imdb.equals(found)) return conflict(title,previous.year);
                imdb = found;
            }
        }
        String normalized = normalize(baseTitle(title, previous.year));
        for (Element script : doc.select("script[type=application/ld+json]")) {
            if (script.data().length() > 200_000) continue;
            JSONObject data = read(script.data());
            String type = string(data, "@type");
            if (!(type.equals("Movie") || type.equals("TVSeries"))) continue;
            // A page or work language is not evidence of a playable audio track.
            // Only explicit audioLanguages can override the list's audio label.
            data.remove("language");
            data.remove("languages");
            TvMeta facts = parse(title, data, true);
            if (!normalize(baseTitle(string(data, "name"), facts.year)).equals(normalized)) continue;
            if (!facts.imdb.isEmpty() && !imdb.isEmpty() && !imdb.equals(facts.imdb)) return conflict(title,facts.year);
            previous = facts.merge(title, previous);
        }
        return parse(title, object("imdb", imdb), true).merge(title, previous);
    }

    TvMeta merge(String title, TvMeta old) {
        if (old == null || conflicted) return this;
        if (contradicts(old)) return conflict(title,year > 0 ? year : old.year);
        return new TvMeta(title, named, imdb.isEmpty() ? old.imdb : imdb, year > 0 ? year : old.year,
                minutes > 0 ? minutes : old.minutes, genres.isEmpty() ? old.genres : genres,
                // An explicit but unrecognised detail label (e.g. "kein Deutsch")
                // cannot inherit an older positive audio claim from the card.
                audioDeclared ? languages : old.languages, audioDeclared || old.audioDeclared,
                edition.isEmpty() ? old.edition : edition,
                collection.isEmpty() ? old.collection : collection, part == 0 ? old.part : part, false);
    }

    JSONObject store() {
        return object("named", named, "identityConflict", conflicted, "imdb", imdb, "year", year, "minutes", minutes,
                "genres", new JSONArray(genres), "audioLanguages", new JSONArray(languages),
                "edition", edition, "collectionId", collection, "part", part);
    }
}
