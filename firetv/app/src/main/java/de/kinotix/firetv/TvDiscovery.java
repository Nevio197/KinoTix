package de.kinotix.firetv;

import android.content.Context;
import android.text.TextUtils;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static de.kinotix.firetv.TvJson.*;
import de.kinotix.firetv.TvLibrary.Title;

/** Local inference for search, profile recommendations and title details. No network or telemetry. */
final class TvDiscovery {
    static final class Hit {
        final Title title;
        final String reason;
        final double score;
        Hit(Title title, String reason, double score) {
            this.title = title;
            this.reason = reason;
            this.score = score;
        }
    }

    static final class Related {
        final List<Title> parts = new ArrayList<>();
        final List<Title> suggestions = new ArrayList<>();
    }

    private static final int DIMENSIONS = 64;
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern SEPARATOR = Pattern.compile("[^a-z0-9]+");
    private static final Pattern REFERENCE = Pattern.compile(" (?:wie|ahnlich(?: zu| wie)?|vergleichbar mit|erinnert an|statt) (.{2,})");
    private static final Pattern DURATION = Pattern.compile("\\b(?:(nicht langer als|nicht mehr als|nicht weniger als|nicht unter|nicht uber"
            + "|mindestens|hochstens|maximal|ab|bis|langer als|mehr als|uber|unter|kurzer als|weniger als) )?"
            + "(?:(\\d{1,3}(?:[. ]\\d{1,2})?)\\s*(?:stunden?|std|h)(?:\\s*(?:und )?(\\d{1,3})\\s*(?:minuten?|min|m))?"
            + "|(\\d{1,4})\\s*(?:minuten?|min|m))\\b");
    private static final Pattern YEAR = Pattern.compile("\\b(ab|seit|nach|vor|bis|aus) (1[89]\\d\\d|20\\d\\d|2100)\\b");
    private static final Pattern SIMPLE = Pattern.compile("\\b(einfach|geradlinig|leicht|humorvoll|komodie|unkompliziert|unbeschwert)\\w*");
    private static final Pattern DIFFICULT = Pattern.compile("\\b(komplex|kompliziert|verwirrend|verschachtelt)\\w*");
    private static final Pattern EASIER = Pattern.compile("weniger (?:kompliziert|komplex|verwirrend)|nicht (?:so )?(?:kompliziert|komplex)|einfacher|unkompliziert|leicht verstandlich");
    private static final Pattern NO_HORROR = Pattern.compile("ohne (?:horror|grusel)|kein(?:en)? horror|nicht gruselig");
    private static final Pattern IGNORED = Pattern.compile("\\b(?:mit|und|aber|auf|tonspur(?:en)?|ton|audio|film|filme|serie|serien|sowas|ahnlich)\\b");
    private static final String[][] LANGUAGES = {
        {"de","Deutsch","deutsch(?:e[nrms]?)?|german|deu|ger"},
        {"en","Englisch","englisch(?:e[nrms]?)?|english|eng"},
        {"fr","Französisch","franzosisch(?:e[nrms]?)?|french|fra"},
        {"es","Spanisch","spanisch(?:e[nrms]?)?|spanish|spa"},
        {"it","Italienisch","italienisch(?:e[nrms]?)?|italian|ita"}
    };
    private static final Pattern AUDIO, CAPTIONS;
    static {
        List<String> alternatives = new ArrayList<>();
        for (String[] row : LANGUAGES) alternatives.add("(" + row[2] + ")");
        String language = "(?:" + TextUtils.join("|",alternatives) + ")";
        String caption = "(?:untertiteln?|subtitles?|subs?|ut)";
        CAPTIONS = Pattern.compile("\\b(?:" + language + " " + caption + "|" + caption + " (?:auf )?" + language + ")\\b");
        AUDIO = Pattern.compile("\\b(?:(kein(?:e[nrms]?)?|ohne|nicht(?: auf)?) )?" + language + "\\b");
    }

    private final Map<String, byte[]> tokens = new HashMap<>();
    private final Map<Title, float[]> cached = Collections.synchronizedMap(new java.util.WeakHashMap<>());
    private volatile boolean loaded;

