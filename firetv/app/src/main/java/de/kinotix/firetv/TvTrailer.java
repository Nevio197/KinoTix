package de.kinotix.firetv;

import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.SurfaceTexture;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewTreeObserver;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;

import static de.kinotix.firetv.TvJson.string;

/** A single muted, independent preview. This player has no progress or analytics callbacks. */
final class TvTrailer implements AutoCloseable, TextureView.SurfaceTextureListener {
    private static final Pattern PAGE = Pattern.compile("^https://www\\.videobuster\\.de/trailer/[0-9]+/[a-z0-9-]+-trailer$");
    private static final Pattern CLIP = Pattern.compile("^https://vod-cache-[0-9]+\\.cdnflix\\.de/clips/[a-zA-Z0-9_-]+/public/[a-zA-Z0-9_/-]+\\.mp4$");
    private static final Pattern RANGE = Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");
    private final MainActivity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final ExecutorService clean = Executors.newSingleThreadExecutor();
    private final ViewTreeObserver.OnScrollChangedListener onScroll = this::checkVisibility;
    private MediaPlayer player;
    private Clip data;
    private Surface surface;
    private FrameLayout card;
    private TextureView texture;
    private TextView badge;
    private View shade;
    private Future<?> task;
    private long generation;
    private int width, height;
    private boolean closed;
    private final Runnable timeout = this::stop;

    TvTrailer(MainActivity activity) { this.activity = activity; }

    static boolean available(TvLibrary.Title title) {
        JSONObject film = TvFilms.facts(title.meta);
        return !title.isSeries && film != null && (film.optJSONObject("trailerPage") != null || TvFilms.trailer(title) != null);
    }

