package de.kinotix.firetv;

import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.text.InputType;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static de.kinotix.firetv.MainActivity.*;
import static de.kinotix.firetv.TvJson.*;
import de.kinotix.firetv.TvLibrary.Episode;
import de.kinotix.firetv.TvLibrary.Progress;
import de.kinotix.firetv.TvLibrary.Title;

/** A TV has no download queue. Build a proposal, then hand off identities only on explicit approval. */
final class TvTrip {
    private static final Pattern HOURS = Pattern.compile("^(\\d{1,3}):([0-5]\\d)$");
    private static final Pattern MINUTES = Pattern.compile("^(\\d{1,5})\\s*(?:min|minuten)$");
    private static final int[] HEIGHTS = {0,480,720,1080,2160};
    private final MainActivity ui;
    private int minutes = 360, quality = 0;
    private long bytes = 15_000_000_000L;
    private final Set<String> selected = new LinkedHashSet<>(), excluded = new HashSet<>();
    private String owner;
    private TextView syncStatus;

    TvTrip(MainActivity ui) { this.ui = ui; }

    static int minutes(String raw) {
        String value = raw.toLowerCase(Locale.ROOT).trim().replace(',','.');
        Matcher time = HOURS.matcher(value), duration = MINUTES.matcher(value);
        int total;
        if (time.matches()) total = Integer.parseInt(time.group(1))*60 + Integer.parseInt(time.group(2));
        else if (duration.matches()) total = Integer.parseInt(duration.group(1));
        else if (value.matches("\\d{1,3}(?:\\.\\d{1,3})?"))
            total = new BigDecimal(value).multiply(BigDecimal.valueOf(60)).setScale(0,RoundingMode.HALF_UP).intValue();
        else return 0;
        return total > 0 && total <= 14400 ? total : 0;
    }

    static long bytes(String raw) {
        String value = raw.toLowerCase(Locale.ROOT).trim().replace(',','.').replaceAll("\\s*gb$","");
        if (!value.matches("\\d{1,5}(?:\\.\\d{1,6})?")) return 0;
        long n = new BigDecimal(value).movePointRight(9).longValue();
        return n > 0 && n <= 10_000_000_000_000L ? n : 0;
    }

    private static String storage(long bytes) {
        return bytes >= 1_000_000_000L ? String.format(Locale.GERMANY,"%.2f GB",bytes/1e9)
                : String.format(Locale.GERMANY,"%.1f MB",bytes/1e6);
    }
    private static String hours(int minutes) { return String.format(Locale.GERMANY,"%d:%02d",minutes/60,minutes%60); }
    private static String quality(int height) { return height == 0 ? "Sparsam" : height + "p"; }

    static final class Item {
        final Title title;
        final int season, episode, height;
        final long seconds, bytes;
        final boolean durationEstimated, sizeEstimated;
        Item(Title title, Episode episode, TvLibrary.Variant variant, Progress progress) {
            this.title = title;
            season = title.isSeries ? episode.season : 0;
            this.episode = title.isSeries ? episode.episode : 0;
            height = variant.height >= 144 ? variant.height : 0;
            long measured = progress != null && progress.durationMs > 0 ? (long)Math.ceil(progress.durationMs/1000.) : 0;
            durationEstimated = measured == 0 && title.meta.minutes == 0;
            long full = measured > 0 ? measured : 60L * (durationEstimated ? title.isSeries ? 45 : 110 : title.meta.minutes);
            // The whole file consumes disk space even when its first minutes have already been seen.
            seconds = Math.max(1,full - (progress == null ? 0 : progress.positionMs/1000));
            double mbps = variant.bitrate > 0 ? variant.bitrate / 1e6 : TvQuality.estimate(height == 0 ? 720 : height);
            sizeEstimated = variant.bytes <= 0;
            bytes = sizeEstimated ? (long)Math.ceil(full*mbps*125_000) : variant.bytes;
        }

        String label() { return title.title + (season > 0 ? " · S" + season + " F" + episode : ""); }
        String line() {
            return (durationEstimated ? "ca. " : "") + TvWrapped.duration(seconds*1000)
                    + "  ·  " + (sizeEstimated ? "ca. " : "") + storage(bytes)
                    + "  ·  " + (height > 0 ? quality(height) : "Auflösung unbekannt");
        }
        JSONObject transfer() throws Exception {
            if (!title.meta.named || season > 999 || episode > 9999) throw new IOException("Fehlende Titelkennung.");
            return title.meta.media(season,episode).put("quality",height);
        }
    }

