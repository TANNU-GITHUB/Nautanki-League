import { env } from "../config/env.js";
import type { GameCategory } from "../types/game.js";
import { callGrokJson, getDirectorSource, isGrokConfigured } from "./grok.js";

export type CategoryOption = {
  id: GameCategory;
  label: string;
  description: string;
};

export const GAME_CATEGORIES: CategoryOption[] = [
  { id: "mix", label: "Mix", description: "Everything shuffled together" },
  { id: "bollywood", label: "Bollywood Movies", description: "Iconic Hindi films & scenes" },
  { id: "songs", label: "Songs", description: "Act out famous tracks" },
  { id: "actor", label: "Actor", description: "Famous actors & stars" },
  { id: "word", label: "Word", description: "Classic charades words" }
];

export const VALID_GAME_CATEGORIES = new Set<GameCategory>(GAME_CATEGORIES.map((item) => item.id));

export function normalizeGameCategory(value: unknown): GameCategory {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "bollywood movies" || raw === "movies" || raw === "hollywood") return "bollywood";
  if (raw === "song" || raw === "songs") return "songs";
  if (raw === "actors" || raw === "actor" || raw === "characters" || raw === "character") return "actor";
  if (raw === "words" || raw === "word") return "word";
  const candidate = raw as GameCategory;
  return VALID_GAME_CATEGORIES.has(candidate) ? candidate : "mix";
}

export function getCategoryLabel(category: GameCategory): string {
  return GAME_CATEGORIES.find((item) => item.id === category)?.label ?? "Mix";
}

export type PromptTemplate = {
  category: Exclude<GameCategory, "mix">;
  title: string;
  prompt: string;
  hint: string;
  botWrongGuesses: string[];
};

export type GeneratedPrompt = {
  category: Exclude<GameCategory, "mix">;
  categoryLabel: string;
  title: string;
  prompt: string;
  hint: string;
  wordMask: string;
  wordMeta: string;
  revealOrder: number[];
  botClue: string;
  source: "groq" | "grok" | "gemini" | "bank";
  botWrongGuesses: string[];
};

