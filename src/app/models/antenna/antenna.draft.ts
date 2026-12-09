export interface AntennaUpsertDraft {
  antennaID?: number;
  antennaName: string;
  antennaType: string;
  freqStartMHz: number;
  freqEndMHz: number;
  protocol: string;
  ports: number;
  /** Port names from Excel B1; sent as JSON-stringified array in multipart `ports` */
  portNames?: string[];
  model: string;
  manufacturer: string;
  property: string;
  sha256sum?: string;
}

export interface AntennaEditConfirmPayload {
  draft: AntennaUpsertDraft;
  file?: File;
  sha256sum?: string;
}