    static final class Plan {
        final List<Item> items = new ArrayList<>();
        final Set<String> gaps = new LinkedHashSet<>();
        final int minutes;
        final long budget;
        int unavailable, omitted;
        long seconds, bytes;
        boolean estimated, timeEstimated, spaceEstimated, portable = true;
        Plan(int minutes, long budget) { this.minutes = minutes; this.budget = budget; }

        JSONObject transfer(long timestamp) throws Exception {
            JSONArray rows = new JSONArray();
            for (Item item : items) rows.put(item.transfer());
            return object("updated",timestamp,"minutes",minutes,"bytes",budget,"items",rows);
        }

        private Item choose(Title title, Episode episode, Progress progress, int preferred) {
            List<TvQuality.Choice> candidates = new ArrayList<>();
            for (int i = 0; i < episode.sources.size(); i++) {
                TvLibrary.Source source = episode.sources.get(i);
                for (TvLibrary.Variant variant : source.variants) {
                    TvQuality.Choice candidate = new TvQuality.Choice(source,variant,title,i);
                    if (!candidates.isEmpty() && !candidates.get(0).sameVersion(candidate)) continue;
                    candidates.add(candidate);
                }
            }
            candidates.sort(Comparator.comparingInt(choice -> {
                int h = choice.variant.height;
                if (h == 0) return 20_000;
                if (preferred == 0) return h;
                return h <= preferred ? preferred-h : 10_000+h;
            }));
            for (TvQuality.Choice choice : candidates) {
                Item item = new Item(title,episode,choice.variant,progress);
                if (seconds+item.seconds <= minutes*60L && bytes+item.bytes <= budget) return item;
            }
            return null;
        }
    }

    private static boolean contiguous(int priorSeason, int priorEpisode, Episode next) {
        if (priorSeason == 0) return next.season == 1 && next.episode == 1;
        return next.season == priorSeason && next.episode == priorEpisode + 1
                || next.season == priorSeason+1 && next.episode == 1;
    }

    static Plan build(TvLibrary library, List<Title> input, Set<String> include, Set<String> skip,
                      int minutes, long budget, int quality) {
        Plan plan = new Plan(minutes,budget);
        List<Title> titles = new ArrayList<>();
        for (Title t : input) if (!skip.contains(t.id) && (include.isEmpty() || include.contains(t.id))) titles.add(t);
        Set<String> saved = new HashSet<>();
        for (Title title : titles) if (library.isSaved(title)) saved.add(title.id);
        titles.sort(Comparator.comparingInt(t -> (t.isSeries ? 0 : 4) + (saved.contains(t.id) ? 0 : 1)));
        Set<String> seen = new HashSet<>();
        long deadline = SystemClock.elapsedRealtime() + 28_000;
        int lookups = 0;
        for (Title inputTitle : titles) {
            if (Thread.currentThread().isInterrupted() || plan.items.size() >= 100
                    || plan.seconds >= minutes*60L || plan.bytes >= budget) break;
            Title title = inputTitle;
            if (title.fromCatalog() && title.episodes.isEmpty()) {
                if (++lookups > 18 || SystemClock.elapsedRealtime() > deadline) { plan.omitted++; continue; }
                try { title = library.details(title); }
                catch (IOException failure) { plan.unavailable++; continue; }
            }
            String identity = (title.isSeries ? "s" : "m") + title.meta.unique(title.id);
            if (!seen.add(identity)) continue;
            int priorSeason = 0, priorEpisode = 0;
            for (Episode raw : title.episodes) {
                if (Thread.currentThread().isInterrupted() || plan.items.size() >= 100) break;
                Progress progress = library.progress(raw);
                if (title.isSeries && !contiguous(priorSeason,priorEpisode,raw)) {
                    plan.gaps.add(title.title);
                    break;
                }
                priorSeason = raw.season;
                priorEpisode = raw.episode;
                if (progress != null && progress.finished) continue;
                Episode episode = raw;
                if (episode.sources.isEmpty()) {
                    if (++lookups > 18 || SystemClock.elapsedRealtime() > deadline) { plan.omitted++; break; }
                    try { episode = library.resolve(title,episode); }
                    catch (IOException failure) { plan.unavailable++; break; }
                }
                Item item = plan.choose(title,episode,progress,quality);
                if (item == null) break;
                plan.items.add(item);
                plan.seconds += item.seconds;
                plan.bytes += item.bytes;
                plan.timeEstimated |= item.durationEstimated;
                plan.spaceEstimated |= item.sizeEstimated;
                plan.estimated = plan.timeEstimated || plan.spaceEstimated;
                plan.portable &= title.meta.named && item.season <= 999 && item.episode <= 9999;
            }
        }
        return plan;
    }

