DO $migration$
DECLARE
    mapping record;
    table_name text;
    source_value text;
    collision boolean;
    head_columns text[];
    body_columns text[];
BEGIN
    LOCK TABLE public.m_kbn, public.wg_houzin_cust_head, public.wg_houzin_cust_body,
        public.wg_cust_change_history IN SHARE ROW EXCLUSIVE MODE;

    IF EXISTS (SELECT 1 FROM public.m_kbn WHERE kbn_type_code = '019') THEN
        RAISE EXCEPTION 'Basic-design category migration has already been applied.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.m_kbn WHERE kbn_type_code NOT IN
            ('0001','0002','0003','0004','0005','0006','0008','0009','0010','0011','0012','0013','0014')
    ) THEN
        RAISE EXCEPTION 'Unexpected category types exist; review them before migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.m_kbn WHERE del_flg NOT IN (0,1)) THEN
        RAISE EXCEPTION 'Unexpected category states exist; review them before migration.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.wg_houzin_cust_head WHERE product_kbn NOT IN ('1','2')) OR
        EXISTS (SELECT 1 FROM public.wg_houzin_cust_body WHERE product_kbn NOT IN ('1','2')) THEN
        RAISE EXCEPTION 'Unexpected product codes exist; no data has been migrated.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE contype = 'f' AND confrelid IN
            ('public.wg_houzin_cust_head'::regclass, 'public.wg_houzin_cust_body'::regclass, 'public.m_kbn'::regclass)
            AND conname <> 'fk_wg_houzin_cust_body_head'
    ) THEN
        RAISE EXCEPTION 'Additional foreign-key dependants exist; review them before migration.';
    END IF;

    CREATE TEMP TABLE cm_old_master ON COMMIT DROP AS SELECT * FROM public.m_kbn;
    CREATE TEMP TABLE cm_before_head ON COMMIT DROP AS SELECT * FROM public.wg_houzin_cust_head;
    CREATE TEMP TABLE cm_before_body ON COMMIT DROP AS SELECT * FROM public.wg_houzin_cust_body;
    CREATE TEMP TABLE cm_before_history ON COMMIT DROP AS SELECT * FROM public.wg_cust_change_history;
    CREATE TEMP TABLE cm_new_master (
        type_code varchar(3), type_name varchar(100), code varchar(3), name varchar(100),
        display_order integer, function_code1 varchar(20), PRIMARY KEY (type_code, code)
    ) ON COMMIT DROP;

    INSERT INTO cm_new_master
    SELECT type_code, type_name, code, name, code::integer, NULL
    FROM (VALUES
        ('001','製品区分','001','国公立版'),
        ('001','製品区分','002','私学版'),
        ('002','法人区分','001','国立大学'),
        ('002','法人区分','002','公立大学'),
        ('002','法人区分','003','私立大学'),
        ('002','法人区分','004','独立行政法人'),
        ('002','法人区分','005','地方独立行政法人'),
        ('002','法人区分','006','大学共同利用機関'),
        ('002','法人区分','007','国立研究開発法人'),
        ('002','法人区分','008','その他'),
        ('003','担当拠点','001','札幌'),
        ('003','担当拠点','002','東北'),
        ('003','担当拠点','003','本社'),
        ('003','担当拠点','004','中部'),
        ('003','担当拠点','005','関西'),
        ('003','担当拠点','006','中国'),
        ('003','担当拠点','007','九州'),
        ('004','稼働Ver(国立)','001','V1'),
        ('004','稼働Ver(国立)','002','V2'),
        ('004','稼働Ver(国立)','003','V3'),
        ('004','稼働Ver(国立)','004','V3.1'),
        ('004','稼働Ver(国立)','005','V4'),
        ('005','稼働Ver(私学)','001','V1'),
        ('005','稼働Ver(私学)','002','V2'),
        ('005','稼働Ver(私学)','003','V2.1'),
        ('006','直近リプレース分類','001','新規導入'),
        ('006','直近リプレース分類','002','カスタマイズ'),
        ('006','直近リプレース分類','003','VerUp'),
        ('006','直近リプレース分類','004','VerUp+カスタマイズ'),
        ('007','電子決裁導入','001','無'),
        ('007','電子決裁導入','002','独自仕様'),
        ('007','電子決裁導入','003','V3当初から'),
        ('007','電子決裁導入','004','V3で導入'),
        ('007','電子決裁導入','005','V3.1当初から'),
        ('007','電子決裁導入','006','V3.1で導入'),
        ('008','サーバOSVer','001','WindowsServer2016'),
        ('008','サーバOSVer','002','WindowsServer2019'),
        ('008','サーバOSVer','003','WindowsServer2022'),
        ('008','サーバOSVer','004','WindowsServer2025'),
        ('009','有/無','001','有'),
        ('009','有/無','002','無'),
        ('010','Cosminexusバージョン','001','09-70'),
        ('010','Cosminexusバージョン','002','09-87'),
        ('010','Cosminexusバージョン','003','11-20'),
        ('010','Cosminexusバージョン','004','11-30'),
        ('011','発生源SSL化実現手段','001','無'),
        ('011','発生源SSL化実現手段','002','Cosminexusにて'),
        ('011','発生源SSL化実現手段','003','IISにて'),
        ('011','発生源SSL化実現手段','004','負荷分散装置にて'),
        ('012','認証方式(発生源)','001','標準'),
        ('012','認証方式(発生源)','002','LDAP'),
        ('012','認証方式(発生源)','003','SAML(Shibboleth)'),
        ('012','認証方式(発生源)','004','Windows統合'),
        ('013','認証方式(C/S)','001','標準'),
        ('013','認証方式(C/S)','002','LDAP'),
        ('013','認証方式(C/S)','003','Windows統合'),
        ('014','メール送信方式','001','利用無'),
        ('014','メール送信方式','002','SMTP(25)'),
        ('014','メール送信方式','003','SMTP Submission(587)'),
        ('014','メール送信方式','004','OAuth1.0'),
        ('014','メール送信方式','005','OAuth2.0'),
        ('015','SMBバージョン','001','V1'),
        ('015','SMBバージョン','002','V2'),
        ('015','SMBバージョン','003','未使用'),
        ('016','機能種別','001','画面'),
        ('016','機能種別','002','帳票'),
        ('016','機能種別','003','バッチ'),
        ('017','業務','001','発生源'),
        ('017','業務','002','支出'),
        ('017','業務','003','経費'),
        ('017','業務','004','収入'),
        ('017','業務','005','外部資金'),
        ('017','業務','006','財務'),
        ('017','業務','007','資産'),
        ('017','業務','008','マスタ'),
        ('017','業務','009','共通'),
        ('017','業務','010','予算'),
        ('018','ステータス','001','見積予定事項'),
        ('018','ステータス','002','見積中'),
        ('018','ステータス','003','見積回答済み'),
        ('018','ステータス','004','指図済'),
        ('018','ステータス','005','資料提示またはレビュー済み'),
        ('018','ステータス','006','設計中'),
        ('018','ステータス','007','問合せ中'),
        ('018','ステータス','008','実装中'),
        ('018','ステータス','009','テスト中'),
        ('018','ステータス','010','出荷準備中'),
        ('018','ステータス','011','出荷済'),
        ('018','ステータス','012','FSE確認中'),
        ('018','ステータス','013','顧客確認中'),
        ('018','ステータス','014','顧客検収済み'),
        ('018','ステータス','015','FSEにて開発'),
        ('018','ステータス','016','不具合修正'),
        ('018','ステータス','017','取消し')
    ) AS source(type_code, type_name, code, name);

    INSERT INTO cm_new_master
    SELECT '019', '編集可否', code, name, code::integer, editable
    FROM (VALUES
        ('001','製品区分(法人情報)','0'),
        ('002','法人識別子(法人情報)','0'),
        ('003','法人名(法人情報)','0'),
        ('004','法人区分','1'),
        ('005','担当拠点区分','1'),
        ('006','初期稼働年度','1'),
        ('007','初期稼働バージョン','1'),
        ('008','直近リプレース年度','1'),
        ('009','直近リプレース分類','1'),
        ('010','現稼働バージョン','1'),
        ('011','サーバOSバージョン','1'),
        ('012','発生源導入有無','1'),
        ('013','Cosminexusバージョン','1'),
        ('014','認証方式（発生源）','1'),
        ('015','メール送信方式（発生源）','1'),
        ('016','SMBバージョン（発生源）','1'),
        ('017','ドメイン参加有無（発生源）','1'),
        ('018','認証方式（C/S）','1'),
        ('019','メール送信方式（C/S）','1'),
        ('020','RDGateway導入有無','1'),
        ('021','マイナンバー導入有無','1'),
        ('022','図書OP導入有無','1'),
        ('023','旅費OP導入有無','1'),
        ('024','駅すぱあと導入有無','1'),
        ('025','謝金OP導入有無','1'),
        ('026','科研費OP導入区分','1'),
        ('027','電子決裁OP導入有無','1'),
        ('028','電帳法OP導入有無','1'),
        ('029','インボイスOP導入有無','1'),
        ('030','Amazon連携OP導入有無','1'),
        ('031','カスタマイズ一覧パス','0'),
        ('032','検索用メモ項目1(法人情報)','1'),
        ('033','検索用メモ項目2(法人情報)','1'),
        ('034','検索用メモ項目3(法人情報)','1'),
        ('035','検索用メモ項目4(法人情報)','1'),
        ('036','検索用メモ項目5(法人情報)','1'),
        ('037','登録日付','0'),
        ('038','登録者','0'),
        ('039','更新日時','0'),
        ('040','更新者','0'),
        ('041','製品区分(詳細情報)','0'),
        ('042','法人識別子(詳細情報)','0'),
        ('043','法人名(詳細情報)','0'),
        ('044','会計年度','0'),
        ('045','カスタマイズ一覧項番','0'),
        ('046','プロジェクトコード','0'),
        ('047','指図日','0'),
        ('048','指図チケット番号','1'),
        ('049','業務','0'),
        ('050','機能＋内容','0'),
        ('051','プログラム','0'),
        ('052','機能種別','0'),
        ('053','流用','1'),
        ('054','流用元法人','1'),
        ('055','連携先システム','1'),
        ('056','ステータス','0'),
        ('057','FSE工数（人日）','1'),
        ('058','FSE担当','0'),
        ('059','基本設計作成日','0'),
        ('060','基本設計書格納先','0'),
        ('061','開発工数','0'),
        ('062','開発担当','0'),
        ('063','出荷日','0'),
        ('064','使用有無','1'),
        ('065','備考','1'),
        ('066','検索用メモ項目１(詳細情報)','1'),
        ('067','検索用メモ項目２(詳細情報)','1'),
        ('068','検索用メモ項目３(詳細情報)','1'),
        ('069','検索用メモ項目４(詳細情報)','1'),
        ('070','検索用メモ項目５(詳細情報)','1'),
        ('071','登録日付','0'),
        ('072','登録者','0'),
        ('073','更新日時','0'),
        ('074','更新者','0')
    ) AS source(code, name, editable);

    CREATE TEMP TABLE cm_type_pairs ON COMMIT DROP AS
    SELECT * FROM (VALUES
        ('0001','002'), ('0002','001'), ('0003','003'), ('0004','006'),
        ('0005','007'), ('0006','008'), ('0008','011'), ('0009','012'), ('0009','013'),
        ('0010','014'), ('0011','009'), ('0012','009'), ('0013','004'), ('0013','005'), ('0014','009')
    ) AS source(old_type, new_type);
    CREATE TEMP TABLE cm_code_map ON COMMIT DROP AS
    SELECT old.kbn_type_code AS old_type, old.kbn_code AS old_code, target.type_code AS new_type, target.code AS new_code
    FROM cm_old_master old
    JOIN cm_type_pairs pair ON pair.old_type = old.kbn_type_code
    JOIN cm_new_master target ON target.type_code = pair.new_type
        AND LOWER(NORMALIZE(target.name, NFKC)) = LOWER(NORMALIZE(CASE
            WHEN old.kbn_type_code = '0002' AND old.kbn_code = '1' THEN '国公立版'
            WHEN old.kbn_type_code = '0003' AND old.kbn_code IN ('01','02','03') THEN '本社'
            WHEN old.kbn_type_code IN ('0011','0012') AND old.kbn_code = '1' THEN '有'
            WHEN old.kbn_type_code IN ('0011','0012') AND old.kbn_code = '0' THEN '無'
            ELSE BTRIM(old.kbn_name) END, NFKC));

    CREATE TEMP TABLE cm_fields ON COMMIT DROP AS
    SELECT * FROM (VALUES
        ('head','houzin_type_kbn','0001','002',NULL),
        ('head','tanto_kyoten_kbn','0003','003',NULL),
        ('head','start_version_kbn','0013','004','1'),
        ('head','start_version_kbn','0013','005','2'),
        ('head','current_version_kbn','0013','004','1'),
        ('head','current_version_kbn','0013','005','2'),
        ('head','latest_replace_type_kbn','0004','006',NULL),
        ('head','server_os_version_kbn','0006','008',NULL),
        ('head','hassei_installed_kbn','0014','009',NULL),
        ('head','cosminexus_version',NULL,'010',NULL),
        ('head','hassei_auth_method_kbn','0009','012',NULL),
        ('head','hassei_mail_method_kbn','0010','014',NULL),
        ('head','hassei_smb_version_kbn',NULL,'015',NULL),
        ('head','hassei_domain_kbn','0014','009',NULL),
        ('head','cs_auth_method_kbn','0009','013',NULL),
        ('head','cs_mail_method_kbn','0010','014',NULL),
        ('head','rdgateway_installed_kbn','0014','009',NULL),
        ('head','mynumber_installed_kbn','0014','009',NULL),
        ('head','library_op_installed_kbn','0014','009',NULL),
        ('head','travel_op_installed_kbn','0014','009',NULL),
        ('head','ekispert_installed_kbn','0014','009',NULL),
        ('head','reward_op_installed_kbn','0014','009',NULL),
        ('head','kakenhi_op_installed_kbn',NULL,'009',NULL),
        ('head','denshi_kessai_op_kbn','0005','007',NULL),
        ('head','denchouhou_op_kbn','0014','009',NULL),
        ('head','invoice_op_kbn','0014','009',NULL),
        ('head','amazon_op_kbn','0014','009',NULL),
        ('body','gyoumu',NULL,'017',NULL),
        ('body','function_type',NULL,'016',NULL),
        ('body','status',NULL,'018',NULL),
        ('body','diversion_kbn','0011','009',NULL),
        ('body','use_kbn','0012','009',NULL)
    ) AS source(scope, field_name, old_type, new_type, product);

    ALTER TABLE public.wg_houzin_cust_body
        ALTER CONSTRAINT fk_wg_houzin_cust_body_head DEFERRABLE INITIALLY DEFERRED,
        DROP CONSTRAINT ck_wg_houzin_cust_body_diversion,
        DROP CONSTRAINT ck_wg_houzin_cust_body_use;
    SET CONSTRAINTS public.fk_wg_houzin_cust_body_head DEFERRED;

    -- Exact names and approved aliases are converted; unclassified source text is retained.
    FOR mapping IN SELECT * FROM cm_fields ORDER BY scope, field_name, product NULLS FIRST LOOP
        table_name := 'wg_houzin_cust_' || mapping.scope;
        source_value := format('regexp_replace(NORMALIZE(v.old_value, NFKC), %L, %L, %L)',
            '^[[:space:]]+|[[:space:]]+$', '', 'g');
        IF mapping.field_name = 'status' THEN
            source_value := format('regexp_replace(%s, %L, %L, %L)', source_value,
                '^(?:[0-9]+|XX)[[:space:]]*:[[:space:]]*', '', 'i');
        END IF;

        EXECUTE format(
            'SELECT EXISTS (
                SELECT 1 FROM public.%I t JOIN cm_new_master n ON n.type_code = $1 AND n.code = t.%I
                WHERE ($2::text IS NULL OR t.product_kbn = $2)
                    AND NOT EXISTS (SELECT 1 FROM cm_code_map c
                        WHERE c.old_type = $3 AND c.new_type = $1 AND c.old_code = t.%I)
            )', table_name, mapping.field_name, mapping.field_name)
            INTO collision USING mapping.new_type, mapping.product, mapping.old_type;
        IF collision THEN
            RAISE EXCEPTION 'An unmapped legacy value collides with a new code in %.%; review before migration.',
                table_name, mapping.field_name;
        END IF;

        EXECUTE format(
            'WITH distinct_values AS MATERIALIZED (
                SELECT DISTINCT t.%I AS old_value FROM public.%I t
                WHERE t.%I IS NOT NULL AND ($3::text IS NULL OR t.product_kbn = $3)
            ), resolved AS MATERIALIZED (
                SELECT v.old_value, COALESCE(
                    (SELECT c.new_code FROM cm_code_map c
                        WHERE c.old_type = $1 AND c.new_type = $2 AND c.old_code = v.old_value),
                    (SELECT n.code FROM cm_new_master n
                        WHERE n.type_code = $2 AND LOWER(NORMALIZE(n.name, NFKC)) = LOWER(%s)),
                    v.old_value) AS new_value
                FROM distinct_values v
            )
            UPDATE public.%I t SET %I = r.new_value FROM resolved r
            WHERE t.%I = r.old_value AND t.%I IS DISTINCT FROM r.new_value
                AND ($3::text IS NULL OR t.product_kbn = $3)',
            mapping.field_name, table_name, mapping.field_name, source_value,
            table_name, mapping.field_name, mapping.field_name, mapping.field_name)
            USING mapping.old_type, mapping.new_type, mapping.product;
    END LOOP;

    UPDATE public.wg_houzin_cust_head SET product_kbn = CASE product_kbn WHEN '1' THEN '001' ELSE '002' END;
    UPDATE public.wg_houzin_cust_body SET product_kbn = CASE product_kbn WHEN '1' THEN '001' ELSE '002' END;
    UPDATE public.wg_cust_change_history SET product_kbn = CASE product_kbn WHEN '1' THEN '001' ELSE '002' END
        WHERE product_kbn IN ('1','2');
    SET CONSTRAINTS public.fk_wg_houzin_cust_body_head IMMEDIATE;
    ALTER TABLE public.wg_houzin_cust_body
        ALTER CONSTRAINT fk_wg_houzin_cust_body_head NOT DEFERRABLE INITIALLY IMMEDIATE,
        ALTER COLUMN diversion_kbn SET DEFAULT '002',
        ALTER COLUMN use_kbn SET DEFAULT '001',
        ADD CONSTRAINT ck_wg_houzin_cust_body_diversion CHECK (diversion_kbn IN ('001','002')),
        ADD CONSTRAINT ck_wg_houzin_cust_body_use CHECK (use_kbn IN ('001','002'));
    ALTER TABLE public.wg_houzin_cust_head
        ADD CONSTRAINT ck_wg_houzin_cust_head_product CHECK (product_kbn IN ('001','002'));

    ALTER TABLE public.m_kbn
        ADD COLUMN func_code1 varchar(20),
        ADD COLUMN func_code2 varchar(20),
        ADD COLUMN func_code3 varchar(20),
        ADD COLUMN func_code4 varchar(20),
        ADD COLUMN func_code5 varchar(20);
    DELETE FROM public.m_kbn WHERE kbn_type_code IN
        ('0001','0002','0003','0004','0005','0006','0008','0009','0010','0011','0012','0013','0014');
    INSERT INTO public.m_kbn (
        kbn_type_code, kbn_type_name, kbn_code, kbn_name, disp_order, del_flg,
        func_code1, func_code2, func_code3, func_code4, func_code5
    )
    SELECT target.type_code, target.type_name, target.code, target.name, target.display_order,
        COALESCE((SELECT MIN(old.del_flg) FROM cm_code_map mapped
            JOIN cm_old_master old ON old.kbn_type_code = mapped.old_type AND old.kbn_code = mapped.old_code
            WHERE mapped.new_type = target.type_code AND mapped.new_code = target.code), 0),
        target.function_code1, NULL, NULL, NULL, NULL
    FROM cm_new_master target;
    ALTER TABLE public.m_kbn
        ADD CONSTRAINT ck_m_kbn_codes CHECK (kbn_type_code ~ '^[0-9]{3}$' AND kbn_code ~ '^[0-9]{3}$'),
        ADD CONSTRAINT ck_m_kbn_state CHECK (del_flg IN (0,1)),
        ADD CONSTRAINT ck_m_kbn_edit_flag CHECK (kbn_type_code <> '019' OR
            (func_code1 IS NOT NULL AND func_code1 IN ('0','1'))),
        ADD CONSTRAINT ck_m_kbn_immutable_fields CHECK (kbn_type_code <> '019' OR
            kbn_code NOT IN ('001','002','037','038','039','040','041','042','071','072','073','074') OR func_code1 = '0');

    COMMENT ON COLUMN public.m_kbn.func_code1 IS '機能コード1。019:編集可否（0:不可、1:可）';
    COMMENT ON COLUMN public.m_kbn.func_code2 IS '機能コード2（予備）';
    COMMENT ON COLUMN public.m_kbn.func_code3 IS '機能コード3（予備）';
    COMMENT ON COLUMN public.m_kbn.func_code4 IS '機能コード4（予備）';
    COMMENT ON COLUMN public.m_kbn.func_code5 IS '機能コード5（予備）';
    COMMENT ON COLUMN public.wg_houzin_cust_head.product_kbn IS '製品区分。区分001。001:国公立版、002:私学版';
    COMMENT ON COLUMN public.wg_houzin_cust_body.product_kbn IS '製品区分。区分001。法人識別子と組み合わせてヘッダを参照';
    COMMENT ON COLUMN public.wg_houzin_cust_body.diversion_kbn IS '流用有無。区分009。001:有、002:無';
    COMMENT ON COLUMN public.wg_houzin_cust_body.use_kbn IS '使用有無。区分009。001:有、002:無';
    COMMENT ON COLUMN public.wg_houzin_cust_body.gyoumu IS '業務。区分017。未対応の取込値は原文を保持';
    COMMENT ON COLUMN public.wg_houzin_cust_body.function_type IS '機能種別。区分016。未対応の取込値は原文を保持';
    COMMENT ON COLUMN public.wg_houzin_cust_body.status IS 'ステータス。区分018。未対応の取込値は原文を保持';
    FOR mapping IN SELECT DISTINCT field_name, new_type FROM cm_fields WHERE scope = 'head' LOOP
        IF mapping.field_name IN ('start_version_kbn','current_version_kbn') THEN
            EXECUTE format('COMMENT ON COLUMN public.wg_houzin_cust_head.%I IS %L', mapping.field_name,
                '稼働バージョン。国公立:区分004、私学:区分005。NULL:未入力');
        ELSE
            EXECUTE format('COMMENT ON COLUMN public.wg_houzin_cust_head.%I IS %L', mapping.field_name,
                '基本設計の区分' || mapping.new_type || 'を参照。NULL:未入力');
        END IF;
    END LOOP;

    SELECT ARRAY_AGG(DISTINCT field_name) || ARRAY['product_kbn'] INTO head_columns FROM cm_fields WHERE scope = 'head';
    SELECT ARRAY_AGG(DISTINCT field_name) || ARRAY['product_kbn'] INTO body_columns FROM cm_fields WHERE scope = 'body';
    IF (SELECT COUNT(*) FROM public.m_kbn) <> 168 OR
        (SELECT COUNT(DISTINCT kbn_type_code) FROM public.m_kbn) <> 19 OR
        (SELECT COUNT(*) FROM public.m_kbn WHERE kbn_type_code = '019') <> 74 OR
        (SELECT COUNT(*) FROM public.wg_houzin_cust_head) <> (SELECT COUNT(*) FROM cm_before_head) OR
        (SELECT COUNT(*) FROM public.wg_houzin_cust_body) <> (SELECT COUNT(*) FROM cm_before_body) OR
        (SELECT COUNT(*) FROM public.wg_cust_change_history) <> (SELECT COUNT(*) FROM cm_before_history) THEN
        RAISE EXCEPTION 'Migration row-count validation failed.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM cm_before_head old LEFT JOIN public.wg_houzin_cust_head current
            ON current.product_kbn = CASE old.product_kbn WHEN '1' THEN '001' ELSE '002' END AND current.houzin_id = old.houzin_id
        WHERE current.houzin_id IS NULL OR
            (to_jsonb(current) - head_columns) IS DISTINCT FROM (to_jsonb(old) - head_columns)
    ) OR EXISTS (
        SELECT 1 FROM cm_before_body old LEFT JOIN public.wg_houzin_cust_body current ON current.body_id = old.body_id
        WHERE current.body_id IS NULL OR
            (to_jsonb(current) - body_columns) IS DISTINCT FROM (to_jsonb(old) - body_columns)
    ) OR EXISTS (
        SELECT 1 FROM cm_before_history old LEFT JOIN public.wg_cust_change_history current ON current.history_id = old.history_id
        WHERE current.history_id IS NULL OR
            (to_jsonb(current) - 'product_kbn') IS DISTINCT FROM (to_jsonb(old) - 'product_kbn')
    ) THEN
        RAISE EXCEPTION 'A non-category field changed; the migration has been rolled back.';
    END IF;
    RAISE NOTICE 'Basic design aligned: 19 category types, 168 rows, 74 editing flags; original records preserved.';
END
$migration$;
