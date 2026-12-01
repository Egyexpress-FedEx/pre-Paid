export interface ShipmentManifestRequest {
  AccessCode: string;
  Sys_Dtls: string;
  ActiveDataBase: null;
  Ref_Dtls: string;
  Veh_Numb: string;
  Crtd_Date: string;
  Trn_Type: 'SAVE';
  MNF_DT: string;
}

export interface ShipmentManifestResponse {
  Description: string;
  PickupSheetNo: string;
  code: string | number;
}
