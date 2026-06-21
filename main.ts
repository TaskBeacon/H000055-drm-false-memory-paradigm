import { StimBank, SubInfo, TaskSettings, TrialBuilder, mountTaskApp, next_trial_id, parsePsyflowConfig, reset_trial_counter, set_trial_context, type CompiledTrial } from "psyflow-web";

import { runTrial } from "./src/run_trial";
import { buildDrmPlan, summarizeRecognition } from "./src/utils";

const TASK_ID = "H000055-drm-false-memory-paradigm";
const TASK_NAME = "DRM False Memory Paradigm";
const TASK_DESCRIPTION = "Browser companion for the canonical T000055 DRM False Memory Paradigm.";
type TaskSettingsView = TaskSettings & Record<string, unknown>;

async function loadConfig() {
  const response = await fetch(new URL("./config/config.yaml", import.meta.url));
  if (!response.ok) throw new Error(`Failed to load config: ${response.status} ${response.statusText}`);
  return parsePsyflowConfig(await response.text(), import.meta.url);
}

function waitTrial(stimBank: StimBank, id: string, stimName: string): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: id, block_id: id, trial_index: -1, condition: id });
  const unit = trial.unit(stimName).addStim(stimBank.get(stimName));
  set_trial_context(unit, { trial_id: trial.trial_id, phase: id, deadline_s: null, valid_keys: ["space"], block_id: id, condition_id: id, task_factors: { phase: id }, stim_id: stimName });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.build();
}

function goodbye(stimBank: StimBank): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: "good_bye", block_id: "good_bye", trial_index: 9999, condition: "good_bye" });
  const unit = trial.unit("good_bye").addStim((_, runtime) => {
    const rows = runtime.getReducedRows();
    const flattened: Record<string, unknown>[] = [];
    for (const row of rows) {
      for (let idx = 0; idx < 20; idx += 1) {
        if (row[`recognition_${idx}_type`] === undefined) continue;
        flattened.push({ item_type: row[`recognition_${idx}_type`], response_rating: row[`recognition_${idx}_rating`], timed_out: row[`recognition_${idx}_timeout`] });
      }
    }
    const summary = summarizeRecognition(flattened);
    return stimBank.get_and_format("good_bye_text", {
      studied_old_rate: summary.studied_old_rate_text,
      lure_old_rate: summary.lure_old_rate_text,
      foil_old_rate: summary.foil_old_rate_text,
      mean_confidence: summary.mean_confidence_text,
      total_timeouts: summary.total_timeouts,
      total_elapsed_min: summary.total_elapsed_min
    });
  });
  set_trial_context(unit, { trial_id: trial.trial_id, phase: "good_bye", deadline_s: null, valid_keys: ["space"], block_id: "good_bye", condition_id: "good_bye", task_factors: { phase: "good_bye" }, stim_id: "good_bye_text" });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.build();
}

function buildTrials(settings: TaskSettingsView, stimBank: StimBank): CompiledTrial[] {
  reset_trial_counter();
  const conditions = Array.isArray(settings.conditions) ? settings.conditions.map(String) : ["bread", "cold", "doctor", "fruit", "sleep", "sweet"];
  const trials: CompiledTrial[] = [waitTrial(stimBank, "instruction", "instruction_text")];
  conditions.forEach((condition, idx) => {
    const plan = buildDrmPlan(settings, condition, idx);
    const trial = new TrialBuilder({ trial_id: next_trial_id(), block_id: `block_${idx}`, trial_index: 0, condition });
    runTrial(trial, plan, { settings, stimBank });
    trials.push(trial.build());
  });
  trials.push(goodbye(stimBank));
  return trials;
}

export async function main(root: HTMLElement): Promise<unknown> {
  const parsed = await loadConfig();
  const settings = TaskSettings.from_dict(parsed.task_config) as TaskSettingsView;
  settings.triggers = parsed.trigger_config;
  const subInfo = new SubInfo(parsed.subform_config);
  const stimBank = new StimBank(parsed.stim_config);
  return mountTaskApp({ root, task_id: TASK_ID, task_name: TASK_NAME, task_description: TASK_DESCRIPTION, settings, subInfo, stimBank, buildTrials: () => buildTrials(settings, stimBank) });
}

export default main;