    void open() {
        if (!ui.library.featureNamespace().equals(owner)) {
            owner = ui.library.featureNamespace();
            minutes = 360; bytes = 15_000_000_000L; quality = 0;
            selected.clear();
        }
        excluded.clear();
        edit();
    }

    void edit() {
        ui.createPage(Page.TRIP,"Reisemodus");
        SharedPreferences prefs = ui.library.options();
        JSONObject saved = read(prefs.getString(TvProfile.TRIP,""));
        ui.margin(ui.body,ui.text("Plane dein Paket hier. Download und Offline-Prüfung erfolgen auf PC oder Mac.",17,MUTED,false),5);
        Button duration = ui.button("Reisedauer · " + hours(minutes) + " Std.",() ->
            ui.prompt("Reisedauer in Stunden", "6 oder 6:30", hours(minutes),InputType.TYPE_CLASS_TEXT,value -> {
                int parsed = minutes(value);
                if (parsed == 0) { ui.showError("Gib zwischen einer Minute und 240 Stunden ein."); return; }
                minutes = parsed; edit();
            }));
        Button budget = ui.button("Speicher · " + storage(bytes),() ->
            ui.prompt("Speicherrahmen in GB", "15",BigDecimal.valueOf(bytes,9).stripTrailingZeros().toPlainString(),
                    InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL,value -> {
                long parsed = bytes(value);
                if (parsed == 0) { ui.showError("Gib einen Speicherrahmen über 0 und bis 10.000 GB ein."); return; }
                bytes = parsed; edit();
            }));
        Button resolution = ui.button("Qualität · " + quality(quality),() -> {
            String[] labels = new String[HEIGHTS.length];
            for (int i = 0; i < HEIGHTS.length; i++) labels[i] = quality(HEIGHTS[i]);
            new AlertDialog.Builder(ui).setTitle("Bevorzugte Auflösung").setItems(labels,(d,i) -> {
                quality = HEIGHTS[i]; edit();
            }).show();
        });
        ui.buttonRow(ui.body,duration,budget,resolution);
        Button choose = ui.button(selected.isEmpty() ? "Filme und Serien auswählen" : selected.size() + " Titel ausgewählt",this::choose);
        Button plan = ui.button("Paket planen",this::plan);
        ui.buttonRow(ui.body,choose,plan,ui.button("Zurück",ui::showHome));
        if (ui.library.titles().isEmpty()) {
            ui.margin(ui.body,ui.text("Füge zuerst Filme oder Serien zur Mediathek hinzu.",18,TEXT,false),15);
            ui.actionLine(ui.body,ui.button("Quelle hinzufügen",ui::addSource));
        }
        if (list(saved,"items").length() > 0) {
            ui.margin(ui.body,ui.text("Gespeicherter Vorschlag",21,TEXT,true),16);
            ui.buttonRow(ui.body,ui.button("Paket ansehen",() -> saved(saved)),ui.button("Vorschlag entfernen",this::clear));
        }
        syncStatus = ui.text("",16,MUTED,false);
        ui.margin(ui.body,syncStatus,12);
        refreshStatus();
        ui.focus(plan);
    }

