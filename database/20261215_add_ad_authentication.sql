BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.m_tanto
    ADD COLUMN auth_provider varchar(5) NOT NULL DEFAULT 'local',
    ALTER COLUMN password_hash DROP NOT NULL,
    ADD CONSTRAINT ck_tanto_auth_provider CHECK (auth_provider IN ('local', 'ad')),
    ADD CONSTRAINT ck_tanto_auth_credentials CHECK (
        (auth_provider = 'local' AND password_hash IS NOT NULL)
        OR (auth_provider = 'ad' AND password_hash IS NULL AND NOT password_change_required)
    );

COMMENT ON COLUMN public.m_tanto.auth_provider IS 'Authentication source. Existing accounts remain local; AD accounts are registered after successful directory authentication.';
COMMENT ON COLUMN public.m_tanto.password_hash IS 'Versioned, salted scrypt hash for local accounts; NULL for AD accounts. AD passwords are never stored.';

COMMIT;
