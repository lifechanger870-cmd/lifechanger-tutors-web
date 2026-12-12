import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { AppRole } from '@/lib/types'
import { nudgeEmails } from '@/lib/emails'

async function unwrap<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

// ───────── types ─────────
export interface Overview {
  students: number; parents: number; tutors: number; new_students_30d: number
  courses_published: number; courses_draft: number; lessons: number
  active_entitlements: number; students_with_access: number; expiring_7d: number
  revenue_total_kobo: number; revenue_30d_kobo: number; tutoring_revenue_kobo: number
  cbt_attempts: number; cbt_avg_score: number | null; exams_published: number
  bookings_upcoming: number; bookings_completed: number; certificates: number
}
export interface MonthRow { month: string; registrations: number; revenue_kobo: number; enrolments: number }
export interface AdminUser {
  id: string; full_name: string; email: string | null; phone: string | null; education_level: string | null; class_name: string | null
  roles: AppRole[]; created_at: string; active_access: number; last_active: string | null; total_count: number
}
export interface UserDetail {
  profile: { id: string; full_name: string; email: string | null; phone: string | null; school: string | null; education_level: string | null; class_name: string | null; created_at: string; username?: string | null; parent_name?: string | null; parent_email?: string | null; parent_phone?: string | null; parent_relationship?: string | null } | null
  roles: AppRole[]
  entitlements: { id: string; label: string; scope: string; course_title: string | null; starts_at: string; expires_at: string | null; status: 'active' | 'suspended' | 'revoked'; created_at: string; granted_by_admin: boolean }[]
  payments: { id: string; reference: string; amount_kobo: number; status: string; channel: string | null; purpose: string; paid_at: string | null; created_at: string }[]
  progress: { course_title: string; completed: number; total: number; last: string | null }[]
  attempts: { id: string; title: string; score_percent: number | null; submitted_at: string | null; status: string }[]
}
export interface AdminPayment {
  id: string; reference: string; amount_kobo: number; status: string; channel: string | null; purpose: string
  paid_at: string | null; created_at: string; user_id: string; full_name: string | null; email: string | null
}
export interface AdminCourse {
  id: string; slug: string; title: string; description: string; objectives: string[]; programme_id: string; class_id: string | null
  subject_id: string | null; exam_body: string | null; course_type: 'subject' | 'package' | 'exam'; instructor_name: string | null
  thumbnail_url: string | null; price_kobo: number; access_days: number | null; is_published: boolean; updated_at: string
}
export interface AdminLesson { id: string; module_id: string; course_id: string; title: string; description: string; duration_seconds: number; position: number; is_preview: boolean; lesson_media: { provider: string; video_ref: string } | null }
export interface AdminModule { id: string; course_id: string; title: string; position: number; lessons: AdminLesson[] }
export interface AdminExam { id: string; title: string; exam_body: string; subject_id: string | null; course_id: string | null; description: string | null; duration_minutes: number; pass_mark: number; shuffle_questions: boolean; is_published: boolean; questions: { count: number }[] }
export interface AdminQuestion { id: string; body: string; explanation: string | null; position: number; options: { id: string; label: string; body: string; is_correct: boolean }[] }
export interface Lookup { programmes: { id: string; slug: string; name: string }[]; classes: { id: string; programme_id: string; name: string }[]; subjects: { id: string; name: string }[]; plans: { id: string; code: string; name: string; price_kobo: number; duration_days: number; is_active: boolean }[] }

// ───────── overview ─────────
export const useOverview = () => useQuery({ queryKey: ['admin', 'overview'], queryFn: () => unwrap<Overview>(supabase.rpc('admin_overview')) })
export const useMonthly = (months = 6) => useQuery({ queryKey: ['admin', 'monthly', months], queryFn: () => unwrap<MonthRow[]>(supabase.rpc('admin_monthly', { _months: months })) })
export const usePopularCourses = () => useQuery({ queryKey: ['admin', 'popular'], queryFn: () => unwrap<{ course_id: string; title: string; students: number; lessons_completed: number }[]>(supabase.rpc('admin_popular_courses', { _limit: 6 })) })

