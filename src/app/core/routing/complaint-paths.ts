export const complaintSegment = 'complaint';
export const complaintHistorySegment = 'complaint-history';
export const legacyComplaintHistorySegment = 'complaint-query';

export const complaintPath = `/customer/${complaintSegment}`;
export const complaintHistoryPath = `/customer/${complaintHistorySegment}`;

export function complaintReturnPath(url: string | null): string | null {
  const path = url?.split(/[?#]/, 1)[0];
  if (path === complaintPath) return complaintPath;
  if (path === complaintHistoryPath || path === `/customer/${legacyComplaintHistorySegment}`) {
    return complaintHistoryPath;
  }
  return null;
}
