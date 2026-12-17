package com.aste.singingtime;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import java.util.Locale;

public class SingingTimeWidgetProvider extends AppWidgetProvider {
    public static final String PREF_NAME = "singing_time_widget_state";
    public static final String ACTION_WIDGET_PREV = "com.aste.singingtime.WIDGET_PREV";
    public static final String ACTION_WIDGET_PLAY_PAUSE = "com.aste.singingtime.WIDGET_PLAY_PAUSE";
    public static final String ACTION_WIDGET_NEXT = "com.aste.singingtime.WIDGET_NEXT";
    public static final String ACTION_WIDGET_SEEK_PCT = "com.aste.singingtime.WIDGET_SEEK_PCT";
    public static final String ACTION_WIDGET_SEEK_REL = "com.aste.singingtime.WIDGET_SEEK_REL";

    private static final int[] SEEK_SEGMENT_IDS = new int[]{
            R.id.widget_seek_0, R.id.widget_seek_1, R.id.widget_seek_2, R.id.widget_seek_3,
            R.id.widget_seek_4, R.id.widget_seek_5, R.id.widget_seek_6, R.id.widget_seek_7,
            R.id.widget_seek_8, R.id.widget_seek_9, R.id.widget_seek_10, R.id.widget_seek_11,
            R.id.widget_seek_12, R.id.widget_seek_13, R.id.widget_seek_14, R.id.widget_seek_15,
            R.id.widget_seek_16, R.id.widget_seek_17, R.id.widget_seek_18, R.id.widget_seek_19
    };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        if (ACTION_WIDGET_SEEK_PCT.equals(action)) {
            int idx = intent.getIntExtra("seekIndex", -1);
            if (idx < 0 || idx >= SEEK_SEGMENT_IDS.length) return;
            if (!MainActivity.isAlive()) {
                launchApp(context);
                return;
            }
            SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            long durMs = Math.max(0L, prefs.getLong("durationMs", 0L));
            boolean isPlaying = prefs.getBoolean("isPlaying", false);
            if (durMs > 0L) {
                long targetMs = (durMs * (idx * 5L)) / 100L;
                applySeekEverywhere(context, prefs, targetMs, durMs, isPlaying);
            }
            return;
        }

        if (ACTION_WIDGET_SEEK_REL.equals(action)) {
            long deltaMs = intent.getLongExtra("deltaMs", 0L);
            if (!MainActivity.isAlive()) {
                launchApp(context);
                return;
            }
            SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            long durMs = Math.max(0L, prefs.getLong("durationMs", 0L));
            long posMs = Math.max(0L, prefs.getLong("positionMs", 0L));
            boolean isPlaying = prefs.getBoolean("isPlaying", false);
            if (durMs > 0L) {
                long targetMs = Math.max(0L, Math.min(durMs, posMs + deltaMs));
                applySeekEverywhere(context, prefs, targetMs, durMs, isPlaying);
            }
            return;
        }

        String cmd = null;
        if (ACTION_WIDGET_PREV.equals(action)) cmd = "prev";
        else if (ACTION_WIDGET_PLAY_PAUSE.equals(action)) cmd = "playPause";
        else if (ACTION_WIDGET_NEXT.equals(action)) cmd = "next";

