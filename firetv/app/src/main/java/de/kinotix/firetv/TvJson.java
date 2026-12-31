package de.kinotix.firetv;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Small builders for the finite, locally defined RPC payloads. */
final class TvJson {
    private TvJson() {}

    static JSONObject object(Object... entries) {
        JSONObject row = new JSONObject();
        try {
            for (int i = 0; i < entries.length; i += 2) row.put((String)entries[i], entries[i + 1]);
        } catch (JSONException badNumber) {
            throw new IllegalArgumentException(badNumber);
        }
        return row;
    }

    static JSONObject read(String text) {
        try { return new JSONObject(text == null ? "" : text); }
        catch (JSONException badObject) { return new JSONObject(); }
    }

    static JSONArray list(JSONObject value, String name) {
        JSONArray array = value == null ? null : value.optJSONArray(name);
        return array == null ? new JSONArray() : array;
    }

    static String string(JSONObject value, String name) {
        return value != null && value.opt(name) instanceof String ? value.optString(name).trim() : "";
    }

    static int number(JSONObject value, String key, int min, int max) {
        if (value == null) return 0;
        double n = value.optDouble(key, -1);
        return n >= min && n <= max && n == (int)n ? (int)n : 0;
    }
}
