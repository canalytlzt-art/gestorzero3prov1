/**
 * Catálogo inicial de movimentos (apenas nomes e sinônimos — sem mídia de terceiros).
 * Movimentos ≠ categorias de bloco ≠ formatos de cronômetro: "AMRAP" e "EMOM" nunca
 * aparecem aqui; instruções como "Unrack" podem ser cadastradas como personalizadas.
 */
export const MOVEMENT_CATEGORIES = [
  "weightlifting",
  "ginastica",
  "monoestrutural",
  "barra",
  "dumbbell",
  "kettlebell",
  "peso_corporal",
  "corrida",
  "remo",
  "bike",
  "ski",
  "especiais",
  "mobilidade",
  "personalizado",
] as const;
export type MovementCategory = (typeof MOVEMENT_CATEGORIES)[number];

export const MOVEMENT_CATEGORY_LABELS: Record<MovementCategory, string> = {
  weightlifting: "Levantamento de peso",
  ginastica: "Ginástica",
  monoestrutural: "Monoestruturais",
  barra: "Barra",
  dumbbell: "Dumbbell",
  kettlebell: "Kettlebell",
  peso_corporal: "Peso corporal",
  corrida: "Corrida",
  remo: "Remo",
  bike: "Bike",
  ski: "Ski",
  especiais: "Equipamentos e especiais",
  mobilidade: "Mobilidade",
  personalizado: "Personalizado",
};

export interface Movement {
  id: string;
  name: string;
  category: MovementCategory;
  aliases: string[];
  /** Unidade sugerida para o campo principal. */
  unit?: "reps" | "m" | "cal" | "s";
}

const m = (id: string, name: string, category: MovementCategory, aliases: string[] = [], unit?: Movement["unit"]): Movement => ({
  id,
  name,
  category,
  aliases,
  ...(unit ? { unit } : {}),
});

