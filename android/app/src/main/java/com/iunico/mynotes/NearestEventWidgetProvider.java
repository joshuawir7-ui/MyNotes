package com.iunico.mynotes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Bundle;
import android.util.TypedValue;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.Random;
import java.util.concurrent.TimeUnit;

public class NearestEventWidgetProvider extends AppWidgetProvider {

    // Curated pastel + vibrant extra gradient pairs for automatic random styling (24 combinations)
    private static final int[][] CURATED_GRADIENTS = {
            {0xFFE4B5DE, 0xFFC44CB4}, // Pink orchid
            {0xFF38BDF8, 0xFFA855F7}, // Sky to violet (Tu próximo evento)
            {0xFFB30000, 0xFFE60000}, // Crimson red
            {0xFFFF8A1F, 0xFFFFF000}, // Sunny amber
            {0xFFC7E8B5, 0xFF86CF6B}, // Mint green
            {0xFFD8B4FE, 0xFF8B5CF6}, // Lavender purple
            {0xFFA8D8FF, 0xFF4A90E2}, // Sky blue
            {0xFF99F6E4, 0xFF26C6DA}, // Turquoise
            {0xFFFFD4A3, 0xFFFF7E5F}, // Peach coral
            {0xFFFF9A9E, 0xFFFECFEF}, // Rose blush
            {0xFFF093FB, 0xFFF5576C}, // Berry sunset
            {0xFF5EE7DF, 0xFFB490CA}, // Aurora pastel
            {0xFFFBC2EB, 0xFFA6C1EE}, // Cotton candy
            {0xFF84FAB0, 0xFF8FD3F4}, // Fresh aqua mint
            {0xFFFDCBF1, 0xFFE6DEE9}, // Soft sakura
            {0xFFA1C4FD, 0xFFC2E9FB}, // Ice blue pastel
            {0xFFFFECD2, 0xFFFCB69F}, // Warm apricot
            {0xFF667EEA, 0xFF764BA2}, // Deep indigo violet
            {0xFFFF758C, 0xFFFF7EB3}, // Flamingo pink
            {0xFF43E97B, 0xFF38F9D7}, // Emerald cyan
            {0xFFFA709A, 0xFFFEE140}, // Mango berry
            {0xFF30CFD0, 0xFF330867}, // Ocean twilight
            {0xFFC471F5, 0xFFFA71CD}, // Neon orchid pastel
            {0xFF48C6EF, 0xFF6F86D6}, // Periwinkle breeze
    };

    private static class EventItem {
        String id;
        String title;
        String effectiveDate;
        String notes;
        String time;
        String image;
    }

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

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        SharedPreferences dataPrefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String apptsJson = dataPrefs.getString("appointments", "[]");
        String lang = dataPrefs.getString("language", "es");

