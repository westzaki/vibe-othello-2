import styles from "./SettingsScreen.module.css";

interface SettingsScreenProps {
  soundEnabled: boolean;
  onSoundEnabledChange: (enabled: boolean) => void;
  onBack: () => void;
}

export function SettingsScreen({
  soundEnabled,
  onSoundEnabledChange,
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

      <section className={styles.settingsCard} aria-labelledby="sound-setting-title">
        <div className={styles.settingCopy}>
          <span className={styles.settingIcon} aria-hidden="true">
            {soundEnabled ? "♫" : "♪"}
          </span>
          <h2 id="sound-setting-title">効果音</h2>
        </div>

        <button
          className={`${styles.soundSwitch} ${soundEnabled ? styles.soundSwitchOn : ""}`}
          type="button"
          role="switch"
          aria-label="効果音"
          aria-checked={soundEnabled}
          onClick={() => onSoundEnabledChange(!soundEnabled)}
        >
          <span className={styles.switchTrack} aria-hidden="true">
            <i />
          </span>
          <strong>{soundEnabled ? "ON" : "OFF"}</strong>
        </button>
      </section>
    </main>
  );
}
