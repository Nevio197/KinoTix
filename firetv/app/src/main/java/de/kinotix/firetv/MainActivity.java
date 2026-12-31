package de.kinotix.firetv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.util.LruCache;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.VideoView;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import de.kinotix.firetv.TvQuality.Choice;

public final class MainActivity extends Activity {
    static final int BACKGROUND = 0xff12101a;
    static final int SURFACE = 0xff211c30;
    static final int ACCENT = 0xffc3b0ff;
    static final int TEXT = 0xfff8f3ff;
    static final int MUTED = 0xffc2b8d0;
    private static final int PICK_FILE = 18;
    private static final int POSTER_LIMIT = 3 * 1024 * 1024;
    enum Page { INTRO, TOGETHER, HOME, TRIP, PACKAGE, WRAPPED, CUSTOMIZE, SAVED, SEARCH, SEMANTIC, DETAIL, SOURCES, PROFILES, SETTINGS, ACCOUNT, PLAYER }
    interface Task<T> { T run() throws Exception; }
    interface Result<T> { void accept(T result); }
    private TvQuality quality;
    private TvHistory.Session history;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService artwork = Executors.newFixedThreadPool(2);
    private final ExecutorService catalogSearch = Executors.newSingleThreadExecutor();
    private final LruCache<String, Bitmap> images = new LruCache<>(20);
    private TvLibrary guestLibrary;
    TvLibrary library;
    private TvUpdates updates;
    TvAccount account;
    TvSync sync;
    String accountId;
    private long syncedAt;
    private String syncIssue = "";
    private TextView syncReport;
    private String downloadedVersion;
    private LinearLayout screen;
    LinearLayout body;
    private Page page;
    private Page returnPage = Page.HOME;
    private TvLibrary.Title detail;
    private int pageToken;
    private String focusTag;
    private String search = "";
    private String semanticQuery = "";
    final TvDiscovery discovery = new TvDiscovery();
    private final java.util.ArrayDeque<TvLibrary.Title> detailBack = new java.util.ArrayDeque<>();
    private Future<?> catalogSearchTask;
    private TvLibrary fileLibrary;
    private Button updateButton;
    private TextView updateReport;
    private ProgressBar updateProgress;
    TvPlayer player;
    private VideoView startupIntro;
    private final TvTogether together = new TvTogether(this);
    private final TvTrailer previews = new TvTrailer(this);
    private final TvPalette palette = new TvPalette();
    final TvTrip trip = new TvTrip(this);
    final TvWrapped wrapped = new TvWrapped(this);
    private final TvHome home = new TvHome(this);
    private ImageView detailPoster;
    private TextView detailCaption;
    private String invitation = "";
    private final Runnable endIntro = this::finishStartupIntro;
    private TvLibrary.Episode playingEpisode;
    private List<Choice> choices = Collections.emptyList();
    private int choiceIndex;
    private final Set<Integer> tried = new HashSet<>();
    private boolean playWhenReady;
    private long lastPosition;
    private long lastDuration;
    private long savedAt;
    private long sleepEnd;
    private boolean sleepAfterEpisode;
    private boolean foreground;
    private int season = 1;
    private Runnable nextEpisodeJob;
    private AlertDialog nextEpisodeDialog;
    private final Runnable sleepJob = () -> {
        sleepEnd = 0;
        if (player != null) {
            if (together.active()) together.command("pause", player.getPositionMs());
            else player.hold();
            android.widget.Toast.makeText(this, "Schlaftimer · Wiedergabe angehalten", android.widget.Toast.LENGTH_SHORT).show();
        }
    };

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        enterImmersive();
        library = guestLibrary = new TvLibrary(this);
        worker.execute(() -> discovery.load(getApplicationContext()));
        account = new TvAccount(this, this::onAccount);
        sync = new TvSync(account, this::onSync);
        updates = new TvUpdates(this, this::renderUpdate);
        if (savedState == null && Intent.ACTION_VIEW.equals(getIntent().getAction())) {
            invitation = TvRoom.code(getIntent().getDataString());
        }
        if (savedState == null && invitation.isEmpty()) showStartupIntro();
        else showHome();
        account.start();
        updates.check();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) return;
        String invite = TvRoom.code(intent.getDataString());
        if (invite.isEmpty()) return;
        if (startupIntro != null) releaseStartupIntro();
        together.invite(invite);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        enterImmersive();
        if (startupIntro != null) startupIntro.start();
        if (player != null) player.resumeFromBackground();
        together.resume();
        if (sync != null) sync.now();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) enterImmersive();
        else previews.stop();
    }

    private void enterImmersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    private void showStartupIntro() {
        page = Page.INTRO;
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.BLACK);
        VideoView clip = new VideoView(this);
        startupIntro = clip;
        clip.setFocusable(false);
        frame.addView(clip, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        Button skip = button("Überspringen", this::finishStartupIntro);
        FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.RIGHT);
        corner.setMargins(0, 0, dp(32), dp(20));
        frame.addView(skip, corner);
        setContentView(frame);
        skip.requestFocus();
        clip.setOnCompletionListener(media -> finishStartupIntro());
        clip.setOnErrorListener((media, what, extra) -> {
            finishStartupIntro();
            return true;
        });
        clip.setOnPreparedListener(media -> {
            if (startupIntro != clip) return;
            handler.removeCallbacks(endIntro);
            handler.postDelayed(endIntro, Math.max(0, media.getDuration()) + 5000L);
        });
        handler.postDelayed(endIntro, 10000);
        clip.setVideoURI(Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.startup_intro));
    }

    private void finishStartupIntro() {
        if (startupIntro == null) return;
        releaseStartupIntro();
        showHome();
    }

    private void releaseStartupIntro() {
        handler.removeCallbacks(endIntro);
        if (startupIntro == null) return;
        startupIntro.setOnCompletionListener(null);
        startupIntro.setOnErrorListener(null);
        startupIntro.setOnPreparedListener(null);
        startupIntro.stopPlayback();
        startupIntro = null;
    }

    @Override protected void onPause() {
        if (history != null) history.stop();
        foreground = false;
        previews.stop();
        together.pause();
        if (startupIntro != null) startupIntro.pause();
        cancelNextEpisode();
        if (player != null) player.pauseForBackground();
        super.onPause();
    }

    @Override protected void onStop() {
        if (startupIntro != null) finishStartupIntro();
        if (player != null) player.stopForBackground();
        super.onStop();
    }

    @Override protected void onDestroy() {
        releaseStartupIntro();
        cancelNextEpisode();
        previews.close();
        together.close();
        if (player != null) releasePlayer();
        if (sync != null) sync.close();
        if (account != null) account.close();
        if (updates != null) updates.close();
        worker.shutdownNow();
        artwork.shutdownNow();
        catalogSearch.shutdownNow();
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        if (player != null && player.handleKey(event)) return true;
        return super.dispatchKeyEvent(event);
    }

    @Override public void onBackPressed() {
        if (startupIntro != null) {
            finishStartupIntro();
        } else if (together.active()) {
            together.back();
        } else if (player != null) {
            closePlayer();
        } else if (page == Page.PACKAGE) {
            trip.edit();
        } else if (page == Page.DETAIL) {
            backFromDetail();
        } else if (page == Page.SOURCES || page == Page.PROFILES || page == Page.ACCOUNT) {
            showSettings();
        } else if (page != Page.HOME) {
            showHome();
        } else {
            super.onBackPressed();
        }
    }

    int dp(float size) {
        return (int)(size * getResources().getDisplayMetrics().density + .5f);
    }

    LinearLayout column() {
        LinearLayout view = new LinearLayout(this);
        view.setOrientation(LinearLayout.VERTICAL);
        return view;
    }

    LinearLayout row() {
        LinearLayout view = new LinearLayout(this);
        view.setOrientation(LinearLayout.HORIZONTAL);
        view.setGravity(Gravity.CENTER_VERTICAL);
        return view;
    }

    TextView text(String value, float size, int color, boolean strong) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        view.setTextColor(color);
        if (strong) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    GradientDrawable panel(int color, int stroke, int radius) {
        GradientDrawable background = new GradientDrawable();
        background.setCornerRadius(dp(radius));
        background.setColor(color);
        background.setStroke(dp(2), stroke);
        return background;
    }

    private void focusBackground(View view, int color) {
        StateListDrawable background = new StateListDrawable();
        background.addState(new int[]{android.R.attr.state_focused}, panel(0xff3b2c59, ACCENT, 12));
        background.addState(new int[]{android.R.attr.state_pressed}, panel(0xff34274d, ACCENT, 12));
        background.addState(new int[]{}, panel(color, Color.TRANSPARENT, 12));
        view.setBackground(background);
    }

    Button button(String label, Runnable action) {
        Button view = new Button(this);
        view.setText(label);
        view.setAllCaps(false);
        view.setTextSize(16);
        view.setTextColor(TEXT);
        view.setMinHeight(dp(50));
        view.setMinimumWidth(0);
        view.setMinWidth(0);
        view.setPadding(dp(14), dp(5), dp(14), dp(5));
        view.setFocusable(true);
        focusBackground(view, SURFACE);
        view.setOnClickListener(clicked -> action.run());
        return view;
    }

    void buttonRow(LinearLayout parent, Button... buttons) {
        LinearLayout bar = row();
        for (Button button : buttons) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(50));
            lp.rightMargin = dp(8);
            bar.addView(button, lp);
        }
        HorizontalScrollView actions = new HorizontalScrollView(this);
        actions.setHorizontalScrollBarEnabled(false);
        actions.setFocusable(false);
        actions.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
        actions.addView(bar);
        margin(parent,actions,10);
    }

    void actionLine(LinearLayout parent, Button button) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(53));
        lp.topMargin = dp(8);
        button.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        parent.addView(button, lp);
    }

    void margin(LinearLayout parent, View view, int above) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(above);
        parent.addView(view, lp);
    }

    void createPage(Page next, String label) {
        previews.stop();
        detailPoster = null;
        detailCaption = null;
        if (catalogSearchTask != null) {
            catalogSearchTask.cancel(true);
            catalogSearchTask = null;
        }
        page = next;
        pageToken++;
        updateButton = null;
        updateReport = null;
        updateProgress = null;
        syncReport = null;
        screen = column();
        screen.setPadding(dp(34), dp(20), dp(34), dp(18));
        screen.setBackgroundColor(BACKGROUND);
        LinearLayout navbar = row();
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.kinotix_icon);
        navbar.addView(icon, new LinearLayout.LayoutParams(dp(36), dp(36)));
        TextView wordmark = text("KinoTix", 25, TEXT, true);
        wordmark.setPadding(dp(9), 0, dp(12), 0);
        if (getResources().getConfiguration().screenWidthDp >= 740) navbar.addView(wordmark);
        navbar.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1));
        if (together.active()) {
            addNav(navbar, "Raum verlassen", together::back);
        } else {
            addNav(navbar, "Mediathek", this::showHome);
            addNav(navbar, "Merkliste", this::showSaved);
            addNav(navbar, "Suche", this::showSearch);
            addNav(navbar, "Together", together::dashboard);
            addNav(navbar, "Einstellungen", this::showSettings);
        }
        screen.addView(navbar, new LinearLayout.LayoutParams(-1, dp(53)));

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(false);
        scroll.setClipToPadding(false);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setDescendantFocusability(ScrollView.FOCUS_AFTER_DESCENDANTS);
        body = column();
        body.setPadding(0, dp(16), 0, dp(14));
        scroll.addView(body, new ScrollView.LayoutParams(-1, -2));
        screen.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        if (label != null) margin(body, text(label, 30, TEXT, true), 0);
        setContentView(screen);
    }

    private void addNav(LinearLayout navbar, String label, Runnable action) {
        Button item = button(label, action);
        if (getResources().getConfiguration().screenWidthDp < 740) {
            item.setTextSize(15);
            item.setPadding(dp(8),dp(4),dp(8),dp(4));
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, dp(45));
        lp.leftMargin = dp(8);
        navbar.addView(item, lp);
    }

    void showHome() {
        if (!invitation.isEmpty()) {
            String invite = invitation;
            invitation = "";
            together.invite(invite);
            return;
        }
        if (together.pendingLogin()) { together.dashboard(); return; }
        createPage(Page.HOME, null);
        home.render();
    }

    void pageJob(Runnable job) {
        if (catalogSearchTask != null) catalogSearchTask.cancel(true);
        catalogSearchTask = catalogSearch.submit(job);
    }

    private void showSaved() {
        createPage(Page.SAVED, "Merkliste");
        List<TvLibrary.Title> saved = new ArrayList<>();
        for (TvLibrary.Title item : library.titles()) if (library.isSaved(item)) saved.add(item);
        if (saved.isEmpty()) {
            margin(body, text("Gespeicherte Filme und Serien erscheinen hier.", 19, MUTED, false), 8);
            Button home = button("Mediathek öffnen", this::showHome);
            buttonRow(body, home);
            focus(home);
            return;
        }
        Button random = button("Zufällig auswählen", () ->
            openTitle(saved.get(new java.util.Random().nextInt(saved.size())), false, Page.SAVED));
        buttonRow(body, random);
        addCards(body, saved, Page.SAVED);
        restoreFocus(random);
    }

    void askSemantic() {
        prompt("KI-Suche · lokal auf diesem Gerät", "Wie Interstellar, auf Deutsch und unter zwei Stunden",
                semanticQuery, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES,
                value -> { semanticQuery = value; showSemantic(); });
    }

    private void showSemantic() {
        createPage(Page.SEMANTIC, "KI-Suche");
        margin(body, text("„" + semanticQuery + "“", 20, ACCENT, false), 6);
        Button edit = button("Frage ändern", this::askSemantic);
        buttonRow(body, edit, button("Klassische Suche", this::showSearch));
        focus(edit);
        TvLibrary source = library;
        String query = semanticQuery;
        runTask("Vergleiche Themen, Stimmung und Filter …", () -> {
            discovery.load(getApplicationContext());
            return discovery.search(query, source.titles());
        }, hits -> {
            if (!discovery.available()) {
                margin(body, text("Das lokale Modell ist nicht verfügbar. Die klassische Suche funktioniert weiterhin.",18,MUTED,false),14);
                return;
            }
            margin(body, text("Lokale Auswertung deiner Mediathek · Nur bestätigte Angaben erfüllen Sprach- und Zeitfilter.",
                    16,MUTED,false),10);
            if (hits.isEmpty()) margin(body, text("Kein passender Titel. Versuche weniger Einschränkungen oder die klassische Katalogsuche.",
                    19,TEXT,false),12);
            for (TvDiscovery.Hit hit : hits) {
                FrameLayout item = card(hit.title,Page.SEMANTIC,hit.reason,false);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1,dp(109));
                lp.topMargin = dp(8);
                body.addView(item, lp);
            }
            if (focusTag != null) restoreFocus(edit);
        });
    }

    private void showSearch() {
        createPage(Page.SEARCH, search.isEmpty() ? "Suche" : "Suche nach „" + search + "“");
        Button edit = button(search.isEmpty() ? "Film oder Serie suchen" : "Suchbegriff ändern", () -> prompt("Mediathek durchsuchen", "Film oder Serie",
            search, InputType.TYPE_CLASS_TEXT, value -> { search = value; showSearch(); }));
        buttonRow(body, edit, button("KI-Suche", this::askSemantic));
        TvLibrary source = library;
        String query = search.trim();
        List<TvLibrary.Title> matches = query.isEmpty() ? source.titles() : source.search(query);
        LinearLayout results = column();
        body.addView(results);
        addCards(results, matches, Page.SEARCH);
        if (!query.isEmpty() && source.hasCatalogIndexes()) {
            TextView status = text("Kataloge werden durchsucht …", 19, MUTED, false);
            status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            margin(body, status, 8);
            searchCatalogs(source, query, matches, results, status);
        } else if (matches.isEmpty()) {
            margin(body, text("Keine Treffer in deiner Mediathek.", 19, MUTED, false), 8);
        }
        restoreFocus(edit);
    }

    private void searchCatalogs(TvLibrary source, String query, List<TvLibrary.Title> local,
                                LinearLayout results, TextView status) {
        int request = pageToken;
        Set<String> shown = new HashSet<>();
        for (TvLibrary.Title title : local) shown.add(title.id);
        catalogSearchTask = catalogSearch.submit(() -> {
            try {
                List<TvLibrary.Title> extra = new ArrayList<>();
                for (TvLibrary.Title title : source.searchCatalogIndexes(query)) {
                    if (shown.add(title.id)) extra.add(title);
                }
                runOnUiThread(() -> {
                    if (request != pageToken || source != library || isDestroyed()) return;
                    addCards(results, extra, Page.SEARCH);
                    if (local.isEmpty() && extra.isEmpty()) status.setText("Keine Treffer in deinen Katalogen.");
                    else body.removeView(status);
                });
            } catch (IOException failure) {
                runOnUiThread(() -> {
                    if (request == pageToken && source == library && !isDestroyed()) {
                        String reason = failure.getMessage();
                        status.setText(reason == null ? "Katalogsuche gerade nicht verfügbar." : reason);
                    }
                });
            }
        });
    }

    void addCards(LinearLayout parent, List<TvLibrary.Title> titles, Page origin) {
        addCards(parent,titles,origin,0);
    }

    private void addCards(LinearLayout parent, List<TvLibrary.Title> titles, Page origin, int offset) {
        int columns = getResources().getConfiguration().screenWidthDp < 820 ? 2 : 3;
        int end = Math.min(titles.size(),offset+36);
        for (int start = offset; start < end; start += columns) {
            LinearLayout line = row();
            for (int i = 0; i < columns; i++) {
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(117), 1);
                lp.rightMargin = i + 1 < columns ? dp(10) : 0;
                int index = start + i;
                if (index >= titles.size()) {
                    line.addView(new View(this), lp);
                    continue;
                }
                line.addView(card(titles.get(index), origin, null, false), lp);
            }
            margin(parent, line, 9);
        }
        if (end < titles.size()) {
            Button more = button("Weitere Titel · " + end + " von " + titles.size(), () -> {});
            more.setOnClickListener(v -> {
                parent.removeView(more);
                int index = parent.getChildCount();
                addCards(parent,titles,origin,end);
                View first = parent.getChildAt(index);
                if (first instanceof ViewGroup) focus(((ViewGroup)first).getChildAt(0));
            });
            actionLine(parent,more);
        }
    }

    FrameLayout card(TvLibrary.Title title, Page origin, String note, boolean resume) {
        FrameLayout card = new FrameLayout(this);
        card.setPadding(dp(4), dp(4), dp(4), dp(4));
        focusBackground(card, SURFACE);
        card.setFocusable(true);
        card.setContentDescription(title.title + (title.isSeries ? ", Serie" : ", Film")
                + (note == null ? "" : ", " + note));
        card.setTag("title:" + title.id);
        card.setOnClickListener(view -> openTitle(title, resume, origin));
        LinearLayout content = row();
        content.setPadding(dp(6), dp(6), dp(8), dp(6));
        ImageView poster = new ImageView(this);
        poster.setImageResource(R.drawable.kinotix_icon);
        poster.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        content.addView(poster, new LinearLayout.LayoutParams(dp(59), -1));
        loadPoster(title.poster, poster);
        LinearLayout labels = column();
        labels.setPadding(dp(10), 0, 0, 0);
        TextView headline = text(title.title, 17, TEXT, true);
        headline.setMaxLines(2);
        headline.setEllipsize(android.text.TextUtils.TruncateAt.END);
        labels.addView(headline);
        String extra = (title.isSeries ? "Serie" : "Film") + (title.meta.year > 0 ? " · " + title.meta.year : "");
        TextView caption = text(note == null || note.isEmpty() ? extra : note, 14, MUTED, false);
        caption.setMaxLines(2);
        caption.setEllipsize(android.text.TextUtils.TruncateAt.END);
        margin(labels, caption, 4);
        TvLibrary.Progress progress = library.latest(title);
        if (progress != null && progress.durationMs > 0) {
            ProgressBar strip = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
            strip.setProgressTintList(android.content.res.ColorStateList.valueOf(ACCENT));
            strip.setMax(1000);
            strip.setProgress(progress.finished ? 1000 : (int)Math.max(0,Math.min(1000,progress.positionMs*1000/progress.durationMs)));
            strip.setContentDescription(progress.finished ? "Gesehen" : strip.getProgress()/10 + " Prozent gesehen");
            labels.addView(strip, new LinearLayout.LayoutParams(-1,dp(7)));
        }
        content.addView(labels, new LinearLayout.LayoutParams(0, -2, 1));
        card.addView(content, new FrameLayout.LayoutParams(-1,-1));
        previews.watch(card, title);
        return card;
    }

    View shelf(LinearLayout parent, String label, List<TvLibrary.Title> titles, Page origin,
               java.util.function.Function<TvLibrary.Title,String> note, boolean resume) {
        if (titles.isEmpty()) return null;
        margin(parent, text(label, 22, TEXT, true), 15);
        HorizontalScrollView strip = new HorizontalScrollView(this);
        strip.setHorizontalScrollBarEnabled(false);
        strip.setFocusable(false);
        strip.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
        LinearLayout cards = row();
        strip.addView(cards);
        int width = Math.max(225, Math.min(330, (getResources().getConfiguration().screenWidthDp - 92) / 3));
        for (TvLibrary.Title title : titles) {
            FrameLayout item = card(title, origin, note == null ? null : note.apply(title), resume);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(width), dp(119));
            lp.rightMargin = dp(9);
            cards.addView(item, lp);
        }
        margin(parent, strip, 7);
        return cards.getChildAt(0);
    }

    void loadPoster(String value, ImageView view) {
        if (value == null || !value.startsWith("https://")) return;
        Bitmap stored = images.get(value);
        if (stored != null) { displayPoster(view, stored); return; }
        artwork.execute(() -> {
            try {
                URL url = new URL(value);
                if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null) return;
                HttpURLConnection connection = (HttpURLConnection)url.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(4000);
                connection.setReadTimeout(4000);
                byte[] bytes;
                try {
                    if (connection.getResponseCode() != 200) return;
                    try (InputStream input = connection.getInputStream()) { bytes = read(input, POSTER_LIMIT); }
                } finally { connection.disconnect(); }
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                if (options.outWidth < 1 || options.outHeight < 1
                        || options.outWidth > 10000 || options.outHeight > 10000) return;
                options.inJustDecodeBounds = false;
                options.inSampleSize = 1;
                while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 600) {
                    options.inSampleSize *= 2;
                }
                Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                if (image != null) {
                    images.put(value, image);
                    runOnUiThread(() -> { if (view.isAttachedToWindow()) displayPoster(view, image); });
                }
            } catch (IOException | RuntimeException ignored) { }
        });
    }

    private void displayPoster(ImageView view, Bitmap image) {
        view.setScaleType(ImageView.ScaleType.CENTER_CROP);
        view.setImageBitmap(image);
        if (view == detailPoster && page == Page.DETAIL && detail != null) {
            palette.apply(detail.poster, image, screen, detailCaption);
        }
    }

    void openTitle(TvLibrary.Title title, boolean resume, Page origin) {
        openTitle(title,resume,origin,0,0);
    }

    void openTitle(TvLibrary.Title title, boolean resume, Page origin, int targetSeason, int targetEpisode) {
        focusTag = "title:" + title.id;
        if (origin == Page.DETAIL && detail != null) {
            if (detailBack.size() >= 10) detailBack.removeFirst();
            detailBack.addLast(detail);
        } else {
            detailBack.clear();
            returnPage = origin;
        }
        detail = title;
        season = 1;
        TvLibrary source = library;
        createPage(Page.DETAIL, title.title);
        runTask("Titel wird geladen …", () -> source.details(title), value -> {
            detail = value;
            TvLibrary.Progress latest = library.latest(value);
            if (latest != null) season = latest.season;
            if (targetSeason > 0) season = targetSeason;
            showDetail();
            if (targetSeason > 0) {
                for (TvLibrary.Episode e : value.episodes) if (e.season == targetSeason && e.episode == targetEpisode) {
                    startEpisode(e);
                    return;
                }
                showError("Die ausgewählte Folge ist aktuell nicht mehr im Katalog verfügbar.");
            } else if (resume && latest != null) {
                for (TvLibrary.Episode episode : detail.episodes) {
                    if (episode.season == latest.season && episode.episode == latest.episode) {
                        startEpisode(episode);
                        break;
                    }
                }
            }
        });
    }

    private void showDetail() {
        if (detail == null) { showHome(); return; }
        createPage(Page.DETAIL, null);
        LinearLayout hero = row();
        detailPoster = new ImageView(this);
        if (detail.poster != null && detail.poster.startsWith("https://")) {
            detailPoster.setImageResource(R.drawable.kinotix_icon);
            detailPoster.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            LinearLayout.LayoutParams cover = new LinearLayout.LayoutParams(dp(91), dp(136));
            cover.rightMargin = dp(18);
            hero.addView(detailPoster, cover);
        }
        LinearLayout copy = column();
        TextView titleLabel = text(detail.title, 27, TEXT, true);
        titleLabel.setMaxLines(2);
        titleLabel.setEllipsize(android.text.TextUtils.TruncateAt.END);
        copy.addView(titleLabel);
        String facts = (detail.isSeries ? "Serie" : "Film")
                + (detail.meta.year > 0 ? "  ·  " + detail.meta.year : "")
                + (detail.meta.minutes > 0 ? "  ·  " + detail.meta.minutes + " Min." : "")
                + (detail.meta.genres.isEmpty() ? "" : "  ·  " + android.text.TextUtils.join(" · ", detail.meta.genres));
        detailCaption = text(facts, 16, ACCENT, true);
        detailCaption.setMaxLines(2);
        margin(copy, detailCaption, 5);
        if (detail.description != null && !detail.description.isEmpty()) {
            TextView description = text(detail.description, 17, MUTED, false);
            description.setMaxLines(3);
            description.setEllipsize(android.text.TextUtils.TruncateAt.END);
            margin(copy, description, 6);
        }
        hero.addView(copy, new LinearLayout.LayoutParams(0,-2,1));
        margin(body, hero, 0);
        loadPoster(detail.poster, detailPoster);
        Button save = button(library.isSaved(detail) ? "Aus Merkliste entfernen" : "Merken", () -> {
            library.toggleSaved(detail);
            showDetail();
        });
        List<Integer> seasons = new ArrayList<>();
        for (TvLibrary.Episode episode : detail.episodes) {
            if (!seasons.contains(episode.season)) seasons.add(episode.season);
        }
        if (!seasons.contains(season) && !seasons.isEmpty()) season = seasons.get(0);
        Button back = button("Zurück", this::backFromDetail);
        Button watch = button("Together", () -> together.startTitle(detail, season));
        if (detail.isSeries && seasons.size() > 1) {
            Button select = button("Staffel " + season, () -> {
                String[] labels = new String[seasons.size()];
                for (int i = 0; i < labels.length; i++) labels[i] = "Staffel " + seasons.get(i);
                new AlertDialog.Builder(this).setTitle("Staffel auswählen")
                    .setItems(labels, (dialog, index) -> { season = seasons.get(index); showDetail(); }).show();
            });
            buttonRow(body, back, save, watch, select);
        } else {
            buttonRow(body, back, save, watch);
        }
        Button first = null;
        for (TvLibrary.Episode episode : detail.episodes) {
            if (detail.isSeries && episode.season != season) continue;
            TvLibrary.Progress resume = library.progress(episode);
            String label = detail.isSeries ? "Folge " + episode.episode : "Abspielen";
            if (resume != null && resume.positionMs > 0 && !resume.finished) {
                label = (detail.isSeries ? label : "Fortsetzen") + " · " + time(resume.positionMs);
            } else if (resume != null && resume.finished && detail.isSeries) {
                label += " · Gesehen";
            }
            Button play = button(label, () -> startEpisode(episode));
            if (first == null) first = play;
            actionLine(body, play);
        }
        if (first == null) {
            margin(body, text("Keine abspielbaren Videos gefunden.", 19, MUTED, false), 10);
        }
        TvLibrary.Title title = detail;
        TvLibrary source = library;
        if (title.meta.conflicted) {
            margin(body, text(TvMeta.CONFLICT_MESSAGE, 18, MUTED, false), 10);
        }
        if (!title.isSeries && !title.fromCatalog() && !title.meta.named) {
            actionLine(body, button("Titel festlegen · für Together, Matching und Reisen",() ->
                    prompt("Eindeutiger Titel · nur Filmtitel und Jahr", "Filmtitel (2024)", "",
                            InputType.TYPE_CLASS_TEXT, label -> runTask("Titel wird gespeichert …",
                                    () -> source.nameVideo(title,label), updated -> { detail = updated; showDetail(); }))));
        }
        if (!title.isSeries && !title.meta.conflicted) recommendations(source, title);
        Button remove = button("Aus Mediathek entfernen", () -> new AlertDialog.Builder(this)
            .setTitle("Titel aus Mediathek entfernen?").setMessage(title.title)
            .setNegativeButton("Abbrechen", null)
            .setPositiveButton("Entfernen", (dialog, which) -> runTask("Titel wird entfernt …", () -> {
                source.remove(title);
                return true;
            }, result -> {
                sync.changed();
                backFromDetail();
            })).show());
        actionLine(body, remove);
        focus(first != null ? first : back);
    }

    private void recommendations(TvLibrary source, TvLibrary.Title title) {
        LinearLayout results = column();
        body.addView(results);
        int token = pageToken;
        catalogSearchTask = catalogSearch.submit(() -> {
            discovery.load(getApplicationContext());
            for (int pass = 0; pass < 2; pass++) {
                if (Thread.currentThread().isInterrupted()) return;
                if (pass == 1 && !discovery.findParts(source,title)) return;
                TvDiscovery.Related matches = discovery.related(title,source.titles());
                runOnUiThread(() -> {
                    if (isDestroyed() || page != Page.DETAIL || pageToken != token || source != library || detail != title) return;
                    View focused = results.findFocus();
                    Object tag = focused == null ? null : focused.getTag();
                    results.removeAllViews();
                    shelf(results,"Weitere Teile",matches.parts,Page.DETAIL,item ->
                            (item.meta.part > 0 ? "Teil " + item.meta.part : "Film")
                                    + (item.meta.year > 0 ? " · " + item.meta.year : ""),false);
                    shelf(results,"Das könnte dir auch gefallen",matches.suggestions,Page.DETAIL,null,false);
                    if (matches.suggestions.isEmpty()) margin(results,text("Noch keine weiteren passenden Filme in der Mediathek.",
                            16,MUTED,false),12);
                    if (tag != null) {
                        View replacement = results.findViewWithTag(tag);
                        if (replacement != null) focus(replacement);
                    }
                });
            }
        });
    }

    private void backFromDetail() {
        if (!detailBack.isEmpty()) {
            detail = detailBack.removeLast();
            showDetail();
        } else if (returnPage == Page.SAVED) showSaved();
        else if (returnPage == Page.SEMANTIC) showSemantic();
        else if (returnPage == Page.SEARCH) showSearch();
        else showHome();
    }

    private void startEpisode(TvLibrary.Episode episode) {
        TvLibrary.Title title = detail;
        TvLibrary sourceLibrary = library;
        runTask("Video wird vorbereitet …", () -> sourceLibrary.resolve(title, episode),
                resolved -> openResolved(title, resolved, false));
    }

    void openResolved(TvLibrary.Title title, TvLibrary.Episode resolved, boolean inRoom) {
            detail = title;
            season = resolved.season;
            quality = new TvQuality(library, title, resolved);
            List<Choice> available = quality.choices;
            if (available.isEmpty()) { showError("Für diese Auswahl wurde kein direkt abspielbarer Videostream gefunden."); return; }
            playingEpisode = resolved;
            history = TvHistory.enabled(library.options()) ? new TvHistory.Session(library,title,resolved) : null;
            sync.setActiveEpisode(resolved.id);
            choices = available;
            tried.clear();
            lastPosition = 0;
            lastDuration = 0;
            savedAt = 0;
            TvLibrary.Progress prior = inRoom ? null : library.progress(resolved);
            if (prior != null && !prior.finished) {
                lastPosition = prior.positionMs;
                lastDuration = prior.durationMs;
            }
            mountPlayer();
            playChoice(0, lastPosition, !inRoom);
    }

    private void mountPlayer() {
        previews.stop();
        if (catalogSearchTask != null) catalogSearchTask.cancel(true);
        pageToken++;
        page = Page.PLAYER;
        player = new TvPlayer(this, new TvPlayer.Listener() {
            @Override public void onProgress(long position, long duration, boolean finished) {
                if (playingEpisode == null || duration <= 0 || !together.recordingAllowed()) return;
                lastPosition = Math.max(0, position);
                lastDuration = duration;
                long now = SystemClock.elapsedRealtime();
                if (finished || now - savedAt >= 1500 || player == null || !player.isPlaying()) {
                    library.saveProgress(playingEpisode, lastPosition, lastDuration, finished);
                    sync.changed();
                    savedAt = now;
                }
            }
            @Override public void onBack() { closePlayer(); }
            @Override public void onReady(long durationMs) {
                if (quality == null || choices.isEmpty()) return;
                if (together.active() && !player.hasVideoTrack()) {
                    player.discardSource();
                    failedChoice("Diese Quelle hat keine bestätigte Videospur.");
                    return;
                }
                int restore = quality.ready(durationMs);
                if (restore >= 0) {
                    player.discardSource();
                    playChoice(restore, lastPosition, playWhenReady);
                    return;
                }
                if (together.active()) together.prepared(durationMs, choices.get(choiceIndex).edition);
            }
            @Override public void onBuffering(boolean waiting) {
                if (waiting && history != null) history.stop();
                if (quality != null) quality.buffer(waiting);
                together.onBuffer(waiting);
            }
            @Override public void onFirstFrame() { if (quality != null) quality.frame(); }
            @Override public void onSeek() {
                if (history != null) history.stop();
                if (quality != null) quality.resetSampling();
            }
            @Override public void onBufferProgress(int percent) { if (quality != null) quality.progress(percent); }
            @Override public boolean onUserCommand(String op, long positionMs) {
                return together.command(op, positionMs);
            }
            @Override public void onPlaybackChanged(boolean play) {
                if (history != null && player != null) {
                    history.tick(player.getPositionMs(),foreground && player.actuallyPlaying() && together.recordingAllowed());
                    if (!play) history.stop();
                }
                playWhenReady = play;
                if (quality != null) quality.playing(play);
            }
            @Override public void onComplete() {
                if (history != null) {
                    if (player != null && foreground) history.tick(player.duration(),together.recordingAllowed());
                    history.stop();
                }
                playbackFinished();
            }
            @Override public void onError(String message) { failedChoice(message); }
            @Override public void onOptions() { showPlayerOptions(); }
            @Override public void onNext() { playNext(); }
            @Override public void onPositionChanged(long position, long duration) {
                if (player == null || playingEpisode == null || choices.isEmpty()) return;
                if (history != null) history.tick(position,foreground && player.actuallyPlaying() && together.recordingAllowed());
                showSkipAction(position, duration);
                if (quality == null || !foreground || !player.isPlaying()) return;
                int next = quality.evaluate(position, duration, player.actuallyPlaying(), player.waitingMs() > 0);
                if (next >= 0) {
                    lastPosition = position;
                    playChoice(next, position, true);
                }
            }
        });
        setContentView(player);
        player.setOptionsAvailable(true);
        player.setNextEpisodeAvailable(nextEpisode() != null);
        player.requestFocus();
        enterImmersive();
    }

    private void playChoice(int index, long position, boolean autoplay) {
        if (quality == null || index < 0 || index >= choices.size()) return;
        if (history != null) history.stop();
        quality.finish(false);
        quality.begin(index);
        choiceIndex = index;
        playWhenReady = autoplay;
        tried.add(index);
        TvLibrary.Episode item = playingEpisode;
        String label = detail.title + (detail.isSeries ? " · S" + item.season + " F" + item.episode : "");
        together.reloading();
        player.play(label, choices.get(index).variant.url, position, autoplay && !together.active());
    }

    private void failedChoice(String message) {
        if (quality == null || choices.isEmpty()) return;
        int previous = quality.undo();
        if (previous >= 0) { playChoice(previous, lastPosition, foreground && playWhenReady); return; }
        quality.finish(true);
        Choice current = choices.get(choiceIndex);
        for (int i = 0; i < choices.size(); i++) {
            Choice next = choices.get(i);
            if (!tried.contains(i) && next.sameVersion(current)
                    && (quality.automatic() || next.variant.height == current.variant.height)) {
                playChoice(i, lastPosition, foreground && playWhenReady);
                return;
            }
        }
        if (together.active()) together.missing(message);
        else showError(message);
    }

    private void showSkipAction(long position, long duration) {
        TvLibrary.Variant variant = choices.get(choiceIndex).variant;
        String[] keys = {"recap", "intro", "outro"};
        String[] labels = {"Rückblick überspringen", "Intro überspringen", "Abspann überspringen"};
        for (int i = 0; i < keys.length; i++) {
            TvLibrary.Segment marker = variant.segments.get(keys[i]);
            if (marker == null) marker = playingEpisode.segments.get(keys[i]);
            if (marker == null || position < marker.startMs || position >= marker.endMs) continue;
            long target = marker.endMs;
            if (i == 2) {
                TvLibrary.Segment credits = variant.segments.get("post_credits");
                if (credits == null) credits = playingEpisode.segments.get("post_credits");
                if (credits != null && credits.startMs > position && credits.startMs < target) target = credits.startMs;
                if (credits != null && position >= credits.startMs && position < credits.endMs) break;
            }
            player.setSkipAction(labels[i], duration > 0 ? Math.min(duration, target) : target);
            return;
        }
        player.setSkipAction(null, -1);
    }

    private TvLibrary.Episode nextEpisode() {
        if (detail == null || playingEpisode == null) return null;
        for (int i = 0; i + 1 < detail.episodes.size(); i++) {
            if (detail.episodes.get(i).id.equals(playingEpisode.id)) return detail.episodes.get(i + 1);
        }
        return null;
    }

    private void playbackFinished() {
        if (together.active()) {
            together.ended(detail, nextEpisode(), !sleepAfterEpisode && foreground && prefs().getBoolean("autoplay", true));
            sleepAfterEpisode = false;
            return;
        }
        if (sleepAfterEpisode) {
            sleepAfterEpisode = false;
            return;
        }
        if (!foreground || nextEpisode() == null || !prefs().getBoolean("autoplay", true)) return;
        nextEpisodeJob = this::playNext;
        nextEpisodeDialog = new AlertDialog.Builder(this)
            .setTitle("Nächste Folge")
            .setMessage("Die nächste Folge startet in 5 Sekunden.")
            .setNegativeButton("Abbrechen", (dialog, which) -> cancelNextEpisode())
            .setPositiveButton("Jetzt abspielen", (dialog, which) -> playNext())
            .setOnCancelListener(dialog -> cancelNextEpisode())
            .show();
        handler.postDelayed(nextEpisodeJob, 5000);
    }

    private void cancelNextEpisode() {
        if (nextEpisodeJob != null) handler.removeCallbacks(nextEpisodeJob);
        nextEpisodeJob = null;
        if (nextEpisodeDialog != null) nextEpisodeDialog.dismiss();
        nextEpisodeDialog = null;
    }

    private void playNext() {
        TvLibrary.Episode next = nextEpisode();
        if (next == null) return;
        if (together.active()) { together.change(detail, next); return; }
        closePlayer();
        season = next.season;
        showDetail();
        startEpisode(next);
    }

    private void closePlayer() {
        if (together.active()) { together.back(); return; }
        releasePlayer();
        showDetail();
    }

    void releasePlayer() {
        cancelNextEpisode();
        TvPlayer previous = player;
        if (history != null) {
            if (previous != null) history.tick(previous.getPositionMs(),foreground && previous.actuallyPlaying() && together.recordingAllowed());
            history.stop();
            history = null;
            sync.changed();
        }
        player = null;
        if (previous != null) previous.release();
        if (quality != null) quality.finish(false);
        quality = null;
        playingEpisode = null;
        sync.setActiveEpisode(null);
        choices = Collections.emptyList();
    }

    private void showPlayerOptions() {
        List<String> labels = new ArrayList<>();
        if (together.active()) labels.add("Together · Raum und Steuerung");
        labels.add("Quelle und Qualität");
        if (player.hasAudioTracks()) labels.add("Tonspur");
        if (player.hasSubtitles()) labels.add("Untertitel");
        labels.add("Schlaftimer");
        new AlertDialog.Builder(this).setTitle("Wiedergabe")
            .setItems(labels.toArray(new String[0]), (dialog, index) -> {
                if (player == null) return;
                String label = labels.get(index);
                if (label.startsWith("Together")) together.info();
                else if ("Quelle und Qualität".equals(label)) showChoices();
                else if ("Tonspur".equals(label)) player.showAudioTracks();
                else if ("Untertitel".equals(label)) player.showSubtitles();
                else showSleepTimer();
            }).show();
    }

    private void showChoices() {
        if (quality == null || choices.isEmpty()) return;
        TvQuality opened = quality;
        String[] labels = new String[choices.size() + 1];
        labels[0] = "Automatisch · " + choices.get(choiceIndex).label();
        for (int i = 0; i < choices.size(); i++) labels[i + 1] = choices.get(i).label();
        new AlertDialog.Builder(this).setTitle("Quelle und Qualität")
            .setSingleChoiceItems(labels, quality.automatic() ? 0 : choiceIndex + 1, (dialog, which) -> {
                dialog.dismiss();
                if (player == null || quality != opened) return;
                int index = which - 1;
                quality.choose(index);
                if (index < 0 || index == choiceIndex && player.ready()) return;
                long at = player.ready() ? player.getPositionMs() : lastPosition;
                boolean autoplay = player.ready() ? player.isPlaying() : playWhenReady;
                tried.clear();
                playChoice(index, at, autoplay);
            }).show();
    }

    private void showSleepTimer() {
        String current = sleepAfterEpisode ? "Nach dieser Folge" : sleepEnd > 0
            ? "Noch " + Math.max(1, (sleepEnd - SystemClock.elapsedRealtime() + 59999) / 60000) + " Min." : "Aus";
        String[] labels = {"Aus", "15 Minuten", "30 Minuten", "45 Minuten", "Nach diesem Video"};
        new AlertDialog.Builder(this).setTitle("Schlaftimer · " + current).setItems(labels, (dialog, index) -> {
            handler.removeCallbacks(sleepJob);
            sleepEnd = 0;
            sleepAfterEpisode = index == 4;
            if (index >= 1 && index <= 3) {
                long delay = index * 15L * 60000L;
                sleepEnd = SystemClock.elapsedRealtime() + delay;
                handler.postDelayed(sleepJob, delay);
            }
        }).show();
    }

    void addSource() {
        String[] options = {"Webadresse eingeben", "Datei auswählen"};
        new AlertDialog.Builder(this).setTitle("Quelle hinzufügen").setItems(options, (dialog, which) -> {
            if (which == 0) prompt("Video- oder Katalogadresse", "https://…", "",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI, value -> {
                    TvLibrary destination = library;
                    runTask("Quelle wird geprüft …", () -> destination.importUrl(value), result -> {
                        sync.now();
                        showHome();
                    });
                });
            else pickFile();
        }).show();
    }

    private void pickFile() {
        Intent select = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        select.addCategory(Intent.CATEGORY_OPENABLE);
        select.setType("*/*");
        select.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*", "application/json", "application/vnd.kinotix.catalog+json"});
        select.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            fileLibrary = library;
            startActivityForResult(select, PICK_FILE);
        } catch (ActivityNotFoundException error) {
            fileLibrary = null;
            showError("Auf diesem Fire TV ist keine Dateiauswahl verfügbar. Füge die Quelle als HTTPS-Adresse hinzu.");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE) return;
        TvLibrary destination = fileLibrary;
        fileLibrary = null;
        if (result != RESULT_OK || data == null || data.getData() == null || destination != library) return;
        Uri uri = data.getData();
        String type = getContentResolver().getType(uri);
        String name = "Lokales Video";
        try (android.database.Cursor cursor = getContentResolver().query(uri,
                new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) name = cursor.getString(0);
        } catch (RuntimeException ignored) { }
        if ((type != null && type.contains("json")) || name.toLowerCase(Locale.ROOT).endsWith(".json")) {
            runTask("Datei wird gelesen …", () -> {
                try (InputStream input = getContentResolver().openInputStream(uri)) {
                    if (input == null) throw new IOException("Die Datei konnte nicht geöffnet werden.");
                    return destination.importJson(new String(read(input, 2 * 1024 * 1024), StandardCharsets.UTF_8));
                }
            }, imported -> { sync.now(); showHome(); });
        } else {
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                library.addFile(uri.toString(), name);
                sync.now();
                showHome();
            } catch (Exception error) {
                showError("Der Zugriff auf das Video lässt sich auf diesem Gerät nicht speichern.");
            }
        }
    }

    private void showSources() {
        createPage(Page.SOURCES, "Kataloge");
        TvLibrary source = library;
        Button add = button("Quelle hinzufügen", this::addSource);
        buttonRow(body, add, button("Zurück", this::showSettings));
        for (TvLibrary.Catalog catalog : library.catalogs()) {
            Button item = button(catalog.name, () -> new AlertDialog.Builder(this).setTitle(catalog.name)
                .setItems(new String[]{"Katalog aktualisieren", "Katalog entfernen"}, (dialog, which) -> {
                    if (which == 0) runTask("Katalog wird aktualisiert …", () -> source.refresh(catalog), value -> showSources());
                    else new AlertDialog.Builder(this).setTitle("Katalog entfernen?")
                        .setMessage(catalog.name).setNegativeButton("Abbrechen", null)
                        .setPositiveButton("Entfernen", (confirm, action) -> runTask("Katalog wird entfernt …", () -> {
                            source.removeCatalog(catalog);
                            return true;
                        }, value -> { sync.changed(); showSources(); })).show();
                }).show());
            actionLine(body, item);
        }
        focus(add);
    }

    void showProfiles() {
        createPage(Page.PROFILES, "Profile");
        Button add = button("Profil hinzufügen", () -> prompt("Neues Profil", "Name", "",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS, value -> {
                try {
                    library.addProfile(value);
                    showHome();
                } catch (RuntimeException error) { showError(error.getMessage()); }
            }));
        buttonRow(body, add, button("Zurück", this::showSettings));
        Button active = null;
        for (String name : library.profiles()) {
            boolean selected = name.equals(library.activeProfile());
            Button profile = button(name + (selected ? " · Aktiv" : ""), () -> {
                library.selectProfile(name);
                showHome();
            });
            actionLine(body, profile);
            if (selected) active = profile;
        }
        focus(active != null ? active : add);
    }

    private void showSettings() {
        createPage(Page.SETTINGS, "Einstellungen");
        Button profiles = button("Profil · " + library.activeProfile(), this::showProfiles);
        actionLine(body, profiles);
        actionLine(body, button("Google-Konto", this::showAccount));
        actionLine(body, button("Kataloge", this::showSources));
        actionLine(body, button("Startseite anpassen", home::customize));
        updateAutoplayButton();
        toggleSetting("Trailer bei Fokus automatisch", "preview.auto", true);
        actionLine(body,button("Reisemodus",trip::open));
        actionLine(body,button("KinoTix Wrapped",wrapped::open));
        toggleSetting("Statistik für dieses Profil",TvHistory.ENABLED,true);
        margin(body, text("Software-Updates", 24, TEXT, true), 24);
        updateReport = text("", 18, MUTED, false);
        updateReport.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        margin(body, updateReport, 5);
        updateProgress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        updateProgress.setMax(100);
        margin(body, updateProgress, 6);
        updateButton = button("Jetzt prüfen", () -> {
            switch (updates.state().phase) {
                case READY: updates.install(); break;
                case AVAILABLE: updates.download(); break;
                default: updates.check(); break;
            }
        });
        actionLine(body, updateButton);
        renderUpdate(updates.state());
        focus(profiles);
    }

    private void onAccount(TvAccount.State state) {
        String owner = state.connected ? state.id : null;
        if (!Objects.equals(owner, accountId)) {
            together.accountChanged();
            if (player != null) releasePlayer();
            accountId = owner;
            detailBack.clear();
            focusTag = null;
            detail = null;
            search = semanticQuery = "";
            syncedAt = 0;
            syncIssue = "";
            library = owner == null ? guestLibrary : new TvLibrary(this, owner);
            sync.bind(owner, library);
            if (together.pendingLogin()) together.dashboard();
            else if (page == Page.ACCOUNT) showAccount();
            else if (page != Page.INTRO) showHome();
        } else if (page == Page.ACCOUNT) showAccount();
    }

    private void onSync(String owner, boolean changed, long lastSyncMs, String issue) {
        if (!Objects.equals(owner, accountId)) return;
        syncedAt = lastSyncMs;
        syncIssue = issue;
        if (syncReport != null) syncReport.setText(syncMessage());
        if (page == Page.TRIP) trip.refreshStatus();
        if (changed && page == Page.HOME) {
            View focused = getCurrentFocus();
            if (focused != null && focused.getTag() instanceof String) focusTag = (String)focused.getTag();
            showHome();
        }
    }

    void showAccount() {
        createPage(Page.ACCOUNT, "Google-Konto");
        TvAccount.State state = account.state();
        Button back = button("Zurück", this::showSettings);
        Button first = back;
        if (state.awaitingConfirmation) {
            margin(body, text(state.email, 22, TEXT, true), 8);
            Button confirm = button("Mit diesem Konto verbinden", account::confirmSignIn);
            buttonRow(body, confirm, button("Abbrechen", account::cancelSignIn));
            first = confirm;
        } else if (state.connected) {
            margin(body, text(state.email, 20, TEXT, true), 4);
            syncReport = text(syncMessage(), 18, MUTED, false);
            syncReport.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            margin(body, syncReport, 8);
            Button refresh = button("Jetzt synchronisieren", () -> {
                syncReport.setText("Synchronisiere …");
                sync.now();
            });
            Button signOut = button("Abmelden", account::signOut);
            signOut.setEnabled(!state.signingOut);
            refresh.setEnabled(!state.signingOut);
            buttonRow(body, back, refresh, signOut);
            if (library.canActivateExistingMediaSync() && !state.signingOut) {
                Button adopt = button("Vorhandene Videolinks ins Konto übernehmen", () -> {
                    TvLibrary destination = library;
                    runTask("Videolinks werden übernommen …", destination::activateExistingMediaSync, result -> {
                        sync.now();
                        showAccount();
                    });
                });
                actionLine(body, adopt);
            }
            if (!guestLibrary.catalogs().isEmpty() && !state.signingOut) {
                Button copy = button("Lokale Kataloge ins Konto übernehmen", () -> {
                    TvLibrary destination = library;
                    runTask("Kataloge werden übernommen …", () -> destination.copyGuestCatalogs(guestLibrary), result -> {
                        sync.now();
                        showAccount();
                    });
                });
                actionLine(body, copy);
            }
            first = refresh.isEnabled() ? refresh : back;
        } else {
            margin(body, text("Kataloge, Videolinks und Wiedergabestand von Mein Profil zwischen deinen Geräten synchronisieren.",
                18, MUTED, false), 5);
            if (state.signingIn) {
                if (state.qrUrl != null) showSignInCode(state.qrUrl);
                Button cancel = button("Anmeldung abbrechen", account::cancelSignIn);
                buttonRow(body, back, cancel);
                first = cancel;
            } else {
                boolean ready = state.configured && !state.restoring && !state.signingOut;
                Button phone = button("Mit Handy anmelden", account::signInQr);
                Button browser = button("Im TV-Browser anmelden", account::signIn);
                phone.setEnabled(ready);
                browser.setEnabled(ready);
                buttonRow(body, back, phone, browser);
                if (ready) first = phone;
            }
        }
        if (state.message != null && !state.message.isEmpty()) {
            TextView notice = text(state.message, 18, MUTED, false);
            notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            margin(body, notice, 10);
        }
        focus(first);
    }

    private void showSignInCode(String url) {
        int size = dp(248);
        try {
            BitMatrix qr = new QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, size, size);
            int width = qr.getWidth();
            int height = qr.getHeight();
            int[] pixels = new int[width * height];
            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) pixels[y * width + x] = qr.get(x, y) ? Color.BLACK : Color.WHITE;
            }
            ImageView code = new ImageView(this);
            code.setImageBitmap(Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888));
            code.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            code.setContentDescription("QR-Code für die KinoTix-Anmeldung");
            LinearLayout panel = row();
            panel.addView(code, new LinearLayout.LayoutParams(size, size));
            LinearLayout instructions = column();
            instructions.setPadding(dp(24), 0, dp(16), 0);
            instructions.addView(text("QR-Code mit dem Handy scannen", 23, TEXT, true));
            margin(instructions, text("Melde dich auf dem Handy bei Google an und bestätige danach das Konto am Fernseher.",
                18, MUTED, false), 10);
            panel.addView(instructions, new LinearLayout.LayoutParams(0, -2, 1));
            margin(body, panel, 16);
        } catch (WriterException error) {
            margin(body, text("Der QR-Code konnte nicht angezeigt werden. Starte die Anmeldung erneut.", 18, MUTED, false), 12);
        }
    }

    private String syncMessage() {
        if (!syncIssue.isEmpty()) return syncIssue;
        if (syncedAt <= 0) return "Synchronisiere …";
        return "Zuletzt synchronisiert um " + android.text.format.DateFormat.getTimeFormat(this)
            .format(new java.util.Date(syncedAt));
    }

    void toggleSetting(String label, String key, boolean defaultValue) {
        android.content.SharedPreferences profile = library.options();
        Button choice = button(label + " · " + (profile.getBoolean(key, defaultValue) ? "An" : "Aus"), () -> { });
        choice.setOnClickListener(view -> {
            boolean next = !profile.getBoolean(key, defaultValue);
            profile.edit().putBoolean(key, next).apply();
            choice.setText(label + " · " + (next ? "An" : "Aus"));
            if (!next && key.equals("preview.auto")) previews.stop();
            if (key.equals(TvHistory.ENABLED)) sync.changed();
        });
        actionLine(body, choice);
    }

    private void updateAutoplayButton() {
        boolean enabled = prefs().getBoolean("autoplay", true);
        Button choice = button("Nächste Folge automatisch · " + (enabled ? "An" : "Aus"), () -> { });
        choice.setOnClickListener(view -> {
            boolean next = !prefs().getBoolean("autoplay", true);
            prefs().edit().putBoolean("autoplay", next).apply();
            choice.setText("Nächste Folge automatisch · " + (next ? "An" : "Aus"));
        });
        actionLine(body, choice);
    }

    private void renderUpdate(TvUpdates.State state) {
        if (updateButton != null && page == Page.SETTINGS) {
            updateReport.setText(version() + " · " + state.message);
            boolean busy = state.phase == TvUpdates.Phase.CHECKING || state.phase == TvUpdates.Phase.DOWNLOADING;
            updateProgress.setVisibility(state.phase == TvUpdates.Phase.DOWNLOADING ? View.VISIBLE : View.GONE);
            updateProgress.setProgress(state.percent);
            updateButton.setEnabled(!busy);
            if (state.phase == TvUpdates.Phase.READY) updateButton.setText("Update installieren");
            else if (state.phase == TvUpdates.Phase.AVAILABLE) updateButton.setText("Update herunterladen");
            else updateButton.setText("Jetzt prüfen");
        }
        if (state.phase == TvUpdates.Phase.AVAILABLE && state.version != null && !state.version.equals(downloadedVersion)) {
            downloadedVersion = state.version;
            updates.download();
        }
    }

    private String version() {
        try { return "Version " + getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (android.content.pm.PackageManager.NameNotFoundException ignored) { return "KinoTix"; }
    }

    private android.content.SharedPreferences prefs() {
        return getSharedPreferences("tv-settings", MODE_PRIVATE);
    }

    void prompt(String title, String hint, String initial, int type, Result<String> result) {
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setInputType(type);
        field.setImeOptions(EditorInfo.IME_ACTION_DONE);
        field.setText(initial);
        field.setHint(hint);
        LinearLayout padding = column();
        padding.setPadding(dp(22), dp(5), dp(22), 0);
        padding.addView(field);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(title).setView(padding)
            .setNegativeButton("Abbrechen", null).setPositiveButton("Weiter", null).create();
        Runnable submit = () -> {
            String value = field.getText().toString().trim();
            if (!value.isEmpty()) { dialog.dismiss(); result.accept(value); }
            else field.setError("Bitte gib einen Wert ein.");
        };
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> submit.run());
            field.requestFocus();
            if (dialog.getWindow() != null) dialog.getWindow()
                .setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        });
        field.setOnEditorActionListener((view, action, event) -> {
            if (event != null && (event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                    || event.getKeyCode() == KeyEvent.KEYCODE_NUMPAD_ENTER)) {
                if (event.getAction() == KeyEvent.ACTION_UP) submit.run();
                return true;
            }
            if (action == EditorInfo.IME_ACTION_DONE) { submit.run(); return true; }
            return false;
        });
        dialog.show();
    }

    <T> void runTask(String message, Task<T> task, Result<T> complete) {
        int token = ++pageToken;
        TextView status = text(message, 18, ACCENT, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        margin(body, status, 12);
        worker.execute(() -> {
            try {
                T result = task.run();
                runOnUiThread(() -> {
                    status.setVisibility(View.GONE);
                    if (token == pageToken && !isDestroyed() && !isFinishing()) complete.accept(result);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    status.setVisibility(View.GONE);
                    if (token == pageToken && !isDestroyed() && !isFinishing()) showError(error.getMessage());
                });
            }
        });
    }

    void showError(String message) {
        new AlertDialog.Builder(this).setTitle("KinoTix")
            .setMessage(message == null || message.trim().isEmpty() ? "Die Aktion konnte nicht abgeschlossen werden." : message)
            .setPositiveButton("OK", null).show();
    }

    void focus(View view) { view.post(view::requestFocus); }

    void restoreFocus(View fallback) {
        View previous = focusTag == null ? null : body.findViewWithTag(focusTag);
        focusTag = null;
        focus(previous == null ? fallback : previous);
    }

    private static byte[] read(InputStream input, int maximum) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int count; (count = input.read(buffer)) != -1;) {
            if (out.size() + count > maximum) throw new IOException("Die Datei ist zu groß.");
            out.write(buffer, 0, count);
        }
        return out.toByteArray();
    }

    static String time(long ms) {
        long seconds = Math.max(0, ms) / 1000;
        return String.format(Locale.GERMAN, "%d:%02d", seconds / 60, seconds % 60);
    }
}
