-- Keep NULLs, electronic approval details, and SMB versions unchanged.
DO $migration$
DECLARE
    flag_column record;
    invalid_values text[];
BEGIN
    PERFORM pg_catalog.set_config('lock_timeout', '5s', true);

    LOCK TABLE public.wg_houzin_cust_head,
        public.wg_houzin_cust_body IN ACCESS EXCLUSIVE MODE;
    LOCK TABLE public.m_kbn IN SHARE ROW EXCLUSIVE MODE;

    IF EXISTS (
        SELECT 1
        FROM public.m_kbn
        WHERE kbn_type_code IN ('0013', '0014')
    ) THEN
        RAISE EXCEPTION
            'Category types 0013/0014 already exist; review before applying this migration.';
    END IF;

    FOR flag_column IN
        SELECT *
        FROM (
            VALUES
                ('hassei_installed_kbn', '発生源導入有無'),
                ('hassei_domain_kbn', 'ドメイン参加有無（発生源）'),
                ('rdgateway_installed_kbn', 'RDGateway導入有無'),
                ('mynumber_installed_kbn', 'マイナンバー導入有無'),
                ('library_op_installed_kbn', '図書OP導入有無'),
                ('travel_op_installed_kbn', '旅費OP導入有無'),
                ('ekispert_installed_kbn', '駅すぱあと導入有無'),
                ('reward_op_installed_kbn', '謝金OP導入有無'),
                ('denchouhou_op_kbn', '電帳法OP導入有無'),
                ('invoice_op_kbn', 'インボイスOP導入有無'),
                ('amazon_op_kbn', 'Amazon連携OP導入有無')
        ) AS flag_columns(column_name, label)
    LOOP
        EXECUTE FORMAT(
            $sql$
                SELECT ARRAY_AGG(DISTINCT %1$I::text)
                FROM public.wg_houzin_cust_head
                WHERE %1$I IS NOT NULL
                    AND %1$I NOT IN ('0', '1', '有', '無')
            $sql$,
            flag_column.column_name
        ) INTO invalid_values;

        IF invalid_values IS NOT NULL THEN
            RAISE EXCEPTION 'Unexpected values in %: %',
                flag_column.column_name, invalid_values;
        END IF;

        EXECUTE FORMAT(
            $sql$
                UPDATE public.wg_houzin_cust_head
                SET %1$I = CASE %1$I
                    WHEN '有' THEN '1'
                    WHEN '無' THEN '0'
                END
                WHERE %1$I IN ('有', '無')
            $sql$,
            flag_column.column_name
        );

        EXECUTE FORMAT(
            'COMMENT ON COLUMN public.wg_houzin_cust_head.%I IS %L',
            flag_column.column_name,
            flag_column.label
                || '。m_kbnの区分種別コード0014。1:有、0:無。NULL:未入力'
        );
    END LOOP;

    SELECT ARRAY_AGG(DISTINCT v.version_label)
    INTO invalid_values
    FROM public.wg_houzin_cust_head AS h
    CROSS JOIN LATERAL (
        VALUES (h.start_version), (h.current_version)
    ) AS v(version_label)
    WHERE v.version_label IS NOT NULL
        AND v.version_label NOT IN ('V1', 'V2', 'V2.1', 'V3', 'V3.1', 'V4');

    IF invalid_values IS NOT NULL THEN
        RAISE EXCEPTION 'Unexpected product versions: %', invalid_values;
    END IF;

    INSERT INTO public.m_kbn (
        kbn_type_code, kbn_type_name, kbn_code, kbn_name, disp_order, del_flg
    )
    VALUES
        ('0013', '製品バージョン', '1', 'V1', 1, 0),
        ('0013', '製品バージョン', '2', 'V2', 2, 0),
        ('0013', '製品バージョン', '3', 'V2.1', 3, 0),
        ('0013', '製品バージョン', '4', 'V3', 4, 0),
        ('0013', '製品バージョン', '5', 'V3.1', 5, 0),
        ('0013', '製品バージョン', '6', 'V4', 6, 0),
        ('0014', '有無区分', '1', '有', 1, 0),
        ('0014', '有無区分', '0', '無', 2, 0);

    UPDATE public.wg_houzin_cust_head AS h
    SET start_version = k.kbn_code
    FROM public.m_kbn AS k
    WHERE k.kbn_type_code = '0013'
        AND h.start_version = k.kbn_name;

    UPDATE public.wg_houzin_cust_head AS h
    SET current_version = k.kbn_code
    FROM public.m_kbn AS k
    WHERE k.kbn_type_code = '0013'
        AND h.current_version = k.kbn_name;

    ALTER TABLE public.wg_houzin_cust_head
        RENAME COLUMN start_version TO start_version_kbn;
    ALTER TABLE public.wg_houzin_cust_head
        RENAME COLUMN current_version TO current_version_kbn;

    COMMENT ON COLUMN public.wg_houzin_cust_head.start_version_kbn
        IS '初期稼働バージョン。m_kbnの区分種別コード0013。NULL:未入力';
    COMMENT ON COLUMN public.wg_houzin_cust_head.current_version_kbn
        IS '現稼働バージョン。m_kbnの区分種別コード0013。NULL:未入力';

    ALTER TABLE public.wg_houzin_cust_body
        ALTER COLUMN upd_date DROP DEFAULT,
        ALTER COLUMN upd_date DROP NOT NULL;

    COMMENT ON COLUMN public.wg_houzin_cust_head.upd_date
        IS '更新日時。初回登録時はNULL。更新時に設定する';
    COMMENT ON COLUMN public.wg_houzin_cust_body.upd_date
        IS '更新日時。初回登録時はNULL。更新時に設定する';
END;
$migration$;
