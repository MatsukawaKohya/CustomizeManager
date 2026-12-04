BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.wg_cust_change_history (
    history_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_type varchar(10) NOT NULL,
    entity_id varchar(100) NOT NULL,
    product_kbn varchar(20),
    houzin_id varchar(20),
    master_type_code varchar(30),
    field_name varchar(100) NOT NULL,
    field_label varchar(100) NOT NULL,
    old_value text,
    new_value text,
    changed_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    changed_by varchar(100) NOT NULL,
    CONSTRAINT ck_cust_history_entity CHECK (
        (entity_type IN ('head', 'body') AND product_kbn IS NOT NULL
            AND houzin_id IS NOT NULL AND master_type_code IS NULL)
        OR
        (entity_type = 'master' AND master_type_code IS NOT NULL
            AND product_kbn IS NULL AND houzin_id IS NULL)
    ),
    CONSTRAINT ck_cust_history_changed CHECK (old_value IS DISTINCT FROM new_value)
);

CREATE INDEX ix_cust_history_record
    ON public.wg_cust_change_history (product_kbn, houzin_id, history_id DESC);
CREATE INDEX ix_cust_history_master
    ON public.wg_cust_change_history (master_type_code, entity_id, history_id DESC)
    WHERE entity_type = 'master';

COMMENT ON TABLE public.wg_cust_change_history
    IS 'Screen-originated field changes. Inserted atomically with the corresponding data update.';
COMMENT ON COLUMN public.wg_cust_change_history.changed_by
    IS 'Server-assigned actor. Until authentication is implemented, explicitly records the verification-mode user.';

COMMIT;