    synchronized void load(Context context) {
        if (loaded) return;
        try {
            JSONObject model = read(TvFilms.asset(context, "film-model.json", 2_000_000));
            JSONObject rows = model.optJSONObject("vectors");
            if (model.optInt("version") != 1 || model.optInt("dimensions") != DIMENSIONS || rows == null) return;
            for (java.util.Iterator<String> it = rows.keys(); it.hasNext();) {
                String key = it.next();
                JSONArray vector = rows.optJSONArray(key);
                if (vector == null || vector.length() != DIMENSIONS || !key.matches("[a-z0-9]+")) continue;
                byte[] quantized = new byte[DIMENSIONS];
                for (int i = 0; i < DIMENSIONS; i++) {
                    int value = vector.optInt(i, -129);
                    if (value < -128 || value > 127) throw new IOException();
                    quantized[i] = (byte)value;
                }
                tokens.put(key, quantized);
            }
        } catch (IOException | RuntimeException failure) {
            tokens.clear();
        } finally { loaded = true; }
    }

    boolean available() { return loaded && !tokens.isEmpty(); }

    static String words(String raw) {
        String folded = Normalizer.normalize(raw.toLowerCase(Locale.ROOT).replace("ß","ss"), Normalizer.Form.NFD);
        return SEPARATOR.matcher(MARKS.matcher(folded).replaceAll("")).replaceAll(" ").trim();
    }

    float[] vector(String text) {
        if (!available()) return null;
        float[] sum = new float[DIMENSIONS];
        for (String key : new HashSet<>(Arrays.asList(words(text).split(" ")))) {
            byte[] term = tokens.get(key);
            if (term == null) continue;
            for (int i = 0; i < DIMENSIONS; i++) sum[i] += term[i];
        }
        double length = Math.sqrt(cosine(sum, sum));
        if (length <= 0) return null;
        for (int i = 0; i < DIMENSIONS; i++) sum[i] /= length;
        return sum;
    }

    private float[] embedding(Title title) {
        if (!available()) return null;
        float[] value = cached.get(title);
        if (value != null) return value.length == 0 ? null : value;
        value = vector(describe(title));
        cached.put(title, value == null ? new float[0] : value);
        return value;
    }

    static double cosine(float[] x, float[] y) {
        if (x == null || y == null) return 0;
        double dot = 0;
        for (int i = 0; i < x.length; i++) dot += x[i] * y[i];
        return dot;
    }

    private static String describe(Title title) {
        String summary = title.description == null ? "" : title.description;
        if (summary.length() > 2000) summary = summary.substring(0,2000);
        return descriptor(title.title, title.meta) + " " + summary;
    }

    private static String descriptor(String name, TvMeta meta) {
        return TextUtils.join(" ",meta.genres) + " " + string(TvFilms.facts(meta), "themes") + " "
                + TvMeta.baseTitle(name, meta.year);
    }

    private static List<String> shared(TvMeta a, TvMeta b) {
        List<String> shared = new ArrayList<>();
        for (String x : a.genres) for (String y : b.genres) {
            if (x.equalsIgnoreCase(y) || TvMeta.normalize(x).equals(TvMeta.normalize(y))) {
                shared.add(x);
                break;
            }
        }
        return shared;
    }

    static boolean same(Title a, Title b) {
        return a.id.equals(b.id) || a.isSeries == b.isSeries && same(a.title, a.meta, b);
    }

    private static boolean same(String title, TvMeta meta, Title b) {
        if (meta.conflicted || b.meta.conflicted) return false;
        if (!meta.imdb.isEmpty() && !b.meta.imdb.isEmpty()) return meta.imdb.equals(b.meta.imdb);
        if (meta.year != 0 && b.meta.year != 0 && meta.year != b.meta.year) return false;
        return TvMeta.normalize(TvMeta.baseTitle(title,meta.year)).equals(
                TvMeta.normalize(TvMeta.baseTitle(b.title,b.meta.year)));
    }

    private static double compare(TvMeta a, TvMeta b, double similarity, int common) {
        double era = a.year > 0 && b.year > 0 ? .09 / (1 + Math.abs(a.year - b.year) * .1) : 0;
        return common * .24 + similarity * .8 + era;
    }

    private static String key(Title t) { return (t.isSeries ? "s" : "m") + t.meta.unique(t.id); }

    private static List<Hit> ranked(List<Hit> hits, int cap) {
        hits.sort((a,b) -> Double.compare(b.score, a.score));
        Set<String> ids = new HashSet<>(), aliases = new HashSet<>();
        List<Hit> selected = new ArrayList<>();
        for (Hit hit : hits) {
            Title item = hit.title;
            if (!ids.add(key(item))) continue;
            String alias = item.meta.alias;
            if (!alias.isEmpty() && !aliases.add((item.isSeries ? "s" : "m") + alias)) continue;
            selected.add(hit);
            if (selected.size() >= cap) break;
        }
        return selected;
    }

