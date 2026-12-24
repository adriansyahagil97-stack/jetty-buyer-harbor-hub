-- Run only against a disposable local PostgreSQL cluster, never Lovable Cloud.
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.review_tasks (id integer);
INSERT INTO public.review_tasks VALUES (1);
INSERT INTO public.user_roles VALUES
  ('00000000-0000-0000-0000-000000000001', 'admin'),
  ('00000000-0000-0000-0000-000000000002', 'coordinator'),
  ('00000000-0000-0000-0000-000000000003', 'activity_creator'),
  ('00000000-0000-0000-0000-000000000004', 'staff');
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT ON public.review_tasks TO authenticated;
ALTER TABLE public.review_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "review read" ON public.review_tasks FOR SELECT TO authenticated USING (true);

-- The runner loads the project's actual reviewer function and policy migration here.