package com.amaxsilva.aura.player;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.Rational;
import android.os.Handler;
import android.os.Looper;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Aura Player para Android TV, celular e tablet.
 *
 * A interface é a mesma base web da versão LG/webOS (pasta app/ do
 * repositório), empacotada em assets/www pelo script de build, com uma
 * camada responsiva Android (android/web-overlay). O vídeo, porém, NÃO é
 * o <video> do WebView (que recusava TS/MKV e vários codecs): é o player
 * nativo Media3/ExoPlayer atrás do WebView transparente, controlado pela
 * ponte window.AuraAndroid e reportando estado/eventos ao JavaScript, que
 * mantém OSD, progresso, próximo episódio e zapping da base web.
 */
@UnstableApi
public class MainActivity extends Activity {

    private WebView webView;
    private FrameLayout root;
    private PlayerView playerView;
    private ExoPlayer player;
    private DefaultTrackSelector trackSelector;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private volatile boolean inputFocused = false;
    private boolean isTvDevice = false;
    private volatile boolean jsPlayerActive = false;
    private String currentUrl = null;
    private boolean wantPlay = false;
    private boolean sentMeta = false;
    private boolean sentCanPlay = false;
    private float subtitleScale = 1f;
    private boolean subtitleBg = true;
    private volatile boolean pipEntering = false;

    /** Ponte exposta ao JavaScript como window.AuraAndroid. */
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

        @JavascriptInterface
        public boolean canPictureInPicture() {
            return !isTvDevice && Build.VERSION.SDK_INT >= 26 &&
                    getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        }

        @JavascriptInterface
        public boolean isPip() {
            return pipEntering || (Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode());
        }