const PROMPT_BANK: PromptTemplate[] = [
  // BOLLYWOOD MOVIES
  { category: "bollywood", title: "Dilwale Dulhania Le Jayenge", prompt: "Stretch one arm out while running in slow motion alongside an imaginary moving train.", hint: "Classic 90s romance finale on a railway platform.", botWrongGuesses: ["kuch kuch hota hai", "chennai express", "jab we met", "mohabbatein"] },
  { category: "bollywood", title: "Sholay", prompt: "Act out holding your shoulder, tossing a coin, and laughing like a dramatic desert villain.", hint: "Iconic friendship and dacoit classic from 1975.", botWrongGuesses: ["don", "lagaan", "deewar", "zanjeer"] },
  { category: "bollywood", title: "3 Idiots", prompt: "Tap your chest repeatedly, then point at three imaginary college students laughing.", hint: "Engineering college comedy about chasing passion.", botWrongGuesses: ["munna bhai", "chhichhore", "taare zameen par", "pk"] },
  { category: "bollywood", title: "Pushpa", prompt: "Brush the back of your hand across your chin with swagger and tilt your shoulder while walking slowly.", hint: "Famous fearless smuggler action movie.", botWrongGuesses: ["kgf", "singham", "bodyguard", "dabangg"] },
  { category: "bollywood", title: "Dangal", prompt: "Crouch like a wrestler, grab an imaginary opponent's shoulder, and cheer like a strict proud coach.", hint: "Based on champion wrestling sisters.", botWrongGuesses: ["sultan", "mary kom", "chak de india", "bhag milkha bhag"] },
  { category: "bollywood", title: "Bahubali", prompt: "Mime lifting a giant heavy waterfall statue onto your shoulder and marching uphill heroically.", hint: "Epic kingdom saga with a famous cliffhanger.", botWrongGuesses: ["rrr", "padmaavat", "bajirao mastani", "jodhaa akbar"] },
  { category: "bollywood", title: "Zindagi Na Milegi Dobara", prompt: "Drive a convertible with the wind in your hair, throw imaginary tomatoes, and jump from a plane.", hint: "Road trip movie with three best friends in Spain.", botWrongGuesses: ["dil chahta hai", "yeh jawaani hai deewani", "tamasha", "rockstar"] },
  { category: "bollywood", title: "Drishyam", prompt: "Keep nodding calmly while counting dates on your fingers and holding up imaginary movie tickets.", hint: "Suspense thriller about a clever family alibi.", botWrongGuesses: ["kahaani", "andhadhun", "talaash", "special 26"] },
  { category: "bollywood", title: "Lagaan", prompt: "Swing an imaginary wooden cricket bat under a blazing sun and wipe sweat off your forehead.", hint: "A village team plays a match to cancel taxes.", botWrongGuesses: ["ms dhoni", "chak de india", "83", "iqbal"] },
  { category: "bollywood", title: "Hera Pheri", prompt: "Answer an imaginary landline phone in total panic, then wave your arms wildly like a confused trio.", hint: "Comedy of errors caused by a wrong phone number.", botWrongGuesses: ["golmaal", "dhamaal", "welcome", "hungama"] },
  { category: "bollywood", title: "Chennai Express", prompt: "Sprint onto a departing train, grab an outstretched hand, and do a dramatic South Indian lungi step.", hint: "Action-comedy journey from Mumbai to Rameshwaram.", botWrongGuesses: ["jab we met", "ra one", "happy new year", "dilwale"] },
  { category: "bollywood", title: "Kuch Kuch Hota Hai", prompt: "Play one-on-one basketball excitedly, then adjust a red friendship band and smile shyly.", hint: "College love triangle from 1998.", botWrongGuesses: ["kal ho naa ho", "student of the year", "kabhi khushi kabhie gham", "dil to pagal hai"] },

  // SONGS
  { category: "songs", title: "Chaiyya Chaiyya", prompt: "Balance cautiously on top of a moving train while grooving gracefully with arms outstretched.", hint: "Iconic Bollywood dance track filmed on a train roof.", botWrongGuesses: ["dola re", "kajra re", "munni badnaam", "bole chudiyan"] },
  { category: "songs", title: "Naatu Naatu", prompt: "Hold imaginary suspenders, bounce energetically on alternating heels, and keep tempo with your partner.", hint: "High-energy Oscar-winning dance duet.", botWrongGuesses: ["lungi dance", "bhangra", "malhari", "gangnam style"] },
  { category: "songs", title: "Gangnam Style", prompt: "Cross your wrists in front of you and bounce as if riding an invisible galloping horse.", hint: "Viral Korean pop dance hit.", botWrongGuesses: ["macarena", "despacito", "moonwalk", "shape of you"] },
  { category: "songs", title: "Moonwalk", prompt: "Tip an imaginary fedora, grab your collar, and glide smoothly backward on your toes.", hint: "Signature dance move of the King of Pop.", botWrongGuesses: ["thriller", "billie jean", "beat it", "smooth criminal"] },
  { category: "songs", title: "Lungi Dance", prompt: "Tuck up an imaginary cloth wrap at your knees, put on sunglasses, and do a confident hop step.", hint: "Upbeat tribute track to a South Indian superstar.", botWrongGuesses: ["chammak challo", "badtameez dil", "kala chashma", "kar gayi chull"] },
  { category: "songs", title: "Shape of You", prompt: "Pretend to jump rope like a boxer, flex in a mirror, then smooth your shoulders into a groovy sway.", hint: "Global pop smash with a catchy marimba beat.", botWrongGuesses: ["believer", "uptown funk", "blinding lights", "perfect"] },
  { category: "songs", title: "Kala Chashma", prompt: "Slowly slide imaginary dark shades onto your nose, tilt your head, and groove with big shoulder pops.", hint: "Wedding floor favorite about cool dark eyewear.", botWrongGuesses: ["desi girl", "gallan goodiyaan", "senorita", "london thumakda"] },
  { category: "songs", title: "Kajra Re", prompt: "Outline big kohl eyes with your finger, twirl gracefully, and strike a classic qawwali pose.", hint: "Famous dance number featuring three superstars together.", botWrongGuesses: ["dola re dola", "munni badnaam hui", "sheila ki jawani", "pinga"] },
  { category: "songs", title: "Badtameez Dil", prompt: "Hold an imaginary drink, shake your shoulders carefree, and point playfully while spinning around.", hint: "Energetic wedding party anthem from 2013.", botWrongGuesses: ["balam pichkari", "ghagra", "dilliwaali girlfriend", "ilahi"] },
  { category: "songs", title: "Tum Hi Ho", prompt: "Stand in imaginary rain holding a jacket over two people and sing softly with a hand on your heart.", hint: "Soulful romantic ballad from Aashiqui 2.", botWrongGuesses: ["channa mereya", "kesariya", "gerua", "raabta"] },

  // ACTOR
  { category: "actor", title: "Shah Rukh Khan", prompt: "Stretch both arms wide open slowly, tilt your head slightly, and flash a charming dimpled smile.", hint: "Bollywood's King of Romance known for open-arm poses.", botWrongGuesses: ["salman khan", "aamir khan", "ranbir kapoor", "hrithik roshan"] },
  { category: "actor", title: "Amitabh Bachchan", prompt: "Stand tall, clasp your hands behind your back, adjust an imaginary shawl, and nod with deep authority.", hint: "Legendary Bollywood megastar with a deep baritone voice.", botWrongGuesses: ["dharmendra", "rajesh khanna", "anil kapoor", "jackie shroff"] },
  { category: "actor", title: "Salman Khan", prompt: "Tuck imaginary sunglasses behind your collar, show a wrist bracelet, and bounce your shoulders.", hint: "Bollywood action star famous for his bracelet and swagger.", botWrongGuesses: ["sanjay dutt", "sunny deol", "akshay kumar", "ajay devgn"] },
  { category: "actor", title: "Hrithik Roshan", prompt: "Do a razor-sharp shoulder wave, flash an extra-thumb wave, and strike a chiseled superhero pose.", hint: "Bollywood star famous for electrifying dance moves.", botWrongGuesses: ["tiger shroff", "shahid kapoor", "varun dhawan", "john abraham"] },
  { category: "actor", title: "Rajinikanth", prompt: "Flip imaginary sunglasses upward, catch them smoothly onto your nose, and walk forward effortlessly.", hint: "South Indian superstar famous for stylishly flipping shades.", botWrongGuesses: ["kamal haasan", "prabhas", "allu arjun", "yash"] },
  { category: "actor", title: "Deepika Padukone", prompt: "Do a graceful royal twirl, raise one eyebrow elegantly, and wave softly from a movie premiere.", hint: "Leading actress known for Padmaavat and Chennai Express.", botWrongGuesses: ["priyanka chopra", "alia bhatt", "katrina kaif", "kareena kapoor"] },
  { category: "actor", title: "Aamir Khan", prompt: "Push up round glasses thoughtfully, tap your forehead solving a puzzle, and cheer like a proud coach.", hint: "Mr. Perfectionist known for 3 Idiots and Lagaan.", botWrongGuesses: ["shah rukh khan", "irrfan khan", "saif ali khan", "r madhavan"] },
  { category: "actor", title: "Ranveer Singh", prompt: "Bounce wildly with unstoppable energy, twirl a handlebar mustache, and rap enthusiastically.", hint: "High-energy star from Gully Boy and Bajirao Mastani.", botWrongGuesses: ["ranbir kapoor", "vicky kaushal", "kartik aaryan", "ayushmann khurrana"] },
  { category: "actor", title: "Charlie Chaplin", prompt: "Waddle with feet turned outward, twirl an imaginary bamboo cane, and tip a small bowler hat.", hint: "Silent-era comedy legend with a bowler hat and cane.", botWrongGuesses: ["mr bean", "jim carrey", "buster keaton", "raj kapoor"] },
  { category: "actor", title: "Jackie Chan", prompt: "Throw rapid martial arts blocks, pretend to stub your toe comically, and jump over an imaginary chair.", hint: "Martial arts comedy legend who performs his own stunts.", botWrongGuesses: ["bruce lee", "jet li", "donnie yen", "tiger shroff"] },

  // WORD
  { category: "word", title: "Brush Your Teeth", prompt: "Squeeze a tiny tube onto a small stick, scrub furiously side to side, rinse, and spit.", hint: "Daily morning bathroom routine.", botWrongGuesses: ["washing face", "shaving", "flossing", "gargling"] },
  { category: "word", title: "Selfie Stick", prompt: "Extend a long imaginary pole outward, bunch friends together behind you, pout, and tap a clicker.", hint: "Popular tourist gadget for wide group photos.", botWrongGuesses: ["fishing rod", "microphone", "umbrella", "tripod"] },
  { category: "word", title: "Traffic Jam", prompt: "Grip a steering wheel, honk repeatedly, drum your fingers impatiently, and groan at the car ahead.", hint: "Frustrating daily commute standstill.", botWrongGuesses: ["car race", "parking lot", "driving test", "road trip"] },
  { category: "word", title: "Roller Coaster", prompt: "Pull an imaginary safety bar over your shoulders, climb slowly up, then throw both hands up screaming.", hint: "Thrilling amusement park ride with steep drops.", botWrongGuesses: ["airplane takeoff", "skydiving", "bungee jumping", "ferris wheel"] },
  { category: "word", title: "Invisible Wall", prompt: "Flatten both palms in front of you and lean carefully as if pressing against solid clear glass.", hint: "Classic silent street performer illusion.", botWrongGuesses: ["window cleaner", "pushing a door", "mime trick", "glass box"] },
  { category: "word", title: "Cooking Maggi", prompt: "Tear open a small packet, break crunchy squares into boiling water, sprinkle seasoning, and slurp eagerly.", hint: "Everyone's favorite two-minute late-night snack.", botWrongGuesses: ["making soup", "pasta chef", "boiling tea", "frying eggs"] },
  { category: "word", title: "Sleepwalking", prompt: "Close both eyes tightly, lift both arms straight ahead like a zombie, and shuffle slowly bumping into things.", hint: "Walking around your house while fast asleep.", botWrongGuesses: ["zombie attack", "blindfolded", "ghost hunt", "daydreaming"] },
  { category: "word", title: "Fishing", prompt: "Whip an imaginary rod forward, wait calmly yawning, then jerk back wildly cranking a reel.", hint: "Patient waterside hobby to catch dinner.", botWrongGuesses: ["golf swing", "kite flying", "rowing boat", "tug of war"] },
  { category: "word", title: "Cricket", prompt: "Take guard at an imaginary crease, swing a bat for a six, and raise both arms to celebrate.", hint: "India's most loved bat-and-ball sport.", botWrongGuesses: ["baseball", "tennis", "golf", "badminton"] },
  { category: "word", title: "Umbrella", prompt: "Look up at imaginary raindrops, push open a folding canopy overhead, and walk briskly through puddles.", hint: "Handheld shelter you open when it rains.", botWrongGuesses: ["parachute", "raincoat", "walking stick", "tent"] }
];

