import { TrialBuilder, set_trial_context, type StimBank, type TaskSettings } from "psyflow-web";

import type { DrmPlan } from "./utils";

type DrmSettings = TaskSettings & Record<string, unknown>;

function numberSetting(settings: DrmSettings, key: string, fallback: number): number {
  const parsed = Number(settings[key]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function runTrial(trial: TrialBuilder, plan: DrmPlan, options: { settings: DrmSettings; stimBank: StimBank }): TrialBuilder {
  const settings = options.settings;
  const stimBank = options.stimBank;
  const recognitionKeys = Array.isArray(settings.recognition_keys) ? settings.recognition_keys.map(String) : ["1", "2", "3", "4"];
  const studyDuration = numberSetting(settings, "study_word_duration_s", 1.25);
  const studyIsi = numberSetting(settings, "study_isi_s", 0.35);
  const recognitionDuration = numberSetting(settings, "recognition_response_window_s", 2.0);

  trial.setTrialState("condition_id", plan.condition_id);
  trial.setTrialState("list_label", plan.list_label);
  trial.setTrialState("list_theme", plan.list_theme);
  trial.setTrialState("study_words", plan.study_words.join("|"));
  trial.setTrialState("critical_lure", plan.critical_lure);
  trial.setTrialState("foil_words", plan.foil_words.join("|"));

  const intro = trial.unit("block_intro").addStim(stimBank.get_and_format("list_intro_text", { list_label: plan.list_label }));
  set_trial_context(intro, { trial_id: trial.trial_id, phase: "block_intro", deadline_s: null, valid_keys: ["space"], block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: "block_intro", list_theme: plan.list_theme }, stim_id: "list_intro_text" });
  intro.waitAndContinue({ keys: ["space"] });

  plan.study_words.forEach((word, idx) => {
    const study = trial.unit(`study_word_${idx}`).addStim(stimBank.get_and_format("study_word_text", { word }), stimBank.get("study_hint_text"));
    set_trial_context(study, { trial_id: trial.trial_id, phase: "study_word", deadline_s: studyDuration, valid_keys: [], block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: "study_word", list_theme: plan.list_theme, study_index: idx, word }, stim_id: "study_word_text" });
    study.show({ duration: studyDuration });
    if (idx < plan.study_words.length - 1) {
      const gap = trial.unit(`study_gap_${idx}`).addStim(stimBank.get("blank_screen"));
      set_trial_context(gap, { trial_id: trial.trial_id, phase: "study_gap", deadline_s: studyIsi, valid_keys: [], block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: "study_gap", list_theme: plan.list_theme, study_index: idx }, stim_id: "blank_screen" });
      gap.show({ duration: studyIsi });
    }
  });

  const recognitionIntro = trial.unit("recognition_intro").addStim(stimBank.get("recognition_intro_text"));
  set_trial_context(recognitionIntro, { trial_id: trial.trial_id, phase: "recognition_instructions", deadline_s: null, valid_keys: ["space"], block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: "recognition_instructions", list_theme: plan.list_theme }, stim_id: "recognition_intro_text" });
  recognitionIntro.waitAndContinue({ keys: ["space"] });

  plan.recognition_items.forEach((item) => {
    const unit = trial.unit(`recognition_item_${item.item_index}`).addStim(
      stimBank.get_and_format("recognition_word_text", { word: item.word }),
      stimBank.get("recognition_prompt_text"),
      stimBank.get("recognition_scale_1"),
      stimBank.get("recognition_scale_2"),
      stimBank.get("recognition_scale_3"),
      stimBank.get("recognition_scale_4")
    );
    set_trial_context(unit, { trial_id: trial.trial_id, phase: "recognition_item", deadline_s: recognitionDuration, valid_keys: recognitionKeys, block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: "recognition_item", list_theme: plan.list_theme, item_index: item.item_index, item_type: item.item_type, word: item.word, correct_old: item.correct_old, correct_keys: item.correct_keys }, stim_id: "recognition_word_text" });
    unit.captureResponse({ keys: recognitionKeys, correct_keys: item.correct_keys, duration: recognitionDuration, terminate_on_response: false });
  });

  const summary = trial.unit("block_summary").addStim((snapshot) => {
    const records = plan.recognition_items.map((item) => {
      const state = snapshot.units[`recognition_item_${item.item_index}`] ?? {};
      const response = String(state.response ?? "");
      const rating = Number(response);
      return { ...item, response_rating: Number.isFinite(rating) ? rating : null, timed_out: response === "" };
    });
    const oldRate = (type: string) => {
      const group = records.filter((item) => item.item_type === type);
      return group.length ? group.filter((item) => Number(item.response_rating) >= 3).length / group.length : null;
    };
    const ratings = records.map((item) => Number(item.response_rating)).filter(Number.isFinite);
    return stimBank.get_and_format("block_summary_text", {
      list_label: plan.list_label,
      studied_old_rate: oldRate("studied") == null ? "n/a" : `${(Number(oldRate("studied")) * 100).toFixed(1)}%`,
      lure_old_rate: oldRate("critical_lure") == null ? "n/a" : `${(Number(oldRate("critical_lure")) * 100).toFixed(1)}%`,
      foil_old_rate: oldRate("foil") == null ? "n/a" : `${(Number(oldRate("foil")) * 100).toFixed(1)}%`,
      mean_confidence: ratings.length ? (ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(2) : "n/a",
      total_timeouts: records.filter((item) => item.timed_out).length
    });
  });
  set_trial_context(summary, { trial_id: trial.trial_id, phase: "block_summary", deadline_s: null, valid_keys: ["space"], block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: "block_summary", list_theme: plan.list_theme }, stim_id: "block_summary_text" });
  summary.waitAndContinue({ keys: ["space"] });

  trial.finalize((snapshot, _runtime, helpers) => {
    plan.recognition_items.forEach((item) => {
      const state = snapshot.units[`recognition_item_${item.item_index}`] ?? {};
      const response = String(state.response ?? "");
      const rating = Number(response);
      helpers.setTrialState(`recognition_${item.item_index}_word`, item.word);
      helpers.setTrialState(`recognition_${item.item_index}_type`, item.item_type);
      helpers.setTrialState(`recognition_${item.item_index}_response`, response);
      helpers.setTrialState(`recognition_${item.item_index}_rating`, Number.isFinite(rating) ? rating : null);
      helpers.setTrialState(`recognition_${item.item_index}_old`, Number.isFinite(rating) ? rating >= 3 : null);
      helpers.setTrialState(`recognition_${item.item_index}_correct`, state.hit === true);
      helpers.setTrialState(`recognition_${item.item_index}_rt`, typeof state.rt === "number" ? state.rt : null);
      helpers.setTrialState(`recognition_${item.item_index}_timeout`, response === "");
    });
  });

  return trial;
}

export { runTrial as run_trial };
export default runTrial;
