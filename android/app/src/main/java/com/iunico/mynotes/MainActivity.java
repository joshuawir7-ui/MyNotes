package com.iunico.mynotes;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {
    private View.OnLayoutChangeListener webViewLayoutListener;
    private ViewTreeObserver.OnGlobalLayoutListener webViewGlobalLayoutListener;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetSyncPlugin.class);
        registerPlugin(CloudAuthPlugin.class);
        registerPlugin(TimerPlugin.class);
        registerPlugin(TextZoomPlugin.class);
        registerPlugin(SafeInsetsPlugin.class);
        registerPlugin(DeviceProfilePlugin.class);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }

        super.onCreate(savedInstanceState);

        // Enable pinch-to-zoom controls, apply persisted textZoom, and attach layout-only
        // inset measurement (WITHOUT setOnApplyWindowInsetsListener so Capacitor SystemBars keeps working).
        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            webView.getSettings().setSupportZoom(true);
            webView.getSettings().setBuiltInZoomControls(true);
            webView.getSettings().setDisplayZoomControls(false);
            TextZoomPlugin.applySavedTextZoom(this, webView);

            webViewLayoutListener = (v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
                SafeInsetsPlugin.computeAndPublish(this, getWindow().getDecorView(), webView, false);
            };
            webView.addOnLayoutChangeListener(webViewLayoutListener);

            webViewGlobalLayoutListener = () -> {
                SafeInsetsPlugin.computeAndPublish(this, getWindow().getDecorView(), webView, false);
            };
            webView.getViewTreeObserver().addOnGlobalLayoutListener(webViewGlobalLayoutListener);
        }
    }

    private void syncEffectiveInsets(boolean force) {
        if (bridge != null && bridge.getWebView() != null) {
            SafeInsetsPlugin.computeAndPublish(this, getWindow().getDecorView(), bridge.getWebView(), force);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        TimerBubbleManager.getInstance(this).onAppForeground();
        handleIntent(getIntent());
        syncEffectiveInsets(true);
        if (bridge != null && bridge.getWebView() != null) {
            TextZoomPlugin.applySavedTextZoom(this, bridge.getWebView());
        }
    }

    @Override
    public void onDestroy() {
        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            if (webViewLayoutListener != null) {
                webView.removeOnLayoutChangeListener(webViewLayoutListener);
            }
            if (webViewGlobalLayoutListener != null) {
                webView.getViewTreeObserver().removeOnGlobalLayoutListener(webViewGlobalLayoutListener);
            }
        }
        super.onDestroy();
    }

    @Override
    public void onPause() {
        super.onPause();
        TimerBubbleManager.getInstance(this).onAppBackground();
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent != null) {
            String noteId = intent.getStringExtra("noteId");
            if (noteId == null) {
                noteId = intent.getStringExtra("open_note_id"); // Fallback for old intents
            }

            if (noteId != null) {
                // Notifica vía evento para cubrir warm starts
                WidgetSyncPlugin.notifyPendingNote(noteId);
                
                intent.removeExtra("noteId");
                intent.removeExtra("open_note_id");
            }

            if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
                Uri uri = intent.getData();
                intent.setData(null);
                if ("mynotes".equals(uri.getScheme())) {
                    try {
                        org.json.JSONObject actionObj = new org.json.JSONObject();
                        actionObj.put("type", "deeplink");
                        actionObj.put("host", uri.getHost() != null ? uri.getHost() : "");
                        org.json.JSONObject params = new org.json.JSONObject();
                        for (String key : uri.getQueryParameterNames()) {
                            params.put(key, uri.getQueryParameter(key));
                        }
                        actionObj.put("params", params);
                        WidgetSyncPlugin.notifyAssistantAction(this, actionObj.toString());
                    } catch (Throwable ignored) {}
                    return;
                }
                try (InputStream is = getContentResolver().openInputStream(uri)) {
                    if (is != null) {
                        ByteArrayOutputStream bos = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        int total = 0;
                        while ((n = is.read(buf)) > 0 && total < 10 * 1024 * 1024) {
                            bos.write(buf, 0, n);
                            total += n;
                        }
                        String content = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                        WidgetSyncPlugin.notifySharedFile(content);
                    }
                } catch (Throwable ignored) {
                }
            } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
                try {
                    org.json.JSONObject actionObj = new org.json.JSONObject();
                    actionObj.put("type", "share_to_note");
                    String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                    String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
                    if (subject != null) actionObj.put("title", subject);
                    if (sharedText != null) actionObj.put("text", sharedText);

                    Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (streamUri != null) {
                        try (InputStream is = getContentResolver().openInputStream(streamUri)) {
                            if (is != null) {
                                java.io.File outFile = new java.io.File(getFilesDir(), "shared_" + System.currentTimeMillis() + ".jpg");
                                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                                    byte[] buf = new byte[8192];
                                    int n;
                                    while ((n = is.read(buf)) > 0) {
                                        fos.write(buf, 0, n);
                                    }
                                }
                                actionObj.put("imageUri", "file://" + outFile.getAbsolutePath());
                            }
                        } catch (Throwable ignored) {}
                    }
                    intent.setAction(null);
                    WidgetSyncPlugin.notifyAssistantAction(this, actionObj.toString());
                } catch (Throwable ignored) {}
            }
        }
    }
}
