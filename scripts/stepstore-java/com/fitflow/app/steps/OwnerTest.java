package com.fitflow.app.steps;
import android.content.Context;
import java.util.concurrent.atomic.AtomicBoolean;
/** Runs the app's real StepStore.java. Prints one line per check: "name|1" or "name|0|detail". */
public class OwnerTest {
    static final Context C = new Context();
    static final StepStore S = StepStore.get(C);
    static long raw, clock;
    static void say(String n, boolean ok, Object d) { System.out.println(n + "|" + (ok ? 1 : 0) + "|" + d); }
    static void fresh() { C.prefs.clear(); raw = 50000; clock = 100_000_000L; }
    /** Walk n steps, one reading a minute later than needed. The first reading only sets the baseline. */
    static void walk(long n) { S.applyRawReading(raw, clock, 3); raw += n; clock += n * 1000 + 60_000; S.applyRawReading(raw, clock, 3); }
    public static void main(String[] a) throws Exception {
        boolean noon = StepStore.msSinceMidnight() > 3_600_000L;
        System.out.println("INFO msSinceMidnight ok=" + noon);
        fresh(); walk(400); S.setOwner("A");
        say("first account keeps what the phone already counted", S.getStepsToday() == 400, S.getStepsToday());
        S.setWeightKg(100); S.setOwner("A"); walk(100);
        say("the same account signing in again keeps its day", S.getStepsToday() == 500, S.getStepsToday());
        C.prefs.edit().putString("history", "{\"2020-01-01\":7000}").apply();
        raw += 45; S.addDetectorSteps(45); clock += 60_000;
        boolean changed = S.setOwner("B");
        say("another account starts at 0", changed && S.getStepsToday() == 0, S.getStepsToday());
        S.applyRawReading(raw, clock, 3);
        say("steps still waiting in the sensor are not given to the new account", S.getStepsToday() == 0, S.getStepsToday());
        say("the new account does not see the other one's history", S.getHistory().optLong("2020-01-01", 0) == 0, S.getHistory());
        say("nor its weight", S.getWeightKg() == 70.0, S.getWeightKg());
        walk(200);
        say("the new account's own walking counts", S.getStepsToday() == 200, S.getStepsToday());
        S.setOwner("A");
        say("the first account gets its day back", S.getStepsToday() == 500, S.getStepsToday());
        say("and its history and weight", S.getHistory().optLong("2020-01-01", 0) == 7000 && S.getWeightKg() == 100.0, S.getHistory() + " " + S.getWeightKg());
        S.setOwner("B");
        say("and the second one its own", S.getStepsToday() == 200, S.getStepsToday());

        // A left on an earlier day
        C.prefs.edit().putString("bank_day:A", "2020-01-02").apply();
        S.setOwner("A");
        say("back on another day: today is 0, the old day is in the history", S.getStepsToday() == 0 && S.getHistory().optLong("2020-01-02", 0) == 500, S.getHistory());

        S.setOwner("B"); S.forgetOwner("B");
        say("deleted account: nothing of it stays", S.getStepsToday() == 0 && C.prefs.keys().stream().noneMatch(k -> k.endsWith(":B")), C.prefs.keys());
        walk(80); S.setOwner("C");
        say("the next account gets none of it", S.getStepsToday() == 0 && C.prefs.keys().stream().noneMatch(k -> k.endsWith(":-")), S.getStepsToday());
        S.forgetOwner("A");
        say("deleting an account that is not on screen erases what was put aside", C.prefs.keys().stream().noneMatch(k -> k.endsWith(":A")), C.prefs.keys());

        // readings arriving while accounts switch: B may never see A's thousands
        fresh(); S.setOwner("A"); C.prefs.edit().putString("day", StepStore.todayKey()).putLong("steps_today", 9000L).apply();
        AtomicBoolean stop = new AtomicBoolean();
        Thread t = new Thread(() -> { while (!stop.get()) { clock += 10; S.applyRawReading(raw, clock, 3); } });
        t.start();
        long worst = 0, lowest = Long.MAX_VALUE;
        for (int i = 0; i < 20000; i++) { S.setOwner("B"); worst = Math.max(worst, S.getStepsToday()); S.setOwner("A"); lowest = Math.min(lowest, S.getStepsToday()); }
        stop.set(true); t.join();
        say("20,000 switches with readings coming in: no count crosses over", worst == 0 && lowest == 9000, worst + " / " + lowest);
    }
}
