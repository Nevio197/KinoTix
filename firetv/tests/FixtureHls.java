package de.kinotix.firetv;

import android.content.res.AssetManager;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Proxy;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.security.cert.Certificate;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.HttpsURLConnection;

import static de.kinotix.firetv.TvJson.*;

/**
 * Instrumentation-only HLS and MP4 transport for Android's real MediaPlayer.
 * The first source stops after twelve seconds. The replacement stays available.
 * All bytes come from the runner APK and all transport overrides are process-local.
 */
final class FixtureHls extends URLStreamHandler {
    static final String BASE = "https://127.0.0.1/";
    final CountDownLatch blocked = new CountDownLatch(1);
    final CountDownLatch resume = new CountDownLatch(1);
    final AtomicInteger segments = new AtomicInteger(), replacement = new AtomicInteger();
    final AtomicInteger audioRequests = new AtomicInteger(), videoRequests = new AtomicInteger();
    volatile String primary = "audio.mp4";
    volatile CountDownLatch waitForPrimary;
    private final AssetManager assets;

    FixtureHls(AssetManager assets) { this.assets = assets; }

    @Override protected URLConnection openConnection(URL url, Proxy proxy) throws IOException {
        return openConnection(url);
    }

    @Override protected URLConnection openConnection(URL url) throws IOException {
        String path = url.getPath();
        boolean mp4 = path.matches("/[abc]/feature\\.mp4");
        if (!"127.0.0.1".equals(url.getHost()) || !mp4 && !path.matches("/[ab]/(?:tvproof\\.m3u8|tvseg[0-9]{3}\\.ts)"))
            throw new IOException("Media fixture only");
        boolean first = path.startsWith("/a/");
        String name = !mp4 ? path.substring(3) : first ? primary : path.startsWith("/b/") ? "clip.mp4" : "muted.mp4";
        boolean manifest = name.endsWith(".m3u8");
        if (mp4) {
            if ("audio.mp4".equals(name)) audioRequests.incrementAndGet();
            else videoRequests.incrementAndGet();
        } else if (!manifest) {
            if (first) segments.incrementAndGet();
            else replacement.incrementAndGet();
        }
        byte[] response;
        try (InputStream input = assets.open(name); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[16384];
            for (int n; (n = input.read(chunk)) != -1;) bytes.write(chunk,0,n);
            response = bytes.toByteArray();
        }
        return new HttpsURLConnection(url) {
            volatile boolean closed;
            private int start;
            private String type() { return mp4 ? "video/mp4" : manifest ? "application/vnd.apple.mpegurl" : "video/mp2t"; }
            @Override public int getResponseCode() throws IOException {
                CountDownLatch hold = waitForPrimary;
                if (mp4 && first && hold!=null) {
                    try {
                        if (!hold.await(10,TimeUnit.SECONDS)) throw new IOException("MP4 fixture timeout");
                    } catch (InterruptedException stopped) {
                        Thread.currentThread().interrupt();
                        throw new IOException(stopped);
                    }
                }
                if (!mp4 && first && !manifest && Integer.parseInt(name.substring(5,8)) >= 6) {
                    blocked.countDown();
                    try {
                        long deadline = SystemClock.elapsedRealtime() + 40_000;
                        while (!closed && !resume.await(80,TimeUnit.MILLISECONDS))
                            if (SystemClock.elapsedRealtime() > deadline) throw new IOException("Fixture timeout");
                        if (closed) throw new IOException("Source replaced");
                    } catch (InterruptedException stopped) {
                        Thread.currentThread().interrupt();
                        throw new IOException(stopped);
                    }
                }
                String range = getRequestProperty("Range");
                if (range != null && range.matches("bytes=[0-9]+-")) {
                    start = Integer.parseInt(range.substring(6,range.length()-1));
                    if (start >= response.length) return 416;
                    return 206;
                }
                return 200;
            }
            @Override public String getContentType() { return type(); }
            @Override public String getHeaderField(String key) {
                if ("Content-Type".equalsIgnoreCase(key)) return type();
                if ("Content-Length".equalsIgnoreCase(key)) return String.valueOf(getContentLength());
                if ("Content-Range".equalsIgnoreCase(key))
                    return "bytes " + start + "-" + (response.length - 1) + "/" + response.length;
                return null;
            }
            @Override public int getContentLength() { return response.length - start; }
            @Override public long getContentLengthLong() { return getContentLength(); }
            @Override public InputStream getInputStream() { return new ByteArrayInputStream(response,start,getContentLength()); }
            @Override public void connect() {}
            @Override public void disconnect() { closed = true; }
            @Override public boolean usingProxy() { return false; }
            @Override public String getCipherSuite() { return ""; }
            @Override public Certificate[] getLocalCertificates() { return null; }
            @Override public Certificate[] getServerCertificates() { return null; }
        };
    }

    /** Keeps the first stall response pending so the client sees a moving room clock. */
    static final class Room implements TvRoom.Transport {
        final CountDownLatch waiting = new CountDownLatch(1), acknowledge = new CountDownLatch(1);
        final TvRoom.Transport upstream;
        volatile int loads, stalls;
        volatile long stalledAt;
        volatile long stalledPosition, stalledRevision = -1;
        volatile boolean buffering;
        private JSONObject media;
        private long revision = 1, at, position;
        private boolean ready, started;

        Room(TvRoom.Transport upstream) { this.upstream = upstream; }

        @Override public JSONObject call(JSONObject request) throws Exception {
            String op = request.getString("op");
            long now = SystemClock.elapsedRealtime();
            JSONObject reply = upstream == null ? null : upstream.call(request);
            if ("create".equals(op)) {
                media = request.getJSONObject("media");
                at = now;
            } else if ("ready".equals(op)) {
                ready = request.getBoolean("ready");
                if (ready) {
                    loads++;
                    started = true;
                    at = now + 600;
                }
                buffering = false;
                revision++;
            } else if ("buffer".equals(op)) {
                boolean next = request.getBoolean("buffering");
                if (next && !buffering) {
                    stalls++;
                    stalledPosition = Math.round(request.getDouble("position")*1000);
                    stalledRevision = request.optLong("rev",-1);
                    position += Math.max(0,now-at);
                    stalledAt = now;
                    if (stalls == 1) {
                        waiting.countDown();
                        acknowledge.await(3000,TimeUnit.MILLISECONDS);
                    }
                }
                if (!next && buffering) at = now + 600;
                buffering = next;
                revision++;
            }
            if (reply != null) return reply;
            return object("ok",true,"room","00000000-0000-0000-0000-000000000023",
                    "mode","watch","media",media,"started",started,"position",position/1000d,
                    "at",at,"now",now,"rev",revision,"playing",started && !buffering,
                    "members",new JSONArray().put(object("me",true,"ready",ready,"online",true,"buffering",buffering))
                            .put(object("ready",true,"online",true,"host",true)));
        }
    }
}
