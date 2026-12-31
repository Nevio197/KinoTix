package de.kinotix.firetv;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

import static de.kinotix.firetv.TvJson.*;

/**
 * Separate test APK, installed only on isolated emulators with a disposable test key.
 * No endpoint or debug entry point is compiled into the production application.
 */
public final class TvChecks extends Instrumentation {
    private MainActivity activity;
    private Bundle arguments;
    private final Bundle measurements = new Bundle();
    private TvTogether party;
    private File directory;
    private long assertions;
    private int ack;
    private String role;
    private boolean denied;
    private CountDownLatch resolverGate;

    @Override public void onCreate(Bundle extras) {
        super.onCreate(extras);
        arguments = extras == null ? new Bundle() : extras;
        start();
    }

    @Override public void onStart() {
        Bundle report = new Bundle();
        try {
            Context target = getTargetContext();
            if (0 == (target.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE))
                throw new IllegalStateException("Requires isolated debug target");
            // Optional host-only CONNECT relay for an isolated emulator whose DNS is unavailable.
            // TLS is end-to-end. Neither Android network settings nor production code are changed.
            String relay = arguments.getString("proxyPort","");
            if (!relay.isEmpty()) {
                int port = Integer.parseInt(relay);
                if (port < 1024 || port > 65535) throw new IllegalArgumentException();
                java.net.Proxy tunnel = new java.net.Proxy(java.net.Proxy.Type.HTTP,
                        new java.net.InetSocketAddress("10.0.2.2",port));
                java.net.ProxySelector.setDefault(new java.net.ProxySelector() {
                    @Override public List<java.net.Proxy> select(java.net.URI target) {
                        return java.util.Collections.singletonList("https".equals(target.getScheme())
                                ? tunnel : java.net.Proxy.NO_PROXY);
                    }
                    @Override public void connectFailed(java.net.URI uri, java.net.SocketAddress address, IOException cause) {}
                });
            }
            directory = target.getFilesDir();
            role = arguments.getString("role", "offline");
            copyClip("clip.webm");
            copyClip("other.webm");
            if ("mp4".equals(arguments.getString("format"))) copyClip("clip.mp4");
            if ("optical".equals(arguments.getString("format"))) copyClip("optical.mp4");
            Intent intent = new Intent(Intent.ACTION_MAIN).setClass(target, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            activity = (MainActivity)startActivitySync(intent);
            waitForIdleSync();
            SystemClock.sleep(350);
            main(() -> {
                invoke(activity, "finishStartupIntro");
                party = (TvTogether)get(activity, "together");
                return null;
            });
            if ("trailer".equals(role)) trailer();
            else if ("room-video".equals(role) || "room-video-live".equals(role)) roomVideo();
            else if ("room-buffer-hls".equals(role) || "room-buffer-switch".equals(role) || "room-buffer-return".equals(role)
                    || "room-buffer-live".equals(role) || "room-buffer-return-live".equals(role))
                roomBuffer(!"room-buffer-switch".equals(role));
            else if ("catalog-identity".equals(role)) catalogIdentity();
            else if ("catalog-legacy".equals(role) || "catalog-upgrade".equals(role)) catalogUpgrade();
            else if ("identity-filters".equals(role)) identityFilters();
            else if ("conflict-ui".equals(role)) conflictUi();
            else if ("discovery".equals(role)) discovery();
            else if ("offline".equals(role)) offline();
            else if ("extras".equals(role)) extras();
            else if ("visual".equals(role)) visual();
            else if ("tracks".equals(role)) tracks();
            else if ("automatic".equals(role)) automatic();
            else if ("cancel".equals(role)) cancelLoad();
            else if (role.startsWith("profile-")) profile("profile-write".equals(role));
            else {
                signIn();
                sampleLibrary();
                main(() -> { activity.showHome(); return null; });
                serve();
            }
            report.putString("result", "ok");
            report.putAll(measurements);
            report.putLong("checks", assertions);
            finish(Activity.RESULT_OK, report);
        } catch (Throwable failure) {
            Throwable cause = failure;
            while (cause.getCause() != null && cause.getCause() != cause) cause = cause.getCause();
            String location = cause.getStackTrace().length > 0 ? cause.getStackTrace()[0].toString() : "test";
            // Never print response data, session contents, source URLs or user data.
            report.putAll(measurements);
            report.putString("error", cause.getClass().getSimpleName() + " at " + location
                    + (cause instanceof AssertionError ? " " + cause.getMessage() : ""));
            report.putLong("checks", assertions);
            finish(Activity.RESULT_CANCELED, report);
        }
    }

    private void copyClip(String name) throws Exception {
        File target = new File(directory, name);
        try (InputStream in = getContext().getAssets().open(name); FileOutputStream out = new FileOutputStream(target)) {
            byte[] b = new byte[8192];
            for (int n; (n = in.read(b)) > 0;) out.write(b, 0, n);
        }
    }

    private static Field field(Object object, String name) throws Exception {
        Field field = object.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field;
    }
    private static Object get(Object value, String name) throws Exception { return field(value, name).get(value); }
    private static Object invoke(Object object, String name) throws Exception {
        Method method = object.getClass().getDeclaredMethod(name);
        method.setAccessible(true);
        return method.invoke(object);
    }
    private <T> T main(Callable<T> block) throws Exception {
        FutureTask<T> task = new FutureTask<>(block);
        runOnMainSync(task);
        return task.get();
    }

    private static JSONObject readJson(File file) throws Exception {
        if (!file.isFile() || file.length() == 0 || file.length() > 40000) throw new IllegalArgumentException();
        byte[] data = new byte[(int)file.length()];
        try (FileInputStream input = new FileInputStream(file)) {
            new java.io.DataInputStream(input).readFully(data);
        }
        return new JSONObject(new String(data, StandardCharsets.UTF_8));
    }

    private void signIn() throws Exception {
        File temporary = new File(directory, "qa-session.json");
        JSONObject login;
        try { login = readJson(temporary); }
        finally { temporary.delete(); }
        main(() -> {
            Class<?> sessionType = Class.forName("de.kinotix.firetv.TvAccount$Session");
            Class<?> phaseType = Class.forName("de.kinotix.firetv.TvAccount$Phase");
            Constructor<?> c = sessionType.getDeclaredConstructors()[0];
            c.setAccessible(true);
            Object session = c.newInstance(login.getString("id"), "qa@example.invalid", "", login.getString("access"),
                    SystemClock.elapsedRealtime() + 1800000L);
            field(activity.account, "session").set(activity.account, session);
            Field connected = phaseType.getDeclaredField("CONNECTED");
            connected.setAccessible(true);
            Method publish = TvAccount.class.getDeclaredMethod("publish", phaseType, sessionType, String.class);
            publish.setAccessible(true);
            publish.invoke(activity.account, connected.get(null), session, "");
            return null;
        });
        check(activity.library.canShare(), "authenticated primary profile");
    }

    private static JSONObject sources(int number) {
        return object("season", 1, "episode", number, "sources", new JSONArray().put(object("name", "Testquelle",
                "variants", new JSONArray().put(object("url","https://example.invalid/qa-720.webm","height",720))
                        .put(object("url","https://example.invalid/qa-360.webm","height",360)))));
    }

    private void sampleLibrary() throws Exception {
        JSONArray titles = new JSONArray();
        titles.put(object("id","fixture-film", "title","Testbild Nord", "year",2024, "runtime",86,
                "genres",new JSONArray().put("Drama"), "language","de", "sources",sources(1).optJSONArray("sources")));
        titles.put(object("id","fixture-alt", "title","Testbild Süd", "year",2023, "runtime",90,
                "genres",new JSONArray().put("Abenteuer"), "language","de", "sources",sources(1).optJSONArray("sources")));
        titles.put(object("id","fixture-series", "title","Testbild Ost", "year",2022, "runtime",42,
                "genres",new JSONArray().put("Dokumentation"), "language","de",
                "episodes", new JSONArray().put(sources(1)).put(sources(2))));
        // Use the same synthetic media bytes but two genuine public IMDb identities for live matching.
        if (activity.library.canShare()) {
            titles.put(0,object("id","fixture-film","title","Gravity","year",2013,"imdb","tt1454468",
                    "sources",sources(1).optJSONArray("sources")));
            titles.put(1,object("id","fixture-alt","title","Interstellar","year",2014,"imdb","tt0816692",
                    "sources",sources(1).optJSONArray("sources")));
        }
        activity.library.importJson(object("titles", titles).toString());
        substitute(testClip());
    }

    private String testClip() {
        if ("optical".equals(arguments.getString("format"))) return "optical.mp4";
        return "mp4".equals(arguments.getString("format")) ? "clip.mp4" : "clip.webm";
    }

    private void substitute(String clip) throws Exception {
        for (TvLibrary.Title title : activity.library.titles()) {
            if (!title.title.startsWith("Testbild") && !title.id.equals("media:"+TvLibrary.digest("list:fixture-film"))
                    && !title.id.equals("media:"+TvLibrary.digest("list:fixture-alt"))) continue;
            for (TvLibrary.Episode episode : title.episodes) for (TvLibrary.Source source : episode.sources)
                for (TvLibrary.Variant variant : source.variants)
                    field(variant, "url").set(variant, new File(directory, clip).toURI().toASCIIString());
        }
    }

    private void check(boolean passed, String description) {
        if (!passed) throw new AssertionError(description);
        assertions++;
    }

    private void trailer() throws Exception {
        String name = "Harry Potter und der Gefangene von Askaban";
        TvLibrary.Title film = activity.library.importJson(object("title",name, "id","film-metadata-check",
                "year",2004, "sources",sources(1).optJSONArray("sources")).toString()).get(0);
        check(film.meta.imdb.equals("tt0304141") && film.meta.part == 3 && film.meta.minutes == 141,
                "verified metadata");
        check(TvTrailer.available(film), "curated trailer exists");
        check(TvTrailer.resolve(film).startsWith("https://vod-cache-"), "verified live trailer");
        check(TvFilms.enrich(name, TvMeta.parse(name, object("year",2003), true)).imdb.isEmpty(),
                "no approximate title mapping");
        check(TvFilms.enrich(name, TvMeta.parse(name, object("imdb","tt1234567"),true)).part == 0,
                "unknown IMDb blocks mapping");
        if (!activity.library.isSaved(film)) activity.library.toggleSaved(film);
        activity.library.options().edit().putBoolean("preview.auto",true).apply();
        main(() -> { invoke(activity,"showSaved"); return null; });
        waitForIdleSync();
        View card = main(() -> activity.body.findViewWithTag("title:" + film.id));
        check(card != null, "trailer card");
        TvTrailer preview = (TvTrailer)get(activity,"previews");
        check(main(card::requestFocus), "D-pad focus");
        SystemClock.sleep(1350);
        check(main(() -> get(preview,"player") == null), "no early start");
        long deadline = SystemClock.elapsedRealtime()+18000;
        while (SystemClock.elapsedRealtime() < deadline && !main(() -> get(preview,"badge") != null)) {
            SystemClock.sleep(180);
        }
        check(main(() -> get(preview,"badge") != null), "first video frame reached stable UI");
        SystemClock.sleep(350);
        check(main(() -> {
            android.media.MediaPlayer mp = (android.media.MediaPlayer)get(preview,"player");
            return mp != null && mp.isPlaying() && mp.getCurrentPosition() > 0;
        }), "trailer advanced");
        check(activity.library.latest(film) == null, "preview excluded from history");
        main(() -> { activity.showHome(); return null; });
        check(main(() -> get(preview,"player") == null), "view change stops preview");
        activity.library.options().edit().putBoolean("preview.auto", false).apply();
        main(() -> { invoke(activity,"showSaved"); return null; });
        waitForIdleSync();
        main(() -> activity.body.findViewWithTag("title:" + film.id).requestFocus());
        SystemClock.sleep(2500);
        check(main(() -> get(preview,"task") == null && get(preview,"player") == null), "disable preview");
        activity.library.options().edit().remove("preview.auto").apply();
        activity.library.remove(film);
    }

    private TvLibrary.Title add(String id, String name, int year, String language, int minutes) throws Exception {
        return activity.library.importJson(object("title",name, "id","search-fixture-" + id, "year",year,
                "language",language, "runtime",minutes, "sources",sources(1).optJSONArray("sources")).toString()).get(0);
    }

    private final List<String> regressions = new java.util.ArrayList<>();

    private void verify(boolean passed, String label) {
        if (passed) assertions++;
        else regressions.add(label);
    }

    private void expectHits(TvDiscovery model, String query, List<TvLibrary.Title> pool, TvLibrary.Title... expected) {
        List<TvLibrary.Title> results = new java.util.ArrayList<>();
        for (TvDiscovery.Hit hit : model.search(query,pool)) results.add(hit.title);
        verify(results.size() == expected.length && results.containsAll(Arrays.asList(expected)), query);
    }

    private TvLibrary.Title current(TvLibrary library,String id) {
        for (TvLibrary.Title item : library.titles()) if (item.id.equals(id)) return item;
        throw new AssertionError("Missing catalog item");
    }

    private void blocked(TvDiscovery model,TvLibrary.Title title,String step) {
        List<TvLibrary.Title> one = Arrays.asList(title);
        verify(!title.meta.named && title.meta.id().isEmpty() && title.meta.conflicted,step + " identity");
        verify(TvFilms.facts(title.meta) == null && !TvTrailer.available(title),step + " trailer");
        verify(TvTogether.candidates(one).isEmpty()
                && !title.meta.matches(object("id","tt0298148"),false)
                && !title.meta.matches(object("id","tt0304141"),false),step + " room");
        verify(title.meta.minutes == 0 && title.meta.languages.isEmpty()
                && model.search("mit deutscher Tonspur",one).isEmpty()
                && model.search("höchstens 100 Minuten",one).isEmpty(),step + " filters");
    }

    private String fixtureDescriptor() {
        return object("id","fixture-catalog","version",1,"name","Katalogtest",
                "origin","https://catalog.invalid/","index","https://catalog.invalid/index.xml",
                "mediaHosts",new JSONArray().put("media.invalid"),"listing",object("items","a.film"),
                "detail",object("title","h1","imdb","a.imdb","groups","div.watch")).toString();
    }

    private void catalogUpgrade() throws Exception {
        TvLibrary library = activity.library;
        check(!library.isAccountLibrary(),"guest-only catalog");
        FixtureCatalog feed = new FixtureCatalog();
        java.net.URL.setURLStreamHandlerFactory(protocol -> "https".equals(protocol) ? feed : null);
        feed.listing += FixtureCatalog.card(FixtureCatalog.POTTER,"").replace(FixtureCatalog.PATH,"/film/second");
        if ("catalog-legacy".equals(role)) {
            List<TvLibrary.Title> rows = library.importJson(fixtureDescriptor());
            check(library.details(rows.get(0)).meta.conflicted,"legacy conflict");
            check(library.details(rows.get(1)).meta.languages.contains("de"),"legacy page language");
            if (!library.isSaved(rows.get(0))) library.toggleSaved(rows.get(0));
            // am instrument force-stops the process on completion. Flush both
            // preference files before the independent upgrade invocation.
            check(((android.content.SharedPreferences)get(library,"library")).edit().commit(),"legacy catalog saved");
            check(library.options().edit().commit() && library.isSaved(rows.get(0)),"legacy favorite saved");
            return;
        }
        TvLibrary.Catalog source = library.catalogs().stream().filter(c -> "fixture-catalog".equals(c.id))
                .findFirst().get();
        try {
            TvLibrary.Title first = library.searchCatalogIndexes("Askaban").get(0);
            check(first.meta.conflicted,"legacy block");
            check(library.isSaved(first),"legacy favorite");
            TvLibrary.Title second = library.titles().stream().filter(t -> t.id.startsWith("catalog:fixture-catalog:")
                    && !t.id.equals(first.id))
                    .findFirst().get();
            check(second.meta.languages.isEmpty() && second.meta.id().equals("tt0304141"),"legacy invalidated language");
            check(library.details(first).meta.conflicted,"no legacy proof");
            feed.listing = FixtureCatalog.card(FixtureCatalog.POTTER,"");
            check(library.refresh(source).get(0).meta.conflicted,"fresh legacy listing");
            check(library.details(first).meta.id().equals("tt0304141") && library.isSaved(first),"legacy recovery");
            library.toggleSaved(first);
        } finally {
            library.removeCatalog(source);
        }
    }

    private void catalogIdentity() throws Exception {
        TvLibrary library = activity.library;
        check(!library.isAccountLibrary(),"guest-only catalog");
        TvDiscovery model = (TvDiscovery)get(activity,"discovery");
        model.load(activity);
        FixtureCatalog feed = new FixtureCatalog();
        java.net.URL.setURLStreamHandlerFactory(protocol -> "https".equals(protocol) ? feed : null);
        TvLibrary.Title first = library.importJson(fixtureDescriptor()).get(0);
        TvLibrary.Catalog source = library.catalogs().stream().filter(c -> "fixture-catalog".equals(c.id))
                .findFirst().get();
        try {
            check(first.meta.id().equals("tt0298148") && first.meta.minutes == 92,"verified listing");
            TvLibrary.Title slug = library.searchCatalogIndexes("Shrek").get(0);
            verify(!slug.meta.named && !TvTrailer.available(slug),"unverified slug");
            TvLibrary.Title oldIndex = library.searchCatalogIndexes("Askaban").get(0);
            verify(oldIndex.id.equals(first.id) && oldIndex.meta.id().equals(first.meta.id()),"same catalog key");
            TvLibrary.Title conflict = library.details(first);
            check(!conflict.episodes.isEmpty(),"local playback retained");
            blocked(model,conflict,"initial");
            blocked(model,current(new TvLibrary(activity),first.id),"reopen");
            blocked(model,library.refresh(source).get(0),"refresh");
            blocked(model,library.searchCatalogIndexes("Askaban").get(0),"cached index");
            blocked(model,library.details(oldIndex),"stale hit");
            blocked(model,library.details(conflict),"old detail");
            feed.detail = null;
            try { library.details(first); throw new AssertionError("offline"); } catch (IOException expected) {}
            blocked(model,current(library,first.id),"offline");
            feed.detail = "<h1>Shrek 2</h1><div class='watch'><video src='https://media.invalid/example.webm'></video></div>";
            blocked(model,library.details(first),"no independent year");
            feed.listing = FixtureCatalog.card(FixtureCatalog.POTTER,"");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"tt0304141","");
            blocked(model,library.refresh(source).get(0),"corrected listing alone");
            TvLibrary.Title correct = library.details(oldIndex);
            verify(correct.meta.id().equals("tt0304141") && correct.meta.minutes == 141
                    && TvTrailer.available(correct),"repaired facts");
            verify(TvTogether.candidates(Arrays.asList(correct)).containsKey("tt0304141")
                    && TvTogether.media(correct,correct.episodes.get(0)).getString("id").equals("tt0304141"),
                    "repaired room");
            expectHits(model,"über 120 Minuten",Arrays.asList(correct),correct);
            expectHits(model,"mit deutscher Tonspur",Arrays.asList(correct));
            verify(current(new TvLibrary(activity),first.id).meta.id().equals("tt0304141"),"repaired persisted");
            feed.listing = FixtureCatalog.card(FixtureCatalog.POTTER,"de");
            verify(library.refresh(source).get(0).meta.languages.contains("de"),"explicit list audio");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"tt0304141","English (Deutsch Untertitel)");
            TvLibrary.Title audio = library.details(first);
            verify(audio.meta.languages.equals(Arrays.asList("en")),"explicit detail audio");
            verify(library.refresh(source).get(0).meta.languages.equals(Arrays.asList("en")),"preserve fresh audio");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"tt0304141","kein Deutsch");
            TvLibrary.Title negative = library.details(first);
            verify(negative.meta.languages.isEmpty(),"no German after negative detail label");
            expectHits(model,"mit deutscher Tonspur",Arrays.asList(negative));
            expectHits(model,"kein Deutsch",Arrays.asList(negative));
            verify(library.refresh(source).get(0).meta.languages.isEmpty(),"no German after refresh");
            feed.listing = FixtureCatalog.card(FixtureCatalog.POTTER,"");
            verify(library.refresh(source).get(0).meta.languages.isEmpty(),"removed audio");
            feed.listing = FixtureCatalog.card(FixtureCatalog.SHREK,"");
            blocked(model,library.refresh(source).get(0),"switched listing");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.SHREK,"tt0298148","de");
            verify(library.details(first).meta.id().equals("tt0298148"),"corrected detail");
            feed.listing += FixtureCatalog.card(FixtureCatalog.POTTER,"");
            blocked(model,library.refresh(source).get(0),"duplicate cards");
            blocked(model,library.details(first),"ambiguous cards");
            feed.listing = "<a class='film' href='/film/other'>Other</a>";
            library.refresh(source);
            blocked(model,library.searchCatalogIndexes("Askaban").get(0),"removed card");
            blocked(model,library.details(first),"missing proof");
            feed.listing = FixtureCatalog.card(FixtureCatalog.SHREK,"");
            blocked(model,library.refresh(source).get(0),"restored card");
            feed.duringDetail = () -> {
                feed.listing = FixtureCatalog.card(FixtureCatalog.POTTER,"");
                try { library.refresh(source); } catch (Exception e) { throw new IllegalStateException(e); }
            };
            boolean stale = false;
            try { library.details(first); } catch (IOException expected) { stale = true; }
            verify(stale,"concurrent refresh");
            blocked(model,current(library,first.id),"newer list wins");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"tt0304141","de");
            TvLibrary.Title finalTitle = library.details(first);
            verify(finalTitle.meta.id().equals("tt0304141") && finalTitle.meta.languages.contains("de"),
                    "final recovery");
            expectHits(model,"mit deutscher Tonspur",Arrays.asList(finalTitle),finalTitle);
            feed.detail = FixtureCatalog.detail(FixtureCatalog.SHREK,"tt0298148","").replace("class='watch'","");
            try { library.details(first); throw new AssertionError("no video"); } catch (IOException expected) {}
            blocked(model,current(library,first.id),"conflict without media");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"tt0304141","").replace("class='watch'","");
            try { library.details(first); throw new AssertionError("no video"); } catch (IOException expected) {}
            blocked(model,current(library,first.id),"no media no release");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"tt0304141","");
            verify(library.details(first).meta.id().equals("tt0304141"),"available again");
            feed.detail += "<a class='imdb' data-imdb='tt0298148'>IMDb</a>";
            blocked(model,library.details(first),"multiple IMDb elements");
            feed.detail = FixtureCatalog.detail(FixtureCatalog.POTTER,"","")
                    + "<script type='application/ld+json'>{\"@type\":\"Movie\",\"name\":\""
                    + FixtureCatalog.POTTER + "\",\"imdb\":\"tt0298148\"}</script>";
            blocked(model,library.details(first),"multiple structured records");
            check(regressions.isEmpty(), "Failed " + regressions.size() + " " + regressions);
        } finally {
            library.removeCatalog(source);
        }
    }

    private void identityFilters() throws Exception {
        TvDiscovery model = (TvDiscovery)get(activity,"discovery");
        model.load(activity);
        check(model.available(), "model available");
        JSONObject input = object("id","identity-1","title","Shrek 2","year",2004,"imdb","tt0304141",
                "sources",sources(1).getJSONArray("sources"));
        TvLibrary.Title conflict = activity.library.importJson(input.toString()).get(0);
        verify(conflict.meta.id().isEmpty() && conflict.meta.alias.isEmpty(), "conflicting identity");
        verify(TvFilms.facts(conflict.meta) == null && TvFilms.trailer(conflict) == null, "wrong trailer");
        verify(conflict.meta.collection.isEmpty() && conflict.meta.part == 0 && conflict.meta.minutes == 0,
                "wrong collection or runtime");
        verify(TvTogether.candidates(Arrays.asList(conflict)).isEmpty(),"wrong match candidate");
        verify(!conflict.meta.matches(object("id","tt0304141"),false), "wrong room");
        boolean rejected = false;
        try { TvTogether.media(conflict,conflict.episodes.get(0)); }
        catch (IllegalArgumentException expected) { rejected = true; }
        verify(rejected,"wrong room creation");
        TvTrip.Plan plan = TvTrip.build(activity.library,Arrays.asList(conflict),new java.util.HashSet<>(),
                new java.util.HashSet<>(),360,15_000_000_000L,720);
        rejected = false;
        try { plan.transfer(System.currentTimeMillis()); }
        catch (IOException expected) { rejected = true; }
        verify(!plan.portable && rejected,"no false travel hand-off");
        TvLibrary.Title restored = null;
        for (TvLibrary.Title item : new TvLibrary(activity).titles())
            if (item.id.equals(conflict.id)) restored = item;
        verify(restored != null && !restored.meta.named && restored.meta.id().isEmpty()
                && !restored.episodes.isEmpty(),"persisted identity, local playback remains");
        TvMeta incoming = TvMeta.parse("Shrek 2",input,true);
        TvMeta saved = TvMeta.parse("Shrek 2",object("imdb","tt0304141","year",2004,"part",3,
                "minutes",141,"collectionId","harrypotter","genres",new JSONArray().put("Fantasy")),true);
        TvMeta upgraded = TvFilms.enrich("Shrek 2",saved);
        verify(!upgraded.named && upgraded.minutes == 0 && upgraded.collection.isEmpty() && upgraded.genres.isEmpty(),
                "discard incorrectly enriched 0.2.0 facts on upgrade");
        verify(!TvFilms.enrich("Shrek 2",TvMeta.parse("Shrek 2",object("imdb","tt0304141"),true)).named,
                "collision before saving inferred year");
        verify(!TvFilms.enrich("Shrek 2 2004",TvMeta.parse("Shrek 2 2004",
                object("imdb","tt0304141"),true)).named, "bare year collision");
        verify(!TvFilms.enrich("Shrek 2",TvMeta.parse("Shrek 2",object("imdb","tt0304141","year",2003),true)).named,
                "IMDb year collision");
        verify(!TvMeta.parse("Film",object("imdb","tt0304141","imdbId","tt0298148"),true).named,"two IMDb fields");
        verify(!TvMeta.parse("Film",object("imdb","tt0304141","sameAs",
                new JSONArray().put("https://www.imdb.com/title/tt0298148/")),true).named,"IMDb array conflict");
        verify(!TvMeta.details("Film",org.jsoup.Jsoup.parse("<a href='https://www.imdb.com/title/tt0304141/' "
                + "data-imdb='tt0298148'>IMDb</a>"),"a",TvMeta.parse("Film",null,true)).named,
                "conflicting IMDb selector attributes");
        verify(!TvMeta.details("Film",org.jsoup.Jsoup.parse("<a data-imdb='tt0298148'>IMDb</a>"
                + "<script type='application/ld+json'>{\"name\":\"Film\",\"@type\":\"Movie\","
                + "\"sameAs\":\"https://www.imdb.com/title/tt0304141/\"}</script>"),
                "a",TvMeta.parse("Film",null,true)).named,"conflicting IMDb and JSON-LD");
        TvLibrary.Title correct = activity.library.importJson(input.put("imdb","tt0298148").toString()).get(0);
        verify(correct.meta.id().equals("tt0298148") && correct.meta.minutes == 92,"repaired identity");
        verify(!incoming.merge("Shrek 2",correct.meta).named,"conflicting metadata merge");
        verify(!TvDiscovery.same(conflict, add("hp3","Harry Potter and the Prisoner of Azkaban",2004,"en",0)),
                "false duplicate");
        verify(TvFilms.enrich("Lokal übersetzter Titel",incoming).id().equals("tt0304141"), "translated title");
        verify(TvMeta.parse("Blade Runner 2049",null,true).year == 0,"title number is not a date");
        verify(TvMeta.parse("Test",object("duration","PT1H30M00S"),true).minutes == 90,"zero seconds");
        TvLibrary.Title de = add("de","Abendsonne",2024,"de",90);
        TvLibrary.Title en = add("en","Morgenlicht",2024,"English (Deutsch Untertitel)",89);
        TvLibrary.Title both = add("both","Mittag",2024,"de,en",91);
        TvLibrary.Title unknown = add("unknown","Stille",2024,"",0);
        TvLibrary.Title captions = add("cc","Nacht",2024,"Deutsch Untertitel",90);
        TvLibrary.Title noAudio = add("negated","Dämmerung",2024,"kein Deutsch",90);
        List<TvLibrary.Title> audio = Arrays.asList(de,en,both,unknown,captions,noAudio);
        verify(en.meta.languages.equals(Arrays.asList("en")),"audio and subtitles separated");
        verify(captions.meta.languages.isEmpty() && noAudio.meta.languages.isEmpty(),"no spurious positive audio");
        expectHits(model,"mit deutscher Tonspur",audio,de,both);
        expectHits(model,"auf Englisch",audio,en,both);
        expectHits(model,"English (Deutsch Untertitel)",audio,en,both);
        expectHits(model,"kein Deutsch",audio,en);
        expectHits(model,"ohne deutsche Tonspur",audio,en);
        expectHits(model,"Englisch, aber kein Deutsch",audio,en);
        expectHits(model,"kein Deutsch und höchstens 90 Minuten",audio,en);
        JSONObject playable = sources(1);
        playable.getJSONArray("sources").getJSONObject(0).put("language","English (Deutsch Untertitel)");
        TvLibrary.Title source = activity.library.importJson(playable.put("id","identity-2")
                .put("title","Fernweh").put("language","Deutsch").put("runtime",90).toString()).get(0);
        expectHits(model,"mit deutscher Tonspur",Arrays.asList(source));
        expectHits(model,"auf Englisch",Arrays.asList(source),source);
        expectHits(model,"kein Deutsch",Arrays.asList(source),source);
        JSONObject mixed = sources(1);
        mixed.getJSONArray("sources").getJSONObject(0).getJSONArray("variants").getJSONObject(0).put("language","en");
        TvLibrary.Title unknownTrack = activity.library.importJson(mixed.put("id","identity-3")
                .put("title","Mosaik").put("runtime",90).toString()).get(0);
        expectHits(model,"auf Englisch",Arrays.asList(unknownTrack),unknownTrack);
        expectHits(model,"kein Deutsch",Arrays.asList(unknownTrack));
        TvLibrary.Title subtitles = add("captions","Winter",2023,"English (Deutsch, Italienisch Untertitel)",90);
        expectHits(model,"auf Englisch",Arrays.asList(subtitles),subtitles);
        expectHits(model,"mit deutscher Tonspur",Arrays.asList(subtitles));
        JSONArray episodes = new JSONArray();
        for (int ep = 1; ep <= 2; ep++) {
            JSONObject row = sources(ep);
            row.getJSONArray("sources").getJSONObject(0).put("language",ep == 1 ? "Deutsch" : "Englisch");
            episodes.put(row);
        }
        TvLibrary.Title show = activity.library.importJson(object("id","identity-4","title","Sommer",
                "language","de","runtime",45,"episodes",episodes).toString()).get(0);
        expectHits(model,"Serie mit deutscher Tonspur",Arrays.asList(show));
        expectHits(model,"Serie ohne Deutsch",Arrays.asList(show));
        TvLibrary.Title before = add("before","Rundfahrt",2024,"de",119);
        TvLibrary.Title edge = add("edge","Wind",2024,"de",120);
        TvLibrary.Title after = add("after","Meer",2024,"de",121);
        List<TvLibrary.Title> times = Arrays.asList(de,en,both,unknown,before,edge,after);
        for (String query : new String[]{"höchstens 1h30min","maximal 1 Stunde 30 Minuten",
                "höchstens 1,5 Stunden", "höchstens eine Stunde und 30 Minuten", "nicht länger als 90 Minuten",
                "nicht mehr als 90 Minuten"}) expectHits(model,query,times,de,en);
        expectHits(model,"unter 1h30min",times,en);
        expectHits(model,"unter 1 Minute",times);
        expectHits(model,"mit deutscher Tonspur und höchstens 1h30min",times,de);
        expectHits(model,"über 120 Minuten",times,after);
        expectHits(model,"mehr als 120 Minuten",times,after);
        expectHits(model,"ab 2h",times,edge,after);
        expectHits(model,"nicht unter 120 Minuten",times,edge,after);
        expectHits(model,"nicht über 90 Minuten",times,en,de);
        expectHits(model,"höchstens eine Stunde und dreißig Minuten",times,en,de);
        expectHits(model,"mindestens 120 Minuten",times,edge,after);
        expectHits(model,"über 90 Minuten und unter 2 Stunden",times,both,before);
        check(regressions.isEmpty(), "Failed " + regressions.size() + " " + regressions);
    }

    private void conflictUi() throws Exception {
        TvLibrary library = activity.library;
        check(!library.isAccountLibrary(),"guest-only playback fixture");
        JSONObject input = object("id","identity-playback-"+SystemClock.elapsedRealtime(),
                "title","Shrek 2","year",2004,"imdb","tt0304141",
                "sources",new JSONArray().put(object("url","https://example.invalid/fixture.webm","height",360)));
        TvLibrary.Title item = library.importJson(input.toString()).get(0);
        TvLibrary.Variant variant = item.episodes.get(0).sources.get(0).variants.get(0);
        String original = variant.url;
        try {
            field(variant,"url").set(variant,new File(directory,testClip()).toURI().toASCIIString());
            main(() -> { activity.openTitle(item,false,MainActivity.Page.HOME); return null; });
            long deadline = SystemClock.elapsedRealtime()+8000;
            while (SystemClock.elapsedRealtime()<deadline
                    && !main(() -> findText(activity.body,TvMeta.CONFLICT_MESSAGE)!=null)) SystemClock.sleep(75);
            check(main(() -> findText(activity.body,TvMeta.CONFLICT_MESSAGE)!=null
                    && findText(activity.body,"Weitere Teile")==null),"warning instead of incorrect film series");
            check(main(() -> findText(activity.body,"Merken").performClick() && library.isSaved(item)),
                    "save conflicting title locally");
            waitForIdleSync();
            check(main(() -> findText(activity.body,"Abspielen").requestFocus()),"focus local playback");
            sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
            awaitPlayback(1000,"local playback despite conflicting IMDb");
            sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_PAUSE);
            main(() -> { activity.releasePlayer(); return null; });
            field(variant,"url").set(variant,original);
            TvLibrary.Progress before = library.latest(item);
            check(before != null && before.positionMs > 0,"local progress saved");
            TvLibrary.Title fixed = library.nameVideo(item,"Shrek 2 (2004)");
            TvLibrary restored = new TvLibrary(activity);
            TvLibrary.Title persisted = null;
            for (TvLibrary.Title entry : restored.titles()) if (entry.id.equals(item.id)) persisted = entry;
            check(persisted != null && fixed.meta.id().equals("tt0298148") && persisted.meta.id().equals("tt0298148")
                    && TvTogether.candidates(Arrays.asList(persisted)).containsKey("tt0298148"),"confirmed repair");
            check(restored.isSaved(persisted) && restored.latest(persisted).positionMs == before.positionMs,
                    "profile data survive title repair");
        } finally {
            main(() -> { activity.releasePlayer(); return null; });
            field(variant,"url").set(variant,original);
            library.remove(item);
        }
    }

    private void discovery() throws Exception {
        TvDiscovery model = (TvDiscovery)get(activity,"discovery");
        model.load(activity);
        check(model.available(), "MiniLM metadata");
        check("grosse traume".equals(TvDiscovery.words("Große Träume")), "Unicode tokenization");
        float[] space = model.vector("Weltraum");
        check(space != null && Math.abs(TvDiscovery.cosine(space,space) - 1) < .0001, "normalized vectors");
        check(TvDiscovery.cosine(space,model.vector("Raumfahrt")) > TvDiscovery.cosine(space,model.vector("Liebeskummer")),
                "different words, close meaning");
        List<TvLibrary.Title> pool = new java.util.ArrayList<>();
        for (JSONObject data : TvFilms.all()) {
            if (!"Harry Potter".equals(data.optString("collection"))) continue;
            TvLibrary.Title title = add("part-"+data.getInt("part"),data.getString("title"),data.getInt("year"),"de",0);
            pool.add(title);
        }
        pool.sort((a,b) -> Integer.compare(b.meta.part,a.meta.part));
        TvLibrary.Title third = pool.get(5);
        check(third.meta.imdb.equals("tt0304141"), "part three");
        pool.add(add("part-dup","Harry Potter and the Philosopher's Stone",2001,"en",0));
        pool.add(add("spinoff","Phantastische Tierwesen und wo sie zu finden sind",2016,"de",0));
        TvLibrary.Title gravity = add("gravity","Gravity",2013,"de",0);
        pool.add(gravity);
        check(TvTogether.candidates(Arrays.asList(gravity)).containsKey("tt1454468"),"verified IMDb for matching");
        check(gravity.meta.matches(object("id","tt1454468","alias","tt1454468","season",0,"episode",0),false),
                "IMDb match resolves to watch");
        pool.add(add("interstellar","Interstellar",2014,"de",0));
        pool.add(add("unknown-language","Raumfahrt Weltraum einfach",2021,"",80));
        pool.add(add("unknown-runtime","Raumfahrt Weltraum",2022,"de",0));
        pool.add(add("wrong-language","Weltraum einfach",2023,"en",95));
        pool.add(add("too-long","Leicht und einfach im Weltraum",2020,"de",121));
        TvDiscovery.Related group = model.related(third,pool);
        check(group.parts.size() == 7,"no spin-offs or duplicates");
        for (int i = 0; i < 7; i++)
            check(group.parts.get(i).meta.part == (i < 2 ? i+1 : i+2),"part order");
        check(!group.suggestions.isEmpty(), "separate suggestions");
        for (TvLibrary.Title suggestion : group.suggestions)
            check(!third.meta.collection.equals(suggestion.meta.collection), "exclude all parts in suggestions");
        TvDiscovery.Related standalone = model.related(gravity,pool);
        check(standalone.parts.isEmpty() && !standalone.suggestions.isEmpty(), "standalone film");
        String query = "Sowas wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden";
        List<TvDiscovery.Hit> hits = model.search(query,pool);
        check(!hits.isEmpty() && hits.get(0).title == gravity, "Interstellar example");
        check(hits.get(0).reason.contains("Interstellar") && hits.get(0).reason.contains("Deutsch")
                && hits.get(0).reason.contains("Min."), "specific reasons");
        for (TvDiscovery.Hit hit : hits)
            check(hit.title.meta.languages.contains("de") && hit.title.meta.minutes > 0 && hit.title.meta.minutes <= 120,
                    "strict filters");
        check(model.search("auf Deutsch unter 90 Minuten",Arrays.asList(gravity)).isEmpty(),"exclusive max duration");
        check(model.search("auf Deutsch höchstens anderthalb Stunden",Arrays.asList(add("ninety","Weltraum",2020,"de",90))).size() == 1,
                "ninety minutes");
        check(model.search("auf Deutsch nach 2015",Arrays.asList(gravity)).isEmpty(), "year filter");
        check(!model.taste(Arrays.asList(third),pool).contains(third),"taste excludes history");
        android.graphics.Bitmap cover = android.graphics.Bitmap.createBitmap(64,96,android.graphics.Bitmap.Config.ARGB_8888);
        cover.eraseColor(0xffcc6622);
        int[] colors = TvPalette.extract(cover);
        check(colors[0] != MainActivity.BACKGROUND && colors[1] != MainActivity.ACCENT,"dominant hue");
        check((android.graphics.Color.luminance(colors[1])+.05)/(android.graphics.Color.luminance(colors[0])+.05) > 4.5,
                "accent contrast");
        cover.eraseColor(0x00000000);
        check(TvPalette.extract(cover)[0] == MainActivity.BACKGROUND,"transparent poster fallback");
        cover.recycle();
        activity.library.options().edit().putBoolean("preview.auto",false).apply();
        main(() -> { activity.openTitle(third,false,MainActivity.Page.HOME); return null; });
        long until = SystemClock.elapsedRealtime() + 12000;
        while (SystemClock.elapsedRealtime() < until && !main(() -> findText(activity.body,"Weitere Teile") != null))
            SystemClock.sleep(120);
        check(main(() -> findText(activity.body,"Das könnte dir auch gefallen") != null),"detail UI");
        View first = main(() -> {
            View v = findText(activity.body,"Teil 1 · 2001");
            while (v != null && v.getTag() == null && v.getParent() instanceof View) v = (View)v.getParent();
            return v;
        });
        check(first != null && main(first::requestFocus),"part focus");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_RIGHT);
        waitForIdleSync();
        check(main(() -> ("title:" + group.parts.get(1).id).equals(activity.getCurrentFocus().getTag())),"D-pad shelf");
        main(() -> {
            field(activity,"semanticQuery").set(activity,query);
            invoke(activity,"showSemantic");
            return null;
        });
        until = SystemClock.elapsedRealtime()+12000;
        while (SystemClock.elapsedRealtime() < until && !main(() -> activity.body.findViewWithTag("title:" + gravity.id) != null))
            SystemClock.sleep(120);
        check(main(() -> activity.body.findViewWithTag("title:" + gravity.id) != null),"semantic screen");
        activity.library.options().edit().remove("preview.auto").apply();
        for (TvLibrary.Title title : activity.library.titles()) if (pool.contains(title) || title.title.equals("Weltraum")) activity.library.remove(title);
    }

    private static JSONObject interval(long start, int seconds, String id, int season, int episode) {
        return object("id",java.util.UUID.randomUUID().toString(),"start",start,"seconds",seconds,
                "media",id,"season",season,"episode",episode,"genres",new JSONArray().put("Drama"));
    }

    private static int year() { return java.util.Calendar.getInstance().get(java.util.Calendar.YEAR); }

    private void profile(boolean write) throws Exception {
        signIn();
        activity.sync.bind(null,null);
        TvLibrary library = activity.library;
        android.content.SharedPreferences prefs = library.mainOptions();
        String key = library.mainNamespace();
        TvHistory.Store store = TvHistory.store(activity);
        prefs.edit().remove(TvHome.KEY).remove(TvProfile.TRIP).remove(TvProfile.TRIP_ACK)
                .remove("home.confirmed.v1").remove("stats.cursor").putBoolean(TvHistory.ENABLED,true).commit();
        TvLibrary.Title item = add("profile-transfer","Testbild Reise",2024,"de",80);
        if (write) {
            TvHome.Layout layout = new TvHome.Layout(null);
            layout.move("catalog",-4);
            layout.toggle("taste");
            layout.save(prefs);
            TvTrip.Plan plan = TvTrip.build(library,Arrays.asList(item),new java.util.HashSet<>(),
                    new java.util.HashSet<>(),360,15_000_000_000L,720);
            check(plan.items.size() == 1,"profile trip prepared");
            prefs.edit().putString(TvProfile.TRIP,plan.transfer(System.currentTimeMillis()).toString()).commit();
            JSONObject event = interval(System.currentTimeMillis()-11000,10,item.meta.id(),0,0);
            store.insert(key,event,true);
            store.insert(key,event,true);
            prefs.edit().putBoolean(TvHistory.ENABLED,false).commit();
            JSONObject disabled = TvProfile.request(library);
            check(!disabled.has("events") && !disabled.optBoolean("stats",true),"disabled profile uploads nothing");
            check(disabled.has("home") && disabled.has("trip"),"non-statistics preferences are independent");
            TvProfile noStats = new TvProfile();
            noStats.exchange(library,activity.account,activity.accountId);
            check(prefs.getLong(TvProfile.TRIP_ACK,0) > 0,"trip acknowledged");
            check(store.pending(key).length() > 0,"offline event retained");
            prefs.edit().putBoolean(TvHistory.ENABLED,true).commit();
        }
        TvProfile profile = new TvProfile();
        for (int attempt=0;attempt<10;attempt++) {
            profile.exchange(library,activity.account,activity.accountId);
            if (!profile.more) break;
        }
        check(!profile.more,"profile cursor completed");
        check(store.pending(key).length()==0,"no pending events");
        TvHome.Layout result = TvHome.Layout.of(prefs);
        check(result.order.get(0).equals("catalog") && result.hidden.contains("taste"),"home preferences synchronized");
        JSONObject trip = read(prefs.getString(TvProfile.TRIP,""));
        JSONArray rows = list(trip,"items");
        check(trip.optInt("minutes")==360 && trip.optLong("bytes")==15_000_000_000L && rows.length()==1,
                "trip received");
        check(item.meta.matches(rows.getJSONObject(0),false) && rows.getJSONObject(0).optInt("quality")==720,
                "trip identity and quality");
        long seconds = store.year(key,year()).watchedMs;
        check(seconds >= 10000,"offline event merged");
        prefs.edit().putLong("stats.cursor",0).commit();
        new TvProfile().exchange(library,activity.account,activity.accountId);
        check(store.year(key,year()).watchedMs==seconds,"replayed events do not double count");
        if (!library.profiles().contains("Kino QA")) library.addProfile("Kino QA");
        else library.selectProfile("Kino QA");
        check(!library.canShare() && !library.options().contains(TvProfile.TRIP)
                && !library.options().contains(TvHome.KEY),"account subprofile isolation");
        boolean blocked = false;
        try { TvProfile.request(library); } catch (IOException expected) { blocked = true; }
        check(blocked,"no secondary profile RPC");
        library.selectProfile("Mein Profil");
        library.remove(item);
    }

    private static int selected(TvPlayer player, int type) throws Exception {
        android.media.MediaPlayer media = (android.media.MediaPlayer)get(player,"player");
        return media.getSelectedTrack(type);
    }

    private void awaitPlayback(long minimumMs, String label) throws Exception {
        long deadline = SystemClock.elapsedRealtime()+7500;
        boolean playing;
        do {
            playing = main(() -> activity.player != null && activity.player.ready() && !activity.player.busySeeking()
                    && activity.player.actuallyPlaying() && activity.player.getPositionMs() >= minimumMs);
            if (playing) break;
            SystemClock.sleep(75);
        } while (SystemClock.elapsedRealtime() < deadline);
        check(playing,label);
    }

    private boolean awaitMain(long limit,Callable<Boolean> predicate) throws Exception {
        long until = SystemClock.elapsedRealtime() + limit;
        do {
            if (main(predicate)) return true;
            SystemClock.sleep(60);
        } while (SystemClock.elapsedRealtime() < until);
        return false;
    }

    // The host relay owns both disposable test credentials. Only the regular
    // room actions and responses enter this emulator's app-private folder.
    private int bufferSequence;
    private JSONObject bufferRelay(JSONObject request) throws Exception {
        int seq = ++bufferSequence;
        File outgoing = new File(directory,"qa-buffer-out.json");
        File incoming = new File(directory,"qa-buffer-in.json");
        File temp = new File(directory,"qa-buffer.tmp");
        try (FileOutputStream stream = new FileOutputStream(temp)) {
            stream.write(object("seq",seq,"request",request).toString().getBytes(StandardCharsets.UTF_8));
        }
        if (!temp.renameTo(outgoing)) throw new IOException("Buffer relay unavailable");
        long end = SystemClock.elapsedRealtime()+8000;
        while (SystemClock.elapsedRealtime()<end) {
            if (incoming.isFile()) {
                JSONObject reply = readJson(incoming);
                if (reply.optInt("seq") == seq) return reply.getJSONObject("response");
            }
            Thread.sleep(25);
        }
        throw new IOException("Buffer relay timeout");
    }

    private static int trackCount(android.media.MediaPlayer player, int type) {
        int count = 0;
        for (android.media.MediaPlayer.TrackInfo track : player.getTrackInfo())
            if (track != null && track.getTrackType() == type) count++;
        return count;
    }

    private void verifyMp4(String name, int video, int audio) throws Exception {
        copyClip(name);
        android.media.MediaPlayer player = new android.media.MediaPlayer();
        try {
            player.setDataSource(new File(directory,name).getAbsolutePath());
            player.prepare();
            int duration = player.getDuration();
            measurements.putInt(name + "_durationMs",duration);
            check(Math.abs(duration-90_000) <= 50, name + " duration");
            check(trackCount(player,android.media.MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_VIDEO)==video,name + " video tracks");
            check(trackCount(player,android.media.MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO)==audio,name + " audio tracks");
        } finally {
            player.release();
        }
    }

    private void roomVideo() throws Exception {
        check(!activity.library.isAccountLibrary(),"guest-only track test");
        verifyMp4("audio.mp4",0,1);
        verifyMp4("clip.mp4",1,1);
        verifyMp4("muted.mp4",1,0);
        FixtureHls media = new FixtureHls(getContext().getAssets());
        java.net.URL.setURLStreamHandlerFactory(protocol -> "https".equals(protocol) ? media : null);
        roomVideoCase(media, "retry");
        if ("room-video".equals(role)) {
            roomVideoCase(media,"fallback");
            roomVideoCase(media,"language");
            roomVideoCase(media,"silent");
            roomVideoCase(media,"manual");
        }
        check(regressions.isEmpty(),"Failed " + regressions.size() + " " + regressions);
    }

    private void roomVideoCase(FixtureHls media, String step) throws Exception {
        boolean retry = "retry".equals(step), fallback = "fallback".equals(step);
        boolean language = "language".equals(step), manual = "manual".equals(step);
        boolean silent = "silent".equals(step);
        media.audioRequests.set(0);
        media.videoRequests.set(0);
        media.primary = "audio.mp4";
        TvLibrary prior = activity.library;
        TvLibrary library = new TvLibrary(activity,java.util.UUID.randomUUID().toString());
        FixtureVideoLobby lobby = new FixtureVideoLobby(media,"room-video-live".equals(role) ? this::bufferRelay : null);
        JSONObject audio = object("url",FixtureHls.BASE+"a/feature.mp4","height",manual ? 360 : 720,"language","de");
        JSONObject movie = object("url",FixtureHls.BASE+"b/feature.mp4","height",manual ? 720 : 360,
                "language",language ? "en" : "de");
        JSONArray variants = new JSONArray();
        if (silent) variants.put(object("url",FixtureHls.BASE+"c/feature.mp4","height",720));
        else {
            variants.put(audio);
            if (fallback || language || manual) variants.put(movie);
        }
        TvLibrary.Title title = library.importJson(object("id","track-"+step,"title","Spurprobe",
                "year",2026,"sources",new JSONArray().put(object("name","Test","variants",variants))).toString()).get(0);
        TvRoom connection = new TvRoom(lobby,party);
        try {
            main(() -> {
                activity.library = library;
                field(party,"room").set(party,connection);
                connection.create(TvTogether.media(title,title.episodes.get(0)));
                return null;
            });
            check(awaitMain(16000,() -> connection.state()!=null && (connection.state().ready()
                    || "missing".equals(string(connection.state().self,"reason")))),step + " readiness reply");
            if (retry || language) {
                check(media.audioRequests.get()>0,step + " audio fetched");
                measurements.putBoolean(step+"_readyOnAudio",main(() -> connection.state().ready()));
                if (lobby.reports>0) {
                    measurements.putLong(step+"_acceptedAudioMs",lobby.reportedDuration);
                    measurements.putInt(step+"_acceptedVideoTracks",main(() -> trackCount(
                            (android.media.MediaPlayer)get(activity.player,"player"),
                            android.media.MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_VIDEO)));
                }
                verify(lobby.reports==0 && lobby.missing>0,step + " rejects audio");
                verify(main(() -> !connection.state().allReady() && !(boolean)get(party,"verified")
                        && activity.player==null),step + " cannot start");
                verify(media.videoRequests.get()==0,step + " no other language");
                if (lobby.reports>0 || language) return;
                check(main(() -> findText(activity.getWindow().getDecorView(),"Erneut prüfen")!=null),"retry control");
                check(main(() -> findText(activity.getWindow().getDecorView(),
                        "Diese Quelle hat keine bestätigte Videospur.")!=null),"video-specific message");
                main(() -> party.command("play",0));
                SystemClock.sleep(2500);
                check(lobby.starts==0 && lobby.reports==0,"polling and play do not accept audio");
                media.primary = "clip.mp4";
                sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
            }
            if (fallback) verify(media.audioRequests.get()>0,"audio tried before fallback");
            boolean accepted = awaitMain(10000,() -> activity.player!=null && connection.state().allReady()
                    && (boolean)get(party,"verified") && !activity.player.busySeeking());
            verify(accepted,step + " video verified");
            if (!accepted) return;
            verify(lobby.premature==0 && lobby.reports==1 && media.videoRequests.get()>0,step + " no premature ready");
            verify(main(() -> (Integer)get(activity,"choiceIndex")== (fallback ? 1 : 0)),step + " right source");
            verify(main(() -> !connection.state().started && !activity.player.isPlaying()),step + " waiting for countdown");
            verify(main(() -> trackCount((android.media.MediaPlayer)get(activity.player,"player"),
                    android.media.MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_VIDEO)==1),step + " video present");
            verify(Math.abs(lobby.reportedDuration-90_000)<=50,step + " measured duration");
            if (manual) {
                media.waitForPrimary = new CountDownLatch(1);
                main(() -> { invoke(activity,"showChoices"); return null; });
                SystemClock.sleep(500);
                sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
                sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
                sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
                check(awaitMain(5000,() -> media.audioRequests.get()>0),"picked audio source");
                boolean revoked = awaitMain(1800,() -> lobby.missing>0 && !connection.state().ready());
                measurements.putBoolean("manualReadyWhileLoading",!revoked);
                verify(revoked,"previous lobby readiness revoked before switching");
                media.waitForPrimary.countDown();
                verify(awaitMain(7000,() -> media.audioRequests.get()>0 && !connection.state().ready()
                        && (boolean)get(party,"missing") && activity.player==null),"manual audio revokes readiness");
                verify(lobby.reports==1 && lobby.missing>0,"manual change no false ready");
                return;
            }
            if (lobby.premature>0) return;
            sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_PLAY);
            check(awaitMain(11000,() -> connection.state().started && activity.player!=null
                    && activity.player.actuallyPlaying() && activity.player.getPositionMs()>=500
                    && (boolean)get(activity.player,"firstFrame")),step + " video frame after countdown");
            check(lobby.starts==1,step + " exactly one start");
        } finally {
            if (media.waitForPrimary!=null) media.waitForPrimary.countDown();
            media.waitForPrimary = null;
            measurements.putInt(step+"_prematureReady",lobby.premature);
            measurements.putInt(step+"_ready",lobby.reports);
            measurements.putInt(step+"_missing",lobby.missing);
            main(() -> {
                party.reset();
                activity.library = prior;
                return null;
            });
            library.remove(title);
        }
    }

    private void roomBuffer(boolean nativeHls) throws Exception {
        TvLibrary prior = activity.library;
        check(!prior.isAccountLibrary(),"guest-only buffering test");
        FixtureHls media = new FixtureHls(getContext().getAssets());
        FixtureHls.Room service = new FixtureHls.Room(role.endsWith("-live") ? this::bufferRelay : null);
        java.net.URL.setURLStreamHandlerFactory(protocol -> "https".equals(protocol) ? media : null);
        TvLibrary library = new TvLibrary(activity,java.util.UUID.randomUUID().toString());
        JSONArray variants = new JSONArray()
                .put(object("url",FixtureHls.BASE+"a/tvproof.m3u8","height",720))
                .put(object("url",FixtureHls.BASE+"b/tvproof.m3u8","height",360));
        TvLibrary.Title title = library.importJson(object("id","room-stall","title","Pufferprobe",
                "year",2026,"sources",new JSONArray().put(object("name","Test","variants",variants))).toString()).get(0);
        if (!nativeHls) for (TvLibrary.Variant variant : title.episodes.get(0).sources.get(0).variants)
            field(variant,"url").set(variant,new File(directory,"clip.webm").toURI().toASCIIString());
        TvRoom connection = new TvRoom(service,party);
        try {
            main(() -> {
                activity.library = library;
                field(party,"room").set(party,connection);
                connection.create(TvTogether.media(title,title.episodes.get(0)));
                return null;
            });
            boolean started = awaitMain(15000,() -> activity.player != null && activity.player.actuallyPlaying()
                    && activity.player.getPositionMs() > 900);
            check(started,"real native playback, segments received " + media.segments.get());
            if (nativeHls) {
                check(media.blocked.await(15,TimeUnit.SECONDS),"segment withheld");
                check(service.waiting.await(20,TimeUnit.SECONDS),"native buffering event reported");
                check(media.segments.get() >= 7,"segments delivered to native player");
            } else {
                // Control case. Pause just the real decoder and trigger its stall
                // callback to reproduce the transition independently of an HLS stack.
                // Acknowledge immediately here to isolate the source switch.
                service.acknowledge.countDown();
                main(() -> {
                    TvPlayer player = activity.player;
                    ((android.media.MediaPlayer)get(player,"player")).pause();
                    field(player,"bufferingSince").setLong(player,SystemClock.elapsedRealtime());
                    field(player,"buffering").setBoolean(player,true);
                    ((TvPlayer.Listener)get(player,"listener")).onBuffering(true);
                    invoke(player,"scheduleMediaTimeout");
                    return null;
                });
                check(service.waiting.await(3,TimeUnit.SECONDS),"controlled buffering event reported");
            }
            check(awaitMain(700,() -> activity.player.waitingMs() > 0 && (boolean)get(party,"buffering")),"local stall");
            long pausedAt = main(() -> activity.player.getPositionMs());
            measurements.putLong("pausePositionMs",pausedAt);
            measurements.putLong("reportedPositionMs",service.stalledPosition);
            measurements.putLong("reportedRevision",service.stalledRevision);
            verify(Math.abs(pausedAt-service.stalledPosition)<400,"local stall position in seconds");
            verify(service.stalledRevision>=0 && (service.upstream!=null || service.stalledRevision==2),
                    "revision when local stall was sampled");
            // Android can report low water several seconds before the last
            // decodable segment. The fixture has twelve seconds available.
            if (nativeHls) verify(pausedAt >= 5000 && pausedAt <= 12500,"stalled inside the available prefix");
            SystemClock.sleep(1620);
            measurements.putLong("heldMs",main(() -> activity.player.waitingMs()));
            verify(main(() -> (long)get(activity.player,"lastCorrection") < service.stalledAt),"automatic seek during stall");
            verify(main(() -> !activity.player.busySeeking() && activity.player.waitingMs() >= 1400),
                    "stall timer preserved");
            verify(main(() -> Math.abs(activity.player.getPositionMs()-pausedAt) < 400),"stalled position retained");
            service.acknowledge.countDown();
            check(awaitMain(5000,() -> connection.state().self.optBoolean("buffering") && !connection.state().playing),
                    "shared pause");
            verify(main(() -> (long)get(activity.player,"lastCorrection") < service.stalledAt),"seek on shared pause");
            if (android.os.Build.VERSION.SDK_INT >= 29) verify(main(() ->
                    ((android.os.Handler)get(activity.player,"handler")).hasCallbacks(
                            (Runnable)get(activity.player,"mediaTimeout"))),"missing stall timeout on shared pause");
            measurements.putBoolean("seekDuringStall",main(() ->
                    (long)get(activity.player,"lastCorrection") >= service.stalledAt));
            if (role.startsWith("room-buffer-return")) {
                if (service.upstream != null) {
                    long anchor = main(() -> connection.state().position);
                    measurements.putLong("anchorMs",anchor);
                    verify(Math.abs(anchor-service.stalledPosition)<=1, "server kept the reported position");
                }
                media.resume.countDown();
                boolean returned = awaitMain(12000,() -> !connection.state().self.optBoolean("buffering")
                        && connection.state().playing && activity.player.waitingMs() == 0
                        && activity.player.actuallyPlaying() && activity.player.getPositionMs() > pausedAt+500);
                verify(returned,"room resumed on original HLS source");
                measurements.putLong("resumePositionMs",main(() -> activity.player.getPositionMs()));
                if (service.upstream != null) {
                    verify(main(() -> (long)get(activity.player,"lastCorrection")<service.stalledAt),
                            "no corrective seek on recovery");
                    verify(measurements.getLong("resumePositionMs")-pausedAt<1100,"continuous resume");
                }
                verify(!service.buffering && service.stalls == 1 && service.loads == 1
                        && media.replacement.get() == 0,"no replacement needed");
                check(regressions.isEmpty(),"Failed " + regressions.size() + " " + regressions);
                return;
            }
            main(() -> { invoke(activity,"showChoices"); return null; });
            SystemClock.sleep(500);
            sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
            sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
            sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
            check(awaitMain(1500,() -> get(activity,"quality") != null && (Integer)get(activity,"choiceIndex")==1
                    && !((TvQuality)get(activity,"quality")).automatic()), "replacement via D-pad");
            verify(main(() -> !(boolean)get(party,"buffering")),"stale buffering after replacement");
            // The unavailable first stream must not be required for recovery.
            check(awaitMain(12000,() -> service.loads == 2 && connection.state().ready()
                    && (boolean)get(party,"verified")),"replacement verified");
            if (nativeHls) check(media.replacement.get() > 0,"replacement segments received");
            boolean resumed = awaitMain(6500,() -> !connection.state().self.optBoolean("buffering")
                    && connection.state().playing && activity.player.actuallyPlaying()
                    && activity.player.getPositionMs() > pausedAt+500);
            verify(resumed,"room and native playback resumed");
            measurements.putLong("resumePositionMs",main(() -> activity.player.getPositionMs()));
            verify(!service.buffering && service.stalls == 1,"no stale second buffer report");
            check(regressions.isEmpty(),"Failed " + regressions.size() + " " + regressions);
        } finally {
            service.acknowledge.countDown();
            media.resume.countDown();
            measurements.putInt("bufferReports", service.stalls);
            measurements.putInt("initialSegmentRequests", media.segments.get());
            measurements.putInt("replacementRequests", media.replacement.get());
            main(() -> {
                party.reset();
                activity.library = prior;
                return null;
            });
            library.remove(title);
        }
    }

    private void cancelLoad() throws Exception {
        TvLibrary.Title loading = add("unavailable","Nicht erreichbarer Testfilm",2024,"de",80);
        main(() -> { activity.openResolved(loading,loading.episodes.get(0),false); return null; });
        SystemClock.sleep(450);
        long start = SystemClock.elapsedRealtime();
        main(() -> {
            if (activity.player != null) activity.player.handleKey(new android.view.KeyEvent(
                    android.view.KeyEvent.ACTION_UP,android.view.KeyEvent.KEYCODE_BACK));
            return null;
        });
        check(SystemClock.elapsedRealtime() - start < 1200, "back during DNS or network failure");
        check(main(() -> activity.player==null && findText(activity.body,"Abspielen")!=null),"returned to detail");
        activity.library.remove(loading);
        sampleLibrary();
        TvLibrary.Title local = find("Nord");
        main(() -> { activity.openResolved(local,local.episodes.get(0),false); return null; });
        awaitPlayback(1,"independent local playback");
        main(() -> { activity.releasePlayer(); return null; });
    }

    /** Exercise real player reopens after two synthetic starvation events. */
    private void automatic() throws Exception {
        copyClip("tracks720.mp4");
        copyClip("tracks360.mp4");
        sampleLibrary();
        TvLibrary.Title film = find("Süd");
        TvLibrary.Episode episode = film.episodes.get(0);
        new TvQuality(activity.library,film,episode).choose(-1);
        for (boolean differentCut : new boolean[] {false,true}) {
            for (TvLibrary.Variant variant : episode.sources.get(0).variants) {
                String file = variant.height == 360 && differentCut ? "other.webm" : "tracks"+variant.height+".mp4";
                field(variant,"url").set(variant,new File(directory,file).toURI().toASCIIString());
            }
            activity.library.saveProgress(episode,3000,30000,false);
            main(() -> { activity.openResolved(film,episode,false); return null; });
            SystemClock.sleep(5000);
            check(main(() -> activity.player.ready() && activity.player.actuallyPlaying()
                    && (Integer)get(activity,"choiceIndex")==0),"automatic starts at 720p");
            long position = main(() -> activity.player.getPositionMs());
            main(() -> {
                TvPlayer.Listener listener = (TvPlayer.Listener)get(activity.player,"listener");
                listener.onBuffering(true);
                listener.onBuffering(false);
                listener.onBuffering(true);
                listener.onBuffering(false);
                return null;
            });
            SystemClock.sleep(3600);
            check(main(() -> ((TvQuality)get(activity,"quality")).automatic()), "automatic remains enabled");
            if (differentCut) {
                check(main(() -> (Integer)get(activity,"choiceIndex")==0
                        && ((java.util.Set<?>)get(get(activity,"quality"),"blocked")).contains(1)),
                        "55s cut rejected and original 30s recovered");
            } else {
                check(main(() -> (Integer)get(activity,"choiceIndex")==1),"automatic downshift to 360p");
            }
            check(main(() -> activity.player.actuallyPlaying() && activity.player.duration() < 31000
                    && activity.player.getPositionMs() > position + 1200
                    && activity.player.getPositionMs() < position + 5100), "automatic switch preserves timeline");
            SystemClock.sleep(2000);
            check(main(() -> (Integer)get(activity,"choiceIndex")== (differentCut ? 0 : 1)),
                    "no immediate quality loop");
            main(() -> { activity.releasePlayer(); return null; });
        }
    }

    private void tracks() throws Exception {
        copyClip("tracks720.mp4");
        copyClip("tracks360.mp4");
        sampleLibrary();
        TvLibrary.Title film = find("Süd");
        TvLibrary.Episode episode = film.episodes.get(0);
        for (TvLibrary.Variant variant : episode.sources.get(0).variants)
            field(variant,"url").set(variant,new File(directory,"tracks"+variant.height+".mp4").toURI().toASCIIString());
        new TvQuality(activity.library,film,episode).choose(-1);
        activity.library.saveProgress(episode,4500,30000,false);
        main(() -> { activity.openResolved(film,episode,false); return null; });
        awaitPlayback(4500,"real H264 and AAC");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_PAUSE);
        SystemClock.sleep(300);
        check(main(() -> !activity.player.isPlaying()),"paused before quality selection");
        check(main(() -> activity.player.hasAudioTracks()),"multiple audio tracks");
        check(main(() -> activity.player.hasSubtitles()),"embedded timed-text track");
        int audio = android.media.MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO;
        int text = android.media.MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_TIMEDTEXT;
        int before = main(() -> selected(activity.player,audio));
        main(() -> { activity.player.showAudioTracks(); return null; });
        SystemClock.sleep(500);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
        SystemClock.sleep(500);
        int english = main(() -> selected(activity.player,audio));
        check(english>=0 && english!=before,"English audio selected");
        main(() -> { activity.player.showSubtitles(); return null; });
        SystemClock.sleep(450);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
        SystemClock.sleep(500);
        int captions = main(() -> selected(activity.player,text));
        check(captions>=0,"German caption selected");
        long position = main(() -> activity.player.getPositionMs());
        main(() -> { invoke(activity,"showChoices"); return null; });
        SystemClock.sleep(500);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_DOWN);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
        // A source reopen is asynchronous. Wait for the new player and the native
        // seek completion, including on emulators running multiple video decoders.
        long until = SystemClock.elapsedRealtime()+7500;
        while (SystemClock.elapsedRealtime() < until && !main(() ->
                (Integer)get(activity,"choiceIndex")==1 && activity.player != null
                && activity.player.ready() && !activity.player.busySeeking())) SystemClock.sleep(75);
        check(main(() -> (Integer)get(activity,"choiceIndex")==1 && !((TvQuality)get(activity,"quality")).automatic()),
                "manual 720p to 360p via D-pad");
        long after = main(() -> activity.player.getPositionMs());
        check(main(() -> activity.player.ready() && !activity.player.isPlaying()
                && Math.abs(position-after)<=550),"manual quality preserves position and pause "
                + position + " > " + after + " ms, ready="+main(() -> activity.player.ready())
                + ", playing="+main(() -> activity.player.isPlaying()));
        check(main(() -> selected(activity.player,audio)==english),"manual quality preserves audio");
        check(main(() -> selected(activity.player,text)==captions),"manual quality preserves captions");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_PLAY);
        SystemClock.sleep(1500);
        check(main(() -> activity.player.actuallyPlaying() && activity.player.getPositionMs()>position+500),"resumed");
        main(() -> { activity.releasePlayer(); return null; });
        new TvQuality(activity.library,film,episode).choose(-1);
    }

    private void visual() throws Exception {
        TvLibrary library = activity.library;
        library.options().edit().putBoolean("preview.auto",false).apply();
        List<TvLibrary.Title> all = new java.util.ArrayList<>();
        for (JSONObject row : TvFilms.all()) {
            if ("Harry Potter".equals(string(row,"collection")) || "Gravity".equals(string(row,"title"))
                    || "Interstellar".equals(string(row,"title"))) {
                all.add(add("visual-" + string(row,"imdb"),string(row,"title"),row.optInt("year"),"de",0));
            }
        }
        for (TvLibrary.Title t : all) {
            if (t.meta.part==3) library.saveProgress(t.episodes.get(0),2540000,8460000,false);
            if ((t.meta.part==4 || t.title.equals("Gravity")) && !library.isSaved(t)) library.toggleSaved(t);
        }
        check(all.size()>=10,"prepared UI catalog");
        ((android.content.SharedPreferences)get(library,"library")).edit().commit();
        library.options().edit().commit();
        check(new TvLibrary(activity).titles().size()>=10,"restore prepared UI catalog");
    }

    private void extras() throws Exception {
        sampleLibrary();
        TvLibrary library = activity.library;
        android.content.SharedPreferences prefs = library.options();
        TvLibrary.Title movie = find("Nord"), series = find("Ost");
        TvLibrary.Title other = find("Süd");
        TvHome.Layout layout = new TvHome.Layout(object("order",new JSONArray().put("lists").put("lists").put("bad"),
                "hidden",new JSONArray().put("bad").put("continue")));
        check(layout.order.size() == 5 && layout.order.get(0).equals("lists") && layout.hidden.size()==1,"home normalize");
        layout.move("lists",1);
        layout.toggle("new");
        layout.save(prefs);
        check(TvHome.Layout.of(prefs).order.get(1).equals("lists") && TvHome.Layout.of(prefs).hidden.contains("new"),
                "home restore");
        if (!library.profiles().contains("Kino QA")) library.addProfile("Kino QA");
        else library.selectProfile("Kino QA");
        check(!library.options().contains(TvHome.KEY),"home isolated");
        library.selectProfile("Mein Profil");
        new TvHome.Layout(null).save(prefs);
        check(TvHome.Layout.of(prefs).order.get(0).equals("continue") && TvHome.Layout.of(prefs).hidden.isEmpty(),"defaults restored");
        library.saveProgress(series.episodes.get(0),90000,90000,true);
        int[] next = library.nextKnown(series,library.latest(series));
        check(next != null && next[0] == 1 && next[1] == 2,"next unplayed episode");
        main(() -> { activity.showHome(); return null; });
        waitForIdleSync();
        check(main(() -> findText(activity.body,"Neue Folgen") != null && findText(activity.body,"Staffel 1 · Folge 2") != null),
                "new episode shelf");
        main(() -> { findText(activity.body,"Anpassen").performClick(); return null; });
        waitForIdleSync();
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
        waitForIdleSync();
        check(TvHome.Layout.of(prefs).hidden.contains("continue"),"D-pad hides shelf");
        main(() -> { findText(activity.body,"Standard wiederherstellen").performClick(); return null; });
        waitForIdleSync();
        check(TvHome.Layout.of(prefs).hidden.isEmpty(),"restore shelves button");
        check(TvTrip.minutes("6")==360 && TvTrip.minutes("6:30")==390 && TvTrip.minutes("1,5")==90
                && TvTrip.minutes("180 min")==180 && TvTrip.minutes("6:99")==0 && TvTrip.minutes("240:01")==0,
                "duration input");
        check(TvTrip.bytes("15")==15_000_000_000L && TvTrip.bytes("1,5 GB")==1_500_000_000L
                && TvTrip.bytes("0")==0 && TvTrip.bytes("10001")==0,"storage validation");
        List<TvLibrary.Title> catalog = Arrays.asList(movie,other,series,movie);
        java.util.Set<String> empty = new java.util.HashSet<>();
        TvTrip.Plan plan = TvTrip.build(library,catalog,empty,empty,360,15_000_000_000L,720);
        check(plan.items.size()==3 && plan.items.get(0).season==1 && plan.items.get(0).episode==2,
                "unseen episodes first, no duplicates");
        check(plan.estimated && plan.bytes<=plan.budget && plan.seconds <= 21600,"honest bounds");
        JSONObject trip = plan.transfer(System.currentTimeMillis());
        check(!trip.toString().contains("url") && !trip.toString().contains("Testbild") && !trip.toString().contains("file:")
                && !trip.toString().contains("http") && !trip.toString().contains("source"),"trip minimal payload");
        check(TvTrip.build(library,catalog,empty,empty,360,1000,0).items.isEmpty(),"insufficient storage");
        check(TvTrip.build(library,catalog,java.util.Collections.singleton(series.id),empty,360,15_000_000_000L,0)
                .items.size()==1,"explicit selection");
        check(TvTrip.build(library,catalog,empty,java.util.Collections.singleton(series.id),360,15_000_000_000L,0)
                .items.stream().noneMatch(i -> i.season>0),"swap title");
        TvLibrary.Title gap = library.importJson(object("id","gap-series","title","Testlücke", "episodes",
                new JSONArray().put(sources(1)).put(sources(3))).toString()).get(0);
        TvTrip.Plan broken = TvTrip.build(library,Arrays.asList(gap),empty,empty,360,15_000_000_000L,0);
        check(broken.items.size()==1 && broken.gaps.size()==1,"series gap blocked");
        check(broken.items.get(0).durationEstimated && broken.items.get(0).sizeEstimated,"unknown estimates");
        library.remove(gap);
        main(() -> { activity.trip.open(); return null; });
        waitForIdleSync();
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_CENTER);
        SystemClock.sleep(650);
        check(main(() -> findText(activity.body,"Dein Reisepaket")!=null && findText(activity.body,"Lokal speichern")!=null),
                "trip UI and guest save");
        TvHistory.Summary yr = new TvHistory.Summary(2024);
        long day = yr.from+86_400_000L;
        JSONObject first = interval(day-10000,20,"tt1234567",1,1);
        yr.add(first);
        yr.add(first);
        yr.add(interval(day,20,"tt1234567",1,1));
        yr.add(interval(day+20000,20,"tt1234567",1,2));
        yr.add(interval(day+40000,10,"tt1234567",1,4));
        yr.add(interval(day+50000,15,"tt7654321",0,0));
        check(yr.watchedMs==75000 && yr.days.size()==2 && yr.movies.size()==1 && yr.episodes.size()==3,
                "duplicate, overlap, midnight, distinct media");
        check(yr.marathon==2 && yr.genres.get("Drama")==75000,"marathon and weighted genres");
        TvHistory.Summary edge = new TvHistory.Summary(2024);
        edge.add(interval(edge.from-3000,6,"tt1234567",0,0));
        edge.add(interval(edge.to-4000,10,"tt1234567",0,0));
        check(edge.watchedMs==7000,"calendar clipping");
        long[] actual = new long[]{0};
        TvHistory.Meter meter = new TvHistory.Meter((start,duration) -> actual[0]+=duration);
        meter.sample(0,day,0,true);
        for (int i=1;i<=5;i++) meter.sample(i*1000,day+i*1000,i*1000,true);
        meter.sample(6000,day+6000,65000,true);
        meter.sample(7000,day+7000,66000,true);
        meter.sample(8000,day+8000,66000,false);
        meter.sample(12000,day+12000,66000,true);
        meter.sample(13000,day+13000,66000,true);
        meter.stop();
        check(actual[0]==6000,"skip, stall and pause excluded");
        TvHistory.Store history = TvHistory.store(activity);
        String namespace = library.featureNamespace();
        long prior = history.year(namespace,year()).watchedMs;
        prefs.edit().putBoolean(TvHistory.ENABLED,true).apply();
        main(() -> { activity.openResolved(movie,movie.episodes.get(0),false); return null; });
        SystemClock.sleep(4200);
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_PAUSE);
        SystemClock.sleep(450);
        long watched = history.year(namespace,year()).watchedMs;
        check(watched >= prior+1200 && watched <= prior+5000,"real playback measured");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_FAST_FORWARD);
        SystemClock.sleep(1400);
        main(() -> { activity.releasePlayer(); return null; });
        check(history.year(namespace,year()).watchedMs==watched && history.pending(namespace).length()==0,
                "paused seek excluded and no guest upload");
        main(() -> { activity.wrapped.open(); return null; });
        SystemClock.sleep(700);
        check(main(() -> findText(activity.body,"Weiter →") != null),"animated wrapped card");
        for (int i=0;i<5;i++) sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_DPAD_RIGHT);
        waitForIdleSync();
        check(main(() -> findText(activity.body,"Abschlusskarte teilen")!=null),"wrapped D-pad navigation");
        main(() -> { findText(activity.body,"Statistik ausschalten").performClick(); return null; });
        SystemClock.sleep(550);
        check(!TvHistory.enabled(prefs),"opt out");
        main(() -> { activity.openResolved(movie,movie.episodes.get(0),false); return null; });
        SystemClock.sleep(2500);
        main(() -> { activity.releasePlayer(); return null; });
        check(history.year(namespace,year()).watchedMs==watched,"disabled collection");
        prefs.edit().putBoolean(TvHistory.ENABLED,true).apply();
        quality(movie);
    }

    private void quality(TvLibrary.Title movie) throws Exception {
        check(TvQuality.direction(2000,1.3,2.7,5.5,0,0,0,9000,120000)==-1,"thin buffer downgrade");
        check(TvQuality.direction(14000,5,2.7,5.5,2,0,0,9000,120000)==-1,"observed stalls downgrade");
        check(TvQuality.direction(50000,15,2.7,5.5,0,0,12000,45000,120000)==0,"do not oscillate");
        check(TvQuality.direction(50000,15,2.7,5.5,0,0,40000,45000,120000)==1,"cautious recovery");
        check(TvQuality.direction(14000,5,2.7,5.5,2,0,0,9000,4000)==0,"no last-second changes");
        long now = System.currentTimeMillis();
        JSONObject bad = object("updated",now,"failures",4,"stalls",1,"wait",7500,"startMs",4800);
        JSONObject good = object("updated",now,"success",5,"startMs",800);
        double fresh = TvQuality.score(new JSONObject(),720,now);
        check(TvQuality.score(bad,720,now)<fresh && TvQuality.score(good,720,now)>fresh,"source scoring");
        check(Math.abs(TvQuality.score(bad,720,now+90L*86400000)-fresh)<.01,"old errors expire");
        TvLibrary library = activity.library;
        TvQuality quality = new TvQuality(library,movie,movie.episodes.get(0));
        check(quality.choices.size()==2 && quality.automatic(),"two variants");
        quality.choose(1);
        TvQuality reloaded = new TvQuality(library,movie,movie.episodes.get(0));
        check(!reloaded.automatic() && reloaded.choices.get(0).variant.height==360,"manual quality persisted");
        reloaded.choose(-1);
        reloaded.begin(0);
        field(reloaded,"lastAutoFrom").setInt(reloaded,1);
        field(reloaded,"previousDuration").setLong(reloaded,90000);
        check(reloaded.ready(55000)==1,"different edition rollback");
        for (java.util.Map.Entry<String,?> entry : library.options().getAll().entrySet()) {
            if (entry.getKey().startsWith("score:") || entry.getKey().startsWith("quality.v1:")) {
                String data = entry.getKey() + entry.getValue();
                check(!data.contains("://") && !data.contains("token") && !data.contains("webm"),"no private URL statistics");
            }
        }
    }

    private void offline() throws Exception {
        sampleLibrary();
        check(!activity.library.canShare(), "guest has no private room access");
        check(TvRoom.code("kinotix://join/ab23-4567 89c0").equals("AB23456789C0"), "QR normalization");
        check(TvRoom.code("https://example.invalid/AB23456789C0").isEmpty(), "reject foreign link");
        check(TvRoom.code("kinotix://join/000000000000?token=x").isEmpty(), "reject arbitrary parameters");
        main(() -> {
            party.invite("AB23456789C0");
            party.accountChanged();
            check(!((String)get(party,"pendingInvite")).isEmpty(),"guest invitation survives sign-in");
            String original = activity.accountId;
            try {
                activity.accountId = "00000000-0000-0000-0000-000000000001";
                party.accountChanged();
                check(((String)get(party,"pendingInvite")).isEmpty(),"old invitation discarded on account change");
            } finally { activity.accountId = original; }
            activity.showHome();
            return null;
        });
        TvMeta unknown = TvMeta.parse("Die Stärke (2024)", null, true);
        TvMeta explicit = TvMeta.parse("DIE STARKE", object("year",2024,"imdb","tt1234567"), true);
        check(unknown.alias.equals(explicit.alias), "identity normalization");
        check(!TvMeta.parse("Film", object("imdb","tt7654321"), true).matches(explicit.media(0, 0),false), "IMDB mismatch");
        check(!unknown.matches(explicit.media(1,1),false), "movie cannot resolve as episode");
        check(!TvMeta.parse("https://example.invalid/film", null, true).named, "no URL identity");
        TvPlayer.PositionClock timeline = new TvPlayer.PositionClock();
        check(timeline.observe(2800,0,true) == 2800 && timeline.observe(1650,110,true) == 2800
                && timeline.observe(3000,210,true) == 3000,"isolated backward timestamp");
        check(timeline.observe(1500,300,true) == 3000 && !timeline.needsRecovery(460,3400,1580),
                "ignore transient discontinuity");
        check(timeline.observe(1790,620,true) == 3000 && timeline.needsRecovery(620,3410,1790)
                && !timeline.needsRecovery(620,3040,1790), "recover stuck playback against room clock");
        check(timeline.observe(1740,1000,true) == 1740, "sustained decoder reset");
        timeline.reset();
        check(timeline.observe(400,720,true) == 400,"deliberate backward seek");
        TvRoom.Clock clock = new TvRoom.Clock();
        clock.update(100000,100,300);
        check(clock.now(300) == 100100, "midpoint clock");
        clock.update(200000,300,5000);
        check(clock.now(5000) == 104800,"discard high-latency clock sample");
        JSONObject room = object("room","00000000-0000-0000-0000-000000000001","mode","watch","media",explicit.media(0,0),
                "members",new JSONArray().put(object("me",true,"ready",true,"online",true))
                .put(object("ready",true,"online",true)), "rev",1,"now",100000,"at",103000,"position",10,"playing",true);
        TvRoom.State state = new TvRoom.State(room);
        check(state.allReady(), "all ready");
        java.util.concurrent.LinkedBlockingQueue<JSONObject> sent = new java.util.concurrent.LinkedBlockingQueue<>();
        TvRoom connection = new TvRoom(request -> { sent.offer(request); return room.put("ok",true); },
                new TvRoom.Listener() {
                    public void onState(TvRoom.State reply, String operation) {}
                    public void onProblem(String reason, boolean terminal) {}
                    public void onLeave() {}
                });
        try {
            main(() -> { connection.restore(state.room); return null; });
            JSONObject initial = sent.poll(5,TimeUnit.SECONDS), poll = sent.poll(5,TimeUnit.SECONDS);
            check(initial != null && "state".equals(string(initial,"op")) && Boolean.TRUE.equals(initial.opt("rejoin")),
                    "saved room explicitly rejoined");
            check(poll != null && "state".equals(string(poll,"op")) && !poll.has("rejoin"),"plain heartbeat");
        } finally { main(() -> { connection.close(); return null; }); }
        TvRoom.Goal goal = new TvRoom.Goal(state, 102000, 10000);
        check(!goal.play && goal.delay == 1000 && !goal.seek,"countdown");
        goal = new TvRoom.Goal(state, 104000, 10500);
        check(goal.play && goal.target == 11000 && !goal.seek && goal.speed > 1, "soft correction");
        goal = new TvRoom.Goal(state, 104000, 13000);
        check(goal.seek && goal.speed == 1, "hard correction");
        check(TvTogether.candidates(Arrays.asList(find("Nord"),find("Süd"),find("Ost"))).size() == 2,"two unique movies");
        TvLibrary.Title movie = find("Nord");
        check(TvFilms.trailer(movie) == null, "no movie fallback");
        check(!activity.library.isSaved(movie), "guest fixture not saved");
        activity.library.toggleSaved(movie);
        activity.library.saveProgress(movie.episodes.get(0), 12000, 90000, false);
        if (!activity.library.profiles().contains("Kino QA")) activity.library.addProfile("Kino QA");
        else activity.library.selectProfile("Kino QA");
        check(!activity.library.isSaved(movie) && activity.library.latest(movie) == null, "profiles isolated");
        activity.library.selectProfile("Mein Profil");
        check(activity.library.toggleSaved(movie) == false && activity.library.latest(movie).positionMs == 12000,
                "restored guest list and progress");
        main(() -> { activity.openResolved(movie, movie.episodes.get(0), false); return null; });
        awaitPlayback(12501,"actual WebM playback");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_PAUSE);
        long paused = main(() -> activity.player.getPositionMs());
        SystemClock.sleep(750);
        check(main(() -> !activity.player.isPlaying() && Math.abs(paused-activity.player.getPositionMs()) < 200), "pause");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_MEDIA_FAST_FORWARD);
        SystemClock.sleep(1100);
        check(main(() -> !activity.player.isPlaying() && activity.player.getPositionMs() > paused + 8800), "seek while paused");
        main(() -> { activity.releasePlayer(); return null; });
    }

    private TvLibrary.Title find(String suffix) {
        for (TvLibrary.Title item : activity.library.titles()) if (item.title.endsWith(suffix)) return item;
        throw new IllegalStateException();
    }

    private static View findText(View view, String text) {
        if (view instanceof TextView && ((TextView)view).getText().toString().equals(text)) return view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)view;
            for (int i = 0; i < group.getChildCount(); i++) {
                View match = findText(group.getChildAt(i), text);
                if (match != null) return match;
            }
        }
        return null;
    }

    private android.graphics.Bitmap image;
    private boolean copying;
    private long frame = -1, measured = -1;

    private void sampleFrame(TvPlayer player, TvRoom room) throws Exception {
        if (!"optical".equals(arguments.getString("format"))) return;
        if (player == null || !player.ready() || room == null) { measured = frame = -1; return; }
        if (copying) return;
        if (image == null) image = android.graphics.Bitmap.createBitmap(320,180,android.graphics.Bitmap.Config.ARGB_8888);
        android.view.SurfaceView video = (android.view.SurfaceView)get(player,"video");
        if (!video.isAttachedToWindow() || !video.getHolder().getSurface().isValid()) return;
        copying = true;
        long before = room.now();
        android.view.PixelCopy.request(video,image,status -> {
            copying = false;
            if (player != activity.player || status != android.view.PixelCopy.SUCCESS
                    || (image.getPixel(8,12)&255)<180 || (image.getPixel(24,12)&255)>75) return;
            int number = 0;
            for (int bit = 0; bit<11; bit++)
                if ((image.getPixel(40+bit*16,12)&255)>128) number |= 1<<bit;
            if (number >= 1350) return;
            frame = Math.round(number * (1000./15));
            measured = (before+room.now())/2;
        },new android.os.Handler(android.os.Looper.getMainLooper()));
    }

    private void serve() throws Exception {
        long end = SystemClock.elapsedRealtime() + 1_200_000;
        File action = new File(directory, "qa-action.json");
        File current = new File(directory, "qa-state.json");
        File next = new File(directory, "qa-state.tmp");
        while (SystemClock.elapsedRealtime() < end) {
            if (action.exists()) {
                JSONObject input = readJson(action);
                action.delete();
                ack = input.getInt("seq");
                String command = string(input, "op");
                if ("stop".equals(command)) break;
                if ("denied".equals(command)) {
                    JSONObject state = object("p",object("room",input.getString("room"),"op","state"));
                    JSONObject reply = read(activity.account.request(activity.accountId,"POST",TvRoom.RPC,state));
                    denied = !reply.optBoolean("ok") && "denied".equals(string(reply,"error")) && !reply.has("media");
                } else main(() -> { execute(command, input); return null; });
            }
            JSONObject result = main(this::snapshot);
            try (FileOutputStream output = new FileOutputStream(next)) {
                output.write(result.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (!next.renameTo(current)) throw new IOException();
            SystemClock.sleep(80);
        }
        current.delete();
    }

    private void execute(String command, JSONObject input) throws Exception {
        TvRoom connection = (TvRoom)get(party, "room");
        switch (command) {
            case "begin":
                invoke(party, "begin");
                connection = (TvRoom)get(party, "room");
                TvLibrary.Title item = find(input.optString("name","Nord"));
                field(party, "preferred").set(party,item);
                connection.create(TvTogether.media(item,item.episodes.get(0)));
                break;
            case "join":
                Method join = TvTogether.class.getDeclaredMethod("join", String.class);
                join.setAccessible(true);
                join.invoke(party, input.getString("code"));
                break;
            case "match":
                invoke(party,"begin");
                invoke(party,"prepareCandidates");
                connection = (TvRoom)get(party, "room");
                connection.match(TvTogether.candidates(activity.library.titles()).keySet());
                break;
            case "lock": connection.lock(); break;
            case "unavailable": substitute("absent.webm"); break;
            case "short": substitute("other.webm"); break;
            case "normal": substitute(testClip()); break;
            case "pause-lobby": party.pause(); break;
            case "resume-lobby": party.resume(); break;
            case "hold-lookup":
                CountDownLatch gate = resolverGate = new CountDownLatch(1);
                ((ExecutorService)get(party,"resolver")).submit(() -> gate.await(30,TimeUnit.SECONDS));
                break;
            case "release-lookup": resolverGate.countDown(); break;
            case "retry":
                Method open = TvTogether.class.getDeclaredMethod("open", TvRoom.State.class);
                open.setAccessible(true);
                open.invoke(party,connection.state());
                break;
            case "buffer": party.onBuffer(input.getBoolean("value")); break;
            case "restore":
                invoke(party, "begin");
                ((TvRoom)get(party, "room")).restore(activity.library.options().getString(TvRoom.SAVED, ""));
                break;
            case "click":
                View target = findText(activity.getWindow().getDecorView(),input.getString("text"));
                if (target == null || !target.performClick()) throw new IllegalStateException();
                break;
            case "disconnect": party.reset(); activity.showHome(); break;
            case "leave": connection.leave(); break;
            case "dashboard": party.dashboard(); break;
            default: throw new IllegalArgumentException();
        }
    }

    private JSONObject snapshot() throws Exception {
        TvRoom room = (TvRoom)get(party,"room");
        TvRoom.State s = room == null ? null : room.state();
        TvPlayer player = activity.player;
        sampleFrame(player,room);
        long elapsed = SystemClock.elapsedRealtime();
        long position = player == null ? -1 : player.getPositionMs();
        return object("seq",ack,"denied",denied,"room",s==null ? "" : s.room, "active",room != null, "connected",room != null && room.connected(), "ready",s!=null && s.ready(),
                "all",s!=null && s.allReady(),"host",s!=null && s.host, "reason",s==null ? "" : string(s.self,"reason"),
                "mode",s==null ? "none" : s.matching ? "match" : "watch", "members",s==null ? 0 : s.members.length(),
                "locked",s!=null && s.locked,"playing",player!=null && player.actuallyPlaying(),
                "scheduled",s!=null && s.playing,"seeking",player!=null && player.busySeeking(),
                "frame",frame,"measured",measured,
                "native",player==null ? -1 : get(player,"nativePositionMs"),
                "position",position,"duration",player==null ? -1 : player.duration(), "elapsed",elapsed,
                "server",room==null || s==null ? -1 : room.now(), "rev",s==null ? -1 : s.rev,
                "code",s==null ? "" : s.code, "episode",s==null || s.media==null ? 0 : s.media.optInt("episode"),
                "imdb",s!=null && s.media!=null && string(s.media,"id").startsWith("tt"),
                "votes",s==null ? 0 : s.votes.length(),"matches",s==null ? 0 : s.matches.length(),
                "items",s==null ? 0 : s.items.length(),"started",s!=null && s.started);
    }
}
