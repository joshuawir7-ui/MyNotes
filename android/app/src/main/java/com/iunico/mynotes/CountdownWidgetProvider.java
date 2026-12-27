package com.iunico.mynotes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Bundle;
import android.util.Base64;
import android.util.TypedValue;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

public class CountdownWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "CountdownWidgetPrefs";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager, int appWidgetId, Bundle newOptions) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        updateAppWidget(context, appWidgetManager, appWidgetId);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        SharedPreferences.Editor editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit();
        for (int id : appWidgetIds) {
            editor.remove("event_id_" + id);
            editor.remove("event_color_" + id);
            editor.remove("custom_start_" + id);
            editor.remove("custom_end_" + id);
            editor.remove("has_custom_image_" + id);
            File f = new File(context.getFilesDir(), "countdown_widget_" + id + ".png");
            if (f.exists()) f.delete();
        }
        editor.apply();
    }

    public static int getBackgroundDrawable(String colorName) {
        if (colorName == null) return R.drawable.widget_countdown_bg_pink;
        switch (colorName) {
            case "red": return R.drawable.widget_countdown_bg_red;
            case "yellow": return R.drawable.widget_countdown_bg_yellow;
            case "green": return R.drawable.widget_countdown_bg_green;
            case "purple": return R.drawable.widget_countdown_bg_purple;
            case "blue": return R.drawable.widget_countdown_bg_blue;
            case "turquoise": return R.drawable.widget_countdown_bg_turquoise;
            case "orange": return R.drawable.widget_countdown_bg_orange;
            case "pink":
            default:
                return R.drawable.widget_countdown_bg_pink;
        }
    }

    /**
     * Resolves the next upcoming YYYY-MM-DD occurrence for yearly/holiday/birthday events.
     */
    public static String resolveEffectiveDate(String rawDate, String recurrence, String eventId) {
        if (rawDate == null || !rawDate.matches("\\d{4}-\\d{2}-\\d{2}")) return rawDate;
        boolean isYearly = "yearly".equals(recurrence)
                || (eventId != null && (eventId.startsWith("holiday_") || "user_birthday".equals(eventId)));
        if (!isYearly) return rawDate;

        try {
            Calendar todayCal = Calendar.getInstance();
            int curYear = todayCal.get(Calendar.YEAR);
            String mmdd = rawDate.substring(5);
            String candidate = curYear + "-" + mmdd;

            SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Date candDate = fmt.parse(candidate);

            todayCal.set(Calendar.HOUR_OF_DAY, 0);
            todayCal.set(Calendar.MINUTE, 0);
            todayCal.set(Calendar.SECOND, 0);
            todayCal.set(Calendar.MILLISECOND, 0);

            if (candDate != null && candDate.getTime() < todayCal.getTimeInMillis()) {
                return (curYear + 1) + "-" + mmdd;
            }
            return candidate;
        } catch (Exception e) {
            return rawDate;
        }
    }

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        SharedPreferences cfg = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String eventId = cfg.getString("event_id_" + appWidgetId, "");
        String overrideColor = cfg.getString("event_color_" + appWidgetId, null);
        int customStart = cfg.getInt("custom_start_" + appWidgetId, 0xFFE4B5DE);
        int customEnd = cfg.getInt("custom_end_" + appWidgetId, 0xFFC44CB4);

        SharedPreferences dataPrefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String apptsJson = dataPrefs.getString("appointments", "[]");
        String lang = dataPrefs.getString("language", "es");

        String title = "Evento";
        String dateStr = "";
        String recurrence = "none";
        String notes = "";
        String colorName = overrideColor != null ? overrideColor : "pink";
        String eventImageDataUrl = null;

        try {
            JSONArray arr = new JSONArray(apptsJson);
            JSONObject found = null;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                if (obj.optString("id", "").equals(eventId)) {
                    found = obj;
                    break;
                }
            }
            if (found != null) {
                title = found.optString("title", "Evento");
                dateStr = found.optString("date", "");
                recurrence = found.optString("recurrence", "none");
                notes = found.optString("notes", "");
                if (overrideColor == null) {
                    String aptColor = found.optString("widgetColor", "");
                    if (!aptColor.isEmpty()) colorName = aptColor;
                }
                String img = found.optString("image", "");
                if (!img.isEmpty()) eventImageDataUrl = img;
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        dateStr = resolveEffectiveDate(dateStr, recurrence, eventId);

        // Load bitmap: prefer custom widget image saved in filesDir, fallback to event's image (asset path or base64)
        Bitmap eventBitmap = loadCustomBitmap(context, appWidgetId);
        if (eventBitmap == null && eventImageDataUrl != null) {
            eventBitmap = loadEventBitmap(context, eventImageDataUrl);
        }

        // Compute days difference from local midnight today
        long daysDiff = 0;
        String formattedDate = dateStr;
        if (dateStr != null && dateStr.matches("\\d{4}-\\d{2}-\\d{2}")) {
            try {
                SimpleDateFormat parser = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
                Date target = parser.parse(dateStr);
                Calendar todayCal = Calendar.getInstance();
                todayCal.set(Calendar.HOUR_OF_DAY, 0);
                todayCal.set(Calendar.MINUTE, 0);
                todayCal.set(Calendar.SECOND, 0);
                todayCal.set(Calendar.MILLISECOND, 0);

                Calendar targetCal = Calendar.getInstance();
                targetCal.setTime(target);
                targetCal.set(Calendar.HOUR_OF_DAY, 0);
                targetCal.set(Calendar.MINUTE, 0);
                targetCal.set(Calendar.SECOND, 0);
                targetCal.set(Calendar.MILLISECOND, 0);

                long diffMs = targetCal.getTimeInMillis() - todayCal.getTimeInMillis();
                daysDiff = TimeUnit.MILLISECONDS.toDays(diffMs);

                Locale dateLoc = "zh".equals(lang) ? Locale.SIMPLIFIED_CHINESE : ("en".equals(lang) ? Locale.US : new Locale("es", "ES"));
                SimpleDateFormat esFmt = "es".equals(lang)
                        ? new SimpleDateFormat("d 'de' MMMM 'de' yyyy", dateLoc)
                        : ("zh".equals(lang)
                            ? new SimpleDateFormat("yyyy年M月d日", dateLoc)
                            : new SimpleDateFormat("MMMM d, yyyy", dateLoc));
                formattedDate = esFmt.format(target);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        String prefix;
        String bigNumber;
        String paraLabel;
        String fullCountdown;

        if ("en".equals(lang)) {
            if (daysDiff == 0) {
                prefix = "It's"; bigNumber = "TODAY"; paraLabel = title; fullCountdown = "Today!";
            } else if (daysDiff == 1) {
                prefix = "It's"; bigNumber = "Tomorrow"; paraLabel = title; fullCountdown = "Tomorrow";
            } else if (daysDiff < 0) {
                long absDays = Math.abs(daysDiff);
                prefix = "Passed"; bigNumber = String.valueOf(absDays);
                paraLabel = (absDays == 1 ? "day ago\n" : "days ago\n") + title;
                fullCountdown = absDays == 1 ? "Yesterday" : absDays + " days ago";
            } else if (daysDiff < 60) {
                prefix = "In"; bigNumber = String.valueOf(daysDiff);
                paraLabel = "Days until\n" + title;
                fullCountdown = daysDiff + " Days Left";
            } else if (daysDiff < 365) {
                long months = Math.max(2, Math.round(daysDiff / 30.0));
                prefix = "In"; bigNumber = String.valueOf(months);
                paraLabel = "Months until\n" + title;
                fullCountdown = months + " Months Left";
            } else {
                long years = Math.max(1, Math.round(daysDiff / 365.0));
                prefix = "In"; bigNumber = String.valueOf(years);
                paraLabel = (years == 1 ? "Year until\n" : "Years until\n") + title;
                fullCountdown = years + (years == 1 ? " Year Left" : " Years Left");
            }
        } else if ("zh".equals(lang)) {
            if (daysDiff == 0) {
                prefix = "就是"; bigNumber = "今天"; paraLabel = title; fullCountdown = "就是今天!";
            } else if (daysDiff == 1) {
                prefix = "就在"; bigNumber = "明天"; paraLabel = title; fullCountdown = "明天";
            } else if (daysDiff < 0) {
                long absDays = Math.abs(daysDiff);
                prefix = "已过"; bigNumber = String.valueOf(absDays);
                paraLabel = "天 · " + title;
                fullCountdown = absDays + " 天前";
            } else if (daysDiff < 60) {
                prefix = "还剩"; bigNumber = String.valueOf(daysDiff);
                paraLabel = "天 · " + title;
                fullCountdown = "还剩 " + daysDiff + " 天";
            } else if (daysDiff < 365) {
                long months = Math.max(2, Math.round(daysDiff / 30.0));
                prefix = "还剩"; bigNumber = String.valueOf(months);
                paraLabel = "个月 · " + title;
                fullCountdown = "还剩 " + months + " 个月";
            } else {
                long years = Math.max(1, Math.round(daysDiff / 365.0));
                prefix = "还剩"; bigNumber = String.valueOf(years);
                paraLabel = "年 · " + title;
                fullCountdown = "还剩 " + years + " 年";
            }
        } else {
            if (daysDiff == 0) {
                prefix = "¡Es"; bigNumber = "HOY"; paraLabel = title; fullCountdown = "¡Es hoy!";
            } else if (daysDiff == 1) {
                prefix = "¡Es"; bigNumber = "Mañana"; paraLabel = title; fullCountdown = "Mañana";
            } else if (daysDiff < 0) {
                long absDays = Math.abs(daysDiff);
                prefix = "Hace"; bigNumber = String.valueOf(absDays);
                paraLabel = (absDays == 1 ? "día" : "días") + "\n" + title;
                fullCountdown = absDays == 1 ? "Fue ayer" : "Hace " + absDays + " días";
            } else if (daysDiff < 60) {
                prefix = "Faltan"; bigNumber = String.valueOf(daysDiff);
                paraLabel = "Días para\n" + title;
                fullCountdown = "Faltan " + daysDiff + " Días";
            } else if (daysDiff < 365) {
                long months = Math.max(2, Math.round(daysDiff / 30.0));
                prefix = "Faltan"; bigNumber = String.valueOf(months);
                paraLabel = "Meses para\n" + title;
                fullCountdown = "Faltan " + months + " Meses";
            } else {
                long years = Math.max(1, Math.round(daysDiff / 365.0));
                prefix = years == 1 ? "Falta" : "Faltan"; bigNumber = String.valueOf(years);
                paraLabel = (years == 1 ? "Año para\n" : "Años para\n") + title;
                fullCountdown = prefix + " " + years + (years == 1 ? " Año" : " Años");
            }
        }

        Bundle options = appWidgetManager.getAppWidgetOptions(appWidgetId);
        int minWidth = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250) : 250;
        boolean isNarrow = minWidth < 170;

        RemoteViews views;
        if (isNarrow) {
            views = new RemoteViews(context.getPackageName(), R.layout.widget_countdown_narrow);
            views.setTextViewText(R.id.countdown_prefix, prefix);
            views.setTextViewText(R.id.countdown_big_number, bigNumber);
            views.setTextViewTextSize(R.id.countdown_big_number, TypedValue.COMPLEX_UNIT_SP, (daysDiff == 1) ? 21f : (daysDiff == 0 ? 32f : 48f));
            views.setTextViewText(R.id.countdown_para_label, paraLabel);
        } else if (eventBitmap != null) {
            views = new RemoteViews(context.getPackageName(), R.layout.widget_countdown_image);
            views.setImageViewBitmap(R.id.countdown_event_image, eventBitmap);
            views.setTextViewText(R.id.countdown_title, title);
            views.setTextViewText(R.id.countdown_text, fullCountdown);
            views.setTextViewText(R.id.countdown_date, formattedDate);
        } else {
            views = new RemoteViews(context.getPackageName(), R.layout.widget_countdown_no_image);
            views.setTextViewText(R.id.countdown_prefix, prefix);
            views.setTextViewText(R.id.countdown_big_number, bigNumber);
            views.setTextViewTextSize(R.id.countdown_big_number, TypedValue.COMPLEX_UNIT_SP, (daysDiff == 1) ? 19f : (daysDiff == 0 ? 28f : 40f));
            views.setTextViewText(R.id.countdown_para_label, paraLabel);
            views.setTextViewText(R.id.countdown_title, title);
            String desc = (notes != null && !notes.trim().isEmpty())
                    ? notes.trim()
                    : (formattedDate + " · Estamos contando los días para este evento.");
            views.setTextViewText(R.id.countdown_description, desc);
        }

        if ("custom".equals(colorName)) {
            Bitmap gradBmp = createRoundedGradientBitmap(context, customStart, customEnd);
            views.setImageViewBitmap(R.id.countdown_bg_image, gradBmp);
        } else {
            views.setImageViewResource(R.id.countdown_bg_image, getBackgroundDrawable(colorName));
        }

        // Tap opens the Calendar screen inside MyNotes
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchIntent.putExtra("route", "/calendar");
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                appWidgetId + 4000,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.countdown_widget_root, pendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    private static Bitmap createRoundedGradientBitmap(Context context, int startColor, int endColor) {
        int w = 480;
        int h = 220;
        float radius = 26f * context.getResources().getDisplayMetrics().density * (480f / 720f);
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new LinearGradient(0, h, w, 0, startColor, endColor, Shader.TileMode.CLAMP));
        canvas.drawRoundRect(new RectF(0, 0, w, h), radius, radius, paint);
        return bmp;
    }

    private static Bitmap loadCustomBitmap(Context context, int appWidgetId) {
        try {
            File file = new File(context.getFilesDir(), "countdown_widget_" + appWidgetId + ".png");
            if (file.exists()) {
                Bitmap raw = BitmapFactory.decodeFile(file.getAbsolutePath());
                return applyRoundedCornersIfOpaque(raw);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        return null;
    }

    public static Bitmap applyRoundedCornersIfOpaque(Bitmap bmp) {
        if (bmp == null) return null;
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        if (w < 8 || h < 8) return bmp;
        int c1 = Color.alpha(bmp.getPixel(2, 2));
        int c2 = Color.alpha(bmp.getPixel(w - 3, 2));
        int c3 = Color.alpha(bmp.getPixel(2, h - 3));
        int c4 = Color.alpha(bmp.getPixel(w - 3, h - 3));
        // Only round corners when image has a solid/non-transparent background
        if (c1 < 245 || c2 < 245 || c3 < 245 || c4 < 245) {
            return bmp;
        }
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        float radius = Math.min(w, h) * 0.14f;
        canvas.drawRoundRect(new RectF(0, 0, w, h), radius, radius, paint);
        return out;
    }

    public static Bitmap loadEventBitmap(Context context, String imageRef) {
        try {
            Bitmap raw = null;
            if (imageRef.startsWith("/")) {
                String assetPath = "public" + imageRef;
                try (InputStream is = context.getAssets().open(assetPath)) {
                    raw = BitmapFactory.decodeStream(is);
                }
            } else {
                int commaIdx = imageRef.indexOf(',');
                String base64 = commaIdx >= 0 ? imageRef.substring(commaIdx + 1) : imageRef;
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            }
            if (raw == null) return null;
            int maxDim = 256;
            int w = raw.getWidth();
            int h = raw.getHeight();
            if (w > maxDim || h > maxDim) {
                float scale = Math.min((float) maxDim / w, (float) maxDim / h);
                w = Math.max(1, Math.round(w * scale));
                h = Math.max(1, Math.round(h * scale));
                raw = Bitmap.createScaledBitmap(raw, w, h, true);
            }
            return applyRoundedCornersIfOpaque(raw);
        } catch (Exception e) {
            e.printStackTrace();
            return null;
        }
    }
}
