import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type {
  Attempt, AttemptReview, Booking, Certificate, CourseDetail, CourseProgress, CourseSummary, Entitlement,
  ExamPaper, Examination, LessonMedia, LessonProgress, Material, Notification, Payment, Profile,
} from '@/lib/types'

const COURSE_FIELDS =
  'id, slug, title, description, exam_body, course_type, instructor_name, thumbnail_url, price_kobo, access_days,' +
  ' programme:programmes(slug, name), class:classes(name), subject:subjects(name)'

async function unwrap<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

// ───────── profile ─────────
export function useProfile() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['profile', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Profile>(supabase.from('profiles').select('*').eq('id', user!.id).single()),
  })
}

export function useUpdateProfile() {
  const qc = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn: (patch: Partial<Omit<Profile, 'id' | 'email'>>) =>
      unwrap(supabase.from('profiles').update(patch).eq('id', user!.id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  })
}

// ───────── catalogue & courses ─────────
export function useCatalogue() {
  return useQuery({
    queryKey: ['catalogue'],
    queryFn: () => unwrap<CourseSummary[]>(supabase.from('courses').select(COURSE_FIELDS).eq('is_published', true).order('title')),
  })
}

export function useCourse(slug: string | undefined) {
  return useQuery({
    queryKey: ['course', slug],
    enabled: !!slug,
    queryFn: async () => {
      const c = await unwrap<CourseDetail>(
        supabase.from('courses')
          .select(`${COURSE_FIELDS}, objectives, course_modules(id, title, position, lessons(id, module_id, title, description, duration_seconds, position, is_preview))`)
          .eq('slug', slug!).single(),
      )
      c.course_modules.sort((a, b) => a.position - b.position)
      c.course_modules.forEach((m) => m.lessons.sort((a, b) => a.position - b.position))
      return c
    },
  })
}

export function useCourseProgress() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['course-progress', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<CourseProgress[]>(supabase.rpc('my_course_progress')),
  })
}

export function useLessonProgress(courseId: string | undefined) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['lesson-progress', user?.id, courseId],
    enabled: !!user && !!courseId,
    queryFn: () => unwrap<LessonProgress[]>(
      supabase.from('lesson_progress').select('lesson_id, course_id, last_position_seconds, seconds_watched, completed_at, updated_at')
        .eq('user_id', user!.id).eq('course_id', courseId!),
    ),
  })
}

export function useLessonMedia(lessonId: string | undefined) {
  return useQuery({
    queryKey: ['lesson-media', lessonId],
    enabled: !!lessonId,
    // returns null when RLS hides it (no access)
    queryFn: () => unwrap<LessonMedia | null>(supabase.from('lesson_media').select('*').eq('lesson_id', lessonId!).maybeSingle()),
  })
}

export function useRecordProgress() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { lessonId: string; position: number; watchedDelta: number; completed?: boolean }) =>
      unwrap(supabase.rpc('record_lesson_progress', {
        _lesson: v.lessonId, _position: Math.floor(v.position), _watched_delta: Math.floor(v.watchedDelta), _completed: !!v.completed,
      })),
    onSuccess: (_d, v) => {
      if (v.completed) {
        qc.invalidateQueries({ queryKey: ['lesson-progress'] })
        qc.invalidateQueries({ queryKey: ['course-progress'] })
      }
    },
  })
}

export function useMaterials() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['materials', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Material[]>(
      supabase.from('learning_materials').select('id, course_id, title, kind, storage_path, downloadable, course:courses(title)').order('created_at', { ascending: false }),
    ),
  })
}

export async function materialUrl(path: string) {
  const { data, error } = await supabase.storage.from('learning-materials').createSignedUrl(path, 60 * 10)
  if (error) throw new Error(error.message)
  return data.signedUrl
}

// ───────── access ─────────
export function useEntitlements() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['entitlements', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Entitlement[]>(
      supabase.from('access_entitlements')
        .select('id, scope, course_id, plan_id, label, starts_at, expires_at, status, created_at, course:courses(slug, title)')
        .eq('user_id', user!.id).order('created_at', { ascending: false }),
    ),
  })
}

