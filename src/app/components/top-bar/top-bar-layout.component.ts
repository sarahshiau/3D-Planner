import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TopBarModule } from './top-bar.module';

@Component({
  selector: 'app-top-bar-layout',
  standalone: true,
  imports: [TopBarModule, RouterOutlet],
  template: '<app-top-bar></app-top-bar><router-outlet></router-outlet>',
  styles: [':host { display: block; }'],
})
export class TopBarLayoutComponent {}
