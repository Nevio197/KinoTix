package de.kinotix.firetv;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.util.LruCache;
import android.view.View;
import android.widget.TextView;

/** Use a muted dominant hue, always with a dark surface and a bright accent. */
final class TvPalette {
    private final LruCache<String, int[]> colors = new LruCache<>(100);

    static int[] extract(Bitmap image) {
        float[] buckets = new float[24];
        float[] hsv = new float[3];
        int stepX = Math.max(1, image.getWidth() / 24), stepY = Math.max(1, image.getHeight() / 32);
        for (int y = 0; y < image.getHeight(); y += stepY) {
            for (int x = 0; x < image.getWidth(); x += stepX) {
                int pixel = image.getPixel(x, y);
                if (Color.alpha(pixel) < 192) continue;
                Color.colorToHSV(pixel, hsv);
                if (hsv[1] < .11f || hsv[2] < .09f) continue;
                int index = Math.min(23, (int)(hsv[0] / 15f));
                buckets[index] += hsv[1] * (.5f + hsv[2]);
            }
        }
        int winner = 0;
        for (int i = 1; i < buckets.length; i++) if (buckets[i] > buckets[winner]) winner = i;
        if (buckets[winner] <= 0) return new int[]{MainActivity.BACKGROUND,MainActivity.ACCENT};
        float hue = winner * 15f + 7.5f;
        return new int[]{Color.HSVToColor(new float[]{hue, .50f, .23f}),
                Color.HSVToColor(new float[]{hue,.25f,1f})};
    }

    void apply(String address, Bitmap image, View screen, TextView caption) {
        if (screen == null || caption == null || address == null || address.isEmpty()) return;
        int[] palette = colors.get(address);
        if (palette == null) {
            palette = extract(image);
            colors.put(address, palette);
        }
        GradientDrawable background = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{palette[0], MainActivity.BACKGROUND, MainActivity.BACKGROUND});
        screen.setBackground(background);
        caption.setTextColor(palette[1]);
    }
}