// ───────── users ─────────
export function useAdminUsers(search: string, role: AppRole | null, page: number, pageSize = 25) {
  return useQuery({
    queryKey: ['admin', 'users', search, role, page],
    placeholderData: (prev) => prev,
    queryFn: () => unwrap<AdminUser[]>(supabase.rpc('admin_list_users', { _search: search, _role: role, _limit: pageSize, _offset: page * pageSize })),
  })
}
export const useUserDetail = (id: string | undefined) => useQuery({
  queryKey: ['admin', 'user', id], enabled: !!id,
  queryFn: () => unwrap<UserDetail>(supabase.rpc('admin_user_detail', { _user: id! })),
})

function useInvalidateAdmin() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['admin'] })
}

export function useGrantAccess() {
  const done = useInvalidateAdmin()
  return useMutation({
    mutationFn: (v: { user: string; scope: 'course' | 'all_courses'; course: string | null; plan: string | null; days: number | null; label: string; note?: string }) =>
      unwrap<string>(supabase.rpc('admin_grant_access', { _user: v.user, _scope: v.scope, _course: v.course, _plan: v.plan, _days: v.days, _label: v.label, _note: v.note ?? null })),
    onSuccess: done,
  })
}
export function useUpdateAccess() {
  const done = useInvalidateAdmin()
  return useMutation({
    mutationFn: (v: { id: string; action: 'extend' | 'suspend' | 'reactivate' | 'revoke'; days?: number }) =>
      unwrap(supabase.rpc('admin_update_access', { _entitlement: v.id, _action: v.action, _days: v.days ?? null })),
    onSuccess: done,
  })
}
export function useSetRole() {
  const done = useInvalidateAdmin()
  return useMutation({
    mutationFn: (v: { user: string; role: AppRole; on: boolean }) => unwrap(supabase.rpc('admin_set_role', { _user: v.user, _role: v.role, _on: v.on })),
    onSuccess: done,
  })
}

// ───────── payments ─────────
export const useAdminPayments = (search: string) => useQuery({
  queryKey: ['admin', 'payments', search], placeholderData: (prev) => prev,
  queryFn: () => unwrap<AdminPayment[]>(supabase.rpc('admin_list_payments', { _search: search, _limit: 200 })),
})
export function useRecordPayment() {
  const done = useInvalidateAdmin()
  return useMutation({
    mutationFn: (v: { email: string; plan: string | null; course: string | null; amountKobo: number; reference: string; channel: string; paidAt: string; days: number | null }) =>
      unwrap<string>(supabase.rpc('admin_record_payment', {
        _email: v.email, _plan: v.plan, _course: v.course, _amount_kobo: v.amountKobo, _reference: v.reference, _channel: v.channel, _paid_at: v.paidAt, _days: v.days,
      })),
    onSuccess: () => { nudgeEmails(); return done() },
  })
}

// ───────── lookups ─────────
export const useLookups = () => useQuery({
  queryKey: ['admin', 'lookups'], staleTime: 5 * 60_000,
  queryFn: async (): Promise<Lookup> => {
    const [programmes, classes, subjects, plans] = await Promise.all([
      unwrap<Lookup['programmes']>(supabase.from('programmes').select('id, slug, name').order('position')),
      unwrap<Lookup['classes']>(supabase.from('classes').select('id, programme_id, name').order('position')),
      unwrap<Lookup['subjects']>(supabase.from('subjects').select('id, name').order('name')),
      unwrap<Lookup['plans']>(supabase.from('subscription_plans').select('id, code, name, price_kobo, duration_days, is_active').order('price_kobo')),
    ])
    return { programmes, classes, subjects, plans }
  },
})

