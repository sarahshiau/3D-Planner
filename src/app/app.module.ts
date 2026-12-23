import { APP_INITIALIZER, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';
import { AppComponent } from './app.component';
import { AppRoutingModule } from './app-routing.module';
import { sessionExpiryInterceptor } from './services/session-expiry.interceptor';
import { TranslationService } from './services/translation.service';
import { LoginComponent } from './pages/Login/login.component';

@NgModule({
  declarations: [AppComponent, LoginComponent],
  imports: [
    BrowserModule,
    BrowserAnimationsModule,
    FormsModule,
    AppRoutingModule,
    TranslateModule.forRoot({ fallbackLang: 'zh' }),
  ],
  providers: [
    provideHttpClient(withInterceptors([sessionExpiryInterceptor])),
    provideTranslateHttpLoader({ prefix: './assets/i18n/', suffix: '.json' }),
    { provide: APP_INITIALIZER, multi: true, deps: [TranslationService],
      useFactory: (language: TranslationService) => () => language.initialize() },
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
