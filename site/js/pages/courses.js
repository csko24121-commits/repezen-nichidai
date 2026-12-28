import { sb, toast } from '../lib.js';

// 授業を検索（時間割の画面でも使う）
export async function searchCourses(text) {
  const q = text.trim().replace(/[%_,()]/g, '');
  let req = sb.from('courses').select('id,name,teacher,faculty_id,faculties(name)').order('name').limit(30);
  if (q) req = req.or(`name.ilike.%${q}%,teacher.ilike.%${q}%`);
  const { data, error } = await req;
  if (error) throw error;
  return data;
}

// 授業を作る。同じ授業がすでにあればそれを返す
export async function createCourse({ name, teacher, faculty_id }) {
  const { data, error } = await sb.from('courses').insert({ name, teacher: teacher || null, faculty_id: faculty_id || null }).select('id').single();
  if (!error) return data.id;
  if (/duplicate key/.test(error.message)) {
    const { data: found } = await sb.from('courses').select('id,name,teacher,faculty_id').ilike('name', name.trim());
    const hit = (found || []).find((c) => (c.teacher || '') === (teacher || '').trim() && (c.faculty_id || null) === (faculty_id || null)) || (found || [])[0];
    if (hit) { toast('同じ授業がすでにあったので、そちらを使います'); return hit.id; }
  }
  throw error;
}

export async function boardIdForCourse(courseId) {
  const { data, error } = await sb.from('boards').select('id').eq('course_id', courseId).maybeSingle();
  if (error) throw error;
  return data?.id;
}
