package com.fitflow.app.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import com.fitflow.app.MainActivity;
import com.fitflow.app.R;

import java.util.Calendar;

/**
 * FitFlow home-screen widget: Fitty in the streak's tier colour, the streak number, and
 * today's mission as "1/3" with a bar. Tapping anywhere opens the app.
 *
 * The data comes from the web app through FitflowWidgetPlugin (stored in SharedPreferences).
 * Nothing stored yet (never opened, or opened before this version) shows "Open FitFlow".
 * When the stored day is not today, the mission shows 0 and "Keep it going": a new day
 * starts empty, and the widget must not keep yesterday's 3/3.
 *
 * Colours: pure #000000 surface; tier colours only from the owner's four palettes
 * (CLAUDE.md section 5). The tier colour is used for the big streak number and the bar
 * fill only; small labels stay white (Ruby is large-text only).
 */
public class FitflowWidgetProvider extends AppWidgetProvider {

    static final String PREFS = "fitflow_widget";
    static final String KEY_HAS_DATA = "hasData";
    static final String KEY_STREAK = "streak";
    static final String KEY_TIER = "tier";
    static final String KEY_MISSION_DONE = "missionDone";
    static final String KEY_MISSION_TOTAL = "missionTotal";
    static final String KEY_DAY = "dayKey";

    /**
     * Wide layout only from about 3-4 cells across. OPTION_APPWIDGET_MIN_WIDTH reports the
     * real span: a 2x2 on a 4-column phone grid is already ~190-200dp, too narrow for the
     * text column beside the 96dp Fitty, so the small layout simply stretches until 250dp.
     */
    private static final int WIDE_MIN_DP = 250;

    // Tier colours, same values as src/components/fitty/fittyTier.ts (energyDark).
    static final int SPARK = 0xFF9DFF00;   // Day 1-6
    static final int BLAZE = 0xFFC4122F;   // Day 7-13 Ruby
    static final int FROST = 0xFF0FA3A8;   // Day 14-29 Teal
    static final int LEGEND = 0xFFFFD700;  // Day 30+ Gold

    /** Same tier rule as fittyTier.ts tierForStreak. */
    static String tierForStreak(int streak) {
        if (streak >= 30) return "legend";
        if (streak >= 14) return "frost";
        if (streak >= 7) return "blaze";
        return "spark";
    }

    static boolean isTier(String tier) {
        return "spark".equals(tier) || "blaze".equals(tier) || "frost".equals(tier) || "legend".equals(tier);
    }

    static int tierColor(String tier) {
        if ("legend".equals(tier)) return LEGEND;
        if ("frost".equals(tier)) return FROST;
        if ("blaze".equals(tier)) return BLAZE;
        return SPARK;
    }

    static int tierSticker(String tier) {
        if ("legend".equals(tier)) return R.drawable.widget_fitty_legend;
        if ("frost".equals(tier)) return R.drawable.widget_fitty_frost;
        if ("blaze".equals(tier)) return R.drawable.widget_fitty_blaze;
        return R.drawable.widget_fitty_spark;
    }

    /**
     * Today's day key in the SAME format as src/hooks/useDayKey.ts:
     * `${getFullYear()}-${getMonth() + 1}-${getDate()}`, no zero padding (2027-1-5).
     */
    static String todayKey() {
        Calendar c = Calendar.getInstance();
        return c.get(Calendar.YEAR) + "-" + (c.get(Calendar.MONTH) + 1) + "-" + c.get(Calendar.DAY_OF_MONTH);
    }

    /** Redraw every FitFlow widget on the home screen. Safe to call from any thread. */
    public static void refreshAll(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager mgr = AppWidgetManager.getInstance(app);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(app, FitflowWidgetProvider.class));
        for (int id : ids) render(app, mgr, id);
        if (ids.length > 0) scheduleMidnight(app);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(context, mgr, id);
        scheduleMidnight(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager mgr, int id, Bundle newOptions) {
        render(context, mgr, id);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(midnightIntent(context));
    }

