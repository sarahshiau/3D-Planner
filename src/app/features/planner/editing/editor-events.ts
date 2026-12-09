export type PlanningModeType = 'current' | 'whole' | 'ue' | 'area';
export type GoalMode = 'planning' | 'simulation';

export interface ViewFilters {
  showTerminals: boolean;
  showObstacles: boolean;
  showAntennas: boolean;
  showObserveZones: boolean;
  showCustomRegions: boolean;
  showSuggestedBsInstalls: boolean;
  showSuggestedRisInstalls: boolean;
}

export interface DynamicRange {
  min: number;
  max: number;
}

export interface PlanningModeCommittedEvent {
  fromPlanningMode: PlanningModeType;
  toPlanningMode: PlanningModeType;
  fromGoalMode: GoalMode;
  toGoalMode: GoalMode;
}

export type FieldCardSelectPayload = {
  kind:
    | 'obstacle'
    | 'existingBs'
    | 'candidateBs'
    | 'intelligentPanel'
    | 'candidateRis'
    | 'ue'
    | 'zone'
    | 'observe';
  rowId: string;
  sectionId: string;
};
