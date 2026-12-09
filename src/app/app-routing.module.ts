import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { loadMaterialTheme } from './material-theme.resolver';
import { LoginComponent } from './pages/Login/login.component';
import { authGuard } from './services/auth.guard';

const plannerStyles = { materialTheme: loadMaterialTheme };
const routes: Routes = [
  // 無啟動資料的入口統一回到新建頁。
  { path: '', redirectTo: 'project/new', pathMatch: 'full' },
  { path: 'login', component: LoginComponent },

  // 兩個全螢幕編輯器各自在場景版面內顯示頂欄。
  { path: 'GLBmap', loadComponent: () => import('./pages/GLBmap/glbmap.component').then(page => page.GLBmapComponent), canActivate: [authGuard], resolve: plannerStyles },
  { path: 'editscene', loadComponent: () => import('./pages/EditScene/EditScene.component').then(page => page.EditSceneComponent), canActivate: [authGuard], resolve: plannerStyles },

  {
    path: '',
    canActivateChild: [authGuard],
    resolve: plannerStyles,
    loadComponent: () => import('./components/top-bar/top-bar-layout.component').then(layout => layout.TopBarLayoutComponent),
    children: [
      { path: 'project/new', loadComponent: () => import('./pages/NewProject/new-project.component').then(page => page.NewProjectComponent) },
      { path: 'map-test', loadComponent: () => import('./pages/MapTest/map-test.component').then(page => page.MapTestComponent) },
      { path: 'result', loadComponent: () => import('./pages/ComputeResult/compute-result.component').then(page => page.ComputeResultComponent) },
    ],
  },

  // 萬用路由必須放在最後。
  { path: '**', redirectTo: 'project/new' },
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}
