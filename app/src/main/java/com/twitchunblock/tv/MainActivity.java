package com.twitchunblock.tv;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceResponse;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;

import org.json.JSONObject;

public class MainActivity extends Activity {

    private static final float TARGET_CSS_WIDTH = 1920f;
    private static final String SITE_HOST = "twitchunblock-web.pages.dev";
    // tv=webos activa el modo mando de la propia web, incluido "salir" desde la portada.
    private static final String START_URL = "https://" + SITE_HOST + "/?tv=webos";

    private WebView web;
    private String pointerScript = "";

    // Puntero: automático fuera de la web (páginas de Twitch); en la web, solo con OK mantenido.
    private boolean cursorMode = false;
    private boolean okLong = false;
    private boolean okStartedInCursor = false;

    private class Bridge {
        @JavascriptInterface
        public void exit() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            });
        }

        @JavascriptInterface
        public void hover(final double fx, final double fy) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    sendHover((float) fx, (float) fy);
                }
            });
        }

        /** Peticiones de inicio de sesión con código; solo a Twitch. */
        @JavascriptInterface
        public String twitch(String path, String form) {
            int status = 0;
            String body = "";
            if ("device".equals(path) || "token".equals(path)) {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL("https://id.twitch.tv/oauth2/" + path).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                    try (OutputStream out = c.getOutputStream()) {
                        out.write(form.getBytes("UTF-8"));
                    }
                    status = c.getResponseCode();
                    try (InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream()) {
                        body = readAll(in);
                    }
                } catch (Exception e) {
                    status = 0;
                } finally {
                    if (c != null) c.disconnect();
                }
            }
            try {
                return new JSONObject().put("status", status).put("body", body).toString();
            } catch (Exception e) {
                return "{}";
            }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        pointerScript = readAsset("tv.js");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);

        // La web se dibuja en una "pantalla virtual" más grande y se reduce
        // para que quepa: así no se ve con zoom.
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float viewK = Math.max(1f, TARGET_CSS_WIDTH / (dm.widthPixels / dm.density));
        FrameLayout scaledHost = new FrameLayout(this);
        scaledHost.setPivotX(0f);
        scaledHost.setPivotY(0f);
        scaledHost.setScaleX(1f / viewK);
        scaledHost.setScaleY(1f / viewK);
        scaledHost.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(scaledHost, new FrameLayout.LayoutParams(
                Math.round(dm.widthPixels * viewK), Math.round(dm.heightPixels * viewK)));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // User-Agent de escritorio con la misma versión de Chrome que el WebView de la TV.
        String ver = "130";
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/(\\d+)")
                .matcher(WebSettings.getDefaultUserAgent(this));
        if (m.find()) ver = m.group(1);
        s.setUserAgentString("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
                + "Chrome/" + ver + ".0.0.0 Safari/537.36");
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "TVBridge");

        // La web pide /config.js también a través de su "service worker".
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return replaceConfig(request.getUrl());
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return replaceConfig(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("id.twitch.tv".equals(u.getHost()) && "/oauth2/authorize".equals(u.getPath())) {
                    // En vez de la página de Twitch: pantalla con el código.
                    view.evaluateJavascript("window.__tvLogin&&window.__tvLogin()", null);
                    return true;
                }
                String sc = u.getScheme();
                return !("http".equals(sc) || "https".equals(sc));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(pointerScript, null);
                cursorMode = !isSiteUrl(url);
                applyMode();
            }
        });

        web.setWebChromeClient(new WebChromeClient());

        web.requestFocus();
        web.loadUrl(START_URL);
    }

    private static boolean isSiteUrl(String url) {
        return url != null && SITE_HOST.equals(Uri.parse(url).getHost());
    }

    /** Sustituye /config.js de la web por auth.js (inicio de sesión con código). */
    private WebResourceResponse replaceConfig(Uri url) {
        if (!SITE_HOST.equals(url.getHost()) || !"/config.js".equals(url.getPath())) return null;
        try {
            WebResourceResponse r = new WebResourceResponse(
                    "application/javascript", "utf-8", getAssets().open("auth.js"));
            r.setResponseHeaders(Collections.singletonMap("Cache-Control", "no-store"));
            return r;
        } catch (Exception e) {
            return null;
        }
    }

    private boolean onSite() {
        return isSiteUrl(web.getUrl());
    }

    private void applyMode() {
        web.evaluateJavascript("window.__tvCursorMode&&window.__tvCursorMode(" + cursorMode + ")", null);
    }

    /** Mueve el ratón "de verdad" (hover) para los controles que salen al pasar el ratón. */
    private void sendHover(float fx, float fy) {
        MotionEvent.PointerProperties[] pp = { new MotionEvent.PointerProperties() };
        pp[0].id = 0;
        pp[0].toolType = MotionEvent.TOOL_TYPE_MOUSE;
        MotionEvent.PointerCoords[] pc = { new MotionEvent.PointerCoords() };
        pc[0].x = fx * web.getWidth();
        pc[0].y = fy * web.getHeight();
        long now = SystemClock.uptimeMillis();
        MotionEvent ev = MotionEvent.obtain(now, now, MotionEvent.ACTION_HOVER_MOVE, 1, pp, pc,
                0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0);
        web.dispatchGenericMotionEvent(ev);
        ev.recycle();
    }

    /** Envía a la página una tecla "de verdad" con otro código. */
    private boolean sendKey(KeyEvent source, int code) {
        return super.dispatchKeyEvent(new KeyEvent(source.getDownTime(), source.getEventTime(),
                source.getAction(), code, source.getRepeatCount()));
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;

        if (k == KeyEvent.KEYCODE_BACK) {
            if (!down && !e.isCanceled()) goBackInApp();
            return true;
        }

        if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER
                || k == KeyEvent.KEYCODE_NUMPAD_ENTER) {
            if (down) {
                if (e.getRepeatCount() == 0) {
                    okLong = false;
                    okStartedInCursor = cursorMode;
                    if (!okStartedInCursor) return sendKey(e, KeyEvent.KEYCODE_ENTER);
                } else if (!okLong) {
                    // OK mantenido: activar / desactivar el puntero a mano
                    okLong = true;
                    cursorMode = !cursorMode;
                    applyMode();
                }
                return true;
            }
            if (!okStartedInCursor) return sendKey(e, KeyEvent.KEYCODE_ENTER);
            if (!okLong) web.evaluateJavascript("window.__tvCurClick&&window.__tvCurClick()", null);
            return true;
        }

        if (cursorMode) {
            String dir = null;
            if (k == KeyEvent.KEYCODE_DPAD_UP) dir = "up";
            else if (k == KeyEvent.KEYCODE_DPAD_DOWN) dir = "down";
            else if (k == KeyEvent.KEYCODE_DPAD_LEFT) dir = "left";
            else if (k == KeyEvent.KEYCODE_DPAD_RIGHT) dir = "right";
            if (dir != null) {
                if (down) {
                    web.evaluateJavascript("window.__tvCur&&window.__tvCur('" + dir + "',"
                            + e.getRepeatCount() + ")", null);
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(e);
    }

    /** Atrás: en la web lo gestiona ella (recibe "Escape"); fuera, página anterior. */
    private void goBackInApp() {
        if (!onSite()) {
            leavePage();
            return;
        }
        web.evaluateJavascript(
                "(function(){if(window.__tvLoginClose&&window.__tvLoginClose())return 'closed';"
                        + "if(!document.documentElement.classList.contains('tv'))return false;"
                        + "window.webOSSystem={platformBack:function(){TVBridge.exit()}};return true;})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if ("\"closed\"".equals(value)) return;
                        if (!"true".equals(value)) {
                            leavePage();
                            return;
                        }
                        long now = SystemClock.uptimeMillis();
                        web.dispatchKeyEvent(new KeyEvent(now, now,
                                KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ESCAPE, 0));
                        web.dispatchKeyEvent(new KeyEvent(now, now,
                                KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ESCAPE, 0));
                    }
                });
    }

    private void leavePage() {
        if (web.canGoBack()) web.goBack();
        else finish();
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            return readAll(in);
        } catch (Exception e) {
            return "";
        }
    }

    private static String readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toString("UTF-8");
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