    private static void render(Context context, AppWidgetManager mgr, int id) {
        boolean wide = false;
        try {
            Bundle opts = mgr.getAppWidgetOptions(id);
            wide = opts != null && opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) >= WIDE_MIN_DP;
        } catch (Exception ignored) {
            // Some launchers throw for a widget that is being removed; draw the small one.
        }
        RemoteViews v = new RemoteViews(context.getPackageName(),
                wide ? R.layout.widget_fitflow_wide : R.layout.widget_fitflow_small);

        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!p.getBoolean(KEY_HAS_DATA, false)) {
            v.setViewVisibility(R.id.widget_streak_group, View.GONE);
            v.setViewVisibility(R.id.widget_mission_group, View.GONE);
            v.setViewVisibility(R.id.widget_empty, View.VISIBLE);
            v.setImageViewResource(R.id.widget_fitty, R.drawable.widget_fitty_peek);
        } else {
            int streak = Math.max(0, p.getInt(KEY_STREAK, 0));
            String tier = p.getString(KEY_TIER, null);
            if (!isTier(tier)) tier = tierForStreak(streak);
            int total = Math.max(1, p.getInt(KEY_MISSION_TOTAL, 3));
            int done = Math.min(total, Math.max(0, p.getInt(KEY_MISSION_DONE, 0)));
            boolean today = todayKey().equals(p.getString(KEY_DAY, ""));
            if (!today) done = 0;

            int color = tierColor(tier);
            v.setViewVisibility(R.id.widget_empty, View.GONE);
            v.setViewVisibility(R.id.widget_streak_group, View.VISIBLE);
            v.setViewVisibility(R.id.widget_mission_group, View.VISIBLE);
            v.setImageViewResource(R.id.widget_fitty, tierSticker(tier));
            v.setTextViewText(R.id.widget_streak, String.valueOf(streak));
            v.setTextColor(R.id.widget_streak, color);
            v.setTextViewText(R.id.widget_mission_count,
                    context.getString(R.string.widget_mission_count, done, total));
            int label = !today ? R.string.widget_keep_going
                    : (done >= total ? R.string.widget_mission_done : R.string.widget_mission);
            v.setTextViewText(R.id.widget_mission_label, context.getString(label));
            v.setInt(R.id.widget_bar_fill, "setColorFilter", color);
            v.setInt(R.id.widget_bar_fill, "setImageLevel", (int) (10000L * done / total));
        }

        v.setOnClickPendingIntent(R.id.widget_root, openAppIntent(context));
        mgr.updateAppWidget(id, v);
    }

    private static PendingIntent openAppIntent(Context context) {
        Intent open = new Intent(context, MainActivity.class);
        open.setAction(Intent.ACTION_MAIN);
        open.addCategory(Intent.CATEGORY_LAUNCHER);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent midnightIntent(Context context) {
        Intent tick = new Intent(context, FitflowWidgetProvider.class);
        tick.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        int[] ids = AppWidgetManager.getInstance(context)
                .getAppWidgetIds(new ComponentName(context, FitflowWidgetProvider.class));
        tick.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        return PendingIntent.getBroadcast(context, 1, tick,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * An inexact wake-up a minute after midnight, so the mission turns back to 0 close to
     * the new day instead of up to 30 minutes later. Inexact on purpose: it needs no
     * exact-alarm permission, and the 30-minute updatePeriodMillis is the backstop.
     */
    private static void scheduleMidnight(Context context) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Calendar next = Calendar.getInstance();
            next.add(Calendar.DAY_OF_YEAR, 1);
            next.set(Calendar.HOUR_OF_DAY, 0);
            next.set(Calendar.MINUTE, 1);
            next.set(Calendar.SECOND, 0);
            next.set(Calendar.MILLISECOND, 0);
            am.set(AlarmManager.RTC, next.getTimeInMillis(), midnightIntent(context));
        } catch (Exception ignored) {
            // A missed alarm only delays the new-day reset until the next 30-minute update.
        }
    }
}
