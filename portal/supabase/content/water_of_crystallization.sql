-- LifeChanger Tutors — first Chemistry content: Calculations Involving Water of Crystallization.
-- Adds (once — safe to run again):
--   • course "SS2 Chemistry" (₦2,500 on its own for 30 days, or included in every subscription plan; published),
--   • module "The Mole Concept & Stoichiometry",
--   • lesson "Calculations Involving Water of Crystallization" with the YouTube video yNrDDyFcqO8,
--   • CBT practice test "Water of Crystallization — Practice Test" (10 questions, 20 minutes, answers explained).
-- The two files (slide notes PDF and the questions-and-solutions document) are uploaded in the admin:
--   Admin → Courses & Lessons → SS2 Chemistry → Notes, past questions and files.
-- Paste into Supabase → SQL Editor → Run.

do $$
declare _course uuid; _module uuid; _lesson uuid; _exam uuid; _q uuid; r record; i int;
begin
  -- course
  select id into _course from public.courses where slug = 'ss2-chemistry';
  if _course is null then
    insert into public.courses (slug, title, description, objectives, programme_id, class_id, department_id, subject_id, exam_body, course_type,
                                instructor_name, price_kobo, access_days, is_published)
    values ('ss2-chemistry', 'SS2 Chemistry',
      'Senior Secondary Chemistry with clear video lessons, slide notes and WAEC/NECO-style practice. Starts with the mole concept and calculations involving water of crystallization.',
      array['Explain what water of crystallization is','Calculate the number of molecules of water of crystallization, X','Solve WAEC/NECO-style hydrated-salt problems step by step'],
      (select id from public.programmes where slug = 'sss'), (select id from public.classes where name = 'SS2' limit 1),
      (select d.id from public.departments d join public.programmes p on p.id = d.programme_id where p.slug = 'sss' and d.name = 'Science' limit 1),
      (select id from public.subjects where slug = 'chemistry'), 'WAEC', 'subject', 'LifeChanger Tutors', 250000, 30, true)
    returning id into _course;
  end if;
  if _course is null then raise exception 'Could not create the course — check the programme "sss" exists'; end if;

  -- module
  select id into _module from public.course_modules where course_id = _course and title = 'The Mole Concept & Stoichiometry';
  if _module is null then
    insert into public.course_modules (course_id, title, position)
    values (_course, 'The Mole Concept & Stoichiometry', coalesce((select max(position) + 1 from public.course_modules where course_id = _course), 1))
    returning id into _module;
  end if;

  -- lesson + video
  select id into _lesson from public.lessons where module_id = _module and title = 'Calculations Involving Water of Crystallization';
  if _lesson is null then
    insert into public.lessons (course_id, module_id, title, description, duration_seconds, position, is_preview)
    values (_course, _module, 'Calculations Involving Water of Crystallization',
      'A hydrated salt is an anhydrous salt combined with a fixed number of water molecules: Anhydrous salt · XH₂O. '
      || 'X = moles of water ÷ moles of anhydrous salt. Worked example: CaCl₂·XH₂O with 49.32% water gives X ≈ 6 (CaCl₂·6H₂O). '
      || 'Download the slide notes, then take the 10-question practice test.',
      0, coalesce((select max(position) + 1 from public.lessons where module_id = _module), 1), false)
    returning id into _lesson;
  end if;
  insert into public.lesson_media (lesson_id, provider, video_ref) values (_lesson, 'youtube', 'yNrDDyFcqO8')
  on conflict (lesson_id) do update set provider = excluded.provider, video_ref = excluded.video_ref;

  -- CBT practice test
  select id into _exam from public.examinations where course_id = _course and title = 'Water of Crystallization — Practice Test';
  if _exam is null then
    insert into public.examinations (title, exam_body, subject_id, course_id, description, duration_minutes, pass_mark, shuffle_questions, is_published)
    values ('Water of Crystallization — Practice Test', 'WAEC', (select id from public.subjects where slug = 'chemistry'), _course,
      '10 multiple-choice questions on calculating X in hydrated salts. Use X = moles of H₂O ÷ moles of anhydrous salt (H₂O = 18 g/mol). Full step-by-step solutions after you submit.',
      20, 50, true, true)
    returning id into _exam;
    for r in select * from (values
  (1, 'Hydrated copper(II) tetraoxosulphate(VI), CuSO₄·XH₂O, contains 36.07% water of crystallization by mass. Calculate the value of X. (CuSO₄ = 160 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 36.07 g, CuSO₄ = 100 − 36.07 = 63.93 g. Moles of H₂O = 36.07 ÷ 18 = 2.004. Moles of CuSO₄ = 63.93 ÷ 160 = 0.3996. X = 2.004 ÷ 0.3996 = 5.015 ≈ 5 (CuSO₄·5H₂O).', 'C', array['3', '4', '5', '7']),
  (2, 'Washing soda is a hydrated sodium trioxocarbonate(IV) salt with the formula Na₂CO₃·XH₂O. If the salt contains 62.94% water of crystallization, determine X. (Na₂CO₃ = 106 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 62.94 g, Na₂CO₃ = 37.06 g. Moles of H₂O = 62.94 ÷ 18 = 3.497. Moles of Na₂CO₃ = 37.06 ÷ 106 = 0.3496. X = 3.497 ÷ 0.3496 = 10.003 ≈ 10 (Na₂CO₃·10H₂O).', 'D', array['5', '7', '8', '10']),
  (3, 'Epsom salt, MgSO₄·XH₂O, is found to contain 51.22% water of crystallization by mass. What is the number of molecules of water of crystallization, X? (MgSO₄ = 120 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 51.22 g, MgSO₄ = 48.78 g. Moles of H₂O = 51.22 ÷ 18 = 2.846. Moles of MgSO₄ = 48.78 ÷ 120 = 0.4065. X = 2.846 ÷ 0.4065 = 7.001 ≈ 7 (MgSO₄·7H₂O).', 'C', array['2', '5', '7', '9']),
  (4, 'Hydrated barium chloride (BaCl₂·XH₂O) contains 14.75% water of crystallization. Calculate the value of X. (BaCl₂ = 208 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 14.75 g, BaCl₂ = 85.25 g. Moles of H₂O = 14.75 ÷ 18 = 0.8194. Moles of BaCl₂ = 85.25 ÷ 208 = 0.4099. X = 0.8194 ÷ 0.4099 = 1.999 ≈ 2 (BaCl₂·2H₂O).', 'B', array['1', '2', '4', '6']),
  (5, 'When 12.50 g of hydrated iron(II) tetraoxosulphate(VI), FeSO₄·XH₂O, was heated to constant mass, 6.84 g of the anhydrous salt remained. Find the value of X. (FeSO₄ = 152 g/mol, H₂O = 18 g/mol)', 'Water driven off = 12.50 − 6.84 = 5.66 g. Moles of H₂O = 5.66 ÷ 18 = 0.3144. Moles of FeSO₄ = 6.84 ÷ 152 = 0.0450. X = 0.3144 ÷ 0.0450 = 6.987 ≈ 7 (FeSO₄·7H₂O).', 'D', array['4', '5', '6', '7']),
  (6, 'Glauber''s salt has the formula Na₂SO₄·XH₂O and contains 55.90% water of crystallization. Determine the value of X. (Na₂SO₄ = 142 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 55.90 g, Na₂SO₄ = 44.10 g. Moles of H₂O = 55.90 ÷ 18 = 3.106. Moles of Na₂SO₄ = 44.10 ÷ 142 = 0.3106. X = 3.106 ÷ 0.3106 = 10.00 ≈ 10 (Na₂SO₄·10H₂O).', 'C', array['6', '8', '10', '12']),
  (7, 'Hydrated cobalt(II) chloride (CoCl₂·XH₂O) contains 45.38% water of crystallization by mass. Calculate the value of X. (CoCl₂ = 130 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 45.38 g, CoCl₂ = 54.62 g. Moles of H₂O = 45.38 ÷ 18 = 2.521. Moles of CoCl₂ = 54.62 ÷ 130 = 0.4202. X = 2.521 ÷ 0.4202 = 6.000 ≈ 6 (CoCl₂·6H₂O).', 'C', array['2', '4', '6', '8']),
  (8, 'A 5.00 g sample of hydrated zinc tetraoxosulphate(VI), ZnSO₄·XH₂O, loses 2.20 g of water upon strong heating. What is the value of X? (ZnSO₄ = 161 g/mol, H₂O = 18 g/mol)', 'Anhydrous ZnSO₄ = 5.00 − 2.20 = 2.80 g. Moles of H₂O = 2.20 ÷ 18 = 0.1222. Moles of ZnSO₄ = 2.80 ÷ 161 = 0.01739. X = 0.1222 ÷ 0.01739 = 7.027 ≈ 7 (ZnSO₄·7H₂O).', 'D', array['3', '5', '6', '7']),
  (9, 'Gypsum is a hydrated calcium tetraoxosulphate(VI) salt, CaSO₄·XH₂O, containing 20.93% water of crystallization. Find X. (CaSO₄ = 136 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 20.93 g, CaSO₄ = 79.07 g. Moles of H₂O = 20.93 ÷ 18 = 1.163. Moles of CaSO₄ = 79.07 ÷ 136 = 0.5814. X = 1.163 ÷ 0.5814 = 2.000 ≈ 2 (CaSO₄·2H₂O).', 'B', array['1', '2', '3', '4']),
  (10, 'Hydrated magnesium chloride, MgCl₂·XH₂O, contains 53.20% water of crystallization by mass. Calculate the value of X. (MgCl₂ = 95 g/mol, H₂O = 18 g/mol)', 'Assume 100 g: H₂O = 53.20 g, MgCl₂ = 46.80 g. Moles of H₂O = 53.20 ÷ 18 = 2.956. Moles of MgCl₂ = 46.80 ÷ 95 = 0.4926. X = 2.956 ÷ 0.4926 = 6.001 ≈ 6 (MgCl₂·6H₂O).', 'B', array['4', '6', '8', '10'])
    ) as t(pos, body, explanation, correct, opts) loop
      insert into public.questions (examination_id, body, explanation, position) values (_exam, r.body, r.explanation, r.pos) returning id into _q;
      for i in 1..4 loop
        insert into public.question_options (question_id, label, body, is_correct)
        values (_q, substr('ABCD', i, 1), r.opts[i], substr('ABCD', i, 1) = r.correct);
      end loop;
    end loop;
  end if;

  raise notice 'Done. Course %, lesson %, practice test %', _course, _lesson, _exam;
end $$;
