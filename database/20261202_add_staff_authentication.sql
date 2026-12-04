BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.m_tanto (
    tanto_code varchar(10) PRIMARY KEY,
    logon_id varchar(30) NOT NULL,
    tanto_name varchar(100) NOT NULL,
    tanto_name_kana varchar(100),
    mail_address varchar(254),
    contact varchar(200),
    remarks varchar(1000),
    valid_from date NOT NULL DEFAULT CURRENT_DATE,
    valid_until date,
    role varchar(10) NOT NULL DEFAULT 'viewer',
    del_flg numeric(1,0) NOT NULL DEFAULT 0,
    password_hash text NOT NULL,
    password_change_required boolean NOT NULL DEFAULT true,
    auth_version bigint NOT NULL DEFAULT 1,
    record_version bigint NOT NULL DEFAULT 1,
    failed_attempts smallint NOT NULL DEFAULT 0,
    locked_until timestamp with time zone,
    last_login_at timestamp with time zone,
    ins_date timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ins_user varchar(100) NOT NULL,
    upd_date timestamp without time zone,
    upd_user varchar(100),
    CONSTRAINT ck_tanto_code CHECK (tanto_code ~ '^[A-Za-z0-9_-]+$'),
    CONSTRAINT ck_tanto_logon CHECK (logon_id ~ '^[A-Za-z0-9_.@-]+$'),
    CONSTRAINT ck_tanto_name CHECK (length(btrim(tanto_name)) > 0),
    CONSTRAINT ck_tanto_dates CHECK (valid_until IS NULL OR valid_until >= valid_from),
    CONSTRAINT ck_tanto_role CHECK (role IN ('admin', 'editor', 'viewer')),
    CONSTRAINT ck_tanto_del CHECK (del_flg IN (0, 1)),
    CONSTRAINT ck_tanto_versions CHECK (auth_version > 0 AND record_version > 0),
    CONSTRAINT ck_tanto_attempts CHECK (failed_attempts BETWEEN 0 AND 5)
);

CREATE UNIQUE INDEX uq_tanto_code_ci ON public.m_tanto (lower(tanto_code));
CREATE UNIQUE INDEX uq_tanto_logon_ci ON public.m_tanto (lower(logon_id));

CREATE TABLE public.wg_auth_session (
    token_hash char(64) PRIMARY KEY,
    tanto_code varchar(10) NOT NULL REFERENCES public.m_tanto (tanto_code),
    auth_version bigint NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT ck_auth_session_hash CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_auth_session_dates CHECK (expires_at > created_at)
);

CREATE INDEX ix_auth_session_staff ON public.wg_auth_session (tanto_code);
CREATE INDEX ix_auth_session_expiry ON public.wg_auth_session (expires_at);

COMMENT ON TABLE public.m_tanto IS 'Application staff accounts; reference financial-system staff fields without financial permissions or reversible passwords.';
COMMENT ON COLUMN public.m_tanto.password_hash IS 'Versioned, salted scrypt hash. Never returned by the application API.';
COMMENT ON COLUMN public.m_tanto.auth_version IS 'Incremented when credentials or access conditions change; existing sessions become invalid.';
COMMENT ON COLUMN public.m_tanto.record_version IS 'Optimistic edit version, independent of login-attempt counters.';
COMMENT ON TABLE public.wg_auth_session IS 'Opaque local authentication sessions. Only SHA-256 hashes of random session tokens are stored.';

COMMIT;
