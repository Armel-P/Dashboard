INSERT INTO users (
    id,
    admin_level,
    status,
    mail,
    name,
    password_hash,
    dashboard_map,
    created_at
)
VALUES (
    gen_random_uuid(),
    TRUE,
    'active',
    :'ADMIN_MAIL',
    :'ADMIN_NAME',
    :'ADMIN_PASSWORD_HASH',
    NULL,
    NOW()
)
ON CONFLICT (mail) DO NOTHING;
