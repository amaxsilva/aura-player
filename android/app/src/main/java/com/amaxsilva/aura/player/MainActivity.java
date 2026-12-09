package com.amaxsilva.aura.player;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.view.InputDevice;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Aura Player para Android TV, celular e tablet.
 *
 * A interface é a mesma base web da versão LG/webOS (pasta app/ do
 * repositório), empacotada em assets/www pelo script de build, com uma
 * camada responsiva Android (android/web-overlay). Esta Activity cuida de:
 * WebView em tela cheia imersiva, localStorage, autoplay de vídeo, HTTP do
 * servidor do próprio usuário, botão Voltar e teclas do controle remoto
 * (D-pad, mídia, canal, números) traduzidas para os códigos que o app web
 * já entende.
 */
public class MainActivity extends Activity {

    private WebView webView;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private volatile boolean inputFocused = false;
    private boolean isTvDevice = false;
    private volatile boolean jsPlayerActive = false;

    /** Ponte mínima exposta ao JavaScript como window.AuraAndroid. */
    public class Bridge {
        @JavascriptInterface
        public void exit() {
            runOnUiThread(new Runnable() {
                @Override public void run() { finish(); }
            });
        }

        @JavascriptInterface
        public void setInputFocused(final boolean focused) {
            inputFocused = focused;
        }

        @JavascriptInterface
        public boolean isTv() {
            return isTvDevice;
        }

