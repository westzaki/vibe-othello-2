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
      <button className={styles.backButton} type="button" onClick={onBack}>
        <span aria-hidden="true">←</span>
        オープニングにもどる
      </button>

      <header className={styles.hero}>
        <div className={styles.soundMascot} aria-hidden="true">
          <span className={styles.mascotDisc}>
            <i />
            <i />
          </span>
          <span className={`${styles.soundWave} ${styles.soundWaveOne}`} />
          <span className={`${styles.soundWave} ${styles.soundWaveTwo}`} />
        </div>
        <p>GAME SETTINGS</p>
        <h1>設定</h1>
        <span>じぶん好みの遊びやすさにしよう</span>
      </header>

      <section className={styles.settingsCard} aria-labelledby="sound-setting-title">
        <div className={styles.settingCopy}>
          <span className={styles.settingIcon} aria-hidden="true">
            {soundEnabled ? "♫" : "♪"}
          </span>
          <div>
            <h2 id="sound-setting-title">効果音</h2>
            <p>石を置く音と、ひっくり返る音</p>
          </div>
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

      <p className={styles.savedNote} role="status">
        <span aria-hidden="true">✓</span>
        この設定は次に遊ぶときも覚えておきます
      </p>
    </main>
  );
}