export function buildRevealOrder(title: string): number[] {
  const chars = Array.from(title.trim());
  const letterIndices: number[] = [];
  chars.forEach((char, idx) => {
    if (/[a-z0-9]/i.test(char)) letterIndices.push(idx);
  });
  const order = [...letterIndices];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

export function buildWordMask(title: string, revealCount = 0, revealOrder?: number[]): string {
  const chars = Array.from(title.trim());
  const letterIndices: number[] = [];
  chars.forEach((char, idx) => {
    if (/[a-z0-9]/i.test(char)) letterIndices.push(idx);
  });

  const maxReveal = Math.max(0, letterIndices.length - 1);
  const count = Math.max(0, Math.min(revealCount, maxReveal));
  const source = revealOrder && revealOrder.length ? revealOrder : letterIndices;
  const revealed = new Set<number>(source.slice(0, count));

  return chars
    .map((char, idx) => {
      if (char === " ") return "  ";
      if (!/[a-z0-9]/i.test(char)) return char;
      return revealed.has(idx) ? char.toUpperCase() : "_";
    })
    .join(" ")
    .replace(/\s{4,}/g, "   /   ");
}

export function buildWordMeta(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const letters = (title.match(/[a-z0-9]/gi) ?? []).length;
  return `${words.length} ${words.length === 1 ? "word" : "words"} · ${letters} ${letters === 1 ? "letter" : "letters"}`;
}

const STOP_HINT_WORDS = new Set(["the", "and", "for", "are", "was", "you", "his", "her", "one", "two", "all", "not", "but", "out", "your"]);

/** Ensures a clue or hint shown publicly never leaks exact title words. */
export function sanitizeBotClue(text: string, title: string): string {
  const blockedWords = title
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_HINT_WORDS.has(word));
  let output = text;
  for (const word of blockedWords) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    output = output.replace(new RegExp(`\\b${escaped}\\b`, "gi"), "____");
  }
  return output;
}