        /** Estado real da tela de reprodução (observado no JS, não no clique). */
        @JavascriptInterface
        public void setPlayerActive(final boolean active) {
            jsPlayerActive = active;
            runOnUiThread(new Runnable() {
                @Override public void run() { applyOrientationAndSystemUi(); }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        isTvDevice = detectTvDevice();
        // Decide antes de desenhar: TV nasce landscape, celular/tablet portrait.
        applyOrientationAndSystemUi();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setBackgroundDrawableResource(android.R.color.black);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#07090e"));
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // localStorage (credenciais só no aparelho, favoritos, progresso)
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // autoplay como na TV
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(false);           // viewport = largura real do aparelho (responsivo)
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        // O servidor é do próprio usuário e muitas vezes só oferece HTTP.
        // O app já avisa na tela de login quando a URL é HTTP sem criptografia.
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " AuraPlayerAndroid/2.0.1");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Tudo fica dentro do app; links externos não abrem navegador.
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Erros de rede do catálogo/stream são tratados pela interface web.
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage msg) {
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                root.addView(customView, new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT));
                webView.setVisibility(View.GONE);
                applyOrientationAndSystemUi();
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                webView.setVisibility(View.VISIBLE);
                if (customViewCallback != null) customViewCallback.onCustomViewHidden();
                customViewCallback = null;
                applyOrientationAndSystemUi();
            }
        });

        webView.addJavascriptInterface(new Bridge(), "AuraAndroid");
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();

        webView.loadUrl("file:///android_asset/www/index.html" + (isTvDevice ? "?tv=1" : ""));
        applyOrientationAndSystemUi();
    }

    /**
     * TV de verdade ou TV Box: UiMode television, Leanback ou feature de TV.
     * Heurística segura p/ TV Box sem Leanback: sem touchscreen E com D-pad
     * (celular comum tem touchscreen, então nunca cai aqui).
     */
    private boolean detectTvDevice() {
        PackageManager pm = getPackageManager();
        UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        if (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return true;
        if (pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) return true;
        if (pm.hasSystemFeature("android.hardware.type.television")) return true;
        boolean touch = pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)
                || pm.hasSystemFeature(PackageManager.FEATURE_FAKETOUCH);
        if (!touch) {
            int[] ids = InputDevice.getDeviceIds();
            for (int id : ids) {
                InputDevice d = InputDevice.getDevice(id);
                if (d != null && (d.getSources() & InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean playerActive() {
        return jsPlayerActive || customView != null;
    }

    /**
     * Regra de orientação: TV/TV Box sempre landscape; celular/tablet
     * portrait na navegação/login e landscape só com o player ativo.
     * configChanges no manifesto evita recriar a Activity/WebView na rotação.
     */
    private void applyOrientationAndSystemUi() {
        boolean landscape = isTvDevice || playerActive();
        setRequestedOrientation(landscape
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
        if (landscape) {
            applyImmersive();
        } else {
            // Portrait: barras do sistema visíveis p/ teclado/login confortáveis.
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    private void applyImmersive() {
        View decor = getWindow().getDecorView();
        int flags = View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
        decor.setSystemUiVisibility(flags);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyOrientationAndSystemUi();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        applyOrientationAndSystemUi();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /** Envia um keydown sintético com o keyCode que o app web espera. */
    private void sendJsKey(int jsKeyCode) {
        if (webView == null) return;
        String js = "(function(){var e=new KeyboardEvent('keydown',{key:'',bubbles:true,cancelable:true});"
                + "Object.defineProperty(e,'keyCode',{value:" + jsKeyCode + "});"
                + "Object.defineProperty(e,'which',{value:" + jsKeyCode + "});"
                + "document.dispatchEvent(e);})();";
        webView.evaluateJavascript(js, null);
    }

    /**
     * Traduz teclas Android (controle remoto / D-pad / mídia) para os códigos
     * usados pela base web (setas 37-40, Enter 13, Voltar via Escape 27,
     * mídia 415/19/179/413/417/412, canal 33/34, números 48-57, vermelho 403).
     * Com um campo de texto focado, só o Voltar é interceptado, para o teclado
     * virtual e a digitação funcionarem normalmente no celular/tablet.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() != KeyEvent.ACTION_DOWN) {
            return super.dispatchKeyEvent(event);
        }
        int code = event.getKeyCode();

        if (code == KeyEvent.KEYCODE_BACK) {
            if (customView != null) {
                // Sai do vídeo em tela cheia do WebView antes de voltar no app.
                root.removeView(customView);
                customView = null;
                webView.setVisibility(View.VISIBLE);
                if (customViewCallback != null) customViewCallback.onCustomViewHidden();
                customViewCallback = null;
                applyOrientationAndSystemUi();
                return true;
            }
            sendJsKey(27); // Escape = Voltar no app (fecha player/modal, pergunta sair na raiz)
            return true;
        }

        if (inputFocused) {
            return super.dispatchKeyEvent(event);
        }

        int js = -1;
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_LEFT: js = 37; break;
            case KeyEvent.KEYCODE_DPAD_UP: js = 38; break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: js = 39; break;
            case KeyEvent.KEYCODE_DPAD_DOWN: js = 40; break;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER: js = 13; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY: js = 415; break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: js = 19; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_STOP: js = (code == KeyEvent.KEYCODE_MEDIA_STOP) ? 413 : 179; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_MEDIA_NEXT: js = 417; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: js = 412; break;
            case KeyEvent.KEYCODE_CHANNEL_UP:
            case KeyEvent.KEYCODE_PAGE_UP: js = 33; break;
            case KeyEvent.KEYCODE_CHANNEL_DOWN:
            case KeyEvent.KEYCODE_PAGE_DOWN: js = 34; break;
            case KeyEvent.KEYCODE_PROG_RED: js = 403; break;
            case KeyEvent.KEYCODE_PROG_GREEN: js = 404; break;
            case KeyEvent.KEYCODE_PROG_YELLOW: js = 405; break;
            case KeyEvent.KEYCODE_PROG_BLUE: js = 406; break;
            default:
                if (code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) {
                    js = 48 + (code - KeyEvent.KEYCODE_0);
                } else if (code >= KeyEvent.KEYCODE_NUMPAD_0 && code <= KeyEvent.KEYCODE_NUMPAD_9) {
                    js = 48 + (code - KeyEvent.KEYCODE_NUMPAD_0);
                }
                break;
        }
        if (js >= 0) {
            sendJsKey(js);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
