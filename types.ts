
export interface MeetingChecklistItem {
  id: string;
  label: string;
  dueDaysBeforeMeeting?: number;
  // How to do the task, shown under its name
  help?: string;
  // Who usually does it. A label only: anyone can tick the task
  owner?: 'Manager';
  // The job this task is linked to, so doing either one completes both
  action?: 'noi_issued' | 'nom_issued' | 'minutes_issued' | 'nominations' | 'accounts' | 'results';
  // The heading it sits under in the After Meeting stage
  group?: 'Minutes' | 'Updates' | 'Filing and follow-up';
  // Meetings held before this date do not get the task
  since?: string;
}

export interface PostMeetingField {
  id: string;
  label: string;
  fieldKey: string;
  required?: boolean;
}

export interface MeetingDateSettings {
  noiPreferDays: number;
  noiDeadlineDays: number;
  nomPreferDays: number;
  nomDeadlineDays: number;
  minutesPreferDays: number;
  minutesDeadlineDays: number;
  noiResponseDueTime?: string;
  noiResponseReminderDays?: number;
}

export interface ConflictEntry {
  id: string;
  memberName: string;
  matter: string;
  conflictNature: string;
  dateDisclosed: string;
  breachOccurred: 'YES' | 'NO' | '';
  breachNotifiedDate: string;
}

export interface Meeting {
  id: string;
  type: 'AGM' | 'EGM' | 'SGM' | 'Committee';
  date: string;
  time: string;
  venue: string;
  venueAddress?: string;
  
  // Specific to AGM
  noiDueDate?: string;
  noiResponseDueDate?: string;
  noiResponseDueTime?: string;
  noiResponseReminderDays?: number;
  nomDueDate?: string;
  agendaSentDate?: string;
  minutesSentDate?: string;

  // Document Tracking
  noiIssued?: boolean;
  nomIssued?: boolean;
  noiNotApplicable?: boolean;
  minutesIssued?: boolean;
  noiIssuedDate?: string;
  nomIssuedDate?: string;
  minutesIssuedDate?: string;
  nominationsChecked?: boolean;
  nominationsCheckedDate?: string;

  // Checklist Progress: map of itemId to boolean
  checklistProgress?: Record<string, boolean>;
  // Date each checklist item was completed: map of itemId to ISO date string
  checklistDates?: Record<string, string>;
  postMeetingUpdateDismissed?: boolean;
  postMeetingUpdateSaved?: boolean;
  // Date of the AGM that the time and venue were copied from, until staff have checked them
  prefilledFrom?: string;
  // Entered after it was held, so only its minutes are chased
  recordedAfterwards?: boolean;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  date: string;
  complexId: string;
  complexName: string;
  bcNumber: string;
  documentType: 'S146' | 'S147' | 'CPL' | 'Other';
  unitReference: string;
  details: string;
  amountExclGst: number;
  gstAmount: number;
  amountInclGst: number;
  generatedBy: string;
  generatedAt: string;
  recoveredAt?: string;
  recoveredBy?: string;
  deletedAt?: string;
  deletedBy?: string;
  deletionReason?: string;
  unrecoveryReason?: string;
}

export interface InvoicePricingTier {
  id: string;
  name: string;
  amountExclGst: number;
}

export type ComplexType = 'Body Corporate' | 'Incorporated Society';
export type OnboardingType = 'New Development' | 'Takeover';
export type PipelineStage = 'Lead' | 'Appointed' | 'Onboarding' | 'Ready for Review' | 'Live' | 'On Hold' | 'Lost';
export type OnboardingTaskStatus = 'Not Started' | 'In Progress' | 'Waiting External' | 'Blocked' | 'Completed' | 'N/A';

export interface OnboardingTaskProgress {
  status: OnboardingTaskStatus;
  assigneeName?: string;
  completedAt?: string;
  completedBy?: string;
  note?: string;
}

export interface OnboardingNote {
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  category: string;
  createdAt: string;
}

export interface OnboardingTaskTemplate {
  id: string;
  label: string;
  isMandatory?: boolean;
  isISOCOnly?: boolean;
  isBCOnly?: boolean;
}

export interface OnboardingChecklistSection {
  id: string;
  label: string;
  assignedTeam?: string;
  tasks: OnboardingTaskTemplate[];
}

