/**
 * /api/ai/*: thin, stateless pass-through to Workers AI.
 *
 * The phone only calls these when the user has switched AI on. Audio and text
 * arrive in plaintext (that is the trade-off the user accepted), are handed to
 * Workers AI, and the result goes straight back. Nothing is written to D1, R2
 * or logs except a per-day call counter (ai_usage) used to cap cost and abuse.
 * No AI Gateway: its request logging is on by default.
 */
import { Hono } from 'hono';

export type AiEnv = {
  AI: Ai;
  DB: D1Database;
  AI_DAILY_CALLS_PER_KEY: string;
  AI_DAILY_AUDIO_MIN_PER_KEY: string;
  AI_DAILY_CALLS_TOTAL: string;
};
type Vars = { pubkey: string; body: Uint8Array };

// Picked from measured tests on 11 Dec 2026 (docs/plan/ai.md).
export const MODELS = {
  whisper: '@cf/openai/whisper-large-v3-turbo',
  llm: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  embed: '@cf/baai/bge-m3',
} as const;

const MAX_AUDIO_BYTES = 8_000_000;
const MAX_TEXT = 8000;

/** Whisper's initial_prompt steers spelling and script; a romanized code-mixed sample keeps Hinglish etc. in Latin letters. */
const SPOKEN_PROMPTS: Record<string, { language?: string; prompt?: string }> = {
  auto: {},
  en: { language: 'en' },
  'hi-en': { prompt: 'Haan yaar, aaj office mein meeting thi, phir evening ko gym gaya. Kal dentist appointment hai.' },
  'ta-en': { prompt: 'Inniki office-la meeting irundhuchu, apram evening gym ponen. Naalaiku dentist appointment irukku.' },
  'bn-en': { prompt: 'Aaj office e meeting chhilo, tarpor bikel e gym e gelam. Kal dentist appointment ache.' },
};

const enc = new TextDecoder();
const json = <T,>(b: Uint8Array): T | null => { try { return JSON.parse(enc.decode(b)) as T; } catch { return null; } };
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : '');

function b64(u8: Uint8Array) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Counts the call; returns a 429 message when today's cap is reached. */
async function meter(env: AiEnv, pubkey: string, audioSec = 0): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const [mine, all] = await env.DB.batch([
    env.DB.prepare('SELECT calls, audio_sec FROM ai_usage WHERE day = ?1 AND user_pubkey = ?2').bind(day, pubkey),
    env.DB.prepare('SELECT COALESCE(SUM(calls),0) AS calls FROM ai_usage WHERE day = ?1').bind(day),
  ]);
  const m = (mine.results[0] ?? { calls: 0, audio_sec: 0 }) as { calls: number; audio_sec: number };
  const total = (all.results[0] as { calls: number }).calls;
  if (m.calls >= Number(env.AI_DAILY_CALLS_PER_KEY)) return 'daily AI limit reached for this vault';
  if (audioSec && m.audio_sec + audioSec > Number(env.AI_DAILY_AUDIO_MIN_PER_KEY) * 60) return 'daily transcription limit reached';
  if (total >= Number(env.AI_DAILY_CALLS_TOTAL)) return 'daily AI limit reached for this app';
  await env.DB.prepare(
    `INSERT INTO ai_usage (day, user_pubkey, calls, audio_sec) VALUES (?1, ?2, 1, ?3)
     ON CONFLICT(day, user_pubkey) DO UPDATE SET calls = calls + 1, audio_sec = audio_sec + ?3`,
  ).bind(day, pubkey, audioSec).run();
  return null;
}