    private static boolean inSeries(Title movie, Title candidate) {
        return !movie.meta.collection.isEmpty() && !movie.meta.imdb.isEmpty() && !candidate.meta.imdb.isEmpty()
                && movie.meta.collection.equals(candidate.meta.collection);
    }

    Related related(Title movie, List<Title> candidates) {
        Related result = new Related();
        if (movie.meta.conflicted) return result;
        float[] vector = embedding(movie);
        Set<String> ids = new HashSet<>();
        List<Hit> pool = new ArrayList<>();
        boolean allPartsKnown = true;
        for (Title item : candidates) {
            if (Thread.currentThread().isInterrupted()) break;
            if (item.isSeries || item.meta.conflicted || same(movie, item) || !ids.add(key(item))) continue;
            if (inSeries(movie, item)) {
                result.parts.add(item);
                if (item.meta.part <= 0) allPartsKnown = false;
            } else {
                double score = compare(movie.meta, item.meta, cosine(vector, embedding(item)),
                        shared(movie.meta, item.meta).size());
                pool.add(new Hit(item,"",score));
            }
        }
        Comparator<Title> byYear = Comparator.comparingInt(a -> a.meta.year == 0 ? 9999 : a.meta.year);
        if (allPartsKnown) result.parts.sort(Comparator.comparingInt((Title a) -> a.meta.part).thenComparing(byYear));
        else result.parts.sort(byYear);
        for (Hit hit : ranked(pool, 16)) {
            boolean duplicate = false;
            for (Title part : result.parts) if (same(part,hit.title)) { duplicate = true; break; }
            if (!duplicate) result.suggestions.add(hit.title);
        }
        return result;
    }

    /**
     * A sitemap slug only narrows the work list. It is never a part number, a film
     * identity or proof of availability. Resolve and check each actual detail first.
     */
    boolean findParts(TvLibrary library, Title movie) {
        JSONObject source = TvFilms.facts(movie.meta);
        String collection = string(source,"collection");
        if (collection.isEmpty()) return false;
        Set<String> missing = new HashSet<>();
        Map<String,String> expected = new HashMap<>();
        for (JSONObject fact : TvFilms.all()) {
            if (!collection.equals(string(fact,"collection"))) continue;
            String imdb = string(fact,"imdb");
            missing.add(imdb);
            List<String> names = new ArrayList<>();
            names.add(string(fact,"title"));
            JSONArray extra = list(fact,"names");
            for (int i = 0; i < extra.length(); i++) names.add(extra.optString(i));
            for (String name : names) {
                expected.put(TvMeta.normalize(name),imdb);
                expected.put(TvMeta.normalize(name) + fact.optInt("year"),imdb);
            }
        }
        List<Title> pool = library.titles();
        for (Title item : pool) if (!item.isSeries) missing.remove(item.meta.imdb);
        if (missing.isEmpty()) return false;
        boolean added = false;
        int checked = 0;
        Set<String> visited = new HashSet<>();
        for (int pass = 0; pass < 2; pass++) {
            if (pass == 1) {
                if (!library.hasCatalogIndexes() || missing.isEmpty() || Thread.currentThread().isInterrupted()) break;
                try { pool = library.searchCatalogIndexes(collection); }
                catch (IOException ignored) { break; }
            }
            for (Title candidate : pool) {
                if (Thread.currentThread().isInterrupted() || missing.isEmpty() || checked >= 14) return added;
                if (!candidate.fromCatalog() || candidate.isSeries || !candidate.meta.imdb.isEmpty()
                        || !visited.add(candidate.id)) continue;
                String id = expected.get(TvMeta.normalize(candidate.title));
                if (id == null || !missing.contains(id)) continue;
                checked++;
                try {
                    Title resolved = library.details(candidate);
                    if (!resolved.isSeries && id.equals(resolved.meta.imdb) && inSeries(movie,resolved)) {
                        missing.remove(id);
                        added = true;
                    }
                } catch (IOException ignored) { /* Unavailable titles stay out of the collection. */ }
            }
        }
        return added;
    }

