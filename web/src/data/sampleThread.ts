import type { CaseInput } from '../types';

export const SAMPLE_CASE: CaseInput = {
  case_name: 'Chen v. Taylor — Parenting Time Log',
  court: 'BC Provincial Court',
  file_number: 'PC-FAM-2026-0142',
  applicant_name: 'Alex Chen',
  respondent_name: 'Jordan Taylor',
  child_name: 'Maya',
  anonymize: true,
  notes: 'Consent parenting schedule: alternating weekends Friday 5:00 PM to Sunday 6:00 PM plus Wednesday dinner 4:30 PM to 7:30 PM.',
};

export const SAMPLE_CUSTODY_THREAD = `[15/01/2026, 14:15:10] Alex Chen: Hi Jordan, confirming I will pick Maya up tomorrow (Friday) at 5:00 PM at school per our schedule.
[15/01/2026, 14:42:05] Jordan Taylor: Actually you're not picking Maya up this weekend. We have plans with my sister and I'm keeping her here.
[15/01/2026, 14:45:22] Alex Chen: Friday 5 PM to Sunday 6 PM is my scheduled parenting time under our signed agreement. Can we please stick to the order or arrange make-up time?
[15/01/2026, 14:51:40] Jordan Taylor: I don't care what the court order says, I decide when Maya goes with you. Don't show up at the school or I'll make sure you regret it.
[15/01/2026, 14:55:11] Alex Chen: You are being completely ridiculous and selfish, stop playing games with my daughter!
[18/01/2026, 18:10:00] Alex Chen: Hi Jordan, I called twice at 6:00 PM for my scheduled Sunday FaceTime with Maya and it went straight to voicemail. Can she call back?
[18/01/2026, 18:34:19] Jordan Taylor: I blocked your number on her iPad because Maya told me she doesn't want to talk to a dad who causes so much stress.
[21/01/2026, 09:20:03] Jordan Taylor: Just letting you know I enrolled Maya at Westside Academy and switched her pediatrician to Dr. Patel yesterday. No need to attend.
[21/01/2026, 09:28:45] Alex Chen: We have joint parental responsibilities for education and medical decisions. Please share the school registration and Dr. Patel's clinic information so I can be listed as a guardian.
[21/01/2026, 09:40:12] Jordan Taylor: I'm not giving you the clinic info or school portal login. You don't need to be involved in her appointments.
[23/01/2026, 17:45:00] Alex Chen: I have been waiting at the library exchange point since 4:30 PM for Wednesday parenting time. Are you on your way with Maya?
[23/01/2026, 18:12:30] Jordan Taylor: Forgot to tell you we stayed at soccer. Better luck next week.`;
