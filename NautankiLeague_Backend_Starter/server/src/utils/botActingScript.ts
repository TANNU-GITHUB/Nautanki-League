import type {
  BotActingBeat,
  BotActingScript,
  BotActionId,
  BotHandShape,
  BotMotionSpec,
  BotPoseSpec,
  Vec3Tuple
} from "../types/game.js";
import { callGrokJson, getDirectorSource, isGrokConfigured } from "./grok.js";
import { sanitizeBotClue, type GeneratedPrompt } from "./prompts.js";

const VALID_HAND_SHAPES = new Set<BotHandShape>([
  "open",
  "fist",
  "point",
  "relaxed",
  "pinch",
  "peace",
  "thumbs_up",
  "spider",
  "gun",
  "call_me",
  "flat"
]);

const ACTION_CATALOG: Record<BotActionId, string> = {
  // Hook Steps
  hook_srk_arms: "Signature wide-open romantic arms with gentle head tilt and proud chest sway (SRK / romance)",
  hook_pushpa_chin: "Swagger shoulder tilt + back-of-hand chin/beard swipe (Pushpa)",
  hook_naatu_naatu: "Fast alternating heel kicks while gripping imaginary suspenders (Naatu Naatu)",
  hook_gangnam: "Crossed-wrist horse-riding bounce + overhead lasso spin (Gangnam Style)",
  hook_moonwalk: "Hat tip + collar grab + smooth backward toe-glide walk (Moonwalk / MJ)",
  hook_lungi_dance: "Hold imaginary cloth at knees + rhythmic knee-hop groove (Lungi Dance)",
  hook_kala_chashma: "Slide dark sunglasses onto nose + big cool shoulder-pop dance (Kala Chashma)",
  hook_chaiyya: "Train-top balancing groove with swaying outstretched arms (Chaiyya Chaiyya)",
  hook_rajini_shades: "Flip sunglasses upward, catch onto nose, swagger finger-gun point (Rajinikanth)",
  hook_salman_belt: "Flex bracelet wrist + tug collar/belt + muscular shoulder bounce (Salman Khan)",
  hook_hrithik_wave: "Sharp shoulder isolation wave + thumb-out signature wave (Hrithik Roshan)",
  hook_kajra_re: "Outline big eyes with fingers + graceful wrist twirl (Kajra Re)",
  hook_bhangra: "High-energy alternating knee lifts + twisting open palms overhead (Bhangra)",
  hook_dab_step: "Crisp rhythmic party dab left and right",
  hook_cricket_six: "Take batting guard -> lofted cricket bat swing -> raise both arms for SIX",
  hook_bahubali_lift: "Deep squat -> heave massive heavy statue onto shoulder -> heroic march (Bahubali)",
  hook_train_run: "Slow-motion running alongside train reaching one hand far out (DDLJ / train chase)",
  hook_selfie_pout: "Hold selfie stick high + flash peace sign + tilt head for photo",
  hook_namaste_bow: "Press both palms together at chest + respectful warm bow",
  hook_towel_step: "Hold imaginary towel ends at knees/hips swaying rhythmically",

  // Everyday & Charades Movements
  brush_teeth: "Hold cup + scrub toothbrush rapidly side-to-side in front of mouth",
  fishing_cast: "Pull rod back -> cast forward -> wait -> yank & crank fishing reel",
  driving_honk: "Grip steering wheel turning left/right + press car horn repeatedly",
  roller_coaster: "Pull safety bar down -> lean back climbing -> throw both arms straight up screaming",
  invisible_wall: "Press and slide flat palms across solid invisible glass wall in front",
  cooking_stir: "Hold pan handle + stir bubbling pot in circles + taste from spoon",
  sleepwalk: "Droopy head + both arms straight forward like a zombie + slow stiff march",
  umbrella_rain: "Feel raindrops looking up -> pop umbrella overhead -> step over puddles",
  swimming: "Lean forward with big alternating freestyle swimming strokes",
  climbing_ladder: "Alternating hand-over-hand reaching up rungs + climbing knees",
  camera_snap: "Hold camera to face + click shutter finger + flash recoil",
  sleeping_snore: "Hands folded under tilted cheek + calm breathing nap",
  crying_drama: "Rub eyes dramatically with both fists + quivering shoulders",
  laugh_belly: "Hold belly with one hand + point/lean back laughing hard",
  eating_slurp: "Hold bowl + bring food/noodles up to mouth slurping eagerly",
  singing_mic: "Hold microphone near mouth + expressive free-hand singing gestures",
  dj_scratch: "One hand cupped on headphone ear + other hand scratching DJ turntable",
  bowling_throw: "Underarm bowling windup + step forward lunge + release ball",
  archery_aim: "Extend bow arm straight + pull bowstring back to cheek + release",
  weight_squat: "Deep squat holding barbell + stand up pressing overhead",
  coin_toss_villain: "Hand on collar + flip coin with thumb + evil head-back villain laugh",
  counting_fingers: "Hold up palm and tap fingers 1-2-3 calmly while nodding",
  clap_cheer: "Rhythmic clapping at chest height + happy celebration bounce",
  kick_martial: "Martial arts guard stance + rapid high knee kick",
  wrestling_stance: "Wide wrestler squat + grappling pull + fist pump",
  typing_panic: "Rapid frantic typing on keyboard + darting head looks",

  // Core Actions
  idle_ready: "Relaxed ready stance with gentle breathing sway",
  wave: "Friendly high hand wave side to side",
  reach_out: "Lean forward reaching one arm out urgently",
  arms_wide: "Open both arms wide dramatically",
  point_forward: "Point clearly forward toward audience",
  raise_both: "Raise both hands high in the air",
  stop_hand: "Hold flat palm forward in a halt gesture",
  salute: "Crisp upright salute at forehead",
  muscle_flex: "Front double-bicep bodybuilder flex",
  boxing: "Ducking boxer guard throwing rapid left-right punches",
  bat_swing: "Two-handed sports bat swing across body",
  guitar_strum: "Hold guitar neck with left hand + strum strings with right",
  dance_groove: "Upbeat rhythmic dance groove with hips and shoulders",
  disco_point: "Classic Saturday Night Fever diagonal disco finger point",
  horse_ride: "Wide knees + gripping reins bouncing as if riding a horse",
  balance_walk: "Arms wide out balancing carefully along a tightrope/roof",
  sneak: "Crouched tiptoe sneaking while looking around",
  crouch_hide: "Duck low shielding head and peeking out",
  matrix_dodge: "Slow-motion deep backward limbo dodge",
  lift_heavy: "Squat and strain to lift a heavy object overhead",
  shiver: "Arms hugged tight shivering rapidly from cold or fear",
  facepalm: "Cover face/forehead with palms in disbelief",
  think_chin: "Hand on chin pondering thoughtfully",
  peek_look: "Hand shading brow peering around side to side",
  phone_call: "Make phone hand at ear + chat with free hand",
  scrub: "Scrubbing forward vigorously with one hand",
  stir_cook: "Stirring pot in front with spoon",
  shoot_web: "Crouch and shoot spider webs from wrists",
  flying: "Superhero flying lean with one fist punching forward",
  bow: "Theatrical deep stage bow",
  victory_jump: "Excited victory jump pumping both fists up",
  dramatic_laugh: "Lean back laughing dramatically with fists",
  shrug: "Palms upturned shoulders raised in confusion"
};

const VALID_ACTIONS = new Set<BotActionId>(Object.keys(ACTION_CATALOG) as BotActionId[]);

