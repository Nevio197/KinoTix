package de.kinotix.firetv;

import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import static de.kinotix.firetv.TvJson.*;

/** Watches readiness messages from the real room client. All peers stay in
 * the lobby until the test uses the TV's Play button. */
final class FixtureVideoLobby implements TvRoom.Transport {
    private final TvRoom.Transport upstream;
    private final FixtureHls media;
    private JSONObject title;
    private long revision = 1, startAt;
    private boolean ready;
    volatile int reports, missing, premature, starts;
    volatile long reportedDuration;

    FixtureVideoLobby(FixtureHls media, TvRoom.Transport upstream) {
        this.media = media;
        this.upstream = upstream;
    }

    @Override public JSONObject call(JSONObject request) throws Exception {
        String op = request.getString("op");
        long now = SystemClock.elapsedRealtime();
        if ("create".equals(op)) {
            title = request.getJSONObject("media");
        } else if ("ready".equals(op)) {
            ready = request.getBoolean("ready");
            if (ready) {
                if (media.videoRequests.get() == 0) premature++;
                reportedDuration = Math.round(request.getDouble("duration") * 1000);
                reports++;
            } else {
                missing++;
            }
            revision++;
        } else if ("start".equals(op)) {
            starts++;
            startAt = now + 500;
            revision++;
        }
        if (upstream != null) return upstream.call(request);
        return object("ok",true,"room","00000000-0000-0000-0000-000000000024",
                "mode","watch","media",title,"host",true,"started",starts>0,
                "playing",starts>0,"position",0,"at",startAt,"now",now,"rev",revision,
                "members",new JSONArray().put(object("me",true,"ready",ready,"online",true,"host",true,
                        "reason",!ready && missing>0 ? "missing" : ""))
                        .put(object("ready",true,"online",true,"seat",2)));
    }
}
