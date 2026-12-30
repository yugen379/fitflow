package android.content;
public class Context {
    public static final int MODE_PRIVATE = 0;
    public final SharedPreferences prefs = new SharedPreferences();
    public Context getApplicationContext() { return this; }
    public SharedPreferences getSharedPreferences(String n, int m) { return prefs; }
    public Object getContentResolver() { return null; }
}
