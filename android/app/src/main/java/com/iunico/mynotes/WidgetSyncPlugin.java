package com.iunico.mynotes;

import android.appwidget.AppWidgetManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import android.Manifest;
import android.os.Build;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import androidx.core.app.NotificationManagerCompat;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;

@CapacitorPlugin(
    name = "WidgetSync",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class WidgetSyncPlugin extends Plugin {

    private static WidgetSyncPlugin instance;
    private static String pendingOpenNoteId = null;
    private static String pendingSharedContent = null;

    private BroadcastReceiver imageDownloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if ("com.iunico.mynotes.IMAGE_DOWNLOADED".equals(intent.getAction())) {
                JSObject data = new JSObject();
                data.put("driveFileId", intent.getStringExtra("driveFileId"));
                data.put("noteId", intent.getStringExtra("noteId"));
                data.put("blockId", intent.getStringExtra("blockId"));
                data.put("localUri", intent.getStringExtra("localUri"));
                notifyListeners("imageDownloaded", data);
            }
        }
    };

    @Override
    public void load() {
        super.load();
        instance = this;
        ContextCompat.registerReceiver(
            getContext(),
            imageDownloadReceiver,
            new IntentFilter("com.iunico.mynotes.IMAGE_DOWNLOADED"),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        try {
            getContext().unregisterReceiver(imageDownloadReceiver);
        } catch (IllegalArgumentException e) {
            // Ignored, receiver not registered
        }
    }

    public static void notifyPendingNote(String noteId) {
        JSObject data = new JSObject();
        data.put("noteId", noteId);
        if (instance != null) {
            instance.notifyListeners("noteOpenRequested", data);
        }
    }

    public static void notifyPendingHabitTimer(String taskId) {
        JSObject data = new JSObject();
        data.put("taskId", taskId);
        if (instance != null) {
            instance.notifyListeners("habitTimerOpenRequested", data);
        }
    }

    public static void notifySharedFile(String jsonContent) {
        if (jsonContent == null || jsonContent.isEmpty()) return;
        pendingSharedContent = jsonContent;
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("content", jsonContent);
            instance.notifyListeners("sharedFileReceived", data);
        }
    }

    @PluginMethod
    public void getPendingSharedFile(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("content", pendingSharedContent);
        pendingSharedContent = null;
        call.resolve(ret);
    }

    public static void notifyTasksChanged() {
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("timestamp", System.currentTimeMillis());
            instance.notifyListeners("tasksUpdated", data);
        }
    }

    public static void notifyAppointmentsChanged() {
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("timestamp", System.currentTimeMillis());
            instance.notifyListeners("appointmentsUpdated", data);
        }
    }

    public static void notifyNotesChanged() {
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("timestamp", System.currentTimeMillis());
            instance.notifyListeners("notesUpdated", data);
        }
    }

    public static void notifyBalanceTransactionAdded(String txJson) {
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("transaction", txJson);
            data.put("timestamp", System.currentTimeMillis());
            instance.notifyListeners("balanceTransactionAdded", data);
        }
    }

    public static void notifyAssistantAction(Context context, String actionJson) {
        if (context != null && actionJson != null) {
            context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE)
                .edit()
                .putString("pending_assistant_action", actionJson)
                .apply();
        }
        if (instance != null) {
            JSObject data = new JSObject();
            data.put("action", actionJson);
            data.put("timestamp", System.currentTimeMillis());
            instance.notifyListeners("assistantAction", data);
        }
    }

    @PluginMethod
    public void updateWidgetData(PluginCall call) {
        String goalsJson = call.getString("goals");
        String appointmentsJson = call.getString("appointments");
        String notesJson = call.getString("notes");
        String tasksJson = call.getString("tasks");
        String snapshotsJson = call.getString("dailySnapshots");
        String language = call.getString("language");
        String currency = call.getString("currency");
        String notificationsEnabled = call.getString("notificationsEnabled");
        String isDarkMode = call.getString("isDarkMode");
        String pinnedNoteId = call.getString("pinnedNoteId");
        String noteFontFamily = call.getString("noteFontFamily");
        Boolean priorityRemindersEnabled = call.getBoolean("priorityRemindersEnabled");
        String priorityReminderSlots = call.getString("priorityReminderSlots");

        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        
        if (goalsJson != null) editor.putString("goals", goalsJson);
        if (appointmentsJson != null) editor.putString("appointments", appointmentsJson);
        if (notesJson != null) editor.putString("notes", notesJson);
        if (tasksJson != null) editor.putString("tasks", tasksJson);
        if (snapshotsJson != null) editor.putString("dailySnapshots", snapshotsJson);
        if (language != null) editor.putString("language", language);
        if (currency != null) editor.putString("currency", currency);
        if (notificationsEnabled != null) editor.putString("notificationsEnabled", notificationsEnabled);
        if (isDarkMode != null) editor.putString("isDarkMode", isDarkMode);
        if (pinnedNoteId != null) editor.putString("pinnedNoteId", pinnedNoteId);
        if (noteFontFamily != null) editor.putString("noteFontFamily", noteFontFamily);
        if (priorityRemindersEnabled != null) editor.putBoolean("priority_reminders_enabled", priorityRemindersEnabled);
        if (priorityReminderSlots != null) editor.putString("priority_reminder_slots", priorityReminderSlots);
        
        editor.apply();

        if (!"false".equals(prefs.getString("notificationsEnabled", "true"))) {
            EventsReminderReceiver.checkAndShowEventNotifications(context);
        }

        if (tasksJson != null && !"false".equals(notificationsEnabled)) {
            try {
                JSONArray tasksArr = new JSONArray(tasksJson);
                HabitActionReceiver.updateNotification(context, tasksArr);
            } catch (Exception ignored) {}
        }

        broadcastWidgetUpdate();

        call.resolve();
    }

    @PluginMethod
    public void updateBalanceTransactions(PluginCall call) {
        String transactionsJson = call.getString("transactions");
        if (transactionsJson == null) {
            call.reject("transactions JSON is required");
            return;
        }
        Double goalVal = call.getDouble("goal");
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);

        // Preserve any not-yet-drained widget transactions so the widget never flickers back to old balance
        String finalJson = transactionsJson;
        try {
            String pendingJson = prefs.getString("pending_widget_balance_transactions", "[]");
            JSONArray pendingArr = new JSONArray(pendingJson);
            if (pendingArr.length() > 0) {
                JSONArray appArr = new JSONArray(transactionsJson);
                for (int i = 0; i < pendingArr.length(); i++) {
                    appArr.put(pendingArr.getJSONObject(i));
                }
                finalJson = appArr.toString();
            }
        } catch (Exception ignored) {}

        SharedPreferences.Editor editor = prefs.edit();
        editor.putString("balance_transactions", finalJson);
        if (goalVal != null && goalVal > 0) {
            editor.putString("balance_goal", String.valueOf(goalVal));
        }
        editor.apply();

        // Refresh all Balance widget instances
        android.appwidget.AppWidgetManager manager = android.appwidget.AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new android.content.ComponentName(context, BalanceWidgetProvider.class));
        for (int id : ids) {
            BalanceWidgetProvider.updateAppWidget(context, manager, id);
        }

        call.resolve();
    }

    @PluginMethod
    public void getPendingBalanceTransactions(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String pendingJson = prefs.getString("pending_widget_balance_transactions", "[]");
        if (!"[]".equals(pendingJson)) {
            prefs.edit().putString("pending_widget_balance_transactions", "[]").commit();
        }
        JSObject ret = new JSObject();
        ret.put("transactions", pendingJson);
        call.resolve(ret);
    }

    private void broadcastWidgetUpdate() {
        new Thread(new Runnable() {
            @Override
            public void run() {
                Context context = getContext();
                AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);

                // Notify Tasks widget
                int[] tasksIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, TasksWidgetProvider.class));
                if (tasksIds != null && tasksIds.length > 0) {
                    appWidgetManager.notifyAppWidgetViewDataChanged(tasksIds, R.id.widget_tasks_list);
                    
                    Intent intent = new Intent(context, TasksWidgetProvider.class);
                    intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                    intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, tasksIds);
                    context.sendBroadcast(intent);
                }

                // Notify Notes widget
                int[] notesIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, NotesWidgetProvider.class));
                if (notesIds != null && notesIds.length > 0) {
                    appWidgetManager.notifyAppWidgetViewDataChanged(notesIds, R.id.widget_note_content_list);

                    Intent intent = new Intent(context, NotesWidgetProvider.class);
                    intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                    intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, notesIds);
                    context.sendBroadcast(intent);
                }

                // Notify Quotes widget
                int[] quotesIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, QuotesWidgetProvider.class));
                if (quotesIds != null && quotesIds.length > 0) {
                    Intent intent = new Intent(context, QuotesWidgetProvider.class);
                    intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                    intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, quotesIds);
                    context.sendBroadcast(intent);
                }

                // Notify Goals widget
                int[] goalsIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, GoalsWidget.class));
                if (goalsIds != null && goalsIds.length > 0) {
                    for (int id : goalsIds) {
                        GoalsWidget.updateAppWidget(context, appWidgetManager, id);
                    }
                }

                // Notify Weekly widget
                int[] weeklyIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, WeeklyWidgetProvider.class));
                if (weeklyIds != null && weeklyIds.length > 0) {
                    Intent intent = new Intent(context, WeeklyWidgetProvider.class);
                    intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                    intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, weeklyIds);
                    context.sendBroadcast(intent);
                }

                // Notify Calendar widget
                int[] calendarIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, CalendarWidgetProvider.class));
                if (calendarIds != null && calendarIds.length > 0) {
                    appWidgetManager.notifyAppWidgetViewDataChanged(calendarIds, R.id.widget_calendar_events_list);

                    Intent intent = new Intent(context, CalendarWidgetProvider.class);
                    intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                    intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, calendarIds);
                    context.sendBroadcast(intent);
                }

                // Notify Balance widget
                int[] balanceIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, BalanceWidgetProvider.class));
                if (balanceIds != null && balanceIds.length > 0) {
                    for (int id : balanceIds) {
                        BalanceWidgetProvider.updateAppWidget(context, appWidgetManager, id);
                    }
                }

                // Notify Quick Access pill widget (sync light/dark theme)
                int[] quickIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, QuickAccessWidgetProvider.class));
                if (quickIds != null && quickIds.length > 0) {
                    for (int id : quickIds) {
                        QuickAccessWidgetProvider.updateAppWidget(context, appWidgetManager, id);
                    }
                }
            }
        }).start();
    }

    @PluginMethod
    public void showHabitNotification(PluginCall call) {
        String tasksJson = call.getString("tasks");
        if (tasksJson == null) {
            call.reject("Must provide tasks JSON");
            return;
        }

        try {
            JSONArray tasks = new JSONArray(tasksJson);
            HabitActionReceiver.updateNotification(getContext(), tasks);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to show notification: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open battery settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openMiuiAutostart(PluginCall call) {
        try {
            Intent intent = new Intent();
            intent.setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            // Fallback for other OEMs or if activity doesn't exist
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception err) {
                call.reject("Failed to open autostart: " + e.getMessage());
            }
        }
    }

    @PluginMethod
    public void getTasks(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String tasksJson = prefs.getString("tasks", "[]");
        JSObject ret = new JSObject();
        ret.put("tasks", tasksJson);
        call.resolve(ret);
    }

    @PluginMethod
    public void getNotes(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String notesJson = prefs.getString("notes", "[]");
        JSObject ret = new JSObject();
        ret.put("notes", notesJson);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPendingOpenNote(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String noteId = prefs.getString("pending_open_note_id", null);
        JSObject ret = new JSObject();
        if (noteId != null) {
            ret.put("noteId", noteId);
            prefs.edit().remove("pending_open_note_id").apply();
        } else {
            ret.put("noteId", JSObject.NULL);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getPendingOpenHabitTimer(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String taskId = prefs.getString("pending_open_habit_timer_id", null);
        JSObject ret = new JSObject();
        if (taskId != null) {
            ret.put("taskId", taskId);
        } else {
            ret.put("taskId", JSObject.NULL);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void clearPendingOpenHabitTimer(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        prefs.edit().remove("pending_open_habit_timer_id").apply();
        call.resolve();
    }

    @PluginMethod
    public void getPendingAssistantAction(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String actionJson = prefs.getString("pending_assistant_action", null);
        JSObject ret = new JSObject();
        if (actionJson != null) {
            ret.put("action", actionJson);
            prefs.edit().remove("pending_assistant_action").apply();
        } else {
            ret.put("action", JSObject.NULL);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPinNotesWidget(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(getContext());
            if (appWidgetManager != null && appWidgetManager.isRequestPinAppWidgetSupported()) {
                ComponentName myProvider = new ComponentName(getContext(), NotesWidgetProvider.class);
                boolean requested = appWidgetManager.requestPinAppWidget(myProvider, null, null);
                ret.put("supported", true);
                ret.put("requested", requested);
                call.resolve(ret);
                return;
            }
        }
        ret.put("supported", false);
        ret.put("requested", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPinCountdownWidget(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(getContext());
            if (appWidgetManager != null && appWidgetManager.isRequestPinAppWidgetSupported()) {
                ComponentName myProvider = new ComponentName(getContext(), CountdownWidgetProvider.class);
                boolean requested = appWidgetManager.requestPinAppWidget(myProvider, null, null);
                ret.put("supported", true);
                ret.put("requested", requested);
                call.resolve(ret);
                return;
            }
        }
        ret.put("supported", false);
        ret.put("requested", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppointments(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String appointmentsJson = prefs.getString("appointments", "[]");
        JSObject ret = new JSObject();
        ret.put("appointments", appointmentsJson);
        call.resolve(ret);
    }

    @PluginMethod
    public void enqueueCloudSync(PluginCall call) {
        String token = call.getString("token");
        String payload = call.getString("payload");
        
        if (token == null || payload == null) {
            call.reject("Token and payload are required");
            return;
        }
        
        try {
            // Save payload to a file since it can be large
            java.io.File file = new java.io.File(getContext().getFilesDir(), "cloud_sync_payload.json");
            java.io.FileOutputStream fos = new java.io.FileOutputStream(file);
            fos.write(payload.getBytes("UTF-8"));
            fos.close();
            
            // Save token
            SharedPreferences prefs = getContext().getSharedPreferences("CloudSync", Context.MODE_PRIVATE);
            prefs.edit().putString("googleToken", token).apply();
            
            // Enqueue Worker
            androidx.work.OneTimeWorkRequest syncRequest = new androidx.work.OneTimeWorkRequest.Builder(NoteSyncWorker.class)
                .setConstraints(new androidx.work.Constraints.Builder()
                    .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                    .build())
                .build();
                
            androidx.work.WorkManager.getInstance(getContext())
                .enqueueUniqueWork("GoogleDriveCloudSync", androidx.work.ExistingWorkPolicy.REPLACE, syncRequest);
                
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to enqueue sync: " + e.getMessage());
        }
    }

    @PluginMethod
    public void enqueueImageDownload(PluginCall call) {
        String token = call.getString("token");
        String driveFileId = call.getString("driveFileId");
        String noteId = call.getString("noteId");
        String blockId = call.getString("blockId");
        String fileName = call.getString("fileName");

        if (token == null || driveFileId == null || noteId == null || blockId == null) {
            call.reject("token, driveFileId, noteId, blockId are required");
            return;
        }

        try {
            SharedPreferences prefs = getContext().getSharedPreferences("CloudSync", Context.MODE_PRIVATE);
            prefs.edit().putString("googleToken", token).apply();

            androidx.work.Data inputData = new androidx.work.Data.Builder()
                .putString("driveFileId", driveFileId)
                .putString("noteId", noteId)
                .putString("blockId", blockId)
                .putString("fileName", fileName)
                .build();

            androidx.work.OneTimeWorkRequest downloadRequest = new androidx.work.OneTimeWorkRequest.Builder(ImageDownloadWorker.class)
                .setInputData(inputData)
                .setConstraints(new androidx.work.Constraints.Builder()
                    .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                    .build())
                .build();

            androidx.work.WorkManager.getInstance(getContext())
                .enqueueUniqueWork("ImageDownload_" + driveFileId, androidx.work.ExistingWorkPolicy.REPLACE, downloadRequest);

            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to enqueue image download: " + e.getMessage());
        }
    }

    @PluginMethod
    public void fetchLinkMetadata(PluginCall call) {
        final String targetUrl = call.getString("url");
        if (targetUrl == null || targetUrl.trim().isEmpty()) {
            call.reject("url is required");
            return;
        }
        java.util.concurrent.Executors.newSingleThreadExecutor().execute(() -> {
            java.net.HttpURLConnection conn = null;
            try {
                java.net.URL url = new java.net.URL(targetUrl);
                conn = (java.net.HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36");
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml");

                int code = conn.getResponseCode();
                if (code < 200 || code >= 400) {
                    call.resolve(new JSObject());
                    return;
                }

                java.io.BufferedReader reader = new java.io.BufferedReader(
                    new java.io.InputStreamReader(conn.getInputStream(), java.nio.charset.StandardCharsets.UTF_8)
                );
                StringBuilder html = new StringBuilder();
                char[] buf = new char[4096];
                int read;
                while ((read = reader.read(buf)) != -1 && html.length() < 120000) {
                    html.append(buf, 0, read);
                }
                reader.close();
                String body = html.toString();

                String ogTitle = extractMetaContent(body, "og:title");
                if (ogTitle.isEmpty()) ogTitle = extractMetaContent(body, "twitter:title");
                if (ogTitle.isEmpty()) {
                    java.util.regex.Matcher tm = java.util.regex.Pattern.compile("(?is)<title[^>]*>(.*?)</title>").matcher(body);
                    if (tm.find()) ogTitle = tm.group(1).replaceAll("\\s+", " ").trim();
                }

                String ogDesc = extractMetaContent(body, "og:description");
                if (ogDesc.isEmpty()) ogDesc = extractMetaContent(body, "twitter:description");
                if (ogDesc.isEmpty()) ogDesc = extractMetaContent(body, "description");

                String ogImage = extractMetaContent(body, "og:image");
                if (ogImage.isEmpty()) ogImage = extractMetaContent(body, "twitter:image");
                if (!ogImage.isEmpty() && !ogImage.startsWith("http")) {
                    try {
                        ogImage = new java.net.URL(url, ogImage).toString();
                    } catch (Exception ignored) {}
                }

                String siteName = extractMetaContent(body, "og:site_name");
                if (siteName.isEmpty()) {
                    siteName = url.getHost() != null ? url.getHost().replaceFirst("^www\\.", "") : "";
                }

                JSObject res = new JSObject();
                res.put("title", decodeHtmlEntities(ogTitle));
                res.put("description", decodeHtmlEntities(ogDesc));
                res.put("image", ogImage);
                res.put("domain", decodeHtmlEntities(siteName));
                call.resolve(res);
            } catch (Exception e) {
                call.resolve(new JSObject());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private String extractMetaContent(String html, String key) {
        String quoted = java.util.regex.Pattern.quote(key);
        java.util.regex.Pattern p1 = java.util.regex.Pattern.compile(
            "(?is)<meta[^>]+(?:property|name)\\s*=\\s*[\"']" + quoted + "[\"'][^>]+content\\s*=\\s*[\"']([^\"']*)[\"']"
        );
        java.util.regex.Matcher m1 = p1.matcher(html);
        if (m1.find()) return m1.group(1).trim();

        java.util.regex.Pattern p2 = java.util.regex.Pattern.compile(
            "(?is)<meta[^>]+content\\s*=\\s*[\"']([^\"']*)[\"'][^>]+(?:property|name)\\s*=\\s*[\"']" + quoted + "[\"']"
        );
        java.util.regex.Matcher m2 = p2.matcher(html);
        if (m2.find()) return m2.group(1).trim();
        return "";
    }

    private String decodeHtmlEntities(String s) {
        if (s == null || s.isEmpty()) return "";
        return android.text.Html.fromHtml(s, android.text.Html.FROM_HTML_MODE_LEGACY).toString().trim();
    }

    @PluginMethod
    public void shareToWhatsApp(PluginCall call) {
        try {
            com.getcapacitor.JSArray filesArray = call.getArray("files");
            String mimeType = call.getString("mimeType", "image/jpeg");
            String caption = call.getString("text", "");

            if (filesArray == null || filesArray.length() == 0) {
                call.reject("files array is required");
                return;
            }

            Context context = getContext();
            java.io.File shareDir = new java.io.File(context.getCacheDir(), "whatsapp_share");
            if (!shareDir.exists()) {
                shareDir.mkdirs();
            } else {
                java.io.File[] old = shareDir.listFiles();
                if (old != null) {
                    for (java.io.File f : old) f.delete();
                }
            }

            java.util.ArrayList<android.net.Uri> uris = new java.util.ArrayList<>();
            String authority = context.getPackageName() + ".fileprovider";

            for (int i = 0; i < filesArray.length(); i++) {
                org.json.JSONObject obj = filesArray.getJSONObject(i);
                String rawBase64 = obj.optString("base64", "");
                String fileName = obj.optString("fileName", "mynotes_" + i + ".jpg");
                if (rawBase64.contains(",")) {
                    rawBase64 = rawBase64.substring(rawBase64.indexOf(",") + 1);
                }
                byte[] decoded = android.util.Base64.decode(rawBase64, android.util.Base64.DEFAULT);
                java.io.File outFile = new java.io.File(shareDir, fileName);
                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                    fos.write(decoded);
                }
                android.net.Uri contentUri = androidx.core.content.FileProvider.getUriForFile(context, authority, outFile);
                uris.add(contentUri);
            }

            if (uris.isEmpty()) {
                call.reject("No files written");
                return;
            }

            Intent shareIntent = new Intent(uris.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            if (uris.size() > 1) {
                shareIntent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            } else {
                shareIntent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            }
            if (caption != null && !caption.isEmpty()) {
                shareIntent.putExtra(Intent.EXTRA_TEXT, caption);
            }
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            android.content.ClipData clip = android.content.ClipData.newUri(context.getContentResolver(), "MyNotes", uris.get(0));
            for (int i = 1; i < uris.size(); i++) {
                clip.addItem(new android.content.ClipData.Item(uris.get(i)));
            }
            shareIntent.setClipData(clip);

            android.content.pm.PackageManager pm = context.getPackageManager();
            String targetPkg = null;
            for (String pkg : new String[] { "com.whatsapp", "com.whatsapp.w4b" }) {
                try {
                    pm.getPackageInfo(pkg, 0);
                    targetPkg = pkg;
                    break;
                } catch (Exception ignored) {}
            }

            if (targetPkg != null) {
                shareIntent.setPackage(targetPkg);
                context.startActivity(shareIntent);
            } else {
                Intent chooser = Intent.createChooser(shareIntent, "WhatsApp");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to share to WhatsApp: " + e.getMessage());
        }
    }

    @PluginMethod
    public void startTaskGroupReminder(PluginCall call) {
        Context context = getContext();
        startTaskGroupReminderInternal(context);
        call.resolve();
    }

    private void startTaskGroupReminderInternal(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        Intent intent = new Intent(context, TaskGroupReminderReceiver.class);
        
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        // Schedule every 5 hours (5 * 60 * 60 * 1000 ms)
        long interval = 5 * 60 * 60 * 1000;
        long triggerAt = System.currentTimeMillis() + interval;

        if (alarmManager != null) {
            alarmManager.setInexactRepeating(
                AlarmManager.RTC_WAKEUP, triggerAt, interval, pendingIntent
            );
        }

        // Schedule daily high-priority tasks reminder at 8:00 PM
        scheduleHighPriorityReminder(context);

        // Schedule daily events reminder at 8:00 AM
        EventsReminderReceiver.rescheduleAlarm(context);
    }

    @PluginMethod
    public void stopTaskGroupReminder(PluginCall call) {
        Context context = getContext();
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        Intent intent = new Intent(context, TaskGroupReminderReceiver.class);
        
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        if (alarmManager != null) {
            alarmManager.cancel(pendingIntent);
        }

        // Cancel daily high-priority reminder
        cancelHighPriorityReminder(context);

        // Cancel daily events reminder
        EventsReminderReceiver.cancelAlarm(context);

        call.resolve();
    }

    private void scheduleHighPriorityReminder(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        Intent intent = new Intent(context, HighPriorityReminderReceiver.class);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            context, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        java.util.Calendar calendar = java.util.Calendar.getInstance();
        calendar.setTimeInMillis(System.currentTimeMillis());
        calendar.set(java.util.Calendar.HOUR_OF_DAY, 20); // 8:00 PM
        calendar.set(java.util.Calendar.MINUTE, 0);
        calendar.set(java.util.Calendar.SECOND, 0);

        if (calendar.getTimeInMillis() <= System.currentTimeMillis()) {
            calendar.add(java.util.Calendar.DAY_OF_YEAR, 1);
        }

        if (alarmManager != null) {
            try {
                if (Build.VERSION.SDK_INT >= 31) { // Android 12 S
                    if (alarmManager.canScheduleExactAlarms()) {
                        alarmManager.setExactAndAllowWhileIdle(
                            AlarmManager.RTC_WAKEUP,
                            calendar.getTimeInMillis(),
                            pendingIntent
                        );
                    } else {
                        alarmManager.setAndAllowWhileIdle(
                            AlarmManager.RTC_WAKEUP,
                            calendar.getTimeInMillis(),
                            pendingIntent
                        );
                    }
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setExactAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        calendar.getTimeInMillis(),
                        pendingIntent
                    );
                } else {
                    alarmManager.setExact(
                        AlarmManager.RTC_WAKEUP,
                        calendar.getTimeInMillis(),
                        pendingIntent
                    );
                }
            } catch (SecurityException se) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarmManager.setAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        calendar.getTimeInMillis(),
                        pendingIntent
                    );
                } else {
                    alarmManager.set(
                        AlarmManager.RTC_WAKEUP,
                        calendar.getTimeInMillis(),
                        pendingIntent
                    );
                }
            }
        }
    }

    private void cancelHighPriorityReminder(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        Intent intent = new Intent(context, HighPriorityReminderReceiver.class);
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
            context, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        if (alarmManager != null) {
            alarmManager.cancel(pendingIntent);
        }
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notificationPermsCallback");
                return;
            }
        }
        
        triggerNotificationRefresh();

        JSObject ret = new JSObject();
        ret.put("granted", true);
        call.resolve(ret);
    }

    @PermissionCallback
    private void notificationPermsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        boolean granted = Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED;
        ret.put("granted", granted);

        if (granted) {
            triggerNotificationRefresh();
        }

        call.resolve(ret);
    }

    private void triggerNotificationRefresh() {
        // ── REGLA EXPLÍCITA: la notificación de HÁBITOS se dispara inmediatamente,
        //    sin ningún delay. No pasa por la lógica de escalonado.
        //    Las demás se escalonan con incrementos de 2 minutos para que lleguen
        //    "poco a poco" en vez de en ráfaga al iniciar/refrescar.
        try {
            Context context = getContext();
            SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
            String tasksJson = prefs.getString("tasks", "[]");
            JSONArray tasks = new JSONArray(tasksJson);

            // t = 0: HÁBITOS — inmediato, sin modificar su lógica de disparo.
            HabitActionReceiver.updateNotification(context, tasks);
            android.util.Log.d("WidgetSyncPlugin", "[stagger] t=0   → HabitActionReceiver (inmediato, sin delay)");

            final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
            final long STAGGER_MS = 2500L; // 2.5 segundos

            // t = +2.5s: Eventos
            handler.postDelayed(() -> {
                try {
                    android.util.Log.d("WidgetSyncPlugin", "[stagger] t=+2.5s → EventsReminderReceiver");
                    EventsReminderReceiver.checkAndShowEventNotifications(getContext());
                } catch (Exception e) {
                    android.util.Log.e("WidgetSyncPlugin", "Error in staggered events notification", e);
                }
            }, STAGGER_MS);

            // t = +4 min: Alta prioridad + programación de alarmas recurrentes
            handler.postDelayed(() -> {
                try {
                    android.util.Log.d("WidgetSyncPlugin", "[stagger] t=+4min → HighPriority + alarmas recurrentes");
                    startTaskGroupReminderInternal(getContext());
                } catch (Exception e) {
                    android.util.Log.e("WidgetSyncPlugin", "Error in staggered high-priority setup", e);
                }
            }, STAGGER_MS * 2);

        } catch (Exception e) {
            android.util.Log.e("WidgetSyncPlugin", "Error in triggerNotificationRefresh", e);
        }
    }

    @PluginMethod
    public void generateVideoThumbnailNative(PluginCall call) {
        String videoPath = call.getString("videoPath");
        if (videoPath == null) {
            call.reject("Missing videoPath");
            return;
        }

        try {
            String resolvedPath = videoPath.replace("file://", "");
            if (resolvedPath.startsWith("http://localhost/_capacitor_file_")) {
                resolvedPath = resolvedPath.replace("http://localhost/_capacitor_file_", "");
            }
            
            android.media.MediaMetadataRetriever retriever = new android.media.MediaMetadataRetriever();
            retriever.setDataSource(resolvedPath);
            
            long durationMs = 0L;
            String durationStr = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (durationStr != null) {
                try {
                    durationMs = Long.parseLong(durationStr);
                } catch (NumberFormatException e) {
                    // Ignore
                }
            }

            long safeTimeUs;
            if (durationMs > 1000) {
                safeTimeUs = 1000000L; // 1 second
            } else {
                safeTimeUs = Math.max(0L, (durationMs * 1000L) / 10); // 10% of duration
            }

            android.graphics.Bitmap bitmap = retriever.getFrameAtTime(safeTimeUs, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            
            // Fallback: if null, explicitly request the first frame (time 0)
            if (bitmap == null) {
                android.util.Log.w("WidgetSyncPlugin", "Frame at " + safeTimeUs + " failed, trying frame 0");
                bitmap = retriever.getFrameAtTime(0);
            }

            if (bitmap == null) {
                android.util.Log.e("WidgetSyncPlugin", "No se pudo extraer NINGÚN frame del video en " + resolvedPath);
            }

            if (bitmap != null) {
                int maxDim = 480;
                int w = bitmap.getWidth();
                int h = bitmap.getHeight();
                if (w > h && w > maxDim) {
                    h = (int) (h * ((float) maxDim / w));
                    w = maxDim;
                } else if (h > maxDim) {
                    w = (int) (w * ((float) maxDim / h));
                    h = maxDim;
                }
                android.graphics.Bitmap scaledBitmap = android.graphics.Bitmap.createScaledBitmap(bitmap, w, h, true);
                
                java.io.ByteArrayOutputStream byteStream = new java.io.ByteArrayOutputStream();
                scaledBitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 70, byteStream);
                byte[] bytes = byteStream.toByteArray();
                String base64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
                
                retriever.release();
                
                JSObject ret = new JSObject();
                ret.put("base64", "data:image/jpeg;base64," + base64);
                call.resolve(ret);
            } else {
                retriever.release();
                call.reject("Could not generate frame from video");
            }
        } catch (Exception e) {
            android.util.Log.e("WidgetSyncPlugin", "Error generating native video thumbnail", e);
            call.reject("Error generating video thumbnail: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String url = call.getString("url");
        String mimeType = call.getString("mimeType", "*/*");
        if (url == null) {
            android.util.Log.e("AttachmentOpen", "url is null");
            call.reject("url is required");
            return;
        }
        
        android.util.Log.d("AttachmentOpen", "Iniciando apertura de " + url + " (mimeType=" + mimeType + ")");
        
        try {
            Context context = getContext();
            String path = url.replace("file://", "");
            java.io.File file = new java.io.File(path);
            if (!file.exists()) {
                android.util.Log.e("AttachmentOpen", "No existe copia local en la ruta: " + path);
                call.reject("File does not exist: " + path);
                return;
            }
            
            android.util.Log.d("AttachmentOpen", "Archivo local confirmado: " + file.getAbsolutePath());
            
            Uri contentUri;
            try {
                contentUri = androidx.core.content.FileProvider.getUriForFile(
                    context, 
                    context.getPackageName() + ".fileprovider", 
                    file
                );
            } catch (Exception e) {
                android.util.Log.e("AttachmentOpen", "FALLÓ generar URI de FileProvider", e);
                call.reject("FileProvider error: " + e.getMessage());
                return;
            }
            
            android.util.Log.d("AttachmentOpen", "URI generada: " + contentUri);
            
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, mimeType);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            
            // Explicitly grant permission to all apps that can handle this intent
            java.util.List<android.content.pm.ResolveInfo> resInfoList = context.getPackageManager().queryIntentActivities(intent, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
            if (resInfoList.isEmpty()) {
                android.util.Log.w("AttachmentOpen", "No hay apps instaladas que manejen el intent ACTION_VIEW para " + mimeType);
            } else {
                android.util.Log.d("AttachmentOpen", "Encontradas " + resInfoList.size() + " apps compatibles.");
            }
            
            for (android.content.pm.ResolveInfo resolveInfo : resInfoList) {
                String packageName = resolveInfo.activityInfo.packageName;
                context.grantUriPermission(packageName, contentUri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            }
            
            try {
                Intent chooser = Intent.createChooser(intent, "Abrir con...");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);
                android.util.Log.d("AttachmentOpen", "Intent de apertura (chooser) lanzado correctamente");
                call.resolve();
            } catch (Exception e) {
                android.util.Log.e("AttachmentOpen", "FALLÓ lanzar el intent de apertura", e);
                call.reject("Failed to launch intent: " + e.getMessage());
            }
        } catch (Exception e) {
            android.util.Log.e("AttachmentOpen", "Excepción general en openFile", e);
            call.reject("Failed to open file: " + e.getMessage());
        }
    }
}
