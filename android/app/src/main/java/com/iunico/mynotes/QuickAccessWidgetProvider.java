package com.iunico.mynotes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.RemoteViews;

/**
 * Pill-shaped Quick Access Widget with rounded stadium corners and 3 direct shortcuts:
 * 1. Balance  -> mynotes://open?tab=balance
 * 2. Notas    -> mynotes://open?tab=notes
 * 3. Hábitos  -> mynotes://open?tab=tasks
 */
public class QuickAccessWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager appWidgetManager,
                                          int appWidgetId, Bundle newOptions) {
        updateAppWidget(context, appWidgetManager, appWidgetId);
    }

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        try {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_access);

            SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
            String prefDark = prefs.getString("isDarkMode", "");
            boolean isDark;
            if ("true".equals(prefDark)) {
                isDark = true;
            } else if ("false".equals(prefDark)) {
                isDark = false;
            } else {
                int nightMode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
                isDark = (nightMode == Configuration.UI_MODE_NIGHT_YES);
            }

            views.setInt(
                R.id.widget_quick_access_pill,
                "setBackgroundResource",
                isDark ? R.drawable.widget_quick_access_bg_dark : R.drawable.widget_quick_access_bg
            );

            int iconTint = isDark ? Color.parseColor("#D4D4D8") : Color.parseColor("#6E717A");
            views.setInt(R.id.icon_quick_balance, "setColorFilter", iconTint);
            views.setInt(R.id.icon_quick_notes, "setColorFilter", iconTint);
            views.setInt(R.id.icon_quick_habits, "setColorFilter", iconTint);

            views.setOnClickPendingIntent(
                R.id.btn_quick_balance,
                buildDeepLinkPendingIntent(context, appWidgetId * 10 + 1, "mynotes://open?tab=balance")
            );
            views.setOnClickPendingIntent(
                R.id.btn_quick_notes,
                buildDeepLinkPendingIntent(context, appWidgetId * 10 + 2, "mynotes://open?tab=notes")
            );
            views.setOnClickPendingIntent(
                R.id.btn_quick_habits,
                buildDeepLinkPendingIntent(context, appWidgetId * 10 + 3, "mynotes://open?tab=tasks")
            );

            appWidgetManager.updateAppWidget(appWidgetId, views);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private static PendingIntent buildDeepLinkPendingIntent(Context context, int requestCode, String uriString) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse(uriString));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, requestCode, intent, flags);
    }
}