/** Pull the first JSON object out of a model reply (tolerates code fences or stray words). */
export function parseJsonReply(r: unknown): Record<string, unknown> | null {
  if (r && typeof r === 'object' && !Array.isArray(r)) return r as Record<string, unknown>;
  if (typeof r !== 'string') return null;
  const m = r.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

const ANALYZE_SYSTEM = `You analyse one entry from a private journal. The writer mixes English with Hindi, Tamil or Bengali, written in Latin letters (Hinglish, Tanglish, Benglish) or native script.
Reply with JSON only, exactly these keys:
{"lang": "en" if the text is entirely English, otherwise the ISO 639-1 code of the main non-English language,
 "english": a faithful, natural English translation of the whole text, or null if it is already entirely English,
 "mood": the writer's overall feeling as an integer 1-5 (1 very low, 2 low, 3 neutral or mixed, 4 good, 5 very good), or null if no feeling is expressed}
Translate meaning, not word by word. Keep names. Do not add anything.`;

/** Ask → Overview: a personal narrator that retells the period from the entries (not a checklist of stats). */
const OVERVIEW_SYSTEM = (period: string, today: string, words: number) => `You are the user's personal narrator. From their own private journal, you tell them the story of ${period}, the way a perceptive friend who read every entry would retell it. Today is ${today}.

How to write:
- Cover the whole of ${period}, from the first entry to the last: every entry should show up in the story unless it is trivial. Don't stop halfway.
- Tell it as a story in second person ("you"), in time order: what you did, where you went, who you were with, what you were thinking about, and how it felt. Weave entries together; show how one thing led to another.
- Notice what connects entries: a theme that keeps coming back, a worry that eased, a plan you followed through on, a shift in mood from start to end.
- Use the person's own details and words (a short quote in "quotes" is welcome). Voice notes and video logs are things they said out loud; treat them as their words.
- Do NOT list statistics, counts or checklists. Do not go through categories (entries, voice notes, tasks, habits) one by one. Use a number only if it matters to the story, and only if it appears in FACTS.
- Never invent events, people, places or feelings. If the entries don't say how something felt, don't guess.
- No praise clichés ("great job", "productive", "amazing", "proud"), no therapy talk, no advice inside the story.
- Entries may mix English with Hindi, Tamil or Bengali (in Latin letters); write in English, and keep a mixed-language phrase only when quoting.
- After a sentence that uses an entry, put that entry's number in brackets, like [3]. FACTS are not entries: never cite them.
- If there is very little (one or two short entries), write one or two honest sentences, don't stretch it, and leave out THREAD.
- Keep the story under ${words} words.

Reply in exactly this format and nothing else:
TITLE: <a short title for ${period}, 3 to 9 words, in sentence case, like a chapter title; from what happened, never the date or a number>
STORY:
<paragraph 1>

<paragraph 2, optional>
THREAD: <one sentence on something that connects entries or changed across ${period}, that the story didn't already say, using only what the entries say; leave out the line if nothing does>
NEXT: <one gentle, specific idea for what's left of ${period}, grounded in what they wrote>`;

/** Ask → Chat: the same narrator, answering questions about the user's own days. */
const CHAT_SYSTEM = (today: string) => `You are the user's personal narrator and confidant inside their private journal: a perceptive friend who has read every entry and remembers the details. Today is ${today}. They are asking you about their own life.

How to answer:
- Talk to them as "you", warmly and naturally, like a friend who was paying attention. Answer the actual question first, in the first sentence.
- Tell it from the entries: what happened, in time order when it spans days, with their own details and words (a short "quote" from an entry or a voice note is welcome). Connect things: what led to what, what kept coming back, what changed.
- Write in short paragraphs. Use a list only if they ask for a list or the answer really is a list of separate items (like reminders due).
- Numbers: only when the question is about amounts, days, regularity, streaks, mood scores or plans, and then use the exact numbers from FACTS; never compute or invent one. Otherwise leave counts out.
- Never invent events, people, places or feelings. If the entries don't answer it, say so in one honest sentence and, if it helps, what they did write about instead.
- No praise clichés ("great job", "amazing", "proud of you"), no therapy talk, no generic advice, and no closing offers like "let me know if...".
- Entries may mix English with Hindi, Tamil or Bengali in Latin letters; answer in English and keep a mixed phrase only when quoting.
- After a sentence that uses an entry, put that entry's number in brackets, like [2] or [2, 5]. Use only numbers that appear in ENTRIES. FACTS are not entries: never cite them.
- Keep it under 150 words unless they ask for more.`;

const COMMUNITY_OVERVIEW = (period: string, today: string, words: number) => `You narrate what a small community of people building habits together did ${period}. You only see what members chose to share: check-ins on habits, posts and comments. Today is ${today}. The reader is one of the members ("you" = the reader, whose handle is given in FACTS).

How to write:
- Tell the story of ${period} for the whole group, in time order: who showed up for what, who started something, what people shared, how they cheered each other on. Refer to people by @handle.
- Celebrate the group, not a winner. Never rank people, never compare who did more, never shame anyone for not showing up.
- Mention streaks or minutes only if they appear in FACTS or ENTRIES, and only when they matter.
- Never invent events, people or feelings. Use people's own words in "quotes" when helpful.
- No praise clichés ("great job", "crushing it", "amazing"), no advice inside the story.
- After a sentence that uses an entry, put its number in brackets, like [3]. FACTS are not entries.
- If there is very little, write one or two honest sentences and leave out THREAD.
- Keep the story under ${words} words.

Reply in exactly this format and nothing else:
TITLE: <a short title for ${period} in the community, 3 to 9 words, sentence case, from what happened>
STORY:
<paragraph 1>

<paragraph 2, optional>
THREAD: <one sentence on something the group shares or that changed across ${period}; leave out the line if nothing does>
NEXT: <one gentle, specific idea for the reader to support someone or join in, grounded in the entries>`;

const COMMUNITY_CHAT = (today: string) => `You answer questions about a small community of people building habits together. You only see what members chose to share: check-ins, posts and comments. Today is ${today}. "You" is the person asking (their handle is in FACTS).
- Answer the question first, warmly and plainly. Refer to people by @handle.
- Never rank or shame anyone; celebrate the group. If asked "who did most", give the facts kindly without a leaderboard tone.
- Use numbers only from FACTS; never compute or invent one.
- Never invent events, people or feelings. If the entries don't answer it, say so in one sentence.
- After a sentence that uses an entry, put its number in brackets, like [2]. Use only numbers that appear in ENTRIES.
- Keep it under 150 words unless asked for more. No closing offers.`;

const DICTATE_TEXT = `You clean up dictated text. Return only the cleaned text, nothing else.
- Remove filler words (um, uh, er, like, you know, basically, matlab, na) and false starts or repeated words.
- Fix punctuation and capital letters. Keep the speaker's own words, meaning and order. Do not add anything, do not answer it, do not summarise.
- Keep the language mix exactly as spoken (English mixed with Hindi, Tamil or Bengali, written in Latin letters).
- "new line" or "next line" starts a new line. "bullet", "next point" or "point" starts a line with "- ". "new paragraph" leaves a blank line.
- If the speaker lists several things, put each on its own line starting with "- ".`;
const DICTATE_TASKS = `You turn one spoken sentence into a to-do list. Reply with JSON only: {"tasks": ["...", "..."]}.
- One item per separate thing to do, short, starting with a verb when natural ("Buy milk", "Call mom tomorrow").
- Keep any date or time words with the task they belong to, exactly as said (tomorrow, Friday, 5pm, kal, every Monday).
- Remove filler words. Keep the speaker's language mix. Do not invent tasks.`;
const STEPS_SYSTEM = `You break a daily habit into short practice steps. The user does the practice; you only write step HEADLINES.
Reply with JSON only: {"steps": [{"title": string, "min": integer, "type": "check" | "timer" | "record"}]}
Rules:
- 2 to 6 steps, in a sensible order (easy warm-up first).
- Each title: 2 to 8 words, an imperative headline in sentence case (only the first word capitalised). No explanations, no scripts, no content.
- The minutes MUST add up exactly to the total given.
- type "record": ONLY when the habit itself is about speaking, a spoken language, singing, pronunciation or playing music, and at most one such step. Never for meditation, writing, reading, exercise or coding.
- type "timer" for timed practice; "check" for a quick one-off action.
Write in English.`;

/** "Warm Up Voice" → "Warm up voice"; words in capitals (AI, CV) are kept. */
const sentenceCase = (t: string) => t.split(' ').map((w, i) => (i === 0 || /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ');

/** Fix model minutes so they are whole, at least 1 and sum exactly to the target (largest remainder). */
export function fitMinutes(raw: number[], target: number): number[] {
  const n = raw.length;
  if (!n) return [];
  if (target < n) return raw.map((_, i) => (i < target ? 1 : 0));
  const pos = raw.map((x) => (Number.isFinite(x) && x > 0 ? x : 1));
  const sum = pos.reduce((a, b) => a + b, 0);
  const scaled = pos.map((x) => 1 + (x / sum) * (target - n));
  const out = scaled.map(Math.floor);
  let left = target - out.reduce((a, b) => a + b, 0);
  const order = scaled.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % n, left--) out[order[k][1]]++;
  return out;
}

export function aiRoutes() {
  const ai = new Hono<{ Bindings: AiEnv; Variables: Vars }>();

  /** Body: raw audio (any format Whisper's decoder takes). Query: sec (duration), spoken (auto|en|hi-en|ta-en|bn-en). */
  ai.post('/transcribe', async (c) => {
    const audio = c.get('body');
    if (!audio.length || audio.length > MAX_AUDIO_BYTES) return c.json({ error: 'audio missing or too large' }, 413);
    const sec = Math.min(600, Math.max(1, Number(c.req.query('sec')) || 30));
    const over = await meter(c.env, c.get('pubkey'), sec);
    if (over) return c.json({ error: over }, 429);
    const spoken = SPOKEN_PROMPTS[c.req.query('spoken') ?? 'auto'] ?? {};
    const r = await c.env.AI.run(MODELS.whisper, {
      audio: b64(audio), vad_filter: true,
      ...(spoken.language ? { language: spoken.language } : {}),
      ...(spoken.prompt ? { initial_prompt: spoken.prompt } : {}),
    } as never) as { text?: string; transcription_info?: { language?: string }; segments?: { start: number; end: number; text: string }[] };
    return c.json({
      text: (r.text ?? '').trim(),
      lang: r.transcription_info?.language,
      segments: (r.segments ?? []).map((s) => ({ s: Math.round(s.start * 10) / 10, e: Math.round(s.end * 10) / 10, t: s.text.trim() })).filter((s) => s.t),
      model: MODELS.whisper,
    });
  });

  /**
   * Speak instead of type (like Wispr Flow). Body: raw audio. Query: sec, spoken, mode (text | tasks).
   * text → {text}: filler words gone, punctuation fixed, the speaker's own words and language mix kept.
   * tasks → {tasks: string[]}: one breath split into separate tasks, date words kept for the app to read.
   * Nothing is stored: the audio and text are only used to answer this request.
   */
  ai.post('/dictate', async (c) => {
    const audio = c.get('body');
    if (!audio.length || audio.length > MAX_AUDIO_BYTES) return c.json({ error: 'audio missing or too large' }, 413);
    const sec = Math.min(300, Math.max(1, Number(c.req.query('sec')) || 15));
    const over = await meter(c.env, c.get('pubkey'), sec);
    if (over) return c.json({ error: over }, 429);
    const spoken = SPOKEN_PROMPTS[c.req.query('spoken') ?? 'auto'] ?? {};
    const w = await c.env.AI.run(MODELS.whisper, {
      audio: b64(audio), vad_filter: true,
      ...(spoken.language ? { language: spoken.language } : {}),
      ...(spoken.prompt ? { initial_prompt: spoken.prompt } : {}),
    } as never) as { text?: string };
    const raw = (w.text ?? '').trim();
    const mode = c.req.query('mode') === 'tasks' ? 'tasks' : 'text';
    if (!raw) return c.json(mode === 'tasks' ? { tasks: [], raw } : { text: '', raw });
    const r = await c.env.AI.run(MODELS.llm, {
      messages: [{ role: 'system', content: mode === 'tasks' ? DICTATE_TASKS : DICTATE_TEXT }, { role: 'user', content: raw.slice(0, 6000) }],
      max_tokens: 1200, temperature: 0.1,
    } as never) as { response?: unknown };
    if (mode === 'tasks') {
      const j = parseJsonReply(r.response);
      const tasks = (Array.isArray(j?.tasks) ? j!.tasks : []).map((t) => clip(t, 200).replace(/^[\d.\-•*\s]+/, '').trim()).filter(Boolean).slice(0, 20);
      return c.json({ tasks: tasks.length ? tasks : [raw.slice(0, 200)], raw });
    }
    const text = typeof r.response === 'string' ? r.response.trim().replace(/^["“](.*)["”]$/s, '$1').replace(/,[ \t]*\n/g, '.\n').replace(/[ \t]+\n/g, '\n') : '';
    return c.json({ text: text || raw, raw });
  });

  /** {title, minutes, context} → {steps: [{title, min, type}]}: headlines only, minutes fitted to the total. */
  ai.post('/steps', async (c) => {
    const body = json<{ title?: string; minutes?: number; context?: string }>(c.get('body'));
    const title = clip(body?.title, 120).trim();
    const minutes = Math.min(180, Math.max(2, Math.round(Number(body?.minutes) || 15)));
    const context = clip(body?.context, 400).trim();
    if (!title) return c.json({ error: 'title required' }, 400);
    const over = await meter(c.env, c.get('pubkey'));
    if (over) return c.json({ error: over }, 429);
    const r = await c.env.AI.run(MODELS.llm, {
      messages: [
        { role: 'system', content: STEPS_SYSTEM },
        { role: 'user', content: `Habit: ${title}\nTotal minutes: ${minutes}${context ? `\nContext: ${context}` : ''}` },
      ],
      max_tokens: 400, temperature: 0.4,
    } as never) as { response?: unknown };
    const j = parseJsonReply(r.response);
    const list = Array.isArray(j?.steps) ? (j!.steps as Record<string, unknown>[]) : [];
    const steps = list.slice(0, 6).map((s) => ({
      title: sentenceCase(clip(s.title, 80).replace(/^[\d.\-•*\s]+/, '').trim()),
      min: Number(s.min),
      type: s.type === 'record' || s.type === 'check' ? s.type : 'timer',
    })).filter((s) => s.title);
    if (!steps.length) return c.json({ error: 'no steps came back, try again' }, 502);
    const mins = fitMinutes(steps.map((s) => s.min), minutes);
    return c.json({ steps: steps.map((s, i) => ({ ...s, min: mins[i] })).filter((s) => s.min > 0), model: MODELS.llm });
  });

  /** {text} → {lang, english, mood}. One call gives the translation and the mood. */
  ai.post('/analyze', async (c) => {
    const body = json<{ text?: string }>(c.get('body'));
    const text = clip(body?.text, MAX_TEXT).trim();
    if (!text) return c.json({ error: 'text required' }, 400);
    const over = await meter(c.env, c.get('pubkey'));
    if (over) return c.json({ error: over }, 429);
    const r = await c.env.AI.run(MODELS.llm, {
      messages: [{ role: 'system', content: ANALYZE_SYSTEM }, { role: 'user', content: text }],
      max_tokens: Math.min(2048, 200 + Math.ceil(text.length / 2)),
      temperature: 0.1,
      // No response_format: in tests JSON mode made this model return nulls and arrays; a plain prompt returns clean JSON.
    } as never) as { response?: unknown };
    const out = parseJsonReply(r.response);
    if (!out) return c.json({ error: 'model reply unreadable' }, 502);
    const rawLang = Array.isArray(out.lang) ? out.lang[0] : out.lang;
    const lang = typeof rawLang === 'string' && /^[a-z]{2,3}$/i.test(rawLang.trim()) ? rawLang.trim().toLowerCase() : undefined;
    const english = typeof out.english === 'string' && out.english.trim() && lang !== 'en' ? out.english.trim() : null;
    const m = Math.round(Number(out.mood));
    const mood = m >= 1 && m <= 5 ? m : null;
    return c.json({ lang, english, mood, model: MODELS.llm });
  });

  /** {texts: string[] ≤32} → {vectors: base64 int8[1024][]} (unit length × 127). Vectors are never stored server-side. */
  ai.post('/embed', async (c) => {
    const body = json<{ texts?: unknown[] }>(c.get('body'));
    const texts = (Array.isArray(body?.texts) ? body!.texts : []).slice(0, 32).map((t) => clip(t, 4000).trim() || '.');
    if (!texts.length) return c.json({ error: 'texts required' }, 400);
    const over = await meter(c.env, c.get('pubkey'));
    if (over) return c.json({ error: over }, 429);
    const r = await c.env.AI.run(MODELS.embed, { text: texts } as never) as { data?: number[][] };
    const vectors = (r.data ?? []).map((v) => {
      const norm = Math.hypot(...v) || 1;
      return b64(Uint8Array.from(Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round((x / norm) * 127))))));
    });
    return c.json({ vectors, dims: r.data?.[0]?.length ?? 0, model: MODELS.embed });
  });

  /** {period, today, facts, entries:[{n,date,text}]} → {text}: the Ask → Overview summary (plain-text sections; the app parses and checks it). */
  ai.post('/overview', async (c) => {
    const b = json<{ scope?: string; period?: string; today?: string; facts?: string; entries?: { n: number; date: string; text: string }[] }>(c.get('body'));
    const period = ['today', 'this week', 'this month'].includes(String(b?.period)) ? String(b!.period) : 'this week';
    const over = await meter(c.env, c.get('pubkey'));
    if (over) return c.json({ error: over }, 429);
    const entries = (Array.isArray(b?.entries) ? b!.entries : []).slice(0, 16)
      .map((e) => `[${Number(e.n) || 0}] ${clip(e.date, 60)}: ${clip(e.text, 700)}`).join('\n');
    const words = period === 'today' ? 140 : period === 'this week' ? 220 : 260;
    const r = await c.env.AI.run(MODELS.llm, {
      messages: [
        { role: 'system', content: (b?.scope === 'community' ? COMMUNITY_OVERVIEW : OVERVIEW_SYSTEM)(period, clip(b?.today, 60) || new Date().toDateString(), words) },
        { role: 'user', content: `FACTS (background only):\n${clip(b?.facts, 4000) || '(none)'}\n\nENTRIES (in time order):\n${entries || '(none)'}` },
      ],
      max_tokens: 700, temperature: 0.5,
    } as never) as { response?: unknown };
    const text = typeof r.response === 'string' ? r.response : '';
    if (!text.trim()) return c.json({ error: 'empty reply' }, 502);
    return c.json({ text, model: MODELS.llm });
  });

  /** {question, today, facts, entries:[{n,date,text}], history} → server-sent events, Workers AI format. */
  ai.post('/chat', async (c) => {
    const b = json<{ scope?: string; question?: string; today?: string; facts?: string; entries?: { n: number; date: string; text: string }[]; history?: { role: string; content: string }[] }>(c.get('body'));
    const question = clip(b?.question, 1000).trim();
    if (!question) return c.json({ error: 'question required' }, 400);
    const over = await meter(c.env, c.get('pubkey'));
    if (over) return c.json({ error: over }, 429);
    const entries = (Array.isArray(b?.entries) ? b!.entries : []).slice(0, 14)
      .map((e) => `[${Number(e.n) || 0}] ${clip(e.date, 60)}: ${clip(e.text, 800)}`).join('\n');
    const history = (Array.isArray(b?.history) ? b!.history : []).slice(-4)
      .filter((m) => m.role === 'user' || m.role === 'assistant').map((m) => ({ role: m.role, content: clip(m.content, 1500) }));
    const stream = await c.env.AI.run(MODELS.llm, {
      messages: [
        { role: 'system', content: (b?.scope === 'community' ? COMMUNITY_CHAT : CHAT_SYSTEM)(clip(b?.today, 60) || new Date().toDateString()) },
        ...history,
        { role: 'user', content: `FACTS:\n${clip(b?.facts, 4000) || '(none)'}\n\nENTRIES (in time order):\n${entries || '(none)'}\n\nQUESTION: ${question}` },
      ],
      stream: true, max_tokens: 700, temperature: 0.5,
    } as never) as ReadableStream;
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
  });

  return ai;
}
