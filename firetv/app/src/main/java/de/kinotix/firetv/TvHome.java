package de.kinotix.firetv;

import android.content.SharedPreferences;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static de.kinotix.firetv.MainActivity.*;
import static de.kinotix.firetv.TvJson.*;

import de.kinotix.firetv.TvLibrary.Progress;
import de.kinotix.firetv.TvLibrary.Title;

/** Home choices are private to the active profile. Only the signed-in primary profile syncs. */
final class TvHome {
    static final String KEY = "home.layout.v1";
    private static final List<String> IDS = Collections.unmodifiableList(Arrays.asList("continue","new","lists","taste","catalog"));
    private static final List<String> LABELS = Arrays.asList("Weiterschauen","Neue Folgen","Meine Merkliste","Für dich","Deine Mediathek");
    private final MainActivity ui;
    private static String label(String id) { return LABELS.get(IDS.indexOf(id)); }

    TvHome(MainActivity ui) { this.ui = ui; }

    static final class Layout {
        final List<String> order = new ArrayList<>();
        final Set<String> hidden = new LinkedHashSet<>();
        long updated;

        Layout(JSONObject value) {
            JSONArray input = list(value,"order");
            for (int i = 0; i < input.length(); i++) {
                String name = input.optString(i);
                if (IDS.contains(name) && !order.contains(name)) order.add(name);
            }
            for (String name : IDS) if (!order.contains(name)) order.add(name);
            input = list(value,"hidden");
            for (int i = 0; i < input.length(); i++) if (IDS.contains(input.optString(i))) hidden.add(input.optString(i));
            updated = value == null ? 0 : Math.max(0,value.optLong("updated"));
        }

        static Layout of(SharedPreferences prefs) { return new Layout(read(prefs.getString(KEY,""))); }

        JSONObject json() { return object("order",new JSONArray(order),"hidden",new JSONArray(hidden),"updated",updated); }

        void move(String id, int delta) {
            int index = order.indexOf(id);
            if (index < 0 || index + delta < 0 || index + delta >= order.size()) return;
            Collections.swap(order,index,index+delta);
        }
        void toggle(String id) { if (IDS.contains(id) && !hidden.remove(id)) hidden.add(id); }
        void save(SharedPreferences prefs) {
            synchronized (prefs) {
                updated = Math.max(System.currentTimeMillis(),of(prefs).updated+1);
                prefs.edit().putString(KEY,json().toString()).apply();
            }
        }
    }

    void customize() { editor(null); }

    private void change(Layout layout, String selected) {
        layout.save(ui.library.options());
        ui.sync.changed();
        editor(selected);
    }