export const MOVEMENTS: Movement[] = [
  // Levantamento olímpico e powerlifting
  m("snatch", "Snatch", "weightlifting", ["arranco", "full snatch", "sn"]),
  m("power-snatch", "Power Snatch", "weightlifting", ["ps", "p. snatch"]),
  m("hang-snatch", "Hang Snatch", "weightlifting", ["hs"]),
  m("hang-power-snatch", "Hang Power Snatch", "weightlifting", ["hps"]),
  m("squat-snatch", "Squat Snatch", "weightlifting", ["sq snatch"]),
  m("overhead-squat", "Overhead Squat", "weightlifting", ["ohs", "agachamento overhead"]),
  m("snatch-balance", "Snatch Balance", "weightlifting"),
  m("clean", "Clean", "weightlifting", ["squat clean", "full clean", "cl"]),
  m("power-clean", "Power Clean", "weightlifting", ["pc"]),
  m("hang-clean", "Hang Clean", "weightlifting", ["hc"]),
  m("hang-power-clean", "Hang Power Clean", "weightlifting", ["hpc"]),
  m("clean-and-jerk", "Clean and Jerk", "weightlifting", ["c&j", "cj", "arremesso"]),
  m("jerk", "Jerk", "weightlifting", ["split jerk", "push jerk", "pj"]),
  m("push-jerk", "Push Jerk", "weightlifting", ["pj"]),
  m("split-jerk", "Split Jerk", "weightlifting", ["sj"]),
  m("push-press", "Push Press", "weightlifting", ["pp"]),
  m("strict-press", "Strict Press", "weightlifting", ["shoulder press", "press", "desenvolvimento"]),
  m("thruster", "Thruster", "weightlifting", ["thrusters"]),
  m("cluster", "Cluster", "weightlifting", ["squat clean thruster"]),
  m("front-squat", "Front Squat", "weightlifting", ["fs", "agachamento frontal"]),
  m("back-squat", "Back Squat", "weightlifting", ["bs", "agachamento"]),
  m("deadlift", "Deadlift", "weightlifting", ["dl", "levantamento terra", "terra"]),
  m("sumo-deadlift-high-pull", "Sumo Deadlift High Pull", "weightlifting", ["sdhp"]),
  m("bench-press", "Bench Press", "weightlifting", ["supino"]),
  m("romanian-deadlift", "Romanian Deadlift", "weightlifting", ["rdl", "stiff"]),
  m("good-morning", "Good Morning", "weightlifting", ["gm"]),
  // Ginástica
  m("pull-up", "Pull-up", "ginastica", ["pullup", "barra fixa", "kipping pull-up", "pu"]),
  m("strict-pull-up", "Strict Pull-up", "ginastica", ["strict pu"]),
  m("chest-to-bar", "Chest-to-Bar", "ginastica", ["c2b", "ctb", "chest to bar pull-up"]),
  m("bar-muscle-up", "Bar Muscle-up", "ginastica", ["bmu", "bar mu"]),
  m("ring-muscle-up", "Ring Muscle-up", "ginastica", ["rmu", "ring mu", "muscle-up"]),
  m("toes-to-bar", "Toes-to-Bar", "ginastica", ["t2b", "ttb"]),
  m("knees-to-elbow", "Knees-to-Elbow", "ginastica", ["k2e", "kte"]),
  m("handstand-push-up", "Handstand Push-up", "ginastica", ["hspu", "kipping hspu"]),
  m("strict-handstand-push-up", "Strict Handstand Push-up", "ginastica", ["strict hspu", "shspu"]),
  m("handstand-walk", "Handstand Walk", "ginastica", ["hsw", "parada de mão andando"], "m"),
  m("handstand-hold", "Handstand Hold", "ginastica", ["parada de mão"], "s"),
  m("wall-walk", "Wall Walk", "ginastica", ["ww"]),
  m("ring-dip", "Ring Dip", "ginastica", ["dips nas argolas"]),
  m("bar-dip", "Bar Dip", "ginastica", ["dip", "paralelas"]),
  m("ring-row", "Ring Row", "ginastica", ["remada nas argolas"]),
  m("rope-climb", "Rope Climb", "ginastica", ["rc", "subida na corda"]),
  m("legless-rope-climb", "Legless Rope Climb", "ginastica", ["legless"]),
  m("pistol", "Pistol", "ginastica", ["pistol squat", "agachamento unilateral"]),
  m("l-sit", "L-sit", "ginastica", [], "s"),
  m("ghd-sit-up", "GHD Sit-up", "ginastica", ["ghd"]),
  m("hip-extension", "Hip Extension", "ginastica", ["ghd hip extension"]),
  // Peso corporal
  m("air-squat", "Air Squat", "peso_corporal", ["agachamento livre", "squat"]),
  m("push-up", "Push-up", "peso_corporal", ["flexão", "pushup"]),
  m("hand-release-push-up", "Hand Release Push-up", "peso_corporal", ["hrpu"]),
  m("sit-up", "Sit-up", "peso_corporal", ["abdominal", "abmat sit-up"]),
  m("burpee", "Burpee", "peso_corporal", ["burpees"]),
  m("burpee-over-bar", "Burpee Over the Bar", "peso_corporal", ["bob", "lateral burpee over bar"]),
  m("bar-facing-burpee", "Bar-facing Burpee", "peso_corporal", ["bfb"]),
  m("burpee-box-jump-over", "Burpee Box Jump Over", "peso_corporal", ["bbjo"]),
  m("box-jump", "Box Jump", "peso_corporal", ["bj", "salto na caixa"]),
  m("box-jump-over", "Box Jump Over", "peso_corporal", ["bjo"]),
  m("step-up", "Box Step-up", "peso_corporal", ["step up"]),
  m("lunge", "Lunge", "peso_corporal", ["walking lunge", "afundo", "avanço"]),
  m("jumping-jack", "Jumping Jack", "peso_corporal", ["polichinelo"]),
  m("mountain-climber", "Mountain Climber", "peso_corporal", ["escalador"]),
  m("v-up", "V-up", "peso_corporal"),
  m("hollow-hold", "Hollow Hold", "peso_corporal", ["hollow"], "s"),
  m("plank", "Plank", "peso_corporal", ["prancha"], "s"),
  m("superman", "Superman", "peso_corporal"),
  m("broad-jump", "Broad Jump", "peso_corporal", ["salto horizontal"]),
  // Monoestruturais e cardio
  m("double-under", "Double Under", "monoestrutural", ["du", "dus", "double unders", "corda dupla"]),
  m("single-under", "Single Under", "monoestrutural", ["corda simples", "single unders"]),
  m("run", "Run", "corrida", ["corrida", "running"], "m"),
  m("shuttle-run", "Shuttle Run", "corrida", ["vai e vem"], "m"),
  m("row", "Row", "remo", ["remo", "rowing", "c2 row"], "m"),
  m("bike-erg", "Bike Erg", "bike", ["bikeerg", "c2 bike"], "cal"),
  m("assault-bike", "Assault Bike", "bike", ["air bike", "echo bike", "ab"], "cal"),
  m("ski-erg", "Ski Erg", "ski", ["skierg", "ski"], "cal"),
  m("swim", "Swim", "monoestrutural", ["natação"], "m"),
  // Barra (implemento)
  m("barbell-row", "Barbell Row", "barra", ["remada curvada"]),
  m("hang-squat-clean", "Hang Squat Clean", "barra", ["hsc"]),
  m("ground-to-overhead", "Ground to Overhead", "barra", ["g2oh", "gtoh"]),
  m("shoulder-to-overhead", "Shoulder to Overhead", "barra", ["s2oh", "stoh"]),
  // Dumbbell
  m("db-snatch", "Dumbbell Snatch", "dumbbell", ["db snatch", "alternating db snatch"]),
  m("db-clean", "Dumbbell Clean", "dumbbell", ["db clean"]),
  m("db-thruster", "Dumbbell Thruster", "dumbbell", ["db thruster"]),
  m("db-box-step-over", "Dumbbell Box Step-over", "dumbbell", ["db step over"]),
  m("devil-press", "Devil Press", "dumbbell"),
  m("db-walking-lunge", "Dumbbell Walking Lunge", "dumbbell", ["db lunge"]),
  m("db-farmers-carry", "Farmer's Carry", "dumbbell", ["farmer carry", "farmers walk"], "m"),
  // Kettlebell
  m("kb-swing", "Kettlebell Swing", "kettlebell", ["kbs", "russian swing", "american swing", "swing"]),
  m("goblet-squat", "Goblet Squat", "kettlebell"),
  m("kb-snatch", "Kettlebell Snatch", "kettlebell", ["kb snatch"]),
  m("turkish-get-up", "Turkish Get-up", "kettlebell", ["tgu"]),
  m("kb-clean", "Kettlebell Clean", "kettlebell", ["kb clean"]),
  // Especiais
  m("wall-ball", "Wall Ball", "especiais", ["wb", "wall ball shot", "wallball"]),
  m("med-ball-clean", "Med Ball Clean", "especiais", ["mb clean"]),
  m("sandbag-carry", "Sandbag Carry", "especiais", ["sandbag"], "m"),
  m("sled-push", "Sled Push", "especiais", ["trenó"], "m"),
  m("sled-pull", "Sled Pull", "especiais", [], "m"),
  m("yoke-carry", "Yoke Carry", "especiais", ["yoke"], "m"),
  m("slam-ball", "Slam Ball", "especiais", ["ball slam"]),
  m("battle-rope", "Battle Rope", "especiais", ["corda naval"], "s"),
  // Mobilidade
  m("couch-stretch", "Couch Stretch", "mobilidade", [], "s"),
  m("pigeon-stretch", "Pigeon Stretch", "mobilidade", ["pombo"], "s"),
  m("worlds-greatest-stretch", "World's Greatest Stretch", "mobilidade", ["wgs"]),
  m("cat-cow", "Cat-Cow", "mobilidade", ["gato-camelo"]),
  m("thoracic-rotation", "Thoracic Rotation", "mobilidade", ["rotação torácica"]),
  m("banded-shoulder-stretch", "Banded Shoulder Stretch", "mobilidade", ["mobilidade de ombro com elástico"], "s"),
  m("pvc-pass-through", "PVC Pass-through", "mobilidade", ["pass through"]),
  m("deep-squat-hold", "Deep Squat Hold", "mobilidade", ["agachamento profundo"], "s"),
];