export interface InsuranceStepStatus {
  completed: boolean;
  date?: string;
  userId?: string;
  userName?: string;
}

export interface WorkflowStepConfig {
  id: string;
  label: string;
  offsetDays: number; // Days relative to expiry
  type: 'prior' | 'after';
  isBcOnly?: boolean;
  isValuationCheck?: boolean;
}

export interface InsuranceSettings {
  valuationValidityYears: number;
  workflowSteps: WorkflowStepConfig[];
}

export interface DocumentTemplates {
  noiLetter: string;
  responseForm: string;
  noiLetterBC?: string;
  responseFormBC?: string;
  noiLetterISOC?: string;
  responseFormISOC?: string;
  s146?: string;
  s147?: string;
  cpl?: string;
}

export interface UnitEntry {
  unitNumber: string;
  utilityInterest: number;
}

export interface BodyCorporate {
  id: string;
  bcNumber: string; 
  name: string;
  address: string;
  units: number;
  
  type?: ComplexType;
  managerName: string;
  managementFee: number;
  managementStartDate?: string;
  onboardingType?: OnboardingType;
  isArchived?: boolean;

  financialYearStart?: string; 
  financialYearEnd: string;   
  isGstRegistered?: boolean;

  isocNomDaysPrior?: number; 
  noiNotApplicable?: boolean;

  numberOfCommitteeMeetings?: number;
  numberOfCommitteeMembers?: number;
  approvedBudget?: string;

  meetings: Meeting[];
  conflictRegister?: ConflictEntry[];

  previousAgmDate?: string;
  nextAgmDate?: string;
  nextAgmTime?: string;
  nextAgmVenue?: string;
  nextAgmVenueAddress?: string;
  noiDueDate?: string; 
  noiResponseDueDate?: string;
  noiResponseDueTime?: string;
  motionsDueBy?: string;
  nomDueDate?: string; 
  pollsDone?: boolean;
  postMeetingDocsDone?: boolean;
  minutesSent?: boolean;
  
  noiIssued?: boolean;
  nomIssued?: boolean;

  insuranceExpiry: string; 
  insuranceBroker?: string;
  insuranceUnderwriter?: string;
  lastInsuranceValuationDate?: string;
  insuranceValuer?: string;
  nextValuationDue?: string; 
  insuranceQuestionnaire?: string; 
  insuranceNote?: string;

  insuranceWorkflowProgress?: Record<string, InsuranceStepStatus>;
  insuranceCycleComplete?: boolean;

  hasBwof?: boolean;
  bwofExpiry?: string;
  bwofLastCompletionDate?: string;
  bwofNextRenewalDate?: string;
  bwofConsultant?: string; 
  complianceCompany?: string; 
  complianceContactEmail?: string;
  bofNote?: string;

  hasLtmp?: boolean; 
  ltmpCompletedDate?: string;
  ltmpCompletedBy?: string; 
  nextLtmpRenewalDate?: string; 

  hasHsReport?: boolean;
  hsReportDate?: string;
  hsReportBy?: string; 

  hasBuildingManager?: boolean;
  buildingManagerCompany?: string;
  buildingManagerName?: string;
  buildingManagerPhone?: string;
  buildingManagerEmail?: string;
  
  isocRegistrationType?: '1908' | '2022';
  isocReRegistrationNote?: string;

  lastDebtCollectionDate?: string;
  debtCollectionNote?: string;
  levyInstalmentStatuses?: Array<{ dueDate: string; status: 'new' | 'contacted' | 'letter_sent' | 'resolved' | 'escalated'; lastUpdated?: string; updatedBy?: string; note?: string }>;

