package org.json;
import java.util.*;
/** Stand-in for flat {"day": number} objects, the only shape StepStore keeps. */
public class JSONObject {
    private final TreeMap<String, Long> m = new TreeMap<>();
    public JSONObject() {}
    public JSONObject(String s) { for (String p : s.replaceAll("[{}\"\\s]", "").split(",")) if (!p.isEmpty()) { String[] kv = p.split(":"); m.put(kv[0], Long.parseLong(kv[1])); } }
    public long optLong(String k, long d) { return m.getOrDefault(k, d); }
    public JSONObject put(String k, long v) { m.put(k, v); return this; }
    public Object remove(String k) { return m.remove(k); }
    public Iterator<String> keys() { return new ArrayList<>(m.keySet()).iterator(); }
    public int length() { return m.size(); }
    public String toString() { StringBuilder b = new StringBuilder("{"); m.forEach((k, v) -> b.append(b.length() > 1 ? "," : "").append('"').append(k).append("\":").append(v)); return b.append('}').toString(); }
}
