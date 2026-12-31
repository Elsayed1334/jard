package com.elsayed1334.jard;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.util.List;

public class MainActivity extends Activity {

    private static final String START_URL = "https://jard.itqan-ifrs.com/";
    private static final String VERSION = "1.1.1";
    private static final int REQ_FILE = 1001;
    private static final int REQ_CAM = 1002;
    private static final int REQ_STORAGE = 1003;

    private WebView web;
    private LinearLayout loadingBox;
    private TextView loadingText;
    private Button retryBtn;
    private boolean mainLoaded;
    private ValueCallback<Uri[]> pendingFiles;
    private PermissionRequest pendingPerm;
    private String pendingJs;

    /* keeps the site's blob downloads and window.print working inside the app */
    private static final String SHIM =
        "(function(){if(window.__jardShim){return;}window.__jardShim=1;"
        + "window.print=function(){try{Android.printPage();}catch(e){}};"
        + "try{var oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){"
        + "if(this.href&&this.href.indexOf('blob:')===0&&this.hasAttribute('download')){"
        + "var name=this.getAttribute('download')||'jard-file';"
        + "fetch(this.href).then(function(r){return r.blob();}).then(function(b){var fr=new FileReader();"
        + "fr.onload=function(){var s=String(fr.result);var i=s.indexOf(',');"
        + "Android.saveFile(name,b.type||'application/octet-stream',s.substring(i+1));};fr.readAsDataURL(b);}).catch(function(){});return;}"
        + "return oc.apply(this,arguments);};}catch(e){}"
        + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;"
        + "if(a&&a.href&&a.href.indexOf('blob:')===0){e.preventDefault();var name=a.getAttribute('download')||'jard-file';"
        + "fetch(a.href).then(function(r){return r.blob();}).then(function(b){var fr=new FileReader();"
        + "fr.onload=function(){var s=String(fr.result);var i=s.indexOf(',');"
        + "Android.saveFile(name,b.type||'application/octet-stream',s.substring(i+1));};fr.readAsDataURL(b);}).catch(function(){});}},true);})();";

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        loadingBox = new LinearLayout(this);
        loadingBox.setOrientation(LinearLayout.VERTICAL);
        loadingBox.setGravity(Gravity.CENTER);
        loadingBox.setBackgroundColor(Color.WHITE);
        ProgressBar bar = new ProgressBar(this);
        loadingText = new TextView(this);
        loadingText.setText("جارٍ تحميل جرد…");
        loadingText.setTextColor(Color.parseColor("#0B1F3A"));
        loadingText.setGravity(Gravity.CENTER);
        loadingText.setPadding(0, 24, 0, 0);
        retryBtn = new Button(this);
        retryBtn.setText("إعادة المحاولة");
        retryBtn.setVisibility(View.GONE);
        retryBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                loadingText.setText("جارٍ تحميل جرد…");
                retryBtn.setVisibility(View.GONE);
                web.loadUrl(START_URL);
            }
        });
        loadingBox.addView(bar);
        loadingBox.addView(loadingText);
        loadingBox.addView(retryBtn);
        root.addView(loadingBox, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " JardApp/" + VERSION);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "JardApp");
        web.addJavascriptInterface(new Bridge(), "Android");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request != null && request.isForMainFrame()) showLoadError();
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                /* API < 23 fires this for subresources too: only the main page failing counts */
                if (!mainLoaded && failingUrl != null && failingUrl.startsWith(START_URL)) showLoadError();
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                mainLoaded = false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                mainLoaded = true;
                if (loadingBox != null) loadingBox.setVisibility(View.GONE);
                view.evaluateJavascript(SHIM, null);
                if (pendingJs != null) {
                    String js = pendingJs;
                    pendingJs = null;
                    view.evaluateJavascript(js, null);
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        boolean wantsCamera = false;
                        for (String r : request.getResources()) {
                            if ("android.webkit.resource.VIDEO_CAPTURE".equals(r)) wantsCamera = true;
                        }
                        if (wantsCamera && Build.VERSION.SDK_INT >= 23
                                && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                            pendingPerm = request;
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM);
                            return;
                        }
                        request.grant(request.getResources());
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                pendingPerm = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = cb;
                try {
                    Intent i = params.createIntent();
                    startActivityForResult(i, REQ_FILE);
                    return true;
                } catch (Exception e) {
                    pendingFiles = null;
                    return false;
                }
            }
        });

        if (Build.VERSION.SDK_INT >= 23 && Build.VERSION.SDK_INT <= 28
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
        }

        if (savedInstanceState == null) {
            web.loadUrl(START_URL);
        } else {
            web.restoreState(savedInstanceState);
        }
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /* ---------------- url routing ---------------- */

    private boolean handleUrl(Uri u) {
        if (u == null) return false;
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
        if (scheme.equals("jardapp")) {
            handleIntent(new Intent(Intent.ACTION_VIEW, u));
            return true;
        }
        if (scheme.equals("http") || scheme.equals("https")) {
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase();
            if (host.equals("itqan-ifrs.com") || host.endsWith(".itqan-ifrs.com")) return false;
            openExternal(u.toString());
            return true;
        }
        if (scheme.equals("blob") || scheme.equals("data") || scheme.equals("about")
                || scheme.equals("javascript") || scheme.equals("file") || scheme.equals("content")) {
            return false;
        }
        openExternal(u.toString());
        return true;
    }

    /* Google OAuth must run in a real browser: WebView gets a 400/disallowed_useragent */
    private void openExternal(final String url) {
        if (url == null || url.length() == 0) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    i.addCategory(Intent.CATEGORY_BROWSABLE);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    PackageManager pm = getPackageManager();
                    Intent chrome = new Intent(i);
                    chrome.setPackage("com.android.chrome");
                    List<ResolveInfo> r = pm.queryIntentActivities(chrome, 0);
                    if (r != null && !r.isEmpty()) {
                        startActivity(chrome);
                        return;
                    }
                    startActivity(i);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this,
                            "مفيش متصفح على الجهاز — سجّل بالإيميل أو نزّل Chrome",
                            Toast.LENGTH_LONG).show();
                    if (web != null) {
                        web.post(new Runnable() {
                            @Override
                            public void run() {
                                web.evaluateJavascript("window.__jardNoBrowser&&window.__jardNoBrowser()", null);
                            }
                        });
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this,
                            "مش قادر أفتح المتصفح — سجّل بالإيميل",
                            Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    /* ---------------- deep link back from the browser ---------------- */

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        String scheme = data.getScheme() == null ? "" : data.getScheme().toLowerCase();
        if (!scheme.equals("jardapp")) return;

        String token = data.getQueryParameter("id_token");
        String nonce = data.getQueryParameter("nonce");
        String frag = data.getFragment();
        if ((token == null || token.length() == 0) && frag != null && frag.length() > 0) {
            for (String pair : frag.split("&")) {
                int eq = pair.indexOf('=');
                if (eq <= 0) continue;
                String k = pair.substring(0, eq);
                String v = pair.substring(eq + 1);
                try {
                    v = URLDecoder.decode(v, "UTF-8");
                } catch (Exception ignored) {
                }
                if (k.equals("id_token")) token = v;
                else if (k.equals("nonce")) nonce = v;
            }
        }
        if (token == null || token.length() == 0) return;

        final String js = "window.__jardAppSignIn&&window.__jardAppSignIn('" + jsEscape(token) + "','"
                + jsEscape(nonce == null ? "" : nonce) + "')";
        pendingJs = js;
        if (web == null) return;
        final String cur = web.getUrl();
        if (cur != null && cur.startsWith("http")) {
            web.post(new Runnable() {
                @Override
                public void run() {
                    if (pendingJs != null) {
                        String run = pendingJs;
                        pendingJs = null;
                        web.evaluateJavascript(run, null);
                    }
                }
            });
        } else {
            web.loadUrl(START_URL);
        }
    }

    private void showLoadError() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (loadingBox == null) return;
                loadingBox.setVisibility(View.VISIBLE);
                loadingText.setText("مش قادر أوصل للموقع — اتأكد من النت وجرب تاني");
                retryBtn.setVisibility(View.VISIBLE);
            }
        });
    }

    private static String jsEscape(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' || c == '\'') b.append('\\').append(c);
            else if (c == '\n') b.append("\\n");
            else if (c == '\r') b.append("\\r");
            else if (c < 0x20) b.append(' ');
            else b.append(c);
        }
        return b.toString();
    }

    /* ---------------- activity results ---------------- */

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (pendingFiles == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    results = new Uri[n];
                    for (int i = 0; i < n; i++) results[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            pendingFiles.onReceiveValue(results);
            pendingFiles = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_CAM && pendingPerm != null) {
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) pendingPerm.grant(pendingPerm.getResources());
            else pendingPerm.deny();
            pendingPerm = null;
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    /* ---------------- js bridge ---------------- */

    public class Bridge {
        @JavascriptInterface
        public String version() {
            return VERSION;
        }

        @JavascriptInterface
        public void openGoogle(String url) {
            if (url != null && url.length() > 0) openExternal(url);
        }

        @JavascriptInterface
        public void openUrl(String url) {
            if (url != null && url.length() > 0) openExternal(url);
        }

        @JavascriptInterface
        public void printPage() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                        PrintDocumentAdapter ad = web.createPrintDocumentAdapter("jard");
                        pm.print("jard", ad, new PrintAttributes.Builder().build());
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "الطباعة مش متاحة", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                String safe = (name == null || name.length() == 0) ? "jard-file"
                        : name.replaceAll("[\\\\/:*?\"<>|]", "-");
                String m = (mime == null || mime.length() == 0) ? "application/octet-stream" : mime;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, m);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri != null) {
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        if (os != null) {
                            os.write(data);
                            os.close();
                            savedToast(safe);
                            return;
                        }
                    }
                }
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, safe);
                FileOutputStream fos = new FileOutputStream(f);
                fos.write(data);
                fos.close();
                savedToast(safe);
            } catch (Exception e) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this, "مش قادر أحفظ الملف", Toast.LENGTH_LONG).show();
                    }
                });
            }
        }
    }

    private void savedToast(final String name) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, "اتحفظ في التنزيلات: " + name, Toast.LENGTH_LONG).show();
            }
        });
    }
}