type CuratedBeat = {
  action: BotActionId;
  durationSec: number;
  label: string;
  hookStep?: boolean;
  energy?: number;
  mirror?: boolean;
  motion?: BotMotionSpec;
  pose?: BotPoseSpec;
};

const PROMPT_CHOREOGRAPHY_BANK: Record<string, CuratedBeat[]> = {
  "dilwale dulhania le jayenge": [
    { action: "hook_train_run", durationSec: 5.0, label: "Runs in slow-mo alongside a moving train", hookStep: true, energy: 1.05 },
    { action: "reach_out", durationSec: 4.0, label: "Stretches one arm out to pull someone aboard", energy: 1.05 },
    { action: "hook_srk_arms", durationSec: 5.0, label: "Opens both arms wide in a classic romance pose", hookStep: true, energy: 1.0 },
    { action: "clap_cheer", durationSec: 4.0, label: "Celebrates a happy filmy reunion", energy: 1.05 }
  ],
  "sholay": [
    { action: "peek_look", durationSec: 3.5, label: "Scans a dusty canyon like a desert outlaw", energy: 1.0 },
    { action: "coin_toss_villain", durationSec: 5.5, label: "Tosses a lucky coin & lets out a villain laugh", hookStep: true, energy: 1.15 },
    { action: "horse_ride", durationSec: 4.5, label: "Gallops hard across rocky terrain", energy: 1.1 },
    { action: "dramatic_laugh", durationSec: 4.5, label: "Belts out an iconic bad-guy cackle", energy: 1.1 }
  ],
  "3 idiots": [
    { action: "counting_fingers", durationSec: 4.5, label: "Counts three best friends on fingers", hookStep: true, energy: 1.05 },
    { action: "think_chin", durationSec: 4.0, label: "Ponders a tricky college exam question", energy: 1.0 },
    { action: "dance_groove", durationSec: 5.0, label: "Taps chest & grooves carefree with buddies", hookStep: true, energy: 1.1 },
    { action: "laugh_belly", durationSec: 4.5, label: "Laughs uncontrollably at a hostel prank", energy: 1.1 }
  ],
  "pushpa": [
    { action: "hook_pushpa_chin", durationSec: 5.5, label: "Brushes hand under chin with tilted-shoulder swagger", hookStep: true, energy: 1.1 },
    { action: "stop_hand", durationSec: 3.5, label: "Signals fearless attitude — refuses to bow", energy: 1.05 },
    { action: "hook_pushpa_chin", durationSec: 5.0, label: "Repeats the signature chin-swipe walk", hookStep: true, energy: 1.15 },
    { action: "salute", durationSec: 4.0, label: "Stands proud like a fearless boss", energy: 1.0 }
  ],
  "dangal": [
    { action: "wrestling_stance", durationSec: 5.5, label: "Drops into a fierce wrestling grappling stance", hookStep: true, energy: 1.15 },
    { action: "muscle_flex", durationSec: 4.0, label: "Flexes champion strength in the arena", energy: 1.1 },
    { action: "wrestling_stance", durationSec: 4.5, label: "Locks shoulders & pulls opponent down", energy: 1.15 },
    { action: "victory_jump", durationSec: 4.0, label: "Raises fists celebrating a gold medal win", energy: 1.2 }
  ],
  "bahubali": [
    { action: "hook_bahubali_lift", durationSec: 6.5, label: "Hoists a giant heavy waterfall boulder onto shoulder", hookStep: true, energy: 1.1 },
    { action: "muscle_flex", durationSec: 3.5, label: "Shows royal warrior strength", energy: 1.1 },
    { action: "archery_aim", durationSec: 4.5, label: "Draws a mighty battle bow at enemies", energy: 1.1 },
    { action: "raise_both", durationSec: 3.5, label: "Hails the king with arms raised high", energy: 1.1 }
  ],
  "lagaan": [
    { action: "hook_cricket_six", durationSec: 6.0, label: "Takes crease guard & smashes a massive six", hookStep: true, energy: 1.15 },
    { action: "bowling_throw", durationSec: 4.5, label: "Sprints up and bowls a spinning delivery", energy: 1.1 },
    { action: "hook_cricket_six", durationSec: 4.5, label: "Swings wooden bat & watches ball fly", hookStep: true, energy: 1.1 },
    { action: "victory_jump", durationSec: 3.0, label: "Jumps cheering a historic village win", energy: 1.2 }
  ],
  "hera pheri": [
    { action: "phone_call", durationSec: 5.0, label: "Answers a chaotic wrong-number phone call", hookStep: true, energy: 1.15 },
    { action: "facepalm", durationSec: 4.0, label: "Panics clutching head over a blunder", energy: 1.1 },
    { action: "shrug", durationSec: 4.0, label: "Throws hands up in total confusion", energy: 1.1 },
    { action: "laugh_belly", durationSec: 5.0, label: "Cracks up in a classic comedy trio moment", energy: 1.1 }
  ],
  "chennai express": [
    { action: "hook_train_run", durationSec: 5.0, label: "Sprints reaching out for a departing train", hookStep: true, energy: 1.1 },
    { action: "hook_lungi_dance", durationSec: 5.5, label: "Tucks up cloth wrap & hops in a southern groove", hookStep: true, energy: 1.15 },
    { action: "hook_srk_arms", durationSec: 4.0, label: "Strikes a dramatic romantic hero pose", energy: 1.0 },
    { action: "clap_cheer", durationSec: 3.5, label: "Cheers aboard the cross-country express", energy: 1.05 }
  ],
  "krrish": [
    { action: "hook_kala_chashma", durationSec: 4.0, label: "Slips on a superhero eye mask", energy: 1.05 },
    { action: "flying", durationSec: 6.0, label: "Soars across the sky like a masked hero", hookStep: true, energy: 1.15 },
    { action: "kick_martial", durationSec: 4.5, label: "Fights villains with high-flying martial kicks", energy: 1.15 },
    { action: "muscle_flex", durationSec: 3.5, label: "Lands heroically saving the city", energy: 1.1 }
  ],
  "singham": [
    { action: "salute", durationSec: 4.5, label: "Snaps a sharp police uniform salute", hookStep: true, energy: 1.1 },
    { action: "muscle_flex", durationSec: 4.5, label: "Flexes with fearless lion-like power", energy: 1.15 },
    { action: "boxing", durationSec: 5.0, label: "Delivers thunderous action-hero punches", energy: 1.2 },
    { action: "point_forward", durationSec: 4.0, label: "Points down crooked villains boldly", energy: 1.1 }
  ],
  "chaiyya chaiyya": [
    { action: "hook_chaiyya", durationSec: 6.0, label: "Balances gracefully dancing atop a moving train", hookStep: true, energy: 1.1 },
    { action: "balance_walk", durationSec: 4.5, label: "Walks carefully along the swaying train roof", energy: 1.05 },
    { action: "hook_chaiyya", durationSec: 4.5, label: "Sways arms wide in the iconic train-top step", hookStep: true, energy: 1.1 },
    { action: "dance_groove", durationSec: 3.0, label: "Hits the final upbeat rhythm", energy: 1.1 }
  ],
  "naatu naatu": [
    { action: "hook_naatu_naatu", durationSec: 6.5, label: "Grips suspenders & kicks heels in sync", hookStep: true, energy: 1.2 },
    { action: "hook_bhangra", durationSec: 4.0, label: "Bounces energetically to roaring drums", energy: 1.15 },
    { action: "hook_naatu_naatu", durationSec: 5.0, label: "Fast alternating heel-kick hook step", hookStep: true, energy: 1.25 },
    { action: "victory_jump", durationSec: 2.5, label: "Finishes with an electric jump pose", energy: 1.2 }
  ],
  "gangnam style": [
    { action: "hook_gangnam", durationSec: 6.5, label: "Bounces with crossed wrists riding an invisible horse", hookStep: true, energy: 1.15 },
    { action: "horse_ride", durationSec: 4.5, label: "Gallops fast with lasso spinning overhead", energy: 1.15 },
    { action: "hook_gangnam", durationSec: 4.5, label: "Hits the viral crossed-wrist horse bounce again", hookStep: true, energy: 1.2 },
    { action: "disco_point", durationSec: 2.5, label: "Strikes a flashy popstar finish", energy: 1.1 }
  ],
  "moonwalk": [
    { action: "hook_moonwalk", durationSec: 6.0, label: "Tips fedora hat & glides backward on toes", hookStep: true, energy: 1.05 },
    { action: "disco_point", durationSec: 3.5, label: "Hits a sharp pop-star pose", energy: 1.1 },
    { action: "hook_moonwalk", durationSec: 5.5, label: "Slides smoothly backward in the signature step", hookStep: true, energy: 1.05 },
    { action: "raise_both", durationSec: 3.0, label: "Freezes in a dramatic spotlight finish", energy: 1.1 }
  ],
  "lungi dance": [
    { action: "hook_lungi_dance", durationSec: 6.0, label: "Tucks cloth wrap at knees & hops rhythmically", hookStep: true, energy: 1.15 },
    { action: "hook_rajini_shades", durationSec: 4.5, label: "Flips dark sunglasses on with superstar style", energy: 1.1 },
    { action: "hook_lungi_dance", durationSec: 4.5, label: "Repeats the bouncy knee-tuck dance step", hookStep: true, energy: 1.15 },
    { action: "clap_cheer", durationSec: 3.0, label: "Celebrates with upbeat party claps", energy: 1.1 }
  ],
  "kala chashma": [
    { action: "hook_kala_chashma", durationSec: 6.0, label: "Slides dark shades onto nose & pops shoulders", hookStep: true, energy: 1.15 },
    { action: "dance_groove", durationSec: 4.5, label: "Grooves on a wedding dance floor", energy: 1.1 },
    { action: "hook_kala_chashma", durationSec: 4.5, label: "Big shoulder-pop eyewear hook step", hookStep: true, energy: 1.15 },
    { action: "disco_point", durationSec: 3.0, label: "Points stylishly at the crowd", energy: 1.1 }
  ],
  "kajra re": [
    { action: "hook_kajra_re", durationSec: 6.0, label: "Outlines big eyes & twirls wrists gracefully", hookStep: true, energy: 1.05 },
    { action: "dance_groove", durationSec: 4.5, label: "Flows into a classic stage dance groove", energy: 1.05 },
    { action: "hook_kajra_re", durationSec: 4.5, label: "Strikes the iconic eye-framing pose", hookStep: true, energy: 1.1 },
    { action: "hook_namaste_bow", durationSec: 3.0, label: "Finishes with a graceful stage bow", energy: 1.0 }
  ],
  "shah rukh khan": [
    { action: "hook_srk_arms", durationSec: 6.0, label: "Opens both arms wide with charming head tilt", hookStep: true, energy: 1.0 },
    { action: "hook_train_run", durationSec: 4.5, label: "Reaches out dramatically in slow motion", energy: 1.05 },
    { action: "hook_srk_arms", durationSec: 4.5, label: "Holds the unmistakable open-arms king pose", hookStep: true, energy: 1.0 },
    { action: "bow", durationSec: 3.0, label: "Bows warmly to adoring fans", energy: 1.0 }
  ],
  "amitabh bachchan": [
    { action: "hook_namaste_bow", durationSec: 4.5, label: "Greets with tall dignified poise", energy: 0.95 },
    { action: "counting_fingers", durationSec: 4.5, label: "Nods with deep quiz-host authority", hookStep: true, energy: 0.95 },
    { action: "point_forward", durationSec: 4.5, label: "Delivers a booming dramatic finger point", energy: 1.05 },
    { action: "bow", durationSec: 4.5, label: "Gives a classic superstar salute to fans", energy: 0.95 }
  ],
  "salman khan": [
    { action: "hook_salman_belt", durationSec: 5.5, label: "Tucks shades at collar & bounces muscular shoulders", hookStep: true, energy: 1.1 },
    { action: "muscle_flex", durationSec: 4.5, label: "Flexes strong arms showing a wrist bracelet", energy: 1.1 },
    { action: "hook_towel_step", durationSec: 4.5, label: "Does the signature towel dance groove", hookStep: true, energy: 1.1 },
    { action: "salute", durationSec: 3.5, label: "Strikes a bold action-hero pose", energy: 1.05 }
  ],
  "hrithik roshan": [
    { action: "hook_hrithik_wave", durationSec: 5.5, label: "Sharp shoulder wave + thumb-out signature step", hookStep: true, energy: 1.15 },
    { action: "dance_groove", durationSec: 4.5, label: "Glides smoothly with electrifying footwork", energy: 1.15 },
    { action: "hook_hrithik_wave", durationSec: 4.5, label: "Hits the iconic thumb-wave dance hook", hookStep: true, energy: 1.15 },
    { action: "muscle_flex", durationSec: 3.5, label: "Strikes a chiseled superhero pose", energy: 1.1 }
  ],
  "rajinikanth": [
    { action: "hook_rajini_shades", durationSec: 6.5, label: "Flips sunglasses in the air & catches onto nose", hookStep: true, energy: 1.1 },
    { action: "point_forward", durationSec: 3.5, label: "Points forward with unstoppable style", energy: 1.1 },
    { action: "hook_rajini_shades", durationSec: 5.0, label: "Repeats the signature shades-flip catch", hookStep: true, energy: 1.15 },
    { action: "salute", durationSec: 3.0, label: "Ends with a cool superstar nod", energy: 1.05 }
  ],
  "ranveer singh": [
    { action: "hook_bhangra", durationSec: 5.5, label: "Bounces wildly with unstoppable dance energy", hookStep: true, energy: 1.25 },
    { action: "singing_mic", durationSec: 4.5, label: "Raps passionately into an imaginary mic", energy: 1.2 },
    { action: "hook_dab_step", durationSec: 4.0, label: "Hits hype party dabs left and right", energy: 1.2 },
    { action: "victory_jump", durationSec: 4.0, label: "Jumps sky-high hyping up the crowd", energy: 1.25 }
  ],
  "charlie chaplin": [
    { action: "balance_walk", durationSec: 5.0, label: "Waddles comically balancing on a narrow street", hookStep: true, energy: 1.0 },
    { action: "hook_moonwalk", durationSec: 4.5, label: "Tips a small bowler hat & twirls a cane", hookStep: true, energy: 1.0 },
    { action: "shrug", durationSec: 4.0, label: "Gives a classic silent-comedy puzzled shrug", energy: 1.05 },
    { action: "bow", durationSec: 4.5, label: "Tips hat in a polite vintage bow", energy: 1.0 }
  ],
  "jackie chan": [
    { action: "kick_martial", durationSec: 5.5, label: "Throws rapid kung-fu blocks & high kicks", hookStep: true, energy: 1.2 },
    { action: "boxing", durationSec: 4.5, label: "Dodges and fires quick martial punches", energy: 1.2 },
    { action: "crouch_hide", durationSec: 4.0, label: "Ducks comically under flying furniture", energy: 1.1 },
    { action: "kick_martial", durationSec: 4.0, label: "Lands a playful action-comedy finish", hookStep: true, energy: 1.15 }
  ],
  "brush your teeth": [
    { action: "brush_teeth", durationSec: 6.0, label: "Scrubs toothbrush side-to-side right at mouth", hookStep: true, energy: 1.1 },
    { action: "brush_teeth", durationSec: 5.0, label: "Keeps scrubbing upper & lower teeth briskly", hookStep: true, energy: 1.15 },
    { action: "eating_slurp", durationSec: 3.5, label: "Takes a sip of water to rinse mouth", energy: 1.0 },
    { action: "clap_cheer", durationSec: 3.5, label: "Flashes a sparkling fresh morning smile", energy: 1.0 }
  ],
  "selfie stick": [
    { action: "hook_selfie_pout", durationSec: 6.0, label: "Extends long pole high & flashes a peace sign", hookStep: true, energy: 1.05 },
    { action: "camera_snap", durationSec: 4.0, label: "Clicks the remote shutter button", energy: 1.05 },
    { action: "hook_selfie_pout", durationSec: 5.0, label: "Tilts head posing with extended pole", hookStep: true, energy: 1.05 },
    { action: "wave", durationSec: 3.0, label: "Waves cheerfully for the group shot", energy: 1.0 }
  ],
  "traffic jam": [
    { action: "driving_honk", durationSec: 6.0, label: "Grips steering wheel & honks horn impatiently", hookStep: true, energy: 1.1 },
    { action: "peek_look", durationSec: 4.0, label: "Leans out checking the stalled line ahead", energy: 1.05 },
    { action: "driving_honk", durationSec: 5.0, label: "Keeps tapping the horn stuck in bumper-to-bumper", hookStep: true, energy: 1.15 },
    { action: "facepalm", durationSec: 3.0, label: "Facepalms waiting for the light to turn green", energy: 1.05 }
  ],
  "roller coaster": [
    { action: "roller_coaster", durationSec: 6.5, label: "Pulls harness down, climbs slow, throws arms up!", hookStep: true, energy: 1.15 },
    { action: "shiver", durationSec: 3.5, label: "Shakes nervously before the giant drop", energy: 1.1 },
    { action: "roller_coaster", durationSec: 5.5, label: "Throws both hands sky-high screaming down the track", hookStep: true, energy: 1.2 },
    { action: "raise_both", durationSec: 2.5, label: "Hands high cheering after the ride stops", energy: 1.1 }
  ],
  "invisible wall": [
    { action: "invisible_wall", durationSec: 6.5, label: "Presses flat palms sliding across clear glass", hookStep: true, energy: 1.0 },
    { action: "stop_hand", durationSec: 3.5, label: "Tests the solid barrier right in front", energy: 1.0 },
    { action: "invisible_wall", durationSec: 5.5, label: "Slides palms left and right trapped in a glass box", hookStep: true, energy: 1.0 },
    { action: "shrug", durationSec: 2.5, label: "Shrugs bewildered inside the mime illusion", energy: 1.0 }
  ],
  "cooking maggi": [
    { action: "cooking_stir", durationSec: 6.0, label: "Stirs a bubbling pot briskly with a spoon", hookStep: true, energy: 1.05 },
    { action: "eating_slurp", durationSec: 5.0, label: "Lifts a steaming bowl and slurps noodles", hookStep: true, energy: 1.1 },
    { action: "cooking_stir", durationSec: 4.0, label: "Checks seasoning & stirs two-minute snack", energy: 1.05 },
    { action: "clap_cheer", durationSec: 3.0, label: "Smiles delighted with late-night noodles", energy: 1.05 }
  ],
  "sleepwalking": [
    { action: "sleepwalk", durationSec: 6.5, label: "Arms stretched straight forward marching half-asleep", hookStep: true, energy: 0.95 },
    { action: "sleeping_snore", durationSec: 4.0, label: "Rested head tilted onto folded hands", energy: 0.9 },
    { action: "sleepwalk", durationSec: 5.0, label: "Stiff zombie-like stroll with droopy eyes", hookStep: true, energy: 0.95 },
    { action: "peek_look", durationSec: 2.5, label: "Wakes up blinking confused where they walked", energy: 1.0 }
  ],
  "fishing": [
    { action: "fishing_cast", durationSec: 6.5, label: "Whips rod forward, waits, then yanks & cranks reel!", hookStep: true, energy: 1.05 },
    { action: "peek_look", durationSec: 3.5, label: "Watches ripples on the water patiently", energy: 0.95 },
    { action: "fishing_cast", durationSec: 5.5, label: "Hooks a big catch & reels hard hand-over-hand", hookStep: true, energy: 1.1 },
    { action: "lift_heavy", durationSec: 2.5, label: "Holds up a massive prize catch", energy: 1.1 }
  ],
  "cricket": [
    { action: "hook_cricket_six", durationSec: 6.0, label: "Takes batting guard & smashes a towering SIX", hookStep: true, energy: 1.15 },
    { action: "bowling_throw", durationSec: 4.5, label: "Runs in to bowl a fast delivery", energy: 1.1 },
    { action: "hook_cricket_six", durationSec: 4.5, label: "Lofts bat clean through the line", hookStep: true, energy: 1.15 },
    { action: "victory_jump", durationSec: 3.0, label: "Pumps both fists celebrating a century", energy: 1.2 }
  ],
  "umbrella": [
    { action: "umbrella_rain", durationSec: 6.0, label: "Feels raindrops, pops canopy open overhead", hookStep: true, energy: 1.0 },
    { action: "shiver", durationSec: 3.5, label: "Shivers in a sudden monsoon breeze", energy: 1.0 },
    { action: "umbrella_rain", durationSec: 5.5, label: "Holds handle overhead stepping over puddles", hookStep: true, energy: 1.05 },
    { action: "balance_walk", durationSec: 3.0, label: "Hops neatly across wet cobblestones", energy: 1.0 }
  ],
  "swimming": [
    { action: "swimming", durationSec: 6.5, label: "Paddles big alternating freestyle strokes", hookStep: true, energy: 1.1 },
    { action: "swimming", durationSec: 5.5, label: "Rolls shoulders gliding across the pool", hookStep: true, energy: 1.15 },
    { action: "raise_both", durationSec: 3.0, label: "Reaches the pool wall & pops up for air", energy: 1.05 },
    { action: "victory_jump", durationSec: 3.0, label: "Celebrates touching the finish lane first", energy: 1.15 }
  ],
  "boxing": [
    { action: "boxing", durationSec: 6.0, label: "Raises gloves & fires rapid left-right jabs", hookStep: true, energy: 1.2 },
    { action: "matrix_dodge", durationSec: 3.5, label: "Ducks cleanly under an incoming hook", energy: 1.1 },
    { action: "boxing", durationSec: 5.5, label: "Throws a rapid knockout combo in the ring", hookStep: true, energy: 1.2 },
    { action: "raise_both", durationSec: 3.0, label: "Raises gloved hands like the ring champion", energy: 1.15 }
  ],
  "sleeping": [
    { action: "sleeping_snore", durationSec: 6.5, label: "Rests head on folded hands breathing calmly", hookStep: true, energy: 0.9 },
    { action: "sleeping_snore", durationSec: 5.5, label: "Sways gently in a deep cozy nap", hookStep: true, energy: 0.9 },
    { action: "shrug", durationSec: 3.0, label: "Stretches arms lazily waking up", energy: 0.95 },
    { action: "idle_ready", durationSec: 3.0, label: "Rubs eyes and yawns awake", energy: 0.9 }
  ],
  "guitar": [
    { action: "guitar_strum", durationSec: 6.0, label: "Holds neck & strums strings like a rockstar", hookStep: true, energy: 1.1 },
    { action: "singing_mic", durationSec: 4.5, label: "Jams along nodding head to the solo", energy: 1.1 },
    { action: "guitar_strum", durationSec: 5.0, label: "Rips an energetic chord solo on stage", hookStep: true, energy: 1.15 },
    { action: "bow", durationSec: 2.5, label: "Bows after an encore performance", energy: 1.05 }
  ]
};

