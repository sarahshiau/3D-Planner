export interface PathLossModelApi {
  id: number;
  name: string;
  distancePowerLoss: number;
  floorPenetrationLoss: number;
  property: 'default' | 'customized' | string;
  protocol?: string;
}

export interface PathLossModelRow {
  id: number;
  name: string;
  distancePowerLoss: number;
  floorPenetrationLoss: number;
  property: string;
  formula: string;
}

export type AddPathLossModelPayload = Omit<PathLossModelApi, 'id'>;
export type UpdatePathLossModelPayload = PathLossModelApi;