  // Statutory Disclosure Fields
  weathertightnessClaimMade?: boolean;
  weathertightnessClaimDetails?: string;
  weathertightnessRemediatedWithoutClaim?: boolean;
  weathertightnessRemediatedDetails?: string;
  weathertightnessNotRemediated?: boolean;
  weathertightnessNotRemediatedDetails?: string;
  earthquakeProneIssues?: boolean;
  earthquakeProneDetails?: string;
  anyOtherSignificantDefects?: boolean;
  anyOtherSignificantDefectsDetails?: string;
  involvedInProceedings?: boolean;
  proceedingsInCourt?: string;
  proceedingsPendingAgainst?: boolean;
  proceedingsInitiatedBy?: boolean;
  proceedingsIntendedToInitiate?: boolean;
  writtenClaimByBC?: boolean;
  waterRateDescription?: string;
  waterRateContractorId?: string;
  waterLastReadingDate?: string;
  operatingFundBalance?: string;
  reserveFundBalance?: string;
  /** The date the two fund balances were taken at. */
  fundBalancesAsAt?: string;
  /** Who last changed these and when. Filled in on every save; missing on older records. */
  fundBalancesUpdated?: { on: string; by: string };
  insuranceUpdated?: { on: string; by: string };
  remedialWorkDone?: boolean;
  remedialWorkDetails?: string;
  disclosureNote?: string;
  lastFinancialStatementBalance?: string;
  ltmpLastRenewalDate?: string;
  ltmpNextRenewalDate?: string;

  bcAccountName?: string;
  bcAccountNumber?: string;
  levyInstalments?: string;
  levyDueDates?: string;
  levyDueDateSchedule?: Array<{ month: number; day: number; year?: number; amount?: number; label?: string }>;
  levyInsuranceSeparate?: boolean;
  levyInsuranceBudget?: number;
  levyInsuranceSplitMethod?: 'equal' | 'utility_interest';
  unitRegister?: UnitEntry[];
  unitRegisterEqualDefault?: boolean;
  debtCollectionReminderDays?: number;

  notes?: string;
  meetingDateSettings?: Partial<MeetingDateSettings>;

  // New Business / Pipeline fields
  pipelineStage?: PipelineStage;
  developerCompany?: string;
  developerContactName?: string;
  developerContactEmail?: string;
  developerContactPhone?: string;
  proposalSubmittedDate?: string;
  adminFeeExclGst?: number;
  letterOfAppointmentDate?: string;
  managementAgreementStatus?: 'Not Started' | 'Draft' | 'Sent' | 'Signed';
  openingResolutionsStatus?: 'Not Started' | 'Draft' | 'Passed';
  openingResolutionsDate?: string;
  anticipatedStartDate?: string;
  confirmedStartDate?: string;
  onboardingProgress?: Record<string, OnboardingTaskProgress>;
  onboardingNotes?: OnboardingNote[];

  disclosureLog?: Array<{ date: string; docType: string; unit: string; generatedBy: string }>;

  // AGM Cycle / Financial Year End workflow
  agmCycleYear?: number;
  agmCycleFinancialsNeededBy?: string;
  agmCycleFinancialsNotes?: string;
  agmCycleFinancialsConfirmedByAccounts?: boolean;
  agmCycleFinancialsAltDate?: string;
  agmCycleFinancialsStatus?: 'not_started' | 'in_progress' | 'done';
}

// WHY string not union: custom roles created in Admin Panel have arbitrary IDs;
// narrowing back to a union would break custom role assignment.
export type UserRole = string;

export type Permission =
  // Admin
  | 'admin_panel' | 'manage_users' | 'manage_templates' | 'manage_system_settings' | 'manage_roles'
  // Dashboard
  | 'view_dashboard' | 'manage_debt_collection'
  // Complexes
  | 'view_complexes' | 'edit_complex_property' | 'edit_complex_meetings'
  | 'edit_complex_insurance' | 'edit_complex_levy' | 'edit_complex_units'
  | 'edit_complex_compliance' | 'edit_complex_disclosure'
  | 'edit_complex_admin_fields' | 'view_complex_history' | 'unlock_meeting_agenda'
  // Documents
  | 'generate_documents' | 'view_debt_flowchart' | 'generate_disclosure'
  // Financial
  | 'view_portfolio_overview' | 'view_oncharge_invoices'
  | 'create_edit_invoices' | 'delete_restore_invoices' | 'view_fye_schedule'
  // Other pages
  | 'view_reports' | 'view_meeting_calendar' | 'create_edit_meetings'
  | 'view_response_library' | 'manage_response_library'
  | 'view_contractors' | 'manage_contractors' | 'delete_contractors'
  | 'view_new_business' | 'manage_new_business';

export interface Role {
  id: string;
  name: string;
  isSystem: boolean;
  isManager: boolean;
  permissions: Permission[];
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  password?: string;
  title?: string;
  phone?: string;
  signatureUrl?: string;
  supportedManagerName?: string;
  emailDigestEnabled?: boolean;
}

