package de.kinotix.firetv;

import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;

import static de.kinotix.firetv.TvJson.*;

/** Dedicated profile RPC. Neither catalog data nor player addresses are accepted here. */
final class TvProfile {
    static final String TRIP = "trip.saved.v1";
    static final String TRIP_ACK = "trip.confirmed.v1";
    private static final String HOME_ACK = "home.confirmed.v1";
    private static final String CURSOR = "stats.cursor";
    boolean changed, more;

    static JSONObject request(TvLibrary library) throws Exception {
        if (!library.canShare()) throw new IOException();
        SharedPreferences prefs = library.mainOptions();
        boolean stats = TvHistory.enabled(prefs);
        JSONObject body = object("op","sync","stats",stats,"since",prefs.getLong(CURSOR,0));
        TvHome.Layout home = TvHome.Layout.of(prefs);
        if (home.updated > prefs.getLong(HOME_ACK,0)) body.put("home",home.json());
        JSONObject trip = read(prefs.getString(TRIP,""));
        if (trip.optLong("updated") > prefs.getLong(TRIP_ACK,0)) body.put("trip",trip);
        if (stats) {
            JSONArray pending = TvHistory.store(library.context()).pending(library.mainNamespace());
            if (pending.length() > 0) body.put("events",pending);
        }
        return body;
    }

    void exchange(TvLibrary library, TvAccount account, String user) throws Exception {
        if (!library.canShare()) return;
        JSONObject body = request(library);
        if (!library.canShare() || body.optBoolean("stats") != TvHistory.enabled(library.mainOptions())) return;
        JSONObject reply = read(account.request(user,"POST","/rest/v1/rpc/kinotix_profile",object("p",body)));
        apply(library,body,reply);
    }

    void apply(TvLibrary library, JSONObject request, JSONObject reply) throws Exception {
        if (!reply.optBoolean("ok") || !library.canShare()) throw new IOException();
        SharedPreferences prefs = library.mainOptions();
        JSONArray pending = list(request,"events");
        boolean stats = request.optBoolean("stats") && TvHistory.enabled(prefs);
        if (stats) {
            TvHistory.store(library.context()).merge(library.mainNamespace(),pending,list(reply,"events"));
            more = pending.length() == 100 || reply.optBoolean("more");
        }
        synchronized (prefs) {
            SharedPreferences.Editor update = prefs.edit();
            if (stats) update.putLong(CURSOR,Math.max(prefs.getLong(CURSOR,0),reply.optLong("cursor")));
            TvHome.Layout incoming = new TvHome.Layout(reply.optJSONObject("home"));
            if (incoming.updated > TvHome.Layout.of(prefs).updated) {
                update.putString(TvHome.KEY,incoming.json().toString());
                changed = true;
            }
            if (incoming.updated > 0) update.putLong(HOME_ACK,incoming.updated);
            JSONObject trip = reply.optJSONObject("trip");
            if (trip != null) {
                long stamp = trip.optLong("updated");
                if (stamp > read(prefs.getString(TRIP,"")).optLong("updated")) update.putString(TRIP,trip.toString());
                if (stamp > 0) update.putLong(TRIP_ACK,stamp);
            }
            update.apply();
        }
    }
}
