package de.kinotix.firetv;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import static de.kinotix.firetv.MainActivity.*;

final class TvWrapped {
    private static final int[] COLORS = {0xff492b72,0xff214562,0xff51305b,0xff16504c,0xff503053,0xff402778};
    private final MainActivity ui;
    private TvHistory.Summary report;
    private int index;
    private LinearLayout area;
    private Button advance, previous;
    private String summary;

    TvWrapped(MainActivity ui) { this.ui = ui; }

    private static int year(long time) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(time);
        return c.get(Calendar.YEAR);
    }
    private static String date(long time) {
        return new SimpleDateFormat("dd.MM.yyyy",Locale.GERMANY).format(new Date(time));
    }
    static String duration(long ms) {
        long seconds = ms / 1000;
        if (seconds < 60) return seconds + " Sek.";
        if (seconds < 3600) return (seconds/60) + " Min. " + (seconds%60) + " Sek.";
        return (seconds/3600) + " Std. " + ((seconds/60)%60) + " Min.";
    }

    void open() { open(year(System.currentTimeMillis())); }

    private void open(int year) {
        ui.createPage(Page.WRAPPED,"KinoTix Wrapped  " + year);
        TvLibrary library = ui.library;
        String owner = library.featureNamespace();
        ui.runTask("Berechne deinen Jahresrückblick …",() -> TvHistory.store(library.context()).year(owner,year),
                value -> { report = value; index = 0; render(); });
    }

    private void chooseYear() {
        int now = year(System.currentTimeMillis());
        int oldest = report.oldest > 0 ? Math.min(now-1,year(report.oldest)) : now-1;
        String[] options = new String[now-oldest+1];
        for (int i = 0; i < options.length; i++) options[i] = Integer.toString(now-i);
        new AlertDialog.Builder(ui).setTitle("Jahr wählen").setItems(options, (d,i) -> open(now-i)).show();
    }

    private void render() {
        boolean enabled = TvHistory.enabled(ui.library.options());
        if (TvHistory.storageIssue()) ui.margin(ui.body,ui.text(
                "Ein Intervall konnte nicht gespeichert werden. Prüfe den freien Gerätespeicher.",17,ACCENT,false),6);
        Button year = ui.button("Jahr wählen",this::chooseYear);
        Button toggle = ui.button(enabled ? "Statistik ausschalten" : "Statistik einschalten",() -> {
            ui.library.options().edit().putBoolean(TvHistory.ENABLED,!enabled).apply();
            ui.sync.changed();
            open(report.year);
        });
        if (report.watchedMs <= 0) {
            ui.margin(ui.body,ui.text("Für " + report.year + " liegt bisher keine gemessene Wiedergabezeit vor.",22,TEXT,true),18);
            String note = report.oldest == 0 ? "Bisherige Abspielpositionen erlauben keine Berechnung der tatsächlichen Sehzeit."
                    : "Erste Messung am " + date(report.oldest) + ". Wähle ein anderes Jahr.";
            ui.margin(ui.body,ui.text(note,18,MUTED,false),10);
            ui.buttonRow(ui.body,year,toggle,ui.button("Zurück",ui::showHome));
            ui.focus(year);
        } else {
            area = ui.column();
            ui.margin(ui.body,area,12);
            previous = ui.button("← Zurück",() -> show(index-1));
            advance = ui.button("Weiter →",() -> { if (index == COLORS.length-1) share(); else show(index+1); });
            advance.setOnKeyListener((v,key,event) -> {
                if (key != KeyEvent.KEYCODE_DPAD_RIGHT && key != KeyEvent.KEYCODE_DPAD_LEFT) return false;
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0)
                    show(index + (key == KeyEvent.KEYCODE_DPAD_RIGHT ? 1 : -1));
                return true;
            });
            ui.buttonRow(ui.body,previous,advance,year,toggle);
            show(0);
            ui.focus(advance);
        }
        String scope = !enabled ? "Statistik aus. Erfassung und Ereignisabgleich sind pausiert."
                : ui.library.canShare() ? "Statistik an. Sehintervalle, Titelkennungen und Genres werden über dein Konto abgeglichen."
                : "Statistik an. Deine Messungen bleiben in diesem Profil auf dem Gerät.";
        ui.margin(ui.body,ui.text(scope,15,MUTED,false),12);
    }

    private void show(int target) {
        if (target < 0 || target >= COLORS.length) return;
        boolean forward = target >= index;
        index = target;
        String time = duration(report.watchedMs);
        String films = report.movies.size() + (report.movies.size() == 1 ? " Film" : " Filme");
        String episodes = report.episodes.size() + (report.episodes.size() == 1 ? " Folge" : " Folgen");
        String period = date(report.start) + " bis " + date(report.end);
        String title, value, note;
        switch (target) {
            case 0:
                title = "Deine Sehzeit";
                value = time;
                note = "Gemessen von " + period + ". Pausen, Sprünge und Vorschauen zählen nicht.";
                break;
            case 1:
                title = "Dein Programm";
                value = films + "  ·  " + episodes;
                note = "Jeder angesehene Film und jede Folge zählen einmal, auch wenn du sie mehrfach aufgerufen hast.";
                break;
            case 2:
                title = "Deine Lieblingsgenres";
                List<String> genres = TvHistory.Summary.leaders(report.genres);
                value = genres.isEmpty() ? "Genreangaben fehlen" : TextUtils.join("  ·  ",genres);
                note = "Sortiert nach Sehzeit für Titel mit bekannten Genres.";
                break;
            case 3:
                title = "Deine aktivsten Tage";
                value = TextUtils.join("  ·  ",TvHistory.Summary.leaders(report.days));
                note = "An diesen Tagen hast du die meiste Zeit mit KinoTix verbracht.";
                break;
            case 4:
                title = "Dein längster Serienmarathon";
                value = report.marathon < 2 ? "Kein Marathon" : report.marathon + " Folgen";
                note = "Fortlaufende Folgen derselben Serie mit höchstens 30 Minuten Pause.";
                break;
            default:
                title = "Dein Kinojahr " + report.year;
                value = films + "  ·  " + episodes;
                note = time + "  ·  " + period;
                summary = "KinoTix Wrapped " + report.year + "\n" + films + " · " + episodes + "\n" + note;
        }
        area.removeAllViews();
        LinearLayout card = ui.column();
        card.setPadding(ui.dp(26),ui.dp(18),ui.dp(26),ui.dp(18));
        card.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable gradient = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{COLORS[target],SURFACE});
        gradient.setCornerRadius(ui.dp(21));
        card.setBackground(gradient);
        card.addView(ui.text((target+1) + " / " + COLORS.length + "     " + title,19,0xffe2d4ff,true));
        TextView heading = ui.text(value,value.length() > 40 ? 27 : 34,TEXT,true);
        ui.margin(card,heading,12);
        ui.margin(card,ui.text(note,17,0xffeee7fb,false),12);
        card.setMinimumHeight(ui.dp(202));
        card.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        area.addView(card);
        card.setTranslationX(ui.dp(forward ? 18 : -18));
        card.setAlpha(.45f);
        card.animate().alpha(1f).translationX(0).setDuration(240).start();
        previous.setEnabled(index > 0);
        previous.setAlpha(index > 0 ? 1f : .4f);
        advance.setText(index == COLORS.length-1 ? "Abschlusskarte teilen" : "Weiter →");
        if (!previous.isEnabled() && previous.hasFocus()) ui.focus(advance);
    }

    /** Opt-in sharing. The QR contains plain aggregate text only, generated on this TV. */
    private void share() {
        if (summary == null || index != COLORS.length-1) return;
        int size = ui.dp(212);
        try {
            BitMatrix qr = new QRCodeWriter().encode(summary,BarcodeFormat.QR_CODE,size,size,
                    Collections.singletonMap(EncodeHintType.CHARACTER_SET,"UTF-8"));
            int[] pixels = new int[size*size];
            for (int y = 0; y < size; y++) for (int x = 0; x < size; x++)
                pixels[y*size+x] = qr.get(x,y) ? Color.BLACK : Color.WHITE;
            ImageView image = new ImageView(ui);
            image.setImageBitmap(Bitmap.createBitmap(pixels,size,size,Bitmap.Config.ARGB_8888));
            image.setContentDescription("Text der Abschlusskarte zum Scannen");
            LinearLayout line = ui.row();
            line.setPadding(ui.dp(18),ui.dp(12),ui.dp(18),ui.dp(6));
            line.setBackgroundColor(BACKGROUND);
            line.addView(image,new LinearLayout.LayoutParams(size,size));
            TextView info = ui.text(summary + "\n\nScanne den Text mit deinem Handy. Teile ihn nur, wenn du möchtest.",
                    17,TEXT,false);
            info.setPadding(ui.dp(18),0,0,0);
            line.addView(info,new LinearLayout.LayoutParams(0,-2,1));
            new AlertDialog.Builder(ui).setTitle("Deine Abschlusskarte").setView(line).setPositiveButton("Fertig",null).show();
        } catch (WriterException failure) { ui.showError("Die Karte konnte nicht erstellt werden."); }
    }
}