// ───────── courses ─────────
const COURSE_COLS = 'id, slug, title, description, objectives, programme_id, class_id, subject_id, exam_body, course_type, instructor_name, thumbnail_url, price_kobo, access_days, is_published, updated_at'
export const useAdminCourses = () => useQuery({
  queryKey: ['admin', 'courses'],
  queryFn: () => unwrap<(AdminCourse & { course_modules: { lessons: { count: number }[] }[] })[]>(
    supabase.from('courses').select(`${COURSE_COLS}, course_modules(lessons(count))`).order('updated_at', { ascending: false })),
})
export const useAdminCourse = (id: string | undefined) => useQuery({
  queryKey: ['admin', 'course', id], enabled: !!id && id !== 'new',
  queryFn: async () => {
    const c = await unwrap<AdminCourse & { course_modules: AdminModule[] }>(
      supabase.from('courses').select(`${COURSE_COLS}, course_modules(id, course_id, title, position, lessons(id, module_id, course_id, title, description, duration_seconds, position, is_preview, lesson_media(provider, video_ref)))`).eq('id', id!).single())
    c.course_modules.sort((a, b) => a.position - b.position)
    c.course_modules.forEach((m) => m.lessons.sort((a, b) => a.position - b.position))
    return c
  },
})
export const useCourseMaterials = (courseId: string | undefined) => useQuery({
  queryKey: ['admin', 'materials', courseId], enabled: !!courseId && courseId !== 'new',
  queryFn: () => unwrap<{ id: string; title: string; kind: string; storage_path: string; lesson_id: string | null; downloadable: boolean }[]>(
    supabase.from('learning_materials').select('id, title, kind, storage_path, lesson_id, downloadable').eq('course_id', courseId!).order('created_at')),
})

/** Generic write helper for the admin's own tables (RLS allows admins only). */
export function useAdminWrite() {
  const done = useInvalidateAdmin()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (op: { table: string; action: 'insert' | 'update' | 'delete' | 'upsert'; values?: Record<string, unknown> | Record<string, unknown>[]; match?: Record<string, unknown>; returning?: boolean }) => {
      const t = supabase.from(op.table)
      // the four builders have different generic result types; the result is unwrapped as unknown anyway
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any
      if (op.action === 'insert') q = t.insert(op.values!)
      else if (op.action === 'upsert') q = t.upsert(op.values!)
      else if (op.action === 'update') q = t.update(op.values!).match(op.match!)
      else q = t.delete().match(op.match!)
      return unwrap<unknown>(op.returning ? q.select().single() : q)
    },
    onSuccess: () => { done(); qc.invalidateQueries({ queryKey: ['catalogue'] }) },
  })
}

export async function uploadFile(bucket: 'learning-materials' | 'course-media', path: string, file: File) {
  // every path is new (timestamped), so no overwrite is needed
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined })
  if (error) throw new Error(error.message)
  return bucket === 'course-media' ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : path
}

// ───────── exams ─────────
export const useAdminExams = () => useQuery({
  queryKey: ['admin', 'exams'],
  queryFn: () => unwrap<AdminExam[]>(supabase.from('examinations').select('id, title, exam_body, subject_id, course_id, description, duration_minutes, pass_mark, shuffle_questions, is_published, questions(count)').order('created_at', { ascending: false })),
})
export const useExamQuestions = (examId: string | undefined) => useQuery({
  queryKey: ['admin', 'questions', examId], enabled: !!examId && examId !== 'new',
  queryFn: () => unwrap<AdminQuestion[]>(supabase.rpc('admin_exam_questions', { _exam: examId! })),
})
export function useSaveQuestion() {
  const done = useInvalidateAdmin()
  return useMutation({
    mutationFn: (v: { exam: string; id: string | null; body: string; explanation: string; options: { label: string; body: string }[]; correct: string }) =>
      unwrap<string>(supabase.rpc('admin_save_question', { _exam: v.exam, _question: v.id, _body: v.body, _explanation: v.explanation, _options: v.options, _correct: v.correct })),
    onSuccess: done,
  })
}