    void refreshStatus() {
        if (syncStatus == null || owner == null || !owner.equals(ui.library.featureNamespace())) return;
        SharedPreferences prefs = ui.library.options();
        JSONObject saved = read(prefs.getString(TvProfile.TRIP,""));
        long stamp = saved.optLong("updated");
        boolean cleared = list(saved,"items").length() == 0;
        String status = ui.library.canShare() ? "Mit dem Hauptprofil kannst du Vorschläge an PC oder Mac übergeben."
                : "Nutze für die Übergabe an den Computer das angemeldete Hauptprofil.";
        if (stamp > 0) {
            if (!ui.library.canShare()) status = cleared ? "Lokaler Vorschlag entfernt." : "Vorschlag lokal im Profil gespeichert.";
            else if (stamp > prefs.getLong(TvProfile.TRIP_ACK,0)) status = "Lokal gespeichert · Kontoabgleich ausstehend.";
            else status = cleared ? "Entfernung im Konto bestätigt." : "Im Konto bestätigt · Am Computer prüfen und den Download dort starten.";
        }
        syncStatus.setText(status);
    }

    private void choose() {
        List<Title> titles = ui.library.titles();
        if (titles.isEmpty()) { ui.showError("Deine Mediathek ist leer."); return; }
        titles.sort(Comparator.comparing(t -> t.title,String.CASE_INSENSITIVE_ORDER));
        String[] labels = new String[titles.size()];
        boolean[] checked = new boolean[titles.size()];
        for (int i = 0; i < titles.size(); i++) {
            Title title = titles.get(i);
            labels[i] = title.title + (title.isSeries ? " · Serie" : " · Film")
                    + (title.meta.year > 0 ? " · " + title.meta.year : "");
            checked[i] = selected.contains(title.id);
        }
        new AlertDialog.Builder(ui).setTitle("Nur ausgewählte Titel · ohne Auswahl alle")
                .setMultiChoiceItems(labels,checked,(d,i,on) -> checked[i] = on)
                .setPositiveButton("Übernehmen",(d,index) -> {
                    selected.clear();
                    for (int i = 0; i < checked.length; i++) if (checked[i]) selected.add(titles.get(i).id);
                    excluded.clear(); edit();
                }).setNeutralButton("Alle",(d,i) -> { selected.clear(); excluded.clear(); edit(); })
                .setNegativeButton("Abbrechen",null).show();
    }

    private void plan() {
        ui.createPage(Page.PACKAGE,"Reisepaket");
        TvLibrary source = ui.library;
        List<Title> titles = source.titles();
        Set<String> include = new HashSet<>(selected), skip = new HashSet<>(excluded);
        int duration = minutes, resolution = quality;
        long storage = bytes;
        TextView message = ui.text("Prüfe Folgen, Verfügbarkeit und Speicher …",18,ACCENT,false);
        ui.margin(ui.body,message,15);
        Button cancel = ui.button("Abbrechen",this::edit);
        ui.buttonRow(ui.body,cancel);
        ui.focus(cancel);
        LinearLayout page = ui.body;
        ui.pageJob(() -> {
            Plan result = build(source,titles,include,skip,duration,storage,resolution);
            if (Thread.currentThread().isInterrupted()) return;
            ui.runOnUiThread(() -> {
                if (page == ui.body && source == ui.library && !ui.isDestroyed()) results(result);
            });
        });
    }

