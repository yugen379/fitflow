/**
 * Fitty's push lines: the copy bank for the daily engagement nudge.
 *
 * Fitty is warm, short and coach-like. Missed days never shame (owner rule,
 * CLAUDE.md s5): no "lose", "lost", "miss", "fail", no countdowns to a broken
 * streak, no weight-loss pressure. `npm run proof:nudges` scans every line
 * (all six languages) against NO_SHAME_PATTERNS.
 *
 * Same six languages and fallback as pushText.ts (the user doc's `language`,
 * anything unknown is English). Placeholders: streak lines may use {n} (the
 * streak); comeback and meal lines use none.
 *
 * Variety: pickLine never returns the line the user got last time
 * (users/{uid}.lastNudgeLineId), across all kinds.
 *
 * Pure: imports only the pure pushText language helper and hash.
 */
import { pushLang, type PushLang } from "./pushText";
import { hash32 } from "./reminderCore";

export type FittyNudgeKind = "streak_risk" | "winback" | "meal_nudge";

type Text = Record<PushLang, string>;
export interface FittyLine { id: string; title: Text; body: Text }

export const FITTY_LINES: Readonly<Record<FittyNudgeKind, readonly FittyLine[]>> = {
  // --- Streak: active yesterday, not yet today, streak of 2+ ---
  streak_risk: [
    {
      id: "streak.1",
      title: { en: "Fitty's saving your spot 🔥", ms: "Fitty simpan tempat anda 🔥", id: "Fitty menjaga tempatmu 🔥", es: "Fitty te guarda el sitio 🔥", pt: "O Fitty guardou seu lugar 🔥", hi: "Fitty ने आपकी जगह संभाल रखी है 🔥" },
      body: { en: "Your {n}-day streak is still glowing. One quick log keeps it lit.", ms: "Rentetan {n} hari anda masih menyala. Satu log ringkas kekalkan nyalanya.", id: "Streak {n} harimu masih menyala. Satu catatan singkat menjaganya tetap hidup.", es: "Tu racha de {n} días sigue encendida. Un registro rápido la mantiene viva.", pt: "Sua sequência de {n} dias ainda brilha. Um registro rápido mantém a chama acesa.", hi: "आपकी {n} दिन की स्ट्रीक अब भी चमक रही है। एक छोटा सा लॉग उसे जलाए रखेगा।" },
    },
    {
      id: "streak.2",
      title: { en: "{n} days and counting", ms: "{n} hari dan terus bertambah", id: "{n} hari dan terus bertambah", es: "{n} días y sumando", pt: "{n} dias e contando", hi: "{n} दिन और आगे भी" },
      body: { en: "This is about when you usually move. Five minutes is plenty.", ms: "Waktu ini biasanya anda bergerak. Lima minit sudah memadai.", id: "Biasanya kamu bergerak sekitar jam segini. Lima menit sudah cukup.", es: "Más o menos a esta hora sueles moverte. Cinco minutos bastan.", pt: "Mais ou menos agora é quando você costuma se mexer. Cinco minutos bastam.", hi: "लगभग इसी समय आप आमतौर पर एक्टिव होते हैं। पाँच मिनट काफ़ी हैं।" },
    },
    {
      id: "streak.3",
      title: { en: "Quick one with Fitty?", ms: "Sesi ringkas dengan Fitty?", id: "Sesi singkat bareng Fitty?", es: "¿Algo rápido con Fitty?", pt: "Um rapidinho com o Fitty?", hi: "Fitty के साथ एक छोटा सा सेशन?" },
      body: { en: "A short session keeps your {n}-day run rolling.", ms: "Sesi pendek mengekalkan rentetan {n} hari anda.", id: "Sesi pendek menjaga streak {n} harimu tetap berjalan.", es: "Una sesión corta mantiene en marcha tus {n} días seguidos.", pt: "Uma sessão curta mantém seus {n} dias seguidos rolando.", hi: "एक छोटा सेशन आपकी {n} दिन की लय को चालू रखता है।" },
    },
    {
      id: "streak.4",
      title: { en: "Fitty's charged up ⚡", ms: "Fitty sudah bertenaga ⚡", id: "Fitty sudah penuh energi ⚡", es: "Fitty está con toda la energía ⚡", pt: "O Fitty está carregado ⚡", hi: "Fitty पूरी तरह चार्ज है ⚡" },
      body: { en: "Same time as usual? Let's keep the {n}-day rhythm.", ms: "Masa yang sama seperti biasa? Jom teruskan rentak {n} hari.", id: "Jam yang sama seperti biasa? Ayo jaga ritme {n} hari ini.", es: "¿A la hora de siempre? Sigamos con el ritmo de {n} días.", pt: "No horário de sempre? Bora manter o ritmo de {n} dias.", hi: "हमेशा वाला समय? चलिए {n} दिन की लय बनाए रखें।" },
    },
    {
      id: "streak.5",
      title: { en: "Your rhythm, your time", ms: "Rentak anda, masa anda", id: "Ritmemu, waktumu", es: "Tu ritmo, tu hora", pt: "Seu ritmo, sua hora", hi: "आपकी लय, आपका समय" },
      body: { en: "Fitty's ready when you are. {n} days strong and growing.", ms: "Fitty sedia bila anda sedia. {n} hari kuat dan terus berkembang.", id: "Fitty siap kapan pun kamu siap. {n} hari kuat dan terus tumbuh.", es: "Fitty está listo cuando tú lo estés. {n} días firmes y creciendo.", pt: "O Fitty está pronto quando você estiver. {n} dias firmes e crescendo.", hi: "जब आप तैयार हों, Fitty तैयार है। {n} दिन मज़बूत और बढ़ते हुए।" },
    },
    {
      id: "streak.6",
      title: { en: "One small win today", ms: "Satu kemenangan kecil hari ini", id: "Satu kemenangan kecil hari ini", es: "Una pequeña victoria hoy", pt: "Uma pequena vitória hoje", hi: "आज एक छोटी सी जीत" },
      body: { en: "Water, a meal or a walk: any log keeps your {n} days going.", ms: "Air, makanan atau berjalan: apa-apa log kekalkan {n} hari anda.", id: "Air, makanan, atau jalan kaki: catatan apa pun menjaga {n} harimu.", es: "Agua, una comida o un paseo: cualquier registro sigue sumando tus {n} días.", pt: "Água, uma refeição ou uma caminhada: qualquer registro mantém seus {n} dias.", hi: "पानी, खाना या टहलना: कोई भी लॉग आपके {n} दिन जारी रखता है।" },
    },
    {
      id: "streak.7",
      title: { en: "Fitty's stretching already", ms: "Fitty sudah mula meregang", id: "Fitty sudah mulai peregangan", es: "Fitty ya está estirando", pt: "O Fitty já está se alongando", hi: "Fitty स्ट्रेचिंग शुरू कर चुका है" },
      body: { en: "Join in? Ten easy minutes keeps the {n}-day streak warm.", ms: "Mahu sertai? Sepuluh minit santai kekalkan rentetan {n} hari.", id: "Ikut? Sepuluh menit santai menjaga streak {n} hari tetap hangat.", es: "¿Te unes? Diez minutos tranquilos mantienen caliente tu racha de {n} días.", pt: "Vem junto? Dez minutos tranquilos mantêm quente sua sequência de {n} dias.", hi: "साथ आइए? दस आसान मिनट {n} दिन की स्ट्रीक को गर्म रखते हैं।" },
    },
    {
      id: "streak.8",
      title: { en: "{n} days strong 💪", ms: "{n} hari kuat 💪", id: "{n} hari kuat 💪", es: "{n} días firmes 💪", pt: "{n} dias firmes 💪", hi: "{n} दिन मज़बूत 💪" },
      body: { en: "Tiny steps count. Tap in and keep the run going.", ms: "Langkah kecil tetap dikira. Ketik dan teruskan.", id: "Langkah kecil tetap berarti. Ketuk dan lanjutkan.", es: "Los pasos pequeños cuentan. Entra y sigue la racha.", pt: "Passos pequenos contam. Toque e siga em frente.", hi: "छोटे कदम भी गिने जाते हैं। टैप कीजिए और आगे बढ़ते रहिए।" },
    },
  ],

  // --- Comeback: days 1-5 after the last active day (then the nudges pause) ---
  winback: [
    {
      id: "comeback.1",
      title: { en: "Hey, it's Fitty 👋", ms: "Hai, Fitty di sini 👋", id: "Hai, ini Fitty 👋", es: "Hola, soy Fitty 👋", pt: "Oi, é o Fitty 👋", hi: "नमस्ते, मैं Fitty 👋" },
      body: { en: "No catching up needed. One easy log and we're rolling again.", ms: "Tak perlu kejar apa-apa. Satu log mudah dan kita bergerak semula.", id: "Tidak perlu mengejar apa pun. Satu catatan mudah dan kita jalan lagi.", es: "No hace falta ponerse al día. Un registro fácil y volvemos a rodar.", pt: "Não precisa correr atrás de nada. Um registro fácil e seguimos de novo.", hi: "कुछ भी पूरा करने की ज़रूरत नहीं। एक आसान लॉग और हम फिर से चल पड़ेंगे।" },
    },
    {
      id: "comeback.2",
      title: { en: "Fitty kept your plan warm", ms: "Fitty jaga pelan anda", id: "Fitty menjaga rencanamu", es: "Fitty te guardó el plan", pt: "O Fitty guardou seu plano", hi: "Fitty ने आपका प्लान संभाल रखा है" },
      body: { en: "Everything is right where you left it. Start small today.", ms: "Semuanya masih di tempat anda tinggalkan. Mula kecil hari ini.", id: "Semuanya masih di tempat yang sama. Mulai dari yang kecil hari ini.", es: "Todo está tal como lo dejaste. Empieza con algo pequeño hoy.", pt: "Tudo está onde você deixou. Comece pequeno hoje.", hi: "सब कुछ वहीं है जहाँ आपने छोड़ा था। आज छोटी शुरुआत कीजिए।" },
    },
    {
      id: "comeback.3",
      title: { en: "Fresh start, any time", ms: "Permulaan baharu, bila-bila masa", id: "Awal baru, kapan saja", es: "Un nuevo comienzo, cuando quieras", pt: "Recomeço, a qualquer hora", hi: "नई शुरुआत, कभी भी" },
      body: { en: "A 15-minute express workout is a great way back in.", ms: "Senaman ekspres 15 minit cara terbaik untuk kembali.", id: "Latihan ekspres 15 menit adalah cara bagus untuk kembali.", es: "Un entrenamiento exprés de 15 minutos es una gran forma de volver.", pt: "Um treino expresso de 15 minutos é um ótimo jeito de voltar.", hi: "15 मिनट का एक्सप्रेस वर्कआउट वापसी का बढ़िया तरीका है।" },
    },
    {
      id: "comeback.4",
      title: { en: "Fitty's ready when you are", ms: "Fitty sedia bila anda sedia", id: "Fitty siap kapan pun kamu siap", es: "Fitty está listo cuando tú lo estés", pt: "O Fitty está pronto quando você estiver", hi: "जब आप तैयार हों, Fitty तैयार है" },
      body: { en: "No pressure. Pick one tiny thing and Fitty will cheer.", ms: "Tiada tekanan. Pilih satu perkara kecil dan Fitty akan bersorak.", id: "Tanpa tekanan. Pilih satu hal kecil dan Fitty akan bersorak.", es: "Sin presión. Elige una cosa pequeña y Fitty te animará.", pt: "Sem pressão. Escolha uma coisinha e o Fitty vai torcer.", hi: "कोई दबाव नहीं। एक छोटी सी चीज़ चुनिए, Fitty ताली बजाएगा।" },
    },
    {
      id: "comeback.5",
      title: { en: "Low Flow is still flow", ms: "Rentak perlahan tetap rentak", id: "Pelan tetap bergerak", es: "Ir despacio también es avanzar", pt: "Devagar também é movimento", hi: "धीमी चाल भी चाल है" },
      body: { en: "Fitty's taking it easy too. A short walk is enough to recharge.", ms: "Fitty pun santai juga. Berjalan sekejap cukup untuk mengecas semula.", id: "Fitty juga sedang santai. Jalan kaki sebentar cukup untuk mengisi ulang energi.", es: "Fitty también va con calma. Un paseo corto basta para recargar.", pt: "O Fitty também está de boa. Uma caminhada curta basta para recarregar.", hi: "Fitty भी आराम से है। थोड़ी सी सैर रिचार्ज के लिए काफ़ी है।" },
    },
    {
      id: "comeback.6",
      title: { en: "Welcome back, any day", ms: "Selamat kembali, bila-bila hari", id: "Selamat datang kembali, kapan pun", es: "Vuelve cuando quieras", pt: "Volte quando quiser", hi: "किसी भी दिन, वापसी पर स्वागत है" },
      body: { en: "Every comeback starts with one tap. Fitty's right here.", ms: "Setiap kepulangan bermula dengan satu ketikan. Fitty ada di sini.", id: "Setiap kebangkitan dimulai dengan satu ketukan. Fitty ada di sini.", es: "Cada regreso empieza con un toque. Fitty está aquí.", pt: "Toda volta começa com um toque. O Fitty está aqui.", hi: "हर वापसी एक टैप से शुरू होती है। Fitty यहीं है।" },
    },
    {
      id: "comeback.7",
      title: { en: "Easy does it", ms: "Perlahan-lahan saja", id: "Pelan-pelan saja", es: "Con calma", pt: "Com calma", hi: "आराम से" },
      body: { en: "Rest is part of training. Ready for a gentle one today?", ms: "Rehat sebahagian daripada latihan. Sedia untuk sesi ringan hari ini?", id: "Istirahat adalah bagian dari latihan. Siap untuk sesi ringan hari ini?", es: "El descanso es parte del entrenamiento. ¿Te animas a una sesión suave hoy?", pt: "Descanso faz parte do treino. Bora uma sessão leve hoje?", hi: "आराम भी ट्रेनिंग का हिस्सा है। आज एक हल्का सेशन करें?" },
    },
    {
      id: "comeback.8",
      title: { en: "Fitty has a quick idea", ms: "Fitty ada idea ringkas", id: "Fitty punya ide singkat", es: "Fitty tiene una idea rápida", pt: "O Fitty tem uma ideia rápida", hi: "Fitty के पास एक छोटा सा आइडिया है" },
      body: { en: "Log one glass of water. That's today's win.", ms: "Log segelas air. Itulah kemenangan hari ini.", id: "Catat satu gelas air. Itu kemenangan hari ini.", es: "Registra un vaso de agua. Esa es la victoria de hoy.", pt: "Registre um copo de água. Essa é a vitória de hoje.", hi: "एक गिलास पानी लॉग कीजिए। यही आज की जीत है।" },
    },
  ],

  // --- Meal: active recently, no meal logged yet today ---
  meal_nudge: [
    {
      id: "meal.1",
      title: { en: "Fitty's ready for your plate 🍽️", ms: "Fitty sedia untuk pinggan anda 🍽️", id: "Fitty siap melihat piringmu 🍽️", es: "Fitty está listo para tu plato 🍽️", pt: "O Fitty está pronto para o seu prato 🍽️", hi: "Fitty आपकी थाली के लिए तैयार है 🍽️" },
      body: { en: "Snap your meal or just say it. Two taps.", ms: "Ambil gambar makanan atau sebut sahaja. Dua ketikan.", id: "Foto makananmu atau ucapkan saja. Dua ketukan.", es: "Hazle una foto a tu comida o descríbela. Dos toques.", pt: "Fotografe sua refeição ou só descreva. Dois toques.", hi: "खाने की फ़ोटो लीजिए या बस बताइए। दो टैप।" },
    },
    {
      id: "meal.2",
      title: { en: "What's on your plate?", ms: "Apa dalam pinggan anda?", id: "Apa isi piringmu?", es: "¿Qué hay en tu plato?", pt: "O que tem no seu prato?", hi: "आपकी थाली में क्या है?" },
      body: { en: "Tell Fitty in a few words. Fitty does the math.", ms: "Beritahu Fitty dalam beberapa perkataan. Fitty buat kiraan.", id: "Ceritakan ke Fitty dengan beberapa kata. Fitty yang menghitung.", es: "Cuéntaselo a Fitty en pocas palabras. Fitty hace las cuentas.", pt: "Conte ao Fitty em poucas palavras. O Fitty faz as contas.", hi: "Fitty को कुछ शब्दों में बताइए। हिसाब Fitty करेगा।" },
    },
    {
      id: "meal.3",
      title: { en: "Meal check-in", ms: "Semakan makanan", id: "Cek makanan", es: "Registro de comida", pt: "Check-in da refeição", hi: "भोजन चेक-इन" },
      body: { en: "Log what you ate, no judging. Just useful info for your plan.", ms: "Log apa yang anda makan, tanpa menilai. Hanya maklumat berguna untuk pelan anda.", id: "Catat yang kamu makan, tanpa menghakimi. Hanya info berguna untuk rencanamu.", es: "Registra lo que comiste, sin juicios. Solo información útil para tu plan.", pt: "Registre o que comeu, sem julgamentos. Só informação útil para o seu plano.", hi: "जो खाया, लॉग कीजिए, कोई जजमेंट नहीं। बस आपके प्लान के लिए काम की जानकारी।" },
    },
    {
      id: "meal.4",
      title: { en: "Fuel check with Fitty", ms: "Semakan tenaga bersama Fitty", id: "Cek energi bareng Fitty", es: "Revisión de energía con Fitty", pt: "Checagem de energia com o Fitty", hi: "Fitty के साथ ऊर्जा चेक" },
      body: { en: "One quick log helps Fitty tune your plan.", ms: "Satu log ringkas bantu Fitty laraskan pelan anda.", id: "Satu catatan singkat membantu Fitty menyesuaikan rencanamu.", es: "Un registro rápido ayuda a Fitty a ajustar tu plan.", pt: "Um registro rápido ajuda o Fitty a ajustar seu plano.", hi: "एक छोटा सा लॉग Fitty को आपका प्लान सही करने में मदद करता है।" },
    },
    {
      id: "meal.5",
      title: { en: "Quick plate snap?", ms: "Gambar pinggan sekejap?", id: "Foto piring sebentar?", es: "¿Una foto rápida del plato?", pt: "Uma foto rápida do prato?", hi: "थाली की एक झटपट फ़ोटो?" },
      body: { en: "A photo is enough. Fitty handles the rest.", ms: "Sekeping gambar sudah cukup. Fitty uruskan selebihnya.", id: "Satu foto sudah cukup. Fitty urus sisanya.", es: "Con una foto basta. Fitty se encarga del resto.", pt: "Uma foto basta. O Fitty cuida do resto.", hi: "एक फ़ोटो काफ़ी है। बाकी Fitty संभाल लेगा।" },
    },
    {
      id: "meal.6",
      title: { en: "Fitty's taking notes", ms: "Fitty sedang mencatat", id: "Fitty sedang mencatat", es: "Fitty está tomando notas", pt: "O Fitty está anotando", hi: "Fitty नोट्स ले रहा है" },
      body: { en: "Add your last meal and your day is all set.", ms: "Tambah makanan terakhir anda dan hari anda sudah lengkap.", id: "Tambahkan makanan terakhirmu dan harimu sudah lengkap.", es: "Añade tu última comida y tu día queda listo.", pt: "Adicione sua última refeição e seu dia fica completo.", hi: "अपना पिछला खाना जोड़िए और आपका दिन तैयार है।" },
    },
    {
      id: "meal.7",
      title: { en: "Good food, good energy", ms: "Makanan baik, tenaga baik", id: "Makanan baik, energi baik", es: "Buena comida, buena energía", pt: "Comida boa, energia boa", hi: "अच्छा खाना, अच्छी ऊर्जा" },
      body: { en: "Log a meal so Fitty can cheer your protein.", ms: "Log makanan supaya Fitty boleh sorak untuk protein anda.", id: "Catat makanan supaya Fitty bisa menyoraki proteinmu.", es: "Registra una comida para que Fitty celebre tu proteína.", pt: "Registre uma refeição para o Fitty comemorar sua proteína.", hi: "खाना लॉग कीजिए ताकि Fitty आपके प्रोटीन पर ताली बजा सके।" },
    },
    {
      id: "meal.8",
      title: { en: "Two taps, then back to your day", ms: "Dua ketikan, kemudian teruskan hari anda", id: "Dua ketukan, lalu lanjutkan harimu", es: "Dos toques y sigue con tu día", pt: "Dois toques e volte ao seu dia", hi: "दो टैप, फिर अपने दिन में वापस" },
      body: { en: "Scan a barcode or describe it. Fitty's on it.", ms: "Imbas kod bar atau terangkan. Fitty uruskan.", id: "Pindai barcode atau jelaskan. Fitty yang urus.", es: "Escanea un código de barras o descríbelo. Fitty se encarga.", pt: "Escaneie um código de barras ou descreva. O Fitty resolve.", hi: "बारकोड स्कैन कीजिए या बताइए। Fitty संभाल लेगा।" },
    },
  ],
};