        Calendar todayCal = Calendar.getInstance();
        todayCal.set(Calendar.HOUR_OF_DAY, 0);
        todayCal.set(Calendar.MINUTE, 0);
        todayCal.set(Calendar.SECOND, 0);
        todayCal.set(Calendar.MILLISECOND, 0);
        long todayMs = todayCal.getTimeInMillis();
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);

        ArrayList<EventItem> allFuture = new ArrayList<>();
        String minDate = null;

        try {
            JSONArray arr = new JSONArray(apptsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String id = obj.optString("id", "");
                String rawDate = obj.optString("date", "");
                String recurrence = obj.optString("recurrence", "none");
                if (id.isEmpty() || !rawDate.matches("\\d{4}-\\d{2}-\\d{2}")) continue;

                String effDate = CountdownWidgetProvider.resolveEffectiveDate(rawDate, recurrence, id);
                Date parsed = fmt.parse(effDate);
                if (parsed == null || parsed.getTime() < todayMs) continue;

                EventItem item = new EventItem();
                item.id = id;
                item.title = obj.optString("title", "Evento");
                item.effectiveDate = effDate;
                item.notes = obj.optString("notes", "");
                item.time = obj.optString("time", "");
                item.image = obj.optString("image", "");
                allFuture.add(item);

                if (minDate == null || effDate.compareTo(minDate) < 0) {
                    minDate = effDate;
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        ArrayList<EventItem> nearestList = new ArrayList<>();
        if (minDate != null) {
            for (EventItem item : allFuture) {
                if (minDate.equals(item.effectiveDate)) {
                    nearestList.add(item);
                }
            }
        }

        // Pick a pretty random gradient (including extra curated combinations)
        int[] grad = CURATED_GRADIENTS[new Random().nextInt(CURATED_GRADIENTS.length)];
        Bitmap bgBitmap = createRoundedGradientBitmap(context, grad[0], grad[1]);

        if (nearestList.isEmpty()) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_countdown_no_image);
            views.setImageViewBitmap(R.id.countdown_bg_image, bgBitmap);
            views.setTextViewText(R.id.countdown_prefix, "");
            views.setTextViewText(R.id.countdown_big_number, "--");
            views.setTextViewTextSize(R.id.countdown_big_number, TypedValue.COMPLEX_UNIT_SP, 34f);
            views.setTextViewText(R.id.countdown_para_label, "en".equals(lang) ? "Calendar" : ("zh".equals(lang) ? "日历" : "Calendario"));
            views.setTextViewText(R.id.countdown_title, "en".equals(lang) ? "No upcoming events" : ("zh".equals(lang) ? "暂无即将到来的事件" : "Sin eventos próximos"));
            views.setTextViewText(R.id.countdown_description, "en".equals(lang) ? "Add an event in MyNotes to see it here." : ("zh".equals(lang) ? "在 MyNotes 中添加事件即可在此显示。" : "Agrega un evento en MyNotes para verlo aquí."));
            attachTapIntent(context, appWidgetId, views, R.id.countdown_widget_root);
            appWidgetManager.updateAppWidget(appWidgetId, views);
            return;
        }

        // Compute daysDiff & formattedDate for minDate
        long daysDiff = 0;
        String formattedDate = minDate;
        try {
            Date target = fmt.parse(minDate);
            if (target != null) {
                daysDiff = TimeUnit.MILLISECONDS.toDays(target.getTime() - todayMs);
                Locale dateLoc = "zh".equals(lang) ? Locale.SIMPLIFIED_CHINESE : ("en".equals(lang) ? Locale.US : new Locale("es", "ES"));
                SimpleDateFormat esFmt = "es".equals(lang)
                        ? new SimpleDateFormat("d 'de' MMMM 'de' yyyy", dateLoc)
                        : ("zh".equals(lang)
                            ? new SimpleDateFormat("yyyy年M月d日", dateLoc)
                            : new SimpleDateFormat("MMMM d, yyyy", dateLoc));
                formattedDate = esFmt.format(target);
            }
        } catch (Exception ignored) { }

        String prefix;
        String bigNumber;
        String fullCountdown;
        if ("en".equals(lang)) {
            if (daysDiff <= 0) {
                prefix = "It's"; bigNumber = "TODAY"; fullCountdown = "Today!";
            } else if (daysDiff == 1) {
                prefix = "It's"; bigNumber = "Tomorrow"; fullCountdown = "Tomorrow";
            } else if (daysDiff < 60) {
                prefix = "In"; bigNumber = String.valueOf(daysDiff); fullCountdown = daysDiff + " Days Left";
            } else if (daysDiff < 365) {
                long months = Math.max(2, Math.round(daysDiff / 30.0));
                prefix = "In"; bigNumber = String.valueOf(months); fullCountdown = months + " Months Left";
            } else {
                long years = Math.max(1, Math.round(daysDiff / 365.0));
                prefix = "In"; bigNumber = String.valueOf(years); fullCountdown = years + (years == 1 ? " Year Left" : " Years Left");
            }
        } else if ("zh".equals(lang)) {
            if (daysDiff <= 0) {
                prefix = "就是"; bigNumber = "今天"; fullCountdown = "就是今天!";
            } else if (daysDiff == 1) {
                prefix = "就在"; bigNumber = "明天"; fullCountdown = "明天";
            } else if (daysDiff < 60) {
                prefix = "还剩"; bigNumber = String.valueOf(daysDiff); fullCountdown = "还剩 " + daysDiff + " 天";
            } else if (daysDiff < 365) {
                long months = Math.max(2, Math.round(daysDiff / 30.0));
                prefix = "还剩"; bigNumber = String.valueOf(months); fullCountdown = "还剩 " + months + " 个月";
            } else {
                long years = Math.max(1, Math.round(daysDiff / 365.0));
                prefix = "还剩"; bigNumber = String.valueOf(years); fullCountdown = "还剩 " + years + " 年";
            }
        } else {
            if (daysDiff <= 0) {
                prefix = "¡Es"; bigNumber = "HOY"; fullCountdown = "¡Es hoy!";
            } else if (daysDiff == 1) {
                prefix = "¡Es"; bigNumber = "Mañana"; fullCountdown = "Mañana";
            } else if (daysDiff < 60) {
                prefix = "Faltan"; bigNumber = String.valueOf(daysDiff); fullCountdown = "Faltan " + daysDiff + " Días";
            } else if (daysDiff < 365) {
                long months = Math.max(2, Math.round(daysDiff / 30.0));
                prefix = "Faltan"; bigNumber = String.valueOf(months); fullCountdown = "Faltan " + months + " Meses";
            } else {
                long years = Math.max(1, Math.round(daysDiff / 365.0));
                prefix = years == 1 ? "Falta" : "Faltan"; bigNumber = String.valueOf(years); fullCountdown = prefix + " " + years + (years == 1 ? " Año" : " Años");
            }
        }

        Bundle options = appWidgetManager.getAppWidgetOptions(appWidgetId);
        int minWidth = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250) : 250;
        boolean isNarrow = minWidth < 170;

        if (nearestList.size() == 1 || isNarrow) {
            EventItem ev = nearestList.get(0);
            Bitmap eventBitmap = (ev.image != null && !ev.image.isEmpty())
                    ? CountdownWidgetProvider.loadEventBitmap(context, ev.image)
                    : null;
            String paraLabel = nearestList.size() > 1
                    ? nearestList.size() + " Eventos"
                    : (daysDiff <= 1 ? ev.title : (daysDiff < 60 ? "Días para\n" : (daysDiff < 365 ? "Meses para\n" : (bigNumber.equals("1") ? "Año para\n" : "Años para\n"))) + ev.title);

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
                views.setTextViewText(R.id.countdown_title, ev.title);
                views.setTextViewText(R.id.countdown_text, fullCountdown);
                views.setTextViewText(R.id.countdown_date, formattedDate);
            } else {
                views = new RemoteViews(context.getPackageName(), R.layout.widget_countdown_no_image);
                views.setTextViewText(R.id.countdown_prefix, prefix);
                views.setTextViewText(R.id.countdown_big_number, bigNumber);
                views.setTextViewTextSize(R.id.countdown_big_number, TypedValue.COMPLEX_UNIT_SP, (daysDiff == 1) ? 19f : (daysDiff == 0 ? 28f : 40f));
                views.setTextViewText(R.id.countdown_para_label, paraLabel);
                views.setTextViewText(R.id.countdown_title, ev.title);
                String desc = (ev.notes != null && !ev.notes.trim().isEmpty())
                        ? ev.notes.trim()
                        : (formattedDate + " · Estamos contando los días para este evento.");
                views.setTextViewText(R.id.countdown_description, desc);
            }
            views.setImageViewBitmap(R.id.countdown_bg_image, bgBitmap);
            attachTapIntent(context, appWidgetId, views, R.id.countdown_widget_root);
            appWidgetManager.updateAppWidget(appWidgetId, views);
            return;
        }

        if (nearestList.size() == 2) {
            EventItem e1 = nearestList.get(0);
            EventItem e2 = nearestList.get(1);
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_nearest_two);
            views.setImageViewBitmap(R.id.nearest_bg_image, bgBitmap);
            views.setTextViewText(R.id.nearest_two_countdown, fullCountdown + " · " + formattedDate);
            views.setTextViewText(R.id.nearest_two_title1, e1.title);
            views.setTextViewText(R.id.nearest_two_desc1, (e1.notes != null && !e1.notes.trim().isEmpty()) ? e1.notes.trim() : e1.time);
            views.setTextViewText(R.id.nearest_two_title2, e2.title);
            views.setTextViewText(R.id.nearest_two_desc2, (e2.notes != null && !e2.notes.trim().isEmpty()) ? e2.notes.trim() : e2.time);
            attachTapIntent(context, appWidgetId, views, R.id.nearest_widget_root);
            appWidgetManager.updateAppWidget(appWidgetId, views);
            return;
        }

        // 3 or more events on the nearest date
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_nearest_multi);
        views.setImageViewBitmap(R.id.nearest_bg_image, bgBitmap);
        views.setTextViewText(R.id.nearest_multi_prefix, prefix);
        views.setTextViewText(R.id.nearest_multi_number, bigNumber);
        views.setTextViewTextSize(R.id.nearest_multi_number, TypedValue.COMPLEX_UNIT_SP, (daysDiff == 1) ? 18f : (daysDiff == 0 ? 26f : 38f));
        views.setTextViewText(R.id.nearest_multi_sub,
                "en".equals(lang) ? (nearestList.size() + " Events")
                        : ("zh".equals(lang) ? (nearestList.size() + " 个事件")
                        : (nearestList.size() + " Eventos sucederán")));

        views.setTextViewText(R.id.nearest_multi_item1, formatShortLine(nearestList.get(0)));
        views.setTextViewText(R.id.nearest_multi_item2, formatShortLine(nearestList.get(1)));
        String third = formatShortLine(nearestList.get(2));
        if (nearestList.size() > 3) {
            third = third + " (+" + (nearestList.size() - 3) + ")";
        }
        views.setTextViewText(R.id.nearest_multi_item3, third);

        attachTapIntent(context, appWidgetId, views, R.id.nearest_widget_root);
        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    private static String formatShortLine(EventItem ev) {
        if (ev.notes != null && !ev.notes.trim().isEmpty()) {
            return ev.title + " · " + ev.notes.trim();
        }
        return ev.title;
    }

    private static void attachTapIntent(Context context, int appWidgetId, RemoteViews views, int rootId) {
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchIntent.putExtra("route", "/calendar");
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                appWidgetId + 5000,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(rootId, pendingIntent);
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
}
