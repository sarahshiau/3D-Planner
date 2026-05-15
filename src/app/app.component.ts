import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent {
  title = 'digital-twin-ui';
  location = '戶外';

  constructor(public router: Router) {}

  get showTopBar(): boolean {
    return this.router.url !== '/login';
  }
}
