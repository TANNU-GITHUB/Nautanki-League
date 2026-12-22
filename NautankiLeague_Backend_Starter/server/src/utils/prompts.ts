import { env } from "../config/env.js";
import type { GameCategory } from "../types/game.js";
import { callGrokJson, getDirectorSource, isGrokConfigured } from "./grok.js";

export type CategoryOption = {
  id: GameCategory;
  label: string;
  description: string;
};

export const GAME_CATEGORIES: CategoryOption[] = [
  { id: "mix", label: "All Mix", description: "Everything shuffled together" },
  { id: "bollywood", label: "Bollywood", description: "Desi movies, scenes & classics" },
  { id: "hollywood", label: "Hollywood", description: "Blockbusters & global hits" },
  { id: "movies", label: "Movies", description: "Iconic films worldwide" },
  { id: "songs", label: "Songs", description: "Act out famous tracks" },
  { id: "characters", label: "Characters", description: "Unforgettable personas" },
  { id: "words", label: "Words & Acts", description: "Classic Dumb Charades words" }
];

export const VALID_GAME_CATEGORIES = new Set<GameCategory>(GAME_CATEGORIES.map((item) => item.id));

export function normalizeGameCategory(value: unknown): GameCategory {
  const candidate = String(value ?? "").trim().toLowerCase() as GameCategory;
  return VALID_GAME_CATEGORIES.has(candidate) ? candidate : "mix";
}

export function getCategoryLabel(category: GameCategory): string {
  return GAME_CATEGORIES.find((item) => item.id === category)?.label ?? "All Mix";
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
  botClue: string;
  source: "groq" | "grok" | "gemini" | "bank";
  botWrongGuesses: string[];
};