    private void results(Plan plan) {
        ui.createPage(Page.PACKAGE,"Dein Reisepaket");
        String estimate = plan.spaceEstimated ? "ca. " : "";
        ui.margin(ui.body,ui.text(plan.items.size() + (plan.items.size() == 1 ? " Video" : " Videos")
                + "  ·  " + (plan.timeEstimated ? "ca. " : "") + TvWrapped.duration(plan.seconds*1000)
                + "  ·  " + estimate + storage(plan.bytes) + "  ·  " + estimate + storage(plan.budget-plan.bytes) + " frei",
                20,ACCENT,true),6);
        Button back = ui.button("Plan ändern",this::open);
        Button first = back;
        if (!plan.items.isEmpty() && plan.portable) {
            Button save = ui.button(ui.library.canShare() ? "An PC oder Mac übergeben" : "Lokal speichern",() -> confirm(plan));
            ui.buttonRow(ui.body,back,save);
            first = save;
        } else {
            ui.buttonRow(ui.body,back);
            String explanation = plan.items.isEmpty() ? "Keine passenden ungesehenen Videos im Zeit- und Speicherrahmen."
                    : "Ein Titel hat keine eindeutige Kennung. Tausche ihn für die Übergabe aus.";
            ui.margin(ui.body,ui.text(explanation,17,MUTED,false),9);
        }
        if (plan.estimated) ui.margin(ui.body,ui.text("„ca.“ kennzeichnet Schätzungen für fehlende Größen oder Laufzeiten. Vor dem Download neu prüfen.",
                16,MUTED,false),10);
        for (String series : plan.gaps)
            ui.margin(ui.body,ui.text("Folgen fehlen bei „" + series + "“. Der Vorschlag endet vor der Lücke.",16,ACCENT,false),8);
        if (plan.unavailable+plan.omitted > 0) ui.margin(ui.body,ui.text(
                (plan.unavailable+plan.omitted) + " Katalogeinträge konnten nicht geprüft werden. Grenze die Auswahl ein.",16,MUTED,false),9);
        for (Item item : plan.items) {
            LinearLayout line = ui.row(), caption = ui.column();
            caption.addView(ui.text(item.label(),18,TEXT,true));
            ui.margin(caption,ui.text(item.line(),16,MUTED,false),3);
            line.addView(caption,new LinearLayout.LayoutParams(0,-2,1));
            Button swap = ui.button(item.title.isSeries ? "Serie tauschen" : "Film tauschen",() -> {
                excluded.add(item.title.id);
                plan();
            });
            line.addView(swap);
            ui.margin(ui.body,line,12);
        }
        ui.focus(first);
    }

    private void confirm(Plan plan) {
        boolean share = ui.library.canShare();
        String message = share ? "Nur Titelkennungen, Folgen, Qualität und Reisevorgaben werden im Konto gespeichert. Am Computer Verfügbarkeit, Speicherreserve und Dateien prüfen und den Download dort bestätigen."
                : "Dein Vorschlag bleibt lokal. Für einen Abgleich mit dem Computer verwende das angemeldete Hauptprofil.";
        new AlertDialog.Builder(ui).setTitle(share ? "Vorschlag im Konto speichern?" : "Vorschlag lokal speichern?")
                .setMessage(message).setPositiveButton("Speichern",(d,i) -> store(plan))
                .setNegativeButton("Abbrechen",null).show();
    }

    private void clear() {
        new AlertDialog.Builder(ui).setTitle("Gespeicherten Vorschlag entfernen?")
                .setMessage("Vorhandene Downloads bleiben erhalten.")
                .setPositiveButton("Entfernen",(d,i) -> store(new Plan(minutes,bytes)))
                .setNegativeButton("Abbrechen",null).show();
    }

    private void store(Plan plan) {
        SharedPreferences prefs = ui.library.options();
        try {
            synchronized (prefs) {
                long previous = read(prefs.getString(TvProfile.TRIP,"")).optLong("updated");
                JSONObject transfer = plan.transfer(Math.max(System.currentTimeMillis(),previous+1));
                prefs.edit().putString(TvProfile.TRIP,transfer.toString()).apply();
            }
            if (ui.library.canShare()) ui.sync.now();
            edit();
        } catch (Exception invalid) { ui.showError("Das Paket konnte nicht eindeutig zugeordnet werden."); }
    }

    private void saved(JSONObject saved) {
        ui.createPage(Page.PACKAGE,"Gespeichertes Reisepaket");
        JSONArray items = list(saved,"items");
        ui.margin(ui.body,ui.text(hours(saved.optInt("minutes")) + " Std. · " + storage(saved.optLong("bytes"))
                + " · " + items.length() + " Videos",19,ACCENT,true),5);
        Button back = ui.button("Zurück",this::edit);
        ui.buttonRow(ui.body,back);
        List<Title> titles = ui.library.titles();
        for (int i = 0; i < items.length(); i++) {
            JSONObject choice = items.optJSONObject(i);
            if (choice == null) continue;
            List<Title> matches = new ArrayList<>();
            for (Title title : titles) if (title.meta.matches(choice,title.isSeries)) matches.add(title);
            int season = choice.optInt("season"), episode = choice.optInt("episode");
            String name = matches.size() == 1 ? matches.get(0).title : "Auf diesem Gerät nicht eindeutig verfügbar";
            ui.margin(ui.body,ui.text(name + (season > 0 ? " · S" + season + " F" + episode : "")
                    + " · " + quality(choice.optInt("quality")),17,TEXT,false),12);
        }
        ui.focus(back);
    }
}
