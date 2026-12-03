export interface TrackingRequest {
  TrackingNo: string;
  AccountNo: string;
  ActiveDataBase: string;
  AccountPWD: string;
}

export interface TrackingResponse {
  TrackInfo?: TrackingRecord[] | null;
  code?: string | number;
  description?: string;
}

export interface TrackingRecord {
  ShipmentInformation?: ShipmentInformation | null;
  trackList?: ShipmentScan[] | null;
}

export interface ShipmentInformation {
  AWBNo?: string | number | null;
  AccountNo?: string | number | null;
  ActWeight?: string | number | null;
  AgentAWB?: string | null;
  ConsigneeDetails?: string | null;
  CustomerCash?: string | number | null;
  Destination?: string | null;
  GoodsDesc?: string | null;
  LastStatus?: string | null;
  Origin?: string | null;
  Pcs?: number | string | null;
  ProductType?: string | null;
  Receiver?: string | null;
  Sender?: string | null;
  ServiceType?: string | null;
  ShipperDetails?: string | null;
  ShipperRef?: string | null;
  SpecialInstruct?: string | null;
  Weight?: string | number | null;
}

export interface ShipmentScan {
  DeliveredTo?: string | null;
  Location?: string | null;
  Remarks?: string | null;
  Status?: string | number | null;
  TransTime?: string | null;
  Transdate?: string | null;
}
