import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import type { UiText } from '../../../utils/ui-text';
import { map, Subscription } from 'rxjs';
import type { RisApi } from '../../../models/ris.model';
import { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import { PathLossModelService } from '../../../services/pathloss-model.service';
import { ResultDataService, type ResultApiResponse } from '../../../services/result-data.service';
import { AuthService } from '../../../services/auth.service';
import { RisService, type RisProfileDto } from '../../../services/ris.service';
import { ResultPanelData } from './result-panel-data';
import { readSettingInput, type ResultPanelSelection } from './result-panel-input';
import { asFiniteNumber } from './result-sidebar-cards';
import { observeResultPathlossModels, risProfileCacheKey } from './result-sidebar-catalog';

@Injectable()
export class ResultPanelDataSource {
  private readonly result = inject(ResultDataService).result;
  readonly preview = inject(ResultDataService).resultMvp;
  private readonly fieldDomainStore = inject(FieldDomainStoreService);
  private readonly pathLossModels = inject(PathLossModelService);
  private readonly auth = inject(AuthService);
  private readonly risService = inject(RisService);
  private readonly settingInput = computed(() => readSettingInput(this.result()));
  private readonly risCatalogById = signal<Record<number, RisApi>>({});
  readonly risProfileByKey = signal<Record<string, RisProfileDto>>({});
  readonly fieldDomainState = toSignal(this.fieldDomainStore.state$, {
    initialValue: this.fieldDomainStore.snapshot,
  });
  readonly pathLossModelList = toSignal(
    observeResultPathlossModels(
      toObservable(this.settingInput).pipe(map((input) => input?.sessionId)),
      (session) => this.pathLossModels.requestCatalog(session),
    ),
    { initialValue: [] },
  );

  constructor() {
    effect((onCleanup) => {
      const session = this.settingInput()?.sessionId;
      if (!session || !this.auth.canUseRis()) return;

      const request = this.risService.loadRisListFromApi(session).subscribe({
        next: (list) => {
          const map: Record<number, RisApi> = {};
          for (const item of list ?? []) {
            const id = asFiniteNumber((item as any)?.risID ?? (item as any)?.risId);
            if (id !== null && id > 0) {
              map[id] = item;
            }
          }
          this.risCatalogById.set(map);
        },
        error: () => {
          // best-effort catalog for result object panel
        },
      });
      onCleanup(() => request.unsubscribe());
    });

    effect((onCleanup) => {
      const input = this.settingInput();
      const rows = input?.risList?.defaultRis ?? [];
      const session = input?.sessionId;
      if (!rows.length || !session || !this.auth.canUseRis()) return;

      const requests = new Subscription();
      onCleanup(() => requests.unsubscribe());
      for (const row of rows) {
        const risId = asFiniteNumber(row?.modelId ?? row?.libRisId ?? row?.risId ?? row?.risID ?? row?.id);
        const profileId = asFiniteNumber(row?.profileId ?? row?.profileID);
        if (risId === null || profileId === null || risId <= 0 || profileId <= 0) continue;

        const key = risProfileCacheKey(risId, profileId);
        if (untracked(this.risProfileByKey)[key]) continue;

        requests.add(
          this.risService.getRisProfilesOnApi(risId, session).subscribe({
            next: (profiles) => {
              const found = profiles.find((p) => Number(p.profileId ?? p.profileID) === profileId) ?? null;
              if (!found) return;
              this.risProfileByKey.update((cache) => ({ ...cache, [key]: found }));
            },
            error: () => {
              // profile lookup is best-effort for result object panel
            },
          }),
        );
      }
    });
  }

  forSelection(
    selection: () => ResultPanelSelection,
    readResult: () => ResultApiResponse | null = this.result,
    localize?: UiText,
  ): ResultPanelData {
    return new ResultPanelData(this, selection, readResult, localize);
  }

  getRisModelForId(risID: number): RisApi | null {
    const fromCatalog = this.risCatalogById()[risID];
    if (fromCatalog) return fromCatalog;
    return (
      this.risService.risApiCatalog.find((r) => Number((r as any).risID ?? (r as any).risId) === risID) ??
      null
    );
  }
}
