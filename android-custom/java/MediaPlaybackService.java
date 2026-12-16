package com.aste.singingtime;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

public class MediaPlaybackService extends Service {
    public static final String CHANNEL_ID = "singing_time_playback_ch";
    public static final int NOTIF_ID = 7001;

    public static final String ACTION_UPDATE = "com.aste.singingtime.ACTION_UPDATE";
    public static final String ACTION_CMD_PREV = "com.aste.singingtime.CMD_PREV";
    public static final String ACTION_CMD_PLAY_PAUSE = "com.aste.singingtime.CMD_PLAY_PAUSE";
    public static final String ACTION_CMD_NEXT = "com.aste.singingtime.CMD_NEXT";
    public static final String ACTION_CMD_STOP = "com.aste.singingtime.CMD_STOP";

    public static volatile boolean isPlayingNow = false;
    private static volatile MediaPlaybackService activeInstance;

    private String currentTitle = "シンギング タイム";
    private String currentSub = "バックグラウンド再生待機中";
    private long currentPositionMs = 0L;
    private long currentDurationMs = 0L;
    private float currentPlaybackRate = 1.0f;

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private boolean noisyRegistered = false;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                MainActivity.dispatchMediaCommand("pause");
            }
        }
    };

    public static void syncPositionLight(long posMs, long durMs, boolean playing) {
        MediaPlaybackService svc = activeInstance;
        if (svc == null) return;
        svc.currentPositionMs = Math.max(0L, posMs);
        if (durMs >= 0L) svc.currentDurationMs = durMs;
        isPlayingNow = playing;
        svc.updateMediaSessionStateOnly();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        createChannel();

        mediaSession = new MediaSession(this, "SingingTimeMediaSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                MainActivity.dispatchMediaCommand("play");
            }

            @Override
            public void onPause() {
                MainActivity.dispatchMediaCommand("pause");
            }

            @Override
            public void onSkipToNext() {
                MainActivity.dispatchMediaCommand("next");
            }

            @Override
            public void onSkipToPrevious() {
                MainActivity.dispatchMediaCommand("prev");
            }

            @Override
            public void onSeekTo(long pos) {
                currentPositionMs = Math.max(0L, pos);
                updateMediaSessionStateOnly();
                MainActivity.dispatchSeekMs(currentPositionMs);
            }

            @Override
            public void onStop() {
                MainActivity.dispatchMediaCommand("pause");
            }
        });
        mediaSession.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SingingTime::BgPlaybackLock");
            wakeLock.setReferenceCounted(false);
        }
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(noisyReceiver, filter);
        }
        noisyRegistered = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_STICKY;
        String action = intent.getAction();

        if (ACTION_CMD_PREV.equals(action)) {
            MainActivity.dispatchMediaCommand("prev");
            return START_STICKY;
        } else if (ACTION_CMD_PLAY_PAUSE.equals(action)) {
            MainActivity.dispatchMediaCommand("playPause");
            return START_STICKY;
        } else if (ACTION_CMD_NEXT.equals(action)) {
            MainActivity.dispatchMediaCommand("next");
            return START_STICKY;
        } else if (ACTION_CMD_STOP.equals(action)) {
            isPlayingNow = false;
            releaseWakeLock();
            MainActivity.dispatchMediaCommand("pause");
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent.hasExtra("title")) currentTitle = intent.getStringExtra("title");
        if (intent.hasExtra("sub")) currentSub = intent.getStringExtra("sub");
        isPlayingNow = intent.getBooleanExtra("isPlaying", isPlayingNow);
        if (intent.hasExtra("positionMs")) currentPositionMs = Math.max(0L, intent.getLongExtra("positionMs", 0L));
        if (intent.hasExtra("durationMs")) currentDurationMs = Math.max(0L, intent.getLongExtra("durationMs", 0L));
        if (intent.hasExtra("playbackRate")) {
            float rate = intent.getFloatExtra("playbackRate", 1.0f);
            currentPlaybackRate = rate > 0.1f ? rate : 1.0f;
        }

        if (isPlayingNow) {
            acquireWakeLock();
        } else {
            releaseWakeLock();
        }

        updateMediaSessionMetadataAndState();

        Notification notif = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Exception e) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, notif);
        }

        return START_STICKY;
    }

    private void updateMediaSessionMetadataAndState() {
        if (mediaSession == null) return;
        String safeTitle = currentTitle != null ? currentTitle : "シンギング タイム";
        String safeSub = currentSub != null ? currentSub : "Singing Time";
        Bitmap albumArt = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, safeTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, safeSub)
                .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, albumArt);
        if (currentDurationMs > 0L) {
            meta.putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs);
        } else {
            meta.putLong(MediaMetadata.METADATA_KEY_DURATION, -1L);
        }
        mediaSession.setMetadata(meta.build());
        updateMediaSessionStateOnly();
    }

    private void updateMediaSessionStateOnly() {
        if (mediaSession == null) return;
        long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_STOP;
        if (currentDurationMs > 0L) {
            actions |= PlaybackState.ACTION_SEEK_TO;
        }
        int pbState = isPlayingNow ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        float speed = isPlayingNow ? currentPlaybackRate : 0.0f;

        PlaybackState state = new PlaybackState.Builder()
                .setActions(actions)
                .setState(pbState, Math.max(0L, currentPositionMs), speed)
                .build();
        mediaSession.setPlaybackState(state);
    }

    private Notification buildNotification() {
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        PendingIntent prevPi = servicePendingIntent(ACTION_CMD_PREV, 1, piFlags);
        PendingIntent playPi = servicePendingIntent(ACTION_CMD_PLAY_PAUSE, 2, piFlags);
        PendingIntent nextPi = servicePendingIntent(ACTION_CMD_NEXT, 3, piFlags);

        Bitmap largeIcon = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
        String safeTitle = currentTitle != null ? currentTitle : "シンギング タイム";
        String safeSub = currentSub != null ? currentSub : (isPlayingNow ? "再生中" : "一時停止中");
        String playLabel = isPlayingNow ? "一時停止" : "再生";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Action prevAction = new Notification.Action.Builder(
                    Icon.createWithResource(this, R.drawable.ic_media_prev), "前へ", prevPi).build();
            Notification.Action playAction = new Notification.Action.Builder(
                    Icon.createWithResource(this, isPlayingNow ? R.drawable.ic_media_pause : R.drawable.ic_media_play),
                    playLabel, playPi).build();
            Notification.Action nextAction = new Notification.Action.Builder(
                    Icon.createWithResource(this, R.drawable.ic_media_next), "次へ", nextPi).build();

            Notification.MediaStyle style = new Notification.MediaStyle()
                    .setShowActionsInCompactView(0, 1, 2);
            if (mediaSession != null) {
                style.setMediaSession(mediaSession.getSessionToken());
            }

            return new Notification.Builder(this, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_music)
                    .setLargeIcon(largeIcon)
                    .setContentTitle(safeTitle)
                    .setContentText(safeSub)
                    .setContentIntent(contentPi)
                    .setOngoing(isPlayingNow)
                    .setOnlyAlertOnce(true)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .addAction(prevAction)
                    .addAction(playAction)
                    .addAction(nextAction)
                    .setStyle(style)
                    .build();
        }

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_music)
                .setLargeIcon(largeIcon)
                .setContentTitle(safeTitle)
                .setContentText(safeSub)
                .setContentIntent(contentPi)
                .setOngoing(isPlayingNow)
                .setOnlyAlertOnce(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .addAction(R.drawable.ic_media_prev, "前へ", prevPi)
                .addAction(isPlayingNow ? R.drawable.ic_media_pause : R.drawable.ic_media_play, playLabel, playPi)
                .addAction(R.drawable.ic_media_next, "次へ", nextPi)
                .build();
    }

    private PendingIntent servicePendingIntent(String action, int reqCode, int flags) {
        Intent i = new Intent(this, MediaPlaybackService.class);
        i.setAction(action);
        return PendingIntent.getService(this, reqCode, i, flags);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "音楽再生コントロール",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("バックグラウンド連続再生のメディアコントロールとシークバー");
            ch.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        activeInstance = null;
        isPlayingNow = false;
        releaseWakeLock();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {}
            mediaSession = null;
        }
        if (noisyRegistered) {
            try { unregisterReceiver(noisyReceiver); } catch (Exception ignored) {}
            noisyRegistered = false;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
