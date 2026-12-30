package android.content;
import java.util.*;
/** In-memory stand-in: only what StepStore uses. */
public class SharedPreferences {
    private final Map<String, Object> m = new HashMap<>();
    @SuppressWarnings("unchecked") private synchronized <T> T v(String k, T d) { return m.containsKey(k) ? (T) m.get(k) : d; }
    public String getString(String k, String d) { return v(k, d); }
    public long getLong(String k, long d) { return v(k, d); }
    public int getInt(String k, int d) { return v(k, d); }
    public float getFloat(String k, float d) { return v(k, d); }
    public boolean getBoolean(String k, boolean d) { return v(k, d); }
    public synchronized Set<String> keys() { return new TreeSet<>(m.keySet()); }
    public synchronized void clear() { m.clear(); }
    public Editor edit() { return new Editor(); }
    public class Editor {
        private final Map<String, Object> put = new HashMap<>();
        private final Set<String> gone = new HashSet<>();
        private Editor p(String k, Object x) { put.put(k, x); return this; }
        public Editor putString(String k, String x) { return p(k, x); }
        public Editor putLong(String k, long x) { return p(k, x); }
        public Editor putInt(String k, int x) { return p(k, x); }
        public Editor putFloat(String k, float x) { return p(k, x); }
        public Editor putBoolean(String k, boolean x) { return p(k, x); }
        public Editor remove(String k) { gone.add(k); return this; }
        /** Like Android: removals first, then puts. */
        public void apply() { synchronized (SharedPreferences.this) { m.keySet().removeAll(gone); m.putAll(put); } }
    }
}
