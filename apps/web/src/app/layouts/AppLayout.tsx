import { useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router";

import styles from "./AppLayout.module.css";

export function AppLayout() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    const main = document.querySelector<HTMLElement>("main");
    if (main !== null) {
      main.tabIndex = -1;
      main.focus({ preventScroll: true });
    }
  }, [pathname]);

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