/** Placeholders each kind's call fills. */
export const LINE_VARS: Readonly<Record<FittyNudgeKind, readonly string[]>> = {
  streak_risk: ["{n}"],
  winback: [],
  meal_nudge: [],
};

/**
 * Words a nudge must never use: shame, loss, guilt, countdown pressure, and
 * weight-loss pressure. English plus the obvious equivalents in the other five.
 */
export const NO_SHAME_PATTERNS: readonly RegExp[] = [
  /\b(lose|loses|losing|lost|miss|missed|misses|missing|fail|failed|failing|failure|lazy|disappoint\w*|guilt\w*|shame\w*|ashamed|broke|broken|break|ruin\w*|quit|gave up|give up|behind|should have|slacking|excuse\w*|weight|kg|lbs?|fat|skinny|slim\w*|diet\w*|burn off|ends at|ending|too late|last chance|don't let|before it's gone|sad|angry|dead)\b/i,
  /\b(hilang|gagal|malas|kecewa|rugi|terlepas|berat badan|gemuk|diet)\b/i, // ms / id
  /\b(pierd\w*|perd\w*|perca\w*|fall\w*|flojo|preguiç\w*|pereza|decepcion\w*|decepç\w*|culpa|vergüenza|vergonha|peso|gord\w*|dieta)\b/i, // es / pt
  /(खो|खत्म|असफल|आलसी|निराश|शर्म|वज़न|वजन|मोटा|डाइट)/, // hi
];

export const shameHits = (text: string): string[] =>
  NO_SHAME_PATTERNS.flatMap((re) => {
    const m = text.match(re);
    return m ? [m[0]] : [];
  });

export const LINE_BY_ID: Readonly<Record<string, FittyLine>> = Object.fromEntries(
  Object.values(FITTY_LINES).flatMap((bank) => bank.map((l) => [l.id, l] as const)),
);

/**
 * A line of this kind that is not `lastId`. `seed` (uid + day) spreads users
 * over the bank and changes the pick from day to day; it is deterministic, so
 * a retried run picks the same line.
 */
export const pickLine = (kind: FittyNudgeKind, lastId: unknown, seed: string): FittyLine => {
  const bank = FITTY_LINES[kind];
  const pool = bank.filter((l) => l.id !== lastId);
  return pool[hash32(`${seed}:${kind}`) % pool.length];
};

/** Title and body in the user's language, placeholders filled. */
export const renderLine = (
  line: FittyLine, lang: unknown, vars: Record<string, string | number> = {},
): { title: string; body: string } => {
  const l = pushLang(lang);
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return { title: fill(line.title[l]), body: fill(line.body[l]) };
};