        @JavascriptInterface
        public void enterPip() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (!canPictureInPicture() || !jsPlayerActive || player == null) return;
                    pipEntering = true;
                    try {
                        PictureInPictureParams params = new PictureInPictureParams.Builder()
                                .setAspectRatio(new Rational(16, 9)).build();
                        if (!enterPictureInPictureMode(params)) pipEntering = false;
                    } catch (RuntimeException unsupported) { pipEntering = false; }
                }
            });
        }

        /** Estado real da tela de reprodução (observado no JS, não no clique). */
        @JavascriptInterface
        public void setPlayerActive(final boolean active) {
            jsPlayerActive = active;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (playerView != null) {
                        playerView.setVisibility(active ? View.VISIBLE : View.GONE);
                    }
                    applyOrientationAndSystemUi();
                }
            });
        }

        // ---- player nativo (Media3) ----
        @JavascriptInterface
        public void playerLoad(final String url) {
            runOnUiThread(new Runnable() {
                @Override public void run() { loadMedia(url); }
            });
        }

        @JavascriptInterface
        public void playerPlay() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    wantPlay = true;
                    if (player != null) player.play();
                }
            });
        }

        @JavascriptInterface
        public void playerPause() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    wantPlay = false;
                    if (player != null) player.pause();
                }
            });
        }

        @JavascriptInterface
        public void playerSeek(final double seconds) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (player != null && seconds >= 0) {
                        player.seekTo((long) (seconds * 1000));
                    }
                }
            });
        }

        @JavascriptInterface
        public void playerStop() {
            runOnUiThread(new Runnable() {
                @Override public void run() { stopMedia(); }
            });
        }

        @JavascriptInterface
        public void playerSelectAudio(final int index) {
            runOnUiThread(new Runnable() {
                @Override public void run() { selectTrack(C.TRACK_TYPE_AUDIO, index); }
            });
        }

        @JavascriptInterface
        public void playerSelectSubtitle(final int index) {
            runOnUiThread(new Runnable() {
                @Override public void run() { selectTrack(C.TRACK_TYPE_TEXT, index); }
            });
        }

        @JavascriptInterface
        public void playerSetSubtitleStyle(final String size, final boolean bg) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    subtitleScale = "pequena".equals(size) ? 0.72f
                            : "grande".equals(size) ? 1.45f : 1f;
                    subtitleBg = bg;
                    applySubtitleStyle();
                }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        isTvDevice = detectTvDevice();
        applyOrientationAndSystemUi();
        getWindow().setBackgroundDrawableResource(android.R.color.black);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        // Player nativo atrás; o WebView transparente desenha OSD/menus.
        playerView = new PlayerView(this);
        playerView.setUseController(false);
        playerView.setBackgroundColor(Color.BLACK);
        playerView.setVisibility(View.GONE);
        root.addView(playerView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.TRANSPARENT);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        initPlayer();

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " AuraPlayerAndroid/2.1.1");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Erros de catálogo são tratados pela interface web.
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage msg) {
                return true;
            }
        });

        webView.addJavascriptInterface(new Bridge(), "AuraAndroid");
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();

        webView.loadUrl("file:///android_asset/www/index.html" + (isTvDevice ? "?tv=1" : ""));
        applyOrientationAndSystemUi();
    }

    // =====================================================================
    // Media3/ExoPlayer
    // =====================================================================
    private void initPlayer() {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent("AuraPlayerAndroid/2.1.1")
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(30000);
        DefaultMediaSourceFactory sources = new DefaultMediaSourceFactory(this)
                .setDataSourceFactory(http);
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);
        trackSelector = new DefaultTrackSelector(this);
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(15000, 60000, 2500, 5000)
                .build();
        player = new ExoPlayer.Builder(this, renderers)
                .setMediaSourceFactory(sources)
                .setTrackSelector(trackSelector)
                .setLoadControl(loadControl)
                .build();
        playerView.setPlayer(player);
        applySubtitleStyle();
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    if (!sentMeta) { sentMeta = true; emit("loadedmetadata"); }
                    if (!sentCanPlay) { sentCanPlay = true; emit("canplay"); }
                    emitTracks();
                } else if (state == Player.STATE_BUFFERING) {
                    emit("waiting");
                } else if (state == Player.STATE_ENDED) {
                    emit("ended");
                }
                emitState(null);
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                emit(isPlaying ? "playing" : "pause");
                emitState(null);
            }

            @Override
            public void onPositionDiscontinuity(Player.PositionInfo oldPos,
                                                Player.PositionInfo newPos, int reason) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) emit("seeked");
                emitState(null);
            }

            @Override
            public void onTracksChanged(Tracks tracks) {
                emitTracks();
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                emitState(error);
                emit("error");
            }
        });
        handler.post(progressTick);
    }

    private final Runnable progressTick = new Runnable() {
        @Override
        public void run() {
            if (player != null && currentUrl != null) {
                emitState(null);
                if (player.isPlaying()) emit("timeupdate");
            }
            handler.postDelayed(this, 500);
        }
    };

    /**
     * Detecta o formato pela extensão do caminho (ignorando query): Xtream
     * entrega live em .m3u8/.ts e VOD em .mp4/.mkv/.avi etc. Sem extensão
     * conhecida, deixa o Media3 farejar o conteúdo (progressivo/HLS/DASH).
     */
    static String mimeForUrl(String url) {
        if (url == null) return null;
        String path = url;
        int q = path.indexOf('?');
        if (q >= 0) path = path.substring(0, q);
        int h = path.indexOf('#');
        if (h >= 0) path = path.substring(0, h);
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".m3u8")) return MimeTypes.APPLICATION_M3U8;
        if (p.endsWith(".mpd")) return MimeTypes.APPLICATION_MPD;
        if (p.endsWith(".ts") || p.endsWith(".m2ts") || p.endsWith(".mts")) return MimeTypes.VIDEO_MP2T;
        if (p.endsWith(".mkv")) return MimeTypes.VIDEO_MATROSKA;
        if (p.endsWith(".mp4") || p.endsWith(".m4v") || p.endsWith(".mov")) return MimeTypes.VIDEO_MP4;
        if (p.endsWith(".webm")) return MimeTypes.VIDEO_WEBM;
        if (p.endsWith(".mp3")) return MimeTypes.AUDIO_MPEG;
        if (p.endsWith(".aac")) return MimeTypes.AUDIO_AAC;
        return null;
    }

    private void loadMedia(String url) {
        if (player == null || url == null || url.length() == 0) return;
        currentUrl = url;
        sentMeta = false;
        sentCanPlay = false;
        MediaItem.Builder b = new MediaItem.Builder().setUri(Uri.parse(url));
        String mime = mimeForUrl(url);
        if (mime != null) b.setMimeType(mime);
        // Live Xtream costuma ser contínuo; o Media3 trata janela ao vivo.
        player.setMediaItem(b.build());
        player.prepare();
        player.setPlayWhenReady(wantPlay);
        if (playerView != null) playerView.setVisibility(View.VISIBLE);
        emitState(null);
    }

    private void stopMedia() {
        currentUrl = null;
        wantPlay = false;
        if (player != null) {
            player.stop();
            player.clearMediaItems();
        }
        if (playerView != null && !jsPlayerActive) playerView.setVisibility(View.GONE);
        emit("stopped"); // Confirma stop/clear antes de liberar a sessão cooperativa.
    }

    private void selectTrack(int type, int index) {
        if (player == null || trackSelector == null) return;
        DefaultTrackSelector.Parameters.Builder b = trackSelector.buildUponParameters();
        if (index < 0) {
            b.setTrackTypeDisabled(type, true);
            b.clearOverridesOfType(type);
        } else {
            List<Tracks.Group> groups = groupsOfType(type);
            int seen = -1;
            for (Tracks.Group g : groups) {
                for (int i = 0; i < g.length; i++) {
                    seen++;
                    if (seen == index && g.isTrackSupported(i)) {
                        b.setTrackTypeDisabled(type, false);
                        b.setOverrideForType(new TrackSelectionOverride(g.getMediaTrackGroup(), i));
                        trackSelector.setParameters(b.build());
                        emitTracks();
                        return;
                    }
                }
            }
            return;
        }
        trackSelector.setParameters(b.build());
        emitTracks();
    }

    private List<Tracks.Group> groupsOfType(int type) {
        List<Tracks.Group> out = new ArrayList<>();
        if (player == null) return out;
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() == type) out.add(g);
        }
        return out;
    }

    private void applySubtitleStyle() {
        if (playerView == null) return;
        SubtitleView sv = playerView.getSubtitleView();
        if (sv == null) return;
        sv.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * subtitleScale);
        sv.setStyle(new CaptionStyleCompat(
                Color.WHITE,
                subtitleBg ? Color.argb(191, 0, 0, 0) : Color.TRANSPARENT,
                Color.TRANSPARENT,
                CaptionStyleCompat.EDGE_TYPE_OUTLINE,
                Color.BLACK,
                null));
    }

    // ---- eventos para o JavaScript (sem URL/credenciais no payload) ----
    private void emit(String type) {
        JSONObject o = stateJson();
        try { o.put("type", type); } catch (Exception ignored) { }
        dispatch(o);
    }

    private void emitState(PlaybackException error) {
        JSONObject o = stateJson();
        try {
            o.put("type", "state");
            if (error != null) {
                o.put("errorCode", mapErrorCode(error.errorCode));
                o.put("errorName", error.getErrorCodeName());
                Throwable cause = error;
                for (int depth = 0; cause != null && depth < 8; depth++, cause = cause.getCause()) {
                    if (cause instanceof DefaultHttpDataSource.InvalidResponseCodeException) {
                        o.put("httpStatus", ((DefaultHttpDataSource.InvalidResponseCodeException) cause).responseCode);
                        break;
                    }
                }
            }
        } catch (Exception ignored) { }
        dispatch(o);
    }

    private JSONObject stateJson() {
        JSONObject o = new JSONObject();
        try {
            long pos = player != null ? Math.max(0, player.getCurrentPosition()) : 0;
            long dur = player != null ? player.getDuration() : C.TIME_UNSET;
            long buf = player != null ? Math.max(0, player.getBufferedPosition()) : 0;
            o.put("position", pos / 1000.0);
            o.put("duration", dur == C.TIME_UNSET || dur < 0 ? JSONObject.NULL : dur / 1000.0);
            o.put("buffered", buf / 1000.0);
            o.put("paused", player == null || !player.isPlaying());
            o.put("seeking", false);
            o.put("ended", player != null && player.getPlaybackState() == Player.STATE_ENDED);
            o.put("live", player != null && player.isCurrentMediaItemLive());
        } catch (Exception ignored) { }
        return o;
    }

    /** Mapeia para os códigos MediaError que a base web já trata (2 rede, 3 decode, 4 formato/fonte). */
    static int mapErrorCode(int c) {
        if (c >= 2000 && c < 3000) return 2;                 // IO / rede / HTTP
        if (c >= 4000 && c < 5000) return 3;                 // decoder / renderer
        return 4;                                            // parsing / fonte / formato
    }

    private void emitTracks() {
        if (player == null) return;
        try {
            JSONObject o = stateJson();
            o.put("type", "tracks");
            o.put("audio", tracksJson(C.TRACK_TYPE_AUDIO));
            o.put("subtitles", tracksJson(C.TRACK_TYPE_TEXT));
            dispatch(o);
        } catch (Exception ignored) { }
    }

    private JSONArray tracksJson(int type) throws Exception {
        JSONArray arr = new JSONArray();
        for (Tracks.Group g : groupsOfType(type)) {
            for (int i = 0; i < g.length; i++) {
                JSONObject t = new JSONObject();
                String label = g.getTrackFormat(i).label;
                String lang = g.getTrackFormat(i).language;
                t.put("label", label != null ? label : "");
                t.put("language", lang != null ? lang : "");
                t.put("selected", g.isTrackSelected(i));
                t.put("supported", g.isTrackSupported(i));
                arr.put(t);
            }
        }
        return arr;
    }

    private void dispatch(final JSONObject o) {
        if (webView == null) return;
        final String js = "window.__AuraNativePlayerEvent && window.__AuraNativePlayerEvent("
                + o.toString() + ");";
        handler.post(new Runnable() {
            @Override public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }
        });
    }

    // =====================================================================
    // Aparelho / orientação / sistema
    // =====================================================================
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

    private void applyOrientationAndSystemUi() {
        if (Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode()) return;
        boolean landscape = isTvDevice || jsPlayerActive;
        boolean wideDevice = getResources().getConfiguration().smallestScreenWidthDp >= 600;
        setRequestedOrientation(landscape
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : (wideDevice ? ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
                              : ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT));
        if (isTvDevice || jsPlayerActive) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (landscape) {
            applyImmersive();
        } else {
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
        boolean pip = !isTvDevice && (pipEntering ||
                (Build.VERSION.SDK_INT >= 26 && isInPictureInPictureMode()));
        if (!pip) {
            if (player != null && player.isPlaying()) player.pause();
            if (webView != null) webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        // PiP continua visível em onPause; onStop significa que saiu da tela.
        if (!isTvDevice && player != null && player.isPlaying()) player.pause();
        super.onStop();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration config) {
        super.onPictureInPictureModeChanged(inPip, config);
        pipEntering = false;
        if (webView != null) webView.setVisibility(inPip ? View.INVISIBLE : View.VISIBLE);
        if (!inPip) applyOrientationAndSystemUi();
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        applyOrientationAndSystemUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        applyOrientationAndSystemUi();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(progressTick);
        if (player != null) {
            player.release();
            player = null;
        }
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void sendJsKey(int jsKeyCode) {
        if (webView == null) return;
        String js = "(function(){var e=new KeyboardEvent('keydown',{key:'',bubbles:true,cancelable:true});"
                + "Object.defineProperty(e,'keyCode',{value:" + jsKeyCode + "});"
                + "Object.defineProperty(e,'which',{value:" + jsKeyCode + "});"
                + "document.dispatchEvent(e);})();";
        webView.evaluateJavascript(js, null);
    }

    private void hideKeyboardAndBlur() {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null && webView != null) {
            imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
        }
        if (webView != null) {
            webView.evaluateJavascript(
                    "if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();",
                    null);
        }
        inputFocused = false;
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() != KeyEvent.ACTION_DOWN) {
            return super.dispatchKeyEvent(event);
        }
        int code = event.getKeyCode();

        if (code == KeyEvent.KEYCODE_BACK) {
            // Com teclado aberto, o primeiro Voltar só fecha o teclado.
            if (inputFocused) {
                hideKeyboardAndBlur();
                return true;
            }
            sendJsKey(27); // Escape: máquina de estados do Voltar no JS Android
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
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: js = 179; break;
            case KeyEvent.KEYCODE_MEDIA_STOP: js = 413; break;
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


