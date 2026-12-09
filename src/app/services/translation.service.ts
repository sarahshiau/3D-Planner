import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import type { UiText } from '../utils/ui-text';

@Injectable({
  providedIn: 'root'
})
export class TranslationService {
  private readonly document = inject(DOCUMENT);
  private readonly language = signal<'zh' | 'en'>('zh');

  constructor(private translate: TranslateService) {
    this.translate.onLangChange.subscribe(({ lang }) => {
      this.language.set(lang === 'en' ? 'en' : 'zh');
      this.document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';
      this.document.title = this.translate.instant('app.title');
      localStorage.setItem('lang', lang);
    });
  }

  initialize() {
    const lang = localStorage.getItem('lang') === 'en' ? 'en' : 'zh';
    return firstValueFrom(this.translate.use(lang));
  }

  /** 取得目前語言 */
  get currentLang(): 'zh' | 'en' {
    return this.language();
  }

  /** 切換語言並記錄在 localStorage */
  switchLang(lang: 'zh' | 'en') {
    this.translate.use(lang);
  }

  /** 取得翻譯文字（程式中使用） */
  readonly instant: UiText = (key, params) => {
    // Register the locale when a computed chart or results view formats a message.
    this.language();
    return this.translate.instant(key, params);
  };
}
