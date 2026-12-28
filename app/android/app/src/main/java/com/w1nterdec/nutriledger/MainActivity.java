package com.w1nterdec.nutriledger;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebStorage;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PREFS = "nutriledger_shell";
    /** 每次出新 APK 手动 +1：与 versionName 无关，保证同版本号重发也能清掉旧缓存 */
    private static final String ASSET_BUILD = "b10";
    private static final String KEY_ASSET_VERSION = "asset_version";

    /**
     * 外壳升级后清一次 WebView 缓存：Capacitor 从 https://localhost 加载资源，
     * 覆盖安装不会失效旧 index.html / JS，必须显式 purge，否则用户看到的还是旧界面。
     */
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        purgeStaleWebAssets();
    }

    private void purgeStaleWebAssets() {
        String current = ASSET_BUILD;
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (current != null && !current.equals(prefs.getString(KEY_ASSET_VERSION, ""))) {
            try {
                getBridge().getWebView().clearCache(true);
                getBridge().getWebView().clearFormData();
                CookieManager.getInstance().removeAllCookies(null);
                WebStorage.getInstance().deleteAllData();
            } catch (Exception ignored) {
                // 清缓存失败不阻断启动；下次进入仍会再判版本
            }
            prefs.edit().putString(KEY_ASSET_VERSION, current).apply();
        }
    }

    private String currentVersionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return null;
        }
    }
}