        if (cmd != null) {
            if (MainActivity.isAlive()) {
                MainActivity.dispatchMediaCommand(cmd);
            } else {
                launchApp(context);
            }
        }
    }

    private void applySeekEverywhere(Context context, SharedPreferences prefs, long targetMs, long durMs, boolean isPlaying) {
        prefs.edit().putLong("positionMs", targetMs).apply();
        updateAllWidgets(context);
        MediaPlaybackService.syncPositionLight(targetMs, durMs, isPlaying);
        MainActivity.dispatchSeekMs(targetMs);
    }

    private void launchApp(Context context) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        context.startActivity(launch);
    }

    public static void updateAllWidgets(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        ComponentName cn = new ComponentName(context, SingingTimeWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(cn);
        if (ids != null) {
            for (int id : ids) {
                updateSingleWidget(context, mgr, id);
            }
        }
    }

    private static void updateSingleWidget(Context context, AppWidgetManager mgr, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String title = prefs.getString("title", "シンギング タイム");
        String sub = prefs.getString("sub", "タップして音楽を再生");
        boolean isPlaying = prefs.getBoolean("isPlaying", false);
        long posMs = Math.max(0L, prefs.getLong("positionMs", 0L));
        long durMs = Math.max(0L, prefs.getLong("durationMs", 0L));

        int progress = 0;
        if (durMs > 0L) {
            progress = (int) Math.min(1000L, Math.max(0L, (posMs * 1000L) / durMs));
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_singing_time);
        views.setTextViewText(R.id.widget_title, title);
        views.setTextViewText(R.id.widget_sub, isPlaying ? ("♪ 再生中 • " + sub) : sub);
        views.setTextViewText(R.id.widget_btn_play, isPlaying ? "⏸" : "▶");
        views.setProgressBar(R.id.widget_progress, 1000, progress, false);
        views.setTextViewText(R.id.widget_time_cur, formatMs(posMs));
        views.setTextViewText(R.id.widget_time_total, formatMs(durMs));

        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(context, 10, openIntent, piFlags);
        views.setOnClickPendingIntent(R.id.widget_text_area, openPi);
        views.setOnClickPendingIntent(R.id.widget_icon, openPi);

        views.setOnClickPendingIntent(R.id.widget_btn_prev, broadcastPi(context, ACTION_WIDGET_PREV, 11, piFlags));
        views.setOnClickPendingIntent(R.id.widget_btn_play, broadcastPi(context, ACTION_WIDGET_PLAY_PAUSE, 12, piFlags));
        views.setOnClickPendingIntent(R.id.widget_btn_next, broadcastPi(context, ACTION_WIDGET_NEXT, 13, piFlags));

        // -10秒 / +10秒 スキップボタン
        views.setOnClickPendingIntent(R.id.widget_btn_rew, broadcastSeekRelPi(context, -10000L, 21, piFlags));
        views.setOnClickPendingIntent(R.id.widget_btn_fwd, broadcastSeekRelPi(context, 10000L, 22, piFlags));

        // 20分割タップシークバー (0%〜95%)
        for (int i = 0; i < SEEK_SEGMENT_IDS.length; i++) {
            views.setOnClickPendingIntent(SEEK_SEGMENT_IDS[i], broadcastSeekPctPi(context, i, piFlags));
        }

        mgr.updateAppWidget(appWidgetId, views);
    }

    private static String formatMs(long ms) {
        if (ms <= 0L) return "0:00";
        long totalSec = ms / 1000L;
        long m = totalSec / 60L;
        long s = totalSec % 60L;
        return String.format(Locale.US, "%d:%02d", m, s);
    }

    private static PendingIntent broadcastPi(Context context, String action, int reqCode, int flags) {
        Intent i = new Intent(context, SingingTimeWidgetProvider.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(context, reqCode, i, flags);
    }

    private static PendingIntent broadcastSeekPctPi(Context context, int index, int flags) {
        Intent i = new Intent(context, SingingTimeWidgetProvider.class);
        i.setAction(ACTION_WIDGET_SEEK_PCT);
        i.setData(Uri.parse("singingtime://widget/seek_pct/" + index));
        i.putExtra("seekIndex", index);
        return PendingIntent.getBroadcast(context, 100 + index, i, flags);
    }

    private static PendingIntent broadcastSeekRelPi(Context context, long deltaMs, int reqCode, int flags) {
        Intent i = new Intent(context, SingingTimeWidgetProvider.class);
        i.setAction(ACTION_WIDGET_SEEK_REL);
        i.setData(Uri.parse("singingtime://widget/seek_rel/" + deltaMs));
        i.putExtra("deltaMs", deltaMs);
        return PendingIntent.getBroadcast(context, reqCode, i, flags);
    }
}