export const isEntitlementActive = (e: Entitlement) =>
  e.status === 'active' && new Date(e.starts_at) <= new Date() && (!e.expires_at || new Date(e.expires_at) > new Date())

export function usePayments() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['payments', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Payment[]>(
      supabase.from('payment_transactions').select('id, reference, amount_kobo, currency, status, channel, purpose, paid_at, created_at')
        .eq('user_id', user!.id).order('created_at', { ascending: false }),
    ),
  })
}

export function usePlans() {
  return useQuery({
    queryKey: ['plans'],
    queryFn: () => unwrap<{ id: string; code: string; name: string; price_kobo: number; duration_days: number }[]>(
      supabase.from('subscription_plans').select('id, code, name, price_kobo, duration_days').order('price_kobo'),
    ),
  })
}

// ───────── tutoring ─────────
export function useBookings() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['bookings', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Booking[]>(
      supabase.from('tutor_bookings')
        .select('id, tutor_id, tutor_name, subject, level, mode, starts_at, ends_at, timezone, total_kobo, hourly_rate_kobo, status, meeting_link, location_text, notes, tutor_note, cancel_reason, refund_due, refund_choice, accept_by, paid_at, created_at')
        .eq('student_id', user!.id).order('starts_at', { ascending: true }),
    ),
  })
}

// ───────── notifications & certificates ─────────
export function useNotifications() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['notifications', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Notification[]>(
      supabase.from('notifications').select('id, kind, title, body, link, read_at, created_at')
        .eq('user_id', user!.id).order('created_at', { ascending: false }).limit(100),
    ),
  })
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn: (ids: string[] | 'all') => {
      let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', user!.id).is('read_at', null)
      if (ids !== 'all') q = q.in('id', ids)
      return unwrap(q)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}

export function useCertificates() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['certificates', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Certificate[]>(
      supabase.from('certificates').select('id, certificate_code, course_title, student_name, issued_at').eq('user_id', user!.id).is('revoked_at', null).order('issued_at', { ascending: false }),
    ),
  })
}

// ───────── CBT ─────────
export function useExaminations() {
  return useQuery({
    queryKey: ['examinations'],
    queryFn: () => unwrap<Examination[]>(
      supabase.from('examinations').select('id, title, exam_body, description, duration_minutes, pass_mark, course_id, subject:subjects(name)').eq('is_published', true).order('exam_body'),
    ),
  })
}

export function useAttempts() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['attempts', user?.id],
    enabled: !!user,
    queryFn: () => unwrap<Attempt[]>(
      supabase.from('examination_attempts')
        .select('id, examination_id, started_at, deadline_at, submitted_at, status, total_questions, correct_count, incorrect_count, unanswered_count, score_percent, time_spent_seconds, examination:examinations(title, exam_body, pass_mark)')
        .eq('user_id', user!.id).order('started_at', { ascending: false }),
    ),
  })
}

export function useStartExam() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (examId: string) => unwrap<string>(supabase.rpc('start_exam', { _exam: examId })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attempts'] }),
  })
}

export function useExamPaper(attemptId: string | undefined) {
  return useQuery({
    queryKey: ['paper', attemptId],
    enabled: !!attemptId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () => unwrap<ExamPaper>(supabase.rpc('get_exam_paper', { _attempt: attemptId! })),
  })
}

export function useSaveAnswer() {
  return useMutation({
    mutationFn: (v: { attemptId: string; questionId: string; optionId: string | null }) =>
      unwrap(supabase.rpc('save_answer', { _attempt: v.attemptId, _question: v.questionId, _option: v.optionId })),
    retry: 2,
  })
}

export function useSubmitExam() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (attemptId: string) => unwrap<string>(supabase.rpc('submit_exam', { _attempt: attemptId })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attempts'] })
      qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

export function useAttemptReview(attemptId: string | undefined) {
  return useQuery({
    queryKey: ['review', attemptId],
    enabled: !!attemptId,
    queryFn: () => unwrap<AttemptReview>(supabase.rpc('get_attempt_review', { _attempt: attemptId! })),
  })
}
