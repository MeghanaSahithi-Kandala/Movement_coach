# Adaption Training & Evaluation Results (Movement Coach)

## 1. Dataset Split (Train vs. Held-Out Evaluation)
Source seed examples: `src/data/adaptationExamples.json` (12 observation-to-coaching pairs)

- **Training Set (`data/adaption_train.csv`, `data/adaption_train.jsonl`) — 9 examples:**
  - `left_knee_moved_inward`
  - `both_knees_moved_inward`
  - `minimal_knee_bend`
  - `moderate_knee_bend`
  - `soft_knee_bend, knees_aligned`
  - `right_knee_moved_inward, minimal_knee_bend`
  - `asymmetric_knee_bend`
  - `low_tracking_confidence`
  - `person_out_of_frame`

- **Held-Out Evaluation Set (`data/adaption_holdout.jsonl`) — 3 examples kept aside:**
  1. `right_knee_moved_inward`
  2. `left_knee_moved_inward, minimal_knee_bend`
  3. `unsteady_landing_hold`

---

## 2. Adaption Dataset Upload & Adaptive Data Run (Completed)
- **Platform:** `https://adaptionlabs.ai/app`
- **Original / Adapted Dataset:** `movement_coaching_feedback` (ID: `29186861-8330-42f0-a427-f1377be353d5`, Pipeline ID: `1d3683b0-9722-417d-951c-2fcc87646606`)
- **Column Mapping:** `prompt` -> Prompt, `completion` -> Completion, Context -> None
- **Initial Data Diagnosis (9 seed rows):**
  - Average prompt length: `14.2 words` | Average completion length: `38.0 words`
  - Quality score: **B** (`9 out of 10`, `33.0%` percentile in `Fitness-sports`)
  - Domain: `Fitness-sports (100%)` | Language: `English (100%)` | Tone: `Practical (89%)`, `Professional (11%)`
- **Adaptive Data Expansion Result:**
  - **Status:** `Success` / `Expand ready`
  - **Adapted Dataset Size:** `19,995 rows` (`6,664 similar · 6,664 domain · 6,664 general`)
  - **Post-Expansion Stats:** Prompt length `112 words`, Completion length `382 words`, Quality Grade `B` (Before `B` / After `B`), Percentile `33.0` (`-4.4%` relative change on Measure tab)
  - **Credit Cost:** `202 Credits` (`1,250` -> `1,048 Credits`)

---

## 3. Tiny AutoScientist Training Run (Completed)
- **Final Status:** `Success` (`Gain: 71.8%` on Dashboard)
- **Augmented Dataset Used:** `movement_coaching_feedback (augmented)` (ID: `bb27ff6b-d9e9-4897-8896-d47a02912609`, `29,920 rows`, avg prompt `130 words`, avg completion `401 words`, `Fitness-sports (100%)`, `English`)
- **Model & Job Identifiers:**
  - **UI Model Name:** `adaption_qwen3_5_2b_movement_coaching_feedba_348223bc`
  - **Config `trained_model_name`:** `adaption_movement_coaching_feedback`
  - **Base Model (`original_model_name`):** `Qwen/Qwen3.5-2B` (`base_model_size`: `2B`)
  - **Finetune Job ID:** `c4d0fc35-ca68-4e98-a4b1-c69adbb4bdc6`
  - **Training Experiment ID:** `348223bc-3260-423d-acfd-872c1f99441f`
- **Final SFT / LoRA Configuration (`AutoScientist SFT Config`):**
  - `training_method`: `sft`, `training_type`: `lora`, `data_format`: `chat`
  - `n_epochs`: `3`, `n_evals`: `5`, `batch_size`: `"max"`
  - `lora_r`: `32`, `lora_alpha`: `64`, `lora_dropout`: `0.05`
  - `lora_trainable_modules`: `k_proj,up_proj,o_proj,q_proj,down_proj,v_proj,gate_proj`
  - `learning_rate`: `0.0002`, `lr_scheduler_type`: `cosine`, `warmup_ratio`: `0.05`, `min_lr_ratio`: `0.05`, `weight_decay`: `0.01`, `max_grad_norm`: `1`, `scheduler_num_cycles`: `0.5`, `train_on_inputs`: `false`
- **Hardware & Credits:** `1x NVIDIA H100 80GB`; `AutoScientist` launch cost `140 Credits` (remaining balance verified at `948 Credits` on Free plan)

---

## 4. Training Metrics & Base vs. Adapted Comparison
From `https://adaptionlabs.ai/app/dataset/bb27ff6b-d9e9-4897-8896-d47a02912609?tab=measure`:

### AutoScientist Win Rate (On `movement_coaching_feedback (augmented)`)
| Model | Win Rate | Notes |
| :--- | :--- | :--- |
| **Base (`Qwen/Qwen3.5-2B`)** | **28%** (`28`) | Baseline pre-adaptation performance on dataset |
| **Adapted (`adaption_qwen3_5_2b_movement_coaching_feedba_348223bc`)** | **72%** (`72`) | **+44 percentage points** (`Gain: 71.8%` shown on Dashboard) |

### Instruction Training Diagnostics (`train/global_step` `0` -> ~`580–600`)
- **Train Loss (`Train/Loss`):** Starts around `~1.22` and trends down to `~0.95–1.03`.
- **Validation Loss (`Validation/Loss`, 5 eval checkpoints):** Decreases smoothly from `~0.97` down to `~0.93`.
- **Learning Rate:** Warms up to `0.00020` and cosine-decays to near `0.00001`.
- **Gradient Norm:** Starts around `~0.40`, drops below `0.20`, and stabilizes around `~0.20–0.28`.
- **Locked Metrics (Builder Plan `$20/month`):** General category win rates and custom evaluation rubrics require upgrading to the Builder plan.

---

## 5. Held-Out Evaluation Prompts & Next Step for Local Inference
Adaption's web interface does **not** include a direct in-browser inference playground for the fine-tuned `Qwen/Qwen3.5-2B` LoRA model (`adaption_qwen3_5_2b_movement_coaching_feedba_348223bc`), and the hosted inference deployment page lists large foundation models only.

To run the 3 held-out prompts from `data/adaption_holdout.jsonl` directly against the trained model, export the trained **Weights** from the AutoScientist tab (`Download` — public export on Free plan, or private export on Builder) or publish to Hugging Face / Kaggle and run local inference against:

1. **Held-Out Prompt 1:**
   - **Input:** `Movement observations: right_knee_moved_inward`
   - **Reference safe response:** `{"summary":"Your right knee drifted inward during the landing.","tip":"Press the outside of your right foot gently into the floor as you bend your knee.","exercise":"Try slow bodyweight squats in front of a mirror, keeping a steady space between both knees."}`
2. **Held-Out Prompt 2:**
   - **Input:** `Movement observations: left_knee_moved_inward, minimal_knee_bend`
   - **Reference safe response:** `{"summary":"Your left knee moved inward and your knees bent only slightly as you landed.","tip":"Bend both hips and knees smoothly on contact while guiding your left knee over your midfoot.","exercise":"Practice slow step-down taps from a low step, keeping your standing knee aligned over your foot."}`
3. **Held-Out Prompt 3:**
   - **Input:** `Movement observations: unsteady_landing_hold`
   - **Reference safe response:** `{"summary":"Your hips and feet shifted side to side right after you landed.","tip":"Try to freeze your athletic landing stance for two full counts before standing up.","exercise":"Practice small low hops and stick each landing quietly for 2 seconds with arms balanced in front."}`
