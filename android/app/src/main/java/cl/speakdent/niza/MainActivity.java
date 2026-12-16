package cl.speakdent.niza;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;
import org.json.JSONObject;

/**
 * Cápsula Android de Niza manos libres: una WebView que carga SpeakDent y hace una sola cosa que el navegador no
 * puede: fijar los botones físicos de volumen al volumen multimedia, donde suena la voz de Niza. El resto
 * (conversación, interrupciones, minutos, reglas) es la misma página web de siempre.
 */
public class MainActivity extends Activity {
    private static final String HOST = "speakdent.cl";
    private static final String START_URL = "https://" + HOST + "/?niza=1";
    private static final int MIC_REQUEST = 7;

    private WebView web;
    private PermissionRequest pendingMic;
    private ValueCallback<Uri[]> fileCallback;
    private static final int FILE_REQUEST = 8;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Los botones físicos mueven siempre el volumen multimedia, aunque el micrófono abierto ponga el teléfono en «modo llamada».
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        // La pantalla no se apaga mientras se conversa con Niza.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // La página reconoce la cápsula como «app instalada» (pantalla del micrófono, sesión de la app).
        settings.setUserAgentString(settings.getUserAgentString() + " SpeakDentApp/1");
        installMediaVolumeBridge();
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host != null && (host.equals(HOST) || host.endsWith("." + HOST))) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Subir imágenes y radiografías a la ficha: sin esto la WebView cancela todo selector de archivos.
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST);
                } catch (Exception e) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    for (String resource : request.getResources()) {
                        if (!PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) continue;
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                        } else {
                            pendingMic = request;
                            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MIC_REQUEST);
                        }
                        return;
                    }
                    request.deny();
                });
            }
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl(START_URL);
    }

    // Only the HTTPS main frame of SpeakDent can read or change STREAM_MUSIC.
    private void installMediaVolumeBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(web, "SpeakDentMediaVolume",
            Collections.singleton("https://" + HOST), (view, message, origin, isMainFrame, reply) -> {
                if (!isMainFrame || !("https://" + HOST).equals(origin.toString())) return;
                JSONObject out = new JSONObject();
                try {
                    JSONObject request = new JSONObject(message.getData());
                    out.put("id", request.getInt("id"));
                    AudioManager manager = (AudioManager) getSystemService(AUDIO_SERVICE);
                    int max = manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    int min = android.os.Build.VERSION.SDK_INT >= 28
                        ? manager.getStreamMinVolume(AudioManager.STREAM_MUSIC) : 0;
                    if (max <= min) throw new IllegalStateException("Unavailable volume range");
                    String action = request.getString("action");
                    if ("set".equals(action)) {
                        int percent = request.getInt("percent");
                        if (percent < 0 || percent > 100 || manager.isVolumeFixed())
                            throw new IllegalArgumentException("Volume unavailable");
                        int index = min + Math.round((max - min) * percent / 100f);
                        manager.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0);
                    } else if (!"get".equals(action)) {
                        throw new IllegalArgumentException("Unknown action");
                    }
                    int actual = manager.getStreamVolume(AudioManager.STREAM_MUSIC);
                    out.put("percent", Math.max(0, Math.min(100, Math.round(100f * (actual - min) / (max - min)))));
                    out.put("ok", true);
                } catch (Exception ignored) {
                    try { out.put("ok", false); } catch (Exception ignoredAgain) { }
                }
                reply.postMessage(out.toString());
            });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != MIC_REQUEST || pendingMic == null) return;
        PermissionRequest request = pendingMic;
        pendingMic = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else {
            request.deny();
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != FILE_REQUEST || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileCallback = null;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        web.saveState(state);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