const KEYWORD_ACTION_RULES: Array<{ pattern: RegExp; beats: CuratedBeat[] }> = [
  {
    pattern: /\b(cricket|bat|batsman|sachin|kohli|dhoni|six|wicket)\b/i,
    beats: [
      { action: "hook_cricket_six", durationSec: 6.0, label: "Takes batting guard & smashes a towering six", hookStep: true, energy: 1.15 },
      { action: "bowling_throw", durationSec: 4.5, label: "Bowls a fast delivery down the pitch", energy: 1.1 },
      { action: "hook_cricket_six", durationSec: 4.5, label: "Hits the signature bat swing & celebrates", hookStep: true, energy: 1.15 },
      { action: "victory_jump", durationSec: 3.0, label: "Jumps pumping fists in celebration", energy: 1.2 }
    ]
  },
  {
    pattern: /\b(swim|pool|ocean|sea|dive|water)\b/i,
    beats: [
      { action: "swimming", durationSec: 6.0, label: "Swims with big alternating freestyle strokes", hookStep: true, energy: 1.1 },
      { action: "swimming", durationSec: 5.5, label: "Keeps paddling smoothly through water", hookStep: true, energy: 1.15 },
      { action: "raise_both", durationSec: 3.5, label: "Comes up waving arms above the surface", energy: 1.05 },
      { action: "clap_cheer", durationSec: 3.0, label: "Celebrates finishing the lap", energy: 1.05 }
    ]
  },
  {
    pattern: /\b(fish|fishing|rod|reel|pond|lake)\b/i,
    beats: [
      { action: "fishing_cast", durationSec: 6.5, label: "Casts line forward & cranks reel hard", hookStep: true, energy: 1.05 },
      { action: "peek_look", durationSec: 4.0, label: "Waits patiently watching the water", energy: 0.95 },
      { action: "fishing_cast", durationSec: 4.5, label: "Yanks the rod back reeling in a catch", hookStep: true, energy: 1.1 },
      { action: "lift_heavy", durationSec: 3.0, label: "Holds up the big catch proudly", energy: 1.1 }
    ]
  },
  {
    pattern: /\b(brush|tooth|teeth|toothbrush|dentist)\b/i,
    beats: [
      { action: "brush_teeth", durationSec: 6.5, label: "Scrubs side-to-side right in front of mouth", hookStep: true, energy: 1.1 },
      { action: "brush_teeth", durationSec: 5.5, label: "Continues rapid brushing routine", hookStep: true, energy: 1.15 },
      { action: "eating_slurp", durationSec: 3.0, label: "Takes a quick rinse sip", energy: 1.0 },
      { action: "clap_cheer", durationSec: 3.0, label: "Shows off a fresh clean smile", energy: 1.0 }
    ]
  },
  {
    pattern: /\b(car|drive|driving|traffic|taxi|bus|horn|honk|steer)\b/i,
    beats: [
      { action: "driving_honk", durationSec: 6.0, label: "Steers wheel & honks horn repeatedly", hookStep: true, energy: 1.1 },
      { action: "peek_look", durationSec: 4.0, label: "Checks mirrors & traffic ahead", energy: 1.05 },
      { action: "driving_honk", durationSec: 5.0, label: "Keeps steering & honking impatiently", hookStep: true, energy: 1.15 },
      { action: "facepalm", durationSec: 3.0, label: "Sighs stuck in slow traffic", energy: 1.0 }
    ]
  },
  {
    pattern: /\b(train|railway|metro|express|station)\b/i,
    beats: [
      { action: "hook_train_run", durationSec: 5.5, label: "Runs reaching out toward a moving train", hookStep: true, energy: 1.1 },
      { action: "hook_chaiyya", durationSec: 5.5, label: "Balances grooving on top of a moving train", hookStep: true, energy: 1.1 },
      { action: "reach_out", durationSec: 4.0, label: "Grabs an outstretched hand just in time", energy: 1.05 },
      { action: "victory_jump", durationSec: 3.0, label: "Celebrates making it aboard", energy: 1.1 }
    ]
  },
  {
    pattern: /\b(guitar|rock|band|music|concert|sing|song|mic)\b/i,
    beats: [
      { action: "guitar_strum", durationSec: 5.5, label: "Strums an imaginary guitar energetically", hookStep: true, energy: 1.1 },
      { action: "singing_mic", durationSec: 5.0, label: "Sings passionately into a handheld mic", hookStep: true, energy: 1.1 },
      { action: "dance_groove", durationSec: 4.5, label: "Grooves along to the catchy beat", energy: 1.1 },
      { action: "bow", durationSec: 3.0, label: "Bows to cheering concert fans", energy: 1.05 }
    ]
  },
  {
    pattern: /\b(box|boxing|punch|fight|karate|kung fu|martial|kick)\b/i,
    beats: [
      { action: "boxing", durationSec: 6.0, label: "Fires rapid left-right punches in guard stance", hookStep: true, energy: 1.2 },
      { action: "kick_martial", durationSec: 5.0, label: "Delivers sharp martial arts kicks", hookStep: true, energy: 1.2 },
      { action: "matrix_dodge", durationSec: 4.0, label: "Ducks smoothly under a counter-attack", energy: 1.1 },
      { action: "raise_both", durationSec: 3.0, label: "Celebrates victory in the ring", energy: 1.15 }
    ]
  },
  {
    pattern: /\b(cook|chef|food|noodle|eat|pizza|maggi|soup|kitchen|tea)\b/i,
    beats: [
      { action: "cooking_stir", durationSec: 6.0, label: "Stirs a simmering pot briskly with a spoon", hookStep: true, energy: 1.05 },
      { action: "eating_slurp", durationSec: 5.0, label: "Tastes & slurps delicious hot food", hookStep: true, energy: 1.1 },
      { action: "cooking_stir", durationSec: 4.0, label: "Sprinkles seasoning & stirs again", energy: 1.05 },
      { action: "clap_cheer", durationSec: 3.0, label: "Chefs kiss for a tasty meal", energy: 1.05 }
    ]
  },
  {
    pattern: /\b(sleep|nap|bed|snore|dream|tired|yawn)\b/i,
    beats: [
      { action: "sleeping_snore", durationSec: 6.0, label: "Rests head on folded hands in deep sleep", hookStep: true, energy: 0.9 },
      { action: "sleepwalk", durationSec: 5.0, label: "Walks stiffly with eyes closed & arms out", hookStep: true, energy: 0.95 },
      { action: "sleeping_snore", durationSec: 4.0, label: "Drifts peacefully back to sleep", energy: 0.9 },
      { action: "shrug", durationSec: 3.0, label: "Stretches slowly waking up", energy: 0.95 }
    ]
  },
  {
    pattern: /\b(rain|umbrella|storm|monsoon|wet)\b/i,
    beats: [
      { action: "umbrella_rain", durationSec: 6.0, label: "Feels raindrops & opens shelter overhead", hookStep: true, energy: 1.0 },
      { action: "shiver", durationSec: 4.0, label: "Shivers in the cool rainy breeze", energy: 1.05 },
      { action: "umbrella_rain", durationSec: 5.0, label: "Walks holding canopy high above head", hookStep: true, energy: 1.05 },
      { action: "balance_walk", durationSec: 3.0, label: "Steps carefully around puddles", energy: 1.0 }
    ]
  },
  {
    pattern: /\b(selfie|photo|camera|picture|snap|pose)\b/i,
    beats: [
      { action: "hook_selfie_pout", durationSec: 5.5, label: "Extends stick high & flashes a peace sign", hookStep: true, energy: 1.05 },
      { action: "camera_snap", durationSec: 5.0, label: "Frames a shot & clicks the shutter", hookStep: true, energy: 1.05 },
      { action: "hook_selfie_pout", durationSec: 4.5, label: "Tilts head striking a photogenic pose", energy: 1.05 },
      { action: "wave", durationSec: 3.0, label: "Waves cheerfully for the lens", energy: 1.0 }
    ]
  },
  {
    pattern: /\b(phone|call|ring|mobile|talk)\b/i,
    beats: [
      { action: "phone_call", durationSec: 6.0, label: "Holds hand phone to ear chatting animatedly", hookStep: true, energy: 1.1 },
      { action: "facepalm", durationSec: 4.0, label: "Reacts shocked to news on the line", energy: 1.05 },
      { action: "phone_call", durationSec: 5.0, label: "Keeps talking gesturing with free hand", hookStep: true, energy: 1.1 },
      { action: "shrug", durationSec: 3.0, label: "Hangs up with a puzzled shrug", energy: 1.0 }
    ]
  },
  {
    pattern: /\b(dance|disco|party|bhangra|groove|dj)\b/i,
    beats: [
      { action: "hook_bhangra", durationSec: 5.5, label: "Throws arms high & kicks knees in party dance", hookStep: true, energy: 1.15 },
      { action: "disco_point", durationSec: 4.5, label: "Points diagonally in a classic disco step", hookStep: true, energy: 1.15 },
      { action: "dj_scratch", durationSec: 4.5, label: "Cups headphone & spins turntable beat", energy: 1.1 },
      { action: "clap_cheer", durationSec: 3.5, label: "Claps keeping the dance floor pumping", energy: 1.1 }
    ]
  },
  {
    pattern: /\b(hero|superhero|fly|flying|spider|web|superman)\b/i,
    beats: [
      { action: "flying", durationSec: 5.5, label: "Soars forward across the sky like a superhero", hookStep: true, energy: 1.15 },
      { action: "shoot_web", durationSec: 4.5, label: "Crouches firing heroic wrist blasts", energy: 1.15 },
      { action: "muscle_flex", durationSec: 4.5, label: "Flexes mighty hero strength", energy: 1.1 },
      { action: "raise_both", durationSec: 3.5, label: "Stands triumphant saving the day", energy: 1.1 }
    ]
  }
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function readVec3(input: unknown, fallback: Vec3Tuple, normalize = true): Vec3Tuple {
  if (!Array.isArray(input) || input.length !== 3) return fallback;
  const x = Number(input[0]);
  const y = Number(input[1]);
  const z = Number(input[2]);
  if (![x, y, z].every(Number.isFinite)) return fallback;
  if (!normalize) return [x, y, z];
  const len = Math.hypot(x, y, z);
  if (len < 1e-4) return fallback;
  return [
    Math.round((x / len) * 1000) / 1000,
    Math.round((y / len) * 1000) / 1000,
    Math.round((z / len) * 1000) / 1000
  ];
}

function readOptionalVec3(input: unknown, normalize = true): Vec3Tuple | undefined {
  if (!Array.isArray(input) || input.length !== 3) return undefined;
  const x = Number(input[0]);
  const y = Number(input[1]);
  const z = Number(input[2]);
  if (![x, y, z].every(Number.isFinite)) return undefined;
  if (!normalize) return [x, y, z];
  const len = Math.hypot(x, y, z);
  if (len < 1e-4) return undefined;
  return [
    Math.round((x / len) * 1000) / 1000,
    Math.round((y / len) * 1000) / 1000,
    Math.round((z / len) * 1000) / 1000
  ];
}

function readHandShape(input: unknown, fallback?: BotHandShape): BotHandShape | undefined {
  if (input === undefined || input === null) return fallback;
  const s = String(input).trim().toLowerCase() as BotHandShape;
  return VALID_HAND_SHAPES.has(s) ? s : fallback;
}

function sanitizePoseSpec(raw: unknown, partial = false): BotPoseSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;

  if (partial) {
    const out: BotPoseSpec = {};
    const hip = readOptionalVec3(p.hipOffset, false);
    if (hip) out.hipOffset = [clamp(hip[0], -0.22, 0.22), clamp(hip[1], -0.28, 0.24), clamp(hip[2], -0.2, 0.2)];
    if (Number.isFinite(Number(p.rootYaw))) out.rootYaw = clamp(Number(p.rootYaw), -1.1, 1.1);
    const spine = readOptionalVec3(p.spineDir, true);
    if (spine) {
      if (spine[1] < 0.35) {
        const len = Math.hypot(spine[0], 0.35, spine[2]) || 1;
        spine[0] = Math.round((spine[0] / len) * 1000) / 1000;
        spine[1] = Math.round((0.35 / len) * 1000) / 1000;
        spine[2] = Math.round((spine[2] / len) * 1000) / 1000;
      }
      out.spineDir = spine;
    }
    if (Number.isFinite(Number(p.shoulderTwist))) out.shoulderTwist = clamp(Number(p.shoulderTwist), -0.75, 0.75);
    if (Number.isFinite(Number(p.shoulderTilt))) out.shoulderTilt = clamp(Number(p.shoulderTilt), -0.45, 0.45);
    const headF = readOptionalVec3(p.headForward, true);
    if (headF) out.headForward = headF;
    const headU = readOptionalVec3(p.headUp, true);
    if (headU) out.headUp = headU;
    const fingerL = readHandShape(p.fingerL);
    if (fingerL) out.fingerL = fingerL;
    const fingerR = readHandShape(p.fingerR);
    if (fingerR) out.fingerR = fingerR;
    const palmL = readOptionalVec3(p.palmL, true);
    if (palmL) out.palmL = palmL;
    const palmR = readOptionalVec3(p.palmR, true);
    if (palmR) out.palmR = palmR;
    return Object.keys(out).length ? out : null;
  }

  const rawHip = readVec3(p.hipOffset, [0, 0, 0], false);
  const spine = readVec3(p.spineDir, [0, 1, 0], true);
  if (spine[1] < 0.35) {
    const len = Math.hypot(spine[0], 0.35, spine[2]) || 1;
    spine[0] = Math.round((spine[0] / len) * 1000) / 1000;
    spine[1] = Math.round((0.35 / len) * 1000) / 1000;
    spine[2] = Math.round((spine[2] / len) * 1000) / 1000;
  }

  return {
    hipOffset: [
      clamp(rawHip[0], -0.22, 0.22),
      clamp(rawHip[1], -0.28, 0.24),
      clamp(rawHip[2], -0.2, 0.2)
    ],
    rootYaw: clamp(Number(p.rootYaw) || 0, -1.1, 1.1),
    spineDir: spine,
    shoulderTwist: clamp(Number(p.shoulderTwist) || 0, -0.75, 0.75),
    shoulderTilt: clamp(Number(p.shoulderTilt) || 0, -0.45, 0.45),
    headForward: readVec3(p.headForward, [0, 0, 1]),
    ...(readOptionalVec3(p.headUp, true) ? { headUp: readOptionalVec3(p.headUp, true) } : {}),
    upperArmL: readVec3(p.upperArmL, [0.3, -0.94, 0.1]),
    lowerArmL: readVec3(p.lowerArmL, [0.15, -0.88, 0.4]),
    handDirL: readVec3(p.handDirL, [0.1, -0.85, 0.5]),
    ...(readOptionalVec3(p.palmL, true) ? { palmL: readOptionalVec3(p.palmL, true) } : {}),
    fingerL: readHandShape(p.fingerL, "relaxed"),
    upperArmR: readVec3(p.upperArmR, [-0.3, -0.94, 0.1]),
    lowerArmR: readVec3(p.lowerArmR, [-0.15, -0.88, 0.4]),
    handDirR: readVec3(p.handDirR, [-0.1, -0.85, 0.5]),
    ...(readOptionalVec3(p.palmR, true) ? { palmR: readOptionalVec3(p.palmR, true) } : {}),
    fingerR: readHandShape(p.fingerR, "relaxed"),
    upperLegL: readVec3(p.upperLegL, [0.08, -0.99, 0.06]),
    lowerLegL: readVec3(p.lowerLegL, [0.02, -0.99, -0.05]),
    upperLegR: readVec3(p.upperLegR, [-0.08, -0.99, 0.06]),
    lowerLegR: readVec3(p.lowerLegR, [-0.02, -0.99, -0.05])
  };
}

