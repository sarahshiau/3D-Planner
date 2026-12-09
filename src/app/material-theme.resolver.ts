import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';
import type { ResolveFn } from '@angular/router';

let ready: Promise<void> | undefined;

export const loadMaterialTheme: ResolveFn<void> = () => {
  const doc = inject(DOCUMENT);
  return ready ??= new Promise<void>((resolve) => {
    const theme = doc.createElement('link');
    theme.rel = 'stylesheet';
    theme.href = 'assets/material/indigo-pink.css';
    theme.onload = () => resolve();
    theme.onerror = () => {
      theme.remove();
      ready = undefined;
      resolve();
    };
    // The application's dialog overrides must come after the vendor theme.
    doc.head.prepend(theme);
  });
};
