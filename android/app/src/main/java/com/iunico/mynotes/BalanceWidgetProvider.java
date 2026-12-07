package com.iunico.mynotes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Balance Widget — displays the balance donut chart, amount, 0.00 $ pill input,
 * AGREGAR / GASTÉ buttons, and top title rendered in Dancing Script font.
 */
public class BalanceWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_INCOME  = "com.iunico.mynotes.BALANCE_ACTION_INCOME";
    public static final String ACTION_EXPENSE = "com.iunico.mynotes.BALANCE_ACTION_EXPENSE";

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
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_balance);

            // ── Read language & currency preferences ──────────────────────────
            SharedPreferences prefs = context.getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
            String lang = prefs.getString("language", "es");
            String currency = prefs.getString("currency", "zh".equals(lang) ? "¥" : "$");

            // ── Compute current balance and real goal from stored preferences ─
            double balance = computeBalance(prefs);
            double balanceGoal = getBalanceGoal(prefs);
            boolean isNegative = balance < 0;

            String formattedBalance = formatBalance(balance, currency);
            views.setTextViewText(R.id.widget_balance_amount, formattedBalance);
            views.setTextColor(R.id.widget_balance_amount, isNegative ? Color.parseColor("#DC2626") : Color.parseColor("#111827"));
            views.setTextViewText(R.id.widget_balance_input_pill, "0.00 " + currency);

            // ── Render Donut Chart Bitmap using real balanceGoal ─────────────
            Bitmap chartBitmap = createDonutChartBitmap(balance, balanceGoal);
            if (chartBitmap != null) {
                views.setImageViewBitmap(R.id.widget_balance_chart, chartBitmap);
            }

            // ── Render Title in Dancing Script / system font ──────────────────
            String titleText = "es".equals(lang) ? "Balance" : "zh".equals(lang) ? "收支平衡" : "Balance";
            Bitmap titleBitmap = renderTitleToBitmap(context, titleText);
            if (titleBitmap != null) {
                views.setImageViewBitmap(R.id.widget_balance_title_image, titleBitmap);
            }

            // ── Localised button labels ──────────────────────────────────────
            String btnIncome  = "es".equals(lang) ? "AGREGAR" : "zh".equals(lang) ? "增加" : "ADD";
            String btnExpense = "es".equals(lang) ? "GASTÉ"   : "zh".equals(lang) ? "花费" : "SPENT";

            views.setTextViewText(R.id.widget_balance_btn_income,  btnIncome);
            views.setTextViewText(R.id.widget_balance_btn_expense, btnExpense);

            // ── AGREGAR PendingIntent ────────────────────────────────────────
            Intent incomeIntent = new Intent(context, BalanceActionReceiver.class);
            incomeIntent.setAction(ACTION_INCOME);
            incomeIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
            PendingIntent incomePi = PendingIntent.getBroadcast(
                context,
                appWidgetId * 10,
                incomeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_balance_btn_income, incomePi);

            // ── GASTÉ PendingIntent ──────────────────────────────────────────
            Intent expenseIntent = new Intent(context, BalanceActionReceiver.class);
            expenseIntent.setAction(ACTION_EXPENSE);
            expenseIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
            PendingIntent expensePi = PendingIntent.getBroadcast(
                context,
                appWidgetId * 10 + 1,
                expenseIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_balance_btn_expense, expensePi);

            // ── Tap anywhere on the widget → open "Registrar Movimiento" ─────
            views.setOnClickPendingIntent(R.id.widget_balance_root, incomePi);
            views.setOnClickPendingIntent(R.id.widget_balance_input_pill, incomePi);
            views.setOnClickPendingIntent(R.id.widget_balance_amount, incomePi);
            views.setOnClickPendingIntent(R.id.widget_balance_title_image, incomePi);
            views.setOnClickPendingIntent(R.id.widget_balance_chart, incomePi);

            appWidgetManager.updateAppWidget(appWidgetId, views);
        } catch (Exception e) {
            android.util.Log.e("BalanceWidget", "Error updating app widget", e);
        }
    }

    /**
     * Renders title text using Dancing Script font to a Bitmap.
     */
    private static Bitmap renderTitleToBitmap(Context context, String text) {
        try {
            int width = 320;
            int height = 72;
            Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);

            Typeface tf = null;
            try {
                tf = Typeface.createFromAsset(context.getAssets(), "fonts/dancing_script.ttf");
            } catch (Exception ignored) {}
            if (tf == null) {
                tf = Typeface.create(Typeface.SERIF, Typeface.BOLD);
            }

            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(Color.parseColor("#111827"));
            paint.setTypeface(tf);
            paint.setTextSize(44f);
            paint.setTextAlign(Paint.Align.CENTER);

            float x = width / 2f;
            float y = (height / 2f) - ((paint.descent() + paint.ascent()) / 2f);

            canvas.drawText(text, x, y, paint);
            return bitmap;
        } catch (Exception e) {
            android.util.Log.e("BalanceWidget", "Error rendering title bitmap", e);
            return null;
        }
    }

    private static double getBalanceGoal(SharedPreferences prefs) {
        try {
            String raw = prefs.getString("balance_goal", null);
            if (raw != null && !raw.isEmpty()) {
                double val = Double.parseDouble(raw);
                if (val > 0) return val;
            }
        } catch (Exception ignored) {}
        return 100.0;
    }

    /**
     * Draws a donut chart bitmap with thin exterior grey track and
     * top-starting progress arc (black for positive, intense red counter-clockwise for negative).
     */
    private static Bitmap createDonutChartBitmap(double balance, double goal) {
        try {
            int width = 220;
            int height = 220;
            Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);

            float cx = width / 2f;
            float cy = height / 2f;

            // Thin outer grey track
            float radiusGrey = 92f;
            Paint greyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            greyPaint.setStyle(Paint.Style.STROKE);
            greyPaint.setStrokeWidth(5f);
            greyPaint.setColor(Color.parseColor("#E5E7EB"));
            canvas.drawCircle(cx, cy, radiusGrey, greyPaint);

            // Progress arc
            if (balance != 0) {
                float radiusArc = 80f;
                float strokeArc = 20f;

                Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                arcPaint.setStyle(Paint.Style.STROKE);
                arcPaint.setStrokeWidth(strokeArc);
                arcPaint.setStrokeCap(Paint.Cap.ROUND);

                boolean isNegative = balance < 0;
                if (isNegative) {
                    arcPaint.setColor(Color.parseColor("#DC2626")); // intense red
                } else {
                    arcPaint.setColor(Color.parseColor("#18181B")); // zinc-900 / black
                }

                double absVal = Math.abs(balance);
                double safeGoal = goal > 0 ? goal : 100.0;
                double ratio = Math.min(absVal / safeGoal, 1.0);
                float pct = (float) Math.max(ratio * 360.0, 10.0);

                RectF oval = new RectF(cx - radiusArc, cy - radiusArc, cx + radiusArc, cy + radiusArc);
                float startAngle = -90f; // 12 o'clock top
                float actualSweep = isNegative ? -pct : pct;

                canvas.drawArc(oval, startAngle, actualSweep, false, arcPaint);
            }

            return bitmap;
        } catch (Exception e) {
            android.util.Log.e("BalanceWidget", "Error creating donut bitmap", e);
            return null;
        }
    }

    /**
     * Sums all transactions stored under "balance_transactions" to get
     * the current running balance.
     */
    static double computeBalance(SharedPreferences prefs) {
        String json = prefs.getString("balance_transactions", "[]");
        double total = 0.0;
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject tx = arr.getJSONObject(i);
                double amount = tx.optDouble("amount", 0);
                String type   = tx.optString("type", "income");
                if ("income".equals(type)) {
                    total += amount;
                } else {
                    total -= amount;
                }
            }
        } catch (Exception e) {
            android.util.Log.e("BalanceWidget", "Error computing balance", e);
        }
        return total;
    }

    private static String formatBalance(double balance, String currency) {
        if (balance == (long) balance) {
            return currency + String.format(Locale.US, "%d", (long) balance);
        } else {
            return currency + String.format(Locale.US, "%.2f", balance);
        }
    }
}
