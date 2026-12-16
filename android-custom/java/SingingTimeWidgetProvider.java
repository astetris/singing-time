package com.aste.singingtime;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;

import java.util.Locale;

public class SingingTimeWidgetProvider extends AppWidgetProvider {
    public static final String PREF_NAME = "singing_time_widget_state";
    public static final String ACTION_WIDGET_PREV = "com.aste.singingtime.WIDGET_PREV";
    public static final String ACTION_WIDGET_PLAY_PAUSE = "com.aste.singingtime.WIDGET_PLAY_PAUSE";
    public static final String ACTION_WIDGET_NEXT = "com.aste.singingtime.WIDGET_NEXT";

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

        String cmd = null;
        if (ACTION_WIDGET_PREV.equals(action)) cmd = "prev";
        else if (ACTION_WIDGET_PLAY_PAUSE.equals(action)) cmd = "playPause";
        else if (ACTION_WIDGET_NEXT.equals(action)) cmd = "next";

        if (cmd != null) {
            if (MainActivity.isAlive()) {
                MainActivity.dispatchMediaCommand(cmd);
            } else {
                Intent launch = new Intent(context, MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                context.startActivity(launch);
            }
        }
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
}
