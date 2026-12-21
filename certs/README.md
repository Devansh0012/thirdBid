# Database CA certificates

Put the Supabase CA certificate for the target project here as `supabase-ca.crt` (Supabase dashboard → Database settings → SSL configuration → Download certificate). It is public, not a secret. Set `PGSSLROOTCERT=certs/supabase-ca.crt` and add `?sslmode=verify-full` to `DATABASE_URL`. Without it, hosted environments refuse to start.