function sanitizeMotionSpec(raw: unknown): BotMotionSpec | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  return {
    speed: clamp(Number(m.speed) || 2.2, 0.5, 10),
    amplitude: clamp(Number(m.amplitude) || 1.0, 0.4, 1.6),
    hipBob: clamp(Number(m.hipBob) || 0.02, 0, 0.18),
    hipSway: clamp(Number(m.hipSway) || 0.02, 0, 0.14),
    armSwing: clamp(Number(m.armSwing) || 0.16, 0, 0.55),
    armPhase: clamp(Number(m.armPhase) || 1.2, 0, 3.14),
    spineSway: clamp(Number(m.spineSway) || 0.05, 0, 0.26),
    yawWave: clamp(Number(m.yawWave) || 0.08, 0, 0.55),
    headNod: clamp(Number(m.headNod) || 0.06, 0, 0.3),
    legSwing: clamp(Number(m.legSwing) || 0.1, 0, 0.5),
    jitter: clamp(Number(m.jitter) || 0, 0, 0.055)
  };
}

function buildTimedScript(
  beatsInput: CuratedBeat[],
  requestedDuration: number,
  title: string,
  source: "groq" | "grok" | "local"
): BotActingScript {
  const rawTotal = beatsInput.reduce((sum, beat) => sum + beat.durationSec, 0) || 18;
  const targetDuration = clamp(Math.round(requestedDuration || rawTotal), 15, 20);
  const scale = targetDuration / rawTotal;

  let cursor = 0;
  const beats: BotActingBeat[] = beatsInput.map((beat, index) => {
    const isLast = index === beatsInput.length - 1;
    const durationSec = isLast
      ? Math.max(1.8, Math.round((targetDuration - cursor) * 10) / 10)
      : Math.max(1.8, Math.round(beat.durationSec * scale * 10) / 10);
    const startSec = Math.round(cursor * 10) / 10;
    cursor += durationSec;
    return {
      id: `beat_${index + 1}`,
      startSec,
      durationSec,
      action: beat.action,
      ...(beat.pose ? { pose: beat.pose } : {}),
      ...(beat.motion ? { motion: beat.motion } : {}),
      label: sanitizeBotClue(beat.label, title),
      energy: beat.energy ?? 1.05,
      ...(beat.mirror ? { mirror: true } : {}),
      ...(beat.hookStep ? { hookStep: true } : {})
    };
  });

  return {
    durationSeconds: clamp(Math.round(cursor * 10) / 10, 15, 20),
    source,
    startedAt: Date.now(),
    beats
  };
}