    private static HttpsURLConnection request(String address, String accept) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection)new URL(address).openConnection();
        connection.setUseCaches(false);
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(4500);
        connection.setReadTimeout(5500);
        connection.setRequestProperty("Accept", accept);
        connection.setRequestProperty("Accept-Encoding", "identity");
        return connection;
    }

    private static String unique(Document page, String property) throws IOException {
        String value = "";
        for (Element meta : page.select("meta[property=" + property + "][content]")) {
            String content = meta.attr("content");
            if (!value.isEmpty() && !value.equals(content)) throw new IOException();
            value = content;
        }
        return value;
    }

    static String checkedUrl(String html, String expectedTitle) throws IOException {
        Document page = Jsoup.parse(html);
        if (!expectedTitle.matches("(?i).*\\bTrailer\\b.*") || !"video".equals(unique(page, "og:type")) || !expectedTitle.equals(unique(page, "og:title"))
                || !"video/mp4".equals(unique(page, "og:video:type"))) throw new IOException();
        String selected = unique(page, "og:video:secure_url");
        if (!CLIP.matcher(selected).matches() || selected.contains("/../") || selected.contains("/./")) throw new IOException();
        return selected;
    }

    static String resolve(TvLibrary.Title title) throws IOException {
        if (!available(title)) throw new IOException();
        JSONObject facts = TvFilms.facts(title.meta);
        JSONObject page = facts.optJSONObject("trailerPage");
        if (page == null) {
            String official = TvFilms.trailer(title);
            if (official == null || !"download.blender.org".equals(URI.create(official).getHost())) throw new IOException();
            return official;
        }
        String url = string(page, "url");
        if (!PAGE.matcher(url).matches()) throw new IOException();
        HttpsURLConnection connection = request(url, "text/html");
        try {
            if (connection.getResponseCode() != 200) throw new IOException();
            try (InputStream in = connection.getInputStream(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                for (int n; (n = in.read(buffer)) > 0;) {
                    if (Thread.currentThread().isInterrupted() || bytes.size() + n > 700_000) throw new IOException();
                    bytes.write(buffer, 0, n);
                }
                String clip = checkedUrl(new String(bytes.toByteArray(), StandardCharsets.UTF_8), string(page, "title"));
                for (TvLibrary.Episode e : title.episodes) for (TvLibrary.Source s : e.sources)
                    for (TvLibrary.Variant v : s.variants) {
                        URI movie = URI.create(v.url), selected = URI.create(clip);
                        if (movie.getHost() != null && movie.getHost().equalsIgnoreCase(selected.getHost())
                                && selected.getPath().equals(movie.getPath())) throw new IOException();
                    }
                return clip;
            }
        } finally { connection.disconnect(); }
    }

    /** Only checked HTTPS byte ranges, no redirects, no disk cache, no URL handed to native logging. */
    private static final class Clip extends MediaDataSource {
        private final String url;
        private static final int BLOCK_SIZE = 256 * 1024;
        private final LruCache<Long, byte[]> blocks = new LruCache<>(8);
        private long length;
        private volatile boolean closed;
        private volatile HttpsURLConnection connection;

        Clip(String url) throws IOException {
            this.url = url;
            byte[] block = load(0);
            if (length < 4096 || block.length < 12 || block[4] != 'f' || block[5] != 't' || block[6] != 'y'
                    || block[7] != 'p') throw new IOException();
        }

        private byte[] load(long start) throws IOException {
            if (closed || Thread.currentThread().isInterrupted()) throw new IOException();
            HttpsURLConnection active = request(url, "video/mp4, video/quicktime");
            connection = active;
            try {
                active.setRequestProperty("Range", "bytes=" + start + "-" + (start + BLOCK_SIZE - 1));
                if (closed || active.getResponseCode() != 206) throw new IOException();
                String type = active.getContentType();
                if (type == null || !type.toLowerCase(Locale.ROOT).matches("video/(mp4|quicktime)(;.*)?")) throw new IOException();
                String value = active.getHeaderField("Content-Range");
                Matcher range = RANGE.matcher(value == null ? "" : value);
                if (!range.matches()) throw new IOException();
                long from = Long.parseLong(range.group(1)), to = Long.parseLong(range.group(2));
                long size = Long.parseLong(range.group(3));
                if (from != start || to < start || to >= size || to - start >= BLOCK_SIZE
                        || size <= 0 || size > 96L * 1024 * 1024 || length != 0 && length != size) throw new IOException();
                try (DataInputStream in = new DataInputStream(active.getInputStream())) {
                    if (to != Math.min(size - 1, start + BLOCK_SIZE - 1)) throw new IOException();
                    byte[] block = new byte[(int)(to - start + 1)];
                    in.readFully(block);
                    length = size;
                    blocks.put(start, block);
                    return block;
                }
            } catch (NumberFormatException invalid) { throw new IOException(); }
            finally {
                active.disconnect();
                connection = null;
            }
        }

        @Override public synchronized int readAt(long position, byte[] buffer, int at, int wanted) throws IOException {
            if (closed || position < 0 || position >= length) return -1;
            if (wanted <= 0) return 0;
            long offset = position / BLOCK_SIZE * BLOCK_SIZE;
            byte[] block = blocks.get(offset);
            if (block == null) block = load(offset);
            int copied = Math.min(wanted, (int)(offset + block.length - position));
            System.arraycopy(block, (int)(position - offset), buffer, at, copied);
            return copied;
        }

        @Override public long getSize() { return length; }
        @Override public void close() {
            closed = true;
            HttpsURLConnection active = connection;
            if (active != null) active.disconnect();
        }
    }

    void watch(FrameLayout view, TvLibrary.Title title) {
        if (!available(title)) return;
        view.setOnFocusChangeListener((v, focused) -> {
            if (focused) schedule(view, title);
            else if (card == view) stop();
        });
    }

    private void schedule(FrameLayout view, TvLibrary.Title title) {
        stop();
        if (closed || !activity.library.options().getBoolean("preview.auto",true)) return;
        card = view;
        long version = generation;
        long showAfter = android.os.SystemClock.uptimeMillis() + 2000;
        view.getViewTreeObserver().addOnScrollChangedListener(onScroll);
        main.postDelayed(() -> {
            if (generation != version || !visible()) return;
            task = network.submit(() -> {
                try {
                    Clip clip = new Clip(resolve(title));
                    // Prepare only verified bytes after brief focus. Never display or start
                    // playback before two seconds; cancellation drops the in-memory buffer.
                    main.postAtTime(() -> {
                        if (closed || version != generation || !visible()) { clip.close(); return; }
                        data = clip;
                        texture = new TextureView(activity);
                        texture.setOpaque(false);
                        texture.setAlpha(0);
                        texture.setSurfaceTextureListener(this);
                        card.addView(texture, new FrameLayout.LayoutParams(-1, -1));
                        main.postDelayed(timeout, 12_000);
                    },showAfter);
                } catch (IOException | RuntimeException unavailable) {
                    main.post(() -> { if (version == generation) stop(); });
                }
            });
        }, 700);
    }

    private boolean visible() {
        if (closed || card == null || !card.isFocused() || !card.isAttachedToWindow() || activity.player != null
                || !activity.hasWindowFocus()) return false;
        Rect shown = new Rect();
        return card.getGlobalVisibleRect(shown) && shown.width() > card.getWidth() * .75
                && shown.height() > card.getHeight() * .75;
    }
    private void checkVisibility() { if (card != null && !visible()) stop(); }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture output, int w, int h) {
        if (!visible() || data == null) { stop(); return; }
        width = w;
        height = h;
        surface = new Surface(output);
        MediaPlayer opened = new MediaPlayer();
        player = opened;
        try {
            opened.setSurface(surface);
            opened.setVolume(0,0);
            opened.setOnPreparedListener(p -> {
                if (p != player) return;
                if (!visible() || p.getDuration() < 1000 || p.getDuration() > 480_000) { stop(); return; }
                p.setVolume(0,0);
                p.start();
            });
            opened.setOnVideoSizeChangedListener((p, x, y) -> {
                if (p != player || x <= 0 || y <= 0 || width <= 0 || height <= 0) return;
                float fit = Math.min((float)width / x, (float)height / y);
                Matrix matrix = new Matrix();
                matrix.setScale(x * fit / width, y * fit / height, width / 2f, height / 2f);
                texture.setTransform(matrix);
            });
            opened.setOnInfoListener((p, what, extra) -> {
                if (p == player && what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) {
                    if (!visible()) { stop(); return true; }
                    main.removeCallbacks(timeout);
                    shade = new View(activity);
                    shade.setBackgroundColor(Color.BLACK);
                    card.addView(shade, card.indexOfChild(texture), new FrameLayout.LayoutParams(-1, -1));
                    texture.animate().alpha(1f).setDuration(150).start();
                    badge = activity.text("Trailer · stumm", 12, Color.WHITE, true);
                    badge.setBackgroundColor(0xa0000000);
                    badge.setPadding(activity.dp(5), activity.dp(2), activity.dp(5), activity.dp(2));
                    card.addView(badge, new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM | Gravity.START));
                }
                return true;
            });
            opened.setOnErrorListener((p,what,extra) -> { if (p == player) stop(); return true; });
            opened.setOnCompletionListener(p -> { if (p == player) stop(); });
            Clip source = data;
            task = network.submit(() -> {
                try {
                    synchronized (opened) {
                        if (source.closed) return;
                        opened.setDataSource(source);
                        opened.prepareAsync();
                    }
                } catch (RuntimeException failure) {
                    main.post(() -> { if (opened == player) stop(); });
                }
            });
        } catch (RuntimeException failure) { stop(); }
    }

    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
        this.width = width; this.height = height;
    }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture output) { stop(); return true; }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture output) {}

    void stop() {
        generation++;
        main.removeCallbacksAndMessages(null);
        if (task != null) task.cancel(true);
        task = null;
        MediaPlayer old = player;
        player = null;
        Clip clip = data;
        data = null;
        Surface display = surface;
        surface = null;
        FrameLayout target = card;
        card = null;
        if (target != null) {
            ViewTreeObserver observer = target.getViewTreeObserver();
            if (observer.isAlive()) observer.removeOnScrollChangedListener(onScroll);
            if (texture != null) { texture.setSurfaceTextureListener(null); target.removeView(texture); }
            if (badge != null) target.removeView(badge);
            if (shade != null) target.removeView(shade);
        }
        texture = null;
        badge = null;
        shade = null;
        if (old != null || clip != null || display != null) clean.execute(() -> {
            if (clip != null) clip.close();
            if (old != null) synchronized (old) { old.release(); }
            if (display != null) display.release();
        });
    }

    @Override public void close() { stop(); closed = true; network.shutdownNow(); clean.shutdown(); }
}