    List<Title> taste(List<Title> history, List<Title> candidates) {
        List<Title> recent = history.subList(0,Math.min(10, history.size()));
        StringBuilder text = new StringBuilder();
        for (Title title : recent) text.append(describe(title)).append(' ');
        float[] preference = vector(text.toString());
        List<Hit> pool = new ArrayList<>();
        for (Title candidate : candidates) {
            if (Thread.currentThread().isInterrupted()) break;
            boolean seen = false;
            double score = 0;
            for (int i = 0; i < recent.size(); i++) {
                Title known = recent.get(i);
                if (same(known,candidate)) { seen = true; break; }
                score += shared(known.meta, candidate.meta).size() / (2. + i);
            }
            if (!seen) {
                if (!recent.isEmpty()) score += cosine(preference, embedding(candidate));
                pool.add(new Hit(candidate,"",score));
            }
        }
        List<Title> result = new ArrayList<>();
        for (Hit hit : ranked(pool,20)) result.add(hit.title);
        return result;
    }

    private static final class Reference {
        String name = "", matched = "";
        TvMeta meta;
        String description = "";
        void consider(String query, String label, String title, TvMeta facts, String text) {
            String words = words(label);
            if (words.length() < 2 || words.length() <= matched.length() || !query.startsWith(words + " ")) return;
            matched = words;
            name = title;
            meta = facts;
            description = text;
        }
    }

    private Reference reference(String query, List<Title> pool) {
        Reference ref = new Reference();
        Matcher phrase = REFERENCE.matcher(query);
        if (!phrase.find()) return ref;
        String target = phrase.group(1);
        for (JSONObject film : TvFilms.all()) {
            String title = string(film,"title");
            TvMeta meta = TvMeta.parse(title, film, true);
            String text = descriptor(title,meta);
            ref.consider(target,title,title,meta,text);
            JSONArray names = list(film,"names");
            for (int i = 0; i < names.length(); i++) ref.consider(target,names.optString(i),title,meta,text);
        }
        for (Title item : pool) {
            if (item.meta.conflicted) continue;
            String title = TvMeta.baseTitle(item.title,item.meta.year);
            ref.consider(target,title,title,item.meta,describe(item));
        }
        return ref;
    }

    private static final class Filters {
        final Set<String> required = new HashSet<>(), excluded = new HashSet<>();
        final String languageLabel, intent;
        int min = 0, max = Integer.MAX_VALUE, since = 0, before = 0;
        boolean simple, noHorror, series, movie;

        private boolean language(Title title) {
            if (required.isEmpty() && excluded.isEmpty()) return true;
            if (title.episodes.isEmpty()) return !title.meta.languages.isEmpty()
                    && title.meta.languages.containsAll(required) && Collections.disjoint(title.meta.languages,excluded);
            Set<String> known = new HashSet<>();
            for (TvLibrary.Episode episode : title.episodes) {
                known.clear();
                boolean unlabelled = false;
                for (TvLibrary.Source source : episode.sources) {
                    for (TvLibrary.Variant variant : source.variants) {
                        String audio = variant.language.isEmpty() ? source.language : variant.language;
                        if (audio.isEmpty()) unlabelled = true;
                        else known.add(audio);
                    }
                }
                // Specific track information overrides the generic catalogue
                // label. Unknown audio is not evidence that a language is absent.
                if (known.isEmpty()) known.addAll(title.meta.languages);
                if (unlabelled && !excluded.isEmpty() && (title.meta.languages.isEmpty()
                        || !Collections.disjoint(title.meta.languages,excluded))) return false;
                if (known.isEmpty() || !known.containsAll(required) || !Collections.disjoint(known,excluded)) return false;
            }
            return true;
        }

