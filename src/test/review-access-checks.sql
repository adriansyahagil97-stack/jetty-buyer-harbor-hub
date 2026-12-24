SET ROLE authenticated;
DO $$
DECLARE
  identity text;
  expected integer;
  actual integer;
BEGIN
  FOR identity, expected IN SELECT * FROM (VALUES
    ('00000000-0000-0000-0000-000000000001', 1),
    ('00000000-0000-0000-0000-000000000002', 1),
    ('00000000-0000-0000-0000-000000000003', 0),
    ('00000000-0000-0000-0000-000000000004', 0),
    ('00000000-0000-0000-0000-000000000005', 0),
    ('', 0)
  ) AS cases(identity, expected)
  LOOP
    PERFORM set_config('request.jwt.claim.sub', identity, true);
    SELECT count(*) INTO actual FROM public.review_tasks;
    IF actual <> expected THEN
      RAISE EXCEPTION 'Review access failed for %: expected %, got %', identity, expected, actual;
    END IF;
  END LOOP;
END $$;
RESET ROLE;