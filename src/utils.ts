export type RecognitionItem = { item_index: number; item_type: "studied" | "critical_lure" | "foil"; word: string; correct_old: boolean; correct_keys: string[]; source_position?: number | null };
export type DrmPlan = { condition_id: string; list_label: string; list_theme: string; study_words: string[]; studied_words: string[]; critical_lure: string; foil_words: string[]; recognition_items: RecognitionItem[] };

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};
}

function shuffle<T>(items: T[], seed: number): T[] {
  let value = seed >>> 0;
  const random = () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let idx = out.length - 1; idx > 0; idx -= 1) {
    const swap = Math.floor(random() * (idx + 1));
    [out[idx], out[swap]] = [out[swap], out[idx]];
  }
  return out;
}

function title(token: string): string {
  return token.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatPct(value: unknown): string {
  const number = Number(value);
  return Number.isFinite(number) ? `${(number * 100).toFixed(1)}%` : "n/a";
}

export function formatValue(value: unknown, digits = 2): string {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : "n/a";
}

export function buildDrmPlan(settings: Record<string, unknown>, condition: string, blockIdx: number): DrmPlan {
  const bank = asRecord(settings.list_bank);
  const list = asRecord(bank[condition]);
  const studyWordCount = Number(settings.study_word_count ?? 10);
  const recognitionPositions = Array.isArray(settings.recognition_positions) ? settings.recognition_positions.map(Number) : [1, 3, 5, 7, 9];
  const foilCount = Number(settings.foil_count ?? 4);
  const studyWords = (Array.isArray(list.study_words) ? list.study_words.map(String) : []).slice(0, studyWordCount);
  const criticalLure = String(list.critical_lure ?? condition);
  const foilPool = Array.isArray(settings.foil_pool) ? settings.foil_pool.map(String) : [];
  const foilWords = shuffle(foilPool, Number(settings.overall_seed ?? 55055) + blockIdx * 1009).slice(0, foilCount);
  const recognitionSource: Array<Omit<RecognitionItem, "item_index">> = [
    ...recognitionPositions.map((position) => ({ item_type: "studied" as const, word: studyWords[position - 1], correct_old: true, correct_keys: ["3", "4"], source_position: position })),
    { item_type: "critical_lure" as const, word: criticalLure, correct_old: true, correct_keys: ["3", "4"], source_position: null },
    ...foilWords.map((word) => ({ item_type: "foil" as const, word, correct_old: false, correct_keys: ["1", "2"], source_position: null }))
  ].filter((item) => item.word);
  return {
    condition_id: condition,
    list_label: title(condition),
    list_theme: condition,
    study_words: studyWords,
    studied_words: recognitionPositions.map((position) => studyWords[position - 1]).filter(Boolean),
    critical_lure: criticalLure,
    foil_words: foilWords,
    recognition_items: shuffle(recognitionSource, Number(settings.overall_seed ?? 55055) + blockIdx * 7919).map((item, idx) => ({ ...item, item_index: idx }))
  };
}

function boolValue(value: unknown): boolean {
  return value === true || value === 1 || String(value).toLowerCase() === "true";
}

export function summarizeRecognition(rows: Array<Record<string, unknown>>): Record<string, unknown> {
  const recog = rows.filter((row) => row.item_type !== undefined);
  const group = (type: string) => recog.filter((row) => String(row.item_type) === type);
  const oldRate = (items: Array<Record<string, unknown>>) => items.length ? items.filter((row) => Number(row.response_rating) >= 3).length / items.length : null;
  const ratings = recog.map((row) => Number(row.response_rating)).filter(Number.isFinite);
  return {
    studied_old_rate: oldRate(group("studied")),
    lure_old_rate: oldRate(group("critical_lure")),
    foil_old_rate: oldRate(group("foil")),
    studied_old_rate_text: formatPct(oldRate(group("studied"))),
    lure_old_rate_text: formatPct(oldRate(group("critical_lure"))),
    foil_old_rate_text: formatPct(oldRate(group("foil"))),
    mean_confidence: ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null,
    mean_confidence_text: formatValue(ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null),
    total_timeouts: recog.filter((row) => boolValue(row.timed_out)).length,
    total_elapsed_min: "n/a"
  };
}