export const useAuditLog = () => useQuery({
  queryKey: ['admin', 'audit'],
  queryFn: () => unwrap<{ id: number; created_at: string; actor: string; action: string; target_type: string | null; target_id: string | null; details: Record<string, unknown> }[]>(supabase.rpc('admin_audit_log', { _limit: 200 })),
})

// ───────── admin team (super admin manages it) ─────────
export const useIsSuperAdmin = () => useQuery({
  queryKey: ['admin', 'is-super'], staleTime: 5 * 60_000,
  queryFn: () => unwrap<boolean>(supabase.rpc('is_super_admin')),
})
export const useAdminTeam = () => useQuery({
  queryKey: ['admin', 'team'],
  queryFn: () => unwrap<{ id: string; full_name: string; email: string; is_super: boolean; admin_since: string }[]>(supabase.rpc('admin_list_admins')),
})
export function useAddAdmin() {
  const done = useInvalidateAdmin()
  return useMutation({ mutationFn: (email: string) => unwrap<string>(supabase.rpc('admin_add_admin', { _email: email })), onSuccess: done })
}

// ───────── instructors ─────────
export interface InstructorCourse {
  id: string; slug: string; title: string; is_published: boolean; thumbnail_url: string | null; modules: number; lessons: number
  lessons_without_video: number; materials: number; tests: number; students: number; avg_completion: number; updated_at: string
}
export const useInstructorCourses = (enabled = true) => useQuery({
  queryKey: ['admin', 'instructor-courses'], enabled,
  queryFn: () => unwrap<InstructorCourse[]>(supabase.rpc('instructor_courses')),
})
export const useCourseStudents = (courseId: string | undefined) => useQuery({
  queryKey: ['admin', 'course-students', courseId], enabled: !!courseId,
  queryFn: () => unwrap<{ user_id: string; full_name: string; class_name: string | null; completed: number; total: number; last_active: string | null; tests_taken: number; avg_score: number | null }[]>(
    supabase.rpc('instructor_course_students', { _course: courseId! })),
})
export const useCourseInstructors = (courseId: string | undefined) => useQuery({
  queryKey: ['admin', 'course-instructors', courseId], enabled: !!courseId,
  queryFn: () => unwrap<{ user_id: string; full_name: string; email: string }[]>(supabase.rpc('admin_course_instructors', { _course: courseId! })),
})
export function useSetCourseInstructor() {
  const done = useInvalidateAdmin()
  return useMutation({
    mutationFn: (v: { course: string; email: string; on: boolean }) => unwrap<string>(supabase.rpc('admin_set_course_instructor', { _course: v.course, _email: v.email, _on: v.on })),
    onSuccess: done,
  })
}

// ───────────── certificates ─────────────
export interface AdminCertificate { id: string; certificate_code: string; course_id: string; course_title: string; issued_at: string; revoked_at: string | null; revoke_reason: string | null; issued_by: string | null }
export const useStudentCertificates = (userId: string | undefined) => useQuery({
  queryKey: ['admin', 'certificates', userId], enabled: !!userId,
  queryFn: () => unwrap<AdminCertificate[]>(supabase.from('certificates')
    .select('id, certificate_code, course_id, course_title, issued_at, revoked_at, revoke_reason, issued_by').eq('user_id', userId!).order('issued_at', { ascending: false })),
})
export function useIssueCertificate() {
  const done = useInvalidateAdmin()
  return useMutation({ mutationFn: (v: { user: string; course: string }) => unwrap<string>(supabase.rpc('admin_issue_certificate', { _user: v.user, _course: v.course })), onSuccess: done })
}
export function useRevokeCertificate() {
  const done = useInvalidateAdmin()
  return useMutation({ mutationFn: (v: { code: string; revoke: boolean; reason?: string }) => unwrap(supabase.rpc('admin_revoke_certificate', { _code: v.code, _revoke: v.revoke, _reason: v.reason ?? null })), onSuccess: done })
}
