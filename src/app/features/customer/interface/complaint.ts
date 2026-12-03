export interface ComplaintMasterRequest {
  MasterType: string;
  UserId: string;
  UserPwd: string;
}

export interface ComplaintMasterItem {
  cl_CodeID: string;
  cl_CodeName: string;
}

export interface ComplaintMasterResponse {
  Code: string;
  Description: string;
  Response: ComplaintMasterItem[];
}

export interface ComplaintNumberRequest {
  AccountNo: string;
  CustomerCode: string;
  UserID: string;
  UserPwd: string;
}

export interface ComplaintNumberResponse {
  BookingNo: string;
  Code: string;
  Message: string;
}

export interface ComplaintAccountRequest {
  AccountNo: string;
  UserID: string;
  UserPwd: string;
}

export interface ComplaintAccountDetails {
  cl_AccCode: string;
  cl_CustName: string;
  cl_CPerson: string;
  cl_CustEMail: string;
  cl_CustPhone: string;
  cl_CustMobile: string;
}

export interface ComplaintAccountResponse {
  Code: string;
  Description: string;
  CustomerDetails: ComplaintAccountDetails;
}

export interface CreateComplaintRequest {
  UserID: string;
  UserPwd: string;
  ComplaintData: {
    cl_COREG: string;
    cl_CoDate: string;
    cl_empcode1: string;
    cl_empcode: string;
    cl_AWBNO: string;
    cl_Act: string;
    cl_AssignTo: string;
    cl_Car: string;
    cl_CarNo: string;
    cl_ClientCode: string;
    cl_CustName: string;
    cl_EnqRefNo: string;
    cl_Lev: string;
    cl_Remarks: string;
    cl_Root: string;
    cl_Status: string;
    cl_cPerson: string;
    cl_complaint: string;
    cl_email: string;
    cl_sri: string;
    cl_tel: string;
  };
}

export interface CreateComplaintResponse {
  BookingNo: string;
  Code: string;
  Description: string;
}

export interface ComplaintQueryRequest {
  DataBase: string;
  DateFrom: string;
  DateTo: string;
  SqlString: string;
  UserID: string;
  UserPwd: string;
  AWBno: string;
  InternalStatusCode: string;
  LifecycleStatus: string;
  RegSequenceFrom: string;
  RegSequenceTo: string;
}

export interface ComplaintQueryResponse {
  Code: string;
  Description: string;
  JasonString: string;
}

export interface ComplaintRecord {
  CoReg: string;
  ComplaintDate: string;
  Complaint: string;
  AirwayBillNo: string;
  BookingNumber?: string;
  Remarks: string;
  RootCause: string;
  Status: string;
  StatusCode?: string;
}