const normalizeText = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9&]+/g, " ")
    .trim();

const INDEX = MOVEMENTS.map((movement) => ({
  movement,
  keys: [movement.name, ...movement.aliases].map(normalizeText),
}));

/**
 * Sugestões para preenchimento automático. Nunca bloqueia nomes personalizados:
 * o chamador deve sempre permitir manter o texto digitado.
 */
export function searchMovements(query: string, limit = 8): Movement[] {
  const q = normalizeText(query);
  if (!q) return [];
  const scored: Array<{ movement: Movement; score: number }> = [];
  for (const { movement, keys } of INDEX) {
    let score = 0;
    for (const key of keys) {
      if (key === q) score = Math.max(score, 100);
      else if (key.startsWith(q)) score = Math.max(score, 60 - Math.min(20, key.length - q.length));
      else if (key.split(" ").some((word) => word.startsWith(q))) score = Math.max(score, 35);
      else if (q.length >= 3 && key.includes(q)) score = Math.max(score, 20);
    }
    if (score > 0) scored.push({ movement, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.movement.name.localeCompare(b.movement.name))
    .slice(0, limit)
    .map((entry) => entry.movement);
}

/** Correspondência exata (nome ou sinônimo); null se for nome personalizado. */
export function findMovement(name: string): Movement | null {
  const q = normalizeText(name);
  if (!q) return null;
  const singular = q.endsWith("s") ? q.slice(0, -1) : q;
  for (const { movement, keys } of INDEX) {
    if (keys.includes(q) || keys.includes(singular)) return movement;
  }
  return null;
}
