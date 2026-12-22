package app.hexhaven.game;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Shows the online game full screen, with a loading screen, sharing, invite links and a proper back button. */
public class MainActivity extends Activity {
    private static final String HOME = "https://" + BuildConfig.GAME_HOST + "/";
    /** The oldest browser engine that can run the game (it needs import maps). */
    private static final int MIN_ENGINE = 89;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private View loading;
    private TextView message;
    private ProgressBar spinner;
    private Button retry;

    private String target = HOME;
    private volatile int attempt;          // goes up with every new loading round, so an old one can't interfere
    private boolean pageFailed;
    private long lastBack;
    private long lastCrash;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundResource(R.color.sea);
        setContentView(root);
        keepClearOfSystemBars();
        addWebView();
        addLoadingScreen();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        fullScreenSideways(getResources().getConfiguration());
        target = targetOf(getIntent());
        load();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getData() == null) return; // opened from the launcher again: keep the game as it is
        target = targetOf(intent);
        load();
    }

    /** An invite link opens its room; anything else opens the start page (which rejoins your last game). */
    static String targetOf(Intent intent) {
        Uri link = intent == null ? null : intent.getData();
        if (link == null || !link.isHierarchical() || !isGame(link)) return HOME;
        String room = link.getQueryParameter("room");
        return room != null && room.matches("[A-Za-z]{5}") ? HOME + "?room=" + room.toUpperCase(java.util.Locale.ROOT) : HOME;
    }

    private static boolean isGame(Uri uri) {
        return "https".equals(uri.getScheme()) && BuildConfig.GAME_HOST.equalsIgnoreCase(uri.getHost());
    }

    // ------------------------------------------------------------------ loading

    /** Waits until the server really answers (the free host sleeps when idle), then opens the game. */
    private void load() {
        final int mine = ++attempt;
        final long start = SystemClock.elapsedRealtime();
        if (engineVersion() < MIN_ENGINE) { showLoading(R.string.old_webview, false, true); return; }
        showLoading(R.string.loading, true, false);
        new Thread(() -> {
            while (mine == attempt) {
                int answer = askServer();
                if (answer == 200) { ui.post(() -> { if (mine == attempt) { pageFailed = false; web.loadUrl(target); } }); return; }
                final boolean offline = answer < 0;
                if (offline || SystemClock.elapsedRealtime() - start > 2500) {
                    ui.post(() -> { if (mine == attempt) showLoading(offline ? R.string.offline : R.string.waking, true, offline); });
                }
                SystemClock.sleep(2000);
            }
        }, "wake-server").start();
        ui.postDelayed(() -> { if (mine == attempt && loading.getVisibility() == View.VISIBLE && message.getTag().equals(R.string.loading)) showLoading(R.string.waking, true, false); }, 4000);
    }

    /** 200 when the game server itself answers, another number while it is starting, -1 without a connection. */
    private static int askServer() {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(HOME + "health").openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(70000);
            c.setUseCaches(false);
            int code = c.getResponseCode();
            if (code != 200) return code;
            byte[] b = new byte[8];
            int n;
            try (InputStream in = c.getInputStream()) { n = in.read(b); }
            // the host shows its own "starting" page with code 200, so check that this is our answer
            return n == 2 && b[0] == 'o' && b[1] == 'k' ? 200 : 503;
        } catch (java.net.SocketTimeoutException e) {
            return 504;
        } catch (IOException e) {
            return -1;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static int engineVersion() {
        android.content.pm.PackageInfo p = WebView.getCurrentWebViewPackage();
        if (p == null || p.versionName == null) return 0;
        try { return Integer.parseInt(p.versionName.split("\\.")[0]); } catch (NumberFormatException e) { return MIN_ENGINE; }
    }

    private void showLoading(int text, boolean busy, boolean canRetry) {
        message.setText(text);
        message.setTag(text);
        spinner.setVisibility(busy ? View.VISIBLE : View.GONE);
        retry.setVisibility(canRetry ? View.VISIBLE : View.GONE);
        loading.setAlpha(1);
        loading.setVisibility(View.VISIBLE);
    }

    private void hideLoading() {
        loading.animate().alpha(0).setDuration(200).withEndAction(() -> { if (loading.getAlpha() == 0) loading.setVisibility(View.GONE); }).start();
    }

    private void addLoadingScreen() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(32), dp(24), dp(32), dp(24));
        box.setBackgroundResource(R.color.sea);
        box.setClickable(true);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        box.addView(logo, new LinearLayout.LayoutParams(dp(112), dp(112)));

        TextView name = new TextView(this);
        name.setText(R.string.app_name);
        name.setTextColor(Color.WHITE);
        name.setTextSize(28);
        name.setTypeface(null, android.graphics.Typeface.BOLD);
        name.setPadding(0, dp(8), 0, dp(16));
        box.addView(name, wrap());

        spinner = new ProgressBar(this);
        box.addView(spinner, new LinearLayout.LayoutParams(dp(40), dp(40)));

        message = new TextView(this);
        message.setTextColor(0xFFD5E6EE);
        message.setTextSize(15);
        message.setGravity(Gravity.CENTER);
        message.setPadding(0, dp(16), 0, dp(16));
        box.addView(message, wrap());

        retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener((v) -> load());
        box.addView(retry, wrap());

        loading = box;
        root.addView(box, fill());
    }

    // ------------------------------------------------------------------ the game page

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"}) // only our own https page is ever shown in here
    private void addWebView() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.sea));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // your name and seat
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100); // the board layout has its own sizes
        web.addJavascriptInterface(new Bridge(), "HexhavenApp");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView v, String url, String text, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(text)
                        .setPositiveButton(R.string.yes, (d, w) -> result.confirm())
                        .setNegativeButton(R.string.cancel, (d, w) -> result.cancel())
                        .setOnCancelListener((d) -> result.cancel()).show();
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (isGame(r.getUrl())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException ignored) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) failed(); }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) failed(); }
            @Override public void onPageFinished(WebView v, String url) { if (!pageFailed && url.startsWith(HOME)) hideLoading(); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // Android closed the page to free memory: start it again instead of closing the app
                root.removeView(web);
                web.destroy();
                addWebView();
                root.bringChildToFront(loading);
                target = HOME;
                long now = SystemClock.elapsedRealtime();
                boolean again = lastCrash != 0 && now - lastCrash < 90000;
                lastCrash = now;
                if (again) { attempt++; showLoading(R.string.old_webview, false, true); } else load();
                return true;
            }
        });
        root.addView(web, 0, fill());
    }

    private void failed() {
        pageFailed = true;
        final int mine = attempt;
        showLoading(R.string.offline, true, true);
        ui.postDelayed(() -> { if (mine == attempt) load(); }, 2000);
    }

    /** What the web page may ask the app to do. */
    private class Bridge {
        /** The web page can't open Android's share menu by itself. */
        @JavascriptInterface public void share(String text) {
            ui.post(() -> startActivity(Intent.createChooser(
                    new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), getString(R.string.invite))));
        }

        /** Keeps the screen on while you are in a game. */
        @JavascriptInterface public void keepAwake(boolean on) {
            ui.post(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    // ------------------------------------------------------------------ back button

    /** Back first closes an open panel in the game; otherwise a second press leaves the app (your seat stays). */
    private void goBack() {
        if (loading.getVisibility() == View.VISIBLE) { moveTaskToBack(true); return; }
        web.evaluateJavascript("!!(window.hexhavenBack && window.hexhavenBack())", (used) -> {
            if ("true".equals(used)) return;
            long now = SystemClock.elapsedRealtime();
            if (now - lastBack < 2500) { moveTaskToBack(true); return; }
            lastBack = now;
            Toast.makeText(this, R.string.back_again, Toast.LENGTH_SHORT).show();
        });
    }

    @SuppressLint("GestureBackNavigation") // used below Android 13; newer versions use the callback above
    @Override
    public void onBackPressed() { goBack(); }

    // ------------------------------------------------------------------ screen edges

    /** Keeps the game clear of the status bar, camera cut-out, navigation bar and keyboard. */
    private void keepClearOfSystemBars() {
        if (Build.VERSION.SDK_INT < 30) return; // older versions already lay the app out between the bars
        getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    /** A sideways phone is not tall, so the system bars get out of the way there. */
    private void fullScreenSideways(Configuration c) {
        if (Build.VERSION.SDK_INT < 30) return;
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars == null) return;
        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (c.orientation == Configuration.ORIENTATION_LANDSCAPE && c.screenHeightDp < 500) bars.hide(WindowInsets.Type.systemBars());
        else bars.show(WindowInsets.Type.systemBars());
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        fullScreenSideways(c);
    }

    // ------------------------------------------------------------------ life cycle

    @Override protected void onStart() { super.onStart(); web.onResume(); }
    @Override protected void onStop() { super.onStop(); web.onPause(); }

    @Override
    protected void onDestroy() {
        attempt++;
        ui.removeCallbacksAndMessages(null);
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private static ViewGroup.LayoutParams fill() { return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT); }
    private static LinearLayout.LayoutParams wrap() { return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); }
}