        Filters(String query) {
            String q = query.replaceAll("\\b(?:ein|eine|einer|eins)\\b","1").replaceAll("\\bzwei\\b","2")
                .replaceAll("\\bdrei\\b","3").replaceAll("\\bvier\\b","4").replaceAll("\\bfunf\\b","5")
                .replaceAll("\\bsechs\\b","6").replaceAll("\\bneunzig\\b","90")
                .replaceAll("\\bdreissig\\b","30")
                .replaceAll("\\bhundertzwanzig\\b","120").replaceAll("\\b(?:anderthalb|eineinhalb)\\b","1.5");
            Matcher audio = AUDIO.matcher(CAPTIONS.matcher(q).replaceAll(" "));
            List<String> labels = new ArrayList<>();
            while (audio.find()) {
                boolean negative = audio.group(1) != null;
                for (int i = 0; i < LANGUAGES.length; i++) {
                    if (audio.group(i+2) == null) continue;
                    if ((negative ? excluded : required).add(LANGUAGES[i][0]))
                        labels.add((negative ? "ohne " : "") + LANGUAGES[i][1]);
                }
            }
            languageLabel = TextUtils.join(" · ",labels);
            Matcher time = DURATION.matcher(audio.replaceAll(" "));
            while (time.find()) {
                int minutes = time.group(4) == null
                        ? (int)Math.round(60 * Double.parseDouble(time.group(2).replace(' ','.')))
                        : Integer.parseInt(time.group(4));
                if (time.group(3) != null) minutes += Integer.parseInt(time.group(3));
                min = Math.max(1,min); // Every requested time constraint requires known runtime.
                switch (time.group(1) == null ? "" : time.group(1)) {
                    case "langer als": case "mehr als": case "uber":
                        min = Math.max(min,minutes+1); break;
                    case "mindestens": case "ab": case "nicht weniger als": case "nicht unter":
                        min = Math.max(min,minutes); break;
                    case "unter": case "kurzer als": case "weniger als":
                        max = Math.min(max,minutes-1); break;
                    default: max = Math.min(max,minutes);
                }
            }
            intent = time.replaceAll(" ");
            Matcher year = YEAR.matcher(q);
            if (year.find()) {
                int n = Integer.parseInt(year.group(2));
                switch (year.group(1)) {
                    case "vor": before = n; break;
                    case "bis": before = n+1; break;
                    case "nach": since = n+1; break;
                    case "aus": since = n; before = n+1; break;
                    default: since = n;
                }
            }
            simple = EASIER.matcher(q).find();
            noHorror = NO_HORROR.matcher(q).find();
            series = q.contains(" serie ") || q.contains(" serien ");
            movie = q.contains(" film ") || q.contains(" filme ") || q.contains(" kinofilm ");
        }
        boolean matches(Title item) {
            TvMeta meta = item.meta;
            if (series != movie && item.isSeries != series) return false;
            if (meta.minutes < min || meta.minutes > max
                    || meta.year < since || before > 0 && (meta.year <= 0 || meta.year >= before)
                    || !language(item)) return false;
            if (noHorror) for (String genre : meta.genres)
                if (words(genre).matches(".*(?:horror|grusel).*")) return false;
            return true;
        }
    }

    List<Hit> search(String query, List<Title> candidates) {
        String q = " " + words(query) + " ";
        if (q.trim().isEmpty() || !available()) return Collections.emptyList();
        Reference ref = reference(q, candidates);
        Filters filter = new Filters(ref.meta != null ? q.replace(" " + ref.matched + " ", " ") : q);
        String desired = filter.intent;
        desired = EASIER.matcher(desired).replaceAll("einfach");
        desired = NO_HORROR.matcher(desired).replaceAll(" ");
        float[] intent = vector(IGNORED.matcher(desired).replaceAll(" "));
        float[] like = ref.meta == null ? null : vector(ref.description);
        List<Hit> pool = new ArrayList<>();
        for (Title item : candidates) {
            if (Thread.currentThread().isInterrupted()) break;
            if (ref.meta != null && same(ref.name, ref.meta, item) || !filter.matches(item)) continue;
            String description = words(describe(item));
            float[] embedding = embedding(item);
            List<String> genres = ref.meta != null ? shared(ref.meta,item.meta) : Collections.emptyList();
            double ease = !filter.simple ? 0 : SIMPLE.matcher(description).find() ? .42
                    : DIFFICULT.matcher(description).find() ? -.65 : 0;
            double affinity = cosine(like, embedding);
            double semantic = cosine(intent, embedding);
            double score = semantic * (ref.meta != null ? .45 : 1.15) + ease;
            if (ref.meta != null) score += compare(ref.meta, item.meta, affinity, genres.size());
            if (q.contains(" " + words(TvMeta.baseTitle(item.title,item.meta.year)) + " ")) score += .30;
            List<String> reason = new ArrayList<>();
            if (!genres.isEmpty()) reason.add(genres.get(0) + " wie in „" + ref.name + "“");
            else if (affinity > .13) reason.add("Ähnliche Themen wie „" + ref.name + "“");
            else if (!item.meta.genres.isEmpty()) reason.add(TextUtils.join(" und ",
                    item.meta.genres.subList(0, Math.min(2,item.meta.genres.size()))));
            if (ease > 0) reason.add("leichter zugänglich");
            if (!filter.languageLabel.isEmpty()) reason.add(filter.languageLabel);
            if (item.meta.minutes > 0) reason.add(item.meta.minutes + " Min.");
            if (reason.isEmpty() && semantic > .12) reason.add("Thematisch passend zur Suche");
            if (!reason.isEmpty() && (score > .08 || ref.meta == null && intent == null))
                pool.add(new Hit(item,TextUtils.join(" · ",reason),score));
        }
        return ranked(pool,40);
    }
}