const PROMPT_BANK: PromptTemplate[] = [
  // BOLLYWOOD
  { category: "bollywood", title: "DDLJ Train Scene", prompt: "Stretch one arm out while running in slow motion alongside an imaginary moving train.", hint: "Classic 90s romance finale on a railway platform.", botWrongGuesses: ["railroad chase", "kuch kuch hota hai", "missing the bus", "goodbye wave"] },
  { category: "bollywood", title: "Sholay", prompt: "Act out holding your shoulder, tossing a coin, and laughing like a dramatic desert villain.", hint: "Iconic friendship and dacoit classic from 1975.", botWrongGuesses: ["cowboy duel", "old action movie", "don", "lagaan"] },
  { category: "bollywood", title: "3 Idiots", prompt: "Tap your chest repeatedly saying all is calm, then point at three imaginary students laughing.", hint: "Engineering college comedy about chasing passion.", botWrongGuesses: ["munna bhai", "college comedy", "chhichhore", "taare zameen par"] },
  { category: "bollywood", title: "Pushpa", prompt: "Brush the back of your hand across your chin with swagger and tilt your shoulder while walking slowly.", hint: "Famous fearless smuggler action movie.", botWrongGuesses: ["kgf", "singham", "bodyguard", "dabangg"] },
  { category: "bollywood", title: "Dangal", prompt: "Crouch like a wrestler, grab an imaginary opponent's shoulder, and cheer like a strict proud coach.", hint: "Based on champion wrestling sisters.", botWrongGuesses: ["sultan", "mary kom", "boxing movie", "chak de india"] },
  { category: "bollywood", title: "Bahubali", prompt: "Mime lifting a giant heavy waterfall statue onto your shoulder and marching uphill heroically.", hint: "Epic kingdom saga with a famous cliffhanger.", botWrongGuesses: ["rrr", "gladiator", "hercules", "padmaavat"] },
  { category: "bollywood", title: "Zindagi Na Milegi Dobara", prompt: "Drive a convertible with the wind in your hair, throw imaginary tomatoes, and jump from a plane.", hint: "Road trip movie with three best friends in Spain.", botWrongGuesses: ["dil chahta hai", "road trip", "yeh jawaani hai deewani", "skydiving"] },
  { category: "bollywood", title: "Drishyam", prompt: "Keep nodding calmly while counting dates on your fingers and holding up imaginary movie tickets.", hint: "Suspense thriller about a clever family alibi.", botWrongGuesses: ["detective story", "kahaani", "andhadhun", "courtroom drama"] },
  { category: "bollywood", title: "Lagaan", prompt: "Swing an imaginary wooden cricket bat under a blazing sun and wipe sweat off your forehead.", hint: "A village team plays a match to cancel taxes.", botWrongGuesses: ["ms dhoni", "cricket match", "chak de india", "83 movie"] },
  { category: "bollywood", title: "Hera Pheri", prompt: "Answer an imaginary landline phone in total panic, then wave your arms wildly like a confused trio.", hint: "Comedy of errors caused by a wrong phone number.", botWrongGuesses: ["golmaal", "dhamaal", "welcome", "hungama"] },

  // HOLLYWOOD
  { category: "hollywood", title: "Titanic", prompt: "Stand at the front of an imaginary ship, stretch both arms wide into the wind, then shiver coldly.", hint: "Famous ocean liner romance from 1997.", botWrongGuesses: ["cruise ship", "flying bird", "cast away", "pirates of the caribbean"] },
  { category: "hollywood", title: "The Matrix", prompt: "Hold up one palm calmly, then bend all the way backward dodging bullets in ultra slow motion.", hint: "Red pill or blue pill sci-fi classic.", botWrongGuesses: ["john wick", "inception", "blade runner", "slow motion dodge"] },
  { category: "hollywood", title: "Jurassic Park", prompt: "Hold two imaginary drinks shaking from footsteps, then peek quietly over a tall fence at a giant.", hint: "Prehistoric island theme park adventure.", botWrongGuesses: ["godzilla", "king kong", "dinosaur chase", "jumanji"] },
  { category: "hollywood", title: "Home Alone", prompt: "Slap both cheeks with wide eyes in shock, then sneak around placing imaginary booby traps.", hint: "Holiday comedy about a kid defending his house.", botWrongGuesses: ["elf", "grinch", "ghostbusters", "scared kid"] },
  { category: "hollywood", title: "Inception", prompt: "Spin an imaginary tiny top on a table and stare at it intently without blinking.", hint: "Dreams inside dreams heist thriller.", botWrongGuesses: ["interstellar", "shutter island", "magic trick", "tenet"] },
  { category: "hollywood", title: "Forrest Gump", prompt: "Sit on a bench offering imaginary chocolates, then suddenly start jogging fast in place.", hint: "Life is full of sweet surprises.", botWrongGuesses: ["marathon runner", "park bench", "cast away", "big"] },
  { category: "hollywood", title: "Avatar", prompt: "Act tall and graceful, pull back an imaginary bow, and gently touch glowing floating particles.", hint: "Lush alien world with towering blue natives.", botWrongGuesses: ["avatar the last airbender", "robin hood", "star wars", "guardians of the galaxy"] },
  { category: "hollywood", title: "The Lion King", prompt: "Lift an imaginary baby cub high toward the sunrise while everyone bows around you.", hint: "Animated savanna kingdom musical.", botWrongGuesses: ["tarzan", "jungle book", "madagascar", "baby shower"] },
  { category: "hollywood", title: "Jaws", prompt: "Paddle anxiously on a surfboard, then hold one hand on top of your head like a circling fin.", hint: "Beach thriller about an ocean predator.", botWrongGuesses: ["shark attack", "finding nemo", "deep blue sea", "swimming race"] },
  { category: "hollywood", title: "Interstellar", prompt: "Float slowly in zero gravity, push imaginary books off a shelf, and wipe away tears reading messages.", hint: "Deep-space mission through a wormhole.", botWrongGuesses: ["gravity", "the martian", "apollo 13", "librarian ghost"] },

  // MOVIES (Mix of iconic films)
  { category: "movies", title: "Kung Fu Panda", prompt: "Slurp a giant bowl of noodles with chopsticks, pat your round belly, then strike a heroic martial stance.", hint: "An unlikely dumpling-loving warrior.", botWrongGuesses: ["karate kid", "ratatouille", "jackie chan", "noodle chef"] },
  { category: "movies", title: "Ratatouille", prompt: "Pull gently on imaginary hair under a tall chef hat while stirring a bubbling soup pot.", hint: "Animated Parisian kitchen comedy.", botWrongGuesses: ["masterchef", "cooking show", "the bear", "chef"] },
  { category: "movies", title: "Finding Nemo", prompt: "Paddle one tiny arm faster than the other and squint nervously searching the ocean floor.", hint: "An overprotective dad crosses the sea.", botWrongGuesses: ["little mermaid", "shark tale", "aquaman", "dory"] },
  { category: "movies", title: "Frozen", prompt: "Swirl your hands upward creating swirling snow, stomp your foot, and shut an imaginary ice door.", hint: "Sisters in a chilly fairytale kingdom.", botWrongGuesses: ["ice age", "snow white", "elsa winter", "narnia"] },
  { category: "movies", title: "Spider-Man", prompt: "Flick two fingers from your wrist, yank imaginary webs across the room, and pose crouching.", hint: "Friendly neighborhood wall-crawler.", botWrongGuesses: ["batman", "tarzan", "superman", "ant-man"] },
  { category: "movies", title: "Toy Story", prompt: "Look around suspiciously, then abruptly drop completely stiff like an inanimate figure.", hint: "Playthings that come alive when nobody looks.", botWrongGuesses: ["puppet show", "freeze dance", "minions", "lego movie"] },
  { category: "movies", title: "Gully Boy", prompt: "Adjust an imaginary hoodie, tap a beat on your chest, and spit energetic rhymes into a mic.", hint: "Underground street rapper chasing a dream.", botWrongGuesses: ["8 mile", "rockstar", "concert singer", "rap battle"] },
  { category: "movies", title: "Pirates of the Caribbean", prompt: "Stagger slightly like you have sea legs, check a spinning compass, and raise a sword.", hint: "Treasure-hunting swashbucklers on the high seas.", botWrongGuesses: ["one piece", "treasure island", "hook", "peter pan"] },

  // SONGS
  { category: "songs", title: "Chaiyya Chaiyya", prompt: "Balance cautiously on top of a moving train while grooving gracefully with arms outstretched.", hint: "Iconic Bollywood dance track filmed on a train roof.", botWrongGuesses: ["train dance", "bollywood party", "dola re", "kajra re"] },
  { category: "songs", title: "Naatu Naatu", prompt: "Hold imaginary suspenders, bounce energetically on alternating heels, and keep tempo with your partner.", hint: "High-energy Oscar-winning dance duet.", botWrongGuesses: ["lungi dance", "bhangra", "tap dance", "gangnam style"] },
  { category: "songs", title: "Gangnam Style", prompt: "Cross your wrists in front of you and bounce as if riding an invisible galloping horse.", hint: "Viral Korean pop dance hit.", botWrongGuesses: ["horse riding", "cowboy dance", "kpop hit", "macarena"] },
  { category: "songs", title: "Moonwalk", prompt: "Tip an imaginary fedora, grab your collar, and glide smoothly backward on your toes.", hint: "Signature dance move of the King of Pop.", botWrongGuesses: ["thriller", "billie jean", "disco fever", "ice skating"] },
  { category: "songs", title: "Lungi Dance", prompt: "Tuck up an imaginary cloth wrap at your knees, put on sunglasses, and do a confident hop step.", hint: "Upbeat tribute track to a South Indian superstar.", botWrongGuesses: ["south movie song", "sunglasses dance", "chammak challo", "badtameez dil"] },
  { category: "songs", title: "Shape of You", prompt: "Pretend to jump rope like a boxer, flex in a mirror, then smooth your shoulders into a groovy sway.", hint: "Global pop smash with a catchy marimba beat.", botWrongGuesses: ["eye of the tiger", "gym workout", "believer", "uptown funk"] },
  { category: "songs", title: "Kala Chashma", prompt: "Slowly slide imaginary dark shades onto your nose, tilt your head, and groove with big shoulder pops.", hint: "Wedding floor favorite about cool eyewear.", botWrongGuesses: ["desi girl", "sunglasses song", "gallan goodiyaan", "senorita"] },
  { category: "songs", title: "We Will Rock You", prompt: "Do a loud rhythmic stomp-stomp-clap pattern twice, then strum an imaginary electric guitar.", hint: "Stadium anthem from a legendary rock band.", botWrongGuesses: ["rock concert", "air guitar", "bohemian rhapsody", "thunder"] },

  // CHARACTERS
  { category: "characters", title: "Jack Sparrow", prompt: "Weave side to side dramatically, blink with mischievous eyes, and wave your fingers loosely.", hint: "Eccentric captain with braided hair and a compass.", botWrongGuesses: ["pirate king", "hook", "blackbeard", "drunk sailor"] },
  { category: "characters", title: "Iron Man", prompt: "Tap your chest glow circle, raise your palms forward like jet repulsors, and snap your fingers.", hint: "Genius billionaire in a red and gold armored suit.", botWrongGuesses: ["robocop", "batman", "thor", "transformer"] },
  { category: "characters", title: "Harry Potter", prompt: "Adjust round imaginary glasses, trace a tiny lightning mark on your forehead, and wave a wand.", hint: "Young wizard with a snowy owl.", botWrongGuesses: ["magician", "gandalf", "doctor strange", "hermione"] },
  { category: "characters", title: "Darth Vader", prompt: "Breathe heavily and slowly, lift one armored hand as if gripping the air, and swing a glowing blade.", hint: "Masked galactic villain wearing a black cape.", botWrongGuesses: ["kylo ren", "stormtrooper", "robot warrior", "batman"] },
  { category: "characters", title: "Mr Bean", prompt: "Wiggle your eyebrows clumsily, hug an imaginary tiny teddy bear, and make baffled silent faces.", hint: "Nearly speechless British comedy legend.", botWrongGuesses: ["charlie chaplin", "clown", "mime artist", "pewdiepie"] },
  { category: "characters", title: "Gabbar Singh", prompt: "Pace slowly, adjust an imaginary ammo belt, slam a fist, and let out a booming villain laugh.", hint: "Legendary Bollywood bandit who asks how many men.", botWrongGuesses: ["mogambo", "thakur", "villain boss", "shakaal"] },
  { category: "characters", title: "Sherlock Holmes", prompt: "Hold up an imaginary magnifying glass, puff a pipe thoughtfully, and point excitedly after a deduction.", hint: "World-famous detective from Baker Street.", botWrongGuesses: ["james bond", "byomkesh bakshi", "inspector", "scientist"] },
  { category: "characters", title: "Batman", prompt: "Pull a heavy imaginary cape across your shoulders, speak in a deep gravelly whisper, and grapple upward.", hint: "Masked vigilante watching over a dark city.", botWrongGuesses: ["superman", "dracula", "ninja", "spider-man"] },

  // WORDS & ACTS (Classic Dumb Charades + Skribbl)
  { category: "words", title: "Brush Your Teeth", prompt: "Squeeze a tiny tube onto a small stick, scrub furiously side to side, rinse, and spit.", hint: "Daily morning bathroom routine.", botWrongGuesses: ["eating candy", "washing face", "shaving", "flossing"] },
  { category: "words", title: "Selfie Stick", prompt: "Extend a long imaginary pole outward, bunch friends together behind you, pout, and tap a clicker.", hint: "Popular tourist gadget for wide group photos.", botWrongGuesses: ["fishing rod", "microphone", "umbrella", "camera tripod"] },
  { category: "words", title: "Traffic Jam", prompt: "Grip a steering wheel, honk repeatedly, drum your fingers impatiently, and groan at the car ahead.", hint: "Frustrating daily commute standstill.", botWrongGuesses: ["car race", "parking lot", "driving test", "road trip"] },
  { category: "words", title: "Roller Coaster", prompt: "Pull an imaginary safety bar over your shoulders, climb slowly up, then throw both hands up screaming.", hint: "Thrilling amusement park ride with steep drops.", botWrongGuesses: ["airplane takeoff", "skydiving", "bungee jumping", "merry go round"] },
  { category: "words", title: "Invisible Wall", prompt: "Flatten both palms in front of you and lean carefully as if pressing against solid clear glass.", hint: "Classic silent street performer illusion.", botWrongGuesses: ["window cleaner", "pushing a door", "mime trick", "stuck in box"] },
  { category: "words", title: "Cooking Maggi", prompt: "Tear open a small packet, break crunchy squares into boiling water, sprinkle seasoning, and slurp eagerly.", hint: "Everyone's favorite two-minute late-night snack.", botWrongGuesses: ["making soup", "pasta chef", "ramen noodles", "boiling tea"] },
  { category: "words", title: "Sleepwalking", prompt: "Close both eyes tightly, lift both arms straight ahead like a zombie, and shuffle slowly bumping into things.", hint: "Walking around your house while fast asleep.", botWrongGuesses: ["zombie attack", "blindfolded", "ghost hunt", "sleepy morning"] },
  { category: "words", title: "Fishing", prompt: "Whip an imaginary rod forward, wait calmly yawning, then jerk back wildly cranking a reel.", hint: "Patient waterside hobby to catch dinner.", botWrongGuesses: ["golf swing", "baseball pitch", "kite flying", "tug of war"] }
];