type RawAiBeat = {
  durationSec?: number;
  label?: string;
  action?: string;
  hookStep?: boolean;
  mirror?: boolean;
  pose?: unknown;
  motion?: unknown;
  energy?: number;
};

function normalizeAiScript(
  rawBeats: RawAiBeat[],
  requestedDuration: number,
  title: string,
  source: "groq" | "grok"
): BotActingScript | null {
  const parsedBeats: Array<{
    durationSec: number;
    label: string;
    action?: BotActionId;
    pose?: BotPoseSpec;
    motion?: BotMotionSpec;
    energy: number;
    mirror: boolean;
    hookStep: boolean;
  }> = [];

  for (const beat of rawBeats.slice(0, 7)) {
    const rawAction = typeof beat.action === "string" ? beat.action.trim() as BotActionId : undefined;
    const validAction = rawAction && VALID_ACTIONS.has(rawAction) ? rawAction : undefined;
    const pose = sanitizePoseSpec(beat?.pose, Boolean(validAction));

    // Must have either a verified procedural action/hook step OR a valid full custom 3D pose.
    if (!validAction && !pose) continue;

    const rawLabel = typeof beat.label === "string" && beat.label.trim().length >= 3
      ? beat.label.trim().slice(0, 56)
      : "Acts out a clear gesture";

    parsedBeats.push({
      durationSec: clamp(Number(beat.durationSec) || 3.8, 2.0, 6.5),
      label: sanitizeBotClue(rawLabel, title),
      ...(validAction ? { action: validAction } : {}),
      ...(pose ? { pose } : {}),
      ...(beat.motion ? { motion: sanitizeMotionSpec(beat.motion) } : {}),
      energy: clamp(Number(beat.energy) || 1.05, 0.7, 1.35),
      mirror: Boolean(beat.mirror),
      hookStep: Boolean(beat.hookStep) || Boolean(validAction?.startsWith("hook_"))
    });
  }

  if (parsedBeats.length < 3) return null;

  // Reject scripts that rely purely on vague idle/wave filler with no specific action or hook step.
  const genericOnly = parsedBeats.every(
    (b) => !b.pose && (b.action === "idle_ready" || b.action === "wave" || b.action === "shrug")
  );
  if (genericOnly) return null;

  const rawTotal = parsedBeats.reduce((sum, beat) => sum + beat.durationSec, 0);
  const targetDuration = clamp(Math.round(requestedDuration || rawTotal), 15, 20);
  const scale = targetDuration / rawTotal;

  let cursor = 0;
  const beats: BotActingBeat[] = parsedBeats.map((beat, index) => {
    const isLast = index === parsedBeats.length - 1;
    const durationSec = isLast
      ? Math.max(1.8, Math.round((targetDuration - cursor) * 10) / 10)
      : Math.max(1.8, Math.round(beat.durationSec * scale * 10) / 10);
    const startSec = Math.round(cursor * 10) / 10;
    cursor += durationSec;
    return {
      id: `beat_${index + 1}`,
      startSec,
      durationSec,
      ...(beat.action ? { action: beat.action } : {}),
      ...(beat.pose ? { pose: beat.pose } : {}),
      ...(beat.motion ? { motion: beat.motion } : {}),
      label: beat.label,
      energy: beat.energy,
      ...(beat.mirror ? { mirror: true } : {}),
      ...(beat.hookStep ? { hookStep: true } : {})
    };
  });

  return {
    durationSeconds: clamp(Math.round(cursor * 10) / 10, 15, 20),
    source,
    startedAt: Date.now(),
    beats
  };
}

