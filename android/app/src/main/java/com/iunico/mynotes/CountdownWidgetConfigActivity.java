package com.iunico.mynotes;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.Locale;
import java.util.Random;
import java.util.concurrent.TimeUnit;

public class CountdownWidgetConfigActivity extends Activity {

    private static final int REQUEST_PICK_IMAGE = 1042;

    private int mAppWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private String selectedColor = "pink";
    private boolean userManuallyPickedColor = false;
    private boolean hasCustomImage = false;
    private int customStartColor = 0xFFFF9A9E;
    private int customEndColor = 0xFFFECFEF;

    private Button clearImageBtn;
    private LinearLayout customGradientPanel;

    // Preview views
    private FrameLayout previewCardRoot;
    private LinearLayout previewWithImage;
    private LinearLayout previewNoImage;
    private ImageView previewEventImage;
    private TextView previewImgTitle, previewImgCountdown, previewImgDate;
    private TextView previewNoImgPrefix, previewNoImgNumber, previewNoImgPara, previewNoImgTitle, previewNoImgDesc;

    private static class EventItem {
        String id;
        String title;
        String effectiveDate;
        String notes;
        String image;
        String widgetColor;
    }

    private final ArrayList<EventItem> upcomingEvents = new ArrayList<>();
    private EventItem selectedEvent = null;

    private static final String[] COLOR_KEYS = {
            "pink", "red", "yellow", "green", "purple", "blue", "turquoise", "orange", "custom"
    };
    private static final int[][] COLOR_GRADIENTS = {
            {0xFFE4B5DE, 0xFFC44CB4},
            {0xFFB30000, 0xFFE60000},
            {0xFFFF8A1F, 0xFFFFF000},
            {0xFFC7E8B5, 0xFF86CF6B},
            {0xFFD8B4FE, 0xFF8B5CF6},
            {0xFFA8D8FF, 0xFF4A90E2},
            {0xFF99F6E4, 0xFF26C6DA},
            {0xFFFFD4A3, 0xFFFF7E5F},
            {0xFFFF758C, 0xFF7F0DF2}
    };

    private static final int[] CUSTOM_PALETTE = {
            0xFFFF9A9E, 0xFFF093FB, 0xFFEC4899, 0xFFEF4444, 0xFFF59E0B,
            0xFFFEF08A, 0xFF86EFAC, 0xFF26C6DA, 0xFF60A5FA, 0xFFA855F7
    };

