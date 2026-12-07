/** One allowlist for the student editor and its admin API/database mappings. */
export type StudentFieldKey = 'full_name' | 'father_name' | 'mother_name' | 'gender' | 'date_of_birth' | 'address'
  | 'phone' | 'email' | 'whatsapp_number' | 'college' | 'university_name' | 'roll_number'
  | 'university_registration_number' | 'class_roll_no' | 'honours_subject' | 'current_semester'
  | 'course' | 'internship_topic' | 'course_id' | 'acceptance_letter_date' | 'review_note';
export interface StudentField {
  key: StudentFieldKey; label: string; hindi: string; group: 'personal' | 'contact' | 'academic' | 'letter';
  kind?: 'date' | 'tel' | 'email' | 'textarea' | 'gender' | 'course'; required?: boolean; maxLength?: number;
  applicationColumn: string; profileColumn?: string;
}
export const STUDENT_FIELDS: readonly StudentField[] = [
  { key: 'full_name', label: 'Student name', hindi: 'छात्र का नाम', group: 'personal', required: true, maxLength: 100, applicationColumn: 'student_name', profileColumn: 'full_name' },
  { key: 'father_name', label: "Father's name", hindi: 'पिता का नाम', group: 'personal', required: true, maxLength: 100, applicationColumn: 'father_name' },
  { key: 'mother_name', label: "Mother's name", hindi: 'माता का नाम', group: 'personal', required: true, maxLength: 100, applicationColumn: 'mother_name' },
  { key: 'gender', label: 'Gender', hindi: 'लिंग', group: 'personal', kind: 'gender', required: true, applicationColumn: 'gender' },
  { key: 'date_of_birth', label: 'Date of birth', hindi: 'जन्मतिथि', group: 'personal', kind: 'date', required: true, applicationColumn: 'date_of_birth' },
  { key: 'address', label: 'Address', hindi: 'पता', group: 'personal', kind: 'textarea', required: true, maxLength: 500, applicationColumn: 'address' },
  { key: 'phone', label: 'Phone (sign-in ID)', hindi: 'मोबाइल नंबर (लॉगिन आईडी)', group: 'contact', kind: 'tel', required: true, maxLength: 20, applicationColumn: 'contact_number', profileColumn: 'phone' },
  { key: 'email', label: 'Email', hindi: 'ईमेल', group: 'contact', kind: 'email', required: true, maxLength: 254, applicationColumn: 'email_address', profileColumn: 'email' },
  { key: 'whatsapp_number', label: 'WhatsApp number', hindi: 'व्हाट्सऐप नंबर', group: 'contact', kind: 'tel', maxLength: 20, applicationColumn: 'whatsapp_number' },
  { key: 'college', label: 'College', hindi: 'कॉलेज', group: 'academic', required: true, maxLength: 200, applicationColumn: 'college_name', profileColumn: 'college' },
  { key: 'university_name', label: 'University name', hindi: 'विश्वविद्यालय का नाम', group: 'academic', maxLength: 200, applicationColumn: 'university_name' },
  { key: 'course', label: 'Degree / programme', hindi: 'डिग्री / पाठ्यक्रम', group: 'academic', maxLength: 100, applicationColumn: 'course' },
  { key: 'honours_subject', label: 'Honours subject', hindi: 'ऑनर्स विषय', group: 'academic', maxLength: 100, applicationColumn: 'honours_subject' },
  { key: 'current_semester', label: 'Current semester', hindi: 'वर्तमान सेमेस्टर', group: 'academic', maxLength: 50, applicationColumn: 'current_semester' },
  { key: 'class_roll_no', label: 'Class roll number', hindi: 'कक्षा रोल नंबर', group: 'academic', maxLength: 50, applicationColumn: 'class_roll_no' },
  { key: 'roll_number', label: 'University roll number', hindi: 'विश्वविद्यालय रोल नंबर', group: 'academic', required: true, maxLength: 50, applicationColumn: 'university_roll_number', profileColumn: 'roll_number' },
  { key: 'university_registration_number', label: 'University registration number', hindi: 'विश्वविद्यालय पंजीकरण संख्या', group: 'academic', maxLength: 100, applicationColumn: 'university_registration_number' },
  { key: 'internship_topic', label: 'Internship topic', hindi: 'इंटर्नशिप विषय', group: 'academic', maxLength: 200, applicationColumn: 'internship_topic' },
  { key: 'course_id', label: 'Internship course', hindi: 'इंटर्नशिप कोर्स', group: 'academic', kind: 'course', applicationColumn: 'course_id', profileColumn: 'course_id' },
  { key: 'acceptance_letter_date', label: 'Acceptance letter date', hindi: 'स्वीकृति पत्र की तारीख़', group: 'letter', kind: 'date', applicationColumn: 'acceptance_letter_date' },
  { key: 'review_note', label: 'Internal review note', hindi: 'अंदरूनी समीक्षा नोट', group: 'letter', kind: 'textarea', maxLength: 1000, applicationColumn: 'review_note' },
];
export const STUDENT_IMAGE_LIMITS = { photo: 250 * 1024, signature: 150 * 1024 } as const;
export type StudentImageKey = keyof typeof STUDENT_IMAGE_LIMITS;
export type StudentEditValues = Record<StudentFieldKey | StudentImageKey, string>;
export type StudentEditableProfile = Partial<Record<StudentFieldKey | StudentImageKey, string | null>> & {
  application_id?: string | null; student_registration_id?: string | null; reference_code?: string | null; approval_status?: string | null;
};
