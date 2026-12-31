package de.kinotix.firetv;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;

/** Process-local HTML and sitemap fixtures for the separate instrumentation APK. */
final class FixtureCatalog extends URLStreamHandler {
    static final String PATH = "/film/123-askaban";
    static final String POTTER = "Harry Potter und der Gefangene von Askaban";
    static final String SHREK = "Shrek 2";
    String listing = card(SHREK,"de");
    String detail = detail(POTTER,"tt0304141","");
    String index = "<urlset xmlns='http://www.sitemaps.org/schemas/sitemap/0.9'>"
            + "<url><loc>https://catalog.invalid" + PATH + "</loc></url>"
            + "<url><loc>https://catalog.invalid/film/456-shrek-2-2004</loc></url></urlset>";
    Runnable duringDetail;

    static String card(String title, String audio) {
        return "<a class='film' href='" + PATH + "' data-year='2004' data-audio-languages='" + audio + "'>"
                + title + "</a>";
    }

    static String detail(String title, String imdb, String audio) {
        String identity = imdb.isEmpty() ? "" : "<a class='imdb' href='https://www.imdb.com/title/" + imdb + "/'>IMDb</a>";
        String track = audio.isEmpty() ? "" : ",\"audioLanguages\":[\"" + audio + "\"]";
        return "<html lang='de'><h1>" + title + "</h1>" + identity
                + "<script type='application/ld+json'>{\"@type\":\"Movie\",\"name\":\"" + title
                + "\",\"datePublished\":\"2004-01-01\",\"language\":\"de\",\"languages\":[\"de\"],"
                + "\"inLanguage\":\"de\"" + track + "}</script>"
                + "<div class='watch'><video src='https://media.invalid/example.webm'></video></div></html>";
    }

    @Override protected URLConnection openConnection(URL url) throws IOException {
        if (!"catalog.invalid".equals(url.getHost())) throw new IOException("Fixture host only");
        String path = url.getPath();
        boolean sitemap = "/index.xml".equals(path);
        String body = "/".equals(path) ? listing : sitemap ? index : detail;
        if (PATH.equals(path) && duringDetail != null) {
            Runnable job = duringDetail;
            duringDetail = null;
            job.run();
        }
        if (body == null) throw new IOException("Fixture offline");
        byte[] response = body.getBytes(StandardCharsets.UTF_8);
        return new HttpsURLConnection(url) {
            @Override public int getResponseCode() { return 200; }
            @Override public String getContentType() { return sitemap ? "application/xml" : "text/html"; }
            @Override public String getHeaderField(String key) { return null; }
            @Override public long getContentLengthLong() { return response.length; }
            @Override public InputStream getInputStream() { return new ByteArrayInputStream(response); }
            @Override public void connect() {}
            @Override public void disconnect() {}
            @Override public boolean usingProxy() { return false; }
            @Override public String getCipherSuite() { return ""; }
            @Override public Certificate[] getLocalCertificates() { return null; }
            @Override public Certificate[] getServerCertificates() { return null; }
        };
    }
}
