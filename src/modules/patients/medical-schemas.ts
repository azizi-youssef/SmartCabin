import { z } from 'zod';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const medicalHistorySchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS).default('unknown'),
  allergies: z.string().trim().max(1000).optional().or(z.literal('')),
  chronicConditions: z.string().trim().max(1000).optional().or(z.literal('')),
  surgicalHistory: z.string().trim().max(1000).optional().or(z.literal('')),
  familyHistory: z.string().trim().max(1000).optional().or(z.literal('')),
  currentMedication: z.string().trim().max(1000).optional().or(z.literal('')),
});

export type MedicalHistoryInput = z.infer<typeof medicalHistorySchema>;

export const consultationNoteSchema = z.object({
  doctorId: z.string().uuid(),
  appointmentId: z.string().uuid().optional().nullable(),
  consultationDate: z.string().optional(),
  chiefComplaint: z.string().trim().min(1, 'required').max(1000),
  clinicalExamination: z.string().trim().max(2000).optional().or(z.literal('')),
  diagnosis: z.string().trim().max(1000).optional().or(z.literal('')),
  prescription: z.string().trim().max(2000).optional().or(z.literal('')),
  recommendations: z.string().trim().max(1000).optional().or(z.literal('')),
});

export type ConsultationNoteInput = z.infer<typeof consultationNoteSchema>;

export interface PatientMedicalHistoryData {
  id: string;
  blood_group: BloodGroup;
  allergies: string | null;
  chronic_conditions: string | null;
  surgical_history: string | null;
  family_history: string | null;
  current_medication: string | null;
  updated_at: string;
}

export interface PatientConsultationNoteData {
  id: string;
  consultation_date: string;
  appointment_id: string | null;
  doctor_id: string;
  doctor_name: string;
  doctor_name_ar: string | null;
  chief_complaint: string;
  clinical_examination: string | null;
  diagnosis: string | null;
  prescription: string | null;
  recommendations: string | null;
  created_at: string;
}

export interface PatientMedicalFile {
  history: PatientMedicalHistoryData | null;
  consultations: PatientConsultationNoteData[];
}
