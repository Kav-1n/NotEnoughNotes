import type { JSX } from 'react';
import styles from './App.module.css';
import { BrandMark } from './BrandMark';

export function App(): JSX.Element {
  return (
    <div className={styles.shell}>
      <a className="nen-skip-link" href="#nen-main">
        Skip to main content
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.brandLink} href="#/">
            <BrandMark />
            <div className={styles.brandCopy}>
              <h1 className={styles.wordmark}>NotEnoughNotes</h1>
              <p className={styles.subtitle}>Made by Kav1n</p>
            </div>
          </a>
        </div>
      </header>
      <main id="nen-main" className={styles.main} tabIndex={-1} />
    </div>
  );
}
