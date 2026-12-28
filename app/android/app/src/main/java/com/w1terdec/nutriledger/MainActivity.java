package com.w1nterdec.nutriledger;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import android.webkit.WebView;
import com.getcapacitor.android.R;
import android.webkit.WebStorage;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PREFS = "nutriledger_shell";
    private static final String KEY_ASSET_VERSION = "asset_build";
    /** 每次出新 APK 手动 +1：与 versionName 无关，保证同版本号重发也能清掉旧缓存 */
    private static final String ASSET_BUILD = "b5";

    /**
     * 必须在 bridge 创建并加载资源「之前」执行：
     * 覆盖安装后首次启动若先渲染再清缓存，这一屏仍然是旧界面（正是用户看到的现象）。
     */
    @Override
    protected void load() {
        purgeStaleWebAssets();
        super.load();
    }

    private void purgeStaleWebAssets() {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (ASSET_BUILD.equals(prefs.getString(KEY_ASSET_VERSION, ""))) return;
        try {
            WebView webView = findViewById(R.id.webview);
            if (webView != null) {
                webView.clearCache(true);
                webView.clearFormData();
            }
            CookieManager.getInstance().removeAllCookies(null);
            WebStorage.getInstance().deleteAllData();
        } catch (Exception ignored) {
            // 清缓存失败不阻断启动；下次进入仍会再判版本
        }
        prefs.edit().putString(KEY_ASSET_VERSION, ASSET_BUILD).apply();
    }
}
