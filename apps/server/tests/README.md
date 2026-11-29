# Security tests

`security_test.py` runs end-to-end checks against a running API: access control,
sign-in, payments, paid content, uploads, monitoring and more. It needs Python 3
and `psql`; there are no Python packages to install.

**It writes to the database and clears rate limits, so it refuses to run against
anything but a local server and database.** Never point it at Neon.

GitHub runs it on every pull request (`.github/workflows/security.yml`, which
also lists every setting it needs). To run it yourself:

1. Create an empty local PostgreSQL database and apply the schema with
   `npx prisma db push` (from `apps/server`, with `DATABASE_URL` set to it).
2. Start the API with the environment from the workflow file. Set the email and
   image service keys to a single space so nothing leaves your machine.
3. Run `python tests/security_test.py`. Set `TEST_DATABASE_URL`, `TEST_BASE_URL`
   and, if `psql` is not on your PATH, `PSQL`.

The test starts a pretend virus scanner on `CLAMAV_PORT`.
