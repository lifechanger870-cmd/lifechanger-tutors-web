// Hand-written row types matching supabase/migrations. After linking your project you can
// replace these with generated ones: `npm run db:types`.

export type AppRole = 'student' | 'parent' | 'tutor' | 'instructor' | 'admin'

export interface Profile {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  avatar_url: string | null
  school: string | null
  education_level: string | null
  class_name: string | null
  subjects_of_interest: string[]
  exam_targets: string[]
  timezone: string
}

export interface CourseSummary {
  id: string
  slug: string
  title: string
  description: string
  exam_body: string | null
  course_type: 'subject' | 'package' | 'exam'
  instructor_name: string | null
  thumbnail_url: string | null
  price_kobo: number
  access_days: number | null
  programme: { slug: string; name: string } | null
  class: { name: string } | null
  subject: { name: string } | null
}

export interface Lesson {
  id: string
  module_id: string
  title: string
  description: string
  duration_seconds: number
  position: number
  is_preview: boolean
}

export interface CourseModule {
  id: string
  title: string
  position: number
  lessons: Lesson[]
}

export interface CourseDetail extends CourseSummary {
  objectives: string[]
  course_modules: CourseModule[]
}

export interface LessonMedia {
  lesson_id: string
  provider: 'url' | 'bunny' | 'mux' | 'youtube'
  video_ref: string
}

export interface LessonProgress {
  lesson_id: string
  course_id: string
  last_position_seconds: number
  seconds_watched: number
  completed_at: string | null
  updated_at: string
}

export interface CourseProgress {
  course_id: string
  total_lessons: number
  completed_lessons: number
  seconds_watched: number
  last_lesson_id: string | null
  last_accessed_at: string | null
  has_access: boolean
}

export interface Entitlement {
  id: string
  scope: 'course' | 'all_courses'
  course_id: string | null
  plan_id: string | null
  label: string
  starts_at: string
  expires_at: string | null
  status: 'active' | 'suspended' | 'revoked'
  created_at: string
  course: { slug: string; title: string } | null
}

export interface Payment {
  id: string
  reference: string
  amount_kobo: number
  currency: string
  status: 'pending' | 'success' | 'failed' | 'abandoned' | 'reversed'
  channel: string | null
  purpose: string
  paid_at: string | null
  created_at: string
}

export type BookingStatus =
  | 'pending_payment' | 'pending_tutor_confirmation' | 'confirmed' | 'reschedule_requested'
  | 'in_progress' | 'completed' | 'cancelled' | 'disputed' | 'refunded'

export interface Booking {
  id: string
  tutor_name: string
  subject: string
  level: string | null
  mode: 'online' | 'physical'
  starts_at: string
  ends_at: string
  timezone: string
  total_kobo: number
  hourly_rate_kobo: number
  status: BookingStatus
  meeting_link: string | null
  location_text: string | null
  tutor_id: string
  notes: string | null
  tutor_note: string | null
  cancel_reason: string | null
  refund_due: boolean
  refund_choice: 'credit' | 'refund' | null
  accept_by: string | null
  paid_at: string | null
  created_at: string
}

export interface Notification {
  id: string
  kind: string
  title: string
  body: string | null
  link: string | null
  read_at: string | null
  created_at: string
}

export interface Certificate {
  id: string
  certificate_code: string
  course_title: string
  student_name: string
  issued_at: string
}

export interface Examination {
  id: string
  title: string
  exam_body: string
  description: string | null
  duration_minutes: number
  pass_mark: number
  course_id: string | null
  subject: { name: string } | null
}

export interface Attempt {
  id: string
  examination_id: string
  started_at: string
  deadline_at: string
  submitted_at: string | null
  status: 'in_progress' | 'submitted'
  total_questions: number
  correct_count: number | null
  incorrect_count: number | null
  unanswered_count: number | null
  score_percent: number | null
  time_spent_seconds: number | null
  examination: { title: string; exam_body: string; pass_mark: number } | null
}

export interface PaperOption { id: string; label: string; body: string }
export interface PaperQuestion { id: string; body: string; selected: string | null; options: PaperOption[] }
export interface ExamPaper {
  attempt_id: string
  status: 'in_progress' | 'submitted'
  title: string
  exam_body: string
  deadline_at: string
  server_now: string
  total: number
  questions: PaperQuestion[]
}

export interface ReviewQuestion extends PaperQuestion { explanation: string | null; correct: string }
export interface AttemptReview {
  attempt_id: string
  title: string
  exam_body: string
  pass_mark: number
  total: number
  correct: number
  incorrect: number
  unanswered: number
  score_percent: number
  time_spent_seconds: number
  submitted_at: string
  questions: ReviewQuestion[]
}

export interface Material {
  id: string
  course_id: string
  title: string
  kind: string
  storage_path: string
  downloadable: boolean
  course: { title: string } | null
}
