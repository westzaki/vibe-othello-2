import { DIFFICULTY_PROFILES } from "../../domain/difficultyProfiles";
import {
  gameConfigFromSetupDraft,
  type DiscColor,
  type GameConfig,
  type GameSetupDraft,
} from "../../domain/game";
import styles from "./OpeningScreen.module.css";

interface OpeningScreenProps {
  setupDraft: GameSetupDraft;
  onSetupDraftChange: (draft: GameSetupDraft) => void;
  onStart: (config: GameConfig) => void;
  onOpenSettings: () => void;
}

export function OpeningScreen({
  setupDraft,
  onSetupDraftChange,
  onStart,
  onOpenSettings,
}: OpeningScreenProps) {
  const { mode, humanColor, difficulty, coachEnabled } = setupDraft;
  const selectedDifficulty = DIFFICULTY_PROFILES[difficulty - 1];

  function updateSetupDraft(changes: Partial<GameSetupDraft>) {
    onSetupDraftChange({ ...setupDraft, ...changes });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onStart(gameConfigFromSetupDraft(setupDraft));
  }

  return (
    <main className={styles.page}>
      <button
        className={styles.settingsButton}
        type="button"
        aria-label="設定"
        title="設定"
        onClick={onOpenSettings}
      >
        <span aria-hidden="true">⚙</span>
      </button>

      <section className={styles.hero} aria-labelledby="opening-title">
        <div className={styles.logoDiscs} aria-hidden="true">
          <span className={`${styles.logoDisc} ${styles.logoDiscBlack}`}>
            <i />
            <i />
          </span>
          <span className={styles.sparkle}>✦</span>
          <span className={`${styles.logoDisc} ${styles.logoDiscWhite}`}>
            <i />
            <i />
          </span>
        </div>
        <h1 id="opening-title">Vibe Othello</h1>
      </section>

      <form className={styles.setupCard} onSubmit={submit}>
        <fieldset className={styles.fieldset}>
          <legend>対戦相手</legend>
          <div className={styles.modeGrid}>
            <ChoiceCard
              name="mode"
              value="twoPlayers"
              checked={mode === "twoPlayers"}
              onChange={() => updateSetupDraft({ mode: "twoPlayers" })}
              icon="👫"
              label="ふたり"
            />
            <ChoiceCard
              name="mode"
              value="cpu"
              checked={mode === "cpu"}
              onChange={() => updateSetupDraft({ mode: "cpu" })}
              icon="🤖"
              label="CPU"
            />
          </div>
        </fieldset>

        {mode === "cpu" ? (
          <div className={styles.cpuOptions}>
            <fieldset className={styles.fieldset}>
              <legend>あなたの色</legend>
              <div className={styles.colorGrid}>
                <ColorChoice
                  color="black"
                  checked={humanColor === "black"}
                  onChange={() => updateSetupDraft({ humanColor: "black" })}
                  label="黒・先手"
                />
                <ColorChoice
                  color="white"
                  checked={humanColor === "white"}
                  onChange={() => updateSetupDraft({ humanColor: "white" })}
                  label="白・後手"
                />
              </div>
            </fieldset>

            <fieldset className={styles.fieldset}>
              <legend>CPUレベル</legend>
              <div className={styles.difficultyGrid} role="radiogroup" aria-label="CPUレベル">
                {DIFFICULTY_PROFILES.map((option) => (
                  <label
                    key={option.level}
                    className={`${styles.difficultyChoice} ${
                      difficulty === option.level ? styles.choiceSelected : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="difficulty"
                      value={option.level}
                      aria-label={`レベル${option.level} ${option.label}`}
                      checked={difficulty === option.level}
                      onChange={() =>
                        updateSetupDraft({ difficulty: option.level })
                      }
                    />
                    <strong>{option.level}</strong>
                  </label>
                ))}
              </div>
              <div className={styles.difficultyDescription} aria-live="polite">
                <span className={styles.difficultyIcon} aria-hidden="true">
                  {selectedDifficulty.icon}
                </span>
                <span>
                  <strong>Lv{selectedDifficulty.level}</strong>
                  <span aria-hidden="true">・</span>
                  <span>{selectedDifficulty.label}</span>
                </span>
              </div>
            </fieldset>

            <label className={styles.coachToggle}>
              <span className={styles.coachToggleIcon} aria-hidden="true">
                🧑‍🏫
              </span>
              <span className={styles.coachToggleCopy}>
                <strong>コーチモード</strong>
                <small>対戦中に最善手と、その理由を聞けます</small>
              </span>
              <input
                type="checkbox"
                checked={coachEnabled}
                onChange={(event) =>
                  updateSetupDraft({ coachEnabled: event.target.checked })
                }
              />
              <span className={styles.coachSwitch} aria-hidden="true">
                <i />
              </span>
            </label>
          </div>
        ) : null}

        <button className={styles.startButton} type="submit">
          スタート
          <span className={styles.arrow} aria-hidden="true">
            →
          </span>
        </button>
      </form>
    </main>
  );
}

interface ChoiceCardProps {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  icon: string;
  label: string;
}

function ChoiceCard({ name, value, checked, onChange, icon, label }: ChoiceCardProps) {
  return (
    <label className={`${styles.choiceCard} ${checked ? styles.choiceSelected : ""}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} />
      <span className={styles.choiceIcon} aria-hidden="true">
        {icon}
      </span>
      <strong>{label}</strong>
      <span className={styles.checkmark} aria-hidden="true">
        ✓
      </span>
    </label>
  );
}

interface ColorChoiceProps {
  color: DiscColor;
  checked: boolean;
  onChange: () => void;
  label: string;
}

function ColorChoice({ color, checked, onChange, label }: ColorChoiceProps) {
  return (
    <label className={`${styles.colorChoice} ${checked ? styles.choiceSelected : ""}`}>
      <input
        type="radio"
        name="human-color"
        value={color}
        checked={checked}
        onChange={onChange}
      />
      <span className={`${styles.miniDisc} ${styles[miniDiscClass(color)]}`} />
      <strong>{label}</strong>
      <span className={styles.checkmark} aria-hidden="true">
        ✓
      </span>
    </label>
  );
}

function miniDiscClass(color: DiscColor): string {
  return color === "black" ? "miniDiscBlack" : "miniDiscWhite";
}
