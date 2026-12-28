export type ExamExecutionLocation = "internal" | "external";
export type ExamReferralStatus = "to_refer" | "referred" | "result_received";
export type ExamReferral = {
  executionLocation: ExamExecutionLocation;
  externalProvider: string | null;
  externalContact: string | null;
  referralStatus: ExamReferralStatus | null;
  referredAt: string | null;
  reportName: string | null;
  reportAvailable: boolean;
};
export function referralLabel(status: ExamReferralStatus | null): string {
  return status === "result_received" ? "Résultat externe reçu" : status === "referred" ? "Orienté — résultat attendu" : "À orienter";
}