export interface SystemSettings {
  headerImageUrl?: string;
  footerImageUrl?: string;
  last_diagnostic_run?: string;
  insuranceSettings?: InsuranceSettings;
  documentTemplates?: DocumentTemplates;
  paragraphSpacing?: number;
  contractorCategories?: string[];
  bwofConfirmationMessage?: string;
  meetingChecklistTemplates?: {
    bc: { NOI: MeetingChecklistItem[]; NOM: MeetingChecklistItem[]; PRIOR_TO_MEETING: MeetingChecklistItem[]; AFTER_MEETING: MeetingChecklistItem[] };
    rs: { NOI: MeetingChecklistItem[]; NOM: MeetingChecklistItem[]; PRIOR_TO_MEETING: MeetingChecklistItem[]; AFTER_MEETING: MeetingChecklistItem[] };
    committee?: { NOI: MeetingChecklistItem[]; NOM: MeetingChecklistItem[]; PRIOR_TO_MEETING: MeetingChecklistItem[]; AFTER_MEETING: MeetingChecklistItem[] };
  };
  meetingVenues?: string[];
  disclosureStandardParagraph?: string;
  disclosureRemediationParagraph?: string;
  waterRateOptions?: string[];
  conflictRegisterTemplate?: string;
  meetingDateSettings?: { bc: MeetingDateSettings; rs: MeetingDateSettings };
  financialStatementLeadTimeWeeks?: number;
  invoicePricingTiers?: InvoicePricingTier[];
  postMeetingFields?: PostMeetingField[];
  emailDigestEnabled?: boolean;
  onboardingChecklistTemplate?: OnboardingChecklistSection[];
  emailTemplates?: {
    noticeOfDelegation?: { subject: string; body: string };
    aigAssociationLiabilityBc?: { subject: string; body: string };
    aigAssociationLiabilityIsoc?: { subject: string; body: string };
    meetingNotice?: { subject: string; body: string };
  };
}

export type ContractorCategory = string;
export type NotingMethod = 'Email' | 'Phone Call' | 'Online Submission';

export interface NotingRequirement {
  method: NotingMethod;
  detail: string;
}

export interface Contractor {
  id: string;
  name: string;
  category: ContractorCategory;
  contactPerson: string;
  email: string;
  phone: string;
  isPreferred?: boolean;
  notingRequirements?: NotingRequirement[];
  notingInstructions?: string;
}

export enum ReminderType {
  INSURANCE = 'INSURANCE',
  INSURANCE_VALUATION = 'INSURANCE_VALUATION',
  BWOF = 'BWOF',
  AGM = 'AGM',
  AGM_DUE = 'AGM_DUE',
  LTMP = 'LTMP',
  FINANCIAL = 'FINANCIAL',
  FINANCIALS_READY = 'FINANCIALS_READY',
  COMPLIANCE = 'COMPLIANCE',
  UPCOMING_ACTION = 'UPCOMING_ACTION',
  LEVY = 'LEVY'
}

export interface Reminder {
  id: string;
  legacyId?: string; // the id used before 2027, so existing notes and snoozes still match
  bcId: string;
  bcName: string;
  type: ReminderType;
  dueDate: string;
  message: string;
  severity: 'high' | 'medium' | 'low';
  doBy?: string; // when we aim to do it, if earlier than the legal deadline in dueDate
  meetingId?: string;
  insurance?: { stepId?: string; stepLabel?: string; enterExpiry?: boolean };
}

export interface TemplateFileRecord {
  name: string;
  data?: string; // base64-encoded .docx content
  uploadedAt: string;
}

export interface ActionComment {
    id: string;
    reminderId: string;
    bcId: string;
    userId: string;
    userName: string;
    text: string;
    timestamp: string;
    isDeleted: boolean;
}

export interface SnoozedAlert {
  id: string;
  reminderId: string;
  bcId: string;
  snoozedUntil: string;
  reason: string;
  snoozedByUserId: string;
  snoozedByUserName: string;
  snoozedAt: string;
}

export interface ResponseTemplate {
  id: string;
  title: string;
  category: string;
  body: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
  updatedBy?: string;
}
