export interface AntennaRow {
  id: number;
  name: string;
  type: string;
  freqMHz: string;
  network: string;
  count: number;
  model: string;
  vendor: string;
  property?: string;
}

export type AntennaListRow = Omit<AntennaRow, 'id'> & {
  id?: number;
  __uiStatus?: 'ready' | 'uploading' | 'error';
  __uiKey?: string;
  __uiError?: string;
};
