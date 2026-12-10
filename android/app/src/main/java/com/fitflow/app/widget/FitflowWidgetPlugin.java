package com.fitflow.app.widget;

import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Web app -> home-screen widget. src/services/widgetService.ts calls
 * update({ streak, tier, missionDone, missionTotal, dayKey }) from Home; the values are
 * stored for FitflowWidgetProvider and every widget on the home screen is redrawn.
 * Inputs are clamped here so a bad value can never draw a broken widget.
 */
@CapacitorPlugin(name = "FitflowWidget")
public class FitflowWidgetPlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        try {
            int streak = clamp(call.getInt("streak", 0), 0, 100000);
            String tier = call.getString("tier", null);
            if (!FitflowWidgetProvider.isTier(tier)) tier = FitflowWidgetProvider.tierForStreak(streak);
            int total = clamp(call.getInt("missionTotal", 3), 1, 10);
            int done = clamp(call.getInt("missionDone", 0), 0, total);
            String dayKey = call.getString("dayKey", null);
            if (dayKey == null || dayKey.length() > 16) dayKey = FitflowWidgetProvider.todayKey();

            Context ctx = getContext();
            ctx.getSharedPreferences(FitflowWidgetProvider.PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(FitflowWidgetProvider.KEY_HAS_DATA, true)
                    .putInt(FitflowWidgetProvider.KEY_STREAK, streak)
                    .putString(FitflowWidgetProvider.KEY_TIER, tier)
                    .putInt(FitflowWidgetProvider.KEY_MISSION_DONE, done)
                    .putInt(FitflowWidgetProvider.KEY_MISSION_TOTAL, total)
                    .putString(FitflowWidgetProvider.KEY_DAY, dayKey)
                    .apply();
            FitflowWidgetProvider.refreshAll(ctx);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Widget update failed", e);
        }
    }

    private static int clamp(Integer v, int min, int max) {
        int x = v == null ? min : v;
        return Math.max(min, Math.min(max, x));
    }
}
