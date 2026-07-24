import { Outlet } from "react-router";

import styles from "./AppLayout.module.css";

export function AppLayout() {
  return (
    <div className={styles.shell}>
      <div className={styles.decorations} aria-hidden="true">
        <span className={`${styles.bubble} ${styles.bubbleOne}`} />
        <span className={`${styles.bubble} ${styles.bubbleTwo}`} />
        <span className={`${styles.bubble} ${styles.bubbleThree}`} />
        <span className={styles.star}>✦</span>
      </div>
      <Outlet />
    </div>
  );
}