export function buildWordMask(title: string, revealLevel = 0): string {
  const chars = Array.from(title.trim());
  const letterIndices: number[] = [];
  chars.forEach((char, idx) => {
    if (/[a-z0-9]/i.test(char)) letterIndices.push(idx);
  });

  const revealed = new Set<number>();
  if (revealLevel >= 1 && letterIndices.length > 0) {
    revealed.add(letterIndices[0]!);
  }
  if (revealLevel >= 2 && letterIndices.length >= 4) {
    // Reveal ~30% of letters spread evenly (never revealing the whole word).
    const targetCount = Math.min(Math.floor(letterIndices.length * 0.35), Math.max(2, Math.floor(letterIndices.length / 3)));
    for (let i = 0; i < letterIndices.length && revealed.size < targetCount; i += 3) {
      revealed.add(letterIndices[i]!);
    }
  }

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
  return `${words.length} ${words.length === 1 ? "word" : "words"} · ${letters} letters`;
}

/** Ensures a clue shown publicly during a bot turn never leaks exact title words (4+ letters). */
export function sanitizeBotClue(text: string, title: string): string {
  const blockedWords = title
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 4);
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
    hollywood: ["avengers", "jurassic world", "inception", "spider-man", "gladiator"],
    movies: ["action movie", "classic film", "comedy drama", "sci-fi hit", "adventure movie"],
    songs: ["party anthem", "dance track", "pop classic", "love ballad", "rock song"],
    characters: ["superhero", "famous villain", "detective", "funny icon", "wizard"],
    words: ["morning routine", "sports move", "daily habit", "street act", "funny dance"]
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
  return {
    category: template.category,
    categoryLabel: getCategoryLabel(template.category).toUpperCase(),
    title: template.title,
    prompt: template.prompt,
    hint: sanitizeBotClue(template.hint, template.title),
    wordMask: buildWordMask(template.title, 0),
    wordMeta: buildWordMeta(template.title),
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
    ? "Difficulty: VERY EASY (for a 3D bot actor!). Pick a universally famous, super recognizable 1 to 2 word answer that can be acted out unmistakably with simple, big, obvious everyday gestures (e.g. Titanic, Sholay, Lagaan, Spider-Man, Iron Man, Fishing, Brush Your Teeth, Moonwalk, Gangnam Style, Swimming, Boxing, Driving)."
    : "Difficulty: FUN PARTY LEVEL (iconic, well-known, actable without speaking).";

  // 1. Main creative task: try Groq / Grok first for fresh Dumb Charades + Skribbl prompts.
  if (isGrokConfigured()) {
    try {
      const system = [
        "Generate ONE fun, iconic prompt for a live Dumb Charades + Skribbl party guessing game.",
        'Return ONLY valid JSON: {"subCategory":"bollywood","title":"...","prompt":"...","hint":"..."}'
      ].join("\n");
      const prompt = [
        `Category: ${targetCategoryLabel} (one of: Bollywood, Hollywood, Movies, Songs, Characters, Words & Acts).`,
        category === "mix" ? "Pick any sub-category from bollywood, hollywood, movies, songs, characters, or words." : `Keep it strictly in the ${targetCategoryLabel} category.`,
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
        const subCategory: Exclude<GameCategory, "mix"> = subCategoryRaw === "mix" ? "movies" : subCategoryRaw;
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
        `Category: ${targetCategoryLabel} (one of: Bollywood, Hollywood, Movies, Songs, Characters, Words & Acts).`,
        category === "mix" ? "Pick any sub-category from bollywood, hollywood, movies, songs, characters, or words." : `Keep it strictly in the ${targetCategoryLabel} category.`,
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
      const subCategory: Exclude<GameCategory, "mix"> = subCategoryRaw === "mix" ? "movies" : subCategoryRaw;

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
