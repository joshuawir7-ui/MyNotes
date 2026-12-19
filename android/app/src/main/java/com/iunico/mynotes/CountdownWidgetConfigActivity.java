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
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;

public class CountdownWidgetConfigActivity extends Activity {

    private static final int REQUEST_PICK_IMAGE = 1042;

    private int mAppWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private String selectedColor = "pink";
    private boolean hasCustomImage = false;
    private TextView imageStatusView;
    private Button clearImageBtn;

    private static final String[] COLOR_KEYS = {
            "pink", "red", "yellow", "green", "purple", "blue", "turquoise", "orange"
    };
    private static final int[][] COLOR_GRADIENTS = {
            {0xFFE4B5DE, 0xFFC44CB4},
            {0xFFB30000, 0xFFE60000},
            {0xFFFF8A1F, 0xFFFFF000},
            {0xFFC7E8B5, 0xFF86CF6B},
            {0xFFD8B4FE, 0xFF8B5CF6},
            {0xFFA8D8FF, 0xFF4A90E2},
            {0xFF99F6E4, 0xFF26C6DA},
            {0xFFFFD4A3, 0xFFFF7E5F}
    };

    private final ArrayList<View> swatchViews = new ArrayList<>();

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

        // Build pastel gradient color swatches
        LinearLayout colorRow = findViewById(R.id.config_color_row);
        int sizePx = (int) (38 * getResources().getDisplayMetrics().density);
        int marginPx = (int) (8 * getResources().getDisplayMetrics().density);
        for (int i = 0; i < COLOR_KEYS.length; i++) {
            final String key = COLOR_KEYS[i];
            View swatch = new View(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(sizePx, sizePx);
            lp.setMargins(0, 0, marginPx, 0);
            swatch.setLayoutParams(lp);
            updateSwatchBg(swatch, i, key.equals(selectedColor));
            final int idx = i;
            swatch.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    selectedColor = key;
                    for (int j = 0; j < swatchViews.size(); j++) {
                        updateSwatchBg(swatchViews.get(j), j, COLOR_KEYS[j].equals(selectedColor));
                    }
                }
            });
            swatchViews.add(swatch);
            colorRow.addView(swatch);
        }

        // Optional PNG picker
        imageStatusView = findViewById(R.id.config_image_status);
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
                imageStatusView.setText("Sin imagen personalizada (usará la del evento si tiene)");
            }
        });

        // Populate events list from WidgetData
        ListView listView = findViewById(R.id.config_events_list);
        SharedPreferences prefs = getSharedPreferences("WidgetData", Context.MODE_PRIVATE);
        final String apptsJson = prefs.getString("appointments", "[]");

        ArrayList<String> eventLabels = new ArrayList<>();
        final ArrayList<String> eventIds = new ArrayList<>();
        final ArrayList<String> eventColors = new ArrayList<>();

        try {
            JSONArray arr = new JSONArray(apptsJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String id = obj.optString("id", "");
                String title = obj.optString("title", "Evento");
                String date = obj.optString("date", "");
                String wc = obj.optString("widgetColor", "");
                if (!id.isEmpty()) {
                    eventIds.add(id);
                    eventColors.add(wc);
                    eventLabels.add(title + (date.isEmpty() ? "" : "  ·  " + date));
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        if (eventLabels.isEmpty()) {
            eventLabels.add("No hay eventos guardados en Calendario");
        }

        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, eventLabels);
        listView.setAdapter(adapter);

        listView.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override
            public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                if (position < 0 || position >= eventIds.size()) {
                    finish();
                    return;
                }
                String chosenId = eventIds.get(position);
                SharedPreferences.Editor editor = getSharedPreferences(CountdownWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).edit();
                editor.putString("event_id_" + mAppWidgetId, chosenId);
                editor.putString("event_color_" + mAppWidgetId, selectedColor);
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

    private void updateSwatchBg(View swatch, int index, boolean selected) {
        GradientDrawable gd = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                COLOR_GRADIENTS[index]
        );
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
                    imageStatusView.setText("Imagen personalizada seleccionada");
                }
            } catch (Exception e) {
                e.printStackTrace();
                imageStatusView.setText("No se pudo cargar la imagen");
            }
        }
    }
}
