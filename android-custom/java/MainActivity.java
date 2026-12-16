package com.aste.singingtime;

import android.Manifest;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.lang.ref.WeakReference;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public class MainActivity extends BridgeActivity {
    private static final int REQ_MIC_PERMISSION = 1001;
    private static final int REQ_NOTIF_PERMISSION = 1002;
    private static final int REQ_MEDIA_PERMISSION = 1003;
    private static WeakReference<MainActivity> instanceRef;

    private final Map<String, File> pendingFiles = new HashMap<>();
    private final Map<String, IncomingFileItem> incomingFiles = Collections.synchronizedMap(new LinkedHashMap<>());
    private volatile boolean webReady = false;

    private static class IncomingFileItem {
        final String id;
        final File file;
        final String name;
        final String mime;
        final long size;
        boolean claimed = false;

        IncomingFileItem(String id, File file, String name, String mime, long size) {
            this.id = id;
            this.file = file;
            this.name = name;
            this.mime = mime;
            this.size = size;
        }
    }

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

    public static void dispatchSeekMs(long posMs) {
        MainActivity act = instanceRef != null ? instanceRef.get() : null;
        if (act == null) return;
        long safePos = Math.max(0L, posMs);
        act.runOnUiThread(() -> {
            if (act.getBridge() != null && act.getBridge().getWebView() != null) {
                act.getBridge().getWebView().evaluateJavascript(
                        "window.__onNativeSeekMs && window.__onNativeSeekMs(" + safePos + ");",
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

        handleIncomingIntent(getIntent());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA_PERMISSION) {
            boolean granted = checkDeviceMediaPermissionInternal();
            runOnUiThread(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                            "window.__onDeviceMediaPermission && window.__onDeviceMediaPermission(" + granted + ");",
                            null
                    );
                }
            });
        }
    }

    private boolean checkDeviceMediaPermissionInternal() {
        if (Build.VERSION.SDK_INT >= 33) {
            boolean audioOk = ContextCompat.checkSelfPermission(this, "android.permission.READ_MEDIA_AUDIO")
                    == PackageManager.PERMISSION_GRANTED;
            boolean videoOk = ContextCompat.checkSelfPermission(this, "android.permission.READ_MEDIA_VIDEO")
                    == PackageManager.PERMISSION_GRANTED;
            boolean selectedOk = Build.VERSION.SDK_INT >= 34 &&
                    ContextCompat.checkSelfPermission(this, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                            == PackageManager.PERMISSION_GRANTED;
            return audioOk || videoOk || selectedOk;
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    private String extractFolderFromPath(String relPath, String absPath) {
        String p = (relPath != null && !relPath.trim().isEmpty()) ? relPath.trim() : "";
        if (!p.isEmpty()) {
            p = p.replace('\\', '/');
            while (p.endsWith("/")) p = p.substring(0, p.length() - 1);
            if (!p.isEmpty()) {
                int idx = p.lastIndexOf('/');
                return idx >= 0 ? p.substring(idx + 1) : p;
            }
        }
        if (absPath != null && !absPath.trim().isEmpty()) {
            File parent = new File(absPath).getParentFile();
            if (parent != null && parent.getName() != null && !parent.getName().isEmpty()) {
                return parent.getName();
            }
        }
        return "端末フォルダ";
    }

    private void queryMediaStore(Uri collectionUri, boolean isVideo, JSONArray outArr, int limit) {
        List<String> projList = new ArrayList<>();
        projList.add(MediaStore.MediaColumns._ID);
        projList.add(MediaStore.MediaColumns.DISPLAY_NAME);
        projList.add(MediaStore.MediaColumns.TITLE);
        projList.add(MediaStore.MediaColumns.SIZE);
        projList.add(MediaStore.MediaColumns.MIME_TYPE);
        projList.add(MediaStore.MediaColumns.DATE_ADDED);
        projList.add(MediaStore.MediaColumns.DURATION);
        if (!isVideo) {
            projList.add(MediaStore.Audio.AudioColumns.ARTIST);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            projList.add(MediaStore.MediaColumns.RELATIVE_PATH);
        } else {
            projList.add(MediaStore.MediaColumns.DATA);
        }

        String[] projection = projList.toArray(new String[0]);
        String sortOrder = MediaStore.MediaColumns.DATE_ADDED + " DESC";

        try (Cursor c = getContentResolver().query(collectionUri, projection, null, null, sortOrder)) {
            if (c == null) return;
            int idxId = c.getColumnIndex(MediaStore.MediaColumns._ID);
            int idxName = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int idxTitle = c.getColumnIndex(MediaStore.MediaColumns.TITLE);
            int idxSize = c.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int idxMime = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int idxDate = c.getColumnIndex(MediaStore.MediaColumns.DATE_ADDED);
            int idxDur = c.getColumnIndex(MediaStore.MediaColumns.DURATION);
            int idxArtist = !isVideo ? c.getColumnIndex(MediaStore.Audio.AudioColumns.ARTIST) : -1;
            int idxRel = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? c.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH) : -1;
            int idxData = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                    ? c.getColumnIndex(MediaStore.MediaColumns.DATA) : -1;

            int count = 0;
            while (c.moveToNext() && count < limit) {
                long id = idxId >= 0 ? c.getLong(idxId) : -1;
                if (id < 0) continue;
                long size = idxSize >= 0 ? c.getLong(idxSize) : 0L;
                if (size <= 0L) continue;

                String displayName = idxName >= 0 ? c.getString(idxName) : null;
                String title = idxTitle >= 0 ? c.getString(idxTitle) : null;
                String mime = idxMime >= 0 ? c.getString(idxMime) : "";
                long durMs = idxDur >= 0 ? c.getLong(idxDur) : 0L;
                long dateAdded = idxDate >= 0 ? c.getLong(idxDate) : 0L;
                String artist = (idxArtist >= 0 && c.getString(idxArtist) != null) ? c.getString(idxArtist) : "";
                if ("<unknown>".equalsIgnoreCase(artist)) artist = "";
                String relPath = idxRel >= 0 ? c.getString(idxRel) : "";
                String absPath = idxData >= 0 ? c.getString(idxData) : "";

                if (displayName == null || displayName.trim().isEmpty()) {
                    displayName = (title != null && !title.trim().isEmpty()) ? title.trim() : ("media_" + id);
                }

                Uri contentUri = ContentUris.withAppendedId(collectionUri, id);
                JSONObject obj = new JSONObject();
                obj.put("uri", contentUri.toString());
                obj.put("fileName", displayName);
                obj.put("title", (title != null && !title.trim().isEmpty()) ? title.trim() : displayName);
                obj.put("artist", artist);
                obj.put("folder", extractFolderFromPath(relPath, absPath));
                obj.put("mime", mime != null ? mime : "");
                obj.put("isVideo", isVideo);
                obj.put("durationMs", Math.max(0L, durMs));
                obj.put("size", size);
                obj.put("dateAdded", dateAdded);
                outArr.put(obj);
                count++;
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @SuppressWarnings("deprecation")
    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;

        String action = intent.getAction();
        if (action == null) return;

        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null) uris.add(data);
        } else if (Intent.ACTION_SEND.equals(action)) {
            Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (streamUri != null) uris.add(streamUri);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        } else {
            return;
        }

        if (uris.isEmpty() && intent.getClipData() != null) {
            ClipData clip = intent.getClipData();
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        }

        if (uris.isEmpty()) return;

        String fallbackType = intent.getType();
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);

        final List<Uri> targets = new ArrayList<>(uris);
        new Thread(() -> {
            File cacheDir = new File(getCacheDir(), "incoming_imports");
            if (!cacheDir.exists()) cacheDir.mkdirs();

            boolean anyAdded = false;
            for (Uri uri : targets) {
                try {
                    String mime = getContentResolver().getType(uri);
                    if ((mime == null || mime.isEmpty()) && fallbackType != null && !fallbackType.contains("*")) {
                        mime = fallbackType;
                    }
                    String displayName = resolveDisplayName(uri, mime);
                    String id = "imp_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                    String safeFileName = id + "_" + displayName.replaceAll("[\\\\/:*?\"<>|]", "_");
                    File outFile = new File(cacheDir, safeFileName);

                    try (InputStream in = getContentResolver().openInputStream(uri);
                         FileOutputStream out = new FileOutputStream(outFile)) {
                        if (in == null) continue;
                        byte[] buf = new byte[32768];
                        int len;
                        while ((len = in.read(buf)) > 0) {
                            out.write(buf, 0, len);
                        }
                        out.flush();
                    }

                    if (outFile.length() > 0) {
                        incomingFiles.put(id, new IncomingFileItem(
                                id, outFile, displayName, mime != null ? mime : "", outFile.length()
                        ));
                        anyAdded = true;
                    } else {
                        outFile.delete();
                    }
                } catch (Exception ignored) {}
            }

            if (anyAdded && webReady) {
                notifyWebIncoming();
            }
        }).start();
    }

    private String resolveDisplayName(Uri uri, String mime) {
        String name = null;
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) name = c.getString(idx);
            }
        } catch (Exception ignored) {}

        if (name == null || name.trim().isEmpty()) {
            String seg = uri.getLastPathSegment();
            if (seg != null && !seg.trim().isEmpty()) {
                int slash = seg.lastIndexOf('/');
                if (slash >= 0) seg = seg.substring(slash + 1);
                int colon = seg.lastIndexOf(':');
                if (colon >= 0) seg = seg.substring(colon + 1);
                name = seg;
            }
        }

        if (name == null || name.trim().isEmpty()) {
            name = "shared_media_" + System.currentTimeMillis();
        }
        name = name.trim();

        if (!name.contains(".") && mime != null && !mime.isEmpty()) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime.toLowerCase());
            if (ext == null || ext.isEmpty()) {
                String m = mime.toLowerCase();
                if (m.contains("zip")) ext = "zip";
                else if (m.contains("mpeg") || m.contains("mp3")) ext = "mp3";
                else if (m.contains("aac")) ext = "aac";
                else if (m.equals("audio/mp4") || m.contains("m4a")) ext = "m4a";
                else if (m.equals("video/mp4")) ext = "mp4";
                else if (m.contains("wav")) ext = "wav";
                else if (m.contains("flac")) ext = "flac";
                else if (m.contains("ogg")) ext = "ogg";
                else if (m.contains("webm")) ext = m.startsWith("video/") ? "webm" : "weba";
            }
            if (ext != null && !ext.isEmpty()) {
                name = name + "." + ext;
            }
        }
        return name;
    }

    private void notifyWebIncoming() {
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                        "window.__onNativeIncomingFiles && window.__onNativeIncomingFiles();",
                        null
                );
            }
        });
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
        public void notifyWebReady() {
            webReady = true;
        }

        @JavascriptInterface
        public boolean hasDeviceMediaPermission() {
            return checkDeviceMediaPermissionInternal();
        }

        @JavascriptInterface
        public void requestDeviceMediaPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33) {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{
                                    "android.permission.READ_MEDIA_AUDIO",
                                    "android.permission.READ_MEDIA_VIDEO"
                            },
                            REQ_MEDIA_PERMISSION
                    );
                } else {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.READ_EXTERNAL_STORAGE},
                            REQ_MEDIA_PERMISSION
                    );
                }
            });
        }

        @JavascriptInterface
        public String scanDeviceMediaJson() {
            if (!checkDeviceMediaPermissionInternal()) {
                return "{\"error\":\"NO_PERMISSION\",\"items\":[]}";
            }
            try {
                JSONArray items = new JSONArray();
                queryMediaStore(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, false, items, 1500);
                queryMediaStore(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, items, 600);
                JSONObject res = new JSONObject();
                res.put("error", "");
                res.put("items", items);
                return res.toString();
            } catch (Exception e) {
                return "{\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\",\"items\":[]}";
            }
        }

        @JavascriptInterface
        public String readContentUriChunk(String uriString, long offset, int length) {
            if (uriString == null || uriString.isEmpty() || offset < 0 || length <= 0) return "";
            Uri uri = Uri.parse(uriString);
            // 1) FileChannelによる高速ランダムアクセス読み込み
            try (ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(uri, "r")) {
                if (pfd != null) {
                    try (FileInputStream fis = new FileInputStream(pfd.getFileDescriptor())) {
                        FileChannel ch = fis.getChannel();
                        long fileSize = ch.size();
                        if (offset >= fileSize) return "";
                        int toRead = (int) Math.min(length, fileSize - offset);
                        ByteBuffer bb = ByteBuffer.allocate(toRead);
                        ch.position(offset);
                        int totalRead = 0;
                        while (totalRead < toRead) {
                            int r = ch.read(bb);
                            if (r <= 0) break;
                            totalRead += r;
                        }
                        if (totalRead <= 0) return "";
                        return Base64.encodeToString(bb.array(), 0, totalRead, Base64.NO_WRAP);
                    }
                }
            } catch (Exception ignored) {}

            // 2) ストリームによるフォールバック読み込み
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) return "";
                long skipped = 0;
                while (skipped < offset) {
                    long s = in.skip(offset - skipped);
                    if (s <= 0) {
                        if (in.read() < 0) return "";
                        skipped++;
                    } else {
                        skipped += s;
                    }
                }
                byte[] buf = new byte[length];
                int totalRead = 0;
                while (totalRead < length) {
                    int r = in.read(buf, totalRead, length - totalRead);
                    if (r <= 0) break;
                    totalRead += r;
                }
                if (totalRead <= 0) return "";
                return Base64.encodeToString(buf, 0, totalRead, Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String getPendingImportsJson() {
            JSONArray arr = new JSONArray();
            synchronized (incomingFiles) {
                for (IncomingFileItem item : incomingFiles.values()) {
                    if (item.claimed) continue;
                    try {
                        JSONObject obj = new JSONObject();
                        obj.put("id", item.id);
                        obj.put("name", item.name);
                        obj.put("mime", item.mime);
                        obj.put("size", item.size);
                        arr.put(obj);
                        item.claimed = true;
                    } catch (Exception ignored) {}
                }
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String readIncomingChunk(String id, long offset, int length) {
            IncomingFileItem item = incomingFiles.get(id);
            if (item == null || !item.file.exists()) return "";
            try (RandomAccessFile raf = new RandomAccessFile(item.file, "r")) {
                long fileLen = raf.length();
                if (offset < 0 || offset >= fileLen) return "";
                int toRead = (int) Math.min(length, fileLen - offset);
                byte[] buf = new byte[toRead];
                raf.seek(offset);
                int read = raf.read(buf, 0, toRead);
                if (read <= 0) return "";
                return Base64.encodeToString(buf, 0, read, Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void releaseIncomingFile(String id) {
            IncomingFileItem item = incomingFiles.remove(id);
            if (item != null && item.file.exists()) {
                item.file.delete();
            }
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
            updatePlaybackStateFull(title, sub, isPlaying, 0L, 0L, 1.0f);
        }

        @JavascriptInterface
        public void updatePlaybackStateFull(String title, String sub, boolean isPlaying, long positionMs, long durationMs, float playbackRate) {
            String safeTitle = (title == null || title.isEmpty()) ? "シンギング タイム" : title;
            String safeSub = (sub == null || sub.isEmpty()) ? "Singing Time" : sub;
            long safePos = Math.max(0L, positionMs);
            long safeDur = Math.max(0L, durationMs);
            float safeRate = playbackRate > 0.1f ? playbackRate : 1.0f;

            SharedPreferences prefs = getSharedPreferences(SingingTimeWidgetProvider.PREF_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString("title", safeTitle)
                    .putString("sub", safeSub)
                    .putBoolean("isPlaying", isPlaying)
                    .putLong("positionMs", safePos)
                    .putLong("durationMs", safeDur)
                    .apply();
            SingingTimeWidgetProvider.updateAllWidgets(MainActivity.this);

            Intent svc = new Intent(MainActivity.this, MediaPlaybackService.class);
            svc.setAction(MediaPlaybackService.ACTION_UPDATE);
            svc.putExtra("title", safeTitle);
            svc.putExtra("sub", safeSub);
            svc.putExtra("isPlaying", isPlaying);
            svc.putExtra("positionMs", safePos);
            svc.putExtra("durationMs", safeDur);
            svc.putExtra("playbackRate", safeRate);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svc);
                } else {
                    startService(svc);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void updateWidgetProgress(long positionMs, long durationMs, boolean isPlaying) {
            long safePos = Math.max(0L, positionMs);
            long safeDur = Math.max(0L, durationMs);

            SharedPreferences prefs = getSharedPreferences(SingingTimeWidgetProvider.PREF_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putLong("positionMs", safePos)
                    .putLong("durationMs", safeDur)
                    .putBoolean("isPlaying", isPlaying)
                    .apply();

            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            boolean interactive = (pm == null) || pm.isInteractive();
            if (interactive) {
                SingingTimeWidgetProvider.updateAllWidgets(MainActivity.this);
            }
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
