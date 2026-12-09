import { Component, ViewEncapsulation } from '@angular/core';

@Component({
  selector: 'app-leaflet-styles',
  standalone: true,
  template: '',
  host: { hidden: '' },
  styleUrls: ['./leaflet-styles.component.scss'],
  // Leaflet creates elements after Angular renders the view.
  encapsulation: ViewEncapsulation.None,
})
export class LeafletStylesComponent {}
