import styles from "./SettingsScreen.module.css";

interface SettingsScreenProps {
  soundEnabled: boolean;
  onSoundEnabledChange: (enabled: boolean) => void;
  evaluationBarVisible: boolean;
  onEvaluationBarVisibleChange: (visible: boolean) => void;
  undoEnabled: boolean;
  onUndoEnabledChange: (enabled: boolean) => void;
  onBack: () => void;
}

export function SettingsScreen({
  soundEnabled,
  onSoundEnabledChange,
  evaluationBarVisible,
  onEvaluationBarVisibleChange,
  undoEnabled,
  onUndoEnabledChange,
  onBack,
}: SettingsScreenProps) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button
          className={styles.backButton}
          type="button"
          aria-label="戻る"
          title="戻る"
          onClick={onBack}
        >
          <span aria-hidden="true">←</span>
        </button>
        <h1>設定</h1>
      </header>

      <div className={styles.settingsList}>
        <section className={styles.settingsCard} aria-labelledby="sound-setting-title">
          <div className={styles.settingCopy}>
            <span className={styles.settingIcon} aria-hidden="true">
              {soundEnabled ? "♫" : "♪"}
            </span>
            <h2 id="sound-setting-title">効果音</h2>
          </div>

          <SettingSwitch
            label="効果音"
            enabled={soundEnabled}
            onChange={onSoundEnabledChange}
          />
        </section>

        <section
          className={styles.settingsCard}
          aria-labelledby="evaluation-bar-setting-title"
        >
          <div className={styles.settingCopy}>
            <span className={styles.settingIcon} aria-hidden="true">
              ◐
            </span>
            <h2 id="evaluation-bar-setting-title">形勢バー</h2>
          </div>

          <SettingSwitch
            label="形勢バー"
            enabled={evaluationBarVisible}
            onChange={onEvaluationBarVisibleChange}
          />
        </section>

        <section
          className={styles.settingsCard}
          aria-labelledby="undo-setting-title"
        >
          <div className={styles.settingCopy}>
            <span className={styles.settingIcon} aria-hidden="true">
              ↶
            </span>
            <h2 id="undo-setting-title">待った</h2>
          </div>

          <SettingSwitch
            label="待った"
            enabled={undoEnabled}
            onChange={onUndoEnabledChange}
          />
        </section>
      </div>
    </main>
  );
}

interface SettingSwitchProps {
  label: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

function SettingSwitch({ label, enabled, onChange }: SettingSwitchProps) {
  return (
    <button
      className={`${styles.settingSwitch} ${enabled ? styles.settingSwitchOn : ""}`}
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
    >
      <span className={styles.switchTrack} aria-hidden="true">
        <i />
      </span>
      <strong>{enabled ? "ON" : "OFF"}</strong>
    </button>
  );
}