function getDefaultBotWrongGuesses(category: Exclude<GameCategory, "mix">): string[] {
  const fallbacks: Record<Exclude<GameCategory, "mix">, string[]> = {
    bollywood: ["dilwale", "kuch kuch hota hai", "pathaan", "golmaal", "kabhi khushi kabhie gham"],
    songs: ["party anthem", "dance track", "pop classic", "love ballad", "rock song"],
    actor: ["shah rukh khan", "amitabh bachchan", "salman khan", "deepika padukone", "charlie chaplin"],
    word: ["morning routine", "sports move", "daily habit", "street act", "funny dance"]
  };
  return fallbacks[category];
}

function pickFromBank(category: GameCategory, usedTitles: string[], easy = false): PromptTemplate {
  const usedSet = new Set(usedTitles.map((item) => item.trim().toLowerCase()));
  const pool = category === "mix"
    ? PROMPT_BANK
    : PROMPT_BANK.filter((item) => item.category === category);
  const candidates = pool.length ? pool : PROMPT_BANK;
  const unused = candidates.filter((item) => !usedSet.has(item.title.trim().toLowerCase()));
  let finalPool = unused.length ? unused : candidates;
  if (easy) {
    // Prefer short, super iconic 1-2 word answers that are easy to mime visually.
    const easyPool = finalPool.filter((item) => item.title.trim().split(/\s+/).length <= 2 && item.title.length <= 16);
    if (easyPool.length) finalPool = easyPool;
  }
  return finalPool[Math.floor(Math.random() * finalPool.length)] ?? PROMPT_BANK[0]!;
}