/** Smart prompt-aware choreography fallback when AI is unavailable or returns unusable beats. */
function buildSmartFallbackScript(generated: GeneratedPrompt): BotActingScript {
  const key = generated.title.trim().toLowerCase();
  const curated = PROMPT_CHOREOGRAPHY_BANK[key];
  if (curated) {
    return buildTimedScript(curated, 18, generated.title, "local");
  }

  const combined = `${generated.title} ${generated.prompt} ${generated.hint}`;
  for (const rule of KEYWORD_ACTION_RULES) {
    if (rule.pattern.test(combined)) {
      return buildTimedScript(rule.beats, 18, generated.title, "local");
    }
  }

  const categoryDefaults: Record<GeneratedPrompt["category"], CuratedBeat[]> = {
    bollywood: [
      { action: "hook_srk_arms", durationSec: 5.5, label: "Opens both arms in a big filmy pose", hookStep: true, energy: 1.05 },
      { action: "dramatic_laugh", durationSec: 4.0, label: "Delivers a theatrical cinema reaction", energy: 1.1 },
      { action: "hook_bhangra", durationSec: 4.5, label: "Breaks into an iconic Bollywood hook step", hookStep: true, energy: 1.15 },
      { action: "bow", durationSec: 4.0, label: "Takes a dramatic star finale bow", energy: 1.0 }
    ],
    songs: [
      { action: "hook_bhangra", durationSec: 5.5, label: "Hits a high-energy signature dance hook", hookStep: true, energy: 1.15 },
      { action: "singing_mic", durationSec: 4.5, label: "Belts the chorus into an imaginary mic", energy: 1.1 },
      { action: "disco_point", durationSec: 4.5, label: "Grooves with flashy pop-star moves", hookStep: true, energy: 1.15 },
      { action: "clap_cheer", durationSec: 3.5, label: "Claps along to the final beat", energy: 1.1 }
    ],
    actor: [
      { action: "hook_rajini_shades", durationSec: 5.5, label: "Flips dark sunglasses with superstar swagger", hookStep: true, energy: 1.1 },
      { action: "hook_srk_arms", durationSec: 4.5, label: "Strikes a famous silver-screen signature pose", hookStep: true, energy: 1.05 },
      { action: "camera_snap", durationSec: 4.0, label: "Poses smoothly for paparazzi cameras", energy: 1.0 },
      { action: "bow", durationSec: 4.0, label: "Waves and bows to cheering fans", energy: 1.0 }
    ],
    word: [
      { action: "point_forward", durationSec: 3.5, label: "Draws focus to the main everyday clue", energy: 1.05 },
      { action: "invisible_wall", durationSec: 5.5, label: "Mimes the object clearly with both hands", hookStep: true, energy: 1.05 },
      { action: "clap_cheer", durationSec: 4.5, label: "Repeats the clear visual gesture", energy: 1.1 },
      { action: "victory_jump", durationSec: 4.5, label: "Celebrates hoping someone gets it!", energy: 1.1 }
    ]
  };

  return buildTimedScript(categoryDefaults[generated.category], 18, generated.title, "local");
}

