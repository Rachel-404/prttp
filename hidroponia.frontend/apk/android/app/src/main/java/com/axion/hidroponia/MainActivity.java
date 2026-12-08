package com.axion.hidroponia;

import android.Manifest;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends BridgeActivity {
    private static final int REQ_RECORD_AUDIO = 701;
    private long ultimoBackMs = 0L;
    private volatile boolean descargandoApk = false;

    private void notificarProgresoJs(int pct, String estado, String msg) {
        if (bridge == null || bridge.getWebView() == null) return;
        String safeMsg = msg == null ? "" : msg.replace("\\", "\\\\").replace("'", "\\'");
        String js = "if(window.__axionUpdateProgress){window.__axionUpdateProgress(" + pct + ",'" + estado + "','" + safeMsg + "');}";
        runOnUiThread(() -> bridge.getWebView().evaluateJavascript(js, null));
    }

    public class AxionUpdaterBridge {
        @JavascriptInterface
        public void descargarEInstalar(String apkUrl) {
            if (descargandoApk) {
                notificarProgresoJs(0, "busy", "Ya hay una descarga en curso.");
                return;
            }
            if (apkUrl == null || apkUrl.trim().isEmpty()) {
                notificarProgresoJs(0, "error", "URL de descarga no válida.");
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(() -> {
                    Toast.makeText(
                            MainActivity.this,
                            "Habilita instalar apps desconocidas para AXIÓN - IOT y vuelve a pulsar Actualizar",
                            Toast.LENGTH_LONG
                    ).show();
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } catch (Exception ignored) {
                    }
                });
                notificarProgresoJs(0, "permiso", "Habilita el permiso de instalación de apps y vuelve a intentar.");
                return;
            }

            descargandoApk = true;
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    notificarProgresoJs(5, "descargando", "Conectando con el servidor...");
                    URL url = new URL(apkUrl.trim());
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(12000);
                    conn.setReadTimeout(30000);
                    conn.setInstanceFollowRedirects(true);
                    conn.setRequestProperty("ngrok-skip-browser-warning", "1");
                    conn.connect();

                    int code = conn.getResponseCode();
                    if (code < 200 || code >= 300) {
                        throw new Exception("El servidor respondió HTTP " + code);
                    }

                    long total = conn.getContentLengthLong();
                    File apkFile = new File(getCacheDir(), "axion-update.apk");
                    if (apkFile.exists()) apkFile.delete();

                    try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(apkFile)) {
                        byte[] buf = new byte[16384];
                        long leidos = 0;
                        int n;
                        int ultimoPct = 5;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            leidos += n;
                            if (total > 0) {
                                int pct = (int) Math.min(98, (leidos * 100L) / total);
                                if (pct >= ultimoPct + 3) {
                                    ultimoPct = pct;
                                    notificarProgresoJs(pct, "descargando", "Descargando actualización: " + pct + "%");
                                }
                            }
                        }
                        out.flush();
                    }

                    notificarProgresoJs(100, "instalando", "Abriendo instalador de Android...");
                    Uri apkUri = FileProvider.getUriForFile(
                            MainActivity.this,
                            getPackageName() + ".fileprovider",
                            apkFile
                    );
                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    runOnUiThread(() -> startActivity(installIntent));
                } catch (Exception e) {
                    notificarProgresoJs(0, "error", "Error al descargar: " + e.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                    descargandoApk = false;
                }
            }).start();
        }
    }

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
            webView.addJavascriptInterface(new AxionUpdaterBridge(), "AxionUpdater");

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
