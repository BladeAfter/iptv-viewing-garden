package app.lunyx.play;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import org.json.JSONObject;

public class MainActivity extends Activity {

    private static final String PREFS = "lunyx";
    private static final String KEY_URL = "url";

    // Endereco publico (funciona em qualquer celular, dentro ou fora de casa).
    private static final String DEFAULT_URL = "https://theories-den-carmen-broader.trycloudflare.com";

    // Arquivos publicos com o endereco atual. O primeiro que responder vence.
    private static final String[] CONFIG_URLS = {
            "https://gist.githubusercontent.com/BladeAfter/ef24c7174c2574dd9ed99bbe931f5a84/raw/public-url.json",
            "https://ntfy.sh/lunyx-play-endpoint/json?poll=1&since=all",
            "https://raw.githubusercontent.com/BladeAfter/iptv-viewing-garden/main/deploy/public-url.json"
    };

    private WebView web;
    private FrameLayout root;
    private ProgressBar progress;
    private View errorView;
    private EditText errorUrl;

    private View customView;
    private FrameLayout customContainer;
    private WebChromeClient.CustomViewCallback customCallback;

    private long lastBack = 0L;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(web);

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.rgb(124, 92, 255)));
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        progressParams.gravity = Gravity.TOP;
        progress.setLayoutParams(progressParams);
        root.addView(progress);

        buildErrorView();

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " LunyxPlay/1.0");
        if (Build.VERSION.SDK_INT >= 26) settings.setSafeBrowsingEnabled(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                hideError();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showError();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress >= 100 || newProgress <= 0 ? View.GONE : View.VISIBLE);
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customCallback = callback;
                customContainer = new FrameLayout(MainActivity.this);
                customContainer.setBackgroundColor(Color.BLACK);
                customContainer.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
                customContainer.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
                root.addView(customContainer);
                web.setVisibility(View.GONE);
                progress.setVisibility(View.GONE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                hideSystemBars();
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }
        });

        web.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                showUrlDialog();
                return true;
            }
        });

        hideSystemBars();

        String saved = prefs().getString(KEY_URL, "").trim();
        if (saved.isEmpty()) {
            followPublicUrl(false);
        } else if (isPrivateHost(saved) && !onWifi()) {
            // Endereco de rede local nao serve fora de casa: vai direto no publico.
            followPublicUrl(false);
        } else {
            open(saved);
            refreshIfOffline(saved);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        hideSystemBars();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            root.removeView(web);
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (customView != null) {
                exitFullscreen();
                return true;
            }
            if (web != null && web.canGoBack()) {
                web.goBack();
                return true;
            }
            long now = System.currentTimeMillis();
            if (now - lastBack < 2000L) {
                return super.onKeyDown(keyCode, event);
            }
            lastBack = now;
            Toast.makeText(this, "Toque outra vez para sair", Toast.LENGTH_SHORT).show();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private void exitFullscreen() {
        if (customView == null) return;
        root.removeView(customContainer);
        web.setVisibility(View.VISIBLE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        customView = null;
        customContainer = null;
        WebChromeClient.CustomViewCallback callback = customCallback;
        customCallback = null;
        if (callback != null) callback.onCustomViewHidden();
        hideSystemBars();
    }

    private void open(String raw) {
        String url = raw == null ? "" : raw.trim();
        if (url.isEmpty()) url = DEFAULT_URL;
        if (!url.contains("://")) url = "http://" + url;
        prefs().edit().putString(KEY_URL, url).apply();
        hideError();
        progress.setVisibility(View.VISIBLE);
        progress.setProgress(0);
        web.loadUrl(url);
    }

    private void showUrlDialog() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(prefs().getString(KEY_URL, DEFAULT_URL));
        input.setSelection(input.getText().length());

        FrameLayout wrap = new FrameLayout(this);
        int pad = dp(20);
        wrap.setPadding(pad, dp(8), pad, 0);
        wrap.addView(input, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT));

        new AlertDialog.Builder(this)
                .setTitle("Endereço do servidor")
                .setView(wrap)
                .setPositiveButton("Abrir", (dialog, which) -> open(input.getText().toString()))
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void buildErrorView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(28), dp(28), dp(28), dp(28));
        box.setBackgroundColor(Color.rgb(10, 11, 16));
        box.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        box.setVisibility(View.GONE);

        TextView title = new TextView(this);
        title.setText("Não abriu");
        title.setTextColor(Color.WHITE);
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView hint = new TextView(this);
        hint.setText("Confira se o servidor está ligado. Em outro celular ou fora de casa, use o endereço público.");
        hint.setTextColor(Color.rgb(160, 163, 180));
        hint.setTextSize(13);
        hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hintParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintParams.topMargin = dp(8);
        box.addView(hint, hintParams);

        errorUrl = new EditText(this);
        errorUrl.setSingleLine(true);
        errorUrl.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        errorUrl.setTextColor(Color.WHITE);
        errorUrl.setTextSize(14);
        errorUrl.setBackground(rounded(Color.rgb(22, 24, 32), Color.rgb(48, 52, 68), 14));
        errorUrl.setPadding(dp(14), dp(12), dp(14), dp(12));
        LinearLayout.LayoutParams urlParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        urlParams.topMargin = dp(18);
        box.addView(errorUrl, urlParams);

        Button connect = new Button(this);
        connect.setText("Conectar");
        connect.setAllCaps(false);
        connect.setTextColor(Color.WHITE);
        connect.setTextSize(15);
        connect.setBackground(rounded(Color.rgb(124, 92, 255), Color.rgb(124, 92, 255), 14));
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        buttonParams.topMargin = dp(14);
        connect.setOnClickListener(v -> open(errorUrl.getText().toString()));
        box.addView(connect, buttonParams);

        Button scan = new Button(this);
        scan.setText("Procurar servidor na rede");
        scan.setAllCaps(false);
        scan.setTextColor(Color.rgb(190, 192, 210));
        scan.setTextSize(14);
        scan.setBackground(rounded(Color.rgb(18, 20, 28), Color.rgb(52, 56, 74), 14));
        LinearLayout.LayoutParams scanParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        scanParams.topMargin = dp(10);
        scan.setOnClickListener(v -> discoverServer());
        box.addView(scan, scanParams);

        Button online = new Button(this);
        online.setText("Usar endereço público");
        online.setAllCaps(false);
        online.setTextColor(Color.rgb(190, 192, 210));
        online.setTextSize(14);
        online.setBackground(rounded(Color.rgb(18, 20, 28), Color.rgb(52, 56, 74), 14));
        LinearLayout.LayoutParams onlineParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        onlineParams.topMargin = dp(10);
        online.setOnClickListener(v -> {
            Toast.makeText(this, "Buscando o endereço público...", Toast.LENGTH_SHORT).show();
            followPublicUrl(true);
        });
        box.addView(online, onlineParams);

        root.addView(box);
        errorView = box;
    }

    private boolean onWifi() {
        try {
            ConnectivityManager manager =
                    (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (manager == null) return false;
            NetworkInfo info = manager.getActiveNetworkInfo();
            return info != null && info.isConnected() && info.getType() == ConnectivityManager.TYPE_WIFI;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isPrivateHost(String url) {
        String host = url.replaceFirst("^[a-zA-Z]+://", "");
        int slash = host.indexOf('/');
        if (slash >= 0) host = host.substring(0, slash);
        int colon = host.lastIndexOf(':');
        if (colon > 0) host = host.substring(0, colon);
        return host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("127.")
                || host.startsWith("172.16.") || host.startsWith("172.17.") || host.startsWith("172.18.")
                || host.startsWith("172.19.") || host.endsWith(".local");
    }

    /** Le o endereco publico atual dos arquivos de configuracao. */
    private String fetchConfigUrl() {
        for (String configUrl : CONFIG_URLS) {
            String url = readConfig(configUrl);
            if (url != null) return url;
        }
        return null;
    }

    private String readConfig(String configUrl) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(configUrl).openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(7000);
            connection.setUseCaches(false);
            connection.setRequestProperty("User-Agent", "LunyxPlay/1.3");
            if (connection.getResponseCode() != 200) return null;
            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(connection.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    body.append(line).append('\n');
                    if (body.length() > 8192) break;
                }
            }
            // JSON normal (gist) ou um JSON por linha (ntfy): tenta o corpo inteiro, depois a ultima linha.
            String text = body.toString().replace("\uFEFF", "").trim();
            String url = extractUrl(text);
            if (url == null) {
                String[] lines = text.split("\n");
                url = extractUrl(lines[lines.length - 1].trim());
            }
            if (url == null) return null;
            if (url.endsWith("/")) url = url.substring(0, url.length() - 1);
            return url;
        } catch (Exception err) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String extractUrl(String text) {
        if (text == null || text.isEmpty()) return null;
        try {
            String url;
            if (text.startsWith("{")) {
                JSONObject json = new JSONObject(text);
                url = json.optString("url", "");
                if (url.isEmpty()) url = json.optString("message", "");
                url = url.trim();
            } else if (text.startsWith("http")) {
                url = text.trim();
            } else {
                return null;
            }
            if (url.isEmpty() || !url.startsWith("http")) return null;
            return url;
        } catch (Exception err) {
            return null;
        }
    }

    /** Vai para o endereco publico publicado (funciona fora de casa e em qualquer celular). */
    private void followPublicUrl(boolean announce) {
        new Thread(() -> {
            String url = fetchConfigUrl();
            if (url == null || !probeServer(url)) url = DEFAULT_URL;
            final String target = url;
            final boolean ok = probeServer(target);
            runOnUiThread(() -> {
                open(target);
                if (announce) {
                    Toast.makeText(this, ok ? "Conectado: " + target : "Abrindo " + target, Toast.LENGTH_SHORT).show();
                }
            });
        }).start();
    }

    /** Se o endereco salvo nao responde, busca o publico atual e troca sozinho. */
    private void refreshIfOffline(String saved) {
        new Thread(() -> {
            if (probeServer(saved)) return;
            String url = fetchConfigUrl();
            if (url == null || url.equals(saved) || !probeServer(url)) return;
            runOnUiThread(() -> open(url));
        }).start();
    }

    private String localIpv4() {
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress address : Collections.list(ni.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        return address.getHostAddress();
                    }
                }
            }
        } catch (Exception ignored) {
            /* sem rede */
        }
        return null;
    }

    private boolean probeServer(String base) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base + "/api/health").openConnection();
            connection.setConnectTimeout(450);
            connection.setReadTimeout(900);
            connection.setUseCaches(false);
            if (connection.getResponseCode() != 200) return false;
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[256];
                int read = in.read(buffer);
                if (read <= 0) return false;
                String body = new String(buffer, 0, read, "UTF-8");
                return body.contains("\"ok\":true");
            }
        } catch (Exception err) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void discoverServer() {
        Toast.makeText(this, "Procurando o servidor na rede...", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            String local = localIpv4();
            if (local == null) {
                runOnUiThread(() -> Toast.makeText(this, "Conecte o celular no mesmo Wi-Fi do PC", Toast.LENGTH_LONG).show());
                return;
            }
            String prefix = local.substring(0, local.lastIndexOf('.') + 1);
            ExecutorService pool = Executors.newFixedThreadPool(12);
            AtomicBoolean found = new AtomicBoolean(false);
            List<Future<?>> tasks = new ArrayList<>();
            for (int i = 1; i <= 254; i += 1) {
                final String ip = prefix + i;
                if (ip.equals(local)) continue;
                tasks.add(pool.submit(() -> {
                    if (found.get()) return;
                    String base = "http://" + ip + ":8095";
                    if (probeServer(base) && found.compareAndSet(false, true)) {
                        runOnUiThread(() -> {
                            open(base);
                            Toast.makeText(this, "Servidor encontrado: " + base, Toast.LENGTH_SHORT).show();
                        });
                    }
                }));
            }
            pool.shutdown();
            try {
                pool.awaitTermination(25, TimeUnit.SECONDS);
            } catch (InterruptedException ignored) {
                /* segue */
            }
            for (Future<?> task : tasks) task.cancel(true);
            if (!found.get()) {
                runOnUiThread(() -> Toast.makeText(this, "Nenhum servidor encontrado. Confira se o PC está ligado e na mesma rede.", Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    private void showError() {
        errorUrl.setText(prefs().getString(KEY_URL, DEFAULT_URL));
        errorView.setVisibility(View.VISIBLE);
        progress.setVisibility(View.GONE);
    }

    private void hideError() {
        if (errorView != null) errorView.setVisibility(View.GONE);
    }

    private GradientDrawable rounded(int fill, int stroke, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(radius));
        shape.setStroke(dp(1), stroke);
        return shape;
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
