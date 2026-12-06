import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const androidMain = path.resolve(__dirname, "..", "android", "app", "src", "main");
const manifestPath = path.join(androidMain, "AndroidManifest.xml");
const stylesPath = path.join(androidMain, "res", "values", "styles.xml");
const mainActivityPath = path.join(
  androidMain,
  "java",
  "com",
  "axion",
  "hidroponia",
  "MainActivity.java"
);

if (!fs.existsSync(manifestPath)) {
  throw new Error(`No existe ${manifestPath}. Ejecuta primero npx cap add android.`);
}

// 1. Configurar AndroidManifest.xml (Móvil + Android TV + HTTP/HTTPS + Micrófono)
const nuevoManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <!-- Permisos de red y voz para AXIÓN-IOT -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />

    <!-- Opcionales para permitir instalación tanto en Celulares como en Televisores (TCL Android TV / Google TV) -->
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />
    <uses-feature android:name="android.software.leanback" android:required="false" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:banner="@drawable/tv_banner"
        android:supportsRtl="true"
        android:usesCleartextTraffic="true"
        android:theme="@style/AppTheme">

        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:theme="@style/AppTheme.NoActionBarLaunch"
            android:launchMode="singleTask"
            android:exported="true">

            <!-- Lanzador estándar para Celulares / Tablets Android -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>

            <!-- Lanzador oficial para Televisores Android TV / Google TV -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
            </intent-filter>

        </activity>

        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths"></meta-data>
        </provider>
    </application>
</manifest>
`;
fs.writeFileSync(manifestPath, nuevoManifest, "utf8");

// 2. Configurar styles.xml con fondo oscuro #0b1120 sin pantallazo blanco al iniciar
const nuevoStyles = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="colorPrimary">#0B1120</item>
        <item name="colorPrimaryDark">#0B1120</item>
        <item name="colorAccent">#16A34A</item>
        <item name="android:windowBackground">#0B1120</item>
        <item name="android:statusBarColor">#111827</item>
        <item name="android:navigationBarColor">#0B1120</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowBackground">#0B1120</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="windowSplashScreenBackground">#0B1120</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>
`;
fs.writeFileSync(stylesPath, nuevoStyles, "utf8");

// 3. Configurar MainActivity.java:
//    - Detecta Android TV (UiModeManager) y añade marca AxionAndroidTV/1.0 en User-Agent
//    - Solicita permiso nativo RECORD_AUDIO de Android (diálogo de aplicación, no de página web)
//    - Intercepta botón Atrás del control remoto con doble pulsación para salir en el Dashboard
if (fs.existsSync(mainActivityPath)) {
  const nuevoMainActivity = `package com.axion.hidroponia;

import android.Manifest;
import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    private static final int REQ_RECORD_AUDIO = 701;
    private long ultimoBackMs = 0L;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        UiModeManager uiModeManager = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        boolean esTv = uiModeManager != null
                && uiModeManager.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            if (esTv) {
                String ua = settings.getUserAgentString();
                if (ua == null) ua = "";
                if (!ua.contains("AxionAndroidTV")) {
                    settings.setUserAgentString(ua + " AxionAndroidTV/1.0");
                }
            }

            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                != PackageManager.PERMISSION_GRANTED) {
                            ActivityCompat.requestPermissions(
                                    MainActivity.this,
                                    new String[]{Manifest.permission.RECORD_AUDIO},
                                    REQ_RECORD_AUDIO
                            );
                        }
                        request.grant(request.getResources());
                    });
                }
            });
        }

        // Control inteligente del botón Atrás (celular y control remoto de TV)
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null || bridge.getWebView() == null) {
                    finish();
                    return;
                }
                bridge.getWebView().evaluateJavascript(
                        "(window.__axionHandleBack ? window.__axionHandleBack() : 'root')",
                        value -> {
                            if (value != null && value.contains("handled")) {
                                return;
                            }
                            long ahora = System.currentTimeMillis();
                            if (ahora - ultimoBackMs < 2200L) {
                                finish();
                            } else {
                                ultimoBackMs = ahora;
                                Toast.makeText(
                                        MainActivity.this,
                                        "Presiona Atrás otra vez para salir de AXIÓN - IOT",
                                        Toast.LENGTH_SHORT
                                ).show();
                            }
                        }
                );
            }
        });
    }
}
`;
  fs.writeFileSync(mainActivityPath, nuevoMainActivity, "utf8");
}

console.log("OK: AndroidManifest.xml, styles.xml y MainActivity.java configurados.");
