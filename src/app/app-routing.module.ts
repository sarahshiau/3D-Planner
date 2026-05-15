import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { EditSceneComponent } from './pages/EditScene/EditScene.component';
import { osmSceneComponent } from './pages/OSMScene/osmScene.component';
import { MapTestComponent } from './pages/MapTest/map-test.component';

// ✅ 新增
import { NewProjectComponent } from './pages/NewProject/new-project.component';
import { ComputeResultComponent } from './pages/ComputeResult/compute-result.component';
import { GLBmapComponent } from './pages/GLBmap/glbmap.component';
import { LoginComponent } from './pages/Login/login.component';
import { authGuard } from './services/auth.guard';

const routes: Routes = [
  // ✅ 保留你原本預設導向 editscene
  { path: '', redirectTo: 'project/new', pathMatch: 'full' },
  { path: 'login', component: LoginComponent },

  // ✅ 新增專案流程（你可手動開 /project/new）
  { path: 'project/new', component: NewProjectComponent, canActivate: [authGuard] },

  // ✅ GLB 測試頁面
  { path: 'GLBmap', component: GLBmapComponent, canActivate: [authGuard] },

  // ✅ 你既有頁面（全部保留）
  { path: 'editscene', component: EditSceneComponent, canActivate: [authGuard] },
  { path: 'osmscene', component: osmSceneComponent, canActivate: [authGuard] },
  { path: 'map-test', component: MapTestComponent, canActivate: [authGuard] },

  // ✅ 運算結果頁
  { path: 'result', component: ComputeResultComponent, canActivate: [authGuard] },

  // 萬用路由必須放在最後；勿對 Root AppModule 做 loadChildren（會造成循環／執行期異常）
  { path: '**', redirectTo: 'project/new' },
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}