    private void editor(String selected) {
        ui.createPage(Page.CUSTOMIZE,"Startseite · " + ui.library.activeProfile());
        Layout layout = Layout.of(ui.library.options());
        ui.margin(ui.body,ui.text(ui.library.canShare()
                ? "Die Reihenfolge wird mit deinem KinoTix-Konto abgeglichen."
                : "Diese Auswahl gilt für dein Profil auf diesem Gerät.",17,MUTED,false),6);
        Button focus = null;
        for (String id : layout.order) {
            boolean hidden = layout.hidden.contains(id);
            LinearLayout controls = ui.row();
            int index = layout.order.indexOf(id);
            TextView name = ui.text((index+1) + "   " + label(id),18,hidden ? MUTED : TEXT,true);
            controls.addView(name,new LinearLayout.LayoutParams(0,-2,1));
            Button visibility = ui.button(hidden ? "Einblenden" : "Ausblenden",() -> {
                layout.toggle(id);
                change(layout,id+"-show");
            });
            Button up = ui.button("↑ Höher",() -> {
                layout.move(id,-1);
                change(layout,id+(index==1 ? "-down" : "-up"));
            });
            Button down = ui.button("↓ Tiefer",() -> {
                layout.move(id,1);
                change(layout,id+(index==layout.order.size()-2 ? "-up" : "-down"));
            });
            up.setEnabled(index > 0);
            down.setEnabled(index+1 < layout.order.size());
            up.setAlpha(up.isEnabled() ? 1 : .35f);
            down.setAlpha(down.isEnabled() ? 1 : .35f);
            if (focus == null || (id+"-show").equals(selected)) focus = visibility;
            if ((id+"-up").equals(selected)) focus = up;
            if ((id+"-down").equals(selected)) focus = down;
            for (Button action : new Button[]{visibility,up,down}) {
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ui.dp(action == visibility ? 134 : 105),ui.dp(49));
                lp.leftMargin = ui.dp(7);
                controls.addView(action,lp);
            }
            ui.margin(ui.body,controls,9);
        }
        ui.buttonRow(ui.body,ui.button("Fertig",ui::showHome),
                ui.button("Standard wiederherstellen",() -> change(new Layout(null),null)));
        ui.focus(focus);
    }

    private static List<Title> limit(List<Title> rows) { return rows.subList(0,Math.min(24,rows.size())); }

    private void episodes(LinearLayout host, Map<Title,int[]> next) {
        host.removeAllViews();
        List<Title> titles = limit(new ArrayList<>(next.keySet()));
        ui.shelf(host,label("new"),titles,Page.HOME,t -> "Staffel " + next.get(t)[0] + " · Folge " + next.get(t)[1],false);
        for (Title title : titles) {
            View card = host.findViewWithTag("title:" + title.id);
            int[] selected = next.get(title);
            card.setOnClickListener(v -> ui.openTitle(title,false,Page.HOME,selected[0],selected[1]));
        }
    }

    void render() {
        final TvLibrary library = ui.library;
        final LinearLayout page = ui.body;
        Layout layout = Layout.of(library.options());
        List<Title> titles = library.titles();
        Button add = ui.button("Quelle hinzufügen",ui::addSource);
        Button settings = ui.button("Anpassen",this::customize);
        ui.buttonRow(page,add,ui.button("KI-Suche",ui::askSemantic),ui.button("Reisemodus",ui.trip::open),ui.button("Wrapped",ui.wrapped::open),settings);
        if (titles.isEmpty()) {
            ui.margin(page,ui.text("Deine Mediathek",28,TEXT,true),22);
            ui.margin(page,ui.text("Füge eine Video- oder Katalogadresse hinzu.",19,MUTED,false),8);
            ui.focus(add);
            return;
        }

        List<Title> saved = new ArrayList<>(), history = new ArrayList<>(), resumes = new ArrayList<>(), refresh = new ArrayList<>();
        Map<Title,Progress> last = new LinkedHashMap<>();
        for (Title item : titles) {
            if (library.isSaved(item)) saved.add(item);
            Progress latest = library.latest(item);
            if (latest != null && (latest.finished || latest.positionMs > 0)) {
                last.put(item,latest);
                history.add(item);
            }
        }
        history.sort((a,b) -> Long.compare(last.get(b).updatedAt,last.get(a).updatedAt));
        Map<Title,int[]> next = new LinkedHashMap<>();
        for (Title item : history) {
            Progress progress = last.get(item);
            if (!progress.finished) resumes.add(item);
            else if (item.isSeries) {
                int[] coordinate = library.nextKnown(item,progress);
                if (coordinate != null) next.put(item,coordinate);
                if (refresh.size() < 3 && library.refreshEpisodes(item)) refresh.add(item);
            }
        }

        LinearLayout taste = ui.column(), fresh = ui.column();
        View first = null;
        int filled = 0;
        for (String id : layout.order) {
            if (layout.hidden.contains(id)) continue;
            View head = null;
            switch (id) {
                case "continue":
                    head = ui.shelf(page,label(id),limit(resumes),Page.HOME,t -> {
                        Progress p = last.get(t);
                        return (t.isSeries ? "S" + p.season + " · F" + p.episode + "   " : "")
                                + time(p.positionMs) + (p.durationMs > 0 ? " / " + time(p.durationMs) : "");
                    },true);
                    break;
                case "new":
                    page.addView(fresh);
                    episodes(fresh,next);
                    if (!next.isEmpty()) head = fresh.findViewWithTag("title:" + next.keySet().iterator().next().id);
                    break;
                case "lists": head = ui.shelf(page,label(id),limit(saved),Page.HOME,null,false); break;
                case "taste":
                    page.addView(taste);
                    if (history.isEmpty() && (titles.size() > 3 || layout.hidden.contains("catalog")))
                        head = ui.shelf(taste,"Zum Entdecken",limit(titles),Page.HOME,null,false);
                    break;
                case "catalog":
                    ui.margin(page,ui.text(label(id),26,TEXT,true),18);
                    ui.addCards(page,titles,Page.HOME);
                    head = page.findViewWithTag("title:" + titles.get(0).id);
                    break;
                default: break;
            }
            if (head != null) filled++;
            if (first == null && head != null) first = head;
        }
        boolean recommend = !history.isEmpty() && !layout.hidden.contains("taste");
        if (filled == 0 && !recommend) {
            ui.margin(page,ui.text("Aktuell gibt es keine Inhalte für die sichtbaren Reihen. Unter „Anpassen“ kannst du weitere einblenden.",18,MUTED,false),18);
        }
        ui.restoreFocus(first == null ? settings : first);
        if (!recommend && (refresh.isEmpty() || layout.hidden.contains("new"))) return;
        ui.pageJob(() -> {
            if (recommend) {
                ui.discovery.load(ui.getApplicationContext());
                List<Title> picks = ui.discovery.taste(history,titles);
                ui.runOnUiThread(() -> {
                    if (page != ui.body || ui.isDestroyed()) return;
                    if (picks.isEmpty()) ui.margin(taste,ui.text("Weitere Empfehlungen erscheinen, sobald es mehr Titel gibt.",16,MUTED,false),16);
                    else ui.shelf(taste,"Für dich",picks,Page.HOME,null,false);
                });
            }
            if (layout.hidden.contains("new")) return;
            Map<Title,int[]> updated = new LinkedHashMap<>(next);
            boolean changed = false;
            for (Title item : refresh) {
                if (Thread.currentThread().isInterrupted()) return;
                try {
                    Title detail = library.details(item);
                    int[] coordinate = library.nextKnown(detail,last.get(item));
                    if (!Arrays.equals(coordinate,updated.get(item))) {
                        changed = true;
                        if (coordinate == null) updated.remove(item);
                        else updated.put(item,coordinate);
                    }
                } catch (IOException ignored) { /* Keep locally known episodes. */ }
            }
            if (changed) ui.runOnUiThread(() -> {
                if (page == ui.body && !fresh.hasFocus() && !ui.isDestroyed()) episodes(fresh,updated);
            });
        });
    }
}
