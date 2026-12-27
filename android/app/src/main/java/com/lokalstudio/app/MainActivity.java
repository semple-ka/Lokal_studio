package com.lokalstudio.app;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {
    private static final int MAX_EXPORT_BYTES = 25 * 1024 * 1024;
    private static final int MAX_BASE64_CHARS = ((MAX_EXPORT_BYTES + 2) / 3) * 4 + 1024;
    private static final int BG_DARK = Color.parseColor("#090C10");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBars();
        configureWebView();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            configureSystemBars();
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            notifyWebMemoryPressure(level);
        }
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        notifyWebMemoryPressure(TRIM_MEMORY_COMPLETE);
    }

    private void configureSystemBars() {
        if (getWindow() == null) return;
        getWindow().setStatusBarColor(BG_DARK);
        getWindow().setNavigationBarColor(BG_DARK);
        View decor = getWindow().getDecorView();
        if (decor != null) {
            decor.setBackgroundColor(BG_DARK);
            WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(getWindow(), decor);
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }

    private void configureWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(BG_DARK);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setTextZoom(100);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        // Keep content:// access enabled for Android file pickers (.gguf, chat attachments)
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);

        webView.addJavascriptInterface(new LokalAndroidBridge(), "LokalAndroidBridge");

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null) return;
            if (url.startsWith("http://") || url.startsWith("https://")) {
                try {
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(viewIntent);
                } catch (ActivityNotFoundException ignored) {
                    Toast.makeText(this, "No app available to open download link.", Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    private void notifyWebMemoryPressure(int level) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String js = "window.dispatchEvent(new CustomEvent('lokal:memory-warning',{detail:{level:" + level + "}}));";
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            } catch (Exception ignored) {
                // Ignore if WebView is tearing down
            }
        });
    }

    private static String sanitizeFilename(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "lokal-export.txt";
        String base = raw.replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replaceAll("[^a-zA-Z0-9._-]", "_");
        while (base.startsWith(".")) {
            base = base.substring(1);
        }
        if (base.isEmpty()) base = "lokal-export.txt";
        if (base.length() > 120) {
            int dot = base.lastIndexOf('.');
            if (dot > 0 && base.length() - dot <= 12) {
                String ext = base.substring(dot);
                base = base.substring(0, 120 - ext.length()) + ext;
            } else {
                base = base.substring(0, 120);
            }
        }
        return base;
    }

    private final class LokalAndroidBridge {
        @JavascriptInterface
        public boolean saveFile(String filename, String mimeType, String base64Data) {
            if (base64Data == null || base64Data.isEmpty() || base64Data.length() > MAX_BASE64_CHARS) {
                return false;
            }
            final String safeName = sanitizeFilename(filename);
            final String cleanedMime = mimeType == null ? "" : mimeType.replaceAll("[\\r\\n\\s]", "");
            final String safeMime = cleanedMime.isEmpty() ? "application/octet-stream" : cleanedMime;

            final byte[] bytes;
            try {
                bytes = Base64.decode(base64Data, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return false;
            }
            if (bytes.length == 0 || bytes.length > MAX_EXPORT_BYTES) {
                return false;
            }

            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/LokalStudio");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            resolver.delete(uri, null, null);
                            return false;
                        }
                        out.write(bytes);
                        out.flush();
                    } catch (Exception writeErr) {
                        resolver.delete(uri, null, null);
                        throw writeErr;
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);

                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "Saved to Downloads/LokalStudio/" + safeName,
                            Toast.LENGTH_SHORT
                    ).show());
                    return true;
                }

                // Android 8.0 - 9.0 (API 26-28): save to app-scoped Downloads & open FileProvider share sheet
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = getCacheDir();
                if (!dir.exists() && !dir.mkdirs()) return false;
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                Uri shareUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        outFile
                );
                runOnUiThread(() -> {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType(safeMime);
                    sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(Intent.createChooser(sendIntent, "Save " + safeName));
                    } catch (ActivityNotFoundException ignored) {
                        Toast.makeText(MainActivity.this, "Saved " + safeName, Toast.LENGTH_SHORT).show();
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}