    private final ArrayList<View> swatchViews = new ArrayList<>();
    private final ArrayList<View> custom1Views = new ArrayList<>();
    private final ArrayList<View> custom2Views = new ArrayList<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);
        setContentView(R.layout.activity_countdown_widget_config);

        Intent intent = getIntent();
        Bundle extras = intent.getExtras();
        if (extras != null) {
            mAppWidgetId = extras.getInt(
                    AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }
        if (mAppWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }

        // Bind preview views
        previewCardRoot = findViewById(R.id.preview_card_root);
        previewWithImage = findViewById(R.id.preview_with_image);
        previewNoImage = findViewById(R.id.preview_no_image);
        previewEventImage = findViewById(R.id.preview_event_image);
        previewImgTitle = findViewById(R.id.preview_img_title);
        previewImgCountdown = findViewById(R.id.preview_img_countdown);
        previewImgDate = findViewById(R.id.preview_img_date);
        previewNoImgPrefix = findViewById(R.id.preview_noimg_prefix);
        previewNoImgNumber = findViewById(R.id.preview_noimg_number);
        previewNoImgPara = findViewById(R.id.preview_noimg_para);
        previewNoImgTitle = findViewById(R.id.preview_noimg_title);
        previewNoImgDesc = findViewById(R.id.preview_noimg_desc);
        customGradientPanel = findViewById(R.id.custom_gradient_panel);

        // Build pastel + custom '+' swatches
        LinearLayout colorRow = findViewById(R.id.config_color_row);
        int sizePx = (int) (36 * getResources().getDisplayMetrics().density);
        int marginPx = (int) (8 * getResources().getDisplayMetrics().density);
        for (int i = 0; i < COLOR_KEYS.length; i++) {
            final String key = COLOR_KEYS[i];
            View swatchView;
            if ("custom".equals(key)) {
                TextView plus = new TextView(this);
                plus.setText("+");
                plus.setTextColor(Color.WHITE);
                plus.setTextSize(18);
                plus.setGravity(Gravity.CENTER);
                swatchView = plus;
            } else {
                swatchView = new View(this);
            }
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(sizePx, sizePx);
            lp.setMargins(0, 0, marginPx, 0);
            swatchView.setLayoutParams(lp);
            updateSwatchBg(swatchView, i, key.equals(selectedColor));
            swatchView.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    userManuallyPickedColor = true;
                    selectedColor = key;
                    refreshSwatches();
                    customGradientPanel.setVisibility("custom".equals(key) ? View.VISIBLE : View.GONE);
                    updatePreview();
                }
            });
            swatchViews.add(swatchView);
            colorRow.addView(swatchView);
        }

        // Build custom 2-color gradient pickers
        buildCustomColorRow((LinearLayout) findViewById(R.id.custom_color1_row), custom1Views, true);
        buildCustomColorRow((LinearLayout) findViewById(R.id.custom_color2_row), custom2Views, false);

        // Optional PNG picker
        clearImageBtn = findViewById(R.id.config_clear_image_btn);
        Button pickImageBtn = findViewById(R.id.config_pick_image_btn);

        pickImageBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("image/*");
                startActivityForResult(pick, REQUEST_PICK_IMAGE);
            }
        });

        clearImageBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                File f = new File(getFilesDir(), "countdown_widget_" + mAppWidgetId + ".png");
                if (f.exists()) f.delete();
                hasCustomImage = false;
                clearImageBtn.setVisibility(View.GONE);
                updatePreview();
            }
        });

        // Load, filter future-only events (current year; next year only in December), sort soonest first
        loadAndFilterEvents();

        ListView listView = findViewById(R.id.config_events_list);
        ArrayList<String> eventLabels = new ArrayList<>();
        for (EventItem item : upcomingEvents) {
            eventLabels.add(item.title + "  ·  " + item.effectiveDate);
        }
        if (eventLabels.isEmpty()) {
            eventLabels.add("No hay eventos próximos disponibles");
        }

        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, eventLabels);
        listView.setAdapter(adapter);

        if (!upcomingEvents.isEmpty()) {
            selectEvent(upcomingEvents.get(0));
        } else {
            updatePreview();
        }

        listView.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override
            public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                if (position >= 0 && position < upcomingEvents.size()) {
                    selectEvent(upcomingEvents.get(position));
                }
            }
        });

        Button saveBtn = findViewById(R.id.config_save_widget_btn);
        saveBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (selectedEvent == null) {
                    Toast.makeText(CountdownWidgetConfigActivity.this, "No hay eventos disponibles", Toast.LENGTH_SHORT).show();
                    return;
                }
                SharedPreferences.Editor editor = getSharedPreferences(CountdownWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).edit();
                editor.putString("event_id_" + mAppWidgetId, selectedEvent.id);
                editor.putString("event_color_" + mAppWidgetId, selectedColor);
                editor.putInt("custom_start_" + mAppWidgetId, customStartColor);
                editor.putInt("custom_end_" + mAppWidgetId, customEndColor);
                editor.putBoolean("has_custom_image_" + mAppWidgetId, hasCustomImage);
                editor.apply();

                AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(CountdownWidgetConfigActivity.this);
                CountdownWidgetProvider.updateAppWidget(CountdownWidgetConfigActivity.this, appWidgetManager, mAppWidgetId);

                Intent resultValue = new Intent();
                resultValue.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, mAppWidgetId);
                setResult(RESULT_OK, resultValue);
                finish();
            }
        });
    }

    private void loadAndFilterEvents() {
        SharedPreferences prefs = getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        final String apptsJson = prefs.getString("appointments", "[]");

        Calendar todayCal = Calendar.getInstance();
        int curYear = todayCal.get(Calendar.YEAR);
        boolean isDecember = todayCal.get(Calendar.MONTH) == Calendar.DECEMBER;
        todayCal.set(Calendar.HOUR_OF_DAY, 0);
        todayCal.set(Calendar.MINUTE, 0);
        todayCal.set(Calendar.SECOND, 0);
        todayCal.set(Calendar.MILLISECOND, 0);
        long todayMs = todayCal.getTimeInMillis();

        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);

        try {
            JSONArray arr = new JSONArray(apptsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String id = obj.optString("id", "");
                String title = obj.optString("title", "Evento");
                String rawDate = obj.optString("date", "");
                String recurrence = obj.optString("recurrence", "none");
                if (id.isEmpty() || !rawDate.matches("\\d{4}-\\d{2}-\\d{2}")) continue;

                String effDate = CountdownWidgetProvider.resolveEffectiveDate(rawDate, recurrence, id);
                Date parsed = fmt.parse(effDate);
                if (parsed == null) continue;

                // Exclude past events
                if (parsed.getTime() < todayMs) continue;

                int effYear = Integer.parseInt(effDate.substring(0, 4));
                // Next-year events only show in December; otherwise current year only
                if (effYear > curYear && !isDecember) continue;
                if (effYear > curYear + 1) continue;

                EventItem item = new EventItem();
                item.id = id;
                item.title = title;
                item.effectiveDate = effDate;
                item.notes = obj.optString("notes", "");
                item.image = obj.optString("image", "");
                item.widgetColor = obj.optString("widgetColor", "");
                upcomingEvents.add(item);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        // Soonest upcoming events first
        Collections.sort(upcomingEvents, new Comparator<EventItem>() {
            @Override
            public int compare(EventItem a, EventItem b) {
                return a.effectiveDate.compareTo(b.effectiveDate);
            }
        });
    }

    private void selectEvent(EventItem item) {
        selectedEvent = item;
        if (!userManuallyPickedColor) {
            selectedColor = pickDefaultColorForEvent(item);
            refreshSwatches();
            customGradientPanel.setVisibility(View.GONE);
        }
        updatePreview();
    }

    private String pickDefaultColorForEvent(EventItem item) {
        Random rnd = new Random();
        if ("holiday_valentines".equals(item.id)) {
            String[] opts = {"red", "pink", "purple"};
            return opts[rnd.nextInt(opts.length)];
        }
        if ("holiday_halloween".equals(item.id)) {
            String[] opts = {"yellow", "red"};
            return opts[rnd.nextInt(opts.length)];
        }
        if ("holiday_christmas".equals(item.id)) {
            String[] opts = {"green", "pink", "purple"};
            return opts[rnd.nextInt(opts.length)];
        }
        if ("holiday_new_year".equals(item.id)) {
            String[] opts = {"yellow", "red", "blue"};
            return opts[rnd.nextInt(opts.length)];
        }
        if (item.widgetColor != null && !item.widgetColor.isEmpty()) {
            return item.widgetColor;
        }
        return "pink";
    }

    private void refreshSwatches() {
        for (int j = 0; j < swatchViews.size(); j++) {
            updateSwatchBg(swatchViews.get(j), j, COLOR_KEYS[j].equals(selectedColor));
        }
    }

    private void buildCustomColorRow(LinearLayout row, final ArrayList<View> list, final boolean isStart) {
        int sizePx = (int) (28 * getResources().getDisplayMetrics().density);
        int marginPx = (int) (6 * getResources().getDisplayMetrics().density);
        for (final int colorVal : CUSTOM_PALETTE) {
            View v = new View(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(sizePx, sizePx);
            lp.setMargins(0, 0, marginPx, 0);
            v.setLayoutParams(lp);
            styleMiniColor(v, colorVal, colorVal == (isStart ? customStartColor : customEndColor));
            v.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View clicked) {
                    if (isStart) customStartColor = colorVal;
                    else customEndColor = colorVal;
                    for (int idx = 0; idx < list.size(); idx++) {
                        styleMiniColor(list.get(idx), CUSTOM_PALETTE[idx], CUSTOM_PALETTE[idx] == colorVal);
                    }
                    updatePreview();
                }
            });
            list.add(v);
            row.addView(v);
        }
    }

    private void styleMiniColor(View v, int colorVal, boolean active) {
        GradientDrawable gd = new GradientDrawable();
        gd.setShape(GradientDrawable.OVAL);
        gd.setColor(colorVal);
        gd.setStroke((int) ((active ? 2.5f : 1f) * getResources().getDisplayMetrics().density),
                active ? Color.parseColor("#18181B") : Color.parseColor("#33000000"));
        v.setBackground(gd);
    }

    private void updatePreview() {
        // Apply gradient background to preview card
        int startC = customStartColor;
        int endC = customEndColor;
        if (!"custom".equals(selectedColor)) {
            for (int i = 0; i < COLOR_KEYS.length; i++) {
                if (COLOR_KEYS[i].equals(selectedColor)) {
                    startC = COLOR_GRADIENTS[i][0];
                    endC = COLOR_GRADIENTS[i][1];
                    break;
                }
            }
        }
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.BL_TR, new int[]{startC, endC});
        bg.setCornerRadius(28f * getResources().getDisplayMetrics().density);
        previewCardRoot.setBackground(bg);

        if (selectedEvent == null) {
            previewWithImage.setVisibility(View.GONE);
            previewNoImage.setVisibility(View.VISIBLE);
            return;
        }

        // Compute countdown
        long daysDiff = 0;
        String formattedDate = selectedEvent.effectiveDate;
        try {
            SimpleDateFormat parser = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Date target = parser.parse(selectedEvent.effectiveDate);
            Calendar todayCal = Calendar.getInstance();
            todayCal.set(Calendar.HOUR_OF_DAY, 0);
            todayCal.set(Calendar.MINUTE, 0);
            todayCal.set(Calendar.SECOND, 0);
            todayCal.set(Calendar.MILLISECOND, 0);
            if (target != null) {
                daysDiff = TimeUnit.MILLISECONDS.toDays(target.getTime() - todayCal.getTimeInMillis());
                SimpleDateFormat esFmt = new SimpleDateFormat("d 'de' MMMM 'de' yyyy", new Locale("es", "ES"));
                formattedDate = esFmt.format(target);
            }
        } catch (Exception ignored) { }

        String prefix;
        String bigNumber;
        String paraLabel;
        String fullCountdown;
        if (daysDiff <= 0) {
            prefix = "¡Es";
            bigNumber = "HOY";
            paraLabel = selectedEvent.title;
            fullCountdown = "¡Es hoy!";
        } else if (daysDiff == 1) {
            prefix = "¡Es";
            bigNumber = "Mañana";
            paraLabel = selectedEvent.title;
            fullCountdown = "Mañana";
        } else if (daysDiff < 60) {
            prefix = "Faltan";
            bigNumber = String.valueOf(daysDiff);
            paraLabel = "Días para\n" + selectedEvent.title;
            fullCountdown = "Faltan " + daysDiff + " Días";
        } else if (daysDiff < 365) {
            long months = Math.max(2, Math.round(daysDiff / 30.0));
            prefix = "Faltan";
            bigNumber = String.valueOf(months);
            paraLabel = "Meses para\n" + selectedEvent.title;
            fullCountdown = "Faltan " + months + " Meses";
        } else {
            long years = Math.max(1, Math.round(daysDiff / 365.0));
            prefix = years == 1 ? "Falta" : "Faltan";
            bigNumber = String.valueOf(years);
            paraLabel = (years == 1 ? "Año para\n" : "Años para\n") + selectedEvent.title;
            fullCountdown = prefix + " " + years + (years == 1 ? " Año" : " Años");
        }

        // Resolve bitmap for preview
        Bitmap bmp = null;
        if (hasCustomImage) {
            File f = new File(getFilesDir(), "countdown_widget_" + mAppWidgetId + ".png");
            if (f.exists()) bmp = CountdownWidgetProvider.applyRoundedCornersIfOpaque(BitmapFactory.decodeFile(f.getAbsolutePath()));
        }
        if (bmp == null && selectedEvent.image != null && !selectedEvent.image.isEmpty()) {
            bmp = CountdownWidgetProvider.loadEventBitmap(this, selectedEvent.image);
        }

        if (bmp != null) {
            previewWithImage.setVisibility(View.VISIBLE);
            previewNoImage.setVisibility(View.GONE);
            previewEventImage.setImageBitmap(bmp);
            previewImgTitle.setText(selectedEvent.title);
            previewImgCountdown.setText(fullCountdown);
            previewImgDate.setText(formattedDate);
        } else {
            previewWithImage.setVisibility(View.GONE);
            previewNoImage.setVisibility(View.VISIBLE);
            previewNoImgPrefix.setText(prefix);
            previewNoImgNumber.setText(bigNumber);
            previewNoImgNumber.setTextSize(TypedValue.COMPLEX_UNIT_SP, (daysDiff == 1) ? 18f : (daysDiff <= 0 ? 26f : 34f));
            previewNoImgPara.setText(paraLabel);
            previewNoImgTitle.setText(selectedEvent.title);
            String desc = (selectedEvent.notes != null && !selectedEvent.notes.trim().isEmpty())
                    ? selectedEvent.notes.trim()
                    : (formattedDate + " · Estamos contando los días para este evento.");
            previewNoImgDesc.setText(desc);
        }
    }

    private void updateSwatchBg(View swatch, int index, boolean selected) {
        int[] grad = "custom".equals(COLOR_KEYS[index])
                ? new int[]{customStartColor, customEndColor}
                : COLOR_GRADIENTS[index];
        GradientDrawable gd = new GradientDrawable(GradientDrawable.Orientation.TL_BR, grad);
        gd.setShape(GradientDrawable.OVAL);
        if (selected) {
            gd.setStroke((int) (3 * getResources().getDisplayMetrics().density), Color.parseColor("#18181B"));
        } else {
            gd.setStroke((int) (1 * getResources().getDisplayMetrics().density), Color.parseColor("#44FFFFFF"));
        }
        swatch.setBackground(gd);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_PICK_IMAGE && resultCode == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                Bitmap raw = BitmapFactory.decodeStream(is);
                if (raw != null) {
                    int maxDim = 256;
                    int w = raw.getWidth();
                    int h = raw.getHeight();
                    if (w > maxDim || h > maxDim) {
                        float scale = Math.min((float) maxDim / w, (float) maxDim / h);
                        w = Math.round(w * scale);
                        h = Math.round(h * scale);
                    }
                    Bitmap scaled = Bitmap.createScaledBitmap(raw, w, h, true);
                    File outFile = new File(getFilesDir(), "countdown_widget_" + mAppWidgetId + ".png");
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        scaled.compress(Bitmap.CompressFormat.PNG, 100, fos);
                    }
                    hasCustomImage = true;
                    clearImageBtn.setVisibility(View.VISIBLE);
                    updatePreview();
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
    }
}