function toGeneratedPrompt(template: PromptTemplate, source: "groq" | "grok" | "gemini" | "bank"): GeneratedPrompt {
  const revealOrder = buildRevealOrder(template.title);
  return {
    category: template.category,
    categoryLabel: getCategoryLabel(template.category).toUpperCase(),
    title: template.title,
    prompt: template.prompt,
    hint: sanitizeBotClue(template.hint, template.title),
    wordMask: buildWordMask(template.title, 0, revealOrder),
    wordMeta: buildWordMeta(template.title),
    revealOrder,
    botClue: sanitizeBotClue(template.prompt, template.title),
    source,
    botWrongGuesses: template.botWrongGuesses.length ? template.botWrongGuesses : getDefaultBotWrongGuesses(template.category)
  };
}

export async function generatePrompt(
  category: GameCategory,
  usedTitles: string[] = [],
  options: { easy?: boolean } = {}
): Promise<GeneratedPrompt> {
  const easy = Boolean(options.easy);
  const targetCategoryLabel = getCategoryLabel(category);
  const usedSet = new Set(usedTitles.map((item) => item.trim().toLowerCase()));
  const avoided = usedTitles.slice(-16).join(", ") || "none";
  const difficultyInstruction = easy
    ? "Difficulty: VERY EASY (for a 3D bot actor!). Pick a universally famous, super recognizable 1 to 2 word answer that can be acted out unmistakably with simple, big, obvious everyday gestures (e.g. Sholay, Lagaan, Fishing, Brush Your Teeth, Moonwalk, Gangnam Style, Cricket, Shah Rukh Khan)."
    : "Difficulty: FUN PARTY LEVEL (iconic, well-known, actable without speaking).";

  // 1. Main creative task: try Groq / Grok first for fresh Dumb Charades + Skribbl prompts.
  if (isGrokConfigured()) {
    try {
      const system = [
        "Generate ONE fun, iconic prompt for a live Dumb Charades + Skribbl party guessing game.",
        'Return ONLY valid JSON: {"subCategory":"bollywood","title":"...","prompt":"...","hint":"..."}'
      ].join("\n");
      const prompt = [
        `Theme: ${targetCategoryLabel} (one of: Bollywood Movies, Songs, Actor, Word).`,
        category === "mix" ? "Pick any theme from bollywood, songs, actor, or word." : `Keep it strictly in the ${targetCategoryLabel} theme.`,
        difficultyInstruction,
        `Do NOT repeat any of these already used answers: ${avoided}.`,
        "Rules:",
        easy
          ? "- title: VERY EASY, super famous answer (1 to 2 short words, plain letters/spaces only)."
          : "- title: short, iconic answer (1 to 4 words, plain letters/spaces only).",
        easy
          ? "- prompt: 1 super clear, simple Dumb Charades instruction with 3 obvious big gestures a 3D bot can mime (MUST NOT contain the answer title words!)."
          : "- prompt: 1 vivid Dumb Charades instruction explaining HOW to act it silently (MUST NOT contain the answer title words!).",
        "- hint: 1 short helpful Skribbl-style clue about its vibe/era/type (MUST NOT contain the answer title words!)."
      ].join("\n");

      const parsed = await callGrokJson<{ subCategory?: string; title?: string; prompt?: string; hint?: string }>({
        system,
        prompt,
        timeoutMs: 6_000
      });
      if (parsed) {
        const title = String(parsed.title ?? "").trim();
        const promptText = String(parsed.prompt ?? "").trim();
        const hintText = String(parsed.hint ?? "").trim();
        const subCategoryRaw = category === "mix" ? normalizeGameCategory(parsed.subCategory) : category;
        const subCategory: Exclude<GameCategory, "mix"> = subCategoryRaw === "mix" ? "bollywood" : subCategoryRaw;
        if (title.length >= 2 && title.length <= 42 && promptText.length >= 10 && hintText.length >= 6 && !usedSet.has(title.toLowerCase())) {
          return toGeneratedPrompt({
            category: subCategory,
            title,
            prompt: promptText,
            hint: hintText,
            botWrongGuesses: getDefaultBotWrongGuesses(subCategory)
          }, getDirectorSource());
        }
      }
    } catch (error) {
      console.warn("[prompts] Grok prompt generator unavailable; falling back to Gemini:", error instanceof Error ? error.message : error);
    }
  }

  // 2. Secondary fallback: try Gemini if configured.
  if (env.GEMINI_API_KEY) {
    try {
      const input = [
        "Generate ONE fun, well-known prompt for a live Dumb Charades + Skribbl party guessing game.",
        `Theme: ${targetCategoryLabel} (one of: Bollywood Movies, Songs, Actor, Word).`,
        category === "mix" ? "Pick any theme from bollywood, songs, actor, or word." : `Keep it strictly in the ${targetCategoryLabel} theme.`,
        difficultyInstruction,
        `Do NOT repeat any of these already used answers: ${avoided}.`,
        "Rules:",
        easy
          ? "- title: VERY EASY, super famous answer (1 to 2 short words, plain letters/spaces only)."
          : "- title: short, iconic answer (1 to 4 words, plain letters/spaces only).",
        "- prompt: 1 short Dumb Charades instruction explaining HOW to act it silently (MUST NOT contain the answer title words!).",
        "- hint: 1 short Skribbl-style clue about its vibe/era/type (MUST NOT contain the answer title words!).",
        'Return ONLY valid JSON: {"subCategory":"bollywood","title":"...","prompt":"...","hint":"..."}'
      ].join("\n");

      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          model: env.GEMINI_MODEL,
          store: false,
          input,
          response_format: {
            type: "object",
            properties: {
              subCategory: { type: "string" },
              title: { type: "string" },
              prompt: { type: "string" },
              hint: { type: "string" }
            },
            required: ["subCategory", "title", "prompt", "hint"],
            additionalProperties: false
          }
        }),
        signal: AbortSignal.timeout(4_500)
      });

      if (!response.ok) throw new Error(`Gemini prompt generation returned HTTP ${response.status}`);
      const body = await response.json() as { steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
      const output = (body.steps ?? []).filter((step) => step.type === "model_output").flatMap((step) => step.content ?? []).map((part) => part.text ?? "").join("\n");
      const jsonText = output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1);
      const parsed = JSON.parse(jsonText) as { subCategory?: string; title?: string; prompt?: string; hint?: string };
      const title = String(parsed.title ?? "").trim();
      const promptText = String(parsed.prompt ?? "").trim();
      const hintText = String(parsed.hint ?? "").trim();
      const subCategoryRaw = category === "mix" ? normalizeGameCategory(parsed.subCategory) : category;
      const subCategory: Exclude<GameCategory, "mix"> = subCategoryRaw === "mix" ? "bollywood" : subCategoryRaw;

      if (title.length >= 2 && title.length <= 42 && promptText.length >= 10 && hintText.length >= 6 && !usedSet.has(title.toLowerCase())) {
        return toGeneratedPrompt({
          category: subCategory,
          title,
          prompt: promptText,
          hint: hintText,
          botWrongGuesses: getDefaultBotWrongGuesses(subCategory)
        }, "gemini");
      }
    } catch (error) {
      console.warn("[prompts] Gemini prompt generator unavailable; using curated bank:", error instanceof Error ? error.message : error);
    }
  }

  return toGeneratedPrompt(pickFromBank(category, usedTitles, easy), "bank");
}
