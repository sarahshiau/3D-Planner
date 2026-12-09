// src/app/panels/edit-file-panel/edit-file-panel.component.ts
import { Component, Input, Output, EventEmitter } from '@angular/core';

@Component({
  selector: 'app-edit-file-panel',
  templateUrl: './edit-file-panel.component.html',
  styleUrls: ['./edit-file-panel.component.scss'],
})
export class EditFilePanelComponent {
  @Input() exportBusy = false;
  @Input() lastExportedGlbFileName: string | null = null;
  @Output() saveClick = new EventEmitter<void>();
  @Output() exportGlbClick = new EventEmitter<void>();

  projectName = '工業技術研究院';

  layers = [
    { name: '戶外', file: 'OutDoor.glb' },
    // { name: '一樓', file: '1stFloor.glb' },
    // { name: '二樓', file: '2ndFloor.glb' },
  ];

  saveProject(): void {
    this.saveClick.emit();
  }

  exportGlb(): void {
    if (this.exportBusy) return;
    this.exportGlbClick.emit();
  }

  addLayer() {
    // 先用最簡單可 debug 的方式：直接 append 一筆假資料
    const nextIndex = this.layers.length + 1;
    this.layers = [...this.layers, { name: `新圖層 ${nextIndex}`, file: `NewLayer_${nextIndex}.glb` }];
  }
}
