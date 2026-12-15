package com.aste.singingtime;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    private static final int REQ_MIC_PERMISSION = 1001;
    private static final int REQ_NOTIF_PERMISSION = 1002;
    private static WeakReference<MainActivity> instanceRef;

    private final Map<String, File> pendingFiles = new HashMap<>();

    public static boolean isAlive() {
        return instanceRef != null && instanceRef.get() != null;
    }

    public static void dispatchMediaCommand(String cmd) {
        MainActivity act = instanceRef != null ? instanceRef.get() : null;
        if (act == null) return;
        act.runOnUiThread(() -> {
            if (act.getBridge() != null && act.getBridge().getWebView() != null) {
                String safe = cmd.replace("'", "");
                act.getBridge().getWebView().evaluateJavascript(
                        "window.__onNativeMediaCommand && window.__onNativeMediaCommand('" + safe + "');",
                        null
                );
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instanceRef = new WeakReference<>(this);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new SingingTimeNativeBridge(), "AndroidBridge");
        }

        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIF_PERMISSION
                );
            }
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        if (MediaPlaybackService.isPlayingNow && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().resumeTimers();
        }
    }

    @Override
    public void onDestroy() {
        if (instanceRef != null && instanceRef.get() == this) {
            instanceRef.clear();
        }
        super.onDestroy();
    }

    public class SingingTimeNativeBridge {

        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public String getAppVersionJson() {
            try {
                PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                long vCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                        ? pInfo.getLongVersionCode()
                        : pInfo.versionCode;
                String vName = pInfo.versionName != null ? pInfo.versionName : "1.0.0";
                return "{\"versionName\":\"" + vName + "\",\"versionCode\":" + vCode + "}";
            } catch (Exception e) {
                return "{\"versionName\":\"1.0.0\",\"versionCode\":1}";
            }
        }

        @JavascriptInterface
        public void updatePlaybackState(String title, String sub, boolean isPlaying) {
            String safeTitle = (title == null || title.isEmpty()) ? "シンギング タイム" : title;
            String safeSub = (sub == null || sub.isEmpty()) ? "Singing Time" : sub;

            SharedPreferences prefs = getSharedPreferences(SingingTimeWidgetProvider.PREF_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString("title", safeTitle)
                    .putString("sub", safeSub)
                    .putBoolean("isPlaying", isPlaying)
                    .apply();
            SingingTimeWidgetProvider.updateAllWidgets(MainActivity.this);

            Intent svc = new Intent(MainActivity.this, MediaPlaybackService.class);
            svc.setAction(MediaPlaybackService.ACTION_UPDATE);
            svc.putExtra("title", safeTitle);
            svc.putExtra("sub", safeSub);
            svc.putExtra("isPlaying", isPlaying);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svc);
                } else {
                    startService(svc);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void stopBackgroundService() {
            Intent svc = new Intent(MainActivity.this, MediaPlaybackService.class);
            stopService(svc);
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "URLを開けませんでした", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void requestMicPermission() {
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.RECORD_AUDIO},
                            REQ_MIC_PERMISSION
                    );
                }
            });
        }

        @JavascriptInterface
        public void setKeepScreenOn(boolean enable) {
            runOnUiThread(() -> {
                if (enable) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public void showToast(String msg) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public String beginFileWrite(String token, String fileName) {
            try {
                String safeName = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
                File dir = new File(getCacheDir(), "exports");
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, safeName);
                if (f.exists()) f.delete();
                pendingFiles.put(token, f);
                return "OK";
            } catch (Exception e) {
                return "ERR:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public String appendFileChunk(String token, String base64Chunk) {
            try {
                File f = pendingFiles.get(token);
                if (f == null) return "ERR:No pending file";
                byte[] bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(f, true)) {
                    fos.write(bytes);
                }
                return "OK";
            } catch (Exception e) {
                return "ERR:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public String finishSaveToDownloads(String token, String fileName, String mimeType) {
            File src = pendingFiles.remove(token);
            if (src == null || !src.exists()) return "ERR:File not found";
            String safeName = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
            String safeMime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;

            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SingingTime");
                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return "ERR:MediaStore insert failed";
                    try (InputStream in = new FileInputStream(src); OutputStream out = resolver.openOutputStream(uri)) {
                        copyStream(in, out);
                    }
                } else {
                    File dlDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "SingingTime");
                    if (!dlDir.exists()) dlDir.mkdirs();
                    File dest = new File(dlDir, safeName);
                    try (InputStream in = new FileInputStream(src); OutputStream out = new FileOutputStream(dest)) {
                        copyStream(in, out);
                    }
                }
                src.delete();
                return "OK:Downloads/SingingTime/" + safeName;
            } catch (Exception e) {
                return "ERR:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public String finishShareFile(String token, String fileName, String mimeType) {
            File src = pendingFiles.remove(token);
            if (src == null || !src.exists()) return "ERR:File not found";
            String safeMime = (mimeType == null || mimeType.isEmpty()) ? "*/*" : mimeType;

            try {
                Uri contentUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        src
                );
                runOnUiThread(() -> {
                    Intent shareIntent = new Intent(Intent.ACTION_SEND);
                    shareIntent.setType(safeMime);
                    shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                    shareIntent.putExtra(Intent.EXTRA_TITLE, fileName);
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(shareIntent, "ファイルを共有");
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(chooser);
                });
                return "OK";
            } catch (Exception e) {
                return "ERR:" + e.getMessage();
            }
        }

        private void copyStream(InputStream in, OutputStream out) throws Exception {
            byte[] buf = new byte[16384];
            int len;
            while ((len = in.read(buf)) > 0) {
                out.write(buf, 0, len);
            }
            out.flush();
        }
    }
}
