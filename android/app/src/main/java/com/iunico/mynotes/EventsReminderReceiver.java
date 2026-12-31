package com.iunico.mynotes;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.text.Html;
import android.text.SpannableString;
import android.text.style.ForegroundColorSpan;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

public class EventsReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL_ID = "events_reminder_channel_v2";
    public static final String ACTION_SHOW_EVENT_REMINDERS = "com.iunico.mynotes.ACTION_SHOW_EVENT_REMINDERS";
    public static final String ACTION_SHOW_SINGLE_EVENT    = "com.iunico.mynotes.ACTION_SHOW_SINGLE_EVENT";
    public static final String ACTION_COMPLETE_EVENT       = "com.iunico.mynotes.ACTION_COMPLETE_EVENT";
    public static final String ACTION_DISMISS_EVENT        = "com.iunico.mynotes.ACTION_DISMISS_EVENT";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null || ACTION_SHOW_EVENT_REMINDERS.equals(action) || Intent.ACTION_BOOT_COMPLETED.equals(action) || "android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            // Full scan: show due notifications for today/tomorrow and schedule all upcoming alarms
            checkAndShowEventNotifications(context);
        } else if (ACTION_SHOW_SINGLE_EVENT.equals(action)) {
            // Per-event alarm: show the notification for one specific event
            String appointmentId = intent.getStringExtra("appointment_id");
            String title         = intent.getStringExtra("appointment_title");
            String date          = intent.getStringExtra("appointment_date");
            String color         = intent.getStringExtra("appointment_color");
            int notificationId   = intent.getIntExtra("notification_id", -1);
            if (appointmentId != null && notificationId != -1) {
                SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
                String notificationsEnabled = prefs.getString("notificationsEnabled", "true");
                if (!"true".equals(notificationsEnabled)) return;
                if (!isEventStillPending(context, appointmentId)) return;

                String todayStr = getTodayString();
                String tomorrowStr = getTomorrowString();
                JSONObject aptObj = findAppointmentById(context, appointmentId);
                String effectiveDate = resolveEffectiveDate(aptObj, date, todayStr, tomorrowStr);
                boolean isToday = todayStr.equals(effectiveDate);
                boolean isTomorrow = tomorrowStr.equals(effectiveDate);
                if (!isToday && !isTomorrow) {
                    // Fallback to full scan if date shifted
                    checkAndShowEventNotifications(context);
                    return;
                }

                // Dedup: only one notification per event per state (today vs tomorrow) per day
                SharedPreferences notifPrefs = context.getSharedPreferences("EventNotificationsSent", Context.MODE_PRIVATE);
                String sentValue = todayStr + "_" + (isTomorrow ? "tomorrow" : "today");
                String alreadySent = notifPrefs.getString(appointmentId, "");
                if (sentValue.equals(alreadySent)) return;

                if (isTomorrow) {
                    showTomorrowNotification(context, aptObj, title != null ? title : "Evento", color != null ? color : "#7f0df2", notificationId);
                } else {
                    showTodayNotification(context, appointmentId, aptObj, title != null ? title : "Evento", color != null ? color : "#7f0df2", notificationId);
                }
                notifPrefs.edit().putString(appointmentId, sentValue).apply();
            }
        } else if (ACTION_COMPLETE_EVENT.equals(action)) {
            String appointmentId = intent.getStringExtra("appointment_id");
            int notificationId   = intent.getIntExtra("notification_id", -1);
            completeEvent(context, appointmentId, notificationId);
        } else if (ACTION_DISMISS_EVENT.equals(action)) {
            int notificationId = intent.getIntExtra("notification_id", -1);
            if (notificationId != -1) {
                NotificationManagerCompat.from(context).cancel(notificationId);
            }
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Full scan — cancel stale, show today/tomorrow pending events, and schedule alarms
    // ─────────────────────────────────────────────────────────────────────────

    public static void checkAndShowEventNotifications(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String notificationsEnabled = prefs.getString("notificationsEnabled", "true");
        if (!"true".equals(notificationsEnabled)) {
            return;
        }

        String appointmentsJson = prefs.getString("appointments", "[]");
        String todayStr = getTodayString();
        String tomorrowStr = getTomorrowString();

        try {
            JSONArray arr = new JSONArray(appointmentsJson);

            // 1. Cancel notifications for events that are no longer pending or no longer exist
            SharedPreferences notificationPrefs = context.getSharedPreferences("EventNotificationsSent", Context.MODE_PRIVATE);
            String sentJsonStr = notificationPrefs.getString("sent", "{}");
            JSONObject sentJson = new JSONObject(sentJsonStr);

            java.util.Set<String> pendingIds = new java.util.HashSet<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject apt = arr.getJSONObject(i);
                String id = apt.optString("id", "");
                String status = apt.optString("status", "pending");
                if ("pending".equals(status)) {
                    pendingIds.add(id);
                }
            }

            java.util.Iterator<String> keys = sentJson.keys();
            List<String> keysToRemove = new ArrayList<>();
            while (keys.hasNext()) {
                String keyId = keys.next();
                if (!pendingIds.contains(keyId)) {
                    int notificationId = keyId.hashCode();
                    NotificationManagerCompat.from(context).cancel(notificationId);
                    keysToRemove.add(keyId);
                }
            }
            SharedPreferences.Editor notifEditor = notificationPrefs.edit();
            for (String keyId : keysToRemove) {
                sentJson.remove(keyId);
                notifEditor.remove(keyId);
            }

            // 2. Show notifications for any pending events for TODAY or TOMORROW not yet shown today
            for (int i = 0; i < arr.length(); i++) {
                JSONObject apt = arr.getJSONObject(i);
                String id = apt.optString("id", "");
                String title = apt.optString("title", "Evento");
                String date = apt.optString("date", "");
                String status = apt.optString("status", "pending");
                String color = apt.optString("color", "#7f0df2");

                if (id.isEmpty() || date.isEmpty()) continue;
                if (!"pending".equals(status)) continue;

                String effectiveDate = resolveEffectiveDate(apt, date, todayStr, tomorrowStr);
                boolean isToday = todayStr.equals(effectiveDate);
                boolean isTomorrow = tomorrowStr.equals(effectiveDate);
                if (!isToday && !isTomorrow) continue;

                String sentValue = todayStr + "_" + (isTomorrow ? "tomorrow" : "today");
                String alreadySent = notificationPrefs.getString(id, sentJson.optString(id, ""));
                if (sentValue.equals(alreadySent)) continue;

                int notificationId = id.hashCode();
                if (isTomorrow) {
                    showTomorrowNotification(context, apt, title, color, notificationId);
                } else {
                    showTodayNotification(context, id, apt, title, color, notificationId);
                }

                notifEditor.putString(id, sentValue);
                sentJson.put(id, sentValue);
            }

            notifEditor.putString("sent", sentJson.toString()).apply();

            // 3. Schedule upcoming alarms for future slots / days
            scheduleAllEventAlarms(context);

        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Schedule individual per-event alarms and daily morning scan
    // ─────────────────────────────────────────────────────────────────────────

    public static void scheduleAllEventAlarms(Context context) {
        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String notificationsEnabled = prefs.getString("notificationsEnabled", "true");
        if (!"true".equals(notificationsEnabled)) return;

        String appointmentsJson = prefs.getString("appointments", "[]");
        android.app.AlarmManager alarmManager =
                (android.app.AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        sdf.setTimeZone(TimeZone.getDefault());
        String todayStr = getTodayString();

        // Schedule daily morning scan at 08:30 AM tomorrow so today/tomorrow events always fire
        Calendar morningCal = Calendar.getInstance();
        morningCal.set(Calendar.HOUR_OF_DAY, 8);
        morningCal.set(Calendar.MINUTE, 30);
        morningCal.set(Calendar.SECOND, 0);
        morningCal.set(Calendar.MILLISECOND, 0);
        if (morningCal.getTimeInMillis() <= System.currentTimeMillis()) {
            morningCal.add(Calendar.DAY_OF_YEAR, 1);
        }
        Intent scanIntent = new Intent(context, EventsReminderReceiver.class);
        scanIntent.setAction(ACTION_SHOW_EVENT_REMINDERS);
        int scanFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            scanFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent scanPendingIntent = PendingIntent.getBroadcast(context, 2026, scanIntent, scanFlags);
        scheduleExactAlarm(alarmManager, morningCal.getTimeInMillis(), scanPendingIntent);

        try {
            JSONArray arr = new JSONArray(appointmentsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject apt = arr.getJSONObject(i);
                String id     = apt.optString("id", "");
                String title  = apt.optString("title", "Evento");
                String date   = apt.optString("date", "");
                String status = apt.optString("status", "pending");
                String color  = apt.optString("color", "#7f0df2");

                String recurrence = apt.optString("recurrence", "none");
                String presetType = apt.optString("presetType", "general");
                if (id.isEmpty() || date.isEmpty()) continue;
                if (!"pending".equals(status)) continue;

                String targetDateStr = date;
                if ("yearly".equals(recurrence) && date.length() >= 10) {
                    String mmDd = date.substring(5);
                    String thisYearDate = todayStr.substring(0, 4) + "-" + mmDd;
                    if (thisYearDate.compareTo(todayStr) >= 0) {
                        targetDateStr = thisYearDate;
                    } else {
                        int nextY = Integer.parseInt(todayStr.substring(0, 4)) + 1;
                        targetDateStr = nextY + "-" + mmDd;
                    }
                }
                if (targetDateStr.compareTo(todayStr) < 0) continue; // Past event

                Date parsedDate = sdf.parse(targetDateStr);
                if (parsedDate == null) continue;

                int slotHour = NotificationSlots.assignSlotHour(id);
                int slotMinute = NotificationSlots.assignSlotMinute(id);

                // If the event specifies a time (e.g., "14:30"), trigger at that exact hour & minute
                String timeStr = apt.optString("time", "");
                int eventHour = slotHour;
                int eventMinute = slotMinute;
                if (timeStr != null && timeStr.contains(":")) {
                    try {
                        String[] parts = timeStr.trim().split(":");
                        int parsedH = Integer.parseInt(parts[0].replaceAll("[^0-9]", ""));
                        int parsedM = Integer.parseInt(parts[1].replaceAll("[^0-9]", ""));
                        if (parsedH >= 0 && parsedH <= 23 && parsedM >= 0 && parsedM <= 59) {
                            eventHour = parsedH;
                            eventMinute = parsedM;
                        }
                    } catch (Exception ignored) {}
                }

                // Alarm 1: Day of event (Medical preset fires at 12:00 AM midnight regardless of time setting)
                Calendar dayOfCal = Calendar.getInstance();
                dayOfCal.setTime(parsedDate);
                if ("medical".equals(presetType)) {
                    dayOfCal.set(Calendar.HOUR_OF_DAY, 0);
                    dayOfCal.set(Calendar.MINUTE, 0);
                } else {
                    dayOfCal.set(Calendar.HOUR_OF_DAY, eventHour);
                    dayOfCal.set(Calendar.MINUTE, eventMinute);
                }
                dayOfCal.set(Calendar.SECOND, 0);
                dayOfCal.set(Calendar.MILLISECOND, 0);

                if (dayOfCal.getTimeInMillis() > System.currentTimeMillis()) {
                    int notificationId = id.hashCode();
                    Intent alarmIntent = new Intent(context, EventsReminderReceiver.class);
                    alarmIntent.setAction(ACTION_SHOW_SINGLE_EVENT);
                    alarmIntent.putExtra("appointment_id",    id);
                    alarmIntent.putExtra("appointment_title", title);
                    alarmIntent.putExtra("appointment_date",  targetDateStr);
                    alarmIntent.putExtra("appointment_color", color);
                    alarmIntent.putExtra("is_tomorrow",       false);
                    alarmIntent.putExtra("notification_id",   notificationId);

                    PendingIntent pendingIntent = PendingIntent.getBroadcast(
                            context, notificationId, alarmIntent, scanFlags);
                    scheduleExactAlarm(alarmManager, dayOfCal.getTimeInMillis(), pendingIntent);
                }

                // Alarm 2: Day before event at eventHour/slotHour ("Mañana tienes...")
                Calendar dayBeforeCal = Calendar.getInstance();
                dayBeforeCal.setTime(parsedDate);
                dayBeforeCal.add(Calendar.DAY_OF_YEAR, -1);
                dayBeforeCal.set(Calendar.HOUR_OF_DAY, eventHour);
                dayBeforeCal.set(Calendar.MINUTE, eventMinute);
                dayBeforeCal.set(Calendar.SECOND, 0);
                dayBeforeCal.set(Calendar.MILLISECOND, 0);
                if (dayBeforeCal.getTimeInMillis() > System.currentTimeMillis()) {
                    int notificationId = id.hashCode();
                    int reqCode = notificationId ^ 0x5A5A5A5A;
                    Intent alarmIntent = new Intent(context, EventsReminderReceiver.class);
                    alarmIntent.setAction(ACTION_SHOW_SINGLE_EVENT);
                    alarmIntent.putExtra("appointment_id",    id);
                    alarmIntent.putExtra("appointment_title", title);
                    alarmIntent.putExtra("appointment_date",  targetDateStr);
                    alarmIntent.putExtra("appointment_color", color);
                    alarmIntent.putExtra("is_tomorrow",       true);
                    alarmIntent.putExtra("notification_id",   notificationId);

                    PendingIntent pendingIntent = PendingIntent.getBroadcast(
                            context, reqCode, alarmIntent, scanFlags);
                    scheduleExactAlarm(alarmManager, dayBeforeCal.getTimeInMillis(), pendingIntent);
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Keep rescheduleAlarm for backward-compat (boot receiver, legacy callers)
    // Now it just delegates to scheduleAllEventAlarms.
    // ─────────────────────────────────────────────────────────────────────────

    public static void rescheduleAlarm(Context context) {
        scheduleAllEventAlarms(context);
    }

    public static void cancelAlarm(Context context) {
        // Cancel the legacy single-scan alarm (requestCode 2026) if still present
        android.app.AlarmManager alarmManager =
                (android.app.AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        Intent intent = new Intent(context, EventsReminderReceiver.class);
        intent.setAction(ACTION_SHOW_EVENT_REMINDERS);

        int alarmFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getBroadcast(
                context, 2026, intent, alarmFlags);
        if (alarmManager != null) {
            alarmManager.cancel(pendingIntent);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Notification builders
    // ─────────────────────────────────────────────────────────────────────────

    private static JSONObject findAppointmentById(Context context, String appointmentId) {
        if (appointmentId == null) return null;
        try {
            SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString("appointments", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject apt = arr.getJSONObject(i);
                if (appointmentId.equals(apt.optString("id", ""))) return apt;
            }
        } catch (Exception ignored) {}
        return null;
    }

    private static String resolveEffectiveDate(JSONObject apt, String fallbackDate, String todayStr, String tomorrowStr) {
        String d = fallbackDate != null ? fallbackDate : (apt != null ? apt.optString("date", "") : "");
        if (apt != null && "yearly".equals(apt.optString("recurrence", "none")) && d.length() >= 10) {
            String mmDd = d.substring(5);
            if (todayStr.substring(5).equals(mmDd)) return todayStr;
            if (tomorrowStr.substring(5).equals(mmDd)) return tomorrowStr;
        }
        return d;
    }

    private static String formatTime12h(String timeStr) {
        if (timeStr == null || !timeStr.contains(":")) return "12:00 PM";
        try {
            String[] parts = timeStr.trim().split(":");
            int h = Integer.parseInt(parts[0].replaceAll("[^0-9]", ""));
            int m = Integer.parseInt(parts[1].replaceAll("[^0-9]", ""));
            String period = h >= 12 ? "PM" : "AM";
            int h12 = (h % 12 == 0) ? 12 : (h % 12);
            return String.format(Locale.US, "%d:%02d %s", h12, m, period);
        } catch (Exception e) {
            return timeStr;
        }
    }

    private static String buildPresetHtml(JSONObject apt, String title, String color, boolean isTomorrow, String lang) {
        String preset = apt != null ? apt.optString("presetType", "general") : "general";
        String time12 = formatTime12h(apt != null ? apt.optString("time", "12:00") : "12:00");
        String boldTitle = "<font color=\"" + color + "\"><b>" + title + "</b></font>";

        if ("birthday".equals(preset)) {
            String name = apt != null ? apt.optString("personName", "").trim() : "";
            if (name.isEmpty()) {
                name = title.replaceFirst("(?i)^Cumpleaños de\\s+", "").replaceFirst("(?i)'s Birthday$", "").trim();
                if (name.isEmpty()) name = title;
            }
            String boldName = "<font color=\"" + color + "\"><b>" + name + "</b></font>";
            if (isTomorrow) {
                if ("en".equals(lang)) return "Tomorrow is " + boldName + "'s birthday";
                if ("zh".equals(lang)) return "明天是 " + boldName + " 的生日";
                return "Mañana es el cumpleaños de " + boldName;
            } else {
                if ("en".equals(lang)) return "Today is " + boldName + "'s birthday. Have you wished them happy birthday yet?";
                if ("zh".equals(lang)) return "今天是 " + boldName + " 的生日，你送上祝福了吗？";
                return "Hoy es el Cumpleaños de " + boldName + " ¿Ya lo felicitaste?";
            }
        }

        if ("medical".equals(preset)) {
            if (isTomorrow) {
                if ("en".equals(lang)) return "Tomorrow you have " + boldTitle + " at " + time12;
                if ("zh".equals(lang)) return "明天 " + time12 + " 您有 " + boldTitle;
                return "Mañana tienes " + boldTitle + " a las " + time12;
            } else {
                if ("en".equals(lang)) return "Remember that today you have a pending medical appointment (" + boldTitle + " · " + time12 + ")";
                if ("zh".equals(lang)) return "提醒：您今天有一项待办医疗预约（" + boldTitle + " · " + time12 + "）";
                return "Recuerde que hoy usted tiene una cita médica pendiente (" + boldTitle + " · " + time12 + ")";
            }
        }

        if ("academic".equals(preset)) {
            String kind = apt != null ? apt.optString("academicKind", "Prueba").trim() : "Prueba";
            String topic = apt != null ? apt.optString("academicTopic", title).trim() : title;
            String subject = apt != null ? apt.optString("academicSubject", "").trim() : "";
            String boldTopic = "<font color=\"" + color + "\"><b>" + topic + "</b></font>";
            if (isTomorrow) {
                if ("en".equals(lang)) {
                    return "Tomorrow you have " + kind + " " + boldTopic + (!subject.isEmpty() ? " for <b>" + subject + "</b>" : "") + " at " + time12 + ", make sure to be prepared.";
                }
                if ("zh".equals(lang)) {
                    return "明天 " + time12 + " 有" + (!subject.isEmpty() ? "<b>" + subject + "</b>科目的" : "") + kind + "“" + boldTopic + "”，请做好准备。";
                }
                return "Mañana tienes " + kind.toLowerCase(Locale.ROOT) + " " + boldTopic + (!subject.isEmpty() ? " sobre la materia de <b>" + subject + "</b>" : "") + " a las " + time12 + ", procura estar preparado.";
            } else {
                if ("en".equals(lang)) return "Today you have " + kind + " " + boldTopic + ", give it your best!";
                if ("zh".equals(lang)) return "今天有" + kind + "“" + boldTopic + "”，全力以赴吧！";
                return "Hoy tienes " + kind.toLowerCase(Locale.ROOT) + " " + boldTopic + ", ¡da lo mejor de ti!";
            }
        }

        if ("payment".equals(preset)) {
            if (isTomorrow) {
                if ("en".equals(lang)) return "Tomorrow payment for " + boldTitle + " is due, keep it in mind.";
                if ("zh".equals(lang)) return "明天 " + boldTitle + " 付款到期，请留意。";
                return "Mañana vence el pago de " + boldTitle + ", tenlo presente.";
            } else {
                if ("en".equals(lang)) return "Today payment for " + boldTitle + " is due. Have you completed it?";
                if ("zh".equals(lang)) return "今天需要支付 " + boldTitle + "，您完成了吗？";
                return "Hoy toca realizar el pago de " + boldTitle + " ¿ya lo realizaste?";
            }
        }

        if ("meeting".equals(preset)) {
            if (isTomorrow) {
                if ("en".equals(lang)) return "Tomorrow you have " + boldTitle + " at " + time12 + ".";
                if ("zh".equals(lang)) return "明天 " + time12 + " 有 " + boldTitle + "。";
                return "Mañana tienes " + boldTitle + " a las " + time12 + ".";
            } else {
                if ("en".equals(lang)) return "Today you have " + boldTitle + " at " + time12 + ", get ready on time!";
                if ("zh".equals(lang)) return "今天 " + time12 + " 有 " + boldTitle + "，请提前做好准备！";
                return "Hoy tienes " + boldTitle + " a las " + time12 + ", ¡prepárate con tiempo!";
            }
        }

        if (isTomorrow) {
            if ("en".equals(lang)) return "Tomorrow you have " + boldTitle + ", don't forget";
            if ("zh".equals(lang)) return "明天有 " + boldTitle + "，别忘了";
            return "Mañana tienes " + boldTitle + " no te olvides";
        } else {
            if ("en".equals(lang)) return "Today you have " + boldTitle + ". Have you completed it?";
            if ("zh".equals(lang)) return "今天有 " + boldTitle + "，您完成了吗？";
            return "Hoy tienes " + boldTitle + " ¿ya lo has completado?";
        }
    }

    private static void showTodayNotification(Context context, String appointmentId, JSONObject apt, String title, String color, int notificationId) {
        createNotificationChannel(context);

        SharedPreferences langPrefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String lang = langPrefs.getString("language", "es");
        String textHtml = buildPresetHtml(apt, title, color, false, lang);
        CharSequence contentText;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            contentText = Html.fromHtml(textHtml, Html.FROM_HTML_MODE_LEGACY);
        } else {
            contentText = Html.fromHtml(textHtml);
        }

        Intent completeIntent = new Intent(context, EventsReminderReceiver.class);
        completeIntent.setAction(ACTION_COMPLETE_EVENT);
        completeIntent.putExtra("appointment_id", appointmentId);
        completeIntent.putExtra("notification_id", notificationId);

        int completeFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            completeFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent completePendingIntent = PendingIntent.getBroadcast(
                context, notificationId * 2, completeIntent, completeFlags);

        String completeLabel = "es".equals(lang) ? "Completado" : "zh".equals(lang) ? "已完成" : "Completed";
        String dismissLabel = "es".equals(lang) ? "Aún no" : "zh".equals(lang) ? "稍后" : "Not yet";
        String eventNotifTitle = "es".equals(lang) ? "Recordatorio de Evento" : "zh".equals(lang) ? "事件提醒" : "Event Reminder";

        SpannableString completeButtonText = new SpannableString(completeLabel);
        completeButtonText.setSpan(new ForegroundColorSpan(Color.parseColor("#7f0df2")), 0, completeButtonText.length(), 0);

        Intent dismissIntent = new Intent(context, EventsReminderReceiver.class);
        dismissIntent.setAction(ACTION_DISMISS_EVENT);
        dismissIntent.putExtra("notification_id", notificationId);

        int dismissFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            dismissFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent dismissPendingIntent = PendingIntent.getBroadcast(
                context, notificationId * 2 + 1, dismissIntent, dismissFlags);

        Uri soundUri = Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.calendar_chime);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification_small)
                .setContentTitle(eventNotifTitle)
                .setContentText(contentText)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(contentText))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSound(soundUri)
                .setColor(Color.parseColor("#7f0df2"))
                .addAction(R.drawable.ic_check_box_outline, completeButtonText, completePendingIntent)
                .addAction(0, dismissLabel, dismissPendingIntent)
                .setAutoCancel(true);

        Intent openAppIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (openAppIntent != null) {
            int openFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                openFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent contentIntent = PendingIntent.getActivity(
                    context, notificationId, openAppIntent, openFlags);
            builder.setContentIntent(contentIntent);
        }

        NotificationManagerCompat.from(context).notify(notificationId, builder.build());
    }

    private static void showTomorrowNotification(Context context, JSONObject apt, String title, String color, int notificationId) {
        createNotificationChannel(context);

        SharedPreferences langPrefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String lang = langPrefs.getString("language", "es");
        String eventNotifTitle = "es".equals(lang) ? "Recordatorio de Evento" : "zh".equals(lang) ? "事件提醒" : "Event Reminder";
        String textHtml = buildPresetHtml(apt, title, color, true, lang);
        CharSequence contentText;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            contentText = Html.fromHtml(textHtml, Html.FROM_HTML_MODE_LEGACY);
        } else {
            contentText = Html.fromHtml(textHtml);
        }

        Uri soundUri2 = Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.calendar_chime);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification_small)
                .setContentTitle(eventNotifTitle)
                .setContentText(contentText)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(contentText))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSound(soundUri2)
                .setColor(Color.parseColor("#7f0df2"))
                .setAutoCancel(true);

        Intent openAppIntent2 = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (openAppIntent2 != null) {
            int openFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                openFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent contentIntent = PendingIntent.getActivity(
                    context, notificationId, openAppIntent2, openFlags);
            builder.setContentIntent(contentIntent);
        }

        NotificationManagerCompat.from(context).notify(notificationId, builder.build());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Complete event action
    // ─────────────────────────────────────────────────────────────────────────

    private void completeEvent(Context context, String appointmentId, int notificationId) {
        if (appointmentId == null) return;

        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String appointmentsJson = prefs.getString("appointments", "[]");

        try {
            JSONArray arr = new JSONArray(appointmentsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject apt = arr.getJSONObject(i);
                if (appointmentId.equals(apt.optString("id"))) {
                    apt.put("status", "completed");
                    break;
                }
            }

            prefs.edit()
                    .putString("appointments", arr.toString())
                    .commit();

            WidgetSyncPlugin.notifyAppointmentsChanged();

            android.appwidget.AppWidgetManager appWidgetManager = android.appwidget.AppWidgetManager.getInstance(context);
            android.content.ComponentName calendarWidget = new android.content.ComponentName(context, CalendarWidgetProvider.class);
            int[] calendarIds = appWidgetManager.getAppWidgetIds(calendarWidget);
            appWidgetManager.notifyAppWidgetViewDataChanged(calendarIds, R.id.widget_calendar_events_list);

            Intent intent = new Intent(context, CalendarWidgetProvider.class);
            intent.setAction(android.appwidget.AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            intent.putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_IDS, calendarIds);
            context.sendBroadcast(intent);

        } catch (Exception e) {
            e.printStackTrace();
        }

        if (notificationId != -1) {
            NotificationManagerCompat.from(context).cancel(notificationId);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Helpers
    // ─────────────────────────────────────────────────────────────────────────

    /** Returns true if the event with the given ID is still pending in WidgetData. */
    private static boolean isEventStillPending(Context context, String appointmentId) {
        SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        String json = prefs.getString("appointments", "[]");
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject apt = arr.getJSONObject(i);
                if (appointmentId.equals(apt.optString("id"))) {
                    return "pending".equals(apt.optString("status", "pending"));
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        return false;
    }

    private static String getTodayString() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        sdf.setTimeZone(TimeZone.getDefault());
        return sdf.format(new Date());
    }

    private static String getTomorrowString() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        sdf.setTimeZone(TimeZone.getDefault());
        Calendar cal = Calendar.getInstance();
        cal.add(Calendar.DAY_OF_YEAR, 1);
        return sdf.format(cal.getTime());
    }

    /**
     * Schedules an exact alarm compatible with all Android API levels (including 12+
     * which requires SCHEDULE_EXACT_ALARM or USE_EXACT_ALARM permission).
     */
    private static void scheduleExactAlarm(android.app.AlarmManager alarmManager,
                                            long triggerMillis,
                                            PendingIntent pendingIntent) {
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setExactAndAllowWhileIdle(
                            android.app.AlarmManager.RTC_WAKEUP, triggerMillis, pendingIntent);
                } else {
                    alarmManager.setAndAllowWhileIdle(
                            android.app.AlarmManager.RTC_WAKEUP, triggerMillis, pendingIntent);
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setExactAndAllowWhileIdle(
                        android.app.AlarmManager.RTC_WAKEUP, triggerMillis, pendingIntent);
            } else {
                alarmManager.setExact(
                        android.app.AlarmManager.RTC_WAKEUP, triggerMillis, pendingIntent);
            }
        } catch (SecurityException se) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setAndAllowWhileIdle(
                        android.app.AlarmManager.RTC_WAKEUP, triggerMillis, pendingIntent);
            } else {
                alarmManager.set(
                        android.app.AlarmManager.RTC_WAKEUP, triggerMillis, pendingIntent);
            }
        }
    }

    private static void createNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            CharSequence name = "Recordatorios de Eventos";
            String description = "Notificaciones para eventos de hoy y mañana";
            int importance = NotificationManager.IMPORTANCE_HIGH;
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, name, importance);
            channel.setDescription(description);
            Uri soundUri = Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.calendar_chime);
            AudioAttributes audioAttrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            channel.setSound(soundUri, audioAttrs);
            channel.enableVibration(true);
            NotificationManager notificationManager = context.getSystemService(NotificationManager.class);
            notificationManager.createNotificationChannel(channel);
        }
    }
}
