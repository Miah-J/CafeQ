-- seed.sql
-- Run this against your local PostgreSQL instance to create the initial Admin user
-- Pass the PGCRYPTO_KEY from your .env, for example:
--   psql "$DATABASE_URL" -v pgcrypto_key="$PGCRYPTO_KEY" -f database/seed.sql

INSERT INTO users (email, password_hash, role, full_name, phone_number)
VALUES (
    'admin@cafeq.com',
    '$2b$10$2hZ3FPjrxofK18sCDAhHhePEGwcDWyRG2SyXwHmO8aQzgrAT2VTze', -- password is: admin123
    'Admin',
    pgp_sym_encrypt('System Admin', :'pgcrypto_key'),
    pgp_sym_encrypt('0700000000', :'pgcrypto_key')
) ON CONFLICT (email) DO NOTHING;

-- Map user to administrators table
INSERT INTO administrators (id, department)
SELECT id, 'Administration'
FROM users
WHERE email = 'admin@cafeq.com'
ON CONFLICT (id) DO NOTHING;

-- Seed KitchenStaff user
INSERT INTO users (email, password_hash, role, full_name, phone_number)
VALUES (
    'kitchen@cafeq.com',
    '$2b$10$2hZ3FPjrxofK18sCDAhHhePEGwcDWyRG2SyXwHmO8aQzgrAT2VTze', -- password is: admin123
    'KitchenStaff',
    pgp_sym_encrypt('Kevin Kitchen', :'pgcrypto_key'),
    pgp_sym_encrypt('0733333333', :'pgcrypto_key')
) ON CONFLICT (email) DO NOTHING;
