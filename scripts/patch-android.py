import os
import re
import shutil

version_name = os.environ.get('APP_VERSION', '1.0.1')
version_code = int(os.environ.get('BUILD_NUMBER', '1'))
github_owner = os.environ.get('GITHUB_OWNER', '')
github_repo = os.environ.get('GITHUB_REPO', 'singing-time')
admin_pass = os.environ.get('ADMIN_PASSCODE', '1234')
has_keystore = os.path.exists('android/app/release.keystore')

# 1. www/app-config.js へビルドバージョンを反映
config_js = (
    'window.SINGING_TIME_CONFIG = {\n'
    f'  appVersion: "{version_name}",\n'
    f'  versionCode: {version_code},\n'
    f'  githubOwner: "{github_owner}",\n'
    f'  githubRepo: "{github_repo}",\n'
    f'  defaultAdminPasscode: "{admin_pass}"\n'
    '};\n'
)
with open('www/app-config.js', 'w', encoding='utf-8') as f:
    f.write(config_js)

# 2. Javaファイルをコピー
java_dest_dir = 'android/app/src/main/java/com/aste/singingtime'
os.makedirs(java_dest_dir, exist_ok=True)
for fname in os.listdir('android-custom/java'):
    if fname.endswith('.java'):
        shutil.copyfile(os.path.join('android-custom/java', fname), os.path.join(java_dest_dir, fname))

# 3. リソース（アイコン・ウィジェット・通知等）をコピー
res_src = 'android-custom/res'
res_dst = 'android/app/src/main/res'
for root, _, files in os.walk(res_src):
    rel = os.path.relpath(root, res_src)
    target_dir = os.path.join(res_dst, rel)
    os.makedirs(target_dir, exist_ok=True)
    for fn in files:
        shutil.copyfile(os.path.join(root, fn), os.path.join(target_dir, fn))

# 4. AndroidManifest.xml へ権限・共有/開くIntentフィルタ・サービス・ウィジェットを登録
manifest_path = 'android/app/src/main/AndroidManifest.xml'
with open(manifest_path, 'r', encoding='utf-8') as f:
    manifest = f.read()

permissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
]
for perm in permissions:
    if perm not in manifest:
        manifest = manifest.replace('</manifest>', f'    {perm}\n</manifest>')

if 'android:usesCleartextTraffic="true"' not in manifest:
    manifest = manifest.replace('<application', '<application android:usesCleartextTraffic="true"', 1)

# 外部アプリからの「共有」と「アプリで開く」Intentフィルタを MainActivity へ注入
intent_filters_xml = (
    '\n            <intent-filter>\n'
    '                <action android:name="android.intent.action.SEND" />\n'
    '                <category android:name="android.intent.category.DEFAULT" />\n'
    '                <data android:mimeType="audio/*" />\n'
    '                <data android:mimeType="video/*" />\n'
    '                <data android:mimeType="application/zip" />\n'
    '                <data android:mimeType="application/x-zip-compressed" />\n'
    '                <data android:mimeType="application/octet-stream" />\n'
    '                <data android:mimeType="text/plain" />\n'
    '            </intent-filter>\n'
    '            <intent-filter>\n'
    '                <action android:name="android.intent.action.SEND_MULTIPLE" />\n'
    '                <category android:name="android.intent.category.DEFAULT" />\n'
    '                <data android:mimeType="audio/*" />\n'
    '                <data android:mimeType="video/*" />\n'
    '                <data android:mimeType="application/zip" />\n'
    '                <data android:mimeType="application/x-zip-compressed" />\n'
    '                <data android:mimeType="application/octet-stream" />\n'
    '                <data android:mimeType="text/plain" />\n'
    '            </intent-filter>\n'
    '            <intent-filter>\n'
    '                <action android:name="android.intent.action.VIEW" />\n'
    '                <category android:name="android.intent.category.DEFAULT" />\n'
    '                <category android:name="android.intent.category.BROWSABLE" />\n'
    '                <data android:scheme="content" />\n'
    '                <data android:scheme="file" />\n'
    '                <data android:mimeType="audio/*" />\n'
    '                <data android:mimeType="video/*" />\n'
    '                <data android:mimeType="application/zip" />\n'
    '                <data android:mimeType="application/x-zip-compressed" />\n'
    '                <data android:mimeType="application/octet-stream" />\n'
    '            </intent-filter>\n'
)

if 'android.intent.action.SEND' not in manifest:
    act_pos = manifest.find('MainActivity')
    if act_pos != -1:
        close_act = manifest.find('</activity>', act_pos)
        if close_act != -1:
            manifest = manifest[:close_act] + intent_filters_xml + '        ' + manifest[close_act:]

components_xml = (
    '\n        <service\n'
    '            android:name=".MediaPlaybackService"\n'
    '            android:enabled="true"\n'
    '            android:exported="false"\n'
    '            android:foregroundServiceType="mediaPlayback" />\n'
    '\n        <receiver\n'
    '            android:name=".SingingTimeWidgetProvider"\n'
    '            android:exported="true"\n'
    '            android:label="シンギング タイム">\n'
    '            <intent-filter>\n'
    '                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />\n'
    '                <action android:name="com.aste.singingtime.WIDGET_PREV" />\n'
    '                <action android:name="com.aste.singingtime.WIDGET_PLAY_PAUSE" />\n'
    '                <action android:name="com.aste.singingtime.WIDGET_NEXT" />\n'
    '                <action android:name="com.aste.singingtime.WIDGET_SEEK_PCT" />\n'
    '                <action android:name="com.aste.singingtime.WIDGET_SEEK_REL" />\n'
    '            </intent-filter>\n'
    '            <meta-data\n'
    '                android:name="android.appwidget.provider"\n'
    '                android:resource="@xml/singing_time_widget_info" />\n'
    '        </receiver>\n'
)

if 'MediaPlaybackService' not in manifest:
    manifest = manifest.replace('</application>', components_xml + '    </application>', 1)

with open(manifest_path, 'w', encoding='utf-8') as f:
    f.write(manifest)

# 5. android/app/build.gradle にバージョンと固定署名設定を安全に注入
gradle_path = 'android/app/build.gradle'
with open(gradle_path, 'r', encoding='utf-8') as f:
    gradle = f.read()

gradle = re.sub(r'versionCode\s+\d+', f'versionCode {version_code}', gradle)
gradle = re.sub(r'versionName\s+"[^"]+"', f'versionName "{version_name}"', gradle)

if has_keystore and 'signingConfigs' not in gradle:
    gradle = re.sub(
        r'(buildTypes\s*\{\s*release\s*\{)',
        r'\1\n            signingConfig signingConfigs.release',
        gradle,
        count=1,
    )
    signing_block = (
        '    signingConfigs {\n'
        '        release {\n'
        '            storeFile file("release.keystore")\n'
        '            storePassword System.getenv("KEY_STORE_PASSWORD")\n'
        '            keyAlias System.getenv("KEY_ALIAS")\n'
        '            keyPassword System.getenv("KEY_PASSWORD")\n'
        '        }\n'
        '    }\n'
        '    buildTypes {'
    )
    gradle = gradle.replace('buildTypes {', signing_block, 1)

with open(gradle_path, 'w', encoding='utf-8') as f:
    f.write(gradle)

print(f'✅ Androidパッチ適用完了: v{version_name} (code={version_code}, signed={has_keystore})')