function buildCatalogPromptSummary(): string {
  return Object.entries(ACTION_CATALOG)
    .map(([id, desc]) => `- ${id}: ${desc}`)
    .join("\n");
}

/**
 * Generates an accurate, flexible 15-20s looping 3D acting script combining
 * verified procedural movements, iconic Bollywood/charades hook steps, and optional AI pose/motion tuning.
 */
export async function generateBotActingScript(
  generated: GeneratedPrompt,
  options: { easy?: boolean } = {}
): Promise<BotActingScript> {
  const easy = options.easy !== false;
  const key = generated.title.trim().toLowerCase();

  // If this exact title has a bespoke hand-tuned hook-step routine, let AI customize or fall back cleanly;
  // when Grok is configured we still let it generate fresh variations using the verified action catalog!
  if (isGrokConfigured()) {
    const source = getDirectorSource();
    try {
      const system = [
        "You are an expert 3D Dumb Charades choreographer designing an ACCURATE, UNMISTAKABLE, EASY-TO-GUESS 15-20 second looping acting routine for a humanoid 3D bot.",
        "To guarantee the 3D skeleton moves accurately and players can guess fast, pick verified `action` IDs from this catalog (especially `hook_*` steps when they match!):",
        buildCatalogPromptSummary(),
        "",
        "FLEXIBILITY RULES:",
        "- For each beat, choose the BEST matching `action` from the catalog above (and set `hookStep: true` on the signature/most iconic beat!).",
        "- You can ALSO customize any beat flexibly with optional `motion` (`speed`: 1.2..3.6, `amplitude`: 0.7..1.4, `hipBob`: 0..0.1, `hipSway`: 0..0.08, `spineSway`: 0..0.12, `yawWave`: 0..0.18, `headNod`: 0..0.14), `mirror`: true/false, `energy`: 0.8..1.3, and optional `pose` tweaks (`rootYaw`, `fingerL`, `fingerR`, `headForward`)!",
        "- Valid finger shapes: \"open\", \"fist\", \"point\", \"relaxed\", \"pinch\", \"peace\", \"thumbs_up\", \"spider\", \"gun\", \"call_me\", \"flat\".",
        "- ONLY omit `action` and write a full custom `pose` (unit vectors in character space: +X left, -X right, +Y up, +Z toward camera) if NO action in the catalog fits.",
        "- Return ONLY valid JSON:",
        '{"durationSeconds":18,"beats":[{"durationSec":5.0,"action":"hook_cricket_six","hookStep":true,"label":"Takes guard & hits a huge six","energy":1.15,"motion":{"speed":2.2,"amplitude":1.1}}]}',
        "Rules:",
        "- Total durationSeconds must be between 15 and 20 seconds.",
        easy
          ? "- Create 4 to 5 VERY CLEAR, BIG, EASY beats (3.5-6.0s each) with at least 1-2 `hookStep: true` signature moves so players guess immediately!"
          : "- Create 4 to 6 distinct beats that act out the scene cleanly.",
        "- Every `label` must be <= 48 chars, helpful, and NEVER contain any word from the secret answer title."
      ].join("\n");

      const prompt = [
        `Category: ${generated.categoryLabel}`,
        `Secret Answer: ${generated.title}`,
        `Acting Cue: ${generated.prompt}`,
        `Hint: ${generated.hint}`,
        `Variation seed: ${Date.now()}-${Math.floor(Math.random() * 9999)}`,
        "Design a crystal-clear, iconic 15-20s looping routine with accurate movements and signature hook steps!"
      ].join("\n");

      const parsed = await callGrokJson<{
        durationSeconds?: number;
        beats?: RawAiBeat[];
      }>({ system, prompt, timeoutMs: 12_000, temperature: 0.75 });

      if (parsed && Array.isArray(parsed.beats) && parsed.beats.length >= 3) {
        const normalized = normalizeAiScript(parsed.beats, Number(parsed.durationSeconds) || 18, generated.title, source);
        if (normalized) {
          console.log(`[${source}-acting] Generated ${normalized.durationSeconds}s script (${normalized.beats.length} beats) for "${generated.title}"`);
          return normalized;
        }
        console.warn(`[${source}-acting] Returned beats failed validation for "${generated.title}"`);
      } else {
        console.warn(`[${source}-acting] Returned fewer than 3 beats for "${generated.title}"`);
      }
    } catch (error) {
      console.warn(`[${source}-acting] AI choreographer failed; using smart choreography for "${key}":`, error instanceof Error ? error.message : error);
    }
  }

  return buildSmartFallbackScript(generated);
}
